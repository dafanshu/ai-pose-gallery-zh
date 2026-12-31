import { stageStudio2Image, type CharacterAsset, type CharacterVersion, type StoredImage } from './androidFixedCharacter'
import { isAndroidLocalImage } from './androidReferenceFavorites'
import { readStudio3BackReference, type Studio3History } from './androidStudio3'
import { backReferencePanelBounds } from './androidStudio3BackReference'
import { idbListPrefix, idbRead, idbWriteMany } from './idbStorage'

const PREFIX = 'android_character_archive:v1:'
export const ARCHIVE_ANGLES = [
  { key: 'front', label: '正面' },
  { key: 'left', label: '人物左侧面' },
  { key: 'rear', label: '背面' },
] as const
export type ArchiveAngle = (typeof ARCHIVE_ANGLES)[number]['key']
export type ArchiveTargetSelection = { assetId: string; version: number; masterId: string }
type Target = ArchiveTargetSelection
type ArchiveView = StoredImage & { angle: ArchiveAngle }
export type CharacterArchiveSheet = {
  id: string; createdAt: number; views: ArchiveView[]; card?: StoredImage
  viewEdit?: { sourceId: string; prompt: string; model: string }
  rearCorrectionSource?: StoredImage // Independent original reference, never the accepted rear view
}

export const orderedArchiveViews = (sheet: CharacterArchiveSheet) => ARCHIVE_ANGLES.flatMap(({ key, label }) => {
  const image = sheet.views.find(view => view.angle === key)
  return image ? [{ key, label: key === 'rear' && sheet.rearCorrectionSource ? '校正背面' : label, image }] : []
})

export const archiveVersionPrefix = ({ assetId, version, masterId }: Target) =>
  PREFIX + [assetId, version, masterId].map(value => encodeURIComponent(value)).join(':') + ':'

export function archiveTarget(assets: CharacterAsset[], result: Studio3History, manual?: ArchiveTargetSelection) {
  // Historical input is not a mother asset. Require an explicit destination,
  // and never let a manually selected destination redirect a mother-derived result.
  const snapshot = result.composition ?? result.snapshot
  const target = result.historySource ? manual : snapshot && { assetId: snapshot.assetId, version: result.version, masterId: snapshot.masterId }
  if (!target?.assetId) return
  const asset = assets.find(row => row.id === target.assetId)
  const version = asset?.versions.find(row => row.number === target.version && row.master.id === target.masterId)
  if (!asset || !version) return
  return { assetId: asset.id, version: version.number, masterId: version.master.id, name: asset.name }
}

export function archivePanelBounds(width: number, height: number, index: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= height || height < 1
    || !Number.isInteger(index) || index < 0 || index > 2) throw Error('不是可切分的横版三视图')
  const x = Math.round(width * index / 3)
  return { x, width: Math.round(width * (index + 1) / 3) - x, height }
}

const imageKey = (image: StoredImage, thumb: boolean) => PREFIX + (thumb ? 'thumb:' : 'image:') + image.id
export const readCharacterArchiveImage = (image: StoredImage, thumb = false) => idbRead<string>(imageKey(image, thumb))
export async function readCharacterArchive(asset: CharacterAsset, version: CharacterVersion) {
  const prefix = archiveVersionPrefix({ assetId: asset.id, version: version.number, masterId: version.master.id })
  return (await idbListPrefix<CharacterArchiveSheet>(prefix)).sort((a, b) => b.createdAt - a.createdAt)
}

