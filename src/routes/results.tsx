import { Studio3TurnaroundExport } from '@/components/studio/Studio3TurnaroundExport'
import { GalleryManagerDialog, GalleryPublishDialog } from '@/components/studio/AndroidGalleryPublication'
import { readResultPublicationState, RESULT_PUBLICATION_ACTION, RESULT_PUBLICATION_LABEL, type ResultPublicationState } from '@/lib/androidGalleryPublication'
import { Badge } from '@/components/ui/badge'
import { AndroidFrontFaceResource } from '@/components/studio/AndroidFrontFaceResource'
import { HistoryDeleteConfirmation } from '@/components/studio/HistoryDeleteConfirmation'
import { StudioResultActions } from '@/components/studio/StudioResultActions'
import { toast } from 'sonner'
import { useResultsPullBack } from '@/components/studio/useResultsPullBack'
import { ANDROID_HOME, readLastAndroidWorkspace } from '@/lib/androidWorkspace'
import { createFileRoute, Link, useBlocker, useRouter } from '@tanstack/react-router'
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
import { deleteAndroidResult, listAndroidResults, RESULT_SOURCE_LABEL, RESULT_SOURCES, resultKey, resultTitle, type ResultRow, type ResultSource } from '@/lib/androidResults'
import { useAndroidHistoryPrefix } from '@/lib/useAndroidHistory'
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
  const [more, setMore] = useState<Sources>()
  const [revision, reload] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(0)
  // Load ordinary results only for the merged/ordinary view. Read one additional
  // summary so preview swipes can cross a page boundary without exposing buttons.
  const [previewDepth, setPreviewDepth] = useState(0)
  const ordinary = useAndroidHistoryPrefix(Math.max((page + 1) * PAGE_SIZE + 1, previewDepth), filter === 'all' || filter === 'studio', revision)
  const [selected, setSelected] = useState<string>()
  const [deleteTarget, setDeleteTarget] = useState<ResultRow>()
  const [publishTarget, setPublishTarget] = useState<ResultRow>()
  const [galleryManaging, setGalleryManaging] = useState(false)
  const [galleryRevision, refreshGallery] = useState(0)
  const deleting = useRef(false)
  const { deleteHistoryItem, loadHistoryItem } = useStudio()
  const loadPublicationOriginal = useCallback(async () => {
    const row = publishTarget
    if (!row) throw Error('未选择作品')
    const data = row.source === 'studio' ? (await loadHistoryItem(row.item.id))?.imageUrl : row.source === 'studio2' ? await readStudio2Image(row.item.result) : row.source === 'studio4' ? await readStudio4HistoryImage(row.item.id) : await readStudio3HistoryImage(row.item.id, true)
    if (!isAndroidLocalImage(data)) throw Error('本机原图不可用')
    return data
  }, [publishTarget, loadHistoryItem])
  useBlocker({ shouldBlockFn: ({ current, next }) => deleting.current && current.pathname !== next.pathname, enableBeforeUnload: () => deleting.current })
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
  const rows = useMemo(() => listAndroidResults(ordinary.rows ?? [], more?.fixed ?? [], more?.views ?? [], more?.text ?? []), [ordinary.rows, more])
  const matching = useMemo(() => filter === 'all' ? rows : rows.filter(row => row.source === filter), [filter, rows])
  const counts = useMemo(() => {
    const counts = { all: rows.length, studio: 0, studio2: 0, studio3: 0, studio4: 0 }
    rows.forEach(row => counts[row.source]++)
    counts.all += (ordinary.failed ? 0 : ordinary.count) - counts.studio
    counts.studio = ordinary.failed ? 0 : ordinary.count
    return counts
  }, [rows, ordinary.count, ordinary.failed])
  const pageCount = Math.max(1, Math.ceil(counts[filter] / PAGE_SIZE))
  const index = Math.min(page, pageCount - 1)
  const current = selected ? matching.findIndex(row => resultKey(row) === selected) : -1
  const preview = matching[current]
  const pullHint = useResultsPullBack(surface, !preview && !deleteTarget && !publishTarget && !galleryManaging, goBack)
  const busy = !more || ((filter === 'all' || filter === 'studio') && ordinary.pending)
  const turnPage = (next: number) => {
    setPage(next)
    grid.current?.scrollIntoView({ block: 'start' })
  }

  async function remove(row: ResultRow) {
    if (deleting.current) throw Error('正在删除记录')
    deleting.current = true
    try {
      await deleteAndroidResult(row, deleteHistoryItem)
      // Commit first, then remove the matching source from the visible list.
      setMore(previous => previous && ({
        ...previous,
        fixed: row.source === 'studio2' ? previous.fixed.filter(item => item.id !== row.item.id) : previous.fixed,
        views: row.source === 'studio3' ? previous.views.filter(item => item.id !== row.item.id) : previous.views,
        text: row.source === 'studio4' ? previous.text.filter(item => item.id !== row.item.id) : previous.text,
      }))
      setSelected(undefined)
      setPreviewDepth(0)
      setDeleteTarget(undefined)
      reload(n => n + 1)
      toast.success('已删除本机生成记录')
    } finally { deleting.current = false }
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
          <Button type="button" variant="outline" size="sm" className="mt-2 min-h-11" onClick={()=>setGalleryManaging(true)}>作品展管理</Button>
          <p className="mt-1 text-xs text-muted-foreground">发布标记基于本机记录；可在更多操作中查询云端状态。</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="按合成台筛选" data-no-pull-back>
        {(['all', ...RESULT_SOURCES] as const).map(key => <Button key={key} type="button"
          variant={filter === key ? 'default' : 'outline'} className="min-h-11" aria-pressed={filter === key}
          onClick={() => { setFilter(key); setPage(0); setPreviewDepth(0) }}>
          {key === 'all' ? '全部' : RESULT_SOURCE_LABEL[key]}
          {!busy && (key === 'all' ? !more?.failed.length : !more?.failed.includes(key)) && <span className="tabular-nums opacity-75">{counts[key]}</span>}
        </Button>)}
      </div>
      {ordinary.failed && (filter === 'studio' || filter === 'all') && <div role="status">普通合成台历史暂时无法读取。<Button variant="ghost" onClick={() => reload(n => n + 1)}>重新读取</Button></div>}
      {more?.failed.length ? <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
        <p>暂时读不到{more.failed.map(source => RESULT_SOURCE_LABEL[source]).join('、')}的记录，其他结果仍可查看。</p>
        <Button type="button" variant="outline" onClick={() => { setMore(undefined); reload(n => n + 1) }}>重新读取</Button>
      </div> : null}
      {busy && <p role="status" className="text-sm text-muted-foreground">正在读取本机记录…</p>}
      {!busy && !matching.length && <p className="rounded-xl border p-4 text-sm text-muted-foreground">
        {filter !== 'all' && more.failed.includes(filter) ? '这组本机记录暂无法读取。' : '这里还没有生成结果。'}
      </p>}
      <div ref={grid} className="grid scroll-mt-36 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {!busy && matching.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE).map(row => <ResultTile key={resultKey(row)} row={row}
          onOpen={() => setSelected(resultKey(row))} onDelete={() => setDeleteTarget(row)} onPublish={() => setPublishTarget(row)} galleryRevision={galleryRevision} />)}
      </div>
      {pageCount > 1 && <div className="flex items-center justify-between gap-2" aria-label="成果分页" data-no-pull-back>
        <Button type="button" variant="outline" disabled={busy || index === 0} onClick={() => turnPage(index - 1)}>上一页</Button>
        <span className="text-sm tabular-nums" aria-live="polite">{index + 1} / {pageCount} 页</span>
        <Button type="button" variant="outline" disabled={busy || index >= pageCount - 1} onClick={() => turnPage(index + 1)}>下一页</Button>
      </div>}
    </section>
    {publishTarget && <GalleryPublishDialog rowKey={resultKey(publishTarget)} loadOriginal={loadPublicationOriginal} onClose={()=>{setPublishTarget(undefined);refreshGallery(x=>x+1)}} onChanged={()=>refreshGallery(x=>x+1)} />}
    {galleryManaging && <GalleryManagerDialog onClose={()=>setGalleryManaging(false)} onChanged={()=>refreshGallery(x=>x+1)} />}
    {deleteTarget && <HistoryDeleteConfirmation source={RESULT_SOURCE_LABEL[deleteTarget.source]}
      onCancel={() => setDeleteTarget(undefined)} onDelete={() => remove(deleteTarget)} />}
    {preview && <ResultPreview row={preview} index={current} count={counts[filter]} onClose={() => { setSelected(undefined); setPreviewDepth(0) }}
      onStep={direction => {
        const next = matching[current + direction]
        if (next) {
          setSelected(resultKey(next))
          if (direction > 0 && current + 1 >= matching.length - 2) setPreviewDepth(previous => Math.max(previous, matching.length + PAGE_SIZE))
        }
      }} />}
  </>
}

