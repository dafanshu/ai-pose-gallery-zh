import type { Studio2History } from './androidFixedCharacter'
import type { Studio3History } from './androidStudio3'
import { studio4Title, type Studio4History } from './androidStudio4'
import type { GenerationHistoryItem } from '../types/gallery'

export const RESULT_SOURCES = ['studio', 'studio2', 'studio3', 'studio4'] as const
export type ResultSource = (typeof RESULT_SOURCES)[number]
export const RESULT_SOURCE_LABEL: Record<ResultSource, string> = {
  studio: '普通合成台', studio2: '合成台 2', studio3: '合成台 3', studio4: '合成台 4',
}
export type ResultRow =
  | { source: 'studio'; item: Pick<GenerationHistoryItem, 'id' | 'createdAt' | 'recipeSummary'> }
  | { source: 'studio2'; item: Studio2History }
  | { source: 'studio3'; item: Studio3History }
  | { source: 'studio4'; item: Studio4History }

export const resultKey = ({ source, item }: ResultRow) => source + ':' + item.id
export const resultTitle = (row: ResultRow) => (row.source === 'studio' ? row.item.recipeSummary : row.source === 'studio4' ? studio4Title(row.item) : row.item.assetName)?.trim() || '未命名结果'

export function listAndroidResults(ordinary: readonly Pick<GenerationHistoryItem, 'id' | 'createdAt' | 'recipeSummary'>[], fixed: readonly Studio2History[], views: readonly Studio3History[], text: readonly Studio4History[] = []): ResultRow[] {
  const rows: ResultRow[] = [
    ...ordinary.map(item => ({ source: 'studio' as const, item })),
    ...fixed.map(item => ({ source: 'studio2' as const, item })),
    ...views.map(item => ({ source: 'studio3' as const, item })),
    ...text.map(item => ({ source: 'studio4' as const, item })),
  ]
  return rows.sort((a, b) => (b.item.createdAt || 0) - (a.item.createdAt || 0) || resultKey(a).localeCompare(resultKey(b)))
}

export const resultSearchId = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 120 ? value : undefined

// After the requested page/section is expanded, focus its matching card without shifting beneath the sticky header.
export function revealResultCard(element: HTMLElement | null) {
  if (!element) return
  requestAnimationFrame(() => {
    if (!element.isConnected) return
    element.scrollIntoView({ block: 'start' })
    element.focus({ preventScroll: true })
  })
}
