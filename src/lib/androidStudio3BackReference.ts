import { STYLE_PRESETS, androidBodyStyle } from '@/services/aiGenerator'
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
export type BackReferenceInputs = { rear?: BackPhoto; confirmed: boolean; correctRear?: boolean; face: BackFaceShape; stylePreset?: string; extras: { photo: BackPhoto; role: BackReferenceRole }[] }
export type BackReferenceSnapshot = { rear: StoredImage; correctRear?: true; face: BackFaceShape; stylePreset?: string; references: { image: StoredImage; role: BackReferenceRole }[] }
export type BackReferenceHistoryPayload = { inputs: BackReferenceInputs; candidate: string }
export type BackReferencePending = BackReferenceHistoryPayload & { plan: Omit<GenerationRequest, 'images'>; issue?: string }
export const emptyBackReference = (): BackReferenceInputs => ({ confirmed: false, correctRear: false, face: 'auto', stylePreset: 'none', extras: [] })
// Absent fields in existing inputs and snapshots mean the exact old prompt, not a new photographic default.
export const resolveBackReferenceStyle = (value?: string) =>
  typeof value === 'string' && Object.hasOwn(STYLE_PRESETS, value) ? value : 'none'
export const backReferenceStyleLabel = (value?: string) => STYLE_PRESETS[resolveBackReferenceStyle(value)]!.label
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

