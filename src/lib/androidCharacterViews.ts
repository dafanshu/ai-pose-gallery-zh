import { getAndroidProvider, type AndroidProvider } from './androidStudio'
import { type CharacterAsset, type CharacterVersion, type StoredImage, stageStudio2Image, writeStudio2VersionData } from './androidFixedCharacter'
import { idbRead } from './idbStorage'

export const CHARACTER_VIEW_ANGLES = { left: '人物左侧面 90°', rear: '正背面 180°' } as const
export type CharacterViewAngle = keyof typeof CHARACTER_VIEW_ANGLES
export const CHARACTER_VIEW_FEATURES = {
  waistHipCurve: '腰臀过渡曲线', hipWidth: '臀胯横向宽度', hipDepth: '臀部前后厚度',
  legThickness: '大腿粗细与轮廓', torsoDepth: '躯干前后体量', legRatio: '腿长／腿身比例',
} as const
export type CharacterViewFeature = keyof typeof CHARACTER_VIEW_FEATURES
export type CharacterViewTarget = { assetId: string; version: number; masterId: string }
export type CharacterViewReference = {
  id: string; source: StoredImage; crop: StoredImage; features: CharacterViewFeature[]; note: string
}
export type CharacterViewRequestRef = { image: StoredImage; roles: string[] }
export type CharacterViewCandidate = {
  id: string; createdAt: number; image: StoredImage; mode: 'initial' | 'revise'; provider: AndroidProvider
  model: string; size: string; quality: string; prompt: string; references: CharacterViewRequestRef[]
  baseId?: string; acceptedAt?: number
}
export type CharacterViewSlot = { references: CharacterViewReference[]; candidates: CharacterViewCandidate[]; acceptedId?: string }
export type CharacterViews = { schema: 1; revision: number; target: CharacterViewTarget; left: CharacterViewSlot; rear: CharacterViewSlot }
export const emptyCharacterViews = (target: CharacterViewTarget): CharacterViews => ({
  schema: 1, revision: 0, target, left: { references: [], candidates: [] }, rear: { references: [], candidates: [] },
})
export const characterViewTarget = (asset: CharacterAsset, version: CharacterVersion): CharacterViewTarget =>
  ({ assetId: asset.id, version: version.number, masterId: version.master.id })
export const characterViewsKey = (target: CharacterViewTarget) =>
  'android_character_views:v1:' + [target.assetId, target.version, target.masterId].map(encodeURIComponent).join(':')
export const acceptedCharacterView = (slot: CharacterViewSlot) =>
  slot.candidates.find(row => row.id === slot.acceptedId && row.acceptedAt !== undefined)
export async function readCharacterViews(target: CharacterViewTarget): Promise<CharacterViews> {
  const saved = await idbRead<CharacterViews>(characterViewsKey(target))
  if (!saved) return emptyCharacterViews(target)
  if (saved.schema !== 1 || !Number.isInteger(saved.revision) || saved.revision < 1 || characterViewsKey(saved.target) !== characterViewsKey(target) ||
      !Array.isArray(saved.left?.references) || !Array.isArray(saved.left?.candidates) ||
      !Array.isArray(saved.rear?.references) || !Array.isArray(saved.rear?.candidates)) throw Error('人物视角资料格式无效，不会覆盖原记录')
  return saved
}
export function saveCharacterViews(views: CharacterViews, images: Awaited<ReturnType<typeof stageStudio2Image>>[] = []) {
  return writeStudio2VersionData(views.target, characterViewsKey(views.target), views, images, views.revision - 1)
}
export function setViewReference(slot: CharacterViewSlot, reference: CharacterViewReference): CharacterViewSlot {
  validateViewReference(reference)
  return {...slot, references: [reference, ...slot.references.filter(item => item.id !== reference.id)]}
}
const MAX_SOURCE = 5 * 1024 * 1024
const MAX_TOTAL = 24 * 1024 * 1024
export function validateViewReference(r: CharacterViewReference) {
  if (!r.id || !r.source?.id || !r.crop?.id || r.source.id === r.crop.id ||
      !Number.isFinite(r.crop.bytes) || r.crop.bytes < 1 || r.crop.bytes > MAX_SOURCE ||
      !r.features.length || r.features.some(feature => !Object.hasOwn(CHARACTER_VIEW_FEATURES, feature)) ||
      r.note.length > 1000) throw Error('请选择清楚的身体局部，并明确勾选采用的形体特征')
}
export function removeViewReference(slot: CharacterViewSlot, id: string): CharacterViewSlot {
  return {...slot, references: slot.references.filter(item => item.id !== id)}
}
export function addViewCandidate(slot: CharacterViewSlot, candidate: CharacterViewCandidate): CharacterViewSlot {
  if (slot.candidates.some(row => row.id === candidate.id)) throw Error('候选已存在')
  return {...slot, candidates: [candidate, ...slot.candidates]}
}
export function confirmViewCandidate(slot: CharacterViewSlot, id: string, now = Date.now()): CharacterViewSlot {
  if (!slot.candidates.some(row => row.id === id)) throw Error('候选已不可用')
  return {...slot, acceptedId: id, candidates: slot.candidates.map(row => row.id === id ? {...row, acceptedAt: row.acceptedAt ?? now} : row)}
}
export function discardViewCandidate(slot: CharacterViewSlot, id: string): CharacterViewSlot {
  if (slot.candidates.some(row => row.id === id && row.acceptedAt !== undefined)) throw Error('已收录定稿不能作为无效候选舍弃，原图保留')
  return {...slot, candidates: slot.candidates.filter(row => row.id !== id)}
}

