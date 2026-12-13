import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ImagePlusIcon, LoaderCircleIcon, StarIcon, XIcon } from 'lucide-react'
import { AndroidExtraCrop } from '@/components/studio/AndroidExtraCrop'
import { AndroidHistoryImagePicker, type HistoryImageOption } from '@/components/studio/AndroidHistoryImagePicker'
import { AndroidReferenceFavoritesDialog } from '@/components/studio/AndroidReferenceFavoritesDialog'
import { AndroidImageViewer } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { ANDROID_REFERENCE_LIMIT, androidStudio } from '@/lib/androidStudio'
import { readStudio3History, readStudio3HistoryImage } from '@/lib/androidStudio3'
import { isStudio4Reference, readStudio4HistoryImage, studio4AttachmentImage, studio4Title,
  type Studio4Attachment, type Studio4History } from '@/lib/androidStudio4'
import { toast } from '@/lib/notifications'
import { useStudio } from '@/store/studioStore'

export function Studio4Attachments({ items, history, disabled, onChange }: {
  items: Studio4Attachment[]; history: Studio4History[] | undefined; disabled: boolean;
  onChange: (items: Studio4Attachment[]) => void
}) {
  const [picking, setPicking] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [favorite, setFavorite] = useState<Studio4Attachment | null | undefined>()
  const [crop, setCrop] = useState<Studio4Attachment>()
  const [preview, setPreview] = useState('')
  const live = useRef(false)
  const pickLock = useRef(false)
  const current = useRef({ items, disabled, onChange })
  useLayoutEffect(() => { current.current = { items, disabled, onChange } }, [items, disabled, onChange])
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  const full = items.length >= ANDROID_REFERENCE_LIMIT

  function add(url: string, name: string, cropUrl?: string) {
    const state = current.current
    if (!live.current || state.disabled || state.items.length >= ANDROID_REFERENCE_LIMIT) return false
    if (!isStudio4Reference(url) || (cropUrl && !isStudio4Reference(cropUrl))) {
      toast.error('请选择本机 PNG 或 JPEG 图片')
      return false
    }
    if (state.items.some(item => studio4AttachmentImage(item) === (cropUrl ?? url))) {
      toast.info('这张图已在附件中')
      return false
    }
    state.onChange([...state.items, { id: crypto.randomUUID(), name: name.slice(0, 80), url, ...(cropUrl ? { cropUrl } : {}) }])
    return true
  }

  async function pickAlbum() {
    if (pickLock.current || full || disabled) return
    pickLock.current = true
    setPicking(true)
    try {
      const photo = await androidStudio.pickImage()
      if (!('cancelled' in photo)) add(photo.dataUrl, photo.name.replace(/\.[^.]+$/, '') || '相册图片')
    } catch {
      if (live.current) toast.error('无法读取相册图片，请重试')
    } finally {
      pickLock.current = false
      if (live.current) setPicking(false)
    }
  }

  function update(id: string, values: Partial<Studio4Attachment>) {
    if (!disabled) onChange(items.map(item => item.id === id ? { ...item, ...values } : item))
  }

  return <details open={items.length > 0} className="min-w-0 rounded-lg border px-3 pb-2">
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">附加参考图{items.length > 0 && `（${items.length}）`}</summary>
    <div className="space-y-2 pt-1">
      <p className="text-xs text-muted-foreground">最多 {ANDROID_REFERENCE_LIMIT} 张，按图 1、图 2 的顺序发送。怎么使用附件，由提示词决定。</p>
      {items.map((item, index) => <div key={item.id} className="min-w-0 rounded-xl border border-border/60 bg-background p-1.5">
        <div className="flex items-center gap-2">
          <button type="button" aria-label={`预览附加图：${item.name || index + 1}`} onClick={() => setPreview(studio4AttachmentImage(item))}
            className="flex size-11 shrink-0 cursor-zoom-in items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-ring">
            <img src={studio4AttachmentImage(item)} alt="" className="h-11 w-9 rounded-lg object-cover" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] text-muted-foreground">附加参考 · 图{index + 1}{item.cropUrl ? ' · 局部' : ''}</div>
            <input type="text" defaultValue={item.name} disabled={disabled} maxLength={80} aria-label="图片备注（仅本地）"
              onBlur={event => { if (event.currentTarget.value !== item.name) update(item.id, { name: event.currentTarget.value }) }}
              className="w-full truncate bg-transparent text-xs font-medium outline-none focus:underline" />
          </div>
          <button type="button" disabled={disabled} aria-label={`移除附图 ${item.name || index + 1}`}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
            onClick={() => onChange(items.filter(row => row.id !== item.id))}><XIcon className="size-3.5" /></button>
        </div>
        <div className="flex flex-wrap gap-2 px-1 py-1">
          <Button size="sm" variant="outline" type="button" disabled={disabled} onClick={() => setFavorite(item)}>
            <StarIcon className="size-3.5" />收藏
          </Button>
          <Button size="sm" variant="outline" type="button" disabled={disabled} onClick={() => setCrop(item)}>
            {item.cropUrl ? '重选局部' : '选取局部'}
          </Button>
          {item.cropUrl && <Button size="sm" variant="ghost" type="button" disabled={disabled}
            onClick={() => update(item.id, { cropUrl: undefined })}>恢复整图</Button>}
        </div>
      </div>)}
      <Button type="button" variant="outline" className="min-h-11 w-full border-dashed" disabled={disabled || picking || full}
        onClick={() => void pickAlbum()}>
        {picking ? <LoaderCircleIcon className="size-4 animate-spin" /> : <ImagePlusIcon className="size-4" />}从相册添加参考图
      </Button>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" disabled={disabled || picking || full}
          onClick={() => setShowHistory(true)}>从生成历史选附加图</Button>
        <Button type="button" variant="outline" className="min-h-11" disabled={disabled || picking}
          onClick={() => setFavorite(null)}><StarIcon className="size-4" />附加图片收藏</Button>
      </div>
      {full && <p className="text-xs text-muted-foreground">参考图已达上限，请先移除一张。</p>}
    </div>
    {preview && <AndroidImageViewer open imageUrl={preview} onOpenChange={open => { if (!open) setPreview('') }} />}
    {crop && <AndroidExtraCrop key={crop.id} url={crop.url} onClose={() => setCrop(undefined)}
      onSave={cropUrl => { update(crop.id, { cropUrl }); setCrop(undefined) }} />}
    {favorite !== undefined && <AndroidReferenceFavoritesDialog slot="extra" current={favorite && { slot: 'extra', item: favorite }}
      canUse={!disabled && !full} safeMode extraDescription="点选后添加到当前附件，沿用裁剪，不采用收藏里的参考规则。收藏只保存在本机。"
      onClose={() => setFavorite(undefined)}
      onPickExtra={() => { setFavorite(undefined); void pickAlbum() }}
      onSelect={entry => {
        if (entry.slot === 'extra' && add(entry.item.url, entry.item.name, entry.item.cropUrl)) setFavorite(undefined)
      }} />}
    {showHistory && <Studio4AttachmentHistory own={history} onClose={() => setShowHistory(false)}
      onPick={(url, item) => {
        if (add(url, item.label)) setShowHistory(false)
        else if (!isStudio4Reference(url)) throw Error('Unsupported image')
      }} />}
  </details>
}

