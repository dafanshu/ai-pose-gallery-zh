import { useEffect, useRef, useState } from 'react'
import { useStudio } from '@/store/studioStore'
import { HISTORY_READ_BATCH, type AndroidHistorySummary } from './androidHistoryRecords'
import type { GenerationHistoryItem } from '@/types/gallery'

export const NO_HISTORY_IDS: readonly string[] = []

export function useAndroidHistoryRows(ids: readonly string[]) {
  const { loadHistoryPage } = useStudio()
  const [loaded, setLoaded] = useState<{ ids: readonly string[]; rows?: (GenerationHistoryItem | undefined)[] }>()
  useEffect(() => {
    if (!ids.length) return
    let live = true
    void loadHistoryPage(ids).then(rows => { if (live) setLoaded({ ids, rows }) }, () => { if (live) setLoaded({ ids }) })
    return () => { live = false }
  }, [ids, loadHistoryPage])
  return { rows: loaded?.ids === ids ? loaded.rows : undefined, settled: !ids.length || loaded?.ids === ids }
}

/** The existing ordinary-history index is in newest-first order. To merge a numbered
 * page with other studios, only the prefix of that size can contribute to that page.
 * Retain only small summaries as the user advances, never snapshots or image data. */
export function useAndroidHistoryPrefix(limit: number, enabled: boolean, revision = 0, mode: 'results' | 'images' | 'png-jpeg' = 'results') {
  const { androidHistoryIds, ensureAndroidHistory, loadHistorySummaries } = useStudio()
  const cache = useRef<{ ids: readonly string[]; revision: number; rows: (AndroidHistorySummary | undefined)[] }>(undefined)
  const [loaded, setLoaded] = useState<{ ids: readonly string[] | null; limit: number; revision: number; count?: number; rows?: AndroidHistorySummary[] }>()
  useEffect(() => {
    if (!enabled) return
    let live = true
    void (async () => {
      const ids = androidHistoryIds ?? await ensureAndroidHistory()
      if (!live) return
      const current = cache.current?.ids === ids && cache.current.revision === revision ? cache.current : { ids, revision, rows: [] }
      cache.current = current
      const matches = (row: AndroidHistorySummary | undefined) => mode === 'results' || (mode === 'images' ? row?.localImage : row?.captionImage)
      let eligible = current.rows.filter(matches).length
      while (eligible < limit && current.rows.length < ids.length) {
        const offset = current.rows.length
        const next = await loadHistorySummaries(ids.slice(offset, offset + Math.min(HISTORY_READ_BATCH, limit - eligible)))
        if (!live) return
        current.rows.push(...next)
        eligible += next.filter(matches).length
      }
      if (!live) return
      const rows = current.rows.flatMap((row, i) => !matches(row) ? [] : [row ?? {
        id: ids[i], createdAt: 0, recipeSummary: '此条本机记录无法读取', localImage: false, captionImage: false,
      }])
      // Until we've reached the end, use unexamined IDs as the upper bound for picker pagination.
      setLoaded({ ids: androidHistoryIds, limit, revision, rows: rows.slice(0, limit), count: rows.length + ids.length - current.rows.length })
    })().catch(() => { if (live) setLoaded({ ids: androidHistoryIds, limit, revision }) })
    return () => { live = false }
  }, [androidHistoryIds, ensureAndroidHistory, loadHistorySummaries, limit, enabled, revision, mode])
  const current = loaded?.ids === androidHistoryIds && loaded.limit === limit && loaded.revision === revision
  return {
    rows: enabled && loaded?.ids === androidHistoryIds ? loaded.rows : undefined,
    pending: enabled && !current,
    count: (current ? loaded.count : undefined) ?? androidHistoryIds?.length ?? 0,
    failed: enabled && current && !loaded.rows,
  }
}
