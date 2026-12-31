import { ANDROID_IMAGE_MODELS, getAndroidProvider, type AndroidProvider } from './androidStudio'
import { MODEL_QUALITIES, type StoredImage, type Studio2Draft } from './androidFixedCharacter'
import { isAndroidLocalImage } from './androidReferenceFavorites'
import { idbRead, idbWrite, idbWriteMany, idbDelete } from './idbStorage'
import type { CharacterLayoutSources } from './androidCharacterLayout'
import type { BackReferenceHistoryPayload, BackReferenceInputs, BackReferenceSnapshot, BackReferencePending } from './androidStudio3BackReference'
import type { GenerationRequest } from './androidStudio'

const MAX_MASTER_BYTES = 5 * 1024 * 1024
const PREFIX = 'android_studio3_turnaround:'
const LAST_RESULT = PREFIX + 'last'
const HISTORY = PREFIX + 'history:v1'
const DRAFT = PREFIX + 'draft:v1'
const imageKey = (id: string) => PREFIX + 'result:' + id
const backInputKey = (id: string) => PREFIX + 'back-input:' + id
const BACK_DRAFT = PREFIX + 'back-draft:v1'
const BACK_PENDING = PREFIX + 'back-pending:v1'

export const TURNAROUND_SIZE = '1536x1024'
const turnaroundSections = [
  '生成一张横版角色三视图对照图。唯一输入图是造型母版，三个画格是同一人物在同一瞬间的三个观察角度，不是三次独立拍摄，也不是三个人。只改变相机绕人物的观察方位；不改变人物动作、服饰、形体、身份或画风。',
  '画面从左至右严格只有三格：正面 0°、人物左侧的正侧面 90°、正背面 180°。方位以躯干为准，而不是以脸或视线为准。保持头部相对肩胸的转角和视线方向，不为朝镜头看而转头；不把正侧面或正背面画成斜侧、回眸或正面。母版原有的扭身与转头随身体原样保留，只按照该观察方向自然显示可见部分。',
  '锁定母版同一动作：肩与骨盆的相对角度、每侧肘膝弯曲、手势、脚的位置、承重腿、单脚或双脚支撑及接触点不变。取侧面和背面时不镜像、不换左右手或支撑腿、不站直、不换成标准 T 形。保留动作依赖的可见支撑物及其接触关系，不复制无关背景物件。',
  '保持同一人物的脸型、五官、发型发色与肤色，同一骨段长度、头身比、肩宽、躯干与腰胯比例、四肢体量。轮廓仅随视角和遮挡自然变化，不缩窄、拉长或重新设计身体。',
  '保留同一套服饰、鞋袜、配饰的层次、颜色、面料、领口、衣长、剪裁、穿戴位置和覆盖范围。对母版未展示的衣物表面，只连续补齐同款的保守细节；不加新开口、透视、纹样或配饰，不减少覆盖，不猜测衣物遮住的人体细节。',
  '三格等宽、同一机位高度与人物比例，使用统一浅灰背景和柔和均匀光线，人物不重叠。保持母版裁切层级：全身母版三格都保留头顶和鞋底并留安全边距；半身母版只做同范围的三视图，不补画画面外身体。相同地面或裁切基准，不强行拉齐轮廓。只交付一张三格图片，不加特写、文字、标线、标志或水印。',
]
export const CHARACTER_CARD_PROMPT = [
  '根据唯一参考图（已定稿的造型母版）制作一张横版角色设定卡，用于同一角色的后续制作。整张卡只展示这个人物、这套服饰和这一版画风。',
  '造型锁定：保持母版的脸型、五官、发型、发色、基础肤色、头身比例、体型及画风。服饰、鞋袜、配饰的款式、层次、颜色、纹样、长度和覆盖范围保持不变。不换装、不改妆、不添加新饰物。未见的衣面只做与现有服饰连续的保守补全，不增添开口、透视或新纹样。',
  '形体校准：右栏若有与母版同角度的一格，先用母版定住该格；若没有，仍以母版可辨认的身体结构为准，不把母版错当正面。保留可见的骨盆位置、髋至膝和膝至踝的长度关系，以及躯干与腿各占的比例。服装腰头不是骨盆位置。保留可辨认的臀胯横向宽度，以及腰侧经臀胯过渡到大腿外侧的轮廓；同角度可见的侧面厚度与弧线也要保留，不抬高骨盆，不拉长腿，不收窄或重画臀形。其他视角沿用同一骨架和体量，允许自然透视与遮挡；未显示的轮廓只作保守推定，不把推定当成母版事实。人物入格只等比缩放，不为填满分栏纵向拉伸身体，不补画母版画框外的人体。',
  '版式：暖白底，细线分栏。左栏约三分之一宽，置一张同角色的大幅头肩肖像；右栏约三分之二宽，从左到右并排呈现正面、四分之三侧面、人物左正侧面、背面四个定稿视角。右栏人物保持同一动作、同一套造型、同一比例和相同地面或裁切基准。全身母版保留头脚；半身母版保持半身景别，不补画画外身体。视角变化只改变观察方位，不让人物逐格换姿势。',
  '底部排三张小窗：原有妆容的眼唇特写、原有发型或发饰细节、原有服装领口或面料细节。另放 3 至 4 枚来自母版实际可见颜色的色块。细节窗只能放同版可确认的细节。无法确认的细节留空，不编造精确画法或服装结构。',
  '可用简短中文栏目名：角色设定卡、正面、四分之三侧面、左侧面、背面、妆容、发型、服饰、配色。不编人物姓名、职业、尺寸、品牌或故事背景。不加无关文字、水印或标志。只输出一张完整排好的角色设定卡。',
].join('\n\n')