export function backReferencePrompt(face: BackFaceShape, roles: readonly BackReferenceRole[], correctRear = false, stylePreset = 'none') {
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
      ? '脸型优先采用用户指定脸部参考或同一角色正侧面中清晰、未遮挡的可确认脸部特征；没有清晰证据时根据图1可见头颈和整体比例设计自然虚构五官。'
      : '脸型、五官在背影中不可见；根据图1能看见的头颈比例、发型和整体身体比例设计自然虚构五官及脸型，不声称推断真实面容。')
    : '脸型按用户指定：' + BACK_FACE_SHAPES[face] + '。其余五官仅采用所选脸部参考及同角色参考清晰、未遮挡的可见信息；缺失则设计自然虚构五官。指定脸型不能改变图1头部大小、后脑轮廓和头颈位置。'
  const sections = [
    '任务：从图1的单人正后方 180° 背影母图，补全同一角色在同一瞬间的正面和人物自身左侧正侧面。图1不是正面或侧面。背面原图由应用在本地作为三视图右格，绝不要求模型重绘或输出第三格。',
    '【图1唯一主基准】严格保留其已知可见形状与视觉体量：肩宽、腰宽、胯宽及肩胯比例，腰胯差与腰侧至臀胯、大腿外侧的连续曲线；大腿、小腿粗细、腿间距、骨盆高度、髋至膝至踝长度关系、头身比、躯干长度、肢体长度和原承重脚。不得瘦身、收胯、缩腿粗、拉长腿、抬高骨盆或重设人体结构；不能将不同体型模板套到背影上。仅允许视角和遮挡带来的自然投影变化。',
    '【属性隔离】图1提供已知形体、姿态、发型发色、基础肤色、已见服饰及画风。新增参考只能补足所选属性；任何与图1可确认的轮廓、动作或服饰冲突的信息均舍弃。' + (references.length ? '\n' + references.join('\n') : '\n只有图1，没有其他参考。'),
    '【不可见信息】' + faceRule + ' 着衣胸部体量优先参考所选正面、侧面或形体图的实际可见信息；没有相关参考时，只在与背影可见肩宽、躯干厚度及服饰相容的范围内自然补全，不默认夸张、压缩或精确数值。保持服饰覆盖，不移除衣物，不增加开口或透视。不可见的真实身体尺寸不能仅凭背影确定；推断不是测绘或身份确认。',
    '【生成候选完整性（优先于继承原图景别、遮挡和缺陷）】图1及全部附加参考中的马赛克、像素化、模糊、遮脸贴纸、黑块、外部遮挡及画幅裁切仅表示信息缺失，不是身份、服饰、画风或形体属性，不复制到任何生成格。遇到脸部被人为遮蔽，按上面的选定脸型或清晰且用途相符的参考设计同一角色自然连贯的脸；没有清晰证据时新设计虚构五官，不反推、复原或声称识别被遮蔽的真实面容，各生成角度统一使用这一设计。根据图1可见骨段、关节、轮廓、姿态和选择的参考，主动合理补全画外或被无关物体遮挡的头、手臂、手、腿、脚及相应衣物鞋履，使人体解剖连接完整，服饰覆盖一致；未知尺寸和动作只在符合已知信息的范围内保守推断，绝不为补全而改变已知形状、体量或姿态。各视角自然自遮挡（例如侧面远侧手臂被躯干挡住）仍应符合真实投影，不要求强行露出每个肢体，不为露出四肢而改变姿势；保留正常发型、衣物、配饰、必要接触支撑物或本来就有的自然遮挡。所有生成格都要从头顶到鞋底完整全身入镜、有安全边距，不继承输入裁切，不新增马赛克、模糊块或缺肢。此完整性规则只作用于模型生成格，不重绘默认模式本地使用的背影原图。',
    '【动作和观察方位】维持同一肩骨盆角度、各关节弯曲、左右肢体、支撑点、重心和头部相对躯干朝向。正面以躯干解剖前方为准，侧面为人物自身左侧的 90°，不回头迎镜头、不镜像、不换姿势。镜头高度、焦距、俯仰和距离一致。按完整全身重新取景，保持真实自然透视及已知身体比例，允许扩大取景范围以容纳合理补全的部分。',
    '【唯一输出】一张横版图片，严格等宽两格，左半格仅一张正面 0°，右半格仅一张人物左正侧面 90°，两人像实际为同一角色。人物同等比例、每格独立居中，有清晰中间分隔及安全边距，完整全身头顶到鞋底入镜，完整保留各自可见部位，不跨过正中间；无第三格、无背面、无图1拼贴、无特写、无文字、无标线、无水印。两格用于本地和图1排成完整三视图。',
  ]
  if (correctRear) {
    sections[0] = '任务：图1为用户明确指定的单人背面或近背面原始参考，可能背景杂乱、人物被无关物体局部遮挡或镜头有偏角。只处理该角色，统一补全同一角色的正面、人物自身左侧面、校正后正背面。背面校正已由用户选择允许重绘，但图1始终是已知人物信息的主基准；原背影在应用中独立保留，不输出原参考拼贴。'
    sections[1] += '\n校正倾斜、偏轴及透视时自然改变可见投影，不改变实际骨段关系、已知体量、肩胯比、躯干和腿部视觉宽厚。不得为画面更整齐而美化、瘦身或重塑人体；遮挡及原画幅外未知部分仅保守补全，不当作已知尺寸。'
    sections[2] = sections[2].replaceAll('动作或镜头。', '动作；机位按本次三视图纠正要求。')
    sections[5] = '【正后方校正、动作及背景】把镜头方位统一纠正：左为人物解剖正面 0°，中为人物自身左正侧面 90°，右为正后方 180°；右格相机沿人物躯干解剖后方正对，不偏轴、不斜侧、不用广角畸变，不为看镜头新增回眸，不镜像。保持图1可见的头部相对躯干朝向、肩骨盆角度、左右肢体、关节姿态、承重和必要接触点；纠正观察方向与透视，必要时扩大取景并补全原图缺失部位，不另设人物姿势。三格使用相同镜头高度、距离、焦距和画面尺度，完整全身头顶到鞋底入镜。删除无关背景、杂物以及与角色无关的遮挡，采用统一简洁浅灰背景；保留原服饰、鞋履、饰品、必要支撑物及其接触关系，不因去背景而改变人物体型。若原图有裁切或不可见部位，只合理保守补全，不虚构精确身材或身份。'
    sections[6] = '【唯一输出】一次生成一张横版等宽三格图片，左格仅同一角色正面 0°，中格仅人物自身左侧正侧面 90°，右格仅校正后正背面 180°，不得额外输出原背影对照。每格完整全身、等高、独立居中，头脚与跨格处留安全边距。三格保持同一人同一套服饰与动作。无第四格、无拼贴、无特写、无文字、无标线、无水印。第三格是校正候选而不是背影原始像素，需由用户核对；不要求伪造未见部位的真实几何。'
  }
  const style = resolveBackReferenceStyle(stylePreset)
  if (style !== 'none') {
    // Use the shared pose-safe treatment, not a preset's competing lens/framing/background instructions.
    // Preserve the exact old default prompt so legacy 1137 histories still restore.
    sections[2] = sections[2].replace('已见服饰及画风。', '已见服饰；画风只按用户选定预设。')
    const skin = ['realistic', 'fashion', 'film'].includes(style)
      ? ' 真实摄影质感，保留与全身照实际分辨率相符的自然细微毛孔、肤色细微变化、眼周及唇部细纹与自然明暗过渡；避免磨皮、美颜滤镜、蜡像感、塑料反光、CG 渲染感、过度锐化，不改变五官、年龄或肤色。' : ''
    sections.splice(3, 0, '【画风预设（只改变生成格的视觉表现）】' + STYLE_PRESETS[style]!.label + '：' + androidBodyStyle(style, true) + skin +
      ' 所有模型生成格采用同一画风，不另造身份、改变脸型、发型、年龄、肤色、已知体型、服饰覆盖、姿态、机位、画幅或必要支撑；保留本任务背景与构图约束，不因画风加入新场景、道具或视角，不模仿参考图画风。' +
      (correctRear ? ' 校正后的背面与正侧面统一画法，原背影独立保留。' : ' 只改变正面与左侧面生成格，右格仍本地等比显示原背影，可能存在画风差异。'))
  }
  return sections.join('\n\n')
}

