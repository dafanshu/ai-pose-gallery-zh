import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { readStudio2, readStudio2Image } from '@/lib/androidFixedCharacter'
import { readStudio3History, readStudio3HistoryImage, studio3ResultLabel } from '@/lib/androidStudio3'
import { readStudio4History, readStudio4HistoryImage, studio4Title } from '@/lib/androidStudio4'
import { useStudio } from '@/store/studioStore'
import { useAndroidHistoryPrefix } from '@/lib/useAndroidHistory'

const SOURCES = ['studio', 'studio2', 'studio3', 'studio4'] as const
export type HistoryImageSource = typeof SOURCES[number]
export const historyImageSourceLabel = (source: HistoryImageSource) => '合成台 ' + (SOURCES.indexOf(source) + 1)

export interface HistoryImageOption {
  source: HistoryImageSource
  id: string
  createdAt: number
  label: string
  preview?: string
  readPreview?: () => Promise<string>
  read: () => Promise<string>
}

function Preview({ item }: { item: HistoryImageOption }) {
  const [loaded, setLoaded] = useState('')
  useEffect(() => {
    let active = true
    if (!item.preview && item.readPreview) void item.readPreview().then(url => { if (active) setLoaded(url) }, () => {})
    return () => { active = false }
  }, [item])
  const src = item.preview || loaded
  return isAndroidLocalImage(src) ? <img src={src} alt="" loading="lazy" decoding="async" className="aspect-square w-full rounded object-contain" /> : null
}

async function readOtherHistory(source: Exclude<HistoryImageSource, 'studio'>): Promise<HistoryImageOption[]> {
  if (source === 'studio2') return ((await readStudio2())?.history ?? []).map(item => ({
    source, id: 'studio2:' + item.id, createdAt: item.createdAt, label: '合成台 2 · ' + item.id.slice(0, 8),
    read: () => readStudio2Image(item.result), readPreview: () => readStudio2Image(item.result, true),
  }))
  if (source === 'studio3') return (await readStudio3History({ migrateLegacy: false })).map(item => {
    const read = async () => (await readStudio3HistoryImage(item.id, true)) ?? ''
    return { source, id: 'studio3:' + item.id, createdAt: item.createdAt, label: item.assetName + ' · ' + studio3ResultLabel(item), read, readPreview: read }
  })
  return (await readStudio4History()).map(item => {
    const read = async () => (await readStudio4HistoryImage(item.id)) ?? ''
    return { source, id: 'studio4:' + item.id, createdAt: item.createdAt, label: studio4Title(item), read, readPreview: read }
  })
}

export function AndroidHistoryImagePicker({ currentSource, pngJpegOnly = false, onClose, onPick }: {
  currentSource: HistoryImageSource; pngJpegOnly?: boolean; onClose: () => void
  onPick: (url: string, item: HistoryImageOption) => void | Promise<void>
}) {
  const [source, setSource] = useState(currentSource)
  const [page, setPage] = useState(0)
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState('')
  const [other, setOther] = useState<{ source: HistoryImageSource; rows?: HistoryImageOption[] }>()
  useEffect(() => {
    if (source === 'studio') return
    let active = true
    void readOtherHistory(source).then(rows => {
      if (active) setOther({ source, rows: rows.sort((a, b) => b.createdAt - a.createdAt) })
    }, () => { if (active) setOther({ source }) })
    return () => { active = false }
  }, [source])
  const pageSize = 9
  const { loadHistoryItem } = useStudio()
  const ordinary = useAndroidHistoryPrefix((page + 1) * pageSize, source === 'studio', 0, pngJpegOnly ? 'png-jpeg' : 'images')
  const ordinaryOptions = useMemo(() => (ordinary.rows ?? []).map((item): HistoryImageOption => {
    const read = async () => (await loadHistoryItem(item.id))?.imageUrl ?? ''
    return { source: 'studio', id: item.id, createdAt: item.createdAt, label: item.recipeSummary, read, readPreview: read }
  }), [ordinary.rows, loadHistoryItem])
  const loading = source === 'studio' ? ordinary.pending : other?.source !== source
  const failed = source === 'studio' ? ordinary.failed : other?.source === source && !other.rows
  const rows = source === 'studio' ? ordinaryOptions : (other?.source === source ? other.rows ?? [] : [])
  const count = source === 'studio' && !failed ? ordinary.count : rows.length
  const last = Math.max(0, Math.ceil(count / pageSize) - 1)
  const index = Math.min(page, last)
  const choose = async (item: HistoryImageOption) => {
    if (pending) return
    setPending(true)
    setProblem('')
    try {
      const url = await item.read()
      if (!isAndroidLocalImage(url)) throw new Error('原图不在本机，请另选一张。')
      if (pngJpegOnly && !/^data:image\/(?:png|jpeg);base64,/i.test(url)) throw Error('此槽位只支持 PNG 或 JPEG。')
      await onPick(url, item)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : '无法使用这张本机原图，请另选一张。')
    } finally { setPending(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose() }}>
    <DialogContent className="max-h-[88dvh] w-[94vw] overflow-y-auto">
      <DialogTitle>从生成历史选图</DialogTitle>
      <DialogDescription>使用本机原图，不需要先导出到相册。</DialogDescription>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="历史来源">
        {SOURCES.map(option => <Button key={option} type="button" className="min-h-11 min-w-0"
          aria-pressed={source === option} disabled={pending} variant={source === option ? 'default' : 'outline'}
          onClick={() => {
            if (source === option) return
            setOther(undefined); setPage(0); setProblem(''); setSource(option)
          }}>{historyImageSourceLabel(option)}</Button>)}
      </div>
      {loading && <p role="status">正在读取本页生成图…</p>}
      {failed && <p role="status">此合成台的历史暂时无法读取，可尝试切换来源。</p>}
      {!loading && !failed && rows.length === 0 && <p className="text-sm text-muted-foreground">没有可用的本机生成图。</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {!loading && rows.slice(index * pageSize, (index + 1) * pageSize).map(item =>
          <button key={item.id} type="button" disabled={pending} onClick={() => void choose(item)}
            className="min-w-0 overflow-hidden rounded-lg border p-1 text-left disabled:opacity-60">
            <Preview item={item} />
            <span className="block truncate text-xs">{item.label}</span>
            <span className="block text-xs text-muted-foreground">{new Date(item.createdAt).toLocaleString()}</span>
          </button>)}
      </div>
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
      {last > 0 && <div className="flex items-center justify-between gap-2">
        <Button variant="outline" type="button" disabled={pending || loading || index === 0} onClick={() => setPage(index - 1)}>上一页</Button>
        <span className="text-sm">{index + 1} / {last + 1} 页</span>
        <Button variant="outline" type="button" disabled={pending || loading || index === last} onClick={() => setPage(index + 1)}>下一页</Button>
      </div>}
    </DialogContent>
  </Dialog>
}