export type Studio3Output = 'turnaround' | 'character_card'
export const resolveStudio3Output = (value?: string): Studio3Output => value === 'character_card' ? value : 'turnaround'

export const TURNAROUND_PROMPT = turnaroundSections.join('\n\n')
export const STUDIO3_PROMPT_VERSIONS = [
  { id: 'original', label: 'V1 · 原版' },
  { id: 'camera_locked', label: 'V2 · 镜头锁定版' },
] as const
export type Studio3PromptVersion = typeof STUDIO3_PROMPT_VERSIONS[number]['id']
export const resolveStudio3PromptVersion = (value?: string): Studio3PromptVersion =>
  value === 'camera_locked' ? value : 'original'
export const studio3PromptLabel = (version?: string) =>
  STUDIO3_PROMPT_VERSIONS.find(option => option.id === resolveStudio3PromptVersion(version))!.label

const CAMERA_LOCKED_PROMPT = turnaroundSections.map((section, index) => {
  if (index === 1) return '画面从左至右严格只有三格：正面 0°、人物自身左侧的正侧面 90°、正背面 180°。站姿或坐姿以骨盆解剖前方在地面上的投影定义 0°，不以脸、胸口、视线或母版镜头为准。躺卧或骨盆朝向难以判断时，以人物整体解剖正面确定基准，不为确定方位而改变动作。三个画格中，镜头绕通过人物中心的同一竖直轴转动，保持相同高度、距离、焦距和俯仰，不独立缩放或重新构图。保留母版的扭身和头部相对肩胸的转角、视线；不为看镜头转头，不把正侧或正背画成斜侧或回眸，被挡住的部分自然遮挡。'
  if (index === 5) return '三格等宽，统一浅灰背景及柔和均匀光线，人物不跨格。全身母版统一头脚安全边距，采用共同地面基准，不强行对齐头顶或轮廓；半身母版保持同类景别与垂直裁切范围，不拉远、不补画画面外身体，也不强求三格都裁在同一衣缝。只交付一张三格图片，不加特写、文字、标线、标志或水印。'
  return section
}).join('\n\n')

export const studio3Prompt = (version?: string) =>
  resolveStudio3PromptVersion(version) === 'camera_locked' ? CAMERA_LOCKED_PROMPT : TURNAROUND_PROMPT

