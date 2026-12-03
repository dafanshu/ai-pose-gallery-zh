import { createFileRoute, Link, useBlocker } from '@tanstack/react-router'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AndroidImageViewer, AndroidSaveImage, isAndroidLocalImage } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { readStudio2, readStudio2Image, type CharacterAsset, type StoredImage, type Studio2State } from '@/lib/androidFixedCharacter'
import { createStudio3Result, generateStudio3, planStudio3, readStudio3Result, TURNAROUND_PROMPT, writeStudio3Result, type Studio3Result } from '@/lib/androidStudio3'
import { androidStudio, getAndroidProvider, isAndroidStudio } from '@/lib/androidStudio'
import { copyStudioPrompt } from '@/lib/copyStudioPrompt'
import { toast } from '@/lib/notifications'

export const Route = createFileRoute('/studio3')({
  component: () => isAndroidStudio() ? <Studio3Page /> : <Link to="/studio">返回合成台</Link>,
})

type Selection = { assetId: string; version: number }

const PREVIEW_ROLES = [
  { key: 'master', label: '造型母版' },
  { key: 'identity', label: '身份图' },
  { key: 'shape', label: '形体基准' },
] as const
const CARDS_PER_PAGE = 12

function Studio3Page() {
  const [state, setState] = useState<Studio2State>()
  const [loading, setLoading] = useState(true)
  const [selection, setSelection] = useState<Selection>({ assetId: '', version: 0 })
  const [pickerOpen, setPickerOpen] = useState(false)
  const [result, setResult] = useState<Studio3Result>()
  const [showResult, setShowResult] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const live = useRef(false)
  const asset = state?.assets.find(row => row.id === selection.assetId)
  const version = asset?.versions.find(row => row.number === selection.version)
  const master = version?.master
  const provider = getAndroidProvider(state?.draft.provider ?? 'gpt')

  useBlocker({
    shouldBlockFn: ({ current, next }) => pending.current && current.pathname !== next.pathname,
    enableBeforeUnload: () => pending.current,
  })

  useEffect(() => {
    live.current = true
    let current = true
    void readStudio2().then(saved => {
      if (!current) return
      if (saved && (saved.schema !== 1 || !Array.isArray(saved.assets))) throw Error('无法读取造型母版')
      setState(saved)
      const preferred = saved?.assets.find(row => row.id === saved?.draft.assetId) ?? saved?.assets[0]
      const preferredVersion = preferred?.versions.find(row => row.number === saved?.draft.version) ?? preferred?.versions.at(-1)
      setSelection({ assetId: preferred?.id ?? '', version: preferredVersion?.number ?? 0 })
    }).catch(() => { if (current) setError('无法读取造型母版，请先到合成台 2 核对本机人物资源。') })
      .finally(() => { if (current) setLoading(false) })
    void readStudio3Result().then(saved => { if (current) setResult(previous => previous ?? saved) }, () => {})
    return () => { current = false; live.current = false }
  }, [])

  const generate = async () => {
    if (!asset || !version || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const plan = planStudio3(version.master, state?.draft)
      const dataUrl = await generateStudio3(plan, readStudio2Image, androidStudio.generate)
      const entry = createStudio3Result(asset.name, version.number, dataUrl)
      if (live.current) setResult(entry)
      try { await writeStudio3Result(entry) }
      catch { if (live.current) setError('三视图已生成，但本机没能保留结果。请先保存到相册。') }
    } catch (failure) {
      if (live.current) {
        const message = (failure as { message?: unknown } | null)?.message
        setError(typeof message === 'string' ? message : '未能生成三视图，不会自动重试。')
      }
    } finally {
      pending.current = false
      if (live.current) setBusy(false)
    }
  }

  return <>
    <header className="space-y-1">
      <h1 className="text-xl font-semibold">合成台 3 · 角色三视图</h1>
      <p className="text-sm text-muted-foreground">从造型母版生成正面、左侧面、背面。保留同一动作、服饰和形体，只改变观察角度。</p>
    </header>
    <section className="min-w-0 space-y-3 rounded-lg border p-3">
      <h2 className="text-sm font-semibold">造型母版</h2>
      {loading ? <p role="status" className="text-sm">正在读取本机母版…</p> : !state?.assets.length ?
        <p className="text-sm text-muted-foreground">本机还没有已保存的造型母版。<Link to="/studio2" search={{ source: undefined }} className="text-primary underline">去合成台 2 建立母版</Link></p> :
        <div className="flex min-w-0 items-center justify-between gap-3">
          <p className="min-w-0 break-words text-sm" aria-label="当前母版版本">
            {asset && version ? `${asset.name} · V${version.number}` : '尚未选用母版'}
          </p>
          <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={busy} onClick={() => setPickerOpen(true)}>
            选择母版版本
          </Button>
        </div>}
      {pickerOpen && state && <VersionPicker assets={state.assets} selected={selection} onClose={() => setPickerOpen(false)}
        onSelect={next => { setSelection(next); setPickerOpen(false) }} />}
      {version && <div key={JSON.stringify([asset?.id, version.number])} className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="当前版本的参考图">
        <ReferencePreview label="造型母版" image={version.master} note="用于生成" />
        <ReferencePreview label="身份图" image={version.identity} note={version.identity?.id === version.master.id ? '与母版同图' : '仅供核对'} />
        <ReferencePreview label="形体基准" image={version.shape} note={version.shape ? '仅供核对' : undefined} />
      </div>}
      <p className="text-xs text-muted-foreground">生成时只发送造型母版，身份图和形体基准仅在本机预览。全身母版保留头脚，半身母版不补画。沿用合成台 2 的生图厂商：{provider?.name ?? 'OpenAI GPT Image'}。</p>
      <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={!master || busy || loading} onClick={() => void generate()}>
        {busy ? '正在生成三视图…' : '生成三视图'}
      </Button>
      {error && <p role="alert" className="whitespace-pre-wrap break-words text-sm text-destructive">{error}</p>}
    </section>
    {result && <section className="min-w-0 space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">最近一次结果 · {result.assetName} V{result.version}</h2>
        <AndroidSaveImage key={result.id} dataUrl={result.dataUrl} name={`turnaround-${result.createdAt}.png`} albumKey={`studio3:${result.id}`} />
      </div>
      <button type="button" className="block w-full rounded border p-1" aria-label="放大查看三视图" onClick={() => setShowResult(true)}>
        <img className="mx-auto max-h-[65dvh] w-full object-contain" src={result.dataUrl} alt="角色三视图，从左到右为正面、左侧面、背面" />
      </button>
      <p className="text-xs text-muted-foreground">请对照母版验收姿势、服装和比例。侧背面不可见细节由模型补全，不是精确测绘图。</p>
      {showResult && <AndroidImageViewer imageUrl={result.dataUrl} open onOpenChange={setShowResult} albumKey={`studio3:${result.id}`} />}
    </section>}
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer">查看三视图提示词</summary>
      <Button type="button" variant="outline" size="sm" className="my-2 min-h-11" onClick={() =>
        void copyStudioPrompt(TURNAROUND_PROMPT).then(() => toast.success('已复制提示词'), () => toast.error('无法写入剪贴板，可手动复制'))
      }>复制提示词</Button>
      <p className="whitespace-pre-wrap text-sm text-muted-foreground">{TURNAROUND_PROMPT}</p>
    </details>
  </>
}