function ResultTile({ row, onOpen, onDelete, onPublish, galleryRevision }: { row: ResultRow; onOpen: () => void; onDelete: () => void; onPublish: () => void; galleryRevision: number }) {
  const target = useRef<HTMLButtonElement>(null)
  const [thumb, setThumb] = useState<string>()
  const [publication, setPublication] = useState<ResultPublicationState>('loading')
  const localKey = resultKey(row)
  useEffect(() => {
    let live = true
    void readResultPublicationState(localKey).then(status => { if (live) setPublication(status) })
    return () => { live = false }
  }, [localKey, galleryRevision])
  const { loadHistoryItem } = useStudio()
  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        if (row.source === 'studio') {
          const url = (await loadHistoryItem(row.item.id))?.imageUrl
          if (active && isAndroidLocalImage(url)) setThumb(url)
        } else if (row.source === 'studio2') {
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
  }, [row, loadHistoryItem])
  return <article className="min-w-0 rounded-xl border bg-card p-2">
    <button type="button" ref={target} onClick={onOpen} aria-label={`预览：${resultTitle(row)} · ${RESULT_SOURCE_LABEL[row.source]}`}
    className="block w-full min-w-0 space-y-2 text-left focus-visible:outline-2 focus-visible:outline-ring">
    <div className="relative grid aspect-square min-w-0 place-items-center overflow-hidden rounded-lg bg-muted">
      {thumb ? <img className="size-full object-contain" loading="lazy" decoding="async" src={thumb} alt="" />
        : <ImageIcon className="size-6 text-muted-foreground" aria-hidden="true" />}
      {row.source === 'studio3' && <span className="absolute bottom-1 right-1 rounded bg-background/90 px-1.5 py-0.5 text-xs">{row.item.kind === 'character_card' ? '角色卡' : '视角组'}</span>}
    </div>
    <span className="block truncate text-sm font-medium">{resultTitle(row)}</span>
    <span className="block text-xs text-muted-foreground">
      {RESULT_SOURCE_LABEL[row.source]}{row.item.createdAt > 0 && row.item.createdAt <= 8.64e15 ? ' · ' + day.format(row.item.createdAt) : ''}
    </span>
    </button>
    <div className="mt-1 flex min-w-0 flex-wrap items-center justify-between gap-x-1 gap-y-0">
      <Badge variant="outline" data-gallery-state={publication} aria-label={`作品展：${RESULT_PUBLICATION_LABEL[publication]}`}
        className={publication === 'published' ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
          : publication === 'pending' || publication === 'unavailable' ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
          : publication === 'withdrawn' ? 'border-border bg-muted text-foreground'
          : 'text-muted-foreground'}>
        {RESULT_PUBLICATION_LABEL[publication]}
      </Badge>
      <StudioResultActions subject={resultTitle(row)}>{close => <>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => close(onPublish)}>{RESULT_PUBLICATION_ACTION[publication]}</Button>
        <Button type="button" variant="outline" className="min-h-11 text-destructive"
          onClick={() => close(onDelete)}>删除本机记录</Button>
      </>}</StudioResultActions>
    </div>
  </article>
}

