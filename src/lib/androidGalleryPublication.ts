import { androidStudio } from './androidStudio'
import { idbRead, idbWrite, idbListPrefix } from './idbStorage'
import { storageKey } from './runtime'
import { isAndroidLocalImage } from './androidReferenceFavorites'

export const GALLERY_ORIGIN = 'https://role-studio-gallery.pages.dev'
export const GALLERY_CATEGORIES = ['人物', '穿搭', '角色设定', '场景', '其他'] as const
export type GalleryCategory = typeof GALLERY_CATEGORIES[number]
export type GalleryState = 'pending' | 'published' | 'withdrawn'
export type ResultPublicationState = GalleryState | 'unpublished' | 'loading' | 'unavailable'
// This describes the local publication record, not a fresh cloud observation.
export const RESULT_PUBLICATION_LABEL: Record<ResultPublicationState, string> = {
  unpublished: '未发布', published: '已发布', withdrawn: '已撤下',
  pending: '待确认', loading: '读取中', unavailable: '状态未知',
}
export const RESULT_PUBLICATION_ACTION: Record<ResultPublicationState, string> = {
  unpublished: '发布到作品展', published: '查看发布状态', withdrawn: '重新发布到作品展',
  pending: '查看发布状态', loading: '查看发布状态', unavailable: '查看发布状态',
}
export type GalleryWork = { id: string; title: string; category: GalleryCategory | '测试'; kind: 'ai' | 'test'; status: GalleryState; createdAt: string; updatedAt: string; imageUrl: string | null }
export type GalleryUsage = { reservedBytes: number; published: number; newToday: number; readToday: number; writeToday: number; maxBytes: number; maxItems: number; maxNewToday: number; maxReadsToday: number; maxWritesToday: number }
export type GalleryRequest =
  | { operation: 'usage' }
  | { operation: 'list'; page: number }
  | { operation: 'get'; id: string }
  | { operation: 'publish'; id: string; title: string; category: GalleryCategory; image: string; consent: true }
  | { operation: 'edit'; id: string; title: string; category: GalleryCategory }
  | { operation: 'withdraw'; id: string; consent: true }
export type GalleryReply = { ok: true; data: unknown } | { ok: false; status: number; message: string }
export class GalleryError extends Error { readonly status: number; constructor(status: number, message: string) { super(message); this.status = status } }
export async function galleryRequest<T>(input: GalleryRequest): Promise<T> {
  const r = await androidStudio.galleryRequest(input)
  if (!r.ok) throw new GalleryError(r.status, r.message)
  return r.data as T
}
export const galleryUsage = () => galleryRequest<GalleryUsage>({ operation: 'usage' })
export const galleryList = (page = 1) => galleryRequest<{ works: GalleryWork[]; hasMore: boolean; page: number }>({ operation: 'list', page })
export const galleryGet = (id: string) => galleryRequest<GalleryWork>({ operation: 'get', id })
export const galleryEdit = (id: string, title: string, category: GalleryCategory) => galleryRequest<GalleryWork>({ operation: 'edit', id, title, category })
export const galleryWithdraw = (id: string) => galleryRequest<GalleryWork>({ operation: 'withdraw', id, consent: true })
type LocalPublication = { rowKey: string; id: string; status: GalleryState }
const prefix = () => storageKey('gallery-publication:')
const key = (rowKey: string) => prefix() + rowKey
export const readPublication = (rowKey: string) => idbRead<LocalPublication>(key(rowKey))
export async function readResultPublicationState(rowKey: string, read = readPublication): Promise<ResultPublicationState> {
  try {
    const record = await read(rowKey)
    if (record === undefined) return 'unpublished'
    if (record?.rowKey === rowKey && record.id && ['published', 'withdrawn', 'pending'].includes(record.status)) return record.status
    return 'unavailable'
  } catch { return 'unavailable' }
}
export async function savePublication(rowKey: string, id: string, status: GalleryState) {
  await idbWrite(key(rowKey), { rowKey, id, status } satisfies LocalPublication)
}
export async function updatePublicationById(id: string, status: GalleryState) {
  const rows = await idbListPrefix<LocalPublication>(prefix())
  for (const r of rows) if (r.id === id) await savePublication(r.rowKey, id, status)
}
export function newPublicationId() { return crypto.randomUUID().replaceAll('-', '') }
export function validGalleryTitle(title: string) { return title.trim().length > 0 && title.trim().length <= 80 && !/[\u0000-\u001f\u007f]/.test(title) }

/** A blank publication title uses only the selected public category; no history or prompts. */
export function resolveGalleryPublicationTitle(title: string, category: GalleryCategory): string | undefined {
  const effective = title.trim() ? title : `${title}${category}作品`
  return validGalleryTitle(effective) ? effective.trim() : undefined
}

/** Generate a separate, bounded web display copy with a legible AI marker. The original is never modified. */
export async function prepareGalleryImage(source: string): Promise<{ url: string; bytes: number }> {
  if (!isAndroidLocalImage(source)) throw new Error('仅支持本机成功生成的图片。')
  const image = new Image()
  image.src = source
  await image.decode()
  if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > 8192 || image.naturalHeight > 8192) throw new Error('图片尺寸不支持。')
  const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
  const width = Math.max(1, Math.round(image.naturalWidth * scale)), height = Math.max(1, Math.round(image.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  const bar = Math.max(32, Math.round(width * 0.055))
  canvas.width = width; canvas.height = height + bar
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法制作展示图。')
  ctx.fillStyle = '#f7f6f0'; ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(image,0,0,width,height)
  ctx.fillStyle = '#222822'; ctx.font = `600 ${Math.max(12, Math.round(bar * 0.43))}px sans-serif`
  ctx.textAlign = 'center';ctx.textBaseline = 'middle'
  ctx.fillText('AI 生成 · Role Studio',width / 2,height + bar / 2,Math.max(1,width-8))
  const max = 1024 * 1024
  for(const quality of [0.88,0.78,0.66,0.52]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,'image/jpeg',quality))
    if(!blob || blob.size > max) continue
    const url = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader();reader.onload=() => resolve(String(reader.result));reader.onerror=() => reject(new Error('展示图读取失败'));reader.readAsDataURL(blob)
    })
    return { url, bytes: blob.size }
  }
  throw new Error('展示图无法压缩至1 MiB，请改用尺寸更小的作品。')
}