export type CharacterViewPlanInput = {
  angle: CharacterViewAngle; version: CharacterVersion; mode: 'initial' | 'revise'; provider: AndroidProvider
  model: string; quality: string; note: string; references: CharacterViewReference[]
  base?: CharacterViewCandidate; side?: CharacterViewCandidate
}
export function planCharacterView(input: CharacterViewPlanInput) {
  const {angle, version, mode, provider: providerId, model, quality, base, side} = input
  const provider = getAndroidProvider(providerId)
  if (!provider || !provider.models.some(row => row.value === model)) throw Error('请选择当前厂商支持的模型')
  if (provider.id === 'gpt' && !['auto','low','medium','high'].includes(quality)) throw Error('请选择 OpenAI 支持的画质')
  if (mode === 'revise' && (!base || provider.id !== 'gpt')) throw Error('局部蒙版修订需要同角度候选或定稿，并使用 OpenAI 模型。不会自动整图重绘。')
  const references: CharacterViewRequestRef[] = []
  const add = (image: StoredImage, role: string) => {
    const found = references.find(row => row.image.id === image.id)
    if (found) { found.roles.push(role); return references.indexOf(found)+1 }
    references.push({image,roles:[role]}); return references.length
  }
  const index = add(mode === 'initial' ? version.master : base!.image, mode === 'initial' ? '造型母版' : '本角色同角度底图')
  const identity = mode === 'initial' && angle === 'left' ? add(version.identity, '身份图') : 0
  const sideIndex = mode === 'initial' && angle === 'rear' && side?.acceptedAt !== undefined ? add(side.image, '已验收侧面形体') : 0
  const roleLines = input.references.map(ref => {
    validateViewReference(ref)
    if (references.some(row => row.image.id === ref.crop.id && !row.roles.every(role => role === '局部形体选区'))) throw Error('局部参考与人物底图重复，请重新选取身体局部')
    const i = add(ref.crop, '局部形体选区')
    return `图${i}是裁切后的局部形体提示，仅采用：${ref.features.map(key => CHARACTER_VIEW_FEATURES[key]).join('、')}。${ref.note.trim() ? '限定说明：'+ref.note.trim()+'。' : ''}不采用其身份、服饰、动作、镜头、背景或未勾选的体型属性；看不清的部位不推断尺寸。`
  })
  const count = references.length
  const maxTotal = provider.id === 'gemini' ? 14 * 1024 * 1024 : MAX_TOTAL
  const bounded = mode === 'revise' ? references.slice(1) : references
  if (count > provider.limit) throw Error(`${provider.name} 最多 ${provider.limit} 张图，本次计划 ${count} 张；请取消部分参考，不会自动舍弃。`)
  if (bounded.some(row => !Number.isFinite(row.image.bytes) || row.image.bytes < 1 || row.image.bytes > MAX_SOURCE) ||
      bounded.reduce((sum,row)=>sum+row.image.bytes,0) > maxTotal) throw Error('参考图大小超限，单张最多 5 MiB；请调整参考。')
  // Display labels are not generation instructions: “正背面” can be
  // interpreted as front AND back instead of a single rear camera position.
  const heading = angle === 'rear' ? '背面 180°' : CHARACTER_VIEW_ANGLES[angle]
  const directives = mode === 'initial' ? [
    angle === 'rear'
      ? `图${index}是已确认角色的造型母版。仅生成一张该人物的正后方 180° 全身候选照，相机位于人物正后方（相对于人物正面机位旋转 180°）。最终画面只有一人、一个机位、一张照片，不生成正面照、前后对照、并排图、多格图或参考图拼接。参考图只提供指定属性，不参与最终画面排版。只改变观察方向，保留母版身份、服饰、发型、骨段比例、动作、承重和可可靠确认的体量。`
      : `图${index}是已确认角色的造型母版，生成一张该人物的${heading}全身候选照。只改变观察方向，保留母版身份、服饰、发型、骨段比例、动作、承重和可可靠确认的体量。`,
    angle === 'left' ? `以图${identity}的可辨认五官、发型和肤色为唯一身份参考。人物自身左侧朝向镜头，正侧不转为三分之四角度。自然补全只能在该方向看到的脸部，不强迫转头。` : '身体与头部自然背向镜头，不回头，不出现正脸；延续母版发型、肤色和服饰，不另造身份。',
    sideIndex ? `图${sideIndex}是该角色已验收的侧面图，仅用可确认的身体前后厚度和轮廓关系补充背面形体，不迁移其机位、姿势或面部。` : '',
    '缺失的侧背面只能合理补全，不是正面图的精确三维重建。不改变已知身体比例，不为适配参考衣物而瘦身或拉长腿。全身头脚完整，平视自然透视，保持原服饰覆盖，不添加无关文字。',
  ] : [
    `以图${index}为本角色已经存在的${heading}底图。只在用户圈定的目标身体区域内完成修订，不重新生成其他身体区域或头部。`,
    '保持同一画布尺寸、机位、主体位置、服饰、动作、发型和面部。不要移除服装或改变其覆盖范围。只使用目标选区，局部形体参考的选区不是目标蒙版。输出完整画布，区外沿用原图。',
  ]
  const prompt = [...directives,...roleLines,input.note.trim()?'本次目标（仅对应视角形体范围）：'+input.note.trim().slice(0,1000):''].filter(Boolean).join('\n\n')
  if (prompt.length > (provider.id === 'gpt' ? 32000 : 4000)) throw Error('提示词过长，请减少局部说明。')
  return {references, prompt, provider: provider.id, model,
    size: provider.id==='gpt' ? '1024x1536' : '', quality: provider.id==='gpt' ? quality : ''}
}