function Studio4AttachmentHistory({ own, onClose, onPick }: {
  own: Studio4History[] | undefined; onClose: () => void; onPick: (url: string, item: HistoryImageOption) => void
}) {
  const { history: ordinary } = useStudio()
  const [views, setViews] = useState<HistoryImageOption[]>([])
  useEffect(() => {
    let live = true
    void readStudio3History({ migrateLegacy: false }).then(rows => {
      if (live) setViews(rows.map(row => {
        const read = async () => (await readStudio3HistoryImage(row.id, true)) ?? ''
        return { id: 'studio3:' + row.id, createdAt: row.createdAt, label: row.assetName || '合成台 3', read, readPreview: read }
      }))
    }, () => { if (live) toast.error('暂时无法读取合成台 3 的历史') })
    return () => { live = false }
  }, [])
  const options = [
    ...ordinary.filter(item => isStudio4Reference(item.imageUrl)).map(item => ({
      id: item.id, createdAt: item.createdAt, label: item.recipeSummary, preview: item.imageUrl, read: async () => item.imageUrl,
    })),
    ...views,
    ...(own ?? []).map(item => {
      const read = async () => (await readStudio4HistoryImage(item.id)) ?? ''
      return { id: 'studio4:' + item.id, createdAt: item.createdAt, label: studio4Title(item), read, readPreview: read }
    }),
  ].sort((a, b) => b.createdAt - a.createdAt)
  return <AndroidHistoryImagePicker includeStudio2 options={options} onClose={onClose} onPick={onPick} />
}