export async function saveCharacterArchive(assets: CharacterAsset[], result: Studio3History, dataUrl: string, angles: readonly ArchiveAngle[] = ARCHIVE_ANGLES.map(view => view.key), manual?: ArchiveTargetSelection) {
  const target = archiveTarget(assets, result, manual)
  if (!target) throw Error(result.historySource ? '请明确选择仍然存在的目标母版版本，未收录。' : '找不到这条结果对应的原母版版本，未收录。')
  const key = archiveVersionPrefix(target) + encodeURIComponent(result.id)
  const existing = await idbRead<CharacterArchiveSheet>(key)
  if (result.kind === 'character_card') {
    if (existing?.card) return 'exists'
    if (!isAndroidLocalImage(dataUrl)) throw Error('无法读取角色卡原图，未收录。')
    const { image, value, thumb } = await stageStudio2Image(dataUrl, true)
    const sheet: CharacterArchiveSheet = { id: result.id, createdAt: result.createdAt, views: [], card: image }
    // Keep an archive-owned original even after the generation record is removed.
    await idbWriteMany([[key, sheet], [imageKey(image, false), value], [imageKey(image, true), thumb]])
    return 'saved'
  }
  const selected = ARCHIVE_ANGLES.filter(view => angles.includes(view.key))
  if (!selected.length) throw Error('请至少选择一个视角。')
  const missing = new Set(selected.filter(view => !existing?.views.some(saved => saved.angle === view.key)).map(view => view.key))
  if (!missing.size) return 'exists'
  if (!isAndroidLocalImage(dataUrl)) throw Error('无法读取三视图原图，未收录。')
  const payload = result.backReference ? await readStudio3BackReference(result.id) : undefined
  if (result.backReference && (!payload || !isAndroidLocalImage(payload.candidate))) throw Error('背影补全原始候选暂不可用，未收录；请先保存完整生成历史。')
  const corrected = result.backReference?.correctRear === true
  if (payload && (payload.inputs.correctRear === true) !== corrected) throw Error('校正模式与历史不匹配，未收录。')
  const source = new Image()
  source.src = payload?.candidate ?? dataUrl
  try { await source.decode() } catch { throw Error('三视图原图无法读取，未收录。') }
  const images = []
  let correctionSource: Awaited<ReturnType<typeof stageStudio2Image>> | undefined
  for (const [index, { key: angle }] of ARCHIVE_ANGLES.entries()) {
    if (!missing.has(angle)) continue
    if (angle === 'rear' && result.backReference) {
      const photo = payload?.inputs.rear
      if (!photo || photo.image.id !== result.backReference.rear.id) throw Error('背影原图暂不可用，未收录；请先保存完整生成历史。')
      // Both modes keep the original. A corrected rear is an independent
      // accepted candidate tile; its source is retained for later comparison.
      const staged = await stageStudio2Image(photo.value, true)
      if (staged.image.id !== result.backReference.rear.id) throw Error('背影原图与历史记录不匹配，未收录。')
      if (corrected) correctionSource = staged
      else {
        images.push({ angle, ...staged })
        continue
      }
    }
    const bounds = payload
      ? backReferencePanelBounds(source.naturalWidth, source.naturalHeight, corrected)[index]
      : archivePanelBounds(source.naturalWidth, source.naturalHeight, index)
    const canvas = document.createElement('canvas')
    canvas.width = bounds.width
    canvas.height = bounds.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('无法切分三视图，未收录。')
    ctx.drawImage(source, bounds.x, 0, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height)
    images.push({ angle, ...await stageStudio2Image(canvas.toDataURL('image/png'), true) })
  }
  const sheet: CharacterArchiveSheet = {
    id: result.id, createdAt: result.createdAt,
    views: [...(existing?.views ?? []), ...images.map(({ angle, image }) => ({ ...image, angle }))],
    ...(correctionSource ? { rearCorrectionSource: correctionSource.image } : existing?.rearCorrectionSource ? { rearCorrectionSource: existing.rearCorrectionSource } : {}),
  }
  // The archive owns the cropped images; deleting or aging out a history row leaves them intact.
  await idbWriteMany([[key, sheet], ...[...images, ...(correctionSource ? [correctionSource] : [])].flatMap(({ image, value, thumb }): [string, unknown][] => [
    [imageKey(image, false), value], [imageKey(image, true), thumb],
  ])])
  return 'saved'
}

/** Store an accepted single-view edit under its own ID, never under the original sheet ID. */
export async function appendCharacterArchiveView(
  assets: CharacterAsset[], source: Studio3History,
  candidate: { id: string; angle: ArchiveAngle; image: string; prompt: string; model: string },
) {
  const target = archiveTarget(assets, source)
  if (!target || source.kind === 'character_card') throw Error('找不到原三视图对应的母版版本，未收录。')
  if (!ARCHIVE_ANGLES.some(view => view.key === candidate.angle) || !candidate.id || candidate.id === source.id)
    throw Error('单视角结果信息不完整，未收录。')
  const key = archiveVersionPrefix(target) + encodeURIComponent(candidate.id)
  if (await idbRead<CharacterArchiveSheet>(key)) return 'exists'
  if (!isAndroidLocalImage(candidate.image)) throw Error('无法读取单视角结果，未收录。')
  const { image, value, thumb } = await stageStudio2Image(candidate.image, true)
  const sheet: CharacterArchiveSheet = {
    id: candidate.id, createdAt: Date.now(), views: [{ ...image, angle: candidate.angle }],
    viewEdit: { sourceId: source.id, prompt: candidate.prompt, model: candidate.model },
  }
  await idbWriteMany([[key, sheet], [imageKey(image, false), value], [imageKey(image, true), thumb]])
  return 'saved'
}
