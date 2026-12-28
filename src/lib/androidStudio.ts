import type { GalleryRequest, GalleryReply } from './androidGalleryPublication'
import type { FaceDetection } from './androidFrontFace'
import type { BackupMetadata, BackupSource } from './remoteBackupMetadata'
import type { captionIndex } from './androidCaptionSource'
import type { GalleryZipBridge } from './androidGalleryZip'
import type { FrameAtlasBridge } from './androidFrameAtlas'
import type { AndroidBackupBridge } from './androidBackup'
import type { AndroidGalleryBridge } from './androidGallery'
import type { ApiConfig, RecipeState } from '@/types/gallery'
import { androidReferencePlan } from './androidReferencePlan'
import { poseImagePath } from './recipeImages'

import { isAndroidStudio } from './androidTarget'
export { isAndroidStudio } from './androidTarget'
export const ANDROID_DEFAULT_IMAGE_MODEL = 'gpt-image-2.6-flare'
export const ANDROID_IMAGE_MODELS = [
  { value: ANDROID_DEFAULT_IMAGE_MODEL, label: 'GPT Image 2.6 Flare' },
  { value: 'gpt-image-2.6-sunburst', label: 'GPT Image 2.6 Sunburst' },
  { value: 'gpt-image-2', label: 'GPT Image 2' },
] as const
export const ANDROID_PROVIDERS = [
  { id: 'gpt', name: 'OpenAI GPT Image', endpoint: 'https://api.openai.com', models: ANDROID_IMAGE_MODELS, limit: 6 },
  { id: 'gemini', name: 'Google Gemini', endpoint: 'https://generativelanguage.googleapis.com', models: [
    { value: 'gemini-3.1-flash-image', label: 'Gemini 3.1 Flash Image' },
  ], limit: 3 },
  { id: 'qwen', name: '阿里云百炼 Qwen', endpoint: 'https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com', models: [
    { value: 'qwen-image-3.0-pro', label: 'Qwen Image 3.0 Pro' },
    { value: 'qwen-image-3.0', label: 'Qwen Image 3.0' },
  ], limit: 3 },
  { id: 'doubao', name: '火山方舟 Doubao', endpoint: 'https://ark.cn-beijing.volces.com', models: [
    { value: 'doubao-seedream-5-5-261028', label: 'Seedream 5.5' },
    { value: 'doubao-seedream-4-5-251128', label: 'Seedream 4.5' },
  ], limit: 6 },
] as const
export type AndroidProvider = (typeof ANDROID_PROVIDERS)[number]['id']
export function getAndroidProvider(id: string) {
  return ANDROID_PROVIDERS.find(provider => provider.id === id)
}
export const ANDROID_REFERENCE_LIMIT = 6

export const OUTFIT_STYLE_LABELS = { upper: '上装／连体', lower: '下装', shoes: '鞋袜', accessories: '配饰' } as const
export type OutfitStyleFields = Record<keyof typeof OUTFIT_STYLE_LABELS, string>

