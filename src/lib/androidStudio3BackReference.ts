import { getAndroidProvider, type GenerationRequest } from './androidStudio'
import { MODEL_QUALITIES, stageStudio2Image, type StoredImage } from './androidFixedCharacter'
import type { Studio3Settings } from './androidStudio3'
import { turnaroundCanvasLayout } from './androidCharacterLayout'
import { isAndroidLocalImage } from './androidReferenceFavorites'

export const BACK_FACE_SHAPES = {
  auto: '自动合理推断', oval: '鹅蛋脸', round: '圆脸', long: '长脸', square: '方脸', diamond: '菱形脸', heart: '心形脸',
} as const
export type BackFaceShape = keyof typeof BACK_FACE_SHAPES
export const BACK_REFERENCE_ROLES = {
  front: '同一人物正面', left: '同一人物左侧面', face: '脸型与五官', body: '可见形体（含胸部／侧面厚度）',
} as const
export type BackReferenceRole = keyof typeof BACK_REFERENCE_ROLES
export type BackPhoto = Awaited<ReturnType<typeof stageStudio2Image>>
export type BackReferenceInputs = { rear?: BackPhoto; confirmed: boolean; face: BackFaceShape; extras: { photo: BackPhoto; role: BackReferenceRole }[] }
export type BackReferenceSnapshot = { rear: StoredImage; face: BackFaceShape; references: { image: StoredImage; role: BackReferenceRole }[] }
export type BackReferenceHistoryPayload = { inputs: BackReferenceInputs; candidate: string }
export type BackReferencePending = BackReferenceHistoryPayload & { plan: Omit<GenerationRequest, 'images'>; issue?: string }
export const emptyBackReference = (): BackReferenceInputs => ({ confirmed: false, face: 'auto', extras: [] })
export const BACK_REFERENCE_SIZE = '1536x1024'
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

function byteLength(source: string) {
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(source) || !isAndroidLocalImage(source)) throw Error('请选择本机 PNG 或 JPEG 原图')
  return Math.floor((source.length - source.indexOf(',') - 1) * 3 / 4) - (source.endsWith('==') ? 2 : source.endsWith('=') ? 1 : 0)
}
export async function stageBackReferencePhoto(dataUrl: string): Promise<BackPhoto> {
  if (byteLength(dataUrl) > MAX_IMAGE_BYTES) throw Error('参考图超过 5 MiB，请选择较小的图片；本模式不再自动缩放或压缩已导入背影')
  // result=true validates and preserves original bytes; no 1800px conversion.
  return stageStudio2Image(dataUrl, true)
}

export function backReferencePrompt(face: BackFaceShape, roles: readonly BackReferenceRole[]) {
  const references = roles.map((role, i) => {
    const source = '图' + (i + 2)
    switch (role) {
      case 'front': return source + '：用户指定同一角色正面，只采用该视角可确认的身份、正面轮廓、胸部衣着体量及服饰连续细节；不得覆盖图1已知形体、发型、肤色、服饰、动作或镜头。'
      case 'left': return source + '：用户指定同一角色左侧面，只采用侧面可确认的前后厚度、胸背及臀胯侧轮廓、侧脸和服饰连续细节；不得覆盖图1已知形体、发型、肤色、服饰、动作或镜头。'
      case 'face': return source + '：只采用脸部身份与五官特征，忽略其身体、发型发色、肤色、服饰、动作和背景。'
      case 'body': return source + '：只采用与图1相容的可见形体厚度与轮廓（包括着衣胸部）；忽略身份、发型、肤色、服饰、动作、背景及与图1冲突的身体比例。'
    }
  })
  const faceRule = face === 'auto'
    ? (roles.some(role => role === 'face' || role === 'front' || role === 'left')
      ? '脸型优先采用用户指定脸部参考或同一角色正侧面中可确认的脸部特征；没有证据时根据图1可见头颈和整体比例合理设计。'
      : '脸型、五官在背影中不可见；根据图1能看见的头颈比例、发型和整体身体比例合理设计自然的脸型与五官，不声称推断真实面容。')
    : '脸型按用户指定：' + BACK_FACE_SHAPES[face] + '。其余五官仅采用所选脸部参考及同角色参考的可见信息；缺失则合理补全。指定脸型不能改变图1头部大小、后脑轮廓和头颈位置。'
  return [
    '任务：从图1的单人正后方 180° 背影母图，补全同一角色在同一瞬间的正面和人物自身左侧正侧面。图1不是正面或侧面。背面原图由应用在本地作为三视图右格，绝不要求模型重绘或输出第三格。',
    '【图1唯一主基准】严格保留其已知可见形状与视觉体量：肩宽、腰宽、胯宽及肩胯比例，腰胯差与腰侧至臀胯、大腿外侧的连续曲线；大腿、小腿粗细、腿间距、骨盆高度、髋至膝至踝长度关系、头身比、躯干长度、肢体长度和原承重脚。不得瘦身、收胯、缩腿粗、拉长腿、抬高骨盆或重设人体结构；不能将不同体型模板套到背影上。仅允许视角和遮挡带来的自然投影变化。',
    '【属性隔离】图1提供已知形体、姿态、发型发色、基础肤色、已见服饰及画风。新增参考只能补足所选属性；任何与图1可确认的轮廓、动作或服饰冲突的信息均舍弃。' + (references.length ? '\n' + references.join('\n') : '\n只有图1，没有其他参考。'),
    '【不可见信息】' + faceRule + ' 着衣胸部体量优先参考所选正面、侧面或形体图的实际可见信息；没有相关参考时，只在与背影可见肩宽、躯干厚度及服饰相容的范围内自然补全，不默认夸张、压缩或精确数值。保持服饰覆盖，不移除衣物，不增加开口或透视。不可见的真实身体尺寸不能仅凭背影确定；推断不是测绘或身份确认。',
    '【动作和观察方位】维持同一肩骨盆角度、各关节弯曲、左右肢体、支撑点、重心和头部相对躯干朝向。正面以躯干解剖前方为准，侧面为人物自身左侧的 90°，不回头迎镜头、不镜像、不换姿势。镜头高度、焦距、俯仰和距离一致。延续图1的景别与可见范围；全身保持头脚完整，半身保持原有裁切，不补画图外身体。',
    '【唯一输出】一张横版图片，严格等宽两格，左半格仅一张正面 0°，右半格仅一张人物左正侧面 90°，两人像实际为同一角色。人物同等比例、每格独立居中，有清晰中间分隔及安全边距，完整保留各自可见部位，不跨过正中间；无第三格、无背面、无图1拼贴、无特写、无文字、无标线、无水印。两格用于本地和图1排成完整三视图。',
  ].join('\n\n')
}

