import { AndroidFrontFaceResource } from '@/components/studio/AndroidFrontFaceResource'
import { Studio4SaveResultTemplate } from '@/components/studio/Studio4SaveResultTemplate'
import { StudioResultActions } from '@/components/studio/StudioResultActions'
import { toast } from 'sonner'
import { useResultsPullBack } from '@/components/studio/useResultsPullBack'
import { ANDROID_HOME, readLastAndroidWorkspace } from '@/lib/androidWorkspace'
import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownIcon, ArrowLeftIcon, ImageIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ZoomViewport } from '@/components/common/ZoomViewport'
import { isAndroidStudio } from '@/lib/androidStudio'
import { readStudio2, readStudio2Image, stageStudio2Image, type Studio2History } from '@/lib/androidFixedCharacter'
import { readStudio3History, readStudio3HistoryImage, type Studio3History } from '@/lib/androidStudio3'
import { readStudio4History, readStudio4HistoryImage, type Studio4History } from '@/lib/androidStudio4'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { archivePanelBounds, ARCHIVE_ANGLES } from '@/lib/androidCharacterArchive'
import { listAndroidResults, RESULT_SOURCE_LABEL, RESULT_SOURCES, resultKey, resultTitle, type ResultRow, type ResultSource } from '@/lib/androidResults'
import { useStudio } from '@/store/studioStore'

export const Route = createFileRoute('/results')({
  staticData: { title: '成果' },
  component: () => isAndroidStudio() ? <ResultsPage /> : <Link to="/studio">返回合成台</Link>,
})

const PAGE_SIZE = 12
type Filter = 'all' | ResultSource
type Sources = { fixed: Studio2History[]; views: Studio3History[]; text: Studio4History[]; failed: ResultSource[] }
const day = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function ResultsPage() {
  const { history, hydrated } = useStudio()
  const [more, setMore] = useState<Sources>()
  const [revision, reload] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<string>()
  const grid = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLElement>(null)
  const router = useRouter()
  const goBack = useCallback(() => {
    if (router.history.canGoBack()) router.history.back()
    else void router.navigate({ to: readLastAndroidWorkspace(localStorage)?.to ?? ANDROID_HOME, replace: true })
  }, [router])
  useEffect(() => {
    let live = true
    void Promise.allSettled([readStudio2(), readStudio3History({ migrateLegacy: false }), readStudio4History()]).then(([fixed, views, text]) => {
      if (!live) return
      const readyFixed = fixed.status === 'fulfilled' && (!fixed.value || Array.isArray(fixed.value.history))
      const readyViews = views.status === 'fulfilled' && Array.isArray(views.value)
      setMore({
        fixed: readyFixed && fixed.status === 'fulfilled' ? fixed.value?.history ?? [] : [],
        views: readyViews && views.status === 'fulfilled' ? views.value : [],
        text: text.status === 'fulfilled' ? text.value : [],
        failed: [...(text.status === 'fulfilled' ? [] : ['studio4'] as const), ...(readyFixed ? [] : ['studio2'] as const), ...(readyViews ? [] : ['studio3'] as const)],
      })
    })
    return () => { live = false }
  }, [revision])
  const rows = useMemo(() => listAndroidResults(history, more?.fixed ?? [], more?.views ?? [], more?.text ?? []), [history, more])
  const matching = useMemo(() => filter === 'all' ? rows : rows.filter(row => row.source === filter), [filter, rows])
  const counts = useMemo(() => {
    const counts = { all: rows.length, studio: 0, studio2: 0, studio3: 0, studio4: 0 }
    rows.forEach(row => counts[row.source]++)
    return counts
  }, [rows])
  const pageCount = Math.max(1, Math.ceil(matching.length / PAGE_SIZE))
  const index = Math.min(page, pageCount - 1)
  const current = selected ? matching.findIndex(row => resultKey(row) === selected) : -1
  const preview = matching[current]
  const pullHint = useResultsPullBack(surface, !preview, goBack)
  const busy = !hydrated || !more
  const turnPage = (next: number) => {
    setPage(next)
    grid.current?.scrollIntoView({ block: 'start' })
  }

  return <>
    <section ref={surface} className="min-w-0 flex-1 space-y-3">
      {pullHint && <div aria-hidden="true" className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+3.75rem)] left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-foreground px-3 py-1.5 text-xs text-background shadow">
        <ArrowDownIcon className="size-4" />{pullHint === 'ready' ? '松开返回' : '下拉返回'}
      </div>}
      <div className="flex items-start gap-2">
        <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11 shrink-0"
          aria-label="返回上一页" onClick={goBack} data-no-pull-back><ArrowLeftIcon aria-hidden="true" /></Button>
        <div>
          <h1 className="text-xl font-semibold">成果</h1>
          <p className="mt-1 text-sm text-muted-foreground">只显示本机生成记录。各合成台的历史仍独立保存。</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="按合成台筛选" data-no-pull-back>
        {(['all', ...RESULT_SOURCES] as const).map(key => <Button key={key} type="button"
          variant={filter === key ? 'default' : 'outline'} className="min-h-11" aria-pressed={filter === key}
          onClick={() => { setFilter(key); setPage(0) }}>
          {key === 'all' ? '全部' : RESULT_SOURCE_LABEL[key]}
          {!busy && (key === 'all' ? !more?.failed.length : !more?.failed.includes(key)) && <span className="tabular-nums opacity-75">{counts[key]}</span>}
        </Button>)}
      </div>
      {more?.failed.length ? <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
        <p>暂时读不到{more.failed.map(source => RESULT_SOURCE_LABEL[source]).join('、')}的记录，其他结果仍可查看。</p>
        <Button type="button" variant="outline" onClick={() => { setMore(undefined); reload(n => n + 1) }}>重新读取</Button>
      </div> : null}
      {busy && <p role="status" className="text-sm text-muted-foreground">正在读取本机记录…</p>}
      {!busy && !matching.length && <p className="rounded-xl border p-4 text-sm text-muted-foreground">
        {filter !== 'all' && more.failed.includes(filter) ? '这组本机记录暂无法读取。' : '这里还没有生成结果。'}
      </p>}
      <div ref={grid} className="grid scroll-mt-36 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {matching.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE).map(row => <ResultTile key={resultKey(row)} row={row}
          onOpen={() => setSelected(resultKey(row))} />)}
      </div>
      {pageCount > 1 && <div className="flex items-center justify-between gap-2" aria-label="成果分页" data-no-pull-back>
        <Button type="button" variant="outline" disabled={index === 0} onClick={() => turnPage(index - 1)}>上一页</Button>
        <span className="text-sm tabular-nums" aria-live="polite">{index + 1} / {pageCount} 页</span>
        <Button type="button" variant="outline" disabled={index >= pageCount - 1} onClick={() => turnPage(index + 1)}>下一页</Button>
      </div>}
    </section>
    {preview && <ResultPreview row={preview} index={current} count={matching.length} onClose={() => setSelected(undefined)}
      onStep={direction => {
        const next = matching[current + direction]
        if (next) setSelected(resultKey(next))
      }} />}
  </>
}

