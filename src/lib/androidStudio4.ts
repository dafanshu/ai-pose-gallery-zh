import type { GptParams } from '@/types/gallery'
import { ANDROID_DEFAULT_IMAGE_MODEL, ANDROID_IMAGE_MODELS, ANDROID_REFERENCE_LIMIT, type GenerationRequest } from './androidStudio'
import { isAndroidLocalImage } from './androidReferenceFavorites'
import { idbListPrefix, idbRead, idbWrite, idbWriteMany } from './idbStorage'

const PREFIX = 'android_studio4:'
const RECORD = PREFIX + 'record:'
const imageKey = (id: string) => PREFIX + 'image:' + id
const DRAFT = PREFIX + 'draft:v1'
const ATTACHMENTS = PREFIX + 'attachments:v1'
export const STUDIO4_PROMPT_LIMIT = 32000

export type Studio4Draft = Pick<GptParams, 'size' | 'quality'> & { prompt: string; model: string }
export type Studio4Attachment = { id: string; name: string; url: string; cropUrl?: string }
export type Studio4History = Omit<GenerationRequest, 'images'> & { id: string; createdAt: number; attachmentCount?: number }
export const studio4DefaultDraft: Studio4Draft = { prompt: '', model: ANDROID_DEFAULT_IMAGE_MODEL, size: 'auto', quality: 'medium' }

function normalizeDraft(draft?: Partial<Studio4Draft>): Studio4Draft {
  return {
    prompt: typeof draft?.prompt === 'string' ? draft.prompt.slice(0, STUDIO4_PROMPT_LIMIT) : '',
    model: ANDROID_IMAGE_MODELS.find(row => row.value === draft?.model)?.value ?? studio4DefaultDraft.model,
    size: draft?.size && ['auto', '1024x1024', '1024x1536', '1536x1024'].includes(draft.size) ? draft.size : studio4DefaultDraft.size,
    quality: draft?.quality && ['auto', 'low', 'medium', 'high'].includes(draft.quality) ? draft.quality : studio4DefaultDraft.quality,
  }
}

export function readStudio4Draft(storage: Pick<Storage, 'getItem'>) {
  try { return normalizeDraft(JSON.parse(storage.getItem(DRAFT) ?? 'null')) }
  catch { return { ...studio4DefaultDraft } }
}
export function writeStudio4Draft(storage: Pick<Storage, 'setItem'>, draft: Studio4Draft) {
  storage.setItem(DRAFT, JSON.stringify(draft))
}

export function isStudio4Reference(url?: string): url is string {
  return isAndroidLocalImage(url) && /^data:image\/(?:png|jpeg);base64,/.test(url)
}

export function studio4AttachmentImage(item: Studio4Attachment) {
  return item.cropUrl ?? item.url
}

export async function readStudio4Attachments(): Promise<Studio4Attachment[]> {
  await attachmentWrites
  const items = await idbRead<Studio4Attachment[]>(ATTACHMENTS)
  if (items === undefined) return []
  if (!Array.isArray(items) || items.length > ANDROID_REFERENCE_LIMIT || items.some(item =>
    !item || typeof item.id !== 'string' || typeof item.name !== 'string' ||
    !isStudio4Reference(item.url) || (item.cropUrl !== undefined && !isStudio4Reference(item.cropUrl)))) {
    throw Error('无法读取附件草稿')
  }
  return items
}

let attachmentWrites: Promise<void> = Promise.resolve()
export function writeStudio4Attachments(items: Studio4Attachment[]) {
  // Preserve edit order even when navigation unmounts and remounts the workbench.
  const write = attachmentWrites.then(() => idbWrite(ATTACHMENTS, items))
  attachmentWrites = write.catch(() => {})
  return write
}

export function planStudio4(draft: Studio4Draft, attachments: readonly Studio4Attachment[] = []): GenerationRequest {
  if (!draft.prompt.trim()) throw Error('请先输入提示词')
  if (draft.prompt.length > STUDIO4_PROMPT_LIMIT) throw Error('提示词超过 32000 字符')
  const { model, size, quality } = normalizeDraft(draft)
  if (attachments.length > ANDROID_REFERENCE_LIMIT) throw Error(`附件最多 ${ANDROID_REFERENCE_LIMIT} 张`)
  const images = attachments.map(studio4AttachmentImage)
  if (!images.every(isStudio4Reference)) throw Error('附件须为本机 PNG 或 JPEG 图片，请移除不可用的附件后再生成')
  const sizes = images.map(url => {
    const length = url.length - url.indexOf(',') - 1
    const padding = url.endsWith('==') ? 2 : url.endsWith('=') ? 1 : 0
    return Math.floor(length * 3 / 4) - padding
  })
  const oversized = sizes.findIndex(size => size > 5 * 1024 * 1024)
  if (oversized >= 0) throw Error(`图 ${oversized + 1} 超过 5 MiB，请选取局部或换一张较小的图片`)
  if (sizes.reduce((sum, size) => sum + size, 0) > 24 * 1024 * 1024) throw Error('附件合计超过 24 MiB，请裁剪或移除部分图片')
  // Native GPT selects generations for an empty array and edits for an ordered list.
  return { provider: 'gpt', model, size, quality, prompt: draft.prompt, images }
}

export function createStudio4Record(request: GenerationRequest): Studio4History {
  const { provider, model, size, quality, prompt, images } = request
  return { id: crypto.randomUUID(), createdAt: Date.now(), provider, model, size, quality, prompt, ...(images.length ? { attachmentCount: images.length } : {}) }
}

export const studio4Title = (item: Studio4History) => item.prompt.trim().replace(/\s+/g, ' ').slice(0, 72) || '文生图'
export const readStudio4HistoryImage = (id: string) => idbRead<string>(imageKey(id))
export async function readStudio4History() {
  const records = await idbListPrefix<Studio4History>(RECORD)
  return records.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
}

export async function saveStudio4History(item: Studio4History, dataUrl: string) {
  if (!isAndroidLocalImage(dataUrl)) throw Error('生成结果不是有效的本机图片')
  // Commit metadata and original together, independently of every other workbench.
  await idbWriteMany([[RECORD + item.id, item], [imageKey(item.id), dataUrl]])
}

// History originals have their own keys. Template covers, attachments, and other studios
// are independent copies; never delete them when dropping a generation record.
export function deleteStudio4History(id: string) {
  return idbWriteMany([], [RECORD + id, imageKey(id)])
}