function VersionPicker({ assets, selected, onClose, onSelect }: {
  assets: CharacterAsset[]; selected: Selection; onClose: () => void; onSelect: (next: Selection) => void
}) {
  const choices = assets.filter(asset => asset.versions.length > 0)
  const [page, setPage] = useState(() => Math.max(0, Math.floor(choices.findIndex(asset => asset.id === selected.assetId) / CARDS_PER_PAGE)))
  const pages = Math.max(1, Math.ceil(choices.length / CARDS_PER_PAGE))
  const scroller = useRef<HTMLDivElement>(null)
  const go = (next: number) => { setPage(next); scroller.current?.scrollTo(0, 0) }
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="flex max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-3xl flex-col gap-3 p-3 sm:p-5">
      <DialogHeader className="shrink-0 pr-8">
        <DialogTitle>选择母版版本</DialogTitle>
        <DialogDescription>先在卡片内切换版本和参考图，确认后点「选用」。</DialogDescription>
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
    </DialogContent>
  </Dialog>
}

function VersionCard({ asset, selected, onSelect }: {
  asset: CharacterAsset; selected: Selection; onSelect: (next: Selection) => void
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
    <ReferencePreview key={JSON.stringify([version.number, role])} label={label} image={version[role]}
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

function ReferencePreview({ label, image, note }: { label: string; image?: StoredImage; note?: string }) {
  const [thumb, setThumb] = useState<string>()
  const [thumbFailed, setThumbFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [original, setOriginal] = useState<string>()
  const [originalFailed, setOriginalFailed] = useState(false)

  useEffect(() => {
    if (!image) return
    let current = true
    void readStudio2Image(image, true).then(data => {
      if (current && isAndroidLocalImage(data)) setThumb(data)
      else if (current) setThumbFailed(true)
    }, () => { if (current) setThumbFailed(true) })
    return () => { current = false }
  }, [image])

  useEffect(() => {
    if (!image || !open) return
    let current = true
    void readStudio2Image(image).then(data => {
      if (current && isAndroidLocalImage(data)) setOriginal(data)
      else if (current) setOriginalFailed(true)
    }, () => { if (current) setOriginalFailed(true) })
    return () => { current = false }
  }, [image, open])

  const tile = 'grid h-28 w-full place-items-center rounded bg-muted sm:h-44'
  return <figure className="min-w-0 space-y-1">
    <figcaption className="text-xs font-medium">{label}</figcaption>
    {image ? <button type="button" className={tile} aria-label={'放大查看' + label}
      onClick={() => { setOriginal(undefined); setOriginalFailed(false); setOpen(true) }}>
      {thumb ? <img src={thumb} alt={label} className="h-full w-full min-h-0 rounded object-contain" />
        : <span className="px-1 text-center text-xs text-muted-foreground">{thumbFailed ? '预览不可用' : '读取中…'}</span>}
    </button> : <div className={tile}><span className="text-xs text-muted-foreground">未设置</span></div>}
    {note && <p className="text-xs text-muted-foreground">{note}</p>}
    {open && <AndroidImageViewer imageUrl={original ?? ''} open onOpenChange={setOpen}
      loadStatus={originalFailed ? '无法读取原图，请到合成台 2 核对。' : original ? undefined : '正在读取本机原图…'} />}
  </figure>
}
