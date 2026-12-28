import { AndroidStudioGenerateDock } from '@/components/studio/AndroidStudioGenerateDock'
import { AndroidFaceTemplates } from '@/components/studio/AndroidFaceTemplates'
import { readFaceTemplateDraft, writeFaceTemplateDraft } from '@/lib/androidFaceTemplate'
import { AndroidDiagnosticCopy } from '@/components/studio/AndroidDiagnosticCopy'
import { StudioModerationControl } from '@/components/studio/StudioModerationControl'
import { resultSearchId, revealResultCard } from '@/lib/androidResults'
import { StudioResultActions } from '@/components/studio/StudioResultActions'
import { AndroidHistoryImagePicker } from '@/components/studio/AndroidHistoryImagePicker'
import { AndroidGarmentEdit } from '@/components/studio/AndroidGarmentEdit'
import { AndroidPoseText } from '@/components/studio/AndroidPoseText'
import { AndroidOutfitText } from '@/components/studio/AndroidOutfitText'
import { AndroidHistoryBackupButton } from '@/components/studio/AndroidHistoryBackupButton'
import { studioBackupMetadata } from '@/lib/remoteBackupMetadata'
import { AndroidReferenceFavoritesDialog } from '@/components/studio/AndroidReferenceFavoritesDialog'
import { referenceFavorite, restoreExtraFavorite, sameFavorite, type FavoriteSlot } from '@/lib/androidReferenceFavorites'
import { AndroidExtraCrop } from '@/components/studio/AndroidExtraCrop'
import type { RecipeState } from '@/types/gallery'
import { AndroidBodyProfile } from '@/components/studio/AndroidBodyProfile'
import { androidPoseReference, androidSelectedPoseGroup } from '@/lib/androidPoseViews'
import type { createAndroidPromptDraft } from '@/lib/androidPromptDraft'
import { AndroidGalleryDialog } from '@/components/studio/AndroidGalleryDialog'
import type { AndroidGalleryItem } from '@/lib/androidGallery'
import { AndroidImageOptions, AndroidImageViewer, AndroidReferenceSlots, AndroidSaveImage, isAndroidLocalImage } from '@/components/studio/AndroidStudioUi'
import { androidStudio, ANDROID_PROVIDERS, ANDROID_REFERENCE_LIMIT, getAndroidProvider, isAndroidStudio } from '@/lib/androidStudio'
import { androidSampleReferences } from '@/lib/androidSample'
import { comparisonReferences, wholeBodyComparisonReference } from '@/lib/comparisonReferences'
import { DoubaoModelPicker } from '@/components/studio/DoubaoModelPicker'
import { isHarness } from '@/lib/runtime'
import { ReferenceComparisonDialog } from '@/components/common/ReferenceComparisonDialog'
import { AUTOMATIC_GPT_IMAGE_MODEL, AUTOMATIC_GPT_IMAGE_MODEL_HINT } from '@/lib/openaiImageModels'
import { ImageViewer } from '@/components/common/ImageViewer'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ChevronUpIcon,
  CodeXmlIcon,
  CopyIcon,
  DicesIcon,
  DownloadIcon,
  FileUpIcon,
  ImagePlusIcon,
  KeyRoundIcon,
  LayoutGridIcon,
  LinkIcon,
  LoaderCircleIcon,
  PersonStandingIcon,
  ScanSearchIcon,
  RotateCcwIcon,
  ShirtIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  StarIcon,
  Trash2Icon,
  UserRoundIcon,
  XIcon,
} from 'lucide-react'
import { type ChangeEvent, type DragEvent, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from '@/lib/notifications'
import { costumesQuery, portraitsQuery, posesQuery } from '@/api/gallery'
import { Field, Section } from '@/components/common/FormSection'
import { ComfyConnectionStatus } from '@/components/studio/ComfyConnectionStatus'
import { WorkflowParameters } from '@/components/studio/WorkflowParameters'
import { applyWorkflowOverrides, validateReferenceCombinations, workflowIdentity } from '@/lib/comfyWorkflowParameters'
import { PageHeader } from '@/components/common/PageHeader'
import { Badge } from '@/components/ui/badge'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  autoDetectComfyMappings,
  buildAndroidStudioPrompt,
  prepareAndroidStudioRequest,
  buildRecipePrompt,
  type ComfyCheckResult,
  type ComfyPresetId,
  checkComfyWorkflow,
  COMFYUI_WORKFLOW_TEMPLATES,
  detectComfyUi,
  fileToDataUrl,
  fetchComfyObjectInfo,
  parseComfyWorkflowNodes,
  PROVIDER_META,
  isDoubaoSingleImageModel,
  stitchRecipeCanvas,
  STYLE_PRESETS,
} from '@/services/aiGenerator'
import { BODY_OPTIONS, LOCAL_BODY_FIELDS } from '@/lib/bodyProfile'
import { androidReferencePlan, androidReferenceSummary, extraRuleHasReservedLabels } from '@/lib/androidReferencePlan'
import { EXTRA_REFERENCE_RULE_MAX, poseImagePath, poseThumbPath, referenceImageUrl, uploadedReferences } from '@/lib/recipeImages'
import { NO_HISTORY_IDS, useAndroidHistoryRows } from '@/lib/useAndroidHistory'
import { HISTORY_READ_BATCH } from '@/lib/androidHistoryRecords'
import { captionIndex, isCaptionImage } from '@/lib/androidCaptionSource'
import { copyStudioPrompt } from '@/lib/copyStudioPrompt'
import { androidAlbumKey } from '@/lib/androidAlbumMarks'
import { useStudio } from '@/store/studioStore'
import type { RandomScope, ReferenceSlot } from '@/lib/randomRecipe'
import { selectCostumeView } from '@/lib/costumeSources'
import type {
  ComfyUiParams,
  DoubaoParams,
  GeminiParams,
  GenerationHistoryItem,
  GptParams,
  ImagePassMode,
  ImageProviderId,
  QwenParams,
} from '@/types/gallery'

export const Route = createFileRoute('/studio')({
  staticData: { title: 'AI 合成台' },
  validateSearch: (search: Record<string, unknown>): { result?: string } => ({ result: resultSearchId(search.result) }),
  component: StudioPage,
})

const PROVIDER_LIST: ImageProviderId[] = ['gemini', 'gpt', 'qwen', 'doubao', 'comfyui']

function androidRestoreNotice(item: GenerationHistoryItem): string | null {
  if (!getAndroidProvider(item.provider) || (item.snapshot && !getAndroidProvider(item.snapshot.settings?.activeProvider || ''))) return '此记录的服务商不受安卓版支持，仅可查看本机图片'
  return null
}

function hasLocalComparisonReferences(item: GenerationHistoryItem): boolean {
  try { return comparisonReferences(item).every(ref => isAndroidLocalImage(ref.url)) }
  catch { return false }
}

const ANDROID_HISTORY_PAGE_SIZE = 6

