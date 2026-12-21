import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { ARCHIVE_ANGLES, appendCharacterArchiveView, type ArchiveAngle } from '@/lib/androidCharacterArchive'
import type { CharacterAsset } from '@/lib/androidFixedCharacter'
import { androidStudio } from '@/lib/androidStudio'
import type { Studio3History, Studio3Settings } from '@/lib/androidStudio3'
import { cropStudio3View, generateStudio3ViewEdit, planStudio3ViewEdit, studio3ComparisonImageFraction } from '@/lib/androidStudio3ViewEdit'
import { androidDiagnosticSummary } from '@/lib/androidGenerationDiagnostics'
import { toast } from '@/lib/notifications'
import { AndroidDiagnosticCopy } from './AndroidDiagnosticCopy'

type Candidate = { id: string; angle: ArchiveAngle; image: string; prompt: string; model: string }

export function Studio3ViewEdit({ item, original, failed, assets, settings, close, onBusy }: {
  item: Studio3History; original?: string; failed?: boolean; assets: CharacterAsset[]; settings?: Studio3Settings
  close: () => void; onBusy: (busy: boolean) => void
}) {
  const [angle, setAngle] = useState<ArchiveAngle>('front')
  const [direction, setDirection] = useState('')
  const [crop, setCrop] = useState<Awaited<ReturnType<typeof cropStudio3View>>>()
  const [candidate, setCandidate] = useState<Candidate>()
  const [candidateSize, setCandidateSize] = useState<{ id: string; width: number; height: number }>()
  const [saved, setSaved] = useState(false)
  const [operation, setOperation] = useState<'generate' | 'save'>()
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

  const run = async (kind: 'generate' | 'save', work: () => Promise<void>) => {
    if (pending.current) return
    pending.current = true
    onBusy(true)
    setOperation(kind)
    setError('')
    setDiagnostic('')
    try { await work() }
    catch (failure) {
      setError(failure instanceof Error ? failure.message : kind === 'generate' ? '生图失败，未自动重试。' : '保存失败，候选图仍保留。')
      if (kind === 'generate') setDiagnostic(androidDiagnosticSummary(failure))
    } finally {
      pending.current = false
      onBusy(false)
      setOperation(undefined)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !pending.current) close() }}>
    <DialogContent className="max-h-[88dvh] w-[calc(100%-1.5rem)] overflow-y-auto p-3 sm:p-5">
      <DialogHeader className="pr-8">
        <DialogTitle>单视角修体型</DialogTitle>
        <DialogDescription>{item.assetName} · V{item.version}。根据三视图左、中、右取对应一格，只发送该格和提示词。</DialogDescription>
      </DialogHeader>
      <fieldset disabled={Boolean(operation)} className="grid grid-cols-3 gap-2" aria-label="选择要微调的视角">
        {ARCHIVE_ANGLES.map(view => <Button type="button" key={view.key} className="min-h-11 px-1"
          variant={view.key === angle ? 'secondary' : 'outline'} aria-pressed={view.key === angle} onClick={() => {
            if (angle === view.key) return
            setCrop(undefined); setCropError(''); setError(''); setDiagnostic(''); setCandidate(undefined); setSaved(false); setAngle(view.key)
          }}>{view.label}</Button>)}
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <figure className="grid min-w-0 grid-rows-[1fr_auto] rounded border p-1 text-center text-xs">
          <figcaption className="mb-1">参考 · {label}</figcaption>
          <div className="mx-auto flex min-w-0 items-center justify-center rounded bg-muted" style={frameStyle}>
            {crop ? <img className="block w-auto max-w-full object-contain" style={imageStyle} src={crop.image} alt={`本次唯一参考图：${label}`} />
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
      <label className="grid gap-1 text-sm">体型调整说明
        <Textarea value={direction} maxLength={600} rows={3} disabled={Boolean(operation)}
          onChange={event => setDirection(event.currentTarget.value)} placeholder="例如：仅微调大腿内侧的弧度，保持腿长和站距。" />
      </label>
      <p className="text-xs text-muted-foreground">先确认裁切没有串格。生成可能产生费用；请对照候选确认姿势、服饰和机位未变，再收录。</p>
      {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
      {error && <AndroidDiagnosticCopy text={diagnostic} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" disabled={Boolean(operation) || !crop || !direction.trim()}
          onClick={() => void run('generate', async () => {
            if (!crop) return
            const plan = planStudio3ViewEdit(crop, angle, direction, settings)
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
  </Dialog>
}