function ResultPreview({ row, count, index, onClose, onStep }: {
  row: ResultRow; count: number; index: number; onClose: () => void; onStep: (direction: -1 | 1) => void
}) {
  const key = resultKey(row)
  const { loadHistoryItem } = useStudio()
  const isTurnaround = row.source === 'studio3' && row.item.kind !== 'character_card'
  const [loaded, setLoaded] = useState<{ key: string; url: string }>()
  const [angled, setAngled] = useState<{ key: string; index: number }>()
  const [crop, setCrop] = useState<{ key: string; index: number; url: string }>()
  const [canSplit, setCanSplit] = useState('')
  const [frontFace, setFrontFace] = useState<string>()
  const angle = angled?.key === key ? angled.index : -1
  useEffect(() => {
    let active = true
    const load = async () => {
      const data = row.source === 'studio' ? (await loadHistoryItem(row.item.id))?.imageUrl : row.source === 'studio2' ? await readStudio2Image(row.item.result) : row.source === 'studio4' ? await readStudio4HistoryImage(row.item.id) : await readStudio3HistoryImage(row.item.id, true)
      return isAndroidLocalImage(data) ? data : ''
    }
    void load().then(url => { if (active) setLoaded({ key, url }) }, () => { if (active) setLoaded({ key, url: '' }) })
    return () => { active = false }
  }, [key, row, loadHistoryItem])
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
        <DialogTitle className="truncate">{row.source === 'studio4' ? '图片预览' : resultTitle(row)}</DialogTitle>
        <DialogDescription>{RESULT_SOURCE_LABEL[row.source]}{row.source !== 'studio4' && ` · ${index + 1} / ${count}`}</DialogDescription>
      </div>
      {isTurnaround && original && canSplit === key && <div className="flex shrink-0 flex-wrap gap-1" role="group" aria-label="选择预览视角">
        {['整张', ...ARCHIVE_ANGLES.map(view => view.label)].map((label, i) => <Button key={label} size="sm"
          type="button" variant={angle === i - 1 ? 'default' : 'outline'} className="min-h-11" aria-pressed={angle === i - 1}
          onClick={() => setAngled({ key, index: i - 1 })}>{label}</Button>)}
      </div>}
      {view ? <ZoomViewport imageUrl={view} alt={angle === -1 ? '本机生成原图' : ARCHIVE_ANGLES[angle].label}
        onStepImage={count > 1 ? onStep : undefined} onDismiss={row.source === 'studio4' ? onClose : undefined} resetKey={key + ':' + angle} className="min-h-0 flex-1" />
        : <p className="grid flex-1 place-content-center text-sm text-muted-foreground" role="status">
          {view === undefined ? '正在读取本机图片…' : angle !== -1 ? '该视角读取失败，可以切回整张。' : '本机原图不可用。'}
        </p>}
      {isTurnaround && canSplit === key && <p className="text-xs text-muted-foreground">单视角按三格切分，仅预览，不保存为参考图。</p>}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1">
        {row.source !== 'studio4' && <div className="flex gap-1">
          <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={index <= 0} onClick={() => onStep(-1)} aria-label="上一张"><span aria-hidden>‹</span></Button>
          <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={index + 1 >= count} onClick={() => onStep(1)} aria-label="下一张"><span aria-hidden>›</span></Button>
        </div>}
        <div className="ml-auto flex flex-wrap gap-1">
          {isTurnaround && angle === -1 && <Studio3TurnaroundExport key={key} id={row.item.id} original={original} />}
          {view && row.source !== 'studio4' && (row.source !== 'studio3' || angle === 0) && <StudioResultActions subject={resultTitle(row)} label="更多">
            {close => <Button type="button" variant="outline" onClick={() => close(() => setFrontFace(view))}>存为正脸资源</Button>}
          </StudioResultActions>}
        <Button asChild size="sm" className="min-h-11"><Link to={goto} search={{ result: row.item.id }}>去原记录</Link></Button>
        </div>
      </div>
      {frontFace && <AndroidFrontFaceResource url={frontFace} onClose={() => setFrontFace(undefined)} onSaved={() => {
        setFrontFace(undefined)
        toast.success('已保存到「人像图库 → 我的素材」')
      }} />}
    </DialogContent>
  </Dialog>
}