export function describeOutfitStyle(fields: OutfitStyleFields): string {
  return (Object.keys(OUTFIT_STYLE_LABELS) as Array<keyof OutfitStyleFields>).flatMap(key => {
    const value = typeof fields[key] === 'string' ? fields[key].trim().slice(0, 180) : ''
    return value ? [OUTFIT_STYLE_LABELS[key] + '：' + value] : []
  }).join('\n')
}
export type AndroidPhoto = { dataUrl: string; name: string } | { cancelled: true }
type HeadEditRequest = { model: string; prompt: string; size: string; base: string; identity: string; mask: string; consent: boolean }
type GarmentEditRequest = Omit<HeadEditRequest, 'identity'> & { quality: string }
export type BodySelectionEditRequest = GarmentEditRequest & { references: string[] }
export type GenerationRequest = { provider: AndroidProvider; model: string; prompt: string; images: string[]; size: string; quality: string }
export type ModerationReport = {
  model: string; id?: string; requestId?: string; flagged: boolean
  categories: Record<string, boolean>
  category_scores: Record<string, number>
  category_applied_input_types: Record<string, ('text' | 'image')[]>
}
export type RemoteBackupStatus = { configured: boolean; enabled: boolean; appVersionCode: number; origin?: string; binding?: string }
export type RemoteBackupItem = { backupId: string; source: BackupSource; createdAt: string; model: string; result: { mimeType: string; sizeBytes: number; sha256: string } }
export type RemoteBackupPage = { items: RemoteBackupItem[]; nextCursor: string | null }
export type RemoteBackupDetail = { backupId: string; storedAt: string; metadata: BackupMetadata & { result: RemoteBackupItem['result'] } }
export type RemoteBackupRequest = { binding: string } & (
  | { operation: 'list'; cursor?: string }
  | { operation: 'detail' | 'download'; id: string }
  | { operation: 'preview' | 'previewCached'; id: string; resultSha256?: string }
  | { operation: 'upload' | 'uploadManual'; id: string; metadata: BackupMetadata; image: string }
)
type BackupReply = { ok: true; data?: unknown } | { ok: false; code: string; message: string; retryAt?: number }
interface RoleStudioBridge extends AndroidGalleryBridge, AndroidBackupBridge, GalleryZipBridge, FrameAtlasBridge {
  galleryStatus(): Promise<{ configured: boolean; migrationPending?: boolean }>
  galleryConfigure(input: { token: string }): Promise<{ configured: boolean }>
  galleryClear(): Promise<{ configured: boolean }>
  galleryOpen(): Promise<void>
  galleryRequest(input: GalleryRequest): Promise<GalleryReply>
  remoteBackupStatus(): Promise<RemoteBackupStatus>
  remoteBackupConfigure(input: { origin: string; token: string; enabled: boolean; allowPlainHttp: boolean }): Promise<RemoteBackupStatus>
  remoteBackupClear(): Promise<RemoteBackupStatus>
  remoteBackupRequest(input: RemoteBackupRequest): Promise<BackupReply>
  openOfficialImageTemplates(): Promise<void>
  openCaptionWorkbench(input: { images: ReturnType<typeof captionIndex>; selectedId?: string }): Promise<void>
  provideCaptionImage(input: { token: string; dataUrl?: string }): Promise<void>
  addListener(event: 'captionImageRequested', listener: (event: { token: string; id: string; version: string; purpose: 'preview' | 'analysis' | 'export' }) => void): Promise<{ remove(): Promise<void> }>
  keyStatus(input: { provider: AndroidProvider }): Promise<{ configured: boolean; workspaceId?: string }>
  saveKey(input: { provider: AndroidProvider; key: string; workspaceId?: string }): Promise<void>
  pasteKeyFromClipboard(input?: { purpose: 'backup-token' | 'gallery-token' }): Promise<{ key: string }>
  copyGalleryTokenToClipboard(input: { token: string }): Promise<void>
  clearKey(input: { provider: AndroidProvider }): Promise<void>
  pickImage(): Promise<AndroidPhoto>
  suggestFrontFace(input: { image: string }): Promise<FaceDetection>
  extractOutfitStyle(input: { image: string; cachedOnly?: boolean }): Promise<{ fields?: OutfitStyleFields; cached: boolean }>
  extractPoseDescription(input: { image: string }): Promise<{ description: string; cached: boolean }>
  moderate(input: Pick<GenerationRequest, 'prompt' | 'images'>): Promise<ModerationReport>
  promptAgent(input: { model: string; maxTokens: number; operation: 'test' | 'optimize' | 'evaluate'; context: string; images: string[] }): Promise<Record<string, unknown>>
  generate(input: GenerationRequest): Promise<{ dataUrl: string }>
  editGarment(input: GarmentEditRequest): Promise<{ dataUrl: string }>
  editBodySelection(input: BodySelectionEditRequest): Promise<{ dataUrl: string }>
  editHead(input: HeadEditRequest): Promise<{ dataUrl: string }>
  saveImage(input: { dataUrl: string; name: string }): Promise<void>
}
type CapacitorWindow = Window & { Capacitor?: { getPlatform?: () => string; Plugins?: { RoleStudio?: RoleStudioBridge } } }

