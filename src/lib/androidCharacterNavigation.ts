/** Asset-management routes carry a task, not a second copy of the character data. */
export type CharacterManagementSearch = {
  source?: string; fixedSource?: string; from?: 'studio2' | 'studio3'; assetId?: string; version?: number
}
const id = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : undefined
export function characterManagementSearch(search: Record<string, unknown>): CharacterManagementSearch {
  const source = id(search.source)
  const fixedSource = source ? undefined : id(search.fixedSource)
  const assetId = id(search.assetId)
  const v = typeof search.version === 'number' ? search.version : Number(search.version)
  return { source, fixedSource, from: search.from === 'studio2' || search.from === 'studio3' ? search.from : undefined,
    assetId, version: assetId && Number.isSafeInteger(v) && v > 0 ? v : undefined }
}
export function characterReturnTarget(search: CharacterManagementSearch):
  { to: '/studio' | '/studio2' | '/studio3'; result?: string } | undefined {
  if (search.source) return { to: '/studio', result: search.source }
  if (search.fixedSource) return { to: '/studio2', result: search.fixedSource }
  if (search.from) return { to: search.from === 'studio2' ? '/studio2' : '/studio3' }
}
export const isCharacterImport = (search: CharacterManagementSearch) => Boolean(search.source || search.fixedSource)