function ResultTile({ row, onOpen }: { row: ResultRow; onOpen: () => void }) {
  const target = useRef<HTMLButtonElement>(null)
  const [thumb, setThumb] = useState<string>()
  const direct = row.source === 'studio' && isAndroidLocalImage(row.item.imageUrl) ? row.item.imageUrl : ''
  useEffect(() => {
    if (row.source === 'studio') return
    let active = true
    const load = async () => {
      try {
        if (row.source === 'studio2') {
          const url = await readStudio2Image(row.item.result, true)
          if (active && isAndroidLocalImage(url)) setThumb(url)
        } else {
          const original = row.source === 'studio4' ? await readStudio4HistoryImage(row.item.id) : await readStudio3HistoryImage(row.item.id, true)
          if (!active || !isAndroidLocalImage(original)) return
          const image = await stageStudio2Image(original, true)
          if (active) setThumb(image.thumb)
        }
      } catch { /* Original will be retried on opening this tile. */ }
    }
    let observer: IntersectionObserver | undefined
    if (target.current && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(entries => {
        if (!active || !entries.some(entry => entry.isIntersecting)) return
        observer?.disconnect()
        void load()
      }, { rootMargin: '80px 0px' })
      observer.observe(target.current)
    } else { void load() }
    return () => { active = false; observer?.disconnect() }
  }, [row])
  return <button type="button" ref={target} onClick={onOpen} aria-label={`预览：${resultTitle(row)} · ${RESULT_SOURCE_LABEL[row.source]}`}
    className="min-w-0 space-y-2 rounded-xl border bg-card p-2 text-left focus-visible:outline-2 focus-visible:outline-ring">
    <div className="relative grid aspect-square min-w-0 place-items-center overflow-hidden rounded-lg bg-muted">
      {direct || thumb ? <img className="size-full object-contain" loading="lazy" decoding="async" src={direct || thumb} alt="" />
        : <ImageIcon className="size-6 text-muted-foreground" aria-hidden="true" />}
      {row.source === 'studio3' && <span className="absolute bottom-1 right-1 rounded bg-background/90 px-1.5 py-0.5 text-xs">{row.item.kind === 'character_card' ? '角色卡' : '视角组'}</span>}
    </div>
    <span className="block truncate text-sm font-medium">{resultTitle(row)}</span>
    <span className="block text-xs text-muted-foreground">
      {RESULT_SOURCE_LABEL[row.source]}{row.item.createdAt > 0 && row.item.createdAt <= 8.64e15 ? ' · ' + day.format(row.item.createdAt) : ''}
    </span>
  </button>
}