function bridge(): RoleStudioBridge {
  const cap = typeof window === 'undefined' ? undefined : (window as CapacitorWindow).Capacitor
  const plugin = cap?.Plugins?.RoleStudio
  if (!isAndroidStudio() || cap?.getPlatform?.() !== 'android' || !plugin) {
    throw new Error('此功能需要安装并打开安卓版')
  }
  return plugin
}

export const androidStudio: RoleStudioBridge = {
  galleryStatus: async () => bridge().galleryStatus(),
  galleryConfigure: async input => bridge().galleryConfigure(input),
  galleryClear: async () => bridge().galleryClear(),
  galleryOpen: async () => bridge().galleryOpen(),
  galleryRequest: async input => bridge().galleryRequest(input),
  remoteBackupStatus: async () => bridge().remoteBackupStatus(),
  remoteBackupConfigure: async input => bridge().remoteBackupConfigure(input),
  remoteBackupClear: async () => bridge().remoteBackupClear(),
  remoteBackupRequest: async input => bridge().remoteBackupRequest(input),
  openOfficialImageTemplates: async () => bridge().openOfficialImageTemplates(),
  openCaptionWorkbench: async input => bridge().openCaptionWorkbench(input),
  provideCaptionImage: async input => bridge().provideCaptionImage(input),
  addListener: async (event, listener) => bridge().addListener(event, listener),
  keyStatus: async (input) => bridge().keyStatus(input),
  saveKey: async (input) => bridge().saveKey(input),
  pasteKeyFromClipboard: async input => input ? bridge().pasteKeyFromClipboard(input) : bridge().pasteKeyFromClipboard(),
  copyGalleryTokenToClipboard: async input => bridge().copyGalleryTokenToClipboard(input),
  clearKey: async (input) => bridge().clearKey(input),
  pickImage: async () => bridge().pickImage(),
  suggestFrontFace: async input => bridge().suggestFrontFace(input),
  frameAtlasStatus: async () => bridge().frameAtlasStatus(),
  pickFrameAtlasZip: async () => bridge().pickFrameAtlasZip(),
  readFrameAtlasImage: async input => bridge().readFrameAtlasImage(input),
  clearFrameAtlas: async () => bridge().clearFrameAtlas(),
  galleryZipStatus: async () => bridge().galleryZipStatus(),
  pickGalleryZip: async (input?: { supplement: boolean }) => bridge().pickGalleryZip(input),
  listGalleryZip: async (input) => bridge().listGalleryZip(input),
  readGalleryZipImage: async (input) => bridge().readGalleryZipImage(input),
  clearGalleryZip: async (input?: { supplement: boolean }) => bridge().clearGalleryZip(input),
  pickGalleryPack: async () => bridge().pickGalleryPack(),
  readGalleryPackChunk: async (input) => bridge().readGalleryPackChunk(input),
  closeGalleryPack: async (input) => bridge().closeGalleryPack(input),
  pickBackup: async () => bridge().pickBackup(),
  readBackupChunk: async (input) => bridge().readBackupChunk(input),
  closeBackupRead: async (input) => bridge().closeBackupRead(input),
  createBackup: async (input) => bridge().createBackup(input),
  writeBackupChunk: async (input) => bridge().writeBackupChunk(input),
  finishBackup: async (input) => bridge().finishBackup(input),
  cancelBackup: async (input) => bridge().cancelBackup(input),
  extractOutfitStyle: async input => bridge().extractOutfitStyle(input),
  extractPoseDescription: async input => bridge().extractPoseDescription(input),
  moderate: async input => bridge().moderate(input),
  promptAgent: async input => bridge().promptAgent(input),
  generate: async (input) => bridge().generate(input),
  editGarment: async input => bridge().editGarment(input),
  editBodySelection: async (input: BodySelectionEditRequest) => bridge().editBodySelection(input),
  editHead: async (input: HeadEditRequest) => bridge().editHead(input),
  saveImage: async (input) => bridge().saveImage(input),
}

