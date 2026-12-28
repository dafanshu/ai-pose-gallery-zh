import { androidDiagnosticSummary, androidGenerationError } from '@/lib/androidGenerationDiagnostics'
import { HISTORY_READ_BATCH, historySummary, readAndroidHistoryIndex, readAndroidHistoryPage, readAndroidHistorySummaries, readLegacyAndroidHistory, writeAndroidHistoryIndex, type AndroidHistorySummary } from '@/lib/androidHistoryRecords'
import { remoteBackupEntries, startRemoteBackupWorker, wakeRemoteBackups } from '@/lib/androidRemoteBackup'
import { studioBackupMetadata } from '@/lib/remoteBackupMetadata'
import { referenceFavoritesKey, type ReferenceFavorite } from '@/lib/androidReferenceFavorites'
import { androidReferencePlan, selectExtraPose } from '@/lib/androidReferencePlan'
import { defaultBodyProfile, normalizeBodyProfile, selectLocalBodySource, type BodyPreset, type BodyProfile, type LocalBodyField } from '@/lib/bodyProfile'
import { createAndroidPromptDraft } from '@/lib/androidPromptDraft'
import { ANDROID_BACKUP_HISTORY_LIMIT, ANDROID_BACKUP_MAX_BYTES, ANDROID_FAVORITE_SLOTS, androidBackupPreferences, restoreAndroidPreferences, validateAndroidDraftSettings, type AndroidBackup, type AndroidDraftSettings } from '@/lib/androidBackup'
import { androidFormConfig, androidStudio, getAndroidProvider, isAndroidStudio } from '@/lib/androidStudio'
import { connectHarnessKeyMemory, noteHarnessKeyEdit, rememberHarnessKeys } from '@/lib/harnessKeyMemory'
import { storageKey, persistedValue } from '@/lib/runtime'
import { DEFAULT_API_CONFIG, mergeStoredConfig, shouldEnableProxyByDefault } from './apiConfig'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { toast } from '@/lib/notifications'
import { isNsfwCostume, isNsfwPose } from '@/api/gallery'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useComfyConnection, type ComfyConnectionState } from './useComfyConnection'
import { idbRead, idbWrite, idbWriteMany } from '@/lib/idbStorage'
import { parseParameterWorkflow, workflowIdentity } from '@/lib/comfyWorkflowParameters'
import { durableImage, prepareHistoryRestore, restoreGenerationConfig, snapshotGeneration } from '@/lib/generationSnapshot'
import { EXTRA_REFERENCE_RULE_MAX, recipeBackup } from '@/lib/recipeImages'
import { randomSlot, type RandomScope, type ReferencePools, type ReferenceSlot } from '@/lib/randomRecipe'
import {
  prepareAndroidStudioRequest,
  buildRecipePrompt,
  generateCharacterImage,
  resumeComfyTask,
  ComfyTaskError,
  ComfySubmissionRejectedError,
  type ComfyTaskHandle,
  type GenerationProgress,
  stitchRecipeCanvas,
} from '@/services/aiGenerator'
import type {
  ApiConfig,
  ComfyUiParams,
  CostumeItem,
  DoubaoParams,
  ExtraReferenceImage,
  GeminiParams,
  GenerationHistoryItem,
  GenerationSnapshot,
  GptParams,
  ImageProviderId,
  PortraitItem,
  PoseItem,
  ProviderEndpointConfig,
  QwenParams,
  RecipeState,
} from '@/types/gallery'

const CFG_KEY = storageKey('pose_atlas_api_config_v3')
const ANDROID_DRAFT_SETTINGS_KEY = storageKey('pose_atlas_android_draft_settings_v1')
const RECIPE_KEY = storageKey('pose_atlas_recipe_v3')
const PROMPT_KEY = storageKey('pose_atlas_custom_prompt_v1')
const HISTORY_KEY = storageKey('pose_atlas_history_v3')
const TASK_KEY = storageKey('pose_atlas_active_task_v1')
type ActiveTask = { task?: ComfyTaskHandle; prompt: string; summary: string; unknown?: boolean; snapshot?: GenerationSnapshot }
const SAFE_MODE_KEY = storageKey('pose_atlas_safe_mode_v1')

interface StudioContextValue {
  comfyConnection: ComfyConnectionState
  checkComfyConnection: (manual?: boolean) => Promise<void>
  setComfyConnectionVisible: (visible: boolean) => void
  hydrated: boolean
  activeTask: ActiveTask | null
  resumeGeneration: () => Promise<void>
  stopTracking: () => Promise<void>
  recipe: RecipeState
  apiConfig: ApiConfig
  history: GenerationHistoryItem[]
  androidHistoryIds: readonly string[] | null
  androidHistoryFailed: boolean
  ensureAndroidHistory: () => Promise<readonly string[]>
  loadHistoryPage: (ids: readonly string[]) => Promise<(GenerationHistoryItem | undefined)[]>
  loadHistorySummaries: (ids: readonly string[]) => Promise<(AndroidHistorySummary | undefined)[]>
  loadHistoryItem: (id: string) => Promise<GenerationHistoryItem | undefined>
  exportHistory: () => Promise<GenerationHistoryItem[]>
  safeMode: boolean
  toggleSafeMode: () => void
  requestUnlockNsfw: (onUnlocked?: () => void) => void
  poseDepthMode: boolean
  setPoseDepthMode: (val: boolean) => void
  toggleRecipePoseDepth: () => void
  // 全局持久化的合成台状态（切换页面不丢失、不断开请求）
  customPrompt: string | null
  androidPrompt: ReturnType<typeof createAndroidPromptDraft>
  setBodyProfile: (profile: BodyProfile) => void
  bodyPresets: BodyPreset[]
  setBodyPresets: (presets: BodyPreset[]) => void
  setCustomPrompt: (val: string | null) => void
  previewUrl: string
  setPreviewUrl: (url: string) => void
  isGenerating: boolean
  generatingModel: string
  generationProgress: GenerationProgress | null
  generationError: string
  generationDiagnostic: string
  startGeneration: (overridePrompt?: string) => Promise<void>
  refreshStitchPreview: () => Promise<void>
  setPortrait: (item: PortraitItem | null) => void
  setOutfitMode: (mode: NonNullable<RecipeState['outfitMode']>) => void
  setOutfitStyle: (text: string) => void
  setPoseMode: (mode: NonNullable<RecipeState['poseMode']>) => void
  setPoseDescription: (text: string) => void
  setPoseBackToFront: (enabled: boolean) => void
  setCostume: (item: CostumeItem | null) => void
  setPose: (item: PoseItem | null) => void
  togglePortrait: (item: PortraitItem) => void
  toggleCostume: (item: CostumeItem) => void
  togglePose: (item: PoseItem) => void
  addExtraImage: (item: Omit<ExtraReferenceImage, 'id'>, asWholeBody?: boolean) => void
  removeExtraImage: (id: string) => void
  updateExtraImageName: (id: string, name: string) => void
  updateExtraImageCrop: (id: string, cropUrl?: string) => void
  updateExtraImageRule: (id: string, key: 'useFeatures' | 'excludeFeatures', value: string) => void
  updateExtraPoseSource: (id: string, selected: boolean) => void
  setWholeBodyReference: (id?: string) => void
  updateExtraBodySource: (id: string, field: LocalBodyField, selected: boolean) => void
  setWorkflowImage: (nodeId: string, image: ExtraReferenceImage | null, identity: string) => void
  clearRecipe: () => void
  randomizeRecipe: (pools: { portraits?: PortraitItem[]; costumes?: CostumeItem[]; poses?: PoseItem[] }) => void
  randomizeSlot: (slot: ReferenceSlot, scope: RandomScope, pools: ReferencePools, expectedId?: string | null) => void
  updateApiConfig: (patch: Partial<ApiConfig>) => void
  updateProviderConfig: (provider: ImageProviderId, patch: Partial<ProviderEndpointConfig>) => void
  updateGptParams: (patch: Partial<GptParams>) => void
  updateGeminiParams: (patch: Partial<GeminiParams>) => void
  updateQwenParams: (patch: Partial<QwenParams>) => void
  updateDoubaoParams: (patch: Partial<DoubaoParams>) => void
  updateComfyUiParams: (patch: Partial<ComfyUiParams>) => void
  addHistory: (item: Omit<GenerationHistoryItem, 'id' | 'createdAt'>) => Promise<void>
  deleteHistoryItem: (id: string) => Promise<void>
  removeHistoryItem: (id: string) => void
  restoreHistoryForm: (id: string, loaded?: GenerationHistoryItem) => Promise<'full' | 'prompt-only'>
  captureFormEdit: () => () => boolean
  importBackup: (recipe: RecipeState, history: GenerationHistoryItem[]) => Promise<void>
  importAndroidBackup: (backup: AndroidBackup) => Promise<void>
  clearHistory: () => void
}

