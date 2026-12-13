import type { GptParams } from '@/types/gallery'
import { ANDROID_DEFAULT_IMAGE_MODEL, ANDROID_IMAGE_MODELS, type GenerationRequest } from './androidStudio'
import { isAndroidLocalImage } from './androidReferenceFavorites'
import { idbListPrefix, idbRead, idbWriteMany } from './idbStorage'

const PREFIX = 'android_studio4:'
const RECORD = PREFIX + 'record:'
const imageKey = (id: string) => PREFIX + 'image:' + id
const DRAFT = PREFIX + 'draft:v1'
export const STUDIO4_PROMPT_LIMIT = 32000

export type Studio4Draft = Pick<GptParams, 'size' | 'quality'> & { prompt: string; model: string }
export type Studio4History = Omit<GenerationRequest, 'images'> & { id: string; createdAt: number }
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

export function planStudio4(draft: Studio4Draft): GenerationRequest {
  if (!draft.prompt.trim()) throw Error('请先输入提示词')
  if (draft.prompt.length > STUDIO4_PROMPT_LIMIT) throw Error('提示词超过 32000 字符')
  const { model, size, quality } = normalizeDraft(draft)
  // No recipe, prompt template, or reference image goes to the native generator.
  return { provider: 'gpt', model, size, quality, prompt: draft.prompt, images: [] }
}

export function createStudio4Record(request: GenerationRequest): Studio4History {
  const { provider, model, size, quality, prompt } = request
  return { id: crypto.randomUUID(), createdAt: Date.now(), provider, model, size, quality, prompt }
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