export function planBackReference(inputs: BackReferenceInputs, settings?: Studio3Settings): GenerationRequest {
  if (!inputs.rear || !inputs.confirmed) throw Error('请选择并确认图1为单人正后方背影')
  if (!Object.hasOwn(BACK_FACE_SHAPES, inputs.face) || inputs.extras.some(row => !Object.hasOwn(BACK_REFERENCE_ROLES, row.role))) throw Error('请检查脸型与附加参考用途')
  const provider = getAndroidProvider(settings?.provider ?? 'gpt') ?? getAndroidProvider('gpt')!
  const photos = [inputs.rear, ...inputs.extras.map(row => row.photo)]
  if (photos.length > provider.limit) throw Error(provider.name + ' 最多支持 ' + provider.limit + ' 张参考图，请移除多余参考或改选厂商（不会自动丢图）')
  if (new Set(photos.map(photo => photo.image.id)).size !== photos.length) throw Error('同一张图不应重复添加')
  const sizes = photos.map(photo => byteLength(photo.value))
  if (sizes.some((bytes, i) => bytes < 1 || bytes > MAX_IMAGE_BYTES || bytes !== photos[i].image.bytes)) throw Error('参考图大小不符合要求，或原图已损坏，请重选')
  const totalMb = provider.id === 'gemini' ? 14 : 24
  if (sizes.reduce((a, b) => a + b, 0) > totalMb * 1024 * 1024) throw Error('参考图合计超过 ' + totalMb + ' MiB，请移除部分参考')
  const model = provider.models.find(item => item.value === settings?.model)?.value ?? provider.models[0].value
  const quality = MODEL_QUALITIES.find(q => q === settings?.quality) ?? 'medium'
  return { provider: provider.id, model, quality, size: BACK_REFERENCE_SIZE, prompt: backReferencePrompt(inputs.face, inputs.extras.map(row => row.role)), images: photos.map(photo => photo.value) }
}
export function backReferenceSnapshot(inputs: BackReferenceInputs): BackReferenceSnapshot {
  if (!inputs.rear) throw Error('缺少背面原图')
  return { rear: inputs.rear.image, face: inputs.face, references: inputs.extras.map(({ photo, role }) => ({ image: photo.image, role })) }
}

export function backReferencePanelBounds(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || height < 1 || width <= height || width > 2 * height)
    throw Error('候选图不是约定的横版双格，请核对原输出；不会错误裁成三视图')
  const split = Math.round(width / 2)
  return [{ x: 0, width: split, height }, { x: split, width: width - split, height }]
}
async function decode(url: string) {
  if (!/^data:image\/(png|jpeg);base64,/i.test(url) || !isAndroidLocalImage(url)) throw Error('无法读取本机 PNG／JPEG 图像')
  const image = new Image()
  image.src = url
  try { await image.decode() } catch { throw Error('无法解码候选或背影原图') }
  if (!image.naturalWidth || !image.naturalHeight) throw Error('图像尺寸无效')
  return image
}
export async function validateBackCandidate(url: string) {
  const image = await decode(url)
  return backReferencePanelBounds(image.naturalWidth, image.naturalHeight)
}

/** Only call following user inspection of exactly two correctly positioned candidates.
 * The source rear is never included in the model output or repainted; every input pixel
 * remains available in the original source history, and the displayed rear is fit only. */
export async function renderBackReferenceTurnaround(candidate: string, rear: string) {
  const [generated, original] = await Promise.all([decode(candidate), decode(rear)])
  const panes = backReferencePanelBounds(generated.naturalWidth, generated.naturalHeight)
  const layout = turnaroundCanvasLayout([...panes, { width: original.naturalWidth, height: original.naturalHeight }])
  const canvas = document.createElement('canvas')
  canvas.width = layout.width; canvas.height = layout.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('设备无法本地排版')
  ctx.fillStyle = '#edecea'; ctx.fillRect(0, 0, canvas.width, canvas.height)
  panes.forEach((pane, i) => {
    const f = layout.frames[i]
    ctx.drawImage(generated, pane.x, 0, pane.width, pane.height, f.x, f.y, f.width, f.height)
  })
  const rearFrame = layout.frames[2]
  ctx.drawImage(original, rearFrame.x, rearFrame.y, rearFrame.width, rearFrame.height)
  const data = canvas.toDataURL('image/png')
  if (!data.startsWith('data:image/png;base64,') || data.length > Math.ceil(16 * 1024 * 1024 / 3) * 4 + 22) throw Error('本地排版超出图片保存限制')
  return data
}