const StudioContext = createContext<StudioContextValue | null>(null)

export function StudioProvider({ children }: { children: ReactNode }) {
  const [recipe, setRecipe] = useState<RecipeState>(() => {
    try {
      const raw = localStorage.getItem(RECIPE_KEY)
      if (!raw) return { portrait: null, costume: null, pose: null, extraImages: [], ...(isAndroidStudio() && { bodyProfile: defaultBodyProfile(true) }) }
      const parsed = JSON.parse(raw)
      return {
        bodyProfile: normalizeBodyProfile(parsed.bodyProfile),
        wholeBodyReferenceId: typeof parsed.wholeBodyReferenceId === 'string' ? parsed.wholeBodyReferenceId : undefined,
        portrait: parsed.portrait ?? null,
        costume: parsed.costume ?? null,
        outfitMode: parsed.outfitMode === 'style-only' ? 'style-only' : undefined,
        outfitStyle: typeof parsed.outfitStyle === 'string' ? parsed.outfitStyle.slice(0, 1000) : undefined,
        poseMode: parsed.poseMode === 'text-only' ? 'text-only' : undefined,
        poseDescription: typeof parsed.poseDescription === 'string' ? parsed.poseDescription.slice(0, 1000) : undefined,
        poseBackToFrontReferenceId: typeof parsed.poseBackToFrontReferenceId === 'string' ? parsed.poseBackToFrontReferenceId : undefined,
        pose: parsed.pose ?? null,
        extraImages: Array.isArray(parsed.extraImages) ? parsed.extraImages : [],
      }
    } catch {
      return { portrait: null, costume: null, pose: null, extraImages: [] }
    }
  })

  const [bodyPresets, setBodyPresets] = useState<BodyPreset[]>([])
  const setBodyProfile = (profile: BodyProfile) => setRecipe(current => ({ ...current, bodyProfile: profile }))

  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => {
    try {
      const raw = localStorage.getItem(CFG_KEY)
      const config = raw ? mergeStoredConfig(JSON.parse(raw)) : DEFAULT_API_CONFIG
      return isAndroidStudio() ? androidFormConfig(raw ? config : { ...config, activeProvider: 'gpt' }) : config
    } catch {
      return isAndroidStudio() ? androidFormConfig({ ...DEFAULT_API_CONFIG, activeProvider: 'gpt' }) : DEFAULT_API_CONFIG
    }
  })

  const memoryKeysReady = useRef(false)
  useEffect(() => connectHarnessKeyMemory(keys => {
    memoryKeysReady.current = true
    setApiConfig(previous => ({ ...previous, providers: Object.fromEntries(
      Object.entries(previous.providers).map(([id, value]) => [id, { ...value, apiKey: keys[id] || '' }])
    ) as ApiConfig['providers'] }))
  }), [])
  useEffect(() => {
    if (memoryKeysReady.current) rememberHarnessKeys(apiConfig)
  }, [apiConfig])

  const [history, setHistory] = useState<GenerationHistoryItem[]>(() => {
    if (isAndroidStudio()) return []
    try {
      const raw = localStorage.getItem(HISTORY_KEY)
      return raw ? JSON.parse(raw) : []
    } catch {
      return []
    }
  })

  const [comfyConnectionVisible, setComfyConnectionVisible] = useState(false)
  const { comfyConnection, checkComfyConnection } = useComfyConnection(apiConfig.providers.comfyui.baseUrl, apiConfig.providers.comfyui.apiKey, comfyConnectionVisible && apiConfig.activeProvider === 'comfyui')

  const [safeMode, setSafeMode] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(SAFE_MODE_KEY)
      return raw === null ? true : raw !== 'false'
    } catch {
      return true
    }
  })
  const [ageGateOpen, setAgeGateOpen] = useState(false)
  const pendingUnlockCbRef = useRef<(() => void) | null>(null)
  const [poseDepthMode, setPoseDepthModeState] = useState<boolean>(() => Boolean(recipe.pose?.useDepth))
  const randomContext = useRef({ recipe, safeMode, poseDepthMode })
  useEffect(() => { randomContext.current = { recipe, safeMode, poseDepthMode } }, [recipe, safeMode, poseDepthMode])

  // 提升到根部 Provider 的生成状态，路由切换不会卸载或中断
  const [androidPrompt] = useState(createAndroidPromptDraft)
  const [customPrompt, setSharedPrompt] = useState<string | null>(() => {
    try { return localStorage.getItem(PROMPT_KEY) } catch { return null }
  })
  const setCustomPrompt = (value: string | null) => {
    if (isAndroidStudio()) androidPrompt.set(value)
    else setSharedPrompt(value)
  }
  useEffect(() => {
    if (isAndroidStudio()) return
    try {
      if (customPrompt === null) localStorage.removeItem(PROMPT_KEY)
      else localStorage.setItem(PROMPT_KEY, persistedValue(customPrompt))
    } catch { /* No large IndexedDB recipe writes on prompt edits. */ }
  }, [customPrompt])
  const [previewUrl, setPreviewUrl] = useState<string>(() => {
    if (isAndroidStudio()) return ''
    try {
      const raw = localStorage.getItem(HISTORY_KEY)
      const list = raw ? JSON.parse(raw) : []
      return list[0]?.imageUrl || ''
    } catch {
      return ''
    }
  })
  const [isGenerating, setIsGenerating] = useState(false)
  const [generatingModel, setGeneratingModel] = useState('')
  const [generationProgress, setGenerationProgress] = useState<GenerationProgress | null>(null)
  const [generationError, setGenerationError] = useState('')
  const [generationDiagnostic, setGenerationDiagnostic] = useState('')
  const isGeneratingRef = useRef(false)
  const [activeTask, setActiveTask] = useState<ActiveTask | null>(null)
  const activeTaskRef = useRef<ActiveTask | null>(null)
  const trackingRef = useRef<AbortController | null>(null)
  const historyRef = useRef(history)
  const [androidHistoryIds, setAndroidHistoryIds] = useState<readonly string[] | null>(null)
  const [androidHistoryFailed, setAndroidHistoryFailed] = useState(false)
  const historyCatalog = useRef<{ ids: readonly string[]; legacy?: Map<string, GenerationHistoryItem> }>(undefined)
  const indexRead = useRef<Promise<string[] | undefined>>(undefined)
  const catalogRead = useRef<Promise<readonly string[]>>(undefined)
  const publishCatalog = useCallback((ids: readonly string[], legacy?: Map<string, GenerationHistoryItem>) => {
    historyCatalog.current = { ids, legacy }
    setAndroidHistoryIds(ids)
    setAndroidHistoryFailed(false)
  }, [])
  const getIndex = useCallback(() => {
    if (!indexRead.current) {
      indexRead.current = readAndroidHistoryIndex(HISTORY_KEY).catch(error => {
        indexRead.current = undefined
        setAndroidHistoryFailed(true)
        throw error
      })
    }
    return indexRead.current
  }, [])
  const ensureAndroidHistory = useCallback(() => {
    if (historyCatalog.current) return Promise.resolve(historyCatalog.current.ids)
    if (!catalogRead.current) {
      catalogRead.current = (async () => {
        const index = await getIndex()
        if (historyCatalog.current) return historyCatalog.current.ids
        if (index !== undefined) { publishCatalog(index); return index }
        const rows = await readLegacyAndroidHistory(HISTORY_KEY)
        const legacy = new Map(rows.map(row => [row.id, row]))
        const ids = [...legacy.keys()]
        publishCatalog(ids, legacy)
        return ids
      })().catch(error => {
        setAndroidHistoryFailed(true)
        throw error
      }).finally(() => { catalogRead.current = undefined })
    }
    return catalogRead.current
  }, [getIndex, publishCatalog])
  useEffect(() => {
    if (!isAndroidStudio()) return
    let active = true
    void getIndex().then(ids => {
      if (active && ids !== undefined && !historyCatalog.current) publishCatalog(ids)
    }, () => {})
    return () => { active = false }
  }, [getIndex, publishCatalog])
  const loadHistoryPage = useCallback(async (ids: readonly string[]) => {
    if (!isAndroidStudio()) return ids.map(id => historyRef.current.find(row => row.id === id))
    await ensureAndroidHistory()
    const legacy = historyCatalog.current?.legacy
    return legacy ? ids.map(id => legacy.get(id)) : readAndroidHistoryPage(ids, HISTORY_KEY)
  }, [ensureAndroidHistory])
  const loadHistorySummaries = useCallback(async (ids: readonly string[]) => {
    await ensureAndroidHistory()
    const legacy = historyCatalog.current?.legacy
    return legacy ? ids.map(id => { const row = legacy.get(id); return row && historySummary(row) }) : readAndroidHistorySummaries(ids, HISTORY_KEY)
  }, [ensureAndroidHistory])
  const loadHistoryItem = useCallback(async (id: string) => (await loadHistoryPage([id]))[0], [loadHistoryPage])
  const exportHistory = useCallback(async () => {
    if (!isAndroidStudio()) return historyRef.current
    const ids = await ensureAndroidHistory()
    if (ids.length > ANDROID_BACKUP_HISTORY_LIMIT) throw new Error('当前本机备份格式最多支持 30 条历史；未导出或删除任何记录')
    const rows: GenerationHistoryItem[] = []
    let size = 0
    const images = new Set<string>()
    for (let offset = 0; offset < ids.length; offset += HISTORY_READ_BATCH) {
      const batch = await loadHistoryPage(ids.slice(offset, offset + HISTORY_READ_BATCH))
      for (const row of batch) {
        if (!row) throw new Error('历史中有记录无法读取，未生成不完整的备份文件')
        const count = (value: unknown): void => {
          if (typeof value === 'string' && value.startsWith('data:image/') && !images.has(value)) {
            images.add(value)
            size += value.length
          } else if (value && typeof value === 'object') Object.values(value).forEach(count)
        }
        count(row)
        if (size > ANDROID_BACKUP_MAX_BYTES) throw new Error('完整备份超过 50 MiB，未生成备份文件')
        rows.push(row)
      }
    }
    if (historyCatalog.current?.ids !== ids) throw new Error('历史在导出时发生变化，请重新导出')
    return rows
  }, [ensureAndroidHistory, loadHistoryPage])
  const importingRef = useRef(false)
  const historyWrites = useRef<Promise<void>>(Promise.resolve())
  const draftWrites = useRef<Promise<void>>(Promise.resolve())
  const formEpoch = useRef(0)
  const captureFormEdit = useCallback(() => {
    const epoch = formEpoch.current
    return () => epoch === formEpoch.current
  }, [])
  const [idbHydrated, setIdbHydrated] = useState(false)

  // 从 IndexedDB 异步恢复大容量历史记录与含附图的配方
  useEffect(() => {
    let active = true
    Promise.all([
      idbRead<RecipeState>(RECIPE_KEY),
      isAndroidStudio() ? undefined : idbRead<GenerationHistoryItem[]>(HISTORY_KEY),
      isAndroidStudio() ? undefined : idbRead<ActiveTask | null>(TASK_KEY),
      isAndroidStudio() ? idbRead<AndroidDraftSettings>(ANDROID_DRAFT_SETTINGS_KEY) : undefined,
    ]).then(([savedRecipe, savedHistory, savedTask, savedDraft]) => {
      if (!active) return
      if (savedRecipe) {
        if (savedRecipe.pose?.useDepth !== undefined) {
          setPoseDepthModeState(Boolean(savedRecipe.pose.useDepth))
        }
        setRecipe({
          bodyProfile: normalizeBodyProfile(savedRecipe.bodyProfile),
          wholeBodyReferenceId: typeof savedRecipe.wholeBodyReferenceId === 'string' ? savedRecipe.wholeBodyReferenceId : undefined,
          portrait: savedRecipe.portrait ?? null,
          costume: savedRecipe.costume ?? null,
          outfitMode: savedRecipe.outfitMode === 'style-only' ? 'style-only' : undefined,
          outfitStyle: typeof savedRecipe.outfitStyle === 'string' ? savedRecipe.outfitStyle.slice(0, 1000) : undefined,
          poseMode: savedRecipe.poseMode === 'text-only' ? 'text-only' : undefined,
          poseDescription: typeof savedRecipe.poseDescription === 'string' ? savedRecipe.poseDescription.slice(0, 1000) : undefined,
          poseBackToFrontReferenceId: typeof savedRecipe.poseBackToFrontReferenceId === 'string' ? savedRecipe.poseBackToFrontReferenceId : undefined,
          pose: savedRecipe.pose ?? null,
          workflowImages: savedRecipe.workflowImages ?? {},
          workflowImagesIdentity: savedRecipe.workflowImagesIdentity,
          extraImages: Array.isArray(savedRecipe.extraImages) ? savedRecipe.extraImages : [],
        })
      }
      if (Array.isArray(savedHistory)) {
        historyRef.current = savedHistory
        setHistory(savedHistory)
        setPreviewUrl((prev) => prev || savedHistory[0]?.imageUrl || '')
      }
      if (savedDraft) {
        const { customPrompt, preferences, poseDepthMode, bodyPresets } = validateAndroidDraftSettings(savedDraft)
        androidPrompt.set(customPrompt)
        setBodyPresets(bodyPresets ?? [])
        setApiConfig(current => restoreAndroidPreferences(current, preferences))
        setPoseDepthModeState(poseDepthMode)
      }
      activeTaskRef.current = isAndroidStudio() ? null : savedTask || null
      setActiveTask(activeTaskRef.current)
      setIdbHydrated(true)
    }).catch(() => { if (active) toast.error('无法读取浏览器存储，已暂停生成以保护待确认任务；请恢复存储后刷新') })
    return () => {
      active = false
    }
  }, [androidPrompt])

  useEffect(() => {
    if (!idbHydrated || importingRef.current) return
    // Keep recipe edits and a later restore in order even if IndexedDB is slow.
    const write = draftWrites.current.catch(() => {}).then(() => idbWrite(RECIPE_KEY, recipe))
    draftWrites.current = write
    void write.catch(() => toast.error('配方保存失败，请检查浏览器存储空间'))
    try {
      // 上传图片和附图完整保存在 IndexedDB，轻量备份不包含它们。
      localStorage.setItem(
        RECIPE_KEY,
        JSON.stringify(persistedValue(recipeBackup(recipe)))
      )
    } catch {}
  }, [recipe, idbHydrated])

  const saveAndroidDraft = useEffectEvent(() => {
    if (importingRef.current) return
    const settings: AndroidDraftSettings = { customPrompt: androidPrompt.read(), preferences: androidBackupPreferences(apiConfig), poseDepthMode, bodyPresets }
    const write = draftWrites.current.catch(() => {}).then(() => idbWrite(ANDROID_DRAFT_SETTINGS_KEY, settings))
    draftWrites.current = write
    void write.catch(() => toast.error('生成设置保存失败，请检查存储空间'))
  })
  useEffect(() => {
    if (idbHydrated && isAndroidStudio()) saveAndroidDraft()
  }, [apiConfig, poseDepthMode, bodyPresets, idbHydrated])
  useEffect(() => {
    if (!idbHydrated || !isAndroidStudio()) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      if (timer === undefined) return
      clearTimeout(timer)
      // A restore owns the write queue until its atomic replacement finishes.
      // If it fails, don't discard the still-current typed draft.
      if (importingRef.current) {
        timer = setTimeout(flush, 350)
        return
      }
      timer = undefined
      saveAndroidDraft()
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush() }
    const unsubscribe = androidPrompt.subscribe(() => {
      if (importingRef.current) return
      clearTimeout(timer)
      timer = setTimeout(flush, 350)
    })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    return () => {
      unsubscribe()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
    }
  }, [androidPrompt, idbHydrated])

  useEffect(() => {
    if (isAndroidStudio()) return
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(persistedValue(apiConfig)))
    } catch {}
  }, [apiConfig])

  useEffect(() => {
    try {
      localStorage.setItem(SAFE_MODE_KEY, String(safeMode))
    } catch {}
  }, [safeMode])

  const requestUnlockNsfw = (onUnlocked?: () => void) => {
    if (!safeMode) {
      onUnlocked?.()
      return
    }
    pendingUnlockCbRef.current = onUnlocked || null
    setAgeGateOpen(true)
  }

  const confirmUnlockNsfw = () => {
    setSafeMode(false)
    setAgeGateOpen(false)
    toast.success('已解锁 18+ 完整图库模式')
    const cb = pendingUnlockCbRef.current
    pendingUnlockCbRef.current = null
    cb?.()
  }

  const toggleSafeMode = () => {
    if (safeMode) {
      requestUnlockNsfw()
    } else {
      setSafeMode(true)
      toast.success('已开启安全模式（已隐藏 18+ 敏感分类）')
    }
  }

  const setPortrait = (portrait: PortraitItem | null) => setRecipe((r) => ({ ...r, portrait }))
  const setOutfitMode = (outfitMode: NonNullable<RecipeState['outfitMode']>) => setRecipe(r => ({ ...r, outfitMode }))
  const setOutfitStyle = (outfitStyle: string) => setRecipe(r => ({ ...r, outfitStyle: outfitStyle.slice(0, 1000) }))
  const setCostume = (costume: CostumeItem | null) => setRecipe(r => ({ ...r, costume, outfitStyle: undefined }))
  const setPoseMode = (poseMode: NonNullable<RecipeState['poseMode']>) => setRecipe(r => ({ ...r, poseMode }))
  const setPoseDescription = (poseDescription: string) => setRecipe(r => ({ ...r, poseDescription: poseDescription.slice(0, 1000) }))
  const setPoseBackToFront = (enabled: boolean) => setRecipe(r => ({
    ...r,
    poseBackToFrontReferenceId: enabled && r.poseMode === 'text-only'
      && r.extraImages?.some(image => image.id === r.wholeBodyReferenceId)
      ? r.wholeBodyReferenceId : undefined,
  }))
  const setPose = (pose: PoseItem | null) => setRecipe(r => ({ ...r, pose, poseDescription: undefined }))

  const setPoseDepthMode = (val: boolean) => {
    setPoseDepthModeState(val)
    setRecipe((r) => {
      if (!r.pose || r.pose.source === 'upload' || Boolean(r.pose.useDepth) === val) return r
      return { ...r, pose: { ...r.pose, useDepth: val }, poseDescription: undefined }
    })
  }

  const toggleRecipePoseDepth = () => {
    const next = !(recipe.pose?.useDepth ?? poseDepthMode)
    setPoseDepthMode(next)
    toast.success(next ? '已切换姿势图为：深度图 (Depth)' : '已切换姿势图为：素体白模')
  }

  const togglePortrait = (item: PortraitItem) => {
    const remove = recipe.portrait?.id === item.id
    setRecipe((r) => ({ ...r, portrait: remove ? null : item }))
    toast.success(remove ? '已移除人像' : `已选人像：${item.发型名称}`)
  }
  const toggleCostume = (item: CostumeItem) => {
    const remove = recipe.costume?.id === item.id && (recipe.costume.selectedView || 'front') === (item.selectedView || 'front')
    setRecipe((r) => ({ ...r, costume: remove ? null : item, outfitStyle: undefined }))
    toast.success(remove ? '已移除服装' : `已选服装：${item.服装名称}`)
  }
  const togglePose = (item: PoseItem) => {
    const useDepth = item.source === 'upload' ? false : (item.useDepth ?? poseDepthMode)
    const remove = recipe.pose?.id === item.id && Boolean(recipe.pose?.useDepth) === useDepth
    setRecipe((r) => ({ ...r, pose: remove ? null : { ...item, useDepth }, poseDescription: undefined }))
    toast.success(remove ? '已移除姿势' : `已选姿势：${item.姿势名称}（${item.角度}${useDepth ? ' · 深度图' : ''}）`)
  }

  const addExtraImage = (item: Omit<ExtraReferenceImage, 'id'>, asWholeBody = false) => {
    const newImg: ExtraReferenceImage = {
      ...item,
      id: crypto.randomUUID(),
      name: item.name || '附加参考',
    }
    setRecipe((r) => ({
      ...r,
      extraImages: [...(r.extraImages || []), newImg],
      ...(asWholeBody ? { wholeBodyReferenceId: newImg.id, poseBackToFrontReferenceId: undefined } : {}),
    }))
    toast.success('已添加附加参考图')
  }

  const removeExtraImage = (id: string) => {
    setRecipe((r) => ({
      ...r,
      extraImages: (r.extraImages || []).filter((x) => x.id !== id),
      ...(r.wholeBodyReferenceId === id && { wholeBodyReferenceId: undefined, poseBackToFrontReferenceId: undefined }),
    }))
  }

  const updateExtraImageName = (id: string, name: string) => {
    setRecipe((r) => ({
      ...r,
      extraImages: (r.extraImages || []).map((x) => (x.id === id ? { ...x, name } : x)),
    }))
  }

  const updateExtraImageCrop = (id: string, cropUrl?: string) => {
    setRecipe(recipe => ({ ...recipe, extraImages: recipe.extraImages?.map(item => item.id === id ? { ...item, cropUrl } : item) }))
  }

  const updateExtraImageRule = (id: string, key: 'useFeatures' | 'excludeFeatures', value: string) => {
    setRecipe(current => ({ ...current, extraImages: current.extraImages?.map(item => item.id === id ? { ...item, [key]: value.slice(0, EXTRA_REFERENCE_RULE_MAX) } : item) }))
  }

  const setWholeBodyReference = (id?: string) => {
    setRecipe(current => id === undefined || current.extraImages?.some(image => image.id === id)
      ? { ...current, wholeBodyReferenceId: id, ...(id !== current.wholeBodyReferenceId && { poseBackToFrontReferenceId: undefined }) } : current)
  }

  const updateExtraPoseSource = (id: string, selected: boolean) => {
    setRecipe(current => ({ ...current, extraImages: selectExtraPose(current.extraImages ?? [], id, selected) }))
  }

  const updateExtraBodySource = (id: string, field: LocalBodyField, selected: boolean) => {
    setRecipe(current => ({ ...current, extraImages: selectLocalBodySource(current.extraImages ?? [], id, field, selected) }))
  }

  const setWorkflowImage = (nodeId: string, image: ExtraReferenceImage | null, identity: string) => {
    if (identity !== workflowIdentity(apiConfig.comfyuiParams.workflowJson)) return
    setRecipe((r) => {
      const workflowImages = r.workflowImagesIdentity === identity ? { ...r.workflowImages } : {}
      if (image) workflowImages[nodeId] = image
      else delete workflowImages[nodeId]
      return { ...r, workflowImages, workflowImagesIdentity: identity }
    })
  }

  const activeComfyParams = apiConfig.comfyuiParams
  useEffect(() => {
    if (!idbHydrated) return
    const cp = activeComfyParams
    const identity = workflowIdentity(cp.workflowJson)
    const workflow = parseParameterWorkflow(cp.workflowJson)
    const mapped = [cp.portraitNodeId, cp.costumeNodeId, cp.poseNodeId, cp.stitchedNodeId]
    const ids = new Set(Object.entries(workflow || {}).filter(([id, node]) => !mapped.includes(id) && typeof node.inputs.image === 'string').map(([id]) => id))
    // IndexedDB 恢复与工作流变更同步时清理失效映射。
    // oxlint-disable-next-line react/set-state-in-effect
    setRecipe((r) => {
      const entries = Object.entries(r.workflowImages || {})
      const kept = r.workflowImagesIdentity === identity ? entries.filter(([id]) => ids.has(id)) : []
      if (entries.length === kept.length && r.workflowImagesIdentity === identity) return r
      return { ...r, workflowImages: Object.fromEntries(kept), workflowImagesIdentity: identity }
    })
  }, [activeComfyParams, idbHydrated])

  const clearRecipe = () => {
    setRecipe(current => ({ portrait: null, costume: null, pose: null, extraImages: [], bodyProfile: current.bodyProfile }))
    toast.success('已清空配方')
  }

  const randomizeRecipe = (pools: { portraits?: PortraitItem[]; costumes?: CostumeItem[]; poses?: PoseItem[] }) => {
    const posePool = safeMode ? (pools.poses || []).filter((p) => !isNsfwPose(p)) : pools.poses || []
    const costumePool = (pools.costumes || []).filter((c) => !c.source && c.一级分类 !== '二次元' && (!safeMode || !isNsfwCostume(c)))
    const portraitPool = pools.portraits || []

    setRecipe((prev) => ({
      ...prev,
      portrait: portraitPool.length
        ? portraitPool[Math.floor(Math.random() * portraitPool.length)]
        : prev.portrait,
      ...(costumePool.length && { outfitStyle: undefined }),
      ...(posePool.length && { poseDescription: undefined }),
      costume: costumePool.length
        ? costumePool[Math.floor(Math.random() * costumePool.length)]
        : prev.costume,
      pose: posePool.length
        ? { ...posePool[Math.floor(Math.random() * posePool.length)], useDepth: poseDepthMode }
        : prev.pose,
    }))
    toast.success(safeMode ? '已随机抽取一套角色配方（安全模式）' : '已随机抽取一套角色配方')
  }

  const randomizeSlot = (slot: ReferenceSlot, scope: RandomScope, pools: ReferencePools, expectedId?: string | null) => {
    const current = randomContext.current
    if (expectedId !== undefined && (current.recipe[slot]?.id ?? null) !== expectedId) {
      toast.info('参考已更改，本次换样已取消')
      return
    }
    const next = randomSlot(current.recipe, slot, scope, {
      ...pools,
      costumes: (pools.costumes || []).filter((item) => !current.safeMode || !isNsfwCostume(item)),
      poses: (pools.poses || []).filter((item) => !current.safeMode || !isNsfwPose(item)),
    }, current.poseDepthMode)
    if (!next) {
      toast.info(scope === 'similar' ? '没有其他同类素材，可切到“全部”再试' : '没有其他可用素材')
      return
    }
    setRecipe((previous) => ({ ...previous, [slot]: next[slot], ...(slot === 'costume' && { outfitStyle: undefined }), ...(slot === 'pose' && { poseDescription: undefined }) }))
    toast.success(`已更换${{ portrait: '人像', costume: '服装', pose: '姿势' }[slot]}，其他参考保持不变`)
  }

  const updateApiConfig = (patch: Partial<ApiConfig>) => {
    setApiConfig((prev) => {
      const next = { ...prev, ...patch }
      if (patch.activeProvider && patch.useProxy === undefined) {
        next.useProxy = shouldEnableProxyByDefault(patch.activeProvider)
      }
      return next
    })
  }

  const updateProviderConfig = (provider: ImageProviderId, patch: Partial<ProviderEndpointConfig>) => {
    if (patch.apiKey !== undefined) noteHarnessKeyEdit(provider, patch.apiKey)
    setApiConfig((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [provider]: {
          ...prev.providers[provider],
          ...patch,
        },
      },
    }))
  }

  const updateGptParams = (patch: Partial<GptParams>) => {
    setApiConfig((prev) => ({ ...prev, gptParams: { ...prev.gptParams, ...patch } }))
  }

  const updateGeminiParams = (patch: Partial<GeminiParams>) => {
    setApiConfig((prev) => ({ ...prev, geminiParams: { ...prev.geminiParams, ...patch } }))
  }

  const updateQwenParams = (patch: Partial<QwenParams>) => {
    setApiConfig((prev) => ({ ...prev, qwenParams: { ...prev.qwenParams, ...patch } }))
  }

  const updateDoubaoParams = (patch: Partial<DoubaoParams>) => {
    setApiConfig((prev) => ({ ...prev, doubaoParams: { ...prev.doubaoParams, ...patch } }))
  }

  const updateComfyUiParams = (patch: Partial<ComfyUiParams>) => {
    setApiConfig((prev) => ({ ...prev, comfyuiParams: { ...prev.comfyuiParams, ...patch } }))
  }

  useEffect(() => isAndroidStudio() ? startRemoteBackupWorker() : undefined, [])
  const persistHistory = (update: (current: GenerationHistoryItem[]) => GenerationHistoryItem[], entries: [string, unknown][] = []) => {
    if (importingRef.current) return Promise.reject(new Error('正在导入备份，请稍后修改历史记录'))
    const write = historyWrites.current.catch(() => {}).then(async () => {
      const next = update(historyRef.current)
      if (entries.length) await idbWriteMany([[HISTORY_KEY, next], ...entries])
      else await idbWrite(HISTORY_KEY, next)
      historyRef.current = next
      setHistory(next)
    })
    historyWrites.current = write
    return write
  }
  const mutateAndroidHistory = (operation: { add?: GenerationHistoryItem; remove?: string; clear?: true },
    entries: [string, unknown][] = [], signal?: AbortSignal) => {
    if (importingRef.current) return Promise.reject(new Error('正在导入备份，请稍后修改历史记录'))
    const write = historyWrites.current.catch(() => {}).then(async () => {
      const ids = await ensureAndroidHistory()
      const legacy = historyCatalog.current?.legacy
      signal?.throwIfAborted()
      const remove = operation.clear ? ids : operation.remove ? [operation.remove] : []
      const add = operation.add
      const next = operation.clear ? [] : ids.filter(id => id !== operation.remove && id !== add?.id)
      if (add) next.unshift(add.id)
      const rows = legacy ? next.flatMap(id => id === add?.id ? [add] : legacy.get(id) ?? []) : add ? [add] : []
      await writeAndroidHistoryIndex(next, rows, remove, entries, Boolean(legacy), HISTORY_KEY)
      publishCatalog(next)
    })
    historyWrites.current = write
    return write
  }
  const addHistory = (item: Omit<GenerationHistoryItem, 'id' | 'createdAt'>) => {
    const add = { ...item, id: crypto.randomUUID(), createdAt: Date.now() }
    return isAndroidStudio() ? mutateAndroidHistory({ add }) : persistHistory(current => [add, ...current])
  }
  const deleteHistoryItem = (id: string) =>
    isAndroidStudio() ? mutateAndroidHistory({ remove: id }) : persistHistory(current => current.filter(x => x.id !== id))
  const removeHistoryItem = (id: string) => {
    void deleteHistoryItem(id).then(() => toast.success('已删除该条记录')).catch(() => toast.error('删除失败'))
  }
  const restoreHistoryForm = async (id: string, loaded?: GenerationHistoryItem) => {
    if (!idbHydrated || importingRef.current || isGeneratingRef.current || activeTaskRef.current) throw new Error('请等待当前任务结束或停止跟踪，再还原表单')
    const stillCurrent = captureFormEdit()
    const item = loaded && loaded.id === id && isAndroidStudio() ? (historyCatalog.current?.ids.includes(id) ? loaded : undefined) : await loadHistoryItem(id)
    if (!stillCurrent() || importingRef.current || isGeneratingRef.current || activeTaskRef.current) throw new Error('当前表单或任务已变化，未还原表单')
    if (!item) throw new Error('此生成记录已不存在')
    if (isAndroidStudio() && !getAndroidProvider(item.provider)) throw new Error('安卓版暂不支持还原该服务商的表单')
    const restored = prepareHistoryRestore(item)
    if (restored.kind === 'prompt-only') {
      setCustomPrompt(restored.prompt)
      if (isAndroidStudio()) setRecipe(current => current.bodyProfile?.enabled
        ? { ...current, bodyProfile: { ...current.bodyProfile, enabled: false } } : current)
      toast.info(restored.reason === 'legacy' ? '旧记录没有表单快照，仅还原提示词；参考图与模型参数未改变' : '快照无法读取，仅还原提示词；参考图与模型参数未改变')
      return restored.kind
    }
    const { snapshot, customPrompt } = restored
    if (isAndroidStudio() && !getAndroidProvider(snapshot.settings.activeProvider)) throw new Error('安卓版暂不支持还原该服务商的表单')
    const previousRecipe = snapshot.recipe
    if (safeMode && ((previousRecipe.costume && isNsfwCostume(previousRecipe.costume)) || (previousRecipe.pose && isNsfwPose(previousRecipe.pose)))) {
      throw new Error('此记录包含已被安全模式隐藏的图库参考，未还原表单')
    }
    // Invalidate file reads/random choices begun before this restore, even for the same workflow.
    formEpoch.current++
    setRecipe((current) => snapshot.settings.activeProvider === 'comfyui' ? previousRecipe : {
      ...previousRecipe,
      workflowImages: current.workflowImages,
      workflowImagesIdentity: current.workflowImagesIdentity,
    })
    setPoseDepthModeState(Boolean(previousRecipe.pose?.useDepth))
    setApiConfig((current) => {
      const restoredConfig = restoreGenerationConfig(current, snapshot)
      return isAndroidStudio() ? androidFormConfig(restoredConfig) : restoredConfig
    })
    setCustomPrompt(customPrompt)
    setGenerationError('')
    if (restored.skippedWorkflowInputs) toast.info('已还原表单；原工作流的部分节点附图或参数签名不匹配，未套用，请重新检查。未发起生成')
    else if (isAndroidStudio()) toast.success('已还原参考图与提示词；生成设置已适配安卓版，未发起生成')
    else toast.success('已还原参考图、提示词和生成参数；未发起生成')
    return restored.kind
  }
  const importBackup = async (nextRecipe: RecipeState, nextHistory: GenerationHistoryItem[], androidDraft?: AndroidDraftSettings, favorites?: ReferenceFavorite[]) => {
    if (!idbHydrated || importingRef.current || isGeneratingRef.current || activeTaskRef.current) throw new Error('请先等待当前任务结束或停止跟踪，再导入备份')
    // Acquire synchronously, before any await. All task/history entry points share this lock.
    importingRef.current = true
    try {
      await historyWrites.current
      await draftWrites.current.catch(() => {})
      const entries: [string, unknown][] = [
        [RECIPE_KEY, nextRecipe],
        ...(androidDraft ? [[ANDROID_DRAFT_SETTINGS_KEY, androidDraft] as [string, unknown]] : []),
        ...(favorites === undefined ? [] : ANDROID_FAVORITE_SLOTS.map((slot): [string, unknown] =>
          [referenceFavoritesKey(slot), favorites.filter(entry => entry.slot === slot)])),
      ]
      if (isAndroidStudio()) {
        const current = await ensureAndroidHistory()
        const ids = nextHistory.map(row => row.id)
        const keep = new Set(ids)
        await writeAndroidHistoryIndex(ids, nextHistory, current.filter(id => !keep.has(id)), entries, Boolean(historyCatalog.current?.legacy), HISTORY_KEY)
        publishCatalog(ids)
      } else {
        await idbWriteMany([[HISTORY_KEY, nextHistory], ...entries])
        historyRef.current = nextHistory
        setHistory(nextHistory)
      }
      formEpoch.current++
      setRecipe(nextRecipe)
      setPoseDepthModeState(androidDraft?.poseDepthMode ?? Boolean(nextRecipe.pose?.useDepth))
      if (androidDraft) {
        setCustomPrompt(androidDraft.customPrompt)
        if (androidDraft.bodyPresets !== undefined) setBodyPresets(androidDraft.bodyPresets)
        setApiConfig(current => restoreAndroidPreferences(current, androidDraft.preferences))
        setGenerationError('')
      }
      setPreviewUrl(nextHistory[0]?.imageUrl || '')
    } finally { importingRef.current = false }
  }

  const importAndroidBackup = async (backup: AndroidBackup) => {
    if (!isAndroidStudio()) throw new Error('请在安卓版中还原此备份')
    const draft = validateAndroidDraftSettings(backup)
    await importBackup(backup.recipe, backup.history, { ...draft, bodyPresets: draft.bodyPresets ?? bodyPresets }, backup.favorites)
  }

  const clearHistory = () => {
    void (isAndroidStudio() ? mutateAndroidHistory({ clear: true }) : persistHistory(() => [])).then(() => { localStorage.removeItem(HISTORY_KEY); toast.success('已清空记录') }).catch(() => toast.error('清空记录失败'))
  }

  const refreshStitchPreview = async () => {
    try {
      const url = await stitchRecipeCanvas(recipe)
      setPreviewUrl(url)
      toast.success('已合成参考拼图')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '拼图失败')
    }
  }

  const saveActive = async (value: ActiveTask | null) => {
    await idbWrite(TASK_KEY, value)
    activeTaskRef.current = value
    setActiveTask(value)
  }
  const completeGeneration = async (result: {imageUrl: string; modelUsed: string; providerUsed: ImageProviderId}, record: ActiveTask, signal: AbortSignal) => {
    signal.throwIfAborted()
    const imageUrl = await durableImage(result.imageUrl)
    signal.throwIfAborted()
    setPreviewUrl(imageUrl)
    const id = record.task ? `comfy:${record.task.baseUrl}:${record.task.promptId}` : crypto.randomUUID()
    const item = { id, createdAt: Date.now(), imageUrl, provider: result.providerUsed, model: result.modelUsed,
      prompt: record.prompt, recipeSummary: record.summary, snapshot: record.snapshot }
    let entries: [string, unknown][] = []
    let backupProblem = false
    if (isAndroidStudio()) {
      try { entries = await remoteBackupEntries(code => studioBackupMetadata(item, code), imageUrl) }
      catch { backupProblem = true }
    }
    const update = (current: GenerationHistoryItem[]) => {
      signal.throwIfAborted()
      return [item, ...current.filter((x) => x.id !== id)]
    }
    const saveResult = (extra: [string, unknown][] = []) => isAndroidStudio() ? mutateAndroidHistory({ add: item }, extra, signal) : persistHistory(update, extra)
    try { await saveResult(entries) }
    catch (failure) {
      if (!entries.length || signal.aborted) throw failure
      await saveResult()
      backupProblem = true
    }
    if (backupProblem) toast.error('已保存本机历史，但这张图未加入远程备份队列')
    else if (entries.length) wakeRemoteBackups()
    signal.throwIfAborted()
    await saveActive(null)
    toast.success('角色图已完成并保存')
  }
  const resumeGeneration = async () => {
    const record = activeTaskRef.current
    if (!record?.task || importingRef.current || isGeneratingRef.current) return
    isGeneratingRef.current = true
    setIsGenerating(true)
    setGenerationError('')
    const controller = new AbortController()
    trackingRef.current = controller
    try {
      const result = await resumeComfyTask({ task: record.task, apiKey: apiConfig.providers.comfyui.apiKey, timeoutSec: apiConfig.comfyuiParams.timeoutSec, onProgress: setGenerationProgress, signal: controller.signal })
      controller.signal.throwIfAborted()
      await completeGeneration(result, record, controller.signal)
    } catch (e) {
      if (e instanceof ComfySubmissionRejectedError || (e instanceof ComfyTaskError && e.reason === 'failed')) { try { await saveActive(null) } catch { toast.error('任务记录清除失败') } }
      if (!controller.signal.aborted) setGenerationError(e instanceof Error ? e.message : '无法确认任务状态，记录已保留')
    }
    finally { isGeneratingRef.current = false; setIsGenerating(false) }
  }
  const stopTracking = async () => {
    if (importingRef.current) return
    trackingRef.current?.abort()
    try { await saveActive(null); setGenerationError('已停止跟踪；后端任务可能仍在执行，请先确认队列再提交新任务') }
    catch { toast.error('停止跟踪记录保存失败') }
  }
  const resumeOnActivation = useEffectEvent(() => { void resumeGeneration() })
  // 刷新、重新激活与恢复联网只查询已有任务，不重新提交。
  useEffect(() => {
    if (!idbHydrated) return
    const resume = () => {
      if (document.visibilityState === 'visible' && activeTaskRef.current?.task && !isGeneratingRef.current) resumeOnActivation()
    }
    resume()
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => { window.removeEventListener('online', resume); document.removeEventListener('visibilitychange', resume) }
  }, [idbHydrated, apiConfig.providers.comfyui.apiKey])
  useEffect(() => () => trackingRef.current?.abort(), [])
  const startGeneration = async (overridePrompt?: string) => {
    if (!idbHydrated || importingRef.current || isGeneratingRef.current) return
    if (activeTaskRef.current) { toast.error('存在待确认任务，请先恢复或明确停止跟踪'); return }
    const recipeSnapshot = recipe
    const configSnapshot = apiConfig
    const initialCustomPrompt = overridePrompt ?? (isAndroidStudio() ? androidPrompt.read() : customPrompt)
    const isMobile = isAndroidStudio()
    const webPrompt = () => initialCustomPrompt ?? buildRecipePrompt(recipeSnapshot, configSnapshot.stylePreset, configSnapshot.activeProvider === 'comfyui' && recipeSnapshot.workflowImagesIdentity === workflowIdentity(configSnapshot.comfyuiParams.workflowJson) ? Object.values(recipeSnapshot.workflowImages || {}) : [])
    isGeneratingRef.current = true
    setIsGenerating(true)
    setGeneratingModel(configSnapshot.activeProvider)
    setGenerationError('')
    setGenerationDiagnostic('')
    setGenerationProgress(null)
    const controller = new AbortController()
    trackingRef.current = controller
    try {
      const mobileRequest = isMobile ? prepareAndroidStudioRequest(recipeSnapshot, configSnapshot, initialCustomPrompt) : null
      const finalPrompt = mobileRequest?.prompt ?? webPrompt()
      let record: ActiveTask = { prompt: finalPrompt, summary: [recipeSnapshot.portrait?.发型名称, recipeSnapshot.costume?.服装名称, recipeSnapshot.pose?.姿势名称].filter(Boolean).join(' + ') || '自定义合成' }
      record.snapshot = await snapshotGeneration(recipeSnapshot, configSnapshot, finalPrompt, initialCustomPrompt)
      if (mobileRequest) record.snapshot.submittedExtraOffsets = androidReferencePlan(recipeSnapshot).sent.map(entry => entry.offset)
      controller.signal.throwIfAborted()
      if (configSnapshot.activeProvider === 'comfyui') await idbWrite(TASK_KEY, null)
      const result = mobileRequest ? { imageUrl: (await androidStudio.generate(mobileRequest)).dataUrl, modelUsed: mobileRequest.model, providerUsed: mobileRequest.provider } : await generateCharacterImage({ recipe: recipeSnapshot, prompt: finalPrompt, config: configSnapshot, onProgress: setGenerationProgress, signal: controller.signal,
        onSubmitting: async (prepared) => {
          controller.signal.throwIfAborted()
          if (record.snapshot && prepared) record.snapshot.submittedWorkflowJson = JSON.stringify(prepared.workflow)
          await saveActive({ ...record, unknown: true })
          controller.signal.throwIfAborted()
        },
        onSubmitted: async (task) => {
          if (controller.signal.aborted) return
          record = { ...record, task }
          activeTaskRef.current = record
          setActiveTask(record)
          if (!controller.signal.aborted) await saveActive(record)
        },
      })
      controller.signal.throwIfAborted()
      await completeGeneration(result, record, controller.signal)
    } catch (e) {
      if (e instanceof ComfySubmissionRejectedError || (e instanceof ComfyTaskError && e.reason === 'failed')) {
        try { await saveActive(null) } catch { toast.error('任务失败记录未能清除，请停止跟踪后重试') }
      }
      const msg = isMobile ? androidGenerationError(e, '调用失败') : e instanceof Error ? e.message : '调用失败'
      if (isMobile) setGenerationDiagnostic(androidDiagnosticSummary(e))
      setGenerationError(msg)
      toast.error(msg.split('\n')[0])
    } finally { isGeneratingRef.current = false; setIsGenerating(false) }
  }

  return (
    <StudioContext.Provider
      value={{
        comfyConnection, checkComfyConnection, setComfyConnectionVisible,
        hydrated: idbHydrated,
        activeTask, resumeGeneration, stopTracking,
        recipe,
        apiConfig,
        history, androidHistoryIds, androidHistoryFailed, ensureAndroidHistory, loadHistoryPage, loadHistorySummaries, loadHistoryItem, exportHistory,
        safeMode,
        toggleSafeMode,
        requestUnlockNsfw,
        poseDepthMode,
        setPoseDepthMode,
        toggleRecipePoseDepth,
        customPrompt,
        androidPrompt,
        setBodyProfile, bodyPresets, setBodyPresets,
        setCustomPrompt,
        previewUrl,
        setPreviewUrl,
        isGenerating,
        generatingModel,
        generationProgress,
        generationError,
        generationDiagnostic,
        startGeneration,
        refreshStitchPreview,
        setPortrait,
        setCostume,
        setOutfitMode,
        setOutfitStyle,
        setPoseMode,
        setPoseDescription,
        setPoseBackToFront,
        setPose,
        togglePortrait,
        toggleCostume,
        togglePose,
        addExtraImage,
        removeExtraImage,
        updateExtraImageName, updateExtraImageRule, updateExtraImageCrop, updateExtraBodySource, updateExtraPoseSource, setWholeBodyReference,
        setWorkflowImage,
        clearRecipe,
        randomizeRecipe,
        randomizeSlot,
        updateApiConfig,
        updateProviderConfig,
        updateGptParams,
        updateGeminiParams,
        updateQwenParams,
        updateDoubaoParams,
        updateComfyUiParams,
        addHistory,
        deleteHistoryItem,
        removeHistoryItem,
        restoreHistoryForm,
        captureFormEdit,
        importBackup, importAndroidBackup,
        clearHistory,
      }}
    >
      {children}

      <AlertDialog open={ageGateOpen} onOpenChange={setAgeGateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>🔞 年龄确认与免责声明（NSFW 18+）</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-left leading-relaxed">
              <span className="block">
                关闭「安全模式 (SFW)」后，图库将显示包含成人向艺术参考的敏感分类：
              </span>
              <span className="block rounded-lg bg-muted p-2.5 text-xs text-foreground">
                • <strong>动作姿势库</strong>：全身单人・性感系（399 张）、双人缠绵（275 张）
                <br />• <strong>服装穿搭库</strong>：内衣・睡衣（199 套）、性感穿搭（140 套）
              </span>
              <span className="block text-xs">
                <strong>免责声明</strong>：
                <br />1. <strong>年龄限制</strong>：未满 18 周岁的未成年人严禁关闭安全模式或浏览上述敏感分类。
                <br />2. <strong>来源说明</strong>：原有图鉴素材来自 ギア（@giaaibusi）；二次元服装来自 たき AI · CharaDB，适用独立来源条件，禁止真人、未成年人用途及图片再分发，首次使用须确认。
                <br />3. <strong>合法使用</strong>：本工具与素材<strong>仅供 AI 绘画学习与合法艺术创作使用，严禁用于任何违法违规、色情传播或侵害他人肖像权（如未经授权的真人换脸）等用途</strong>，使用者须自行承担一切法律责任。
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                pendingUnlockCbRef.current = null
              }}
            >
              保持安全模式
            </AlertDialogCancel>
            <AlertDialogAction onClick={confirmUnlockNsfw}>
              我已年满 18 岁并同意免责声明
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </StudioContext.Provider>
  )
}

// oxlint-disable-next-line react/only-export-components
export function useStudio() {
  const ctx = useContext(StudioContext)
  if (!ctx) throw new Error('useStudio must be used within StudioProvider')
  return ctx
}