export function planBackReference(inputs: BackReferenceInputs, settings?: Studio3Settings): GenerationRequest {
  if (!inputs.rear || !inputs.confirmed) throw Error(inputs.correctRear === true ? '请选择并确认图1为可辨认的单人背面或近背面，且允许校正' : '请选择并确认图1为单人正后方背影')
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
  return { provider: provider.id, model, quality, size: BACK_REFERENCE_SIZE, prompt: backReferencePrompt(inputs.face, inputs.extras.map(row => row.role), inputs.correctRear === true, resolveBackReferenceStyle(inputs.stylePreset)), images: photos.map(photo => photo.value) }
}
export function backReferenceSnapshot(inputs: BackReferenceInputs): BackReferenceSnapshot {
  if (!inputs.rear) throw Error('缺少背面原图')
  return { rear: inputs.rear.image, face: inputs.face, references: inputs.extras.map(({ photo, role }) => ({ image: photo.image, role })), ...(inputs.correctRear === true ? { correctRear: true as const } : {}), ...(resolveBackReferenceStyle(inputs.stylePreset) !== 'none' ? { stylePreset: resolveBackReferenceStyle(inputs.stylePreset) } : {}) }
}

export function backReferencePanelBounds(width: number, height: number, correctRear = false) {
  const count = correctRear ? 3 : 2
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || height < 1 || width <= height || width > count * height)
    throw Error(correctRear ? '候选图不是约定的横版三格，请核对原输出；不会错误收录校正背面' : '候选图不是约定的横版双格，请核对原输出；不会错误裁成三视图')
  // Geometry alone cannot prove the model supplied two/three people or their
  // orientations. An explicit user inspection is required before history/archive.
  return Array.from({ length: count }, (_, i) => {
    const x = Math.round(width * i / count)
    return { x, width: Math.round(width * (i + 1) / count) - x, height }
  })
}
async function decode(url: string) {
  if (!/^data:image\/(png|jpeg);base64,/i.test(url) || !isAndroidLocalImage(url)) throw Error('无法读取本机 PNG／JPEG 图像')
  const image = new Image()
  image.src = url
  try { await image.decode() } catch { throw Error('无法解码候选或背影原图') }
  if (!image.naturalWidth || !image.naturalHeight) throw Error('图像尺寸无效')
  return image
}
export async function validateBackCandidate(url: string, correctRear = false) {
  const image = await decode(url)
  return backReferencePanelBounds(image.naturalWidth, image.naturalHeight, correctRear)
}

/** Prepare the preview; only save after explicit visual confirmation.
 * Default mode fits the original rear without repainting. Opt-in correction
 * keeps the original three-panel render from the model, without substituting
 * the uncorrected image or issuing a second request. */
export async function renderBackReferenceTurnaround(candidate: string, rear: string, correctRear = false) {
  const [generated, original] = await Promise.all([decode(candidate), decode(rear)])
  const panes = backReferencePanelBounds(generated.naturalWidth, generated.naturalHeight, correctRear)
  if (correctRear) {
    // Keep provider-returned PNG bytes, including the verified corrected third
    // panel. Native generation already returns PNG; support JPEG without crop.
    if (candidate.startsWith('data:image/png;base64,') && candidate.length <= Math.ceil(16 * 1024 * 1024 / 3) * 4 + 22) return candidate
    const canvas = document.createElement('canvas')
    canvas.width = generated.naturalWidth; canvas.height = generated.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('设备无法读取校正三视图')
    ctx.drawImage(generated, 0, 0)
    const output = canvas.toDataURL('image/png')
    if (!output.startsWith('data:image/png;base64,') || output.length > Math.ceil(16 * 1024 * 1024 / 3) * 4 + 22) throw Error('校正三视图超出保存限制')
    return output
  }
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