const sizes = new Set<string>(['auto', '1024x1024', '1024x1536', '1536x1024'])
const qualities = new Set<string>(['auto', 'low', 'medium', 'high'])
const localRaster = /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/

/** History and imported backups are data, not authority to initiate another provider connection. */
export function androidFormConfig(config: ApiConfig): ApiConfig {
  const providers = { ...config.providers }
  for (const { id, endpoint, models } of ANDROID_PROVIDERS) {
    const selected = providers[id].model
    providers[id] = { baseUrl: endpoint, apiKey: '', customModel: '',
      model: models.some(item => item.value === selected) ? selected : models[0].value }
  }
  providers.comfyui = { baseUrl: '', model: '', customModel: '', apiKey: '' }
  return {
    ...config,
    activeProvider: getAndroidProvider(config.activeProvider)?.id ?? 'gpt',
    imagePassMode: 'base64',
    useProxy: false,
    sendStitchedSheet: false,
    providers,
    gptParams: {
      endpointMode: 'images_edits',
      size: sizes.has(config.gptParams.size) ? config.gptParams.size : '1024x1536',
      quality: qualities.has(config.gptParams.quality) ? config.gptParams.quality : 'medium',
      inputFidelity: 'omit', background: 'auto', outputFormat: 'png', moderation: 'auto',
    },
  }
}

export function androidReferenceImages(recipe: RecipeState): string[] {
  const plan = androidReferencePlan(recipe)
  if (plan.missingWholeBody) throw new Error('整图体型基准已丢失，请重选附加图或返回形体表单')
  if (plan.outfitText === '') throw new Error('请先填写或采用服饰款式描述')
  if (plan.poseText === '') throw new Error('请先填写或采用姿势描述')
  const refs = [
    recipe.portrait && (recipe.portrait.原图 || recipe.portrait.缩略图),
    plan.costume !== null && recipe.costume && (recipe.costume.预览图 || recipe.costume.原图 || recipe.costume.缩略图),
    plan.pose?.kind === 'main' && recipe.pose && poseImagePath(recipe.pose),
    ...plan.sent.map(({ url }) => url),
  ].filter((value): value is string => Boolean(value))
  if (refs.length < 1 || refs.length > ANDROID_REFERENCE_LIMIT) {
    throw new Error(!refs.length && plan.poseText !== null ? '姿势仅文字不计作参考图。请另选至少一张可发送的参考图，例如人像、服饰或整图体型基准。' : !refs.length && plan.outfitText !== null ? '请另外选择至少一张可发送的参考图，例如人像、姿势或整图体型基准。' : '请选择 1–6 张本地参考图')
  }
  if (refs.some(value => !localRaster.test(value))) {
    throw new Error('历史参考图未存入备份或不是本地图片。请从图库重选，或重新添加附加参考图后再生成。')
  }
  return refs
}

export function androidGenerationRequest(recipe: RecipeState, config: ApiConfig, prompt: string): GenerationRequest {
  const provider = getAndroidProvider(config.activeProvider)
  if (!provider) throw new Error('请选择安卓版支持的厂商')
  const model = config.providers[provider.id].model
  const { size, quality } = config.gptParams
  if (!provider.models.some(item => item.value === model) ||
      (provider.id === 'gpt' && (!sizes.has(size) || !qualities.has(quality)))) {
    throw new Error('请选择安卓版支持的模型和输出选项')
  }
  if (!prompt.trim() || prompt.length > (provider.id === 'gpt' ? 32000 : 4000)) throw new Error('请检查提示词长度')
  const images = androidReferenceImages(recipe)
  if (images.length > provider.limit) throw new Error(`${provider.name} 最多支持 ${provider.limit} 张参考图，请减少参考图后再试`)
  return { provider: provider.id, model, prompt, size: provider.id === 'gpt' ? size : '', quality: provider.id === 'gpt' ? quality : '', images }
}