function StudioPage() {
  const { result: targetResult } = Route.useSearch()
  const android = isAndroidStudio()
  const {
    hydrated, safeMode, activeTask, resumeGeneration, stopTracking,
    recipe,
    apiConfig,
    history, androidHistoryIds, androidHistoryFailed, ensureAndroidHistory, loadHistoryItem, loadHistoryPage,
    customPrompt,
    androidPrompt,
    setBodyProfile, bodyPresets, setBodyPresets,
    setCustomPrompt,
    previewUrl,
    isGenerating,
    generatingModel,
    generationProgress,
    generationError,
    generationDiagnostic,
    startGeneration,
    setPortrait,
    setCostume,
    setOutfitMode,
    setOutfitStyle,
    setPoseMode,
    setPoseDescription,
    setPoseBackToFront,
    setPose,
    toggleRecipePoseDepth,
    addExtraImage,
    removeExtraImage,
    addHistory, updateExtraImageName, updateExtraImageRule, updateExtraImageCrop, updateExtraBodySource, updateExtraPoseSource, setWholeBodyReference,
    updateApiConfig,
    updateProviderConfig,
    updateGptParams,
    updateGeminiParams,
    updateQwenParams,
    updateDoubaoParams,
    updateComfyUiParams,
    randomizeRecipe,
    randomizeSlot,
    removeHistoryItem,
    restoreHistoryForm,
    captureFormEdit,
    clearHistory,
  } = useStudio()
  const formRef = useRef<HTMLDivElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const historyRef = useRef<HTMLDivElement>(null)
  const [restoreVersion, setRestoreVersion] = useState(0)
  const routeEpoch = useRef(0)
  useEffect(() => () => { routeEpoch.current++ }, [])
  const capturePageEdit = useCallback(() => {
    const activeForm = captureFormEdit(), epoch = routeEpoch.current
    return () => activeForm() && routeEpoch.current === epoch
  }, [captureFormEdit])
  const [garmentBase, setGarmentBase] = useState<string>()
  const [historyPick, setHistoryPick] = useState<ReferenceSlot | 'extra' | 'wholeBody'>()
  const [reuseImage, setReuseImage] = useState<GenerationHistoryItem>()
  const [comparison, setComparison] = useState<{ result: GenerationHistoryItem; wholeBody: boolean } | null>(null)
  const setComparisonResult = (result: GenerationHistoryItem, wholeBody = false) => setComparison({ result, wholeBody })
  const canCompareWholeBody = (result: GenerationHistoryItem) => {
    try {
      const reference = wholeBodyComparisonReference(result)
      return Boolean(reference && (!android || (isAndroidLocalImage(result.imageUrl) && isAndroidLocalImage(reference.url))))
    } catch { return false }
  }
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyPage, setHistoryPage] = useState(0)
  useEffect(() => {
    if (android) void ensureAndroidHistory().catch(() => {})
  }, [android, ensureAndroidHistory])
  const ordinaryIds = androidHistoryIds ?? NO_HISTORY_IDS
  const historyCount = android ? ordinaryIds.length : history.length
  const [revealId, setRevealId] = useState<string>()
  const handledResult = useRef<string>(undefined)
  useEffect(() => {
    if (!targetResult) {
      handledResult.current = undefined
      setRevealId(undefined)
      return
    }
    if (!android || !androidHistoryIds || handledResult.current === targetResult) return
    handledResult.current = targetResult
    const index = androidHistoryIds.indexOf(targetResult)
    if (index < 0) {
      toast.error('这条本机记录已不可用。')
      return
    }
    setHistoryPage(Math.floor(index / ANDROID_HISTORY_PAGE_SIZE))
    setHistoryOpen(true)
    setRevealId(targetResult)
  }, [android, androidHistoryIds, targetResult])

  useEffect(() => {
    if (!android) return
    let active = true
    let remove: (() => Promise<void>) | undefined
    void androidStudio.addListener('captionImageRequested', async event => {
      if (!active) return
      try {
        const row = await loadHistoryItem(event.id)
        if (!active) return
        const image = row && String(row.createdAt) === event.version ? row.imageUrl : undefined
        const dataUrl = isCaptionImage(image) && image && event.purpose !== 'export'
          ? await reduceCaptionImage(image, event.purpose === 'preview' ? 360 : 1024) : image
        await androidStudio.provideCaptionImage({token: event.token, dataUrl: isCaptionImage(dataUrl) ? dataUrl : undefined})
      } catch { await androidStudio.provideCaptionImage({token: event.token}).catch(() => {}) }
    }).then(handle => {
      if (active) remove = () => handle.remove()
      else void handle.remove()
    }).catch(() => {})
    return () => { active = false; void remove?.() }
  }, [android, loadHistoryItem])
  const openingCaptions = useRef(false)
  const openCaptions = async (selectedId?: string) => {
    if (openingCaptions.current) return
    openingCaptions.current = true
    try {
      const ids = await ensureAndroidHistory()
      const images: ReturnType<typeof captionIndex> = []
      // The native caption workbench supports at most 30 images per session.
      const captionIds = selectedId ? [selectedId, ...ids.filter(id => id !== selectedId).slice(0, 29)] : ids.slice(0, 30)
      for (let offset = 0; offset < captionIds.length; offset += HISTORY_READ_BATCH) {
        const rows = await loadHistoryPage(captionIds.slice(offset, offset + HISTORY_READ_BATCH))
        images.push(...captionIndex(rows.flatMap(item => item ? [item] : [])))
      }
      await androidStudio.openCaptionWorkbench({ images, selectedId })
    } catch { toast.error('无法打开安卓批量配文工作台') }
    finally { openingCaptions.current = false }
  }
  const latestId = ordinaryIds[0]
  const latestIds = useMemo(() => android && !targetResult && latestId ? [latestId] : NO_HISTORY_IDS, [android, targetResult, latestId])
  const latest = useAndroidHistoryRows(latestIds).rows?.[0]
  const previewResult = useMemo(() => android ? (previewUrl && latest?.imageUrl !== previewUrl ? undefined : latest)
    : history.find(item => item.imageUrl === previewUrl), [android, latest, history, previewUrl])
  const historyPages = Math.max(1, Math.ceil(historyCount / ANDROID_HISTORY_PAGE_SIZE))
  const historyPageIndex = Math.min(historyPage, historyPages - 1)
  const visibleIds = useMemo(() => {
    const start = historyPageIndex * ANDROID_HISTORY_PAGE_SIZE
    return android && historyOpen ? ordinaryIds.slice(start, start + ANDROID_HISTORY_PAGE_SIZE) : NO_HISTORY_IDS
  }, [android, ordinaryIds, historyOpen, historyPageIndex])
  const visibleHistory = useAndroidHistoryRows(visibleIds)
  const historyRows = useMemo(() => {
    const visible = android ? (visibleHistory.rows?.flatMap(item => item ? [item] : []) ?? []) : history
    return visible.map(item => {
      const showImage = !android || isAndroidLocalImage(item.imageUrl)
      const restoreNotice = android ? androidRestoreNotice(item) : null
      const missingReferences = android && Boolean(item.snapshot) && !hasLocalComparisonReferences(item)
      return { item, showImage, restoreNotice, missingReferences }
    })
  }, [android, history, visibleHistory.rows])
  const qc = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const comfyFileInputRef = useRef<HTMLInputElement | null>(null)
  const slotInputRef = useRef<HTMLInputElement | null>(null)
  const uploadSlotRef = useRef<'portrait' | 'costume' | 'pose'>('portrait')
  const [uploadingSlot, setUploadingSlot] = useState<string | null>(null)
  const [randomizingSlot, setRandomizingSlot] = useState<ReferenceSlot | null>(null)
  const [randomScopes, setRandomScopes] = useState<Record<ReferenceSlot, RandomScope>>({ portrait: 'similar', costume: 'similar', pose: 'similar' })
  const costumeViews = recipe.costume?.views?.filter((view) => view.原图 && view.缩略图) || []
  const [showReferenceErrors, setShowReferenceErrors] = useState(false)
  const referenceErrorsRef = useRef<HTMLDivElement | null>(null)

  const activeProvider = apiConfig.activeProvider
  const androidProvider = android ? getAndroidProvider(activeProvider) : undefined
  const [androidKeyStatus, setAndroidKeyStatus] = useState<{ provider: ImageProviderId; configured: boolean | null }>()
  const androidProviderId = androidProvider?.id
  const androidReferenceLimit = androidProvider?.limit ?? ANDROID_REFERENCE_LIMIT
  useEffect(() => {
    if (!androidProviderId) return
    let current = true
    void androidStudio.keyStatus({ provider: androidProviderId }).then(
      status => { if (current) setAndroidKeyStatus({ provider: androidProviderId, configured: status.configured }) },
      () => { if (current) setAndroidKeyStatus({ provider: androidProviderId, configured: null }) },
    )
    return () => { current = false }
  }, [androidProviderId])
  const androidBadge = androidKeyStatus && androidKeyStatus.provider === androidProviderId
    ? androidKeyStatus.configured === null ? '状态不可读' : androidKeyStatus.configured ? '已配置 · 未验证' : '未配置'
    : '读取配置中'
  const providerMeta = PROVIDER_META[activeProvider]
  const providerCfg = apiConfig.providers[activeProvider]
  const doubaoSingleImage = activeProvider === 'doubao' &&
    isDoubaoSingleImageModel(providerCfg.model === 'custom' ? providerCfg.customModel.trim() : providerCfg.model)

  const activeWorkflowImages = activeProvider === 'comfyui' && recipe.workflowImagesIdentity === workflowIdentity(apiConfig.comfyuiParams.workflowJson) ? Object.values(recipe.workflowImages || {}) : []
  const defaultPrompt = buildRecipePrompt(recipe, apiConfig.stylePreset, activeWorkflowImages)
  const prompt = customPrompt ?? defaultPrompt
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [androidModelParamsOpen, setAndroidModelParamsOpen] = useState(false)
  const modelParamsId = useId()
  const historyBodyId = useId()
  const openGenerationHistory = () => {
    setHistoryOpen(true)
    historyRef.current?.scrollIntoView({ block: 'start' })
  }
  const [extraCropId, setExtraCropId] = useState<string | null>(null)
  const [extraUrlInput, setExtraUrlInput] = useState('')
  const [showUrlInput, setShowUrlInput] = useState(false)
  const [stitchModalUrl, setStitchModalUrl] = useState<string | null>(null)
  const [zoomImageUrl, setZoomUrl] = useState<string | null>(null)
  const [zoomHistoryId, setZoomHistoryId] = useState<string>()
  const zoomIds = useMemo(() => android && zoomHistoryId ? [zoomHistoryId] : NO_HISTORY_IDS, [android, zoomHistoryId])
  const zoomHistory = useAndroidHistoryRows(zoomIds)
  const zoomHistoryIndex = zoomHistoryId ? ordinaryIds.indexOf(zoomHistoryId) : -1
  const zoomHistoryItem = zoomHistory.rows?.[0]
  const setZoomImageUrl = (url: string | null) => {
    setZoomHistoryId(undefined)
    setZoomUrl(url)
  }
  const zoomGeneratedImage = (url: string, item?: GenerationHistoryItem) => {
    if (android && item) {
      setZoomUrl(null)
      setZoomHistoryId(item.id)
    } else setZoomImageUrl(url)
  }
  const stepZoomHistory = (direction: -1 | 1) => setZoomHistoryId(current => {
    const index = current ? ordinaryIds.indexOf(current) : -1
    return index >= 0 ? ordinaryIds[index + direction] ?? current : current
  })
  const [showComfyJsonModal, setShowComfyJsonModal] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [comfyCheck, setComfyCheck] = useState<(ComfyCheckResult & { info?: string }) | null>(null)
  const [checkingComfy, setCheckingComfy] = useState(false)

  const parsedComfyNodes = useMemo(
    () => parseComfyWorkflowNodes(apiConfig.comfyuiParams.workflowJson),
    [apiConfig.comfyuiParams.workflowJson]
  )

  const handleSelectComfyPreset = (preset: ComfyUiParams['workflowPreset']) => {
    setComfyCheck(null)
    if (preset === 'custom') {
      updateComfyUiParams({ workflowPreset: 'custom' })
      return
    }
    const tpl = COMFYUI_WORKFLOW_TEMPLATES[preset]
    updateComfyUiParams({
      workflowPreset: preset,
      workflowJson: JSON.stringify(tpl.workflow, null, 2),
      ...tpl.defaults,
    })
    toast.success(`已切换为：${tpl.label}`)
  }

  // 自动识别 ComfyUI 地址 + 检测工作流所需节点/模型是否在本机存在
  const handleCheckComfy = async () => {
    const valid = capturePageEdit()
    setCheckingComfy(true)
    setComfyCheck(null)
    try {
      const cfg = apiConfig.providers.comfyui
      const found = await detectComfyUi(cfg.baseUrl, cfg.apiKey)
      if (!valid()) return
      if (!found) {
        setComfyCheck({
          ok: false,
          errors: [
            `未找到可用的 ComfyUI 服务（已尝试：${cfg.baseUrl || '默认地址'}、127.0.0.1:8000、127.0.0.1:8188）。请确认 ComfyUI 已启动，并检查跨域 (CORS) 设置。`,
          ],
          warnings: [],
          fixes: [],
        })
        return
      }
      if (found.baseUrl !== cfg.baseUrl.trim().replace(/\/+$/, '')) {
        updateProviderConfig('comfyui', { baseUrl: found.baseUrl })
        toast.success(`已自动识别 ComfyUI 地址：${found.baseUrl}`)
      }
      const cp = apiConfig.comfyuiParams
      const result = await checkComfyWorkflow(found.baseUrl, cfg.apiKey, cp.workflowJson, [
        cp.portraitNodeId,
        cp.costumeNodeId,
        cp.poseNodeId,
        cp.stitchedNodeId,
      ])
      // 自动修复仅用于提交副本，保留导入的原始 API。
      if (valid()) setComfyCheck({ ...result, info: `${found.info}（${found.baseUrl}）` })
    } catch (e) {
      if (valid()) setComfyCheck({ ok: false, errors: [e instanceof Error ? e.message : '检测失败'], warnings: [], fixes: [] })
    } finally {
      if (valid()) setCheckingComfy(false)
    }
  }

  const handleComfyFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const valid = capturePageEdit()
    try {
      const text = await file.text()
      if (!valid()) return
      const info = parseComfyWorkflowNodes(text)
      if (!info.valid) {
        toast.error(info.error || '工作流 JSON 无效')
        return
      }
      const detected = autoDetectComfyMappings(text)
      setComfyCheck(null)
      updateComfyUiParams({
        workflowPreset: 'custom',
        workflowJson: text,
        ...detected,
      })
      setShowAdvanced(true)
      toast.success(
        `已导入工作流：识别到 ${info.imageNodes.length} 个图片节点、${info.promptNodes.length} 个提示词节点`
      )
    } catch {
      if (valid()) toast.error('读取 JSON 文件失败')
    }
  }

  const handleExportComfyJson = async (original = false) => {
    try {
      const cp = apiConfig.comfyuiParams
      const schemas = !original && cp.parameterOverrides?.workflowId === workflowIdentity(cp.workflowJson) ? await fetchComfyObjectInfo(providerCfg.baseUrl, providerCfg.apiKey, cp.workflowJson) : undefined
      const wf = JSON.parse(original ? cp.workflowJson : applyWorkflowOverrides(cp.workflowJson, cp.parameterOverrides, schemas))
      if (!original && cp.promptNodeId && cp.promptNodeId !== 'none' && wf[cp.promptNodeId]?.inputs) {
        const inputs = wf[cp.promptNodeId].inputs
        for (const field of ['prompt', 'text', 'string', 'positive']) {
          if (typeof inputs[field] === 'string') {
            inputs[field] = prompt
            break
          }
        }
      }
      const blob = new Blob([JSON.stringify(wf, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `comfyui-workflow-${Date.now()}.api.json`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('已导出 ComfyUI API 工作流 JSON')
    } catch {
      toast.error('当前工作流 JSON 格式有误，无法导出')
    }
  }

  const handleSlotUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    const slot = uploadSlotRef.current
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件')
      return
    }
    const valid = capturePageEdit()
    setUploadingSlot(slot)
    try {
      const url = await fileToDataUrl(file)
      const image = new Image()
      image.src = url
      await image.decode()
      if (!valid()) return
      const name = file.name.replace(/\.[^.]+$/, '') || '上传图片'
      const items = uploadedReferences(name, url, image.width, image.height, file.size)
      if (slot === 'portrait') setPortrait(items.portrait)
      if (slot === 'costume') setCostume(items.costume)
      if (slot === 'pose') setPose(items.pose)
    } catch (err) {
      if (valid()) toast.error(err instanceof Error ? err.message : '图片读取失败')
    } finally {
      if (valid()) setUploadingSlot(null)
    }
  }

  const missingReferences = activeProvider === 'comfyui' ? [
    { label: '人像', node: apiConfig.comfyuiParams.portraitNodeId, image: recipe.portrait },
    { label: '服装', node: apiConfig.comfyuiParams.costumeNodeId, image: recipe.costume },
    { label: '姿势', node: apiConfig.comfyuiParams.poseNodeId, image: recipe.pose },
  ].filter((slot) => slot.node && slot.node !== 'none' && parsedComfyNodes.imageNodes.some((node) => node.id === slot.node && node.emptyValue === undefined) && !slot.image).map((slot) => slot.label) : []

  const extraImages = recipe.extraImages || []
  const extraCrop = android && extraCropId ? extraImages.find(item => item.id === extraCropId) : undefined
  const outfitTextOnly = android && recipe.outfitMode === 'style-only'
  const outfitSource = recipe.costume?.预览图 || recipe.costume?.原图 || recipe.costume?.缩略图
  const poseTextOnly = android && recipe.poseMode === 'text-only'
  const poseSource = recipe.pose ? poseImagePath(recipe.pose) : ''
  const isTextSlot = (slot: string | null | undefined) => (slot === 'costume' && outfitTextOnly) || (slot === 'pose' && poseTextOnly)
  const referenceCount = [recipe.portrait, !outfitTextOnly && recipe.costume, !poseTextOnly && recipe.pose].filter(Boolean).length + extraImages.length
  const referencePlan = android ? androidReferencePlan(recipe) : undefined
  const sentReferenceCount = referencePlan?.imageCount ?? referenceCount
  const localBodySources = referencePlan?.sources
  const wholeBodyMode = android && Boolean(recipe.wholeBodyReferenceId)
  const sentExtras = new Map(referencePlan?.sent.map(entry => [entry.offset, entry]))
  const [androidGallerySlot, setAndroidGallerySlot] = useState<ReferenceSlot | null>(null)
  const [androidFavoritesSlot, setAndroidFavoritesSlot] = useState<FavoriteSlot | null>(null)
  const [extraFavoriteId, setExtraFavoriteId] = useState<string | null>(null)
  const currentFavoriteExtra = androidFavoritesSlot === 'extra' ? extraImages.find(item => item.id === extraFavoriteId) : undefined
  const [androidPoseFocus, setAndroidPoseFocus] = useState<ReturnType<typeof androidSelectedPoseGroup>>(null)
  const selectedPoseGroup = androidSelectedPoseGroup(recipe.pose?.id)
  const openAndroidGallery = (slot: ReferenceSlot) => {
    if (uploadingSlot !== null || (referenceCount >= androidReferenceLimit && !recipe[slot] && !isTextSlot(slot))) return
    setAndroidPoseFocus(null)
    setAndroidGallerySlot(slot)
  }
  const selectAndroidGallery = (item: AndroidGalleryItem) => {
    const slot = androidGallerySlot
    if (!slot || item.slot !== slot || (referenceCount >= androidReferenceLimit && !recipe[slot] && !isTextSlot(slot))) return
    // Materialize the selected local image as a normal reference so it survives pack replacement
    // and feeds the existing recipe, generation and history path without fetching any URL.
    const refs = uploadedReferences(item.name, item.dataUrl, 0, 0, 0)
    if (slot === 'portrait') setPortrait({ ...refs.portrait, 分区: '本机图库', 检索: [item.name, ...item.tags].join(' ') })
    if (slot === 'costume') setCostume({ ...refs.costume, 分类: '本机图库', 标签: item.tags })
    if (slot === 'pose') setPose(androidPoseReference(item))
    setAndroidGallerySlot(null)
  }
  const putHistoryReference = (slot: ReferenceSlot | 'extra' | 'wholeBody', url: string, label: string) => {
    if (!hydrated || isGenerating || activeTask || uploadingSlot !== null || !isAndroidLocalImage(url)) return false
    const main = slot === 'portrait' || slot === 'costume' || slot === 'pose'
    if (referenceCount >= androidReferenceLimit && !(main && recipe[slot]) && !isTextSlot(slot)) {
      toast.error('参考图已达上限，请先移除一张')
      return false
    }
    if (!main) addExtraImage({ name: label, url }, slot === 'wholeBody')
    else {
      const refs = uploadedReferences(label, url, 0, 0, 0)
      if (slot === 'portrait') setPortrait(refs.portrait)
      if (slot === 'costume') setCostume(refs.costume)
      if (slot === 'pose') setPose(refs.pose)
    }
    toast.success('已使用本机原图')
    return true
  }
  const nativePickPending = useRef(false)
  const handleNativePick = async () => {
    if (nativePickPending.current || referenceCount >= androidReferenceLimit) return
    const valid = capturePageEdit()
    const epoch = routeEpoch.current
    nativePickPending.current = true
    setUploadingSlot('extra')
    try {
      const photo = await androidStudio.pickImage()
      if (!valid() || 'cancelled' in photo) return
      if (!isAndroidLocalImage(photo.dataUrl)) { toast.error('请选择支持的本地图片'); return }
      const name = photo.name.replace(/\.[^.]+$/, '') || '相册图片'
      addExtraImage({ name, url: photo.dataUrl })
    } catch { if (valid()) toast.error('无法读取相册图片，请重试') }
    finally {
      nativePickPending.current = false
      if (routeEpoch.current === epoch) setUploadingSlot(null)
    }
  }
  const fillAndroidSamples = () => {
    if (uploadingSlot !== null) return
    try {
      const samples = androidSampleReferences()
      let remaining = androidReferenceLimit - referenceCount
      if (!recipe.portrait && remaining-- > 0) setPortrait(samples.portrait)
      if (!recipe.costume && remaining-- > 0) setCostume(samples.costume)
      if (!recipe.pose && remaining-- > 0) setPose(samples.pose)
    } catch { toast.error('内置示例加载失败') }
  }
  const canComparePreview = useMemo(() => Boolean(previewResult && (!android ||
    (isAndroidLocalImage(previewResult.imageUrl) && hasLocalComparisonReferences(previewResult)))), [android, previewResult])
  const displayedPreview = previewUrl || (android ? latest?.imageUrl || '' : '')
  const displayPreviewUrl = !android || isAndroidLocalImage(displayedPreview) ? displayedPreview : null
  const hasStitchRefs = Boolean(recipe.portrait || recipe.costume || recipe.pose || extraImages.length > 0)
  const hasAnyRef = hasStitchRefs || activeWorkflowImages.length > 0

  const processFiles = async (files: File[]) => {
    const imgFiles = files.filter((f) => f.type.startsWith('image/'))
    if (!imgFiles.length) return
    const valid = capturePageEdit()
    try {
      for (const file of imgFiles) {
        const dataUrl = await fileToDataUrl(file)
        if (!valid()) return
        const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 16)
        addExtraImage({ name: baseName || '附加图', url: dataUrl })
      }
    } catch (err) {
      if (valid()) toast.error(err instanceof Error ? err.message : '图片读取失败')
    }
  }

  // 支持在合成台直接 Cmd+V / Ctrl+V 粘贴剪贴板图片作为附加参考图
  useEffect(() => {
    if (android) return
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      const items = Array.from(e.clipboardData?.items || [])
      const files = items
        .filter((it) => it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter(Boolean) as File[]
      if (files.length > 0) {
        e.preventDefault()
        void processFiles(files)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  const handleRandom = async () => {
    const valid = capturePageEdit()
    try {
      const [posesRes, costumes, portraits] = await Promise.all([
        qc.ensureQueryData(posesQuery),
        qc.ensureQueryData(costumesQuery),
        qc.ensureQueryData(portraitsQuery),
      ])
      if (valid()) randomizeRecipe({ poses: posesRes.items, costumes, portraits })
    } catch {
      if (valid()) toast.error('素材库加载失败，请稍后重试')
    }
  }

  const handleRandomSlot = async (slot: ReferenceSlot) => {
    const valid = capturePageEdit()
    const expectedId = recipe[slot]?.id ?? null
    setRandomizingSlot(slot)
    try {
      const pools = slot === 'portrait' ? { portraits: await qc.ensureQueryData(portraitsQuery) }
        : slot === 'costume' ? { costumes: await qc.ensureQueryData(costumesQuery) }
        : { poses: (await qc.ensureQueryData(posesQuery)).items }
      if (valid()) randomizeSlot(slot, randomScopes[slot], pools, expectedId)
    } catch {
      if (valid()) toast.error('素材库加载失败，请稍后重试')
    } finally {
      if (valid()) setRandomizingSlot(null)
    }
  }

  const randomControls = (slot: ReferenceSlot, label: string) => <div className="flex basis-full flex-wrap items-center gap-2 border-t pt-2">
    <Select value={randomScopes[slot]} onValueChange={(value) => setRandomScopes((current) => ({ ...current, [slot]: value as RandomScope }))}>
      <SelectTrigger aria-label={`${label}换样范围`} className="min-h-11 w-24"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="similar">同类</SelectItem><SelectItem value="all">全部</SelectItem></SelectContent>
    </Select>
    <Button type="button" variant="outline" className="min-h-11" disabled={uploadingSlot !== null || randomizingSlot !== null} onClick={() => void handleRandomSlot(slot)} aria-label={`${label}换一个`}>
      {randomizingSlot === slot ? <LoaderCircleIcon className="size-4 animate-spin motion-reduce:animate-none" /> : <DicesIcon className="size-4" />}换一个
    </Button>
  </div>

  const handleUploadFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    await processFiles(files)
  }

  const handleDropFiles = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    const files = Array.from(e.dataTransfer.files || [])
    await processFiles(files)
  }

  const handleAddUrl = () => {
    const trimmed = extraUrlInput.trim()
    if (!trimmed) return
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith('data:image/')) {
      toast.error('请输入有效的 http(s):// 图片链接')
      return
    }
    addExtraImage({ name: '外部参考图', url: trimmed })
    setExtraUrlInput('')
    setShowUrlInput(false)
  }

  const handleOpenStitchModal = async () => {
    const valid = capturePageEdit()
    try {
      const url = await stitchRecipeCanvas(recipe)
      if (valid()) setStitchModalUrl(url)
    } catch (e) {
      if (valid()) toast.error(e instanceof Error ? e.message : '拼图失败')
    }
  }

  const handleHistoryRestore = async (id: string, item?: GenerationHistoryItem) => {
    if (android && item) {
      const notice = androidRestoreNotice(item)
      if (notice) { toast.error(notice); return }
    }
    try {
      if (await restoreHistoryForm(id, item) === 'full') {
        setRestoreVersion((version) => version + 1)
        setUploadingSlot(null)
        setRandomizingSlot(null)
        setCheckingComfy(false)
        setComfyCheck(null)
        setShowReferenceErrors(false)
      }
      formRef.current?.scrollIntoView({ block: 'start' })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '表单还原失败')
    }
  }

  const handleGenerate = () => {
    if (referencePlan?.poseText === '') {
      toast.error('请先填写或采用姿势描述')
      return
    }
    if (referencePlan?.outfitText === '') {
      toast.error('请先填写或采用服饰款式描述')
      return
    }
    if (activeProvider === 'comfyui') {
      const cp = apiConfig.comfyuiParams
      const workflowImages = recipe.workflowImagesIdentity === workflowIdentity(cp.workflowJson) ? recipe.workflowImages || {} : {}
      const selected = [recipe.portrait ? cp.portraitNodeId : '', recipe.costume ? cp.costumeNodeId : '', recipe.pose ? cp.poseNodeId : '', ...Object.keys(workflowImages)].filter((id) => id && id !== 'none')
      const combinationError = validateReferenceCombinations(cp.workflowJson, selected)
      if (combinationError) { toast.error(combinationError); setShowAdvanced(true); return }
    }
    if (missingReferences.length) {
      setShowReferenceErrors(true)
      requestAnimationFrame(() => referenceErrorsRef.current?.focus())
      return
    }
    void startGeneration()
  }

  const generateButton = <Button
        type="button"
        onClick={handleGenerate}
        disabled={!hydrated || !!activeTask || isGenerating || uploadingSlot !== null}
        className="h-11 w-full text-sm font-semibold"
      >
        {isGenerating ? (
          <>
            <LoaderCircleIcon className="size-4 animate-spin" />
            生成中…
          </>
        ) : (
          <>
            <SparklesIcon className="size-4" />
            生成角色图
          </>
        )}
      </Button>
  const stylePicker = <Field label="画风预设">
        <Select
          value={apiConfig.stylePreset}
          onValueChange={(v) => updateApiConfig({ stylePreset: v })}
        >
          <SelectTrigger aria-label="画风预设" className={android ? "min-h-11 w-full" : "w-full"}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(STYLE_PRESETS).map(([key, info]) => (
              <SelectItem key={key} value={key}>
                {info.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
  const promptActions = <div className="flex flex-wrap items-center gap-1.5">
    <Button variant="ghost" size="sm" className={android ? "min-h-11" : undefined} onClick={() => setCustomPrompt(null)}>
      <RotateCcwIcon className="size-3.5" />
      重置
    </Button>
    <Button
      variant="outline"
      size="sm"
      className={android ? "min-h-11" : undefined}
      onClick={() => {
        const text = android ? buildAndroidStudioPrompt(recipe, apiConfig.stylePreset, androidPrompt.read()) : prompt
        void navigator.clipboard.writeText(text).then(() => toast.success('已复制'), () => toast.error('复制失败，可从提示词预览手动复制'))
      }}
    >
      <CopyIcon className="size-3.5" />
      复制
    </Button>
  </div>
  const promptSection = android ? <details className="group/studio-prompt min-w-0 rounded-lg border bg-card px-3">
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2.5 text-sm font-semibold [&::-webkit-details-marker]:hidden">
      提示词
      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground group-open/studio-prompt:rotate-180" aria-hidden="true" />
    </summary>
    <div className="grid min-w-0 gap-3 pb-3">
      {promptActions}
      <AndroidPromptInput draft={androidPrompt} fallback={defaultPrompt} recipe={recipe} stylePreset={apiConfig.stylePreset} disabled={!hydrated} />
    </div>
  </details> : <Section title="3. 提示词 (Prompt)" className="@lg/section:grid-cols-1" actions={promptActions}>
      <Textarea
        value={prompt}
        onChange={(e) => setCustomPrompt(e.target.value)}
        rows={5}
        className="bg-background font-mono text-xs leading-relaxed"
      />
      {generateButton}
    </Section>

  return (
    <>
      <PageHeader
        title="AI 角色合成台"
        actions={
          android ? <Button type="button" variant="outline" className="min-h-11 shrink-0"
            aria-controls={historyBodyId} onClick={openGenerationHistory}>生成历史</Button> :
          activeProvider === 'comfyui' ? <ComfyConnectionStatus compact /> : <Button variant="outline" size="sm" asChild>
            <Link to="/settings">
              <KeyRoundIcon className="size-4" />
              {providerCfg.apiKey.trim() ? `${providerMeta.shortName} 已配置` : '配置 API Key'}
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
        {/* 左栏：参考图、模型参数与 Prompt */}
        <div
          ref={formRef}
          className="flex min-w-0 flex-col gap-4 lg:col-span-7"
          onDragOver={android ? undefined : (e) => {
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={android ? undefined : () => setIsDragging(false)}
          onDrop={android ? undefined : handleDropFiles}
        >
          {/* 1. 参考图组合 */}
          <Section
            title={android ? "本次参考图" : "1. 参考图组合"}
            desc={android ? `已选 ${referenceCount} / ${androidReferenceLimit} 张 · 人像、服装、姿势可任选` : undefined}
            className="@lg/section:grid-cols-1"
            actions={android ? undefined :
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleUploadFiles}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                  onClick={handleRandom}
                >
                  <DicesIcon className="size-3.5" />
                  随机
                </Button>
                {hasAnyRef && hasStitchRefs && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2.5 text-xs"
                    onClick={handleOpenStitchModal}
                  >
                    <LayoutGridIcon className="size-3.5" />
                    参考拼图
                  </Button>
                )}
              </div>
            }
          >

            {!android && <input ref={slotInputRef} type="file" accept="image/*" className="hidden" onChange={handleSlotUpload} />}
            {showReferenceErrors && missingReferences.length > 0 && (
              <div id="reference-errors" ref={referenceErrorsRef} role="alert" tabIndex={-1} className="rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm text-destructive focus-visible:outline-2">
                请先选择或上传：{missingReferences.join('、')}。这些槽位已绑定工作流节点。
              </div>
            )}
            {/* 3 个核心图库槽位：手机端单列舒展展示，平板/桌面端三列并排 */}
            {android ? <AndroidReferenceSlots recipe={recipe} busy={uploadingSlot} count={referenceCount} limit={androidReferenceLimit} onPick={openAndroidGallery} onHistory={setHistoryPick} onFavorites={setAndroidFavoritesSlot}
              outfitControls={<div className="basis-full min-w-0 space-y-2">
                <label className="grid gap-1 text-xs font-medium">服饰发送方式
                  <select aria-label="服饰发送方式" className="min-h-11 rounded-md border bg-background px-2"
                    value={outfitTextOnly ? 'style-only' : 'image'} disabled={isGenerating}
                    onChange={event => setOutfitMode(event.currentTarget.value === 'style-only' ? 'style-only' : 'image')}>
                    <option value="image">发送服饰图</option>
                    <option value="style-only">只取款式（仅文字）</option>
                  </select>
                </label>
                {outfitTextOnly && <AndroidOutfitText key={`${restoreVersion}:${recipe.costume?.id ?? ''}:${recipe.costume?.selectedView ?? ''}`}
                  source={isAndroidLocalImage(outfitSource) ? outfitSource : ''} value={recipe.outfitStyle ?? ''} disabled={isGenerating}
                  onChange={setOutfitStyle} />}
              </div>}
              poseControls={<div className="basis-full min-w-0 space-y-2">
                <label className="grid gap-1 text-xs font-medium">姿势发送方式
                  <select aria-label="姿势发送方式" className="min-h-11 rounded-md border bg-background px-2"
                    value={poseTextOnly ? 'text-only' : 'image'} disabled={isGenerating}
                    onChange={event => setPoseMode(event.currentTarget.value === 'text-only' ? 'text-only' : 'image')}>
                    <option value="image">发送姿势图</option>
                    <option value="text-only">只发文字</option>
                  </select>
                </label>
                {poseTextOnly && <AndroidPoseText key={`pose:${restoreVersion}:${recipe.pose?.id ?? ''}:${Boolean(recipe.pose?.useDepth)}`}
                  source={isAndroidLocalImage(poseSource) ? poseSource : ''} value={recipe.poseDescription ?? ''} disabled={isGenerating}
                  onChange={setPoseDescription}
                  hasWholeBody={Boolean(referencePlan?.wholeBody)}
                  backToFront={Boolean(referencePlan?.wholeBody && recipe.poseBackToFrontReferenceId === referencePlan.wholeBody.item.id)}
                  onBackToFront={setPoseBackToFront} />}
              </div>}
              onPoseView={selectedPoseGroup ? () => {
                setAndroidPoseFocus(selectedPoseGroup)
                setAndroidGallerySlot('pose')
              } : undefined} onClear={slot => {
              if (slot === 'portrait') setPortrait(null)
              if (slot === 'costume') setCostume(null)
              if (slot === 'pose') setPose(null)
            }} onPreview={setZoomImageUrl} /> : <div className="grid min-w-0 grid-cols-1 gap-2 @min-[42rem]/section:grid-cols-3">
              {/* 人像槽 */}
              <div className={`relative flex min-w-0 flex-wrap items-start gap-2.5 rounded-xl bg-background p-2.5 ${showReferenceErrors && missingReferences.includes('人像') ? 'ring-1 ring-destructive' : ''}`}>
                {recipe.portrait ? (
                  <>
                    <button type="button" aria-label="放大人像参考图" className="shrink-0 cursor-zoom-in overflow-hidden rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => {
                      const item = recipe.portrait
                      if (item) setZoomImageUrl(referenceImageUrl(item.原图 || item.缩略图))
                    }}>
                      <img
                        src={referenceImageUrl(recipe.portrait.缩略图)}
                        alt={recipe.portrait.标题}
                        className="h-12 w-10 shrink-0 rounded-lg object-cover"
                      />
                    </button>
                    <div className="flex min-h-12 min-w-0 flex-1 flex-col justify-between gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="shrink-0 text-[11px] text-muted-foreground">人像</span>
                        <button
                          type="button"
                          aria-label="清除人像参考图"
                          onClick={() => setPortrait(null)}
                          className="-mr-0.5 -mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                      <div className="line-clamp-2 text-xs font-medium leading-snug" title={recipe.portrait.发型名称}>
                        {recipe.portrait.发型名称}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <Link
                      to="/portraits"
                      className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <div className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                        <UserRoundIcon className="size-4" />
                      </div>
                      <span className="truncate text-xs">+ 选人像</span>
                    </Link>
                    <Button type="button" variant="ghost" size="sm" aria-label="上传人像参考图" aria-describedby={showReferenceErrors && missingReferences.includes('人像') ? 'reference-errors' : undefined} aria-busy={uploadingSlot === 'portrait'} disabled={uploadingSlot !== null || randomizingSlot !== null} className="h-12 shrink-0 border-l px-2 text-xs" onClick={() => { uploadSlotRef.current = 'portrait'; slotInputRef.current?.click() }}>
                      {uploadingSlot === 'portrait' ? <LoaderCircleIcon className="size-3.5 animate-spin motion-reduce:animate-none" /> : <ImagePlusIcon className="size-3.5" />}
                      {uploadingSlot === 'portrait' ? '处理中' : '上传'}
                    </Button>
                  </>
                )}
                {randomControls('portrait', '人像')}
              </div>

              {/* 服装槽 */}
              <div className={`relative flex min-w-0 flex-wrap items-start gap-2.5 rounded-xl bg-background p-2.5 ${showReferenceErrors && missingReferences.includes('服装') ? 'ring-1 ring-destructive' : ''}`}>
                {recipe.costume ? (
                  <>
                    <button type="button" aria-label="放大服装参考图" className="shrink-0 cursor-zoom-in overflow-hidden rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => {
                      const item = recipe.costume
                      if (item) setZoomImageUrl(referenceImageUrl(item.预览图 || item.原图 || item.缩略图))
                    }}>
                      <img
                        src={referenceImageUrl(recipe.costume.缩略图)}
                        alt={recipe.costume.服装名称}
                        className="h-12 w-10 shrink-0 rounded-lg object-cover"
                      />
                    </button>
                    <div className="flex min-h-12 min-w-0 flex-1 flex-col justify-between gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="shrink-0 text-[11px] text-muted-foreground">服装</span>
                        <button
                          type="button"
                          aria-label="清除服装参考图"
                          onClick={() => setCostume(null)}
                          className="-mr-0.5 -mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                      <div className="line-clamp-2 text-xs font-medium leading-snug" title={recipe.costume.服装名称}>
                        {recipe.costume.服装名称}
                      </div>
                      {costumeViews.length > 0 && <Select
                        value={costumeViews.find((view) => view.id === recipe.costume?.selectedView)?.id || costumeViews.find((view) => view.id === 'front')?.id || costumeViews[0].id}
                        disabled={uploadingSlot !== null || randomizingSlot !== null}
                        onValueChange={(value) => {
                          if (recipe.costume && uploadingSlot === null && randomizingSlot === null) setCostume(selectCostumeView(recipe.costume, value))
                        }}
                      >
                        <SelectTrigger aria-label="已选服装视角" className="h-8 w-full text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>{costumeViews.map((view) => <SelectItem key={view.id} value={view.id}>{view.label}</SelectItem>)}</SelectContent>
                      </Select>}
                    </div>
                  </>
                ) : (
                  <>
                    <Link
                      to="/costumes"
                      className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <div className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                        <ShirtIcon className="size-4" />
                      </div>
                      <span className="truncate text-xs">+ 选服装</span>
                    </Link>
                    <Button type="button" variant="ghost" size="sm" aria-label="上传服装参考图" aria-describedby={showReferenceErrors && missingReferences.includes('服装') ? 'reference-errors' : undefined} aria-busy={uploadingSlot === 'costume'} disabled={uploadingSlot !== null || randomizingSlot !== null} className="h-12 shrink-0 border-l px-2 text-xs" onClick={() => { uploadSlotRef.current = 'costume'; slotInputRef.current?.click() }}>
                      {uploadingSlot === 'costume' ? <LoaderCircleIcon className="size-3.5 animate-spin motion-reduce:animate-none" /> : <ImagePlusIcon className="size-3.5" />}
                      {uploadingSlot === 'costume' ? '处理中' : '上传'}
                    </Button>
                  </>
                )}
                {randomControls('costume', '服装')}
              </div>

              {/* 姿势槽 */}
              <div className={`relative flex min-w-0 flex-wrap items-start gap-2.5 rounded-xl bg-background p-2.5 ${showReferenceErrors && missingReferences.includes('姿势') ? 'ring-1 ring-destructive' : ''}`}>
                {recipe.pose ? (
                  <>
                    <button type="button" aria-label="放大姿势参考图" className="shrink-0 cursor-zoom-in overflow-hidden rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => {
                      const item = recipe.pose
                      if (item) setZoomImageUrl(referenceImageUrl(poseImagePath(item)))
                    }}>
                      <img
                        src={referenceImageUrl(poseThumbPath(recipe.pose))}
                        alt={recipe.pose.姿势名称}
                        className="h-12 w-10 shrink-0 rounded-lg object-cover"
                      />
                    </button>
                    <div className="flex min-h-12 min-w-0 flex-1 flex-col justify-between gap-1">
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="shrink-0 text-[11px] text-muted-foreground">姿势</span>
                          {recipe.pose.source !== 'upload' && (
                            <div
                              role="group"
                              aria-label="切换素体白模或深度图"
                              className="inline-flex shrink-0 items-center rounded-md border border-border/70 bg-muted/70 p-0.5 text-[10px] leading-none"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (recipe.pose?.useDepth) toggleRecipePoseDepth()
                                }}
                                className={`rounded px-1.5 py-0.5 font-medium transition ${
                                  !recipe.pose.useDepth
                                    ? 'bg-background text-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground'
                                }`}
                              >
                                白模
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!recipe.pose?.useDepth) toggleRecipePoseDepth()
                                }}
                                className={`rounded px-1.5 py-0.5 font-medium transition ${
                                  recipe.pose.useDepth
                                    ? 'bg-primary text-primary-foreground shadow-xs'
                                    : 'text-muted-foreground hover:text-foreground'
                                }`}
                              >
                                深度
                              </button>
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label="清除姿势参考图"
                          onClick={() => setPose(null)}
                          className="-mr-0.5 -mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <XIcon className="size-3.5" />
                        </button>
                      </div>
                      <div
                        className="line-clamp-2 text-xs font-medium leading-snug"
                        title={recipe.pose.角度 ? `${recipe.pose.姿势名称} · ${recipe.pose.角度}` : recipe.pose.姿势名称}
                      >
                        {recipe.pose.角度 ? `${recipe.pose.姿势名称} · ${recipe.pose.角度}` : recipe.pose.姿势名称}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <Link
                      to="/poses"
                      className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <div className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg bg-muted">
                        <PersonStandingIcon className="size-4" />
                      </div>
                      <span className="truncate text-xs">+ 选姿势</span>
                    </Link>
                    <Button type="button" variant="ghost" size="sm" aria-label="上传姿势参考图" aria-describedby={showReferenceErrors && missingReferences.includes('姿势') ? 'reference-errors' : undefined} aria-busy={uploadingSlot === 'pose'} disabled={uploadingSlot !== null || randomizingSlot !== null} className="h-12 shrink-0 border-l px-2 text-xs" onClick={() => { uploadSlotRef.current = 'pose'; slotInputRef.current?.click() }}>
                      {uploadingSlot === 'pose' ? <LoaderCircleIcon className="size-3.5 animate-spin motion-reduce:animate-none" /> : <ImagePlusIcon className="size-3.5" />}
                      {uploadingSlot === 'pose' ? '处理中' : '上传'}
                    </Button>
                  </>
                )}
                {randomControls('pose', '姿势')}
              </div>
            </div>}

            {/* 附加参考图列表 + 可视化拖拽/粘贴上传框 */}
            <ReferenceOptions android={android} count={extraImages.length}>
            <div className="space-y-2 pt-1">
              {android && <p className="text-xs text-muted-foreground">想保留完整头身比？优先选从头到脚、轮廓清楚的单人图。裁切图也可用，只参考清楚可见的形体；动作和取景由姿势槽或创作要求决定。</p>}
              {extraImages.length > 0 && (
                <div className="grid min-w-0 grid-cols-1 gap-2 @min-[42rem]/section:grid-cols-3">
                  {extraImages.map((img, idx) => {
                    const submitted = sentExtras.get(idx)
                    const selectedWholeBody = submitted?.wholeBody === true
                    const attachmentUrl = android ? submitted?.url ?? img.cropUrl ?? img.url : img.url
                    const attachmentViewable = Boolean(attachmentUrl) && (!android || isAndroidLocalImage(attachmentUrl))
                    return <div
                      key={img.id}
                      className="min-w-0 rounded-xl border border-border/60 bg-background p-1.5"
                    >
                      <div className="flex items-center gap-2">
                      {attachmentViewable ? <button
                        type="button"
                        aria-label={`预览附加图：${img.name || idx + 1}`}
                        onClick={() => setZoomImageUrl(attachmentUrl)}
                        className="flex size-11 shrink-0 cursor-zoom-in items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <img src={attachmentUrl} alt="" className="h-11 w-9 rounded-lg object-cover" />
                      </button> : <span className="w-12 text-[10px] text-muted-foreground">图片不在本机</span>}
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] text-muted-foreground">{android
                          ? submitted ? `附加参考 · 图${submitted.index}${selectedWholeBody ? ' · 整图体型基准' : img.cropUrl ? ' · 局部' : ''}${submitted.poseAuthorized ? ' · 姿势与取景' : ''}` : '附加参考 · 本次不发送' : `附图 #${idx + 1}`}</div>
                        <input
                          type="text"
                          value={img.name}
                          onChange={(e) => updateExtraImageName(img.id, e.target.value)}
                          aria-label={android ? "图片备注（仅本地）" : undefined}
                          placeholder={android ? "图片备注（仅本地）" : "备注(如:配饰/背景)"}
                          className="w-full truncate bg-transparent text-xs font-medium outline-none focus:underline"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeExtraImage(img.id)}
                        aria-label={`移除附图 ${img.name}`}
                        className={`${android ? 'min-h-11 min-w-11 flex items-center justify-center' : ''} rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground`}
                      >
                        <XIcon className="size-3.5" />
                      </button>
                      </div>
                      {android && isAndroidLocalImage(img.url) && <div className="flex flex-wrap gap-2 px-1 py-1">
                        <Button size="sm" variant="outline" type="button" aria-label={`收藏附加图 ${img.name}`} disabled={!hydrated}
                          onClick={() => { setExtraFavoriteId(img.id); setAndroidFavoritesSlot('extra') }}><StarIcon className="size-3.5" />收藏</Button>
                        {!selectedWholeBody && <Button size="sm" variant="outline" type="button" onClick={() => setExtraCropId(img.id)}>{img.cropUrl ? '重选局部' : '选取局部'}</Button>}
                        {!selectedWholeBody && img.cropUrl && <Button size="sm" variant="ghost" type="button" onClick={() => updateExtraImageCrop(img.id)}>恢复整图</Button>}
                        <Button size="sm" variant={selectedWholeBody ? 'default' : 'outline'} type="button" aria-pressed={selectedWholeBody} disabled={!hydrated}
                          onClick={() => setWholeBodyReference(selectedWholeBody ? undefined : img.id)}>
                          {selectedWholeBody ? '取消整图保体型' : '设为整图体型基准'}
                        </Button>
                      </div>}
                      {android && !submitted && <p className="px-1 pt-1 text-xs text-muted-foreground">
                        图片和备注已保留。没有可采用的特征，不会写入完整提示词或发给模型；请检查下方规则。
                      </p>}
                      {android && selectedWholeBody && <p className="px-1 pt-1 text-xs text-muted-foreground">发送整张原图，只取体型。已选局部、独立形体参数及此图的其他用途暂不生效。</p>}
                      {android && !selectedWholeBody && <details className="mt-1 border-t px-1 pt-1">
                        <summary className="cursor-pointer text-xs text-muted-foreground">这张图采用／排除什么{submitted?.bodyAuthorized && ' · 已授权局部形体'}</summary>
                        <fieldset disabled={!hydrated || !isAndroidLocalImage(img.url)} className="mt-2 space-y-1">
                          <legend className="text-xs font-medium">姿势与取景</legend>
                          <label className="flex min-h-8 items-center gap-2 text-xs">
                            <input type="checkbox" checked={img.useAsPose === true}
                              onChange={event => updateExtraPoseSource(img.id, event.currentTarget.checked)} />
                            主姿势槽为空时，用此图作姿势参考
                          </label>
                          {img.useAsPose === true && <p className="text-xs text-muted-foreground">{poseTextOnly ? '当前姿势只发文字，不采用此图的姿势。' : recipe.pose
                            ? '主姿势图优先。清空主槽后才会启用此图。'
                            : submitted?.poseAuthorized ? `本次以图${submitted.index}${img.cropUrl ? '的已选局部' : ''}为动作与取景来源。`
                              : '本次未采用此图的姿势，请检查排除项。'}</p>}
                        </fieldset>
                        <fieldset disabled={!hydrated || wholeBodyMode || !recipe.bodyProfile?.enabled || !isAndroidLocalImage(img.url)} className="mt-2 space-y-1">
                          <legend className="text-xs font-medium">局部形体覆盖</legend>
                          {LOCAL_BODY_FIELDS.map(field => {
                            const source = localBodySources?.[field]
                            const imageNumber = submitted?.index
                            return <label key={field} className="flex min-h-8 items-center gap-2 text-xs">
                              <input type="checkbox" checked={img.bodyOverrides?.includes(field) ?? false}
                                onChange={event => updateExtraBodySource(img.id, field, event.currentTarget.checked)} />
                              {BODY_OPTIONS[field].label}{source !== undefined && source !== imageNumber ? `（当前图${source}，勾选后改用本图）` : ''}
                            </label>
                          })}
                        </fieldset>
                        <p className="text-xs text-muted-foreground">{wholeBodyMode
                          ? '整图保体型已启用。取消后恢复原来的形体参数和局部覆盖。'
                          : recipe.bodyProfile?.enabled
                          ? '每项只用一张图，不改原形体配置。部位被遮挡或看不清时，请取消勾选以使用基础设定。'
                          : '开启独立人物形体后生效。'}</p>
                        <label className="mt-2 grid gap-1 text-xs">仅采用（普通细节）
                          <Input value={img.useFeatures ?? ''} maxLength={EXTRA_REFERENCE_RULE_MAX} placeholder="例如：场景、背景、表情"
                            onChange={event => updateExtraImageRule(img.id, 'useFeatures', event.currentTarget.value)} />
                        </label>
                        <p className="mt-1 text-xs text-muted-foreground">服饰以服饰槽为准，姿势与局部形体用上方选项。用顿号分隔普通细节。</p>
                        {extraRuleHasReservedLabels(img.useFeatures) && <p className="mt-1 text-xs text-muted-foreground">已忽略「仅采用」中的姿势或形体标签。请改用上方对应选项，不会自动授权。</p>}
                        <p className="mt-1 text-xs text-muted-foreground">上方备注只用于本地辨识，不会自动变成参考规则。</p>
                        {!img.useFeatures?.trim() && img.name.trim() && !/\.[a-z0-9]{2,5}$/i.test(img.name.trim()) && <Button
                          variant="ghost" size="sm" type="button" disabled={!hydrated}
                          onClick={() => updateExtraImageRule(img.id, 'useFeatures', img.name.trim().slice(0, EXTRA_REFERENCE_RULE_MAX))}
                        >用备注填写「仅采用」</Button>}
                        <label className="mt-2 grid gap-1 text-xs">排除非形体特征（可选）
                          <Input value={img.excludeFeatures ?? ''} maxLength={EXTRA_REFERENCE_RULE_MAX} placeholder="例如：墨镜、沙发"
                            onChange={event => updateExtraImageRule(img.id, 'excludeFeatures', event.currentTarget.value)} />
                        </label>
                        {recipe.costume && submitted && !submitted.poseAuthorized && !img.cropUrl && <p className="mt-1 text-xs text-muted-foreground">整图中如有其他衣服，建议先选取需要的局部，尽量裁掉衣物。</p>}
                      </details>}
                    </div>
                  })}
                </div>
              )}
              {extraCrop && <AndroidExtraCrop key={extraCrop.id} url={extraCrop.url}
                onClose={() => setExtraCropId(null)} onSave={url => {
                  updateExtraImageCrop(extraCrop.id, url)
                  setExtraCropId(null)
                }} />}
              {android && (recipe.pose || poseTextOnly) && extraImages.length > 0 && <p className="text-xs text-muted-foreground">
                动作与构图以姿势槽为准。附图有人物或不同动作时，建议只选取要借用的局部。
              </p>}

              {/* 显式虚线上传/拖拽/粘贴提示区 */}
              {android ? <div className="space-y-2">
                <Button variant="outline" className="min-h-11 w-full border-dashed" disabled={uploadingSlot !== null || referenceCount >= androidReferenceLimit} onClick={() => void handleNativePick()}>
                  {uploadingSlot === 'extra' ? <LoaderCircleIcon className="size-4 animate-spin" /> : <ImagePlusIcon className="size-4" />}从相册添加参考图
                </Button>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="min-h-11" disabled={!hydrated || uploadingSlot !== null || referenceCount >= androidReferenceLimit}
                    onClick={() => setHistoryPick('extra')}>从生成历史选附加图</Button>
                  <Button type="button" variant="outline" className="min-h-11" disabled={!hydrated || uploadingSlot !== null || referenceCount >= androidReferenceLimit}
                    onClick={() => setHistoryPick('wholeBody')}>从生成历史选形体基准</Button>
                </div>
                <Button type="button" variant="outline" className="min-h-11 w-full" disabled={!hydrated || uploadingSlot !== null}
                  onClick={() => { setExtraFavoriteId(null); setAndroidFavoritesSlot('extra') }}>
                  <StarIcon className="size-4" />附加图片收藏
                </Button>
              </div> : <div
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-3 py-2.5 text-center transition sm:flex-row sm:justify-between ${
                  isDragging
                    ? 'border-primary bg-primary/8 text-primary'
                    : 'border-border bg-background/60 text-muted-foreground hover:border-primary/50 hover:bg-background hover:text-foreground'
                }`}
              >
                <div className="flex items-center gap-2 text-xs">
                  <ImagePlusIcon className="size-4 shrink-0" />
                  <span>
                    {isDragging
                      ? '松开鼠标添加附加参考图'
                      : '添加附加参考图：点击上传、拖拽图片至此，或直接按 Ctrl+V / ⌘V 粘贴'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setShowUrlInput((s) => !s)
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
                >
                  <LinkIcon className="size-3" />
                  输入图片 URL
                </button>
              </div>}

              {!android && showUrlInput && (
                <div className="flex items-center gap-2">
                  <Input
                    value={extraUrlInput}
                    onChange={(e) => setExtraUrlInput(e.target.value)}
                    placeholder="粘贴 https://... 图片地址"
                    className="bg-background text-xs"
                    onKeyDown={(e) => e.key === 'Enter' && handleAddUrl()}
                  />
                  <Button size="sm" onClick={handleAddUrl}>
                    添加
                  </Button>
                </div>
              )}
            </div>
            </ReferenceOptions>
          </Section>

          {android && <div className="grid min-w-0 gap-3 rounded-xl border bg-card p-3">
            {stylePicker}
          </div>}
          {android && promptSection}
          {android && (wholeBodyMode ? <section className="space-y-2 rounded-xl border bg-card p-3" aria-label="整图保体型">
            <p className="text-sm font-medium">整图保体型{referencePlan?.wholeBody && ` · 图${referencePlan.wholeBody.index}`}</p>
            <p className="text-xs text-muted-foreground">{referencePlan?.missingWholeBody
              ? '体型基准已丢失。请在附加参考图中重选，或切回形体表单。'
              : '头身比、躯干与腿长、软组织体量和腰胯比例都由体型图提供。形体表单和局部覆盖暂不参与，原设置不会删除。'}</p>
            <div className="flex flex-wrap gap-2">
              {referencePlan?.wholeBody && isAndroidLocalImage(referencePlan.wholeBody.url) &&
                <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={!hydrated || isGenerating}
                  onClick={() => setGarmentBase(referencePlan.wholeBody?.url)}>用原图局部换装</Button>}
              <Button type="button" variant="outline" size="sm" disabled={!hydrated}
                onClick={() => setWholeBodyReference()}>返回独立形体参数</Button>
            </div>
          </section> : <AndroidBodyProfile value={recipe.bodyProfile} sources={localBodySources} presets={bodyPresets}
            onChange={setBodyProfile} onPresetsChange={setBodyPresets} disabled={!hydrated} />)}
          {/* 2. 协议、模型与可折叠高级参数 */}
          <Section
            title={android ? "生成设置" : "2. 模型与参数"}
            desc={android ? [androidProvider?.name ?? providerMeta.shortName, providerCfg.model, ...(activeProvider === 'gpt' ? [apiConfig.gptParams.size, apiConfig.gptParams.quality] : [])].filter(Boolean).join(' · ') : undefined}
            bodyId={modelParamsId}
            collapsed={android && !androidModelParamsOpen}
            actions={android ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                aria-expanded={androidModelParamsOpen}
                aria-controls={modelParamsId}
                onClick={() => setAndroidModelParamsOpen(open => !open)}
              >
                {androidModelParamsOpen ? '收起' : '展开'}
                {androidModelParamsOpen ? <ChevronUpIcon aria-hidden="true" /> : <ChevronDownIcon aria-hidden="true" />}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setShowAdvanced((v) => !v)}>
                <SlidersHorizontalIcon className="size-3.5" />
                高级参数
                {showAdvanced ? (
                  <ChevronUpIcon className="size-3.5" />
                ) : (
                  <ChevronDownIcon className="size-3.5" />
                )}
              </Button>
            )}
          >
            {android ? <Field label="服务商">
              <Select value={activeProvider} onValueChange={value => updateApiConfig({ activeProvider: value as ImageProviderId, useProxy: false })}>
                <SelectTrigger className="min-h-11 w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{ANDROID_PROVIDERS.map(provider => <SelectItem key={provider.id} value={provider.id}>{provider.name}</SelectItem>)}</SelectContent>
              </Select>
              <p className="mt-1 text-xs text-muted-foreground" role="status">{androidKeyStatus?.provider === androidProviderId && androidKeyStatus?.configured && <span aria-hidden="true" className="mr-1.5 inline-block size-2.5 rounded-full bg-emerald-500 align-middle" />}{androidBadge} · 最多 {androidReferenceLimit} 张参考图</p>
            </Field> : <Field label="接口协议">
              <Select
                value={activeProvider}
                onValueChange={(v) => updateApiConfig({ activeProvider: v as ImageProviderId })}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDER_LIST.map((pid) => (
                    <SelectItem key={pid} value={pid}>
                      {PROVIDER_META[pid].name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>}

            {activeProvider === 'comfyui' ? (
              <Field label="工作流模板 (API 格式)">
                <div className="space-y-2">
                  <Select
                    value={apiConfig.comfyuiParams.workflowPreset}
                    onValueChange={(v) =>
                      handleSelectComfyPreset(v as ComfyUiParams['workflowPreset'])
                    }
                  >
                    <SelectTrigger className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(COMFYUI_WORKFLOW_TEMPLATES) as ComfyPresetId[]).map((key) => (
                        <SelectItem key={key} value={key} className="text-xs">
                          {COMFYUI_WORKFLOW_TEMPLATES[key].label}
                        </SelectItem>
                      ))}
                      <SelectItem value="custom" className="text-xs">
                        自定义工作流 (已导入 JSON)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      ref={comfyFileInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleComfyFileUpload}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => comfyFileInputRef.current?.click()}
                    >
                      <FileUpIcon className="size-3.5" />
                      导入 .json
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => setShowComfyJsonModal(true)}
                    >
                      <CodeXmlIcon className="size-3.5" />
                      编辑 JSON
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => void handleExportComfyJson()}
                    >
                      <DownloadIcon className="size-3.5" />
                      导出 .json
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={handleCheckComfy}
                      disabled={checkingComfy}
                    >
                      {checkingComfy ? (
                        <LoaderCircleIcon className="size-3.5 animate-spin" />
                      ) : (
                        <ScanSearchIcon className="size-3.5" />
                      )}
                      检测本机模型
                    </Button>
                  </div>
                  {comfyCheck && (
                    <div
                      className={`space-y-1 rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
                        comfyCheck.ok
                          ? 'border-emerald-500/40 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300'
                          : 'border-destructive/40 bg-destructive/10 text-destructive'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        {comfyCheck.ok ? (
                          <CircleCheckIcon className="size-3.5" />
                        ) : (
                          <CircleAlertIcon className="size-3.5" />
                        )}
                        {comfyCheck.ok ? '工作流与本机模型/节点匹配，可以生成' : '检测未通过'}
                      </div>
                      {comfyCheck.info && <div className="opacity-80">{comfyCheck.info}</div>}
                      {comfyCheck.errors.map((m, i) => (
                        <div key={`e${i}`} className="whitespace-pre-wrap break-all">
                          • {m}
                        </div>
                      ))}
                      {comfyCheck.fixes.map((m, i) => (
                        <div key={`f${i}`} className="break-all">
                          ✓ {m}
                        </div>
                      ))}
                      {comfyCheck.warnings.map((m, i) => (
                        <div key={`w${i}`} className="break-all opacity-80">
                          ! {m}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </Field>
            ) : (
              <>
                <Field label="模型 ID" hint={!android && activeProvider === 'gpt' ? AUTOMATIC_GPT_IMAGE_MODEL_HINT : undefined}>
                  {!android && activeProvider === 'doubao' ? <DoubaoModelPicker
                    baseUrl={providerCfg.baseUrl.trim() || providerMeta.defaultBaseUrl} apiKey={providerCfg.apiKey} useProxy={isHarness() || apiConfig.useProxy}
                    model={providerCfg.model} customModel={providerCfg.customModel} defaults={providerMeta.models}
                    onSelect={model => updateProviderConfig('doubao', { model })}
                  /> : <Select
                    value={providerCfg.model}
                    onValueChange={(v) => updateProviderConfig(activeProvider, { model: v })}
                  >
                    <SelectTrigger className="w-full font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {!android && providerCfg.model && !providerMeta.models.some((item) => item.value === providerCfg.model) && (
                        <SelectItem value={providerCfg.model}>{providerCfg.model} · 当前配置</SelectItem>
                      )}
                      {(android ? androidProvider?.models ?? [] : providerMeta.models).map((m) => (
                        <SelectItem key={m.value} value={m.value} className="font-mono text-xs"
                          disabled={m.value === AUTOMATIC_GPT_IMAGE_MODEL && !['images_edits_json', 'images_edits'].includes(apiConfig.gptParams.endpointMode)}>
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>}
                </Field>

                {!android && providerCfg.model === 'custom' && (
                  <Field label="自定义模型 ID">
                    <Input
                      value={providerCfg.customModel}
                      onChange={(e) =>
                        updateProviderConfig(activeProvider, { customModel: e.target.value })
                      }
                      placeholder="输入模型 ID"
                      className="bg-background font-mono text-xs"
                    />
                  </Field>
                )}
              </>
            )}

            {!android && stylePicker}

            {activeProvider === 'comfyui' && (
              <>
                {!parsedComfyNodes.valid && (
                  <div className="col-span-full rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    {parsedComfyNodes.error}
                  </div>
                )}

                <Field label="人像图节点 (LoadImage)">
                  <Select
                    value={apiConfig.comfyuiParams.portraitNodeId}
                    onValueChange={(v) => updateComfyUiParams({ portraitNodeId: v })}
                  >
                    <SelectTrigger className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">不绑定</SelectItem>
                      {parsedComfyNodes.imageNodes.map((n) => (
                        <SelectItem key={n.id} value={n.id} className="text-xs">
                          #{n.id} {n.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="服装图节点 (LoadImage)">
                  <Select
                    value={apiConfig.comfyuiParams.costumeNodeId}
                    onValueChange={(v) => updateComfyUiParams({ costumeNodeId: v })}
                  >
                    <SelectTrigger className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">不绑定</SelectItem>
                      {parsedComfyNodes.imageNodes.map((n) => (
                        <SelectItem key={n.id} value={n.id} className="text-xs">
                          #{n.id} {n.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="姿势图节点 (LoadImage)">
                  <Select
                    value={apiConfig.comfyuiParams.poseNodeId}
                    onValueChange={(v) => updateComfyUiParams({ poseNodeId: v })}
                  >
                    <SelectTrigger className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">不绑定</SelectItem>
                      {parsedComfyNodes.imageNodes.map((n) => (
                        <SelectItem key={n.id} value={n.id} className="text-xs">
                          #{n.id} {n.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="正向提示词节点 (Prompt)">
                  <Select
                    value={apiConfig.comfyuiParams.promptNodeId}
                    onValueChange={(v) => updateComfyUiParams({ promptNodeId: v })}
                  >
                    <SelectTrigger className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">保留工作流原提示词</SelectItem>
                      {parsedComfyNodes.promptNodes.map((n) => (
                        <SelectItem key={n.id} value={n.id} className="text-xs">
                          #{n.id} {n.title} ({n.field})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </>
            )}

            {activeProvider === 'comfyui' && showAdvanced && <WorkflowParameters key={restoreVersion} onPreview={setZoomImageUrl} onUploadingChange={setUploadingSlot} />}

            {android && activeProvider === 'gpt' && <AndroidImageOptions params={apiConfig.gptParams} onChange={updateGptParams} />}
            {android && activeProvider !== 'gpt' && <p className="col-span-full text-xs text-muted-foreground">单张输出{activeProvider === 'doubao' ? ' · 2K · 保留水印' : activeProvider === 'qwen' ? ' · 默认尺寸 · 保留水印' : ' · 使用厂商默认尺寸'}。仅在点击生成时将本次提示词和参考图发送给选中的厂商。</p>}
            {/* 展开的高级协议专属参数 */}
            {!android && showAdvanced && (
              <>
                {activeProvider === 'gemini' && (
                  <>
                    <Field label="Gemini 协议模式">
                      <Select
                        value={apiConfig.geminiParams.endpointMode}
                        onValueChange={(v) =>
                          updateGeminiParams({ endpointMode: v as GeminiParams['endpointMode'] })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="native">Native (:generateContent)</SelectItem>
                          <SelectItem value="openai_chat">OpenAI Chat (/v1/chat/completions)</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="宽高比 (aspectRatio)">
                      <Select
                        value={apiConfig.geminiParams.aspectRatio}
                        onValueChange={(v) =>
                          updateGeminiParams({ aspectRatio: v as GeminiParams['aspectRatio'] })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="3:4">3:4</SelectItem>
                          <SelectItem value="9:16">9:16</SelectItem>
                          <SelectItem value="1:1">1:1</SelectItem>
                          <SelectItem value="4:3">4:3</SelectItem>
                          <SelectItem value="16:9">16:9</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="分辨率 (imageSize)">
                      <Select
                        value={apiConfig.geminiParams.imageSize}
                        onValueChange={(v) =>
                          updateGeminiParams({ imageSize: v as GeminiParams['imageSize'] })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1K">1K</SelectItem>
                          <SelectItem value="2K">2K</SelectItem>
                          <SelectItem value="4K">4K</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  </>
                )}

                {activeProvider === 'gpt' && (
                  <>
                    <Field label="调用端点 (endpointMode)">
                      <Select
                        value={apiConfig.gptParams.endpointMode}
                        onValueChange={(v) =>
                          updateGptParams({ endpointMode: v as GptParams['endpointMode'] })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="images_edits_json">/v1/images/edits (JSON)</SelectItem>
                          <SelectItem value="responses">/v1/responses</SelectItem>
                          <SelectItem value="chat">/v1/chat/completions</SelectItem>
                          <SelectItem value="images_edits">/v1/images/edits (Multipart)</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="输出尺寸 (size)">
                      <Select
                        value={apiConfig.gptParams.size}
                        onValueChange={(v) => updateGptParams({ size: v as GptParams['size'] })}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1024x1536">1024x1536</SelectItem>
                          <SelectItem value="1024x1024">1024x1024</SelectItem>
                          <SelectItem value="1536x1024">1536x1024</SelectItem>
                          <SelectItem value="auto">auto</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="渲染质量 (quality)">
                      <Select
                        value={apiConfig.gptParams.quality}
                        onValueChange={(v) => updateGptParams({ quality: v as GptParams['quality'] })}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="high">high</SelectItem>
                          <SelectItem value="xhigh">xhigh</SelectItem>
                          <SelectItem value="max">max</SelectItem>
                          <SelectItem value="medium">medium</SelectItem>
                          <SelectItem value="low">low</SelectItem>
                          <SelectItem value="auto">auto</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field
                      label="参考还原度 (input_fidelity)"
                      hint="接口提示不支持 input_fidelity 时，请选“不发送（兼容模式）”。已有 high / low 设置会保留，需手动切换一次。"
                    >
                      <Select
                        value={apiConfig.gptParams.inputFidelity}
                        onValueChange={(v) =>
                          updateGptParams({ inputFidelity: v as GptParams['inputFidelity'] })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="omit">不发送（兼容模式）</SelectItem>
                          <SelectItem value="high">high</SelectItem>
                          <SelectItem value="low">low</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="背景模式 (background)">
                      <Select
                        value={apiConfig.gptParams.background}
                        onValueChange={(v) =>
                          updateGptParams({ background: v as GptParams['background'] })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">auto</SelectItem>
                          <SelectItem value="transparent">transparent</SelectItem>
                          <SelectItem value="opaque">opaque</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="图片格式 (output_format)">
                      <Select
                        value={apiConfig.gptParams.outputFormat}
                        onValueChange={(v) =>
                          updateGptParams({ outputFormat: v as GptParams['outputFormat'] })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="png">png</SelectItem>
                          <SelectItem value="webp">webp</SelectItem>
                          <SelectItem value="jpeg">jpeg</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  </>
                )}

                {activeProvider === 'qwen' && (
                  <>
                    <Field label="输出尺寸 (size)">
                      <Select
                        value={apiConfig.qwenParams.size}
                        onValueChange={(v) => updateQwenParams({ size: v as QwenParams['size'] })}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1024*1536">1024*1536</SelectItem>
                          <SelectItem value="928*1664">928*1664</SelectItem>
                          <SelectItem value="1328*1328">1328*1328</SelectItem>
                          <SelectItem value="1664*928">1664*928</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="提示词扩写 (prompt_extend)">
                      <div className="flex h-9 items-center justify-between rounded-xl border bg-background px-3">
                        <span className="text-xs text-muted-foreground">
                          {apiConfig.qwenParams.promptExtend ? '开启' : '关闭'}
                        </span>
                        <Switch
                          checked={apiConfig.qwenParams.promptExtend}
                          onCheckedChange={(v) => updateQwenParams({ promptExtend: v })}
                        />
                      </div>
                    </Field>
                    <Field label="反向提示词 (negative_prompt)">
                      <Input
                        value={apiConfig.qwenParams.negativePrompt}
                        onChange={(e) => updateQwenParams({ negativePrompt: e.target.value })}
                        placeholder="低分辨率，多余手指，扭曲"
                        className="bg-background text-xs"
                      />
                    </Field>
                  </>
                )}

                {activeProvider === 'doubao' && (
                  <>
                    <Field label="输出尺寸 (size)">
                      <Select
                        value={apiConfig.doubaoParams.size}
                        onValueChange={(v) =>
                          updateDoubaoParams({ size: v as DoubaoParams['size'] })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1728x2304">1728x2304</SelectItem>
                          <SelectItem value="2K">2K</SelectItem>
                          <SelectItem value="4K" disabled={doubaoSingleImage}>4K</SelectItem>
                          <SelectItem value="1440x2560">1440x2560</SelectItem>
                          <SelectItem value="2048x2048">2048x2048</SelectItem>
                          <SelectItem value="2560x1440">2560x1440</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="组图模式 (sequential)">
                      <Select
                        value={apiConfig.doubaoParams.sequentialImageGeneration}
                        onValueChange={(v) =>
                          updateDoubaoParams({
                            sequentialImageGeneration:
                              v as DoubaoParams['sequentialImageGeneration'],
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="disabled">disabled (单张)</SelectItem>
                          <SelectItem value="auto" disabled={doubaoSingleImage}>auto (组图)</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="返回格式 (response_format)">
                      <Select
                        value={apiConfig.doubaoParams.responseFormat}
                        onValueChange={(v) =>
                          updateDoubaoParams({
                            responseFormat: v as DoubaoParams['responseFormat'],
                          })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="b64_json">b64_json</SelectItem>
                          <SelectItem value="url">url</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  </>
                )}

                {activeProvider === 'comfyui' && (
                  <>
                    <Field label="三合一拼图节点 (可选)">
                      <Select
                        value={apiConfig.comfyuiParams.stitchedNodeId}
                        onValueChange={(v) => updateComfyUiParams({ stitchedNodeId: v })}
                      >
                        <SelectTrigger className="w-full text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">不绑定</SelectItem>
                          {parsedComfyNodes.imageNodes.map((n) => (
                            <SelectItem key={n.id} value={n.id} className="text-xs">
                              #{n.id} {n.title}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="最长等待时间（秒）">
                      <Input
                        type="number"
                        min={60}
                        step={60}
                        value={apiConfig.comfyuiParams.timeoutSec}
                        onChange={(e) =>
                          updateComfyUiParams({ timeoutSec: Math.max(60, Number(e.target.value) || 600) })
                        }
                        className="bg-background text-xs"
                      />
                    </Field>
                    <Field label="随机种子 (seed)">
                      <div className="flex h-9 items-center justify-between rounded-xl border bg-background px-3">
                        <span className="text-xs text-muted-foreground">
                          {apiConfig.comfyuiParams.randomizeSeed ? '每次随机种子' : '固定工作流种子'}
                        </span>
                        <Switch
                          checked={apiConfig.comfyuiParams.randomizeSeed}
                          onCheckedChange={(v) => updateComfyUiParams({ randomizeSeed: v })}
                        />
                      </div>
                    </Field>
                  </>
                )}

                {activeProvider !== 'comfyui' && (
                  <>
                    <Field label="图片传参方式">
                      <Select
                        value={apiConfig.imagePassMode}
                        onValueChange={(v) => updateApiConfig({ imagePassMode: v as ImagePassMode })}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="url">URL</SelectItem>
                          <SelectItem value="base64">Base64</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field label="附带合成拼图">
                      <div className="flex h-9 items-center justify-between rounded-xl border bg-background px-3">
                        <span className="text-xs text-muted-foreground">
                          {apiConfig.sendStitchedSheet ? '同时发送拼图' : '仅发单图序列'}
                        </span>
                        <Switch
                          checked={apiConfig.sendStitchedSheet}
                          onCheckedChange={(v) => updateApiConfig({ sendStitchedSheet: v })}
                        />
                      </div>
                    </Field>
                  </>
                )}
              </>
            )}
          </Section>

          {!android && promptSection}
        </div>

        {/* 右栏：专注展示 AI 生成结果与生成状态 */}
        <div ref={resultRef} className="min-w-0 scroll-mt-24 space-y-4 lg:col-span-5">
          <Section
            title="生成结果"
            className="@lg/section:grid-cols-1"
            actions={
              displayPreviewUrl && !isGenerating && !android ? (
                <Button variant="outline" size="sm" asChild>
                  <a href={previewUrl} download="image.png">
                    <DownloadIcon className="size-3.5" />
                    下载图片
                  </a>
                </Button>
              ) : null
            }
          >
            {!android && previewResult && !isGenerating && canCompareWholeBody(previewResult) && <Button type="button" className="min-h-11" variant="outline" onClick={() => setComparisonResult(previewResult, true)}>对比体型</Button>}
            {!android && previewResult && !isGenerating && canComparePreview && <Button className="min-h-11" variant="outline" onClick={() => setComparisonResult(previewResult)}>对比参考</Button>}
            <div className={`relative flex items-center justify-center overflow-hidden rounded-2xl bg-background p-4 ${android && !displayPreviewUrl && !isGenerating && !generationError ? "min-h-28" : "min-h-[340px] sm:min-h-[460px]"}`}>
              {isGenerating ? (
                <div className="flex flex-col items-center gap-3 text-center">
                  <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                    <LoaderCircleIcon className="size-6 animate-spin" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-semibold">正在生成角色图…</div>
                    {generatingModel && (
                      <Badge variant="secondary" className="font-mono text-[11px]">
                        {generatingModel}
                      </Badge>
                    )}
                    {generationProgress && (
                      <div className="w-56 max-w-full space-y-1.5 pt-1">
                        <div className="text-xs text-foreground/80">{generationProgress.message}</div>
                        {generationProgress.connection && <p className="text-xs text-muted-foreground">连接：{{connecting: 'WebSocket 连接中', connected: 'WebSocket 已连接', reconnecting: 'WebSocket 重连中，HTTP 保底跟踪', degraded: 'WebSocket 暂不可用，HTTP 保底跟踪'}[generationProgress.connection]}</p>}
                        {generationProgress.percent !== undefined && (
                          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary transition-all"
                              style={{ width: `${generationProgress.percent}%` }}
                            />
                          </div>
                        )}
                      </div>
                    )}
                    <p className="pt-1 text-xs text-muted-foreground">
                      切换页面不会中断当前任务
                    </p>
                  </div>
                </div>
              ) : generationError ? (
                <div className="flex max-w-md flex-col items-center gap-2 text-center">
                  <CircleAlertIcon className="size-7 text-destructive" />
                  <div className="text-sm font-semibold text-destructive">生成失败</div>
                  <p className="whitespace-pre-wrap break-all text-left text-xs leading-relaxed text-muted-foreground">
                    {generationError}
                  </p>
                  {android && <AndroidDiagnosticCopy text={generationDiagnostic} />}
                  {displayPreviewUrl && (
                    <Button variant="ghost" size="sm" onClick={() => zoomGeneratedImage(displayPreviewUrl, previewResult)}>
                      查看上一张结果
                    </Button>
                  )}
                </div>
              ) : displayPreviewUrl ? (
                <button type="button" aria-label="放大生成结果" onClick={() => zoomGeneratedImage(displayPreviewUrl, previewResult)} className="cursor-zoom-in rounded-xl focus-visible:outline-2 focus-visible:outline-ring"><img src={displayPreviewUrl} alt="生成结果" className="max-h-[480px] w-auto rounded-xl object-contain transition hover:opacity-95" /></button>
              ) : (
                <div className="flex flex-col items-center gap-2 text-center text-muted-foreground">
                  <SparklesIcon className="size-7 opacity-35" />
                  <span className="text-xs">点击「生成角色图」后在此处展示生成结果</span>
                </div>
              )}
            </div>
            {android && displayPreviewUrl && !isGenerating && <div className="flex flex-wrap items-center gap-1.5">
              {previewResult && <Button type="button" className="min-h-11" onClick={() => setReuseImage(previewResult)}>用作参考图</Button>}
              {previewResult && canCompareWholeBody(previewResult) && <Button type="button" variant="outline" className="min-h-11" onClick={() => setComparisonResult(previewResult, true)}>对比体型</Button>}
              <StudioResultActions subject={previewResult?.recipeSummary ?? '当前生成结果'}>{close => <>
                {previewResult && <Button type="button" variant="outline" onClick={() => {
                  void copyStudioPrompt(previewResult.prompt).then(() => toast.success('已复制提示词'), () => toast.error('无法写入剪贴板'))
                }}>复制提示词</Button>}
                {previewResult && <Button asChild variant="outline" className="min-h-11"><Link to="/characters" search={{ source: previewResult.id }} onClick={() => close()}>存为母版</Link></Button>}
                {previewResult && canComparePreview && <Button variant="outline" onClick={() => { close(); setComparisonResult(previewResult) }}>对比参考</Button>}
                {previewResult && isCaptionImage(previewResult.imageUrl) && <Button type="button" variant="outline" onClick={() => { close(); openCaptions(previewResult.id) }}>为结果配文</Button>}
                <AndroidSaveImage dataUrl={displayPreviewUrl} albumKey={androidAlbumKey(previewResult)} />
              </>}</StudioResultActions>
            </div>}
          </Section>
          {activeTask && <Section title="待确认任务" className="@lg/section:grid-cols-1">
            <p className="break-all text-xs">{activeTask.task ? `任务 ${activeTask.task.promptId}：刷新后查询原任务，不重复提交。` : '提交结果未知或提交前被中断，请核对后端队列；不会自动重试提交。'}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={isGenerating || !activeTask.task} onClick={() => void resumeGeneration()}>恢复跟踪</Button>
              <Button variant="outline" onClick={() => void stopTracking()}>停止跟踪（不取消后端）</Button>
            </div>
          </Section>}
        </div>
      </div>

      {android && <details className="rounded-xl border bg-card px-3">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">辅助工具</summary>
        <div className="flex flex-wrap gap-2 pb-3">
          <Button type="button" variant="outline" className="min-h-11" disabled={!hydrated} onClick={() => openCaptions()}>批量配文</Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={fillAndroidSamples}
            disabled={uploadingSlot !== null || referenceCount >= androidReferenceLimit || Boolean(recipe.portrait && recipe.costume && recipe.pose)}>填入示例</Button>
        </div>
      </details>}

      {/* 生成历史记录 */}
      {(android || historyCount > 0) && (
        <div ref={historyRef} className="min-w-0 scroll-mt-24">
        {android && androidHistoryFailed && <p role="status" className="text-sm">暂时无法读取本机生成记录。配方仍可编辑。<Button variant="ghost" onClick={() => void ensureAndroidHistory().catch(() => {})}>重新读取</Button></p>}
        <Section
          title={`生成记录 (${historyCount})`}
          bodyId={historyBodyId}
          collapsed={android && !historyOpen}
          className="grid-cols-2 @lg/section:grid-cols-3 @3xl/section:grid-cols-4"
          actions={
            <>
              {android && <Button type="button" variant="outline" size="sm" className="min-h-11"
                aria-expanded={historyOpen} aria-controls={historyBodyId} onClick={() => setHistoryOpen(open => !open)}>
                {historyOpen ? '收起记录' : '查看记录'}
              </Button>}
              {(!android || (historyOpen && historyCount > 0)) && <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" aria-label="清空生成记录">
                    <Trash2Icon className="size-3.5" />
                    清空
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>清空合成台生成记录？</AlertDialogTitle>
                    <AlertDialogDescription>将删除普通合成台的全部本机生成记录，此操作不可撤销。当前表单、合成台 2 的记录、相册和远端备份不受影响。</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="min-h-11">取消</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" className="min-h-11" onClick={clearHistory}>确认清空</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>}
            </>
          }
        >
          {android && historyOpen && !androidHistoryFailed && androidHistoryIds == null && <p role="status">正在读取本机历史…</p>}
          {android && historyOpen && androidHistoryIds != null && !historyCount && <p className="text-sm text-muted-foreground">暂无生成记录。</p>}
          {android && historyOpen && historyCount > 0 && !visibleHistory.settled && <p role="status">正在读取本页记录…</p>}
          {android && historyOpen && historyCount > 0 && visibleHistory.settled && !visibleHistory.rows && <p role="status">本页暂时无法读取，请重新打开记录。</p>}
          {android && historyOpen && visibleHistory.rows?.map((item, i) => !item && <p key={visibleIds[i]} role="status"
            ref={revealId === visibleIds[i] ? revealResultCard : undefined}>此条本机记录无法读取，其他记录不受影响。</p>)}
          {historyRows.map(({ item: h, showImage, restoreNotice, missingReferences }) => (
            <div
              key={h.id}
              ref={revealId === h.id ? revealResultCard : undefined}
              tabIndex={revealId === h.id ? -1 : undefined}
              className={`group flex scroll-mt-36 flex-col justify-between overflow-hidden rounded-2xl bg-background p-2 ${revealId === h.id ? 'ring-2 ring-primary' : ''}`}
            >
              <div className="relative aspect-3/4 overflow-hidden rounded-xl bg-muted">
                <button type="button" disabled={!showImage} aria-label={`查看生成记录：${h.recipeSummary}`} onClick={() => zoomGeneratedImage(h.imageUrl, h)} className="block h-full w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-ring">
                {showImage ? <img
                  src={h.imageUrl}
                  alt={h.recipeSummary}
                  loading={android ? 'lazy' : undefined}
                  decoding={android ? 'async' : undefined}
                  className="h-full w-full object-cover transition group-hover:scale-105"
                /> : <span className="p-3 text-xs text-muted-foreground">图片未保存在本机</span>}
                <span className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-12px)] truncate rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-white">
                  {h.model}
                </span>
                </button>
                {!android && <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    removeHistoryItem(h.id)
                  }}
                  title="删除此记录"
                  className="absolute top-1.5 right-1.5 rounded-full bg-black/65 p-1 text-white opacity-85 transition hover:bg-destructive hover:opacity-100"
                >
                  <XIcon className="size-3" />
                </button>}
              </div>

              <div className="mt-2 space-y-1.5 px-0.5">
                <div className="truncate text-xs font-medium">{h.recipeSummary}</div>
                {android ? <StudioResultActions subject={h.recipeSummary}>{close => <>
                  {showImage && <Button type="button" onClick={() => { close(); setReuseImage(h) }}>用作参考图</Button>}
                  {!h.snapshot && <p className="text-xs text-muted-foreground">旧记录仅能还原提示词</p>}
                  {restoreNotice && <p className="text-xs text-muted-foreground">{restoreNotice}</p>}
                  {!restoreNotice && missingReferences && <p className="text-xs text-muted-foreground">还原后，缺失的参考图需要重选。</p>}
                  <Button type="button" variant="outline"
                    disabled={!hydrated || isGenerating || activeTask !== null || Boolean(restoreNotice)}
                    onClick={() => close(() => handleHistoryRestore(h.id, h))}>还原表单</Button>
                  <Button type="button" variant="outline" onClick={() => {
                    void copyStudioPrompt(h.prompt).then(() => toast.success('已复制提示词'), () => toast.error('无法写入剪贴板'))
                  }}>复制提示词</Button>
                  {showImage && <>
                    <Button asChild variant="outline" className="min-h-11"><Link to="/characters" search={{ source: h.id }} onClick={() => close()}>存为母版</Link></Button>
                    {canCompareWholeBody(h) && <Button type="button" variant="outline" onClick={() => { close(); setComparisonResult(h, true) }}>对比体型</Button>}
                    {!missingReferences && <Button type="button" variant="outline" onClick={() => { close(); setComparisonResult(h) }}>对比参考</Button>}
                    {isCaptionImage(h.imageUrl) && <Button type="button" variant="outline" onClick={() => { close(); openCaptions(h.id) }}>为这张图配文</Button>}
                    <AndroidHistoryBackupButton source="studio" id={h.id} className="min-h-11 w-full"
                      readOriginal={async () => h.imageUrl} build={version => studioBackupMetadata(h, version)} />
                    <AndroidSaveImage compact dataUrl={h.imageUrl} name={`character-${h.id}.png`} albumKey={androidAlbumKey(h)} />
                  </>}
                  <div className="mt-1 grid border-t pt-2">
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button type="button" variant="ghost" className="min-h-11 text-destructive">删除此记录</Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>删除这条生成记录？</AlertDialogTitle>
                          <AlertDialogDescription>只删除这条本机历史，不影响相册、已存母版或远端备份。</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel className="min-h-11">取消</AlertDialogCancel>
                          <AlertDialogAction variant="destructive" className="min-h-11" onClick={() => { close(); removeHistoryItem(h.id) }}>确认删除</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </>}</StudioResultActions> : <>
                  {!h.snapshot && <p className="text-[11px] text-muted-foreground">旧记录仅能还原提示词</p>}
                  {restoreNotice && <p className="text-[11px] text-muted-foreground">{restoreNotice}</p>}
                  {!restoreNotice && missingReferences && <p className="text-[11px] text-muted-foreground">可还原表单，缺失参考图需从图库或附加参考图重选</p>}
                  {showImage && canCompareWholeBody(h) && <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => setComparisonResult(h, true)}>对比体型</Button>}
                  {showImage && !missingReferences && <Button variant="outline" className="min-h-11 w-full" onClick={() => setComparisonResult(h)}>对比参考</Button>}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button type="button" onClick={() => handleHistoryRestore(h.id, h)}
                      disabled={!hydrated || isGenerating || activeTask !== null || Boolean(restoreNotice)}
                      className="flex h-7 items-center justify-center rounded-lg bg-muted text-[11px] font-medium whitespace-nowrap text-foreground transition hover:bg-muted/70 disabled:opacity-50">还原表单</button>
                    <a href={h.imageUrl} download={`character-${h.id}.png`}
                      className="flex h-7 items-center justify-center rounded-lg bg-primary/10 text-[11px] font-medium whitespace-nowrap text-primary transition hover:bg-primary/20">下载</a>
                  </div>
                </>}
              </div>
            </div>
          ))}
          {android && historyOpen && historyPages > 1 && <div className="col-span-full flex items-center justify-between gap-2" aria-label="生成记录分页">
            <Button type="button" variant="outline" disabled={historyPageIndex === 0}
              onClick={() => setHistoryPage(historyPageIndex - 1)}>上一页</Button>
            <span className="text-sm">{historyPageIndex + 1} / {historyPages} 页</span>
            <Button type="button" variant="outline" disabled={historyPageIndex + 1 >= historyPages}
              onClick={() => setHistoryPage(historyPageIndex + 1)}>下一页</Button>
          </div>}
        </Section>
        </div>
      )}

      {android && <AndroidStudioGenerateDock className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <p className="min-w-0 text-xs text-muted-foreground" aria-live="polite">
            {sentReferenceCount ? `计划发送 ${sentReferenceCount} 张参考图` : "至少需要一张可发送的参考图"}
          </p>
          <div className="flex flex-wrap gap-1">
            {(displayPreviewUrl || isGenerating || generationError) && <Button type="button" variant="ghost" size="sm" className="min-h-11"
              onClick={() => resultRef.current?.scrollIntoView({ block: "start" })}>查看结果</Button>}
            {historyCount > 0 && <Button type="button" variant="ghost" size="sm" className="min-h-11" aria-controls={historyBodyId}
              onClick={openGenerationHistory}>生成记录</Button>}
          </div>
        </div>
        {activeProvider === 'gpt' ? <StudioModerationControl scope={[recipe, apiConfig]} subscribe={androidPrompt.subscribe}
          disabled={!hydrated || !!activeTask || isGenerating || uploadingSlot !== null || missingReferences.length > 0 || referencePlan?.outfitText === '' || referencePlan?.poseText === ''}
          prepare={() => prepareAndroidStudioRequest(recipe, apiConfig, androidPrompt.read())}>{generateButton}</StudioModerationControl> : generateButton}
      </AndroidStudioGenerateDock>}

      {android && historyPick && <AndroidHistoryImagePicker currentSource="studio" onClose={() => setHistoryPick(undefined)}
        onPick={(url, item) => { if (putHistoryReference(historyPick, url, item.label)) setHistoryPick(undefined) }} />}
      {android && reuseImage && <Dialog open onOpenChange={open => { if (!open) setReuseImage(undefined) }}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>用作参考图</DialogTitle>
          <div className="flex flex-wrap gap-2">
            {([['portrait', '人像'], ['costume', '服饰'], ['pose', '姿势'], ['extra', '附加图'], ['wholeBody', '形体基准']] as const)
              .map(([slot, label]) => <Button key={slot} type="button" variant="outline" onClick={() => {
                if (putHistoryReference(slot, reuseImage.imageUrl, reuseImage.recipeSummary)) setReuseImage(undefined)
              }}>{label}</Button>)}
          </div>
        </DialogContent>
      </Dialog>}
      {garmentBase && <AndroidGarmentEdit base={garmentBase} model={apiConfig.providers.gpt.model}
        quality={apiConfig.gptParams.quality} initialOutfit={referencePlan?.outfitText ?? ''}
        onSaved={(imageUrl, prompt) => addHistory({ imageUrl, prompt, provider: 'gpt', model: apiConfig.providers.gpt.model, recipeSummary: '原图局部换装' })}
        onClose={() => setGarmentBase(undefined)} />}
      <ReferenceComparisonDialog result={comparison?.result ?? null} wholeBody={comparison?.wholeBody} open={comparison !== null} onOpenChange={(open) => !open && setComparison(null)} />
      {/* 生成结果全屏放大灯箱 */}
      {android ? <AndroidImageViewer albumKey={androidAlbumKey(zoomHistoryItem)}
        imageUrl={zoomHistoryItem?.imageUrl ?? zoomImageUrl ?? ''}
        open={Boolean(zoomHistoryId || zoomImageUrl)} onOpenChange={open => { if (!open) setZoomImageUrl(null) }}
        loadStatus={zoomHistoryId && !isAndroidLocalImage(zoomHistoryItem?.imageUrl) ? (zoomHistory.settled ? '本机图片读取失败' : '正在读取图片…') : undefined}
        compactActions={Boolean(zoomHistoryItem)}
        primaryAction={zoomHistoryItem && <Button type="button" className="min-h-11" onClick={() => {
          setZoomImageUrl(null)
          setReuseImage(zoomHistoryItem)
        }}>用作参考图</Button>}
        sequence={zoomHistoryIndex >= 0 ? { index: zoomHistoryIndex, count: ordinaryIds.length, onStep: stepZoomHistory,
          onCopy: zoomHistoryItem ? () => void copyStudioPrompt(zoomHistoryItem.prompt).then(
            () => toast.success('已复制提示词'), () => toast.error('无法写入剪贴板，请从历史记录手动复制')) : undefined,
        } : undefined} />
        : <ImageViewer imageUrl={zoomImageUrl || ''} open={Boolean(zoomImageUrl)} onOpenChange={(open) => !open && setZoomImageUrl(null)} />}

      {/* 参考拼图独立弹窗（不占用主画布） */}
      {android && androidFavoritesSlot && <AndroidReferenceFavoritesDialog
        key={androidFavoritesSlot}
        slot={androidFavoritesSlot}
        current={!hydrated ? null : androidFavoritesSlot === 'extra'
          ? currentFavoriteExtra ? { slot: 'extra', item: currentFavoriteExtra } : null
          : referenceFavorite(androidFavoritesSlot, recipe)}
        canUse={hydrated && uploadingSlot === null && ((androidFavoritesSlot !== 'extra' && Boolean(recipe[androidFavoritesSlot])) || isTextSlot(androidFavoritesSlot) || referenceCount < androidReferenceLimit)}
        safeMode={safeMode}
        onClose={() => setAndroidFavoritesSlot(null)}
        onGallery={androidFavoritesSlot !== 'extra' ? () => {
          setAndroidFavoritesSlot(null)
          openAndroidGallery(androidFavoritesSlot)
        } : undefined}
        onPickExtra={androidFavoritesSlot === 'extra' ? () => {
          setAndroidFavoritesSlot(null)
          void handleNativePick()
        } : undefined}
        onSelect={(entry) => {
          if (entry.slot !== androidFavoritesSlot || !hydrated || uploadingSlot !== null) return
          if (referenceCount >= androidReferenceLimit && (entry.slot === 'extra' || !recipe[entry.slot]) && !isTextSlot(entry.slot)) return
          if (entry.slot === 'extra') {
            if (extraImages.some(item => sameFavorite({ slot: 'extra', item }, entry))) {
              toast.info('这张附加图及其设置已在当前配方中')
            } else {
              const restored = restoreExtraFavorite(entry.item, extraImages)
              addExtraImage(restored.image)
              if (restored.keptExistingPoseSource) toast.info('已保留当前附加姿势来源；可在附图中手动切换')
              if (restored.keptExistingBodySource) toast.info('同一形体属性已有参考图，已保留原来源；可在附图中手动切换')
            }
          } else if (entry.slot === 'portrait') setPortrait(entry.item)
          else if (entry.slot === 'costume') setCostume(entry.item)
          else setPose(entry.item)
          setAndroidFavoritesSlot(null)
        }}
      />}
      {android && <AndroidGalleryDialog compactManagement slot={androidGallerySlot} poseFocus={androidGallerySlot === 'pose' ? androidPoseFocus : null} onClose={() => setAndroidGallerySlot(null)} onSelect={selectAndroidGallery} />}
      <Dialog open={Boolean(stitchModalUrl)} onOpenChange={(o) => !o && setStitchModalUrl(null)}>
        <DialogContent className="max-h-[90dvh] w-[95vw] max-w-3xl overflow-y-auto p-4 sm:max-w-3xl">
          <DialogHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pr-8">
            <DialogTitle className="text-base">参考图拼合卡片</DialogTitle>
            {stitchModalUrl && (
              <Button size="sm" variant="outline" asChild>
                <a href={stitchModalUrl} download="reference-sheet.jpg">
                  <DownloadIcon className="size-3.5" />
                  下载拼图
                </a>
              </Button>
            )}
          </DialogHeader>
          {stitchModalUrl && (
            <div className="mt-2 flex items-center justify-center overflow-hidden rounded-xl bg-muted p-2">
              <img
                src={stitchModalUrl}
                alt="参考拼图"
                className="max-h-[70dvh] w-auto rounded-lg object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ComfyUI API 工作流 JSON 编辑器弹窗 */}
      <Dialog open={showComfyJsonModal} onOpenChange={setShowComfyJsonModal}>
        <DialogContent className="max-h-[90dvh] w-[95vw] max-w-3xl overflow-y-auto p-4 sm:max-w-3xl">
          <DialogHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pr-8">
            <DialogTitle className="text-base">ComfyUI API 工作流 JSON</DialogTitle>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const info = parseComfyWorkflowNodes(apiConfig.comfyuiParams.workflowJson)
                if (!info.valid) {
                  toast.error(info.error || '工作流 JSON 无效')
                  return
                }
                const detected = autoDetectComfyMappings(apiConfig.comfyuiParams.workflowJson)
                updateComfyUiParams(detected)
                toast.success(
                  `已自动重新识别节点：${info.imageNodes.length} 个图片节点、${info.promptNodes.length} 个提示词节点`
                )
              }}
            >
              自动识别节点
            </Button>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            请在 ComfyUI 设置中开启「启用开发模式选项」，点击菜单中的「导出 (API)」获取 JSON 并粘贴于下方。
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => void handleExportComfyJson(true)}>导出原始 API</Button>
          <Textarea
            value={apiConfig.comfyuiParams.workflowJson}
            onChange={(e) =>
              updateComfyUiParams({
                workflowPreset: 'custom',
                workflowJson: e.target.value,
              })
            }
            rows={18}
            className="font-mono text-xs leading-relaxed"
          />
        </DialogContent>
      </Dialog>
    </>
  )
}



function ReferenceOptions({ android, count, children }: { android: boolean; count: number; children: ReactNode }) {
  if (!android) return children
  return <details open={count > 0} className="min-w-0 rounded-lg border px-3 pb-2">
    <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">附加参考图{count > 0 && `（${count}）`}</summary>
    {children}
  </details>
}

function AndroidPromptInput({ draft, fallback, recipe, stylePreset, disabled }: {
  draft: ReturnType<typeof createAndroidPromptDraft>
  fallback: string
  recipe: RecipeState
  stylePreset: string
  disabled: boolean
}) {
  const custom = useSyncExternalStore(draft.subscribe, draft.read)
  const { text, face } = readFaceTemplateDraft(custom)
  const plan = androidReferencePlan(recipe)
  const hasExtras = Boolean(recipe.extraImages?.length)
  const supplementalOnly = (stylePreset === 'clean_cel_anime' && plan.imageCount > 0) || plan.useBodyForm || Boolean(recipe.wholeBodyReferenceId || recipe.pose) || hasExtras || plan.outfitText !== null || plan.poseText !== null
  const applied = androidReferenceSummary(recipe, plan)
  return <>
    {supplementalOnly && <p className="text-xs text-muted-foreground">这里编辑补充创作要求。下方是按当前表单重新组装的完整提示词。已选姿势时，动作、镜头和构图以姿势槽为准。{plan.backToFront && '背面补正面已启用，固定正面全身取景。'}{plan.wholeBody ? '可确认的形体以整图体型基准为准；全身取景所需的缺失部位按自然比例补足。' : plan.useBodyForm && '身材以基础形体和明确勾选的附图局部覆盖为准。'}</p>}
    <AndroidFaceTemplates key={face?.join(',') ?? 'none'} applied={face} portraitSelected={plan.portrait !== null}
      needsReference={plan.imageCount === 0} disabled={disabled} onApply={next => draft.set(writeFaceTemplateDraft(readFaceTemplateDraft(draft.read()).text, next))} />
    <Textarea
    aria-label={supplementalOnly ? "补充创作要求" : "提示词"}
    placeholder={supplementalOnly ? "例如：靠窗柔光、简洁背景。下方可查看实际提交的完整提示词。" : undefined}
    value={text ?? (supplementalOnly ? '' : fallback)}
    onChange={event => draft.set(writeFaceTemplateDraft(event.currentTarget.value, face))}
    disabled={disabled}
    rows={12}
    style={{ fieldSizing: 'fixed' }}
    className="bg-background font-mono text-xs leading-relaxed"
  />
  {(supplementalOnly || face !== null) && <details open={hasExtras} className="min-w-0 rounded-lg border p-2">
    <summary className="cursor-pointer text-xs font-medium">查看实际提交的完整提示词</summary>
    {applied.length > 0 && <p className="mt-2 break-words text-xs text-muted-foreground"><strong>本次实际采用：</strong>{applied.join("｜")}</p>}
    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs">{buildAndroidStudioPrompt(recipe, stylePreset, custom, plan)}</pre>
  </details>}
  </>
}

async function reduceCaptionImage(url: string, edge: number): Promise<string> {
  const image = new Image()
  image.src = url
  await image.decode()
  const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(scale * image.naturalWidth))
  canvas.height = Math.max(1, Math.round(scale * image.naturalHeight))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法读取图片')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.83)
}
