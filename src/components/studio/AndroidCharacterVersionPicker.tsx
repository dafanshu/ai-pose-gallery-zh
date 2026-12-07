import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AndroidImageViewer, isAndroidLocalImage } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { readStudio2Image, type CharacterAsset, type StoredImage } from '@/lib/androidFixedCharacter'

export type CharacterVersionSelection = { assetId: string; version: number }

const PREVIEW_ROLES = [
  { key: 'master', label: '造型母版' },
  { key: 'identity', label: '身份图' },
  { key: 'shape', label: '形体基准' },
] as const
const CARDS_PER_PAGE = 12

export function AndroidCharacterVersionPicker({ assets, selected, onClose, onSelect, onClear, purpose }: {
  assets: CharacterAsset[]; selected: CharacterVersionSelection; onClose: () => void; onSelect: (next: CharacterVersionSelection) => void; onClear?: () => void; purpose?: 'save-new-version'
}) {
  const forSave = purpose === 'save-new-version'
  const choices = assets.filter(asset => asset.versions.length > 0)
  const [page, setPage] = useState(() => Math.max(0, Math.floor(choices.findIndex(asset => asset.id === selected.assetId) / CARDS_PER_PAGE)))
  const pages = Math.max(1, Math.ceil(choices.length / CARDS_PER_PAGE))
  const scroller = useRef<HTMLDivElement>(null)
  const go = (next: number) => { setPage(next); scroller.current?.scrollTo(0, 0) }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="flex max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-3xl flex-col gap-3 p-3 sm:p-5">
      <DialogHeader className="shrink-0 pr-8">
        <DialogTitle>{forSave ? '选择保存对象' : '选择母版版本'}</DialogTitle>
        <DialogDescription>{forSave ? '选择要追加新版本的角色及其参考版本。切换对象会重新带入该版本的身份与形体设置。' : '先在卡片内切换版本和参考图，确认后点「选用」。'}</DialogDescription>
      </DialogHeader>
      <div ref={scroller} className="min-h-0 overflow-y-auto">
        <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-3">
          {choices.slice(page * CARDS_PER_PAGE, (page + 1) * CARDS_PER_PAGE).map(asset =>
            <VersionCard key={asset.id} asset={asset} selected={selected} onSelect={onSelect} />)}
        </div>
        {!choices.length && <p className="p-2 text-sm text-muted-foreground">没有可用的母版版本。</p>}
      </div>
      {pages > 1 && <div className="flex shrink-0 items-center justify-between gap-2 text-xs" aria-label="人物分页">
        <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={page === 0} onClick={() => go(page - 1)}>上一页</Button>
        <span>{page + 1} / {pages} 页</span>
        <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={page + 1 === pages} onClick={() => go(page + 1)}>下一页</Button>
      </div>}
      {onClear && (selected.assetId || forSave) && <div className="flex shrink-0 justify-end border-t pt-2">
        <Button type="button" size="sm" variant="ghost" className="min-h-11" onClick={onClear}>{forSave ? '改为新建角色' : '取消选用当前人物'}</Button>
      </div>}
    </DialogContent>
  </Dialog>
}

