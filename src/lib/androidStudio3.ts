import { ANDROID_IMAGE_MODELS, getAndroidProvider, type AndroidProvider } from './androidStudio'
import { MODEL_QUALITIES, type StoredImage, type Studio2Draft } from './androidFixedCharacter'
import { isAndroidLocalImage } from './androidReferenceFavorites'
import { idbRead, idbWrite } from './idbStorage'

const MAX_MASTER_BYTES = 5 * 1024 * 1024
const LAST_RESULT = 'android_studio3_turnaround:last'

export const TURNAROUND_SIZE = '1536x1024'
export const TURNAROUND_PROMPT = [
  '生成一张横版角色三视图对照图。唯一输入图是造型母版，三个画格是同一人物在同一瞬间的三个观察角度，不是三次独立拍摄，也不是三个人。只改变相机绕人物的观察方位；不改变人物动作、服饰、形体、身份或画风。',
  '画面从左至右严格只有三格：正面 0°、人物左侧的正侧面 90°、正背面 180°。方位以躯干为准，而不是以脸或视线为准。保持头部相对肩胸的转角和视线方向，不为朝镜头看而转头；不把正侧面或正背面画成斜侧、回眸或正面。母版原有的扭身与转头随身体原样保留，只按照该观察方向自然显示可见部分。',
  '锁定母版同一动作：肩与骨盆的相对角度、每侧肘膝弯曲、手势、脚的位置、承重腿、单脚或双脚支撑及接触点不变。取侧面和背面时不镜像、不换左右手或支撑腿、不站直、不换成标准 T 形。保留动作依赖的可见支撑物及其接触关系，不复制无关背景物件。',
  '保持同一人物的脸型、五官、发型发色与肤色，同一骨段长度、头身比、肩宽、躯干与腰胯比例、四肢体量。轮廓仅随视角和遮挡自然变化，不缩窄、拉长或重新设计身体。',
  '保留同一套服饰、鞋袜、配饰的层次、颜色、面料、领口、衣长、剪裁、穿戴位置和覆盖范围。对母版未展示的衣物表面，只连续补齐同款的保守细节；不加新开口、透视、纹样或配饰，不减少覆盖，不猜测衣物遮住的人体细节。',
  '三格等宽、同一机位高度与人物比例，使用统一浅灰背景和柔和均匀光线，人物不重叠。保持母版裁切层级：全身母版三格都保留头顶和鞋底并留安全边距；半身母版只做同范围的三视图，不补画画面外身体。相同地面或裁切基准，不强行拉齐轮廓。只交付一张三格图片，不加特写、文字、标线、标志或水印。',
].join('\n\n')

type Settings = Pick<Studio2Draft, 'provider' | 'model' | 'quality'>
export function planStudio3(master: StoredImage | undefined, settings?: Settings) {
  if (!master) throw Error('请先选择一份造型母版')
  if (!Number.isInteger(master.bytes) || master.bytes <= 0 || master.bytes > MAX_MASTER_BYTES)
    throw Error('造型母版大小不符合生图要求，请在合成台 2 换用有效的本地图片')
  const provider = getAndroidProvider(settings?.provider ?? 'gpt') ?? getAndroidProvider('gpt')!
  const model = provider.models.find(item => item.value === settings?.model)?.value
    ?? (provider.id === 'gpt' ? ANDROID_IMAGE_MODELS[0].value : provider.models[0].value)
  const requestedQuality = settings?.quality ?? 'medium'
  const quality = (MODEL_QUALITIES as readonly string[]).includes(requestedQuality) ? requestedQuality : 'medium'
  return { master, provider: provider.id, model, prompt: TURNAROUND_PROMPT, size: TURNAROUND_SIZE, quality }
}

export async function generateStudio3(
  plan: ReturnType<typeof planStudio3>,
  readMaster: (image: StoredImage) => Promise<string>,
  generate: (request: { provider: AndroidProvider; model: string; prompt: string; size: string; quality: string; images: string[] }) => Promise<{ dataUrl: string }>,
) {
  const { master, ...request } = plan
  const source = await readMaster(master)
  if (!/^data:image\/(?:png|jpeg);base64,/i.test(source) || !isAndroidLocalImage(source)) throw Error('无法读取造型母版，请在合成台 2 核对原图')
  const { dataUrl } = await generate({ ...request, images: [source] })
  if (!dataUrl?.startsWith('data:image/png;base64,') || !isAndroidLocalImage(dataUrl)) throw Error('未收到可预览和保存的 PNG 结果')
  return dataUrl
}

export type Studio3Result = { id: string; assetName: string; version: number; createdAt: number; dataUrl: string }
export const createStudio3Result = (assetName: string, version: number, dataUrl: string): Studio3Result =>
  ({ id: crypto.randomUUID(), assetName, version, createdAt: Date.now(), dataUrl })
export const readStudio3Result = () => idbRead<Studio3Result>(LAST_RESULT)
export const writeStudio3Result = (result: Studio3Result) => idbWrite(LAST_RESULT, result)