function ResultPreview({ row, count, index, onClose, onStep }: {
  row: ResultRow; count: number; index: number; onClose: () => void; onStep: (direction: -1 | 1) => void
}) {
  const key = resultKey(row)
  const isTurnaround = row.source === 'studio3' && row.item.kind !== 'character_card'
  const [loaded, setLoaded] = useState<{ key: string; url: string }>()
  const [angled, setAngled] = useState<{ key: string; index: number }>()
  const [crop, setCrop] = useState<{ key: string; index: number; url: string }>()
  const [canSplit, setCanSplit] = useState('')
  const [frontFace, setFrontFace] = useState<string>()
  const [resultTemplate, setResultTemplate] = useState<string>()
  const angle = angled?.key === key ? angled.index : -1
  useEffect(() => {
    let active = true
    const load = async () => {
      const data = row.source === 'studio' ? row.item.imageUrl : row.source === 'studio2' ? await readStudio2Image(row.item.result) : row.source === 'studio4' ? await readStudio4HistoryImage(row.item.id) : await readStudio3HistoryImage(row.item.id, true)
      return isAndroidLocalImage(data) ? data : ''
    }
    void load().then(url => { if (active) setLoaded({ key, url }) }, () => { if (active) setLoaded({ key, url: '' }) })
    return () => { active = false }
  }, [key, row])
  const original = loaded?.key === key ? loaded.url : undefined
  useEffect(() => {
    if (!isTurnaround || !original) return
    let active = true
    const image = new Image()
    image.src = original
    void image.decode().then(() => {
      if (!active) return
      if (image.naturalWidth <= image.naturalHeight) return
      setCanSplit(key)
      if (angle < 0) return
      const bounds = archivePanelBounds(image.naturalWidth, image.naturalHeight, angle)
      const canvas = document.createElement('canvas')
      canvas.width = bounds.width
      canvas.height = bounds.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('无法读取视角')
      ctx.drawImage(image, bounds.x, 0, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height)
      setCrop({ key, index: angle, url: canvas.toDataURL('image/png') })
    }).catch(() => { if (active && angle >= 0) setCrop({ key, index: angle, url: '' }) })
    return () => { active = false }
  }, [isTurnaround, original, key, angle])
  const view = angle === -1 ? original : crop?.key === key && crop.index === angle ? crop.url : undefined
  const goto = row.source === 'studio' ? '/studio' : row.source === 'studio2' ? '/studio2' : row.source === 'studio3' ? '/studio3' : '/studio4'

  return <Dialog open onOpenChange={open => { if (!open) onClose() }}>
    <DialogContent className="flex h-[88dvh] w-[94vw] flex-col gap-2 p-3 sm:max-w-4xl">
      <div className="min-w-0 pr-9">
        <DialogTitle className="truncate">{resultTitle(row)}</DialogTitle>
        <DialogDescription>{RESULT_SOURCE_LABEL[row.source]} · {index + 1} / {count}</DialogDescription>
      </div>
      {isTurnaround && original && canSplit === key && <div className="flex shrink-0 flex-wrap gap-1" role="group" aria-label="选择预览视角">
        {['整张', ...ARCHIVE_ANGLES.map(view => view.label)].map((label, i) => <Button key={label} size="sm"
          type="button" variant={angle === i - 1 ? 'default' : 'outline'} className="min-h-11" aria-pressed={angle === i - 1}
          onClick={() => setAngled({ key, index: i - 1 })}>{label}</Button>)}
      </div>}
      {view ? <ZoomViewport imageUrl={view} alt={angle === -1 ? '本机生成原图' : ARCHIVE_ANGLES[angle].label}
        onStepImage={count > 1 ? onStep : undefined} resetKey={key + ':' + angle} className="min-h-0 flex-1" />
        : <p className="grid flex-1 place-content-center text-sm text-muted-foreground" role="status">
          {view === undefined ? '正在读取本机图片…' : angle !== -1 ? '该视角读取失败，可以切回整张。' : '本机原图不可用。'}
        </p>}
      {isTurnaround && canSplit === key && <p className="text-xs text-muted-foreground">单视角按三格切分，仅预览，不保存为参考图。</p>}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1">
        <div className="flex gap-1">
          <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={index <= 0} onClick={() => onStep(-1)} aria-label="上一张"><span aria-hidden>‹</span></Button>
          <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={index + 1 >= count} onClick={() => onStep(1)} aria-label="下一张"><span aria-hidden>›</span></Button>
        </div>
        <div className="flex gap-1">
          {row.source === 'studio4' && !!row.item.prompt.trim() && <Button type="button" variant="outline" size="sm" className="min-h-11"
            onClick={() => setResultTemplate(row.item.prompt)}>存为模板</Button>}
          {view && row.source !== 'studio4' && (row.source !== 'studio3' || angle === 0) && <StudioResultActions subject={resultTitle(row)} label="更多">
            {close => <Button type="button" variant="outline" onClick={() => close(() => setFrontFace(view))}>存为正脸资源</Button>}
          </StudioResultActions>}
        <Button asChild size="sm" className="min-h-11"><Link to={goto} search={{ result: row.item.id }}>去原记录</Link></Button>
        </div>
      </div>
      {resultTemplate !== undefined && <Studio4SaveResultTemplate prompt={resultTemplate} onClose={() => setResultTemplate(undefined)} />}
      {frontFace && <AndroidFrontFaceResource url={frontFace} onClose={() => setFrontFace(undefined)} onSaved={() => {
        setFrontFace(undefined)
        toast.success('已保存到「人像图库 → 我的素材」')
      }} />}
    </DialogContent>
  </Dialog>
}
