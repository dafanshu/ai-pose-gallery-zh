import { ANDROID_DEFAULT_IMAGE_MODEL, ANDROID_IMAGE_MODELS } from './androidStudio'
import { stageStudio2Image } from './androidFixedCharacter'
import { idbDeleteMany, idbListPrefix, idbRead, idbWrite, idbWriteMany } from './idbStorage'
import type { AndroidGalleryItem } from './androidGallery'
import type { ReferenceSlot } from './randomRecipe'

export type CustomGalleryEntry = Omit<AndroidGalleryItem, 'dataUrl'> & { id: string; createdAt: number; thumbnail: string }
const prefix = 'android-custom-gallery-v1:'
const rowKey = (slot: ReferenceSlot, id: string) => prefix + 'entry:' + slot + ':' + id
const imageKey = (id: string) => prefix + 'image:' + id

export const CUSTOM_GALLERY_TYPES = {
  portrait: '人脸',
  costume: '服饰',
  pose: '姿势',
} satisfies Record<ReferenceSlot, string>

const prompts = {
  portrait: '制作人脸身份参考图。只保留源图中已经可见且可辨认的头部身份信息：脸型、五官比例、发型、发色及基础肤色。以源图头部朝向为准，不改变年龄与身份，不去除口罩或其他遮挡，不推断被遮挡的五官。使用安静的纯色背景、均匀自然光，不美颜，不参考原图穿搭、身体形体或背景；无需展示全身。',
  costume: '制作不带人物的服饰参考图。把源图中可确认的服装、鞋袜和配饰按从上到下的顺序清晰平铺或分件陈列在纯色背景上。保留颜色、纹样、领袖结构、剪裁、正反可见细节和层次。不要人物、人体轮廓或体型信息。未知部位不补画，不添加看不见的单品或品牌。',
  pose: '制作动作参考图。用中性、穿不透明简洁贴身运动装的示意人偶替代原人物。只迁移原图可见的动作、身体朝向、关节角度、重心、接触点、视角及取景。保持左右一致、半身仍是半身；不补画被遮挡或画外的部分，不复制原人物身份、身材、服装或背景。使用纯色背景，保留理解动作必需的支撑面。',
} satisfies Record<ReferenceSlot, string>

export function planCustomGalleryAsset(slot: ReferenceSlot, model?: string) {
  return {
    provider: 'gpt' as const,
    model: ANDROID_IMAGE_MODELS.find(item => item.value === model)?.value ?? ANDROID_DEFAULT_IMAGE_MODEL,
    size: slot === 'portrait' ? '1024x1024' : 'auto',
    quality: 'medium',
    prompt: prompts[slot] + '\n只输出一张清晰、可直接作为参考的图片，不做拼图，不添加文字、标注或水印。',
  }
}

export const CUSTOM_ASSET_PROMPT_LIMIT = 2000

const promptCreation = {
  portrait: '按以下描述创作一位虚构成年人物的正面身份参考图。保留描述指定的五官、脸型、发型、肤色和画风。\n人物正视镜头，头顶与发型完整，构图到肩线，不展示完整穿搭，背景简洁，面部光线均匀、五官清晰。只输出单人单图，不拼图，不加文字、水印。',
  costume: '按以下描述制作不带人物的服饰参考图。保留指定的颜色、材质、剪裁、纹样与搭配层次，只展示描述中有的服装、鞋袜或配饰。以平铺或分件陈列呈现，单品边缘完整清楚、互不遮挡，使用纯色背景。不要人物、人体轮廓、文字、标注或水印，只输出一张图。',
  pose: '按以下描述制作一张姿势参考图。使用穿不透明简洁运动装的中性成年示意人偶。清楚呈现指定的身体朝向、关节弯曲、左右方向、重心和支撑点。遵循指定的视角与取景；未指定取景时默认全身，完整呈现头、手和脚。背景简洁，只保留理解姿势所需的支撑物。不突出身份、体型或穿搭，不拼图，不加文字、水印。',
} satisfies Record<ReferenceSlot, string>

export function planPromptCustomGalleryAsset(slot: ReferenceSlot, description: string, model?: string) {
  const text = description.trim()
  const label = CUSTOM_GALLERY_TYPES[slot]
  if (!text || text.length > CUSTOM_ASSET_PROMPT_LIMIT) throw Error(`请输入不超过 ${CUSTOM_ASSET_PROMPT_LIMIT} 个字符的${label}描述。`)
  return {
    ...planCustomGalleryAsset(slot, model),
    images: [],
    prompt: promptCreation[slot] + `\n\n${slot === 'portrait' ? '人物' : label}描述：\n` + text,
  }
}

export function customGalleryLabels(name: string, text: string) {
  const clean = (value: string) => value.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().replace(/\s+/gu, ' ')
  const label = clean(name)
  if (!label || [...label].length > 60) throw Error('请输入 1–60 个字符的素材名称。')
  const tags = new Map<string, string>()
  for (const value of text.split(/[,，、;；\n]+/u)) {
    const tag = clean(value).replace(/^#+\s*/u, '')
    if (tag && !tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag)
  }
  if (tags.size > 12 || [...tags.values()].some(tag => [...tag].length > 24)) throw Error('最多 12 个标签，每个不超过 24 个字符。')
  return { name: label, tags: [...tags.values()] }
}

export function filterCustomGallery(items: readonly CustomGalleryEntry[], query: string, tag = '') {
  const words = query.normalize('NFKC').toLowerCase().trim().split(/\s+/u).map(word => word.replace(/^#+/u, '')).filter(Boolean)
  return items.filter(item => (!tag || item.tags.includes(tag)) &&
    words.every(word => `${item.name} ${item.tags.join(' ')}`.toLowerCase().includes(word)))
}

export async function listCustomGallery(slot: ReferenceSlot) {
  return (await idbListPrefix<CustomGalleryEntry>(prefix + 'entry:' + slot + ':')).sort((a, b) => b.createdAt - a.createdAt)
}

export async function saveCustomGallery(slot: ReferenceSlot, name: string, tags: string, dataUrl: string) {
  const labels = customGalleryLabels(name, tags)
  // Limit the result to the same format and byte size the native reference picker can submit.
  const { value, thumb } = await stageStudio2Image(dataUrl)
  const id = crypto.randomUUID()
  const entry = { id, slot, ...labels, thumbnail: thumb, createdAt: Date.now() }
  await idbWriteMany([[rowKey(slot, id), entry], [imageKey(id), value]])
  return entry
}

export async function renameCustomGallery(entry: CustomGalleryEntry, name: string, tags: string) {
  const next = { ...entry, ...customGalleryLabels(name, tags) }
  await idbWrite(rowKey(next.slot, next.id), next)
  return next
}

export const deleteCustomGallery = (entry: CustomGalleryEntry) =>
  idbDeleteMany([rowKey(entry.slot, entry.id), imageKey(entry.id)])

export async function selectCustomGallery({ id, slot, name, tags }: CustomGalleryEntry): Promise<AndroidGalleryItem> {
  const dataUrl = await idbRead<string>(imageKey(id))
  if (!dataUrl) throw Error('本机素材图片读取失败，请重新制作。')
  return { slot, name, tags, dataUrl }
}