export type Studio3Settings = Pick<Studio2Draft, 'provider' | 'model' | 'quality'>
export function planStudio3(master: StoredImage | undefined, settings?: Studio3Settings, version?: Studio3PromptVersion, output?: Studio3Output) {
  if (!master) throw Error('请先选择一份造型母版')
  if (!Number.isInteger(master.bytes) || master.bytes <= 0 || master.bytes > MAX_MASTER_BYTES)
    throw Error('造型母版大小不符合生图要求，请在合成台 2 换用有效的本地图片')
  const provider = getAndroidProvider(settings?.provider ?? 'gpt') ?? getAndroidProvider('gpt')!
  const model = provider.models.find(item => item.value === settings?.model)?.value
    ?? (provider.id === 'gpt' ? ANDROID_IMAGE_MODELS[0].value : provider.models[0].value)
  const requestedQuality = settings?.quality ?? 'medium'
  const quality = (MODEL_QUALITIES as readonly string[]).includes(requestedQuality) ? requestedQuality : 'medium'
  const promptVersion = resolveStudio3PromptVersion(version)
  const kind = resolveStudio3Output(output)
  return { master, provider: provider.id, model, prompt: kind === 'character_card' ? CHARACTER_CARD_PROMPT : studio3Prompt(promptVersion), promptVersion, kind, size: TURNAROUND_SIZE, quality }
}

export async function prepareStudio3Request(
  plan: ReturnType<typeof planStudio3>,
  readMaster: (image: StoredImage) => Promise<string>,
) {
  const { master, promptVersion: _version, kind: _kind, ...request } = plan
  const source = await readMaster(master)
  if (!/^data:image\/(?:png|jpeg);base64,/i.test(source) || !isAndroidLocalImage(source)) throw Error('无法读取造型母版，请在合成台 2 核对原图')
  return { ...request, images: [source] }
}

export async function generateStudio3(
  plan: ReturnType<typeof planStudio3>,
  readMaster: (image: StoredImage) => Promise<string>,
  generate: (request: Awaited<ReturnType<typeof prepareStudio3Request>>) => Promise<{ dataUrl: string }>,
) {
  const { dataUrl } = await generate(await prepareStudio3Request(plan, readMaster))
  if (!dataUrl?.startsWith('data:image/png;base64,') || !isAndroidLocalImage(dataUrl)) throw Error('未收到可预览和保存的 PNG 结果')
  return dataUrl
}

export type Studio3Selection = { assetId: string; version: number }
export type Studio3Draft = Studio3Selection & { settings?: Studio3Settings; promptVersion?: Studio3PromptVersion; output?: Studio3Output }
export type Studio3History = {
  id: string; assetName: string; version: number; createdAt: number; prompt: string; kind?: Studio3Output
  historySource?: { id: string; label: string }
  backReference?: BackReferenceSnapshot
  composition?: { assetId: string; masterId: string; leftId: string; rearId: string; identityId?: string }
  // The old single-result slot did not record the submitted model or source ID.
  snapshot?: { assetId: string; masterId: string; provider: AndroidProvider; model: string; quality: string; size: string; promptVersion?: Studio3PromptVersion }
}
type LegacyResult = Omit<Studio3History, 'prompt' | 'snapshot'> & { dataUrl: string }

export function createStudio3Record(assetId: string, assetName: string, version: number, plan: ReturnType<typeof planStudio3>, historySource?: Studio3History['historySource']): Studio3History {
  const { master, prompt, kind, ...settings } = plan
  return { id: crypto.randomUUID(), assetName, version, createdAt: Date.now(), prompt,
    ...(historySource ? { historySource } : {}),
    ...(kind === 'character_card' ? { kind } : {}),
    snapshot: { assetId, masterId: master.id, ...settings } }
}
export function createBackStudio3Record(plan: GenerationRequest, backReference: BackReferenceSnapshot): Studio3History {
  return { id: crypto.randomUUID(), assetName: '背影补全三视图', version: 0, createdAt: Date.now(), prompt: plan.prompt,
    historySource: { id: 'back-reference:' + backReference.rear.id, label: '背影主基准' }, backReference,
    snapshot: { assetId: '', masterId: backReference.rear.id, provider: plan.provider, model: plan.model, quality: plan.quality, size: plan.size } }
}
export function createLocalStudio3Record(assetId: string, assetName: string, version: number,
    sources: CharacterLayoutSources, kind: Studio3Output): Studio3History {
  return {id:crypto.randomUUID(),assetName,version,createdAt:Date.now(),
    ...(kind==='character_card'?{kind}:{}),
    prompt:kind==='character_card'?'本地角色卡：原身份图及已验收三视角等比排版，无模型请求，不补未知视角。':'本地三视图：正面母版、已验收左侧面、已验收背面等比排版，无模型请求。',
    composition:{assetId,masterId:sources.front.id,leftId:sources.left.id,rearId:sources.rear.id,...(kind==='character_card'?{identityId:sources.identity.id}:{})}}
}
export const studio3ResultLabel = (item: Studio3History) =>
  item.backReference ? (item.backReference.correctRear ? '三视图 · 背影校正补全' : '三视图 · 背影补全') : item.composition ? (item.kind==='character_card'?'角色卡 · 本地排版':'三视图 · 本地排版')
    : item.kind === 'character_card' ? '角色设定卡' : studio3PromptLabel(item.snapshot?.promptVersion)