function VersionCard({ asset, selected, onSelect }: {
  asset: CharacterAsset; selected: CharacterVersionSelection; onSelect: (next: CharacterVersionSelection) => void
}) {
  const initial = selected.assetId === asset.id ? asset.versions.find(version => version.number === selected.version) : undefined
  const [versionNumber, setVersionNumber] = useState(initial?.number ?? asset.versions.at(-1)!.number)
  const [role, setRole] = useState<(typeof PREVIEW_ROLES)[number]['key']>('master')
  const index = Math.max(0, asset.versions.findIndex(row => row.number === versionNumber))
  const version = asset.versions[index]!
  const step = (delta: -1 | 1) => {
    const next = asset.versions[index + delta]
    if (next) setVersionNumber(next.number)
  }
  const label = PREVIEW_ROLES.find(item => item.key === role)!.label
  const chosen = selected.assetId === asset.id && selected.version === version.number
  return <article className="min-w-0 space-y-2 rounded-lg border p-2" aria-label={asset.name}>
    <h3 className="truncate text-sm font-medium" title={asset.name}>{asset.name}</h3>
    <div className="flex min-h-11 items-center justify-between gap-1" role="group" aria-label="版本">
      {asset.versions.length > 1 && <Button type="button" size="icon" variant="outline"
        className="size-11 shrink-0" aria-label="上一版" disabled={index === 0} onClick={() => step(-1)}>
        <ChevronLeftIcon aria-hidden="true" />
      </Button>}
      <p className="min-w-0 flex-1 text-center text-xs tabular-nums" aria-live="polite">
        <span className="block truncate font-medium">V{version.number}</span>
        {asset.versions.length > 1 && <span className="block text-muted-foreground">{index + 1} / {asset.versions.length}</span>}
      </p>
      {asset.versions.length > 1 && <Button type="button" size="icon" variant="outline"
        className="size-11 shrink-0" aria-label="下一版" disabled={index === asset.versions.length - 1} onClick={() => step(1)}>
        <ChevronRightIcon aria-hidden="true" />
      </Button>}
    </div>
    <AndroidCharacterReferencePreview key={JSON.stringify([version.number, role])} label={label} image={version[role]}
      note={role === 'identity' && version.identity?.id === version.master.id ? '与母版同图' : undefined} />
    <div className="flex flex-wrap gap-1" role="group" aria-label="参考图类型">
      {PREVIEW_ROLES.map(item => <Button key={item.key} type="button" size="sm" className="min-h-10 px-2 text-xs"
        variant={item.key === role ? 'secondary' : 'outline'} aria-pressed={item.key === role}
        onClick={() => setRole(item.key)}>{item.label}</Button>)}
    </div>
    <Button type="button" size="sm" className="min-h-11 w-full" disabled={chosen}
      onClick={() => onSelect({ assetId: asset.id, version: version.number })}>{chosen ? '已选用' : `选用 V${version.number}`}</Button>
  </article>
}

export function AndroidCharacterReferencePreview({ label, image, note, readImage = readStudio2Image, onPreview }: {
  label: string; image?: StoredImage; note?: string; onPreview?: () => void; readImage?: (image: StoredImage, thumbnail?: boolean) => Promise<string | undefined>
}) {
  const [thumb, setThumb] = useState<string>()
  const [thumbFailed, setThumbFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [original, setOriginal] = useState<string>()
  const [originalFailed, setOriginalFailed] = useState(false)

  useEffect(() => {
    if (!image) return
    let current = true
    void readImage(image, true).then(data => {
      if (current && isAndroidLocalImage(data)) setThumb(data)
      else if (current) setThumbFailed(true)
    }, () => { if (current) setThumbFailed(true) })
    return () => { current = false }
  }, [image, readImage])

  useEffect(() => {
    if (!image || !open) return
    let current = true
    void readImage(image).then(data => {
      if (current && isAndroidLocalImage(data)) setOriginal(data)
      else if (current) setOriginalFailed(true)
    }, () => { if (current) setOriginalFailed(true) })
    return () => { current = false }
  }, [image, open, readImage])

  const tile = 'grid h-28 w-full place-items-center rounded bg-muted sm:h-44'
  return <figure className="min-w-0 space-y-1">
    <figcaption className="text-xs font-medium">{label}</figcaption>
    {image ? <button type="button" className={tile} aria-label={'放大查看' + label}
      onClick={onPreview ?? (() => { setOriginal(undefined); setOriginalFailed(false); setOpen(true) })}>
      {thumb ? <img src={thumb} alt={label} className="h-full w-full min-h-0 rounded object-contain" />
        : <span className="px-1 text-center text-xs text-muted-foreground">{thumbFailed ? '预览不可用' : '读取中…'}</span>}
    </button> : <div className={tile}><span className="text-xs text-muted-foreground">未设置</span></div>}
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
    {open && <AndroidImageViewer imageUrl={original ?? ''} open onOpenChange={setOpen}
      loadStatus={originalFailed ? '无法读取本机原图。' : original ? undefined : '正在读取本机原图…'} />}
  </figure>
}
