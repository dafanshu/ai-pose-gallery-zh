import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { ARCHIVE_ANGLES, appendCharacterArchiveView, type ArchiveAngle } from '@/lib/androidCharacterArchive'
import type { CharacterAsset } from '@/lib/androidFixedCharacter'
import { androidStudio } from '@/lib/androidStudio'
import type { Studio3History, Studio3Settings } from '@/lib/androidStudio3'
import { cropStudio3View, generateStudio3ViewEdit, isStudio3DetailReference, planStudio3ViewEdit, studio3ComparisonImageFraction } from '@/lib/androidStudio3ViewEdit'
import { androidDiagnosticSummary } from '@/lib/androidGenerationDiagnostics'
import { favoriteImage, type FavoriteSlot } from '@/lib/androidReferenceFavorites'
import { useStudio } from '@/store/studioStore'
import { toast } from '@/lib/notifications'
import { AndroidExtraCrop } from './AndroidExtraCrop'
import { AndroidDiagnosticCopy } from './AndroidDiagnosticCopy'
import { AndroidHistoryImagePicker, historyImageSourceLabel } from './AndroidHistoryImagePicker'
import { AndroidReferenceFavoritesDialog } from './AndroidReferenceFavoritesDialog'

async function prepareFavoriteDetail(url: string): Promise<string> {
  if (isStudio3DetailReference(url)) return url
  if (!/^data:image\/(?:webp|gif);base64,/i.test(url)) throw Error('这张收藏没有可用的本机原图。')
  const image = new Image()
  image.src = url
  await image.decode()
  const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('无法转换这张收藏图片。')
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

type Operation = 'pick' | 'favorite' | 'generate' | 'save'
type Detail = { original: string; cropped?: string; source?: string }
type Candidate = { id: string; angle: ArchiveAngle; image: string; prompt: string; model: string }

export function Studio3ViewEdit({ item, original, failed, assets, settings, close, onBusy }: {
  item: Studio3History; original?: string; failed?: boolean; assets: CharacterAsset[]; settings?: Studio3Settings
  close: () => void; onBusy: (busy: boolean) => void
}) {
  const { safeMode } = useStudio()
  const [angle, setAngle] = useState<ArchiveAngle>('front')
  const [direction, setDirection] = useState('')
  const [detail, setDetail] = useState<Detail>()
  const [croppingDetail, setCroppingDetail] = useState(false)
  const [choosingHistory, setChoosingHistory] = useState(false)
  const [favoriteSlot, setFavoriteSlot] = useState<FavoriteSlot>()
  const detailImage = detail?.cropped ?? detail?.original
  const [crop, setCrop] = useState<Awaited<ReturnType<typeof cropStudio3View>>>()
  const [candidate, setCandidate] = useState<Candidate>()
  const [candidateSize, setCandidateSize] = useState<{ id: string; width: number; height: number }>()
  const [saved, setSaved] = useState(false)
  const [operation, setOperation] = useState<Operation>()
  const [cropError, setCropError] = useState('')
  const [error, setError] = useState('')
  const [diagnostic, setDiagnostic] = useState('')
  const pending = useRef(false)
  const label = ARCHIVE_ANGLES.find(view => view.key === angle)!.label

  const referenceRatio = crop ? crop.width / crop.height : 2 / 3
  const imageFraction = studio3ComparisonImageFraction(referenceRatio,
    candidateSize && candidate?.id === candidateSize.id ? candidateSize.width / candidateSize.height : undefined)
  const frameStyle = { aspectRatio: referenceRatio, width: `min(100%, ${256 * referenceRatio}px)` }
  const imageStyle = { height: `${imageFraction * 100}%` }

  useEffect(() => {
    if (!original) return
    let current = true
    void cropStudio3View(original, angle).then(value => {
      if (current) setCrop(value)
    }, failure => { if (current) setCropError(failure instanceof Error ? failure.message : '无法裁切此视角。') })
    return () => { current = false }
  }, [original, angle])

  const run = async (kind: Operation, work: () => Promise<void>) => {
    if (pending.current) return
    pending.current = true
    onBusy(true)
    setOperation(kind)
    setError('')
    setDiagnostic('')
    try { await work() }
    catch (failure) {
      setError(failure instanceof Error ? failure.message : kind === 'generate' ? '生图失败，未自动重试。' : kind === 'pick' ? '无法读取相册图片。' : kind === 'favorite' ? '无法读取收藏图片。' : '保存失败，候选图仍保留。')
      if (kind === 'generate') setDiagnostic(androidDiagnosticSummary(failure))
    } finally {
      pending.current = false
      onBusy(false)
      setOperation(undefined)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !pending.current && !choosingHistory && !favoriteSlot && !croppingDetail) close() }}>
    <DialogContent className="max-h-[88dvh] w-[calc(100%-1.5rem)] overflow-y-auto p-3 sm:p-5">
      <DialogHeader className="pr-8">
        <DialogTitle>单视角修体型</DialogTitle>
        <DialogDescription>{item.assetName} · V{item.version}。根据三视图左、中、右取对应一格，只编辑该格，局部参考不会替代底图。</DialogDescription>
      </DialogHeader>
      <fieldset disabled={Boolean(operation)} className="grid grid-cols-3 gap-2" aria-label="选择要微调的视角">
        {ARCHIVE_ANGLES.map(view => <Button type="button" key={view.key} className="min-h-11 px-1"
          variant={view.key === angle ? 'secondary' : 'outline'} aria-pressed={view.key === angle} onClick={() => {
            if (angle === view.key) return
            setCrop(undefined); setCropError(''); setError(''); setDiagnostic(''); setCandidate(undefined); setSaved(false); setDetail(undefined); setDirection(''); setAngle(view.key)
          }}>{view.label}</Button>)}
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <figure className="grid min-w-0 grid-rows-[1fr_auto] rounded border p-1 text-center text-xs">
          <figcaption className="mb-1">参考 · {label}</figcaption>
          <div className="mx-auto flex min-w-0 items-center justify-center rounded bg-muted" style={frameStyle}>
            {crop ? <img className="block w-auto max-w-full object-contain" style={imageStyle} src={crop.image} alt={`当前视角底图：${label}`} />
              : <p role={failed || cropError ? 'alert' : 'status'}>{failed ? '无法读取三视图原图' : cropError || '正在裁切…'}</p>}
          </div>
        </figure>
        <figure className="grid min-w-0 grid-rows-[1fr_auto] rounded border p-1 text-center text-xs">
          <figcaption className="mb-1">{saved ? '已追加到角色档案' : '候选 · 尚未收录'}</figcaption>
          <div className="mx-auto flex min-w-0 items-center justify-center rounded bg-muted" style={frameStyle}>
            {candidate ? <img key={candidate.id} className="block w-auto max-w-full object-contain" style={imageStyle}
              onLoad={event => {
                const { naturalWidth: width, naturalHeight: height } = event.currentTarget
                if (width > 0 && height > 0) setCandidateSize({ id: candidate.id, width, height })
              }} src={candidate.image} alt={`${label}候选图`} />
              : <p>{operation === 'generate' ? '生成中…' : '暂无候选'}</p>}
          </div>
        </figure>
      </div>
      {candidate && imageFraction < 1 && <p className="text-xs text-muted-foreground">候选图更宽，两张图已等高显示并留边，不裁切、不拉伸。</p>}
      <label className="grid gap-1 text-sm">体型调整说明（可与局部参考图搭配）
        <Textarea value={direction} maxLength={600} rows={3} disabled={Boolean(operation)}
          onChange={event => setDirection(event.currentTarget.value)} placeholder="例如：仅微调大腿内侧的弧度，保持腿长和站距。" />
      </label>
      <div className="grid gap-2 rounded-lg border p-2">
        <div className="text-sm font-medium">局部参考图（可选，1 张）</div>
        <p className="text-xs text-muted-foreground">可以只写文字、只加参考图，或两者一起用。建议裁到要改的部位；图文不一致时，以文字为准。</p>
        {detail?.source && <p className="text-xs text-muted-foreground">{detail.source} · 仅作局部参考</p>}
        {detailImage && <img src={detailImage} alt="将发送的局部参考图" className="max-h-28 max-w-full rounded object-contain" />}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={Boolean(operation)} onClick={() => void run('pick', async () => {
            const photo = await androidStudio.pickImage()
            if ('cancelled' in photo) return
            if (!isStudio3DetailReference(photo.dataUrl)) throw Error('请选择本机 PNG 或 JPEG 图片。')
            setDetail({ original: photo.dataUrl })
          })}>{operation === 'pick' ? '读取中…' : detail ? '从相册更换' : '从相册添加'}</Button>
          <Button type="button" variant="outline" disabled={Boolean(operation)} onClick={() => setChoosingHistory(true)}>
            从生成历史选参考图
          </Button>
          <Button type="button" variant="outline" disabled={Boolean(operation)} onClick={() => setFavoriteSlot('extra')}>
            {operation === 'favorite' ? '读取收藏中…' : '从收藏选'}
          </Button>
          {detail && <>
            <Button type="button" variant="outline" disabled={Boolean(operation)} onClick={() => setCroppingDetail(true)}>
              {detail.cropped ? '重选局部' : '选取局部'}
            </Button>
            {detail.cropped && <Button type="button" variant="ghost" disabled={Boolean(operation)} onClick={() => setDetail({ original: detail.original, source: detail.source })}>恢复整图</Button>}
            <Button type="button" variant="ghost" disabled={Boolean(operation)} onClick={() => setDetail(undefined)}>移除</Button>
          </>}
        </div>
      </div>
      {croppingDetail && detail && <AndroidExtraCrop url={detail.original} onClose={() => setCroppingDetail(false)}
        description="调整四边，仅保留要参考的体型部位。使用局部后，框外像素不会发送。"
        onSave={cropped => { setDetail({ ...detail, cropped }); setCroppingDetail(false) }} />}
      <p className="text-xs text-muted-foreground">先确认裁切没有串格。点击生成时，底图与所选参考图会发送给当前生图厂商，可能产生费用。请先对比，再收录。</p>
      {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
      {error && <AndroidDiagnosticCopy text={diagnostic} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={Boolean(operation) || !crop || (!direction.trim() && !detailImage)}
          onClick={() => void run('generate', async () => {
            if (!crop) return
            const plan = planStudio3ViewEdit(crop, angle, direction, settings, detailImage)
            const image = await generateStudio3ViewEdit(plan, crop.image, androidStudio.generate)
            setCandidate({ id: crypto.randomUUID(), angle, image, prompt: plan.prompt, model: plan.model })
            setSaved(false)
          })}>{operation === 'generate' ? '正在生成…' : `生成${label}候选`}</Button>
        <Button type="button" disabled={Boolean(operation) || !candidate || saved} onClick={() => void run('save', async () => {
          if (!candidate) return
          await appendCharacterArchiveView(assets, item, candidate)
          setSaved(true)
          toast.success(`已追加${label}，原图和其他视角未变。`)
        })}>{operation === 'save' ? '正在收录…' : saved ? '已追加' : '满意，追加到该视角'}</Button>
      </div>
    </DialogContent>
    {choosingHistory && <AndroidHistoryImagePicker currentSource="studio3" pngJpegOnly onClose={() => setChoosingHistory(false)}
      onPick={(url, item) => {
        if (!isStudio3DetailReference(url)) throw Error('历史原图须为 PNG 或 JPEG。')
        setDetail({ original: url, source: historyImageSourceLabel(item.source) })
        setError('')
        setDiagnostic('')
        setChoosingHistory(false)
      }} />}
    {favoriteSlot && <AndroidReferenceFavoritesDialog key={favoriteSlot} slot={favoriteSlot} current={null} canUse safeMode={safeMode}
      extraDescription="只取合成台 1 收藏里的图片，沿用已保存的裁剪，不带入收藏里的参考规则，也不会改动收藏。"
      onBrowseSlot={setFavoriteSlot} onClose={() => setFavoriteSlot(undefined)} onSelect={entry => {
        setFavoriteSlot(undefined)
        void run('favorite', async () => {
          const url = favoriteImage(entry)
          const effective = await prepareFavoriteDetail(url)
          const full = entry.slot === 'extra' ? entry.item.url : undefined
          setDetail(full && full !== url && isStudio3DetailReference(full)
            ? { original: full, cropped: effective, source: '合成台 1 收藏' }
            : { original: effective, source: '合成台 1 收藏' })
        })
      }} />}
  </Dialog>
}
