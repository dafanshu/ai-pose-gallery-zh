import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { readStudio2, readStudio2Image } from '@/lib/androidFixedCharacter'

import { useStudio } from '@/store/studioStore'
import { useAndroidHistoryPrefix } from '@/lib/useAndroidHistory'

export interface HistoryImageOption {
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

export function AndroidHistoryImagePicker({ options, includeOrdinary = false, ordinaryPngJpegOnly = false, includeStudio2 = false, onClose, onPick }: {
  options: HistoryImageOption[]; includeOrdinary?: boolean; ordinaryPngJpegOnly?: boolean; includeStudio2?: boolean; onClose: () => void
  onPick: (url: string, item: HistoryImageOption) => void | Promise<void>
}) {
  const [page, setPage] = useState(0)
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState('')
  const [fixedOptions, setFixedOptions] = useState<HistoryImageOption[]>([])
  useEffect(() => {
    if (!includeStudio2) return
    let active = true
    void readStudio2().then(state => {
      if (!active) return
      setFixedOptions((state?.history ?? []).map(item => ({
        id: 'studio2:' + item.id, createdAt: item.createdAt, label: '合成台 2',
        read: () => readStudio2Image(item.result), readPreview: () => readStudio2Image(item.result, true),
      })))
    }, () => { if (active) setProblem('暂时无法读取合成台 2 历史，仍可选普通合成台记录。') })
    return () => { active = false }
  }, [includeStudio2])
  const pageSize = 9
  const { loadHistoryItem } = useStudio()
  const ordinary = useAndroidHistoryPrefix((page + 1) * pageSize, includeOrdinary, 0, ordinaryPngJpegOnly ? 'png-jpeg' : 'images')
  const ordinaryOptions = useMemo(() => (ordinary.rows ?? [])
    .map(item => {
      const read = async () => (await loadHistoryItem(item.id))?.imageUrl ?? ''
      return { id: item.id, createdAt: item.createdAt, label: item.recipeSummary, read, readPreview: read }
    }), [ordinary.rows, loadHistoryItem])
  const loading = includeOrdinary && ordinary.pending
  const rows = useMemo(() => [...ordinaryOptions, ...options, ...fixedOptions].sort((a, b) => b.createdAt - a.createdAt), [ordinaryOptions, options, fixedOptions])
  const last = Math.max(0, Math.ceil(((ordinary.failed ? 0 : ordinary.count) + options.length + fixedOptions.length) / pageSize) - 1)
  const index = Math.min(page, last)
  const choose = async (item: HistoryImageOption) => {
    if (pending) return
    setPending(true)
    setProblem('')
    try {
      const url = await item.read()
      if (!isAndroidLocalImage(url)) throw new Error('原图不在本机，请另选一张。')
      await onPick(url, item)
    } catch {
      setProblem('无法使用这张本机原图，请另选一张。')
    } finally { setPending(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose() }}>
    <DialogContent className="max-h-[88dvh] w-[94vw] overflow-y-auto">
      <DialogTitle>从生成历史选图</DialogTitle>
      <DialogDescription>使用本机原图，不需要先导出到相册。</DialogDescription>
      {loading && <p role="status">正在读取本页生成图…</p>}
      {includeOrdinary && ordinary.failed && <p role="status">普通合成台历史暂时无法读取。</p>}
      {!loading && rows.length === 0 && <p className="text-sm text-muted-foreground">没有可用的本机生成图。</p>}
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