let backDraftWrites: Promise<unknown> = Promise.resolve()
export async function readStudio3BackDraft() {
  await backDraftWrites
  return idbRead<BackReferenceInputs>(BACK_DRAFT)
}
export function writeStudio3BackDraft(inputs: BackReferenceInputs) {
  const operation = backDraftWrites.then(() => idbWrite(BACK_DRAFT, inputs))
  backDraftWrites = operation.catch(() => {})
  return operation
}
export const readStudio3BackPending = () => idbRead<BackReferencePending>(BACK_PENDING)
export const writeStudio3BackPending = (candidate: BackReferencePending) => idbWrite(BACK_PENDING, candidate)
export const clearStudio3BackPending = () => idbDelete(BACK_PENDING)
export const readStudio3BackReference = (id: string) => idbRead<BackReferenceHistoryPayload>(backInputKey(id))

export const readStudio3Draft = () => idbRead<Studio3Draft>(DRAFT)
export const writeStudio3Draft = (draft: Studio3Draft) => idbWrite(DRAFT, draft)
export async function readStudio3HistoryImage(id: string, includeLegacy = false) {
  const stored = await idbRead<string>(imageKey(id))
  if (stored || !includeLegacy) return stored
  const legacy = await idbRead<LegacyResult>(LAST_RESULT)
  return legacy?.id === id ? legacy.dataUrl : undefined
}
export async function readStudio3History({ migrateLegacy = true }: { migrateLegacy?: boolean } = {}): Promise<Studio3History[]> {
  const saved = await idbRead<Studio3History[]>(HISTORY)
  if (saved) return saved
  const legacy = await idbRead<LegacyResult>(LAST_RESULT)
  if (!legacy) return []
  const { dataUrl, ...metadata } = legacy
  const row = { ...metadata, prompt: TURNAROUND_PROMPT }
  if (migrateLegacy) await idbWriteMany([[HISTORY, [row]], [imageKey(row.id), dataUrl]], [LAST_RESULT])
  return [row]
}
// Keep every original until explicit deletion. Serialize writes and re-read the
// manifest so stale page state cannot overwrite a more recent save/delete.
let historyWrites: Promise<unknown> = Promise.resolve()
function enqueueHistoryWrite<T>(write: () => Promise<T>): Promise<T> {
  const operation = historyWrites.then(write)
  historyWrites = operation.catch(() => {})
  return operation
}
export function saveStudio3History(previous: Studio3History[], item: Studio3History, image: string, queue: [string, unknown][] = [], backPayload?: BackReferenceHistoryPayload) {
  return enqueueHistoryWrite(async () => {
    const latest = await idbRead<Studio3History[]>(HISTORY) ?? previous
    const kept = [item, ...latest.filter(row => row.id !== item.id)]
    if (item.backReference && !backPayload) throw Error('背影补全原图与候选资料未保存')
    await idbWriteMany([[HISTORY, kept], [imageKey(item.id), image], ...(backPayload ? [[backInputKey(item.id), backPayload] as [string, unknown]] : []), ...queue], backPayload ? [BACK_PENDING] : [])
    return kept
  })
}
export function deleteStudio3History(previous: Studio3History[], id: string) {
  return enqueueHistoryWrite(async () => {
    const latest = await idbRead<Studio3History[]>(HISTORY) ?? previous
    const kept = latest.filter(row => row.id !== id)
    await idbWriteMany([[HISTORY, kept]], [imageKey(id), backInputKey(id)])
    return kept
  })
}
