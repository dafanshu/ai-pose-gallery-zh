import { idbRead, idbReadMany, idbWriteMany } from './idbStorage'
import { isAndroidLocalImage } from './androidReferenceFavorites'
import type { GenerationHistoryItem } from '../types/gallery'

export const ANDROID_HISTORY_KEY = 'android-personal:pose_atlas_history_v3'
const indexKey = (key: string) => key + ':index'
const rowKey = (key: string, id: string) => key + ':item:' + id
const metaKey = (key: string, id: string) => key + ':summary:' + id
export const HISTORY_READ_BATCH = 12
export type AndroidHistorySummary = Pick<GenerationHistoryItem, 'id' | 'createdAt' | 'recipeSummary'> & {
  localImage: boolean
  captionImage: boolean
}

export function historySummary(row: GenerationHistoryItem): AndroidHistorySummary {
  const url = typeof row.imageUrl === 'string' ? row.imageUrl : ''
  return { id: row.id, createdAt: Number.isFinite(row.createdAt) ? row.createdAt : 0,
    recipeSummary: typeof row.recipeSummary === 'string' ? row.recipeSummary : '',
    localImage: isAndroidLocalImage(url),
    captionImage: url.startsWith('data:image/png;base64,') || url.startsWith('data:image/jpeg;base64,') }
}

export async function readAndroidHistoryIndex(key = ANDROID_HISTORY_KEY) {
  const index = await idbRead<string[]>(indexKey(key))
  if (index !== undefined && (!Array.isArray(index) || index.some(id => typeof id !== 'string'))) throw new Error('无法读取历史索引')
  return index
}

/** Obsolete format: decoded only when Studio 1 history or a history operation is actually needed. */
export async function readLegacyAndroidHistory(key = ANDROID_HISTORY_KEY): Promise<GenerationHistoryItem[]> {
  const database = await idbRead<GenerationHistoryItem[]>(key)
  const raw = database === undefined ? localStorage.getItem(key) : null
  const rows: unknown = database ?? (raw === null ? [] : JSON.parse(raw))
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row.id !== 'string')) throw new Error('无法读取旧版历史')
  return rows
}

export async function readAndroidHistoryPage(ids: readonly string[], key = ANDROID_HISTORY_KEY) {
  const rows = await idbReadMany<GenerationHistoryItem>(ids.map(id => rowKey(key, id)))
  return rows.map((row, i) => row?.id === ids[i] && typeof row.prompt === 'string' && typeof row.imageUrl === 'string'
    && typeof row.recipeSummary === 'string' && typeof row.provider === 'string' && typeof row.model === 'string'
    && Number.isFinite(row.createdAt) ? row : undefined)
}

export async function readAndroidHistorySummaries(ids: readonly string[], key = ANDROID_HISTORY_KEY) {
  const summaries = await idbReadMany<AndroidHistorySummary>(ids.map(id => metaKey(key, id)))
  const missing = ids.filter((id, i) => summaries[i]?.id !== id)
  const legacy = missing.length ? await readAndroidHistoryPage(missing, key) : []
  let next = 0
  return ids.map((id, i) => {
    if (summaries[i]?.id === id) return summaries[i]
    const row = legacy[next++]
    return row && historySummary(row)
  })
}

export function androidHistoryWritePlan(key: string, ids: readonly string[], upserts: readonly GenerationHistoryItem[],
  remove: readonly string[], extra: [string, unknown][] = [], migrateLegacy = false) {
  const entries: [string, unknown][] = [[indexKey(key), ids], ...upserts.flatMap((row): [string, unknown][] => [
    [rowKey(key, row.id), row], [metaKey(key, row.id), historySummary(row)],
  ]), ...extra]
  const deletes = [...(migrateLegacy ? [key] : []), ...remove.flatMap(id => [rowKey(key, id), metaKey(key, id)])]
  return { entries, deletes }
}

/** Keep the v1103 index and records readable by older builds; the summary is additive. */
export async function writeAndroidHistoryIndex(ids: readonly string[], upserts: readonly GenerationHistoryItem[],
  remove: readonly string[], extra: [string, unknown][] = [], migrateLegacy = false, key = ANDROID_HISTORY_KEY) {
  const { entries, deletes } = androidHistoryWritePlan(key, ids, upserts, remove, extra, migrateLegacy)
  await idbWriteMany(entries, deletes)
}
