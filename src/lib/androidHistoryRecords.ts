import { idbRead, idbWriteMany } from './idbStorage'
import type { GenerationHistoryItem } from '../types/gallery'

const indexKey = (key: string) => key + ':index'
const rowKey = (key: string, id: string) => key + ':item:' + id

/** One small ordered index plus a separate record per image, rather than cloning all PNGs on every write. */
export async function readAndroidHistory(key: string) {
  const index = await idbRead<string[]>(indexKey(key))
  if (index === undefined) return { rows: await idbRead<GenerationHistoryItem[]>(key), split: false }
  if (!Array.isArray(index) || index.some(id => typeof id !== 'string')) throw new Error('无法读取历史索引')
  const rows: GenerationHistoryItem[] = []
  for (let i = 0; i < index.length; i += 12) {
    const batch = await Promise.all(index.slice(i, i + 12).map(async id => {
      const row = await idbRead<GenerationHistoryItem>(rowKey(key, id))
      if (!row || row.id !== id) throw new Error('无法读取完整本机历史')
      return row
    }))
    rows.push(...batch)
  }
  return { rows, split: true }
}

export function androidHistoryChanges(key: string, previous: GenerationHistoryItem[] | undefined, next: GenerationHistoryItem[]) {
  const old = new Map(previous?.map(item => [item.id, item]))
  const updated = [...new Map(next.map(item => [item.id, item])).values()]
  const entries: [string, unknown][] = [[indexKey(key), updated.map(item => item.id)]]
  for (const item of updated) {
    if (old.get(item.id) !== item) entries.push([rowKey(key, item.id), item])
    old.delete(item.id)
  }
  const deletes = previous === undefined ? [key] : [...old.keys()].map(id => rowKey(key, id))
  return { entries, deletes }
}

export async function writeAndroidHistory(key: string, previous: GenerationHistoryItem[] | undefined, next: GenerationHistoryItem[], extra: [string, unknown][] = []) {
  const { entries, deletes } = androidHistoryChanges(key, previous, next)
  await idbWriteMany([...entries, ...extra], deletes)
}
