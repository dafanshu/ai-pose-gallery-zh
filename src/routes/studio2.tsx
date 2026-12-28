import { CharacterViewManager } from '@/components/studio/CharacterViewManager'
import { Studio2PromptAgent } from '@/components/studio/Studio2PromptAgent'
import { agentRecordEntry, buildAgentGeneration, discardAgentCandidate, type AgentRecord } from '@/lib/promptAgent'
import { AndroidStudioGenerateDock } from '@/components/studio/AndroidStudioGenerateDock'
import { AndroidDiagnosticCopy } from '@/components/studio/AndroidDiagnosticCopy'
import { androidDiagnosticSummary, androidGenerationError } from '@/lib/androidGenerationDiagnostics'
import { StudioModerationControl } from '@/components/studio/StudioModerationControl'
import { resultSearchId, revealResultCard } from '@/lib/androidResults'
import { StudioResultActions } from '@/components/studio/StudioResultActions'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { AndroidHistoryImagePicker } from '@/components/studio/AndroidHistoryImagePicker'
import { AndroidHistoryBackupButton } from '@/components/studio/AndroidHistoryBackupButton'
import { remoteBackupEntries, wakeRemoteBackups } from '@/lib/androidRemoteBackup'
import { studio2BackupMetadata } from '@/lib/remoteBackupMetadata'
import { createFileRoute, Link, Navigate, useBlocker, useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AndroidCharacterVersionStepper } from '@/components/studio/AndroidCharacterVersionStepper'
import { AndroidCharacterArchive } from '@/components/studio/AndroidCharacterArchive'
import { AndroidCharacterReferencePreview, AndroidCharacterVersionPicker, type CharacterVersionSelection } from '@/components/studio/AndroidCharacterVersionPicker'
import { AndroidBodyProfile } from '@/components/studio/AndroidBodyProfile'
import { AndroidHeadEdit } from '@/components/studio/AndroidHeadEdit'
import { AndroidGalleryDialog } from '@/components/studio/AndroidGalleryDialog'
import { AndroidImageViewer, AndroidSaveImage } from '@/components/studio/AndroidStudioUi'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ANDROID_IMAGE_MODELS, ANDROID_PROVIDERS, androidStudio, describeOutfitStyle, getAndroidProvider, isAndroidStudio, OUTFIT_STYLE_LABELS, type AndroidProvider, type OutfitStyleFields } from '@/lib/androidStudio'
import { CHANGES, MODEL_QUALITIES, MODEL_SIZES, STUDIO2_POSE_FACINGS, STUDIO2_ROLE_LABELS, emptyStudio2, historyMasterVersionDefaults, makeCharacterVersion, planFixedEdit, planPhotoLineArt, planSketchMaster,
  readStudio2, readStudio2Image, studio2ResultMasterTarget, studio2OutfitPoseConflict, restoreStudio2Draft, stagePhotoLineArt, stageSketchMasterResult, stageStudio2Image, writeStudio2, writeStudio2Draft,
  type Change, type ExtraKind, type SketchMasterSources, type StoredImage, type Studio2Draft, type Studio2History, type Studio2State } from '@/lib/androidFixedCharacter'
import { androidAlbumKey } from '@/lib/androidAlbumMarks'
import { copyStudioPrompt } from '@/lib/copyStudioPrompt'
import { defaultBodyProfile, type BodyProfile, type BodyPreset } from '@/lib/bodyProfile'
import { toast } from '@/lib/notifications'
import { useStudio } from '@/store/studioStore'
import { characterReturnTarget, isCharacterImport, type CharacterManagementSearch } from '@/lib/androidCharacterNavigation'

export const Route = createFileRoute('/studio2')({
  staticData: { title: '合成台 2' },
  validateSearch: (search: Record<string, unknown>): { source?: string; result?: string } => ({
    result: resultSearchId(search.result),
    source: typeof search.source === 'string' ? search.source.slice(0, 120) : undefined,
  }),
  component: Studio2Entry,
})

const panel = 'space-y-3 rounded-xl border bg-card p-3'
const field = 'min-h-11 min-w-0 w-full rounded-lg border bg-background px-2 text-sm'
const extraKinds: ExtraKind[] = ['background', 'light', 'style']
const coreChanges = ['pose', 'outfit', 'background'] as const
const secondaryChanges = ['light', 'style'] as const
const shotLabel = (key: Change) => key === 'pose' ? '姿势' : CHANGES[key]
type SketchSlot = 'sketch' | 'sketchPortrait' | 'sketchOutfit'
type PendingPhoto = Awaited<ReturnType<typeof stageStudio2Image>>
type SketchCandidate = { sources: SketchMasterSources; original: PendingPhoto; master: PendingPhoto }
type SketchForm = Partial<Record<SketchSlot, StoredImage>> & {
  target: Editor
  candidate?: SketchCandidate
  conversion?: { photo?: PendingPhoto; result?: Awaited<ReturnType<typeof stagePhotoLineArt>>; previewStatus?: 'ready' | 'failed' }
}
type PickTarget = SketchSlot | 'master' | 'identity' | 'shape' | 'outfit' | 'pose' | ExtraKind
type Editor = { assetId?: string; baseVersion?: number; inheritedSketchSources?: SketchMasterSources; name: string; description: string; master?: StoredImage; identity?: StoredImage; shape?: StoredImage;
  confirmed: boolean; reviewShape?: boolean; reviewBody: boolean; body: BodyProfile; sourceHistoryId?: string; sketchCandidate?: SketchCandidate; imported?: { baseVersion: number; photo: PendingPhoto; body?: BodyProfile } }

function Studio2Entry() {
  const {source, result} = Route.useSearch()
  return !isAndroidStudio() ? <Link to="/studio">返回合成台</Link>
    : source ? <Navigate to="/characters" search={{ source }} replace />
    : <Studio2Page targetResult={result} />
}

function Studio2Thumb({ image, label, onOpen }: { image: StoredImage; label: string; onOpen: (image: StoredImage) => void }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let active = true
    void readStudio2Image(image, true).then(url => { if (active) setSrc(url) }, () => {})
    return () => { active = false }
  }, [image])
  return <button type="button" className="grid min-w-0 gap-1 rounded-lg border p-1 text-xs" onClick={() => onOpen(image)}>
    {src && <img src={src} alt="" className="aspect-square w-full rounded-md object-contain" loading="lazy" decoding="async" />}
    <span>{label}</span>
  </button>
}

export function Studio2Page({ assetSearch, targetResult }: { assetSearch?: CharacterManagementSearch; targetResult?: string }) {
  const { loadHistoryItem, hydrated, bodyPresets, apiConfig } = useStudio()
  const assetMode = assetSearch !== undefined
  const importTask = Boolean(assetSearch && isCharacterImport(assetSearch))
  const source = assetSearch?.source
  const fixedSource = assetSearch?.fixedSource
  const [managementSelection, setManagementSelection] = useState<CharacterVersionSelection | undefined>(
    assetSearch?.assetId && assetSearch.version ? { assetId: assetSearch.assetId, version: assetSearch.version } : undefined)
  const [historyPick, setHistoryPick] = useState<PickTarget>()
  const [sourcePicker, setSourcePicker] = useState<{ target: PickTarget; label: string;
    library?: 'portrait' | 'costume' | 'pose'; remove?: () => void }>()
  const nextSourceAction = useRef<(() => void) | undefined>(undefined)
  const navigate = useNavigate()
  const leaveAssetTask = () => {
    const target = assetSearch && characterReturnTarget(assetSearch)
    if (target?.to === '/studio') void navigate({ to: '/studio', search: { result: target.result }, replace: true })
    else if (target?.to === '/studio2') void navigate({ to: '/studio2', search: { result: target.result }, replace: true })
    else if (target?.to === '/studio3') void navigate({ to: '/studio3', replace: true })
    else void navigate({ to: '/workspace-home' })
  }
  const [state, setState] = useState<Studio2State>()
  const latest = useRef<Studio2State>(undefined)
  const op = useRef(false)
  const active = useRef(false)
  const [busy, setBusy] = useState(false)
  const provider = getAndroidProvider(state?.draft.provider ?? 'gpt') ?? ANDROID_PROVIDERS[0]
  const [providerKey, setProviderKey] = useState<{ provider: AndroidProvider; status: 'ready' | 'missing' | 'error' }>()
  const keyStatus = providerKey?.provider === provider.id ? providerKey.status : undefined
  const hasState = !!state
  const poseControl = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!hasState || assetMode) return
    let mounted = true
    void androidStudio.keyStatus({ provider: provider.id }).then(
      result => { if (mounted) setProviderKey({ provider: provider.id, status: result.configured ? 'ready' : 'missing' }) },
      () => { if (mounted) setProviderKey({ provider: provider.id, status: 'error' }) },
    )
    return () => { mounted = false }
  }, [hasState, provider.id, assetMode])
  const [error, setError] = useState('')
  const [generationError, setGenerationError] = useState('')
  const [generationDiagnostic, setGenerationDiagnostic] = useState('')
  const [outfitExtractError, setOutfitExtractError] = useState('')
  const [outfitSuggestion, setOutfitSuggestion] = useState<{ imageId: string; fields: OutfitStyleFields; cached: boolean }>()
  const [extractingOutfit, setExtractingOutfit] = useState(false)
  const [versionPickerOpen, setVersionPickerOpen] = useState(false)
  const [editor, setEditor] = useState<Editor>()
  const [importTargetOpen, setImportTargetOpen] = useState(false)
  const editorPanel = useRef<HTMLFieldSetElement>(null)
  const showingEditor = Boolean(editor)
  useEffect(() => {
    if (!showingEditor) return
    editorPanel.current?.scrollIntoView({ block: 'start' })
  }, [showingEditor])
  const [sketchForm, setSketchForm] = useState<SketchForm>()
  const [lineArtPending, setLineArtPending] = useState(false)
  const [headBase, setHeadBase] = useState<string>()
  const [agentSourceId, setAgentSourceId] = useState<string>()
  const [presets, setPresets] = useState<BodyPreset[]>()
  const [extra, setExtra] = useState<ExtraKind>('background')
  const [gallery, setGallery] = useState<{ slot: 'portrait' | 'costume' | 'pose'; target: PickTarget }>()
  const [preview, setPreview] = useState<{ image: StoredImage; localUrl?: string } | { historyId: string }>()
  const previewIndex = preview && 'historyId' in preview ? state?.history.findIndex(item => item.id === preview.historyId) ?? -1 : -1
  const previewRecord = previewIndex >= 0 ? state?.history[previewIndex] : undefined
  const previewImage = preview && 'image' in preview ? preview.image : previewRecord?.result
  const [previewLoaded, setPreviewLoaded] = useState<{ id: string; url: string }>()
  const localPreview = preview && 'image' in preview ? preview.localUrl : undefined
  useEffect(() => {
    if (!previewImage || localPreview) return
    let activeLoad = true
    void readStudio2Image(previewImage).then(
      url => { if (activeLoad) setPreviewLoaded({ id: previewImage.id, url }) },
      () => { if (activeLoad) setPreviewLoaded({ id: previewImage.id, url: '' }) },
    )
    return () => { activeLoad = false }
  }, [previewImage, localPreview])
  const previewSrc = localPreview ?? (previewImage && previewLoaded?.id === previewImage.id ? previewLoaded.url : undefined)
  const [lastRun, setLastRun] = useState('')
  const [historyLimit, setHistoryLimit] = useState(6)
  const resultHistory = useRef<HTMLDetailsElement>(null)
  const [revealId, setRevealId] = useState<string>()
  const handledResult = useRef<string>(undefined)
  useEffect(() => {
    if (!targetResult) {
      handledResult.current = undefined
      setRevealId(undefined)
      return
    }
    if (!state || handledResult.current === targetResult) return
    handledResult.current = targetResult
    const index = state.history.findIndex(item => item.id === targetResult)
    if (index < 0) {
      toast.error('这条本机记录已不可用。')
      return
    }
    if (resultHistory.current) resultHistory.current.open = true
    setHistoryLimit(n => Math.max(n, index + 1))
    setRevealId(targetResult)
  }, [state, targetResult])

  useBlocker({
    shouldBlockFn: ({ current, next }) => op.current && current.pathname !== next.pathname,
    enableBeforeUnload: () => op.current,
  })

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const load = () => readStudio2().then(saved => {
    if (!active.current || latest.current) return
    const value = saved ?? emptyStudio2(apiConfig.providers.gpt.model)
    // Don't silently enable an unrelated edit in a fresh shot. Saved drafts keep their choices.
    if (!saved) value.draft.changes = []
    if (value.schema !== 1 || !Array.isArray(value.assets) || !Array.isArray(value.history)) throw Error('人物资产数据版本不受支持')
    latest.current = value
    setState(value)
    setError('')
  }, () => { throw Error('读取本机人物资产失败') })
  useEffect(() => {
    if (!hydrated) return
    void load().catch(() => { if (active.current) setError('读取本机人物资产失败，请重试') })
    // The initial provider model is read only once and is not written back to the original form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated])

  const persist = async (next: Studio2State, photos: Awaited<ReturnType<typeof stageStudio2Image>>[] = [], entries: [string, unknown][] = []) => {
    await writeStudio2(next, photos, entries)
    latest.current = next
    if (active.current) setState(next)
  }
  const run = async (task: () => Promise<void>, generating = false) => {
    if (op.current || !latest.current) return
    op.current = true
    setBusy(true)
    setError('')
    if (generating) { setGenerationError(''); setGenerationDiagnostic('') }
    try { await task() }
    catch (failure) {
      if (active.current) {
        if (generating) {
          setGenerationError(androidGenerationError(failure, '生成失败，未收到可显示的错误详情。'))
          setGenerationDiagnostic(androidDiagnosticSummary(failure))
        } else setError(failure instanceof Error ? failure.message : '操作失败，请检查本机存储后重试')
      }
    }
    finally { op.current = false; if (active.current) setBusy(false) }
  }
  const saveDraft = (draft: Studio2Draft) => {
    const prior = latest.current
    if (!prior || op.current) return
    const next = { ...prior, draft }
    latest.current = next
    setState(next)
    void writeStudio2Draft(next.draft).catch(() => { if (active.current) setError('未能保存草稿，请检查存储空间后重试') })
    setLastRun('')
  }
  const updateDraft = (patch: Partial<Studio2Draft>) => {
    if (latest.current) saveDraft({ ...latest.current.draft, ...patch })
  }
  const selectProvider = (id: string) => {
    const next = getAndroidProvider(id)
    if (!next || next.id === provider.id) return
    const configured = apiConfig.providers[next.id].model
    updateDraft({ provider: next.id, model: next.models.find(m => m.value === configured)?.value ?? next.models[0].value })
    setProviderKey(undefined)
    setGenerationError('')
  }
  const toolGptModel = (draft: Studio2Draft) => {
    const model = (draft.provider ?? 'gpt') === 'gpt' ? draft.model : apiConfig.providers.gpt.model
    return ANDROID_IMAGE_MODELS.find(m => m.value === model)?.value ?? ANDROID_IMAGE_MODELS[0].value
  }
  const startEditor = () => {
    setSketchForm(undefined)
    setPresets(bodyPresets)
    setEditor({ name: '', description: '', confirmed: false, reviewBody: false, body: defaultBodyProfile(false) })
  }
  const importedEditor = (photo: PendingPhoto, sourceHistoryId: string | undefined, body: BodyProfile | undefined,
    selection?: CharacterVersionSelection, master = photo.image): Editor => {
    const target = latest.current?.assets.find(row => row.id === selection?.assetId)
    const base = target?.versions.find(row => row.number === selection?.version)
    const defaults = historyMasterVersionDefaults(master, base, body)
    return { ...defaults, assetId: base ? target?.id : undefined, baseVersion: base?.number, name: base ? target?.name ?? '' : '',
      description: base ? target?.description ?? '' : '', sourceHistoryId,
      confirmed: false, reviewBody: false, imported: { baseVersion: base?.number ?? 0, photo, body } }
  }
  const promoteResultVersion = (item: Studio2History) => {
    if (!latest.current || op.current) return
    if (!studio2ResultMasterTarget(latest.current.assets, item)) {
      setError('这张图生成时使用的母版版本已不可用。可从人物资产管理的新建表单中手动选择该历史图。')
      return
    }
    void navigate({ to: '/characters', search: { fixedSource: item.id } })
  }
  const autoSource = useRef('')
  useEffect(() => {
    const input = source ?? fixedSource
    if (!input) { autoSource.current = ''; return }
    const inputKey = (source ? 'studio:' : 'studio2:') + input
    if (!state || !hydrated || autoSource.current === inputKey) return
    autoSource.current = inputKey
    void run(async () => {
      let photo: PendingPhoto, historyId: string, body: BodyProfile | undefined
      let selection: CharacterVersionSelection | undefined
      if (source) {
        const item = await loadHistoryItem(input)
        if (!item || !isAndroidLocalImage(item.imageUrl)) throw Error('找不到所选历史图片，请返回历史或相册重新选择')
        photo = await stageStudio2Image(item.imageUrl)
        historyId = item.id
        body = item.snapshot?.recipe.bodyProfile
        const { assetId, version } = latest.current!.draft
        selection = { assetId, version }
      } else {
        const item = latest.current!.history.find(row => row.id === input)
        if (!item) throw Error('找不到所选生成结果，请返回历史重新选择')
        selection = studio2ResultMasterTarget(latest.current!.assets, item)
        if (!selection) throw Error('原母版版本已不可用，请从人物资产管理手动选择历史图')
        photo = await stageStudio2Image(await readStudio2Image(item.result))
        historyId = item.id
        body = item.version.body
      }
      if (!active.current) return
      setSketchForm(undefined)
      setPresets(bodyPresets)
      setEditor(importedEditor(photo, historyId, body, selection))
    })
    // Keep the task route and origin stable until save/cancel, even on reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, fixedSource, state, loadHistoryItem, hydrated])
  const pickImportTarget = (selection?: CharacterVersionSelection) => {
    if (!editor?.imported) return
    setEditor(importedEditor(editor.imported.photo, editor.sourceHistoryId, editor.sourceHistoryId ? editor.imported.body : undefined, selection, editor.master))
    setImportTargetOpen(false)
  }

  const setReferencePhoto = async (target: PickTarget, dataUrl: string, history?: { id?: string; body?: BodyProfile }) => {
    const image = await stageStudio2Image(dataUrl)
    const prior = latest.current!
    if (target === 'sketch' || target === 'sketchPortrait' || target === 'sketchOutfit') {
      await persist(prior, [image])
      if (active.current) {
        setSketchForm(form => form && ({ ...form, [target]: image.image, candidate: undefined }))
        setGenerationError('')
      }
      return
    }
    if (target === 'master' || target === 'identity' || target === 'shape') {
      await persist(prior, [image])
      if (active.current) setEditor(value => value && ({ ...value, [target]: image.image, confirmed: false,
        ...(target === 'master' ? {
          sourceHistoryId: history?.id, inheritedSketchSources: undefined,
          ...(!value.assetId && !value.master && history ? {
            identity: value.identity ?? image.image,
            body: history.body ?? value.body, reviewBody: false,
          } : {}),
        } : {}), reviewShape: target === 'shape' ? false : value.reviewShape }))
      return
    }
    if (target === 'outfit' && prior.draft.outfit?.id !== image.image.id) {
      setOutfitSuggestion(undefined)
      setOutfitExtractError('')
    }
    const draft = target === 'outfit' || target === 'pose' ? { ...prior.draft, [target]: image.image }
      : { ...prior.draft, extras: [...prior.draft.extras.filter(ref => ref.kind !== target), { kind: target, image: image.image }] }
    await persist({ ...prior, draft, }, [image])
    if (active.current) setLastRun('')
  }
  const pick = (target: PickTarget) => run(async () => {
    const result = await androidStudio.pickImage()
    if (!('cancelled' in result)) await setReferencePhoto(target, result.dataUrl)
  })
  const pickLineArtPhoto = () => run(async () => {
    const selected = await androidStudio.pickImage()
    if ('cancelled' in selected) return
    const photo = await stageStudio2Image(selected.dataUrl)
    if (active.current) {
      setSketchForm(form => form && ({ ...form, conversion: { photo } }))
      setGenerationError('')
    }
  })
  const generateLineArt = () => run(async () => {
    const photo = sketchForm?.conversion?.photo
    const current = latest.current!.draft
    const plan = planPhotoLineArt({ photo: photo?.image, model: toolGptModel(current), quality: current.quality })
    if (!photo) return
    setLineArtPending(true)
    setSketchForm(form => form?.conversion && ({ ...form, conversion: { photo } }))
    try {
      const response = await androidStudio.generate({ provider: 'gpt', ...plan, images: [photo.value] })
      const result = await stagePhotoLineArt(response?.dataUrl)
      if (active.current) {
        setSketchForm(form => form?.conversion && ({ ...form, conversion: { ...form.conversion, result } }))
      }
    } finally {
      if (active.current) setLineArtPending(false)
    }
  }, true)
  const markLineArtPreview = (resultId: string, status: 'ready' | 'failed') => setSketchForm(form => {
    const conversion = form?.conversion
    if (!form || conversion?.result?.original.image.id !== resultId || conversion.previewStatus === status) return form
    return { ...form, conversion: { ...conversion, previewStatus: status } }
  })
  const acceptLineArt = () => run(async () => {
    const conversion = sketchForm?.conversion
    const result = conversion?.result
    if (!result || conversion.previewStatus !== 'ready') return
    await persist(latest.current!, [result.master])
    if (active.current) {
      setSketchForm(form => form && ({ ...form, sketch: result.master.image, candidate: undefined, conversion: undefined }))
      setGenerationError('')
      toast.success('已用作形体线稿')
    }
  })
  const saveAsset = async (stayAndManage = false) => {
    let savedSelection: CharacterVersionSelection | undefined
    await run(async () => {
    if (!editor?.confirmed || !editor.reviewBody || !editor.master || !editor.identity || !editor.name.trim())
      throw Error('请填写名称并确认身份、造型母版和形体快照')
    if (editor.shape && !editor.reviewShape) throw Error('请确认形体基准图是同一目标人物，且能看清身体轮廓')
    const prior = latest.current!
    const existing = prior.assets.find(asset => asset.id === editor.assetId)
    if (editor.assetId && (!existing || !existing.versions.some(v=>v.number===editor.baseVersion))) throw Error('所选角色或基础版本已不可用，请重新选择')
    const candidate = editor.sketchCandidate
    const stagedImport = editor.imported?.photo
    const photos = (candidate ? [candidate.original, candidate.master] : stagedImport
      && [editor.master.id, editor.identity.id, editor.shape?.id].includes(stagedImport.image.id) ? [stagedImport] : [])
      .filter((photo, index, all) => all.findIndex(item => item.image.id === photo.image.id) === index)
    const inputs = [editor.master, editor.identity, ...(editor.shape ? [editor.shape] : []),
      ...(candidate ? [candidate.sources.sketch, candidate.sources.portrait, candidate.sources.outfit] : [])]
    await Promise.all(inputs.filter(image => !photos.some(photo => photo.image.id === image.id)).map(image => readStudio2Image(image)))
    const version = makeCharacterVersion({ master: editor.master, identity: editor.identity, shape: editor.shape, body: editor.body,
      sourceHistoryId: editor.sourceHistoryId, sketchSources: candidate?.sources ?? editor.inheritedSketchSources }, existing)
    const asset = { id: existing?.id ?? crypto.randomUUID(), name: editor.name.trim(), description: editor.description.trim(),
      versions: [...(existing?.versions ?? []), version] }
    await persist({ ...prior, assets: [asset, ...prior.assets.filter(a => a.id !== asset.id)],
      draft: { ...prior.draft, assetId: asset.id, version: version.number } }, photos)
    savedSelection = { assetId: asset.id, version: version.number }
    if (active.current) { setEditor(undefined); setSketchForm(undefined); setImportTargetOpen(false); setLastRun(''); setManagementSelection(savedSelection); toast.success(`已保存人物母版 v${version.number}`) }
    })
    if (!active.current || !savedSelection || !importTask) return
    if (stayAndManage) void navigate({ to: '/characters', search: savedSelection, replace: true })
    else leaveAssetTask()
  }
  const selected = assetMode ? managementSelection ?? state?.draft : state?.draft
  const asset = state?.assets.find(a => a.id === selected?.assetId)
  const version = asset?.versions.find(v => v.number === selected?.version)
  const draft = state?.draft
  const outfitSource = draft?.outfit
  const outfitCacheSource = !assetMode && draft?.outfitMode === 'style-only' && draft.changes.includes('outfit')
    && outfitSource && ![version?.master?.id, version?.identity?.id, version?.shape?.id].includes(outfitSource.id)
    ? outfitSource : undefined
  useEffect(() => {
    if (!outfitCacheSource) return
    let current = true
    void readStudio2Image(outfitCacheSource).then(image => current
      ? androidStudio.extractOutfitStyle({ image, cachedOnly: true }) : undefined).then(result => {
      if (current && !op.current && result?.fields && result.cached && describeOutfitStyle(result.fields)) {
        const suggestion = { imageId: outfitCacheSource.id, fields: result.fields, cached: true }
        setOutfitSuggestion(previous => previous?.imageId === outfitCacheSource.id ? previous : suggestion)
      }
    }).catch(() => { /* A local cache miss or read error never triggers model usage here. */ })
    return () => { current = false }
  }, [outfitCacheSource])
  const planned = useMemo(() => {
    if (!draft) return {}
    try { return { plan: planFixedEdit(draft, version) } }
    catch (failure) { return { problem: failure instanceof Error ? failure.message : '无法构建本次请求' } }
  }, [draft, version])
  const show = (image: StoredImage) => setPreview({ image })
  const showHistory = (historyId: string) => setPreview({ historyId })
  const deleteHistory = (id: string) => run(async () => {
    const prior = latest.current!
    const history = prior.history.filter(item => item.id !== id)
    if (history.length === prior.history.length) return
    // Remove only the history entry. Image blobs can still be shared with assets or drafts.
    try { await persist({ ...prior, history }) }
    catch { toast.error('删除失败，记录未更改。请检查本机存储后重试。'); return }
    if (!active.current) return
    setLastRun(previous => previous === id ? '' : previous)
    setPreview(previous => previous && 'historyId' in previous && previous.historyId === id ? undefined : previous)
    toast.success('已删除本机生成记录')
  })
  const stepHistory = (direction: -1 | 1) => setPreview(previous => {
    if (!previous || !('historyId' in previous)) return previous
    const records = latest.current?.history ?? []
    const index = records.findIndex(item => item.id === previous.historyId)
    const next = index >= 0 ? records[index + direction] : undefined
    return next ? { historyId: next.id } : previous
  })
  const copyPrompt = (prompt: string) => {
    void copyStudioPrompt(prompt).then(() => toast.success('已复制提示词'), () => toast.error('无法写入剪贴板，请从提示词预览手动复制'))
  }
  const startVersion = () => {
    if (!version || !asset) return
    setSketchForm(undefined)
    setPresets(bodyPresets)
    setEditor({ assetId: asset.id, baseVersion: version.number, inheritedSketchSources: version.sketchSources, name: asset.name, description: asset.description, master: version.master, identity: version.identity, shape: version.shape,
      body: version.body ?? defaultBodyProfile(false), confirmed: false, reviewBody: false, sourceHistoryId: version.sourceHistoryId })
  }
  const generateSketch = () => run(async () => {
    const current = latest.current!.draft
    const plan = planSketchMaster({ sketch: sketchForm?.sketch, portrait: sketchForm?.sketchPortrait,
      outfit: sketchForm?.sketchOutfit, model: toolGptModel(current), quality: current.quality })
    const images = await Promise.all(plan.images.map(image => readStudio2Image(image)))
    const { dataUrl } = await androidStudio.generate({ provider: 'gpt', model: plan.model, size: plan.size, quality: plan.quality,
      images, prompt: plan.prompt })
    const { original, master } = await stageSketchMasterResult(dataUrl)
    const [sketch, portrait, outfit] = plan.images
    if (active.current) setSketchForm(form => form && ({ ...form, candidate: { original, master, sources: {
      sketch, portrait, outfit, original: original.image, prompt: plan.prompt, model: plan.model, quality: plan.quality, size: plan.size,
    } } }))
  }, true)
  const editorTargetName = (target: Editor) => state?.assets.find(row => row.id === target.assetId)?.name ?? target.name
  const reviewSketch = (candidate: SketchCandidate) => {
    if (!sketchForm) return
    const target = sketchForm.target
    setEditor({ ...target, master: candidate.master.image, identity: target.identity ?? candidate.master.image,
      confirmed: false, reviewBody: false, sourceHistoryId: undefined, inheritedSketchSources: undefined, sketchCandidate: candidate })
  }
  const prepareEdit = async (current: Studio2Draft) => {
    const plan = planFixedEdit(current, version)
    const images = await Promise.all(plan.references.map(ref => readStudio2Image(ref.image)))
    return { ...plan, submission: { ...plan.request, images } }
  }
  const generate = () => run(async () => {
    const prior = latest.current!
    if (!version || !asset) throw Error('请先选定人物资产')
    const { prompt, references, submission } = await prepareEdit(prior.draft)
    const { dataUrl } = await androidStudio.generate(submission)
    let saved
    try { saved = await stageStudio2Image(dataUrl, true) }
    catch { throw Error('已收到生成结果，但无法在本机处理图片。再次生成会发起新请求。') }
    const record = { id: crypto.randomUUID(), createdAt: Date.now(), assetName: asset.name, version,
      draft: prior.draft, references, prompt, result: saved.image }
    let entries: [string, unknown][] = []
    let backupProblem = false
    try { entries = await remoteBackupEntries(code => studio2BackupMetadata(record, code), saved.value) }
    catch { backupProblem = true }
    const next = { ...prior, history: [record, ...prior.history] }
    try {
      try { await persist(next, [saved], entries) }
      catch (failure) {
        if (!entries.length) throw failure
        await persist(next, [saved])
        backupProblem = true
      }
    }
    catch { throw Error('图片已生成，但未能保存到本机历史。请检查存储空间。再次生成会发起新请求。') }
    if (backupProblem) toast.error('已保存本机历史，但这张图未加入远程备份队列')
    else if (entries.length) wakeRemoteBackups()
    if (active.current) { setLastRun(record.id); showHistory(record.id) }
  }, true)

  const discardAgentResult = async (sourceId: string, record: AgentRecord, note: string): Promise<AgentRecord> => {
    if (op.current || !latest.current) throw Error('已有操作在进行，请稍后重试')
    if (record.sourceId !== sourceId) throw Error('优化记录不匹配，未删除任何记录')
    op.current = true; setBusy(true)
    try {
      const discarded = discardAgentCandidate(latest.current, record, note)
      // One IndexedDB transaction removes the history entry AND saves failed feedback.
      // Never delete blobs or remote backups: other assets/drafts may still use the image.
      await persist(discarded.state, [], [agentRecordEntry(discarded.record)])
      if (active.current) {
        setLastRun(previous => previous === record.candidateId ? '' : previous)
        setPreview(previous => previous && 'historyId' in previous && previous.historyId === record.candidateId ? undefined : previous)
        toast.success('无效候选已从生成历史删除，失败经验已保存')
      }
      return discarded.record
    } finally { op.current = false; if (active.current) setBusy(false) }
  }

  const generateAgentCandidate = async (sourceId: string, optimization: AgentRecord): Promise<AgentRecord> => {
    if (op.current || !latest.current) throw Error('已有操作在进行')
    op.current = true; setBusy(true)
    try {
      const prior = latest.current
      const parent = prior.history.find(row=>row.id===sourceId)
      if (!parent) throw Error('原始生成记录已不可用')
      const images = await Promise.all(parent.references.map(ref=>readStudio2Image(ref.image)))
      const request = buildAgentGeneration(optimization,parent,images)
      const {dataUrl} = await androidStudio.generate(request)
      const saved = await stageStudio2Image(dataUrl,true)
      const record: Studio2History = {...parent,id:crypto.randomUUID(),createdAt:Date.now(),prompt:request.prompt,result:saved.image}
      const finished = {...optimization,candidateId:record.id}
      let backupProblem=false
      let queue: [string,unknown][]=[]
      try { queue=await remoteBackupEntries(code=>studio2BackupMetadata(record,code),saved.value) }
      catch { backupProblem=true }
      const next={...prior,history:[record,...prior.history]}
      try { await persist(next,[saved],[agentRecordEntry(finished),...queue]) }
      catch {
        if (!queue.length) throw Error('图片已生成，但无法保存候选图和优化记录，请先核对用量。')
        await persist(next,[saved],[agentRecordEntry(finished)])
        backupProblem=true
      }
      if (backupProblem) toast.error('候选图已保存在本机，但未加入远程备份队列')
      else if (queue.length) wakeRemoteBackups()
      if (active.current) setLastRun(record.id)
      return finished
    } catch(failure) {
      throw Error(androidGenerationError(failure,failure instanceof Error?failure.message:'生成候选图失败，未自动重试。'))
    } finally { op.current=false; if(active.current) setBusy(false) }
  }

  if (!state || !draft) return <div className={panel}>
    <h1>合成台 2</h1><p role="status">{error || '正在读取本机人物资产…'}</p>
    {error && <Button onClick={() => void load().catch(() => setError('读取本机人物资产失败，请重试'))}>重试</Button>}
  </div>
  const conversion = sketchForm?.conversion
  const shownLineArt = conversion?.result?.original
  const outfitStyleOnly = draft.outfitMode === 'style-only'
  const outfitPoseConflict = studio2OutfitPoseConflict(draft)
  const visibleSuggestion = outfitStyleOnly && draft.changes.includes('outfit') && draft.outfit && outfitSuggestion?.imageId === draft.outfit.id ? outfitSuggestion : undefined
  const extractOutfit = () => run(async () => {
    const source = latest.current?.draft.outfit
    if (!source) return
    setOutfitExtractError('')
    if ([version?.master?.id, version?.identity?.id, version?.shape?.id].includes(source.id)) {
      setOutfitExtractError('这张服饰图同时是人物基准图。请另选服饰参考，人物基准图不会用于识图。')
      return
    }
    setExtractingOutfit(true)
    try {
      const result = await androidStudio.extractOutfitStyle({ image: await readStudio2Image(source) })
      if (!result?.fields || !describeOutfitStyle(result.fields)) throw Error('没有识别到可确认的服饰细节。')
      if (active.current && latest.current?.draft.outfit?.id === source.id) setOutfitSuggestion({ imageId: source.id, fields: result.fields, cached: result.cached })
    } catch (cause) {
      const message = cause instanceof Error ? cause.message
        : cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string' ? cause.message : undefined
      if (active.current) setOutfitExtractError(message || '自动提取失败，原说明未改动。')
    } finally { if (active.current) setExtractingOutfit(false) }
  })

  const editText = (key: Change, value: string) => updateDraft({ descriptions: { ...draft.descriptions, [key]: value } })
  const galleryButton = (slot: 'portrait' | 'costume' | 'pose', target: PickTarget, label: string) =>
    <Button type="button" disabled={busy} variant="outline"  onClick={() => setGallery({ slot, target })}>{label}</Button>
  const thumb = (image: StoredImage, label: string, onOpen = show) => <Studio2Thumb key={image.id + label} image={image} label={label} onOpen={onOpen} />
  const editorReference = (image: StoredImage, label: string) => {
    const pending = editor?.imported?.photo
    if (pending?.image.id !== image.id) return thumb(image, label)
    return <button type="button" className="grid min-w-0 gap-1 rounded-lg border p-1 text-xs"
      onClick={() => setPreview({ image, localUrl: pending.value })}>
      <img src={pending.thumb} alt={label} className="aspect-square w-full rounded-md object-contain" />
      <span>{label}</span>
    </button>
  }
  const editSummary: string[] = [...coreChanges, ...secondaryChanges].filter(key => draft.changes.includes(key)).map(shotLabel)
  if (draft.modestCoverage === true) editSummary.push('必要衣物遮盖')
  const followsPoseFraming = planned.plan?.references.some(ref => ref.roles.includes('pose')) && draft.followPoseFraming === true
  const settingsLink = <Link to="/settings" search={{ from: 'studio2', provider: provider.id }} className="underline">打开厂商设置</Link>
  const renderChange = (key: Change) => <div key={key} className="space-y-2 rounded-lg border px-3 pb-2">
    <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input ref={key === 'pose' ? poseControl : undefined} aria-label={shotLabel(key)} type="checkbox" className="size-4 shrink-0 scroll-mt-28" checked={draft.changes.includes(key)}
      onChange={e => {
        const checked = e.currentTarget.checked
        updateDraft({ changes: checked ? [...draft.changes, key] : draft.changes.filter(k => k !== key),
          ...(!checked && key === 'pose' ? { followPoseFraming: false, uprightPose: false } : {}) })
      }} />
      {shotLabel(key)}
      <span className="ml-auto text-xs font-normal text-muted-foreground">{draft.changes.includes(key) ? '本次修改' : '沿用母版'}</span>
    </label>
    {draft.changes.includes(key) && <>
      {key === 'outfit' && <label className="grid gap-1 text-sm">换装方式<select className={field}
        value={outfitStyleOnly ? 'style-only' : 'image'}
        onChange={e => {
          setOutfitSuggestion(undefined)
          setOutfitExtractError('')
          updateDraft({ outfitMode: e.currentTarget.value === 'style-only' ? 'style-only' : 'image' })
        }}>
        <option value="image">按图换装</option>
        <option value="style-only">只取款式（仅文字）</option>
      </select></label>}
      {key === 'outfit' && outfitStyleOnly ? <>
        <Textarea aria-label="款式描述" value={draft.outfitStyle ?? ''}
          placeholder="例如：高腰水洗蓝牛仔喇叭裤，明线缝制，膝下裤管放开"
          maxLength={1000} onChange={e => updateDraft({ outfitStyle: e.currentTarget.value })} />
        <p className="text-xs text-muted-foreground">选择已识别的服饰图会直接显示本机识别结果，可核对后采用。新图可点自动提取，或自行填写。换装只发送确认后的款式文字，不发送服饰图。</p>
        <Button type="button" variant="outline" disabled={!draft.outfit || !!visibleSuggestion} onClick={() => void extractOutfit()}>
          {extractingOutfit ? '正在提取…' : '自动提取款式'}
        </Button>
        <p className="text-xs text-muted-foreground">只有点击提取且本机没有该图的识别结果时，才把服饰图发给 OpenAI 视觉模型，可能产生费用。不上传人物母版，不生图。</p>
        {outfitExtractError && <p role="alert" className="text-sm text-destructive">{outfitExtractError}</p>}
        {visibleSuggestion && <div className="space-y-2 rounded-lg border p-2">
          <p className="text-sm font-medium">检查识别结果{visibleSuggestion.cached ? '（本机缓存）' : ''}</p>
          {(Object.keys(OUTFIT_STYLE_LABELS) as Array<keyof OutfitStyleFields>).map(part => <label key={part} className="block space-y-1 text-xs">
            <span>{OUTFIT_STYLE_LABELS[part]}</span>
            <Textarea aria-label={OUTFIT_STYLE_LABELS[part]} maxLength={180} value={visibleSuggestion.fields[part] ?? ''}
              onChange={e => setOutfitSuggestion({ ...visibleSuggestion, fields: { ...visibleSuggestion.fields, [part]: e.currentTarget.value } })} />
          </label>)}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!describeOutfitStyle(visibleSuggestion.fields)} onClick={() => {
              updateDraft({ outfitStyle: describeOutfitStyle(visibleSuggestion.fields) })
              setOutfitSuggestion(undefined)
            }}>采用款式</Button>
            <Button type="button" variant="ghost" onClick={() => setOutfitSuggestion(undefined)}>取消采用</Button>
          </div>
          {draft.outfitStyle && <p className="text-xs text-muted-foreground">采用后会替换当前款式描述。</p>}
        </div>}
      </> : key !== 'pose' && <Textarea aria-label={shotLabel(key) + '目标'} value={draft.descriptions[key] ?? ''} placeholder="仅填写本项要怎样修改"
        maxLength={1000} onChange={e => editText(key, e.currentTarget.value)} />}
      {key === 'outfit' && draft.changes.includes('pose') && (outfitPoseConflict
        ? <p className="text-sm text-destructive">{outfitPoseConflict}</p>
        : <p className="text-xs text-muted-foreground">同时换动作时，这里只写服饰。动作在「姿势」一栏指定，不要在这里要求保留母版原动作。</p>)}
      {(key === 'outfit' || key === 'pose') && <div className="flex flex-wrap items-center gap-2">
        {draft[key] && <div className="w-20">{thumb(draft[key], key === 'outfit' && outfitStyleOnly ? '换装时不发送' : key === 'pose' ? '姿势参考图' : '本次参考')}</div>}
        <Button type="button" variant="secondary" onClick={() => setSourcePicker({
          target: key, library: key === 'outfit' ? 'costume' : 'pose',
          label: key === 'outfit' ? (outfitStyleOnly ? '服饰对照图' : '服饰参考图') : '姿势参考图',
          remove: draft[key] ? () => {
            if (key === 'outfit') { setOutfitSuggestion(undefined); setOutfitExtractError('') }
            updateDraft({ [key]: undefined, ...(key === 'pose' ? { followPoseFraming: false } : {}) })
          } : undefined,
        })}>{draft[key] ? '更换' : '选择'}{key === 'outfit' ? (outfitStyleOnly ? '服饰对照图' : '服饰图') : '姿势图'}</Button>
        {key === 'outfit' && !outfitStyleOnly && <p className="basis-full text-xs text-muted-foreground">优先用平铺服饰图，减少服饰模特对体型的影响。</p>}
      </div>}
      {key === 'pose' && <>
        <Textarea aria-label="姿势目标" value={draft.descriptions.pose ?? ''} placeholder="可用文字描述，或补充姿势参考"
          maxLength={1000} onChange={e => editText('pose', e.currentTarget.value)} />
        <details className="space-y-2 rounded-lg border px-2 pb-1">
          <summary className="min-h-11 cursor-pointer py-3 text-xs">
            朝向与取景 · {STUDIO2_POSE_FACINGS[draft.poseFacing ?? 'auto']} · {draft.pose && draft.followPoseFraming ? '跟随姿势图' : '沿用母版'}{draft.uprightPose === true ? ' · 人物直立' : ''}
          </summary>
        <label className="grid gap-1 text-sm">人物朝向
          <select className={field} value={draft.poseFacing ?? 'auto'} onChange={e => {
            const facing = e.currentTarget.value
            updateDraft({ poseFacing: facing === 'rear' || facing === 'rear-lookback' ? facing : undefined })
          }}>
            {Object.entries(STUDIO2_POSE_FACINGS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <p className="text-xs text-muted-foreground">只控制人物相对镜头的朝向，不改变机位、裁切或母版体型。</p>
        {draft.pose && <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.followPoseFraming === true}
            onChange={e => updateDraft({ followPoseFraming: e.currentTarget.checked })} />
          生成取景：跟随姿势图
        </label>}
        <p className="text-xs text-muted-foreground">{draft.pose && draft.followPoseFraming
          ? '保留姿势图的机位、景别及裁切，半身不补全。'
          : '仅换动作，保留母版机位、景别和裁切。'}</p>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={draft.uprightPose === true}
            onChange={e => updateDraft({ uprightPose: e.currentTarget.checked })} />
          人物直立（不倚靠）
        </label>
        <p className="text-xs text-muted-foreground">只约束站姿与落地支撑，不改变人物朝向或取景。</p>
        <p className="text-xs text-muted-foreground">参考图未展示、但新视角会看到的衣面会按当前款式保守补全，不额外露肤，不扩大取景。</p>
        </details>
      </>}
    </>}
  </div>
  const taskOnly = assetMode && (importTask || Boolean(editor || sketchForm))
  const chooseManagement = (next: CharacterVersionSelection) => {
    if (assetMode) setManagementSelection(next)
    else updateDraft(next)
  }
  const cancelEditor = () => {
    setEditor(undefined); setSketchForm(undefined); setImportTargetOpen(false); setError('')
    if (importTask) leaveAssetTask()
  }
  return <>
    {assetMode ? <header className="space-y-1">
      <div className="flex items-center justify-between gap-2"><h1 className="text-xl font-semibold">{taskOnly ? '人物母版表单' : '人物资产管理'}</h1>
        <Button type="button" variant="outline" disabled={busy} onClick={taskOnly ? cancelEditor : leaveAssetTask}>{taskOnly ? '取消' : '返回'}</Button></div>
      {!taskOnly && <p className="text-sm text-muted-foreground">统一管理人物版本、参考和已确认视角。不会自动生成。</p>}
      {importTask && !editor && !sketchForm && !error && <p role="status" className="text-sm text-muted-foreground">正在带入本机成图…</p>}
    </header> : <header className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <h1 className="min-w-0 text-xl font-semibold">合成台 2</h1>
        <Button type="button" variant="outline" className="min-h-11 shrink-0" aria-controls="studio2-generation-history" onClick={() => {
          const history = resultHistory.current
          if (!history) return
          history.open = true
          history.scrollIntoView({ block: 'start' })
        }}>生成历史</Button>
      </div>
      <p className="text-sm text-muted-foreground">用同一人物母版，换姿势、服饰和背景。</p>
    </header>}
    {error && <p role="alert" className="rounded-lg border border-destructive/50 p-2 text-sm text-destructive">{error}</p>}
    {!taskOnly && <section className="min-w-0 space-y-3 rounded-lg border p-3" aria-labelledby="studio2-master-heading">
      <h2 id="studio2-master-heading" className="text-sm font-semibold">造型母版</h2>
      {!state.assets.some(row => row.versions.length) ?
        <p className="text-sm text-muted-foreground">本机还没有已保存的造型母版。请在人物资产管理中创建。</p> :
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words text-sm" aria-label="当前母版版本">
            {asset && version ? asset.name + (asset.versions.length === 1 ? ` · V${version.number}` : '') : '尚未选用母版'}
          </p>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {asset && version && <AndroidCharacterVersionStepper versions={asset.versions} current={version.number}
              disabled={busy} onChange={number => chooseManagement({ assetId: asset.id, version: number })} />}
            <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={busy}
              onClick={() => setVersionPickerOpen(true)}>{asset && version ? '换母版' : '选择母版版本'}</Button>
          </div>
        </div>}
      {versionPickerOpen && <AndroidCharacterVersionPicker assets={state.assets} selected={{ assetId: selected?.assetId ?? '', version: selected?.version ?? 0 }}
        onClose={() => setVersionPickerOpen(false)}
        onSelect={next => { chooseManagement(next); setVersionPickerOpen(false) }}
        onClear={() => { chooseManagement({ assetId: '', version: 0 }); setVersionPickerOpen(false) }} />}
      {version && <div key={JSON.stringify([asset?.id, version.number])} className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="当前版本的参考图">
        <AndroidCharacterReferencePreview label="造型母版" image={version.master} />
        <AndroidCharacterReferencePreview label="身份图" image={version.identity} note={version.identity.id === version.master.id ? '与母版同图' : undefined} />
        <AndroidCharacterReferencePreview label="形体基准" image={version.shape} note={!version.shape ? '沿用造型母版' : undefined} />
      </div>}
      {!assetMode && <Button asChild variant="outline" className="min-h-11"><Link to="/characters" search={{ from: 'studio2', assetId: asset?.id, version: version?.number }}>管理人物资产</Link></Button>}
      {!assetMode && <details className="space-y-2 rounded-lg border px-3 pb-2">
        <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">
          生成设置
          <span className="ml-2 break-words text-xs font-normal text-muted-foreground">{[provider.name, provider.models.find(model => model.value === draft.model)?.label ?? draft.model, ...(provider.id === 'gpt' ? [draft.size, draft.quality] : [])].filter(Boolean).join(' · ')}</span>
        </summary>
        <fieldset disabled={busy} className="grid min-w-0 grid-cols-2 gap-2 text-sm">
          <label className="grid min-w-0 gap-1">生图厂商<select className={field} value={provider.id}
            onChange={e => selectProvider(e.currentTarget.value)}>
            {ANDROID_PROVIDERS.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select></label>
          <label className="grid min-w-0 gap-1">生图模型<select className={field} value={draft.model}
            onChange={e => { updateDraft({ model: e.currentTarget.value }); setGenerationError('') }}>
            {provider.models.map(model => <option key={model.value} value={model.value}>{model.label}</option>)}
          </select></label>
        </fieldset>
        {provider.id === 'gpt' && <fieldset disabled={busy} className="grid min-w-0 grid-cols-2 gap-2 text-sm">
          <legend className="text-xs text-muted-foreground">OpenAI 输出参数</legend>
          <label>尺寸<select className={field} value={draft.size} onChange={e => updateDraft({ size: e.currentTarget.value })}>
            {MODEL_SIZES.map(size => <option key={size}>{size}</option>)}</select></label>
          <label>质量<select className={field} value={draft.quality} onChange={e => updateDraft({ quality: e.currentTarget.value })}>
            {MODEL_QUALITIES.map(quality => <option key={quality}>{quality}</option>)}</select></label>
        </fieldset>}
      </details>}
    </section>}
    {assetMode && <section className="min-w-0 space-y-2 rounded-lg border p-3" aria-label="人物资产管理">
      {/* Direct import entry never renders management lists or the original synthesis form. */}
      {!taskOnly && <>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1 rounded-md border p-2">
            <Button type="button" className="min-h-11 w-full" variant={version ? 'outline' : 'default'}
              disabled={busy} onClick={startEditor}>新建人物</Button>
            <p className="text-xs text-muted-foreground">创建独立人物，从 V1 开始。</p>
          </div>
          {asset && version && <div className="min-w-0 space-y-1 rounded-md border p-2">
            <Button type="button" className="h-auto min-h-11 w-full whitespace-normal break-all text-center"
              disabled={busy} onClick={startVersion}>给「{asset.name}」新增版本</Button>
            <p className="text-xs text-muted-foreground">沿用当前 V{version.number} 的资料，不覆盖旧版本。</p>
          </div>}
        </div>
        {!version && state.assets.length > 0 && <p className="text-xs text-muted-foreground">先在上方选择母版版本，再为已有角色新增版本。</p>}
        {state.assets.length > 0 && <details className="rounded-lg border px-2 pb-2">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">所有人物（{state.assets.length}）</summary>
          <div className="grid gap-2 sm:grid-cols-2">{state.assets.filter(row=>row.versions.length).map(row => <Button key={row.id} variant={row.id===asset?.id?'secondary':'outline'} className="min-h-11 h-auto justify-between whitespace-normal" onClick={()=>setManagementSelection({assetId:row.id,version:row.versions.at(-1)!.number})}><span className="break-all">{row.name}</span><span className="shrink-0 text-xs">V{row.versions.at(-1)!.number}</span></Button>)}</div>
        </details>}
        {asset && version && <details className="min-w-0 space-y-2 rounded-lg border px-2 open:pb-2">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">查看当前人物</summary>
          <AndroidCharacterArchive asset={asset} version={version} disabled={busy} />
          <p className="text-xs font-medium">身份、形体与版本 · V{version.number}</p>
          <p className="text-xs text-muted-foreground">{version.shape ? '该版本以单独的形体基准图为准。' : '未设单独形体基准，沿用造型母版。'}</p>
          {version.sketchSources && <details>
            <summary className="cursor-pointer text-sm">查看线稿与生成来源</summary>
            <div className="grid grid-cols-2 gap-2">
              {thumb(version.sketchSources.sketch, '生成所用线稿')}{thumb(version.sketchSources.original, '候选原图')}
              {thumb(version.sketchSources.portrait, '原始人像参考')}{thumb(version.sketchSources.outfit, '原始服饰参考')}
            </div>
            <pre className="whitespace-pre-wrap break-words text-xs">{version.sketchSources.prompt}</pre>
          </details>}
          {asset.description && <p className="text-sm">{asset.description}</p>}
          <div className="text-xs text-muted-foreground">{version.body?.enabled ? `本地形体快照：${version.body.headRatio.toFixed(1)} 头身 · ${version.body.bodyType}（不发送）` : '未启用形体文字快照'}</div>
        </details>}
        {asset && version && <CharacterViewManager key={JSON.stringify([asset.id,version.number,version.master.id])} asset={asset} version={version} settings={draft}/>}
      </>}
      {editor && <fieldset ref={editorPanel} aria-label="母版编辑" disabled={busy} className="scroll-mt-24 space-y-3 rounded-lg border p-2">
        <legend className="px-1 text-sm font-semibold">{editor.assetId ? '新增版本' : '新建人物'}</legend>
        {editor.assetId && <p className="break-all text-sm">基于「{editorTargetName(editor)}」V{editor.baseVersion}。只替换需要更新的图片，旧版本不受影响。</p>}
        {!editor.assetId && <p className="text-sm">保存后会创建独立人物的 V1。</p>}
        {editor.imported && <div className="space-y-2 rounded-lg border p-2">
          <p className="text-sm">历史图已带入。{editor.assetId ? `保存到「${state.assets.find(row => row.id === editor.assetId)?.name}」的新版本（基于 V${editor.imported.baseVersion}）` : '保存为新角色'}。</p>
          {state.assets.some(row => row.versions.length) && <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant={!editor.assetId?'secondary':'outline'} className="min-h-11" disabled={!editor.assetId} onClick={()=>pickImportTarget()}>新建人物</Button>
            <Button type="button" variant={editor.assetId?'secondary':'outline'} className="min-h-11 whitespace-normal" onClick={()=>setImportTargetOpen(true)}>给已有母版新增版本</Button>
            <Button variant="outline" type="button" className="min-h-11 col-span-2" onClick={() => setImportTargetOpen(true)}>更改保存对象</Button>
          </div>}
          {importTargetOpen && <AndroidCharacterVersionPicker assets={state.assets}
            selected={{ assetId: editor.assetId ?? '', version: editor.imported.baseVersion }}
            onClose={() => setImportTargetOpen(false)} onSelect={pickImportTarget} onClear={() => pickImportTarget()}
            purpose="save-new-version" />}
        </div>}
        <label className="grid gap-1 text-sm">人物名称<Input value={editor.name} maxLength={60} onChange={e => setEditor({ ...editor, name: e.currentTarget.value })} /></label>
        <label className="grid gap-1 text-sm">本地描述<Input value={editor.description} maxLength={160} onChange={e => setEditor({ ...editor, description: e.currentTarget.value })} /></label>
        {editor.assetId && <p className="text-xs text-muted-foreground">人物名称和描述由所有版本共用。</p>}
        <div className="grid grid-cols-2 gap-2">
          {editor.sketchCandidate ? <img src={editor.sketchCandidate.master.value} alt="造型母版" className="w-full rounded-md" />
            : editor.master && editorReference(editor.master, '造型母版')}
          {editor.identity && editor.identity.id !== editor.sketchCandidate?.master.image.id && editorReference(editor.identity, '身份参考')}
        </div>
        <p className="text-xs text-muted-foreground">造型母版是编辑底图。选了单独的身份图，脸和发型按身份图；同图则保留母版身份。母版衣物遮挡多时，可另选形体基准。</p>
        <div className="flex flex-wrap gap-2">
          {!editor.sketchCandidate && <Button variant="outline" type="button"
            onClick={() => setSourcePicker({ target: 'master', label: '造型母版' })}>{editor.master ? '更换造型母版' : '选择造型母版'}</Button>}
          <Button variant="outline" type="button"
            onClick={() => setSourcePicker({ target: 'identity', label: '身份图', library: 'portrait' })}>选择身份图</Button>
          {editor.master && <Button variant="outline" type="button" onClick={() => setEditor({ ...editor, identity: editor.master, confirmed: false })}>母版兼作身份图</Button>}
          {editor.sketchCandidate && <Button variant="outline" type="button" onClick={() =>
            setEditor({ ...editor, identity: editor.sketchCandidate?.sources.portrait, confirmed: false })}>后续沿用库里的人像参考</Button>}
        </div>
        <div className="space-y-2 rounded-lg border p-2">
          <p className="text-sm font-medium">形体基准（可选）</p>
          <p className="text-xs text-muted-foreground">建议使用同一目标人物的自然全身站姿，手臂稍离身体，穿普通不透明、轮廓清楚且不压缩身体的衣服。只参考形体，其他属性仍由各自的图片决定。</p>
          <div className="flex flex-wrap items-start gap-2">
            <Button variant="outline" type="button" onClick={() => setSourcePicker({ target: 'shape', label: '形体基准图',
              remove: editor.shape ? () => setEditor({ ...editor, shape: undefined, reviewShape: false }) : undefined,
            })}>{editor.shape ? '更换' : '选择'}形体基准图</Button>
          </div>
          {editor.shape && <>
            <div className="w-28">{editorReference(editor.shape, '待确认形体基准')}</div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editor.reviewShape === true}
              onChange={e => setEditor({ ...editor, reviewShape: e.currentTarget.checked })} />我确认这张图是同一目标人物，身体轮廓清楚</label>
          </>}
        </div>
        <details className="rounded-lg border px-2 pb-2">
          <summary className="min-h-11 py-3 cursor-pointer text-sm font-medium">形体快照（仅本地，查看／修改）</summary>
          <AndroidBodyProfile value={editor.body} presets={presets ?? bodyPresets} onPresetsChange={setPresets}
            onChange={body => setEditor({ ...editor, body, reviewBody: false })} disabled={busy} />
        </details>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editor.confirmed}
          onChange={e => setEditor({ ...editor, confirmed: e.currentTarget.checked })} />我确认身份图及母版可作为该版本基准</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editor.reviewBody}
          onChange={e => setEditor({ ...editor, reviewBody: e.currentTarget.checked })} />我已检查形体快照（仅本地保留，不发送）</label>
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="h-auto min-h-11 max-w-full whitespace-normal break-all text-center"
            onClick={() => void saveAsset()}>{editor.assetId ? `保存为「${editorTargetName(editor)}」的新版本` : '保存为新人物'}</Button>
          {importTask && <Button type="button" variant="outline" onClick={() => void saveAsset(true)}>保存并继续完善人物</Button>}
          <Button type="button" variant="outline" onClick={cancelEditor}>取消</Button>
        </div>
      </fieldset>}
      {sketchForm && !editor && <fieldset disabled={busy} className="space-y-3 rounded-lg border p-2">
        <legend className="px-1 text-sm font-semibold">从线稿生成母版</legend>
        <p className="break-all text-sm">{sketchForm.target.assetId
          ? `用于「${editorTargetName(sketchForm.target)}」的新版本（基于 V${sketchForm.target.baseVersion}）` : '用于新人物 V1'}</p>
        <p className="text-xs text-muted-foreground">线稿只定形体，人像只定脸和发型，服饰图只定穿搭。不需要现有母版，默认生成正面全身照片。</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!!sketchForm.conversion} onClick={() => void pick('sketch')}>从相册选全身线稿</Button>
          <Button type="button" variant="outline" disabled={!!sketchForm.conversion} onClick={() => {
            setGenerationError(''); setSketchForm(form => form && ({ ...form, conversion: {} }))
          }}>从照片转线稿</Button>
          {galleryButton('portrait', 'sketchPortrait', '从人像库选身份')}
          {galleryButton('costume', 'sketchOutfit', '从服饰库选穿搭')}
        </div>
        {sketchForm.conversion && <section aria-label="照片转线稿" className="space-y-2 rounded-lg border p-2">
          <p className="text-sm font-medium">照片转线稿</p>
          <p className="text-xs text-muted-foreground">建议选正面全身、轮廓清楚的照片。点击生成只会把这张照片发给 OpenAI，不会发送已选的人像和服饰，可能产生一次图像编辑费用。</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => void pickLineArtPhoto()}>从相册选照片</Button>
            <Button type="button" disabled={!sketchForm.conversion.photo} onClick={() => void generateLineArt()}>
              {lineArtPending ? '正在转线稿…' : shownLineArt ? '重新转线稿' : '生成线稿'}
            </Button>
            <Button type="button" variant="outline" onClick={() => {
              setGenerationError(''); setSketchForm(form => form && ({ ...form, conversion: undefined }))
            }}>关闭转线稿</Button>
          </div>
          {lineArtPending && <p role="status" className="text-sm">正在生成并检查线稿，请稍候…</p>}
          {generationError && <p role="alert" className="select-text whitespace-pre-wrap break-words text-sm text-destructive">转线稿失败：{generationError}</p>}
          {shownLineArt && conversion?.previewStatus === undefined && <p role="status" className="text-sm">线稿已返回，正在加载预览…</p>}
          {conversion?.previewStatus === 'failed' && <p role="alert" className="text-sm text-destructive">线稿预览加载失败，未采用。</p>}
          {conversion?.previewStatus === 'ready' && <p role="status" className="text-sm">线稿生成成功，请核对预览。</p>}
          {sketchForm.conversion.photo && <div className="grid grid-cols-2 gap-2">
            <figure><img src={sketchForm.conversion.photo.value} alt="转线稿所用照片" className="aspect-[2/3] w-full rounded-md object-contain" />
              <figcaption className="text-xs">所用照片</figcaption></figure>
            {shownLineArt && conversion?.previewStatus !== 'failed' && <figure><img src={shownLineArt.value} alt="生成的线稿"
              className="aspect-[2/3] w-full rounded-md bg-white object-contain"
              onLoad={() => markLineArtPreview(shownLineArt.image.id, 'ready')}
              onError={() => markLineArtPreview(shownLineArt.image.id, 'failed')} />
              <figcaption className="text-xs">生成的线稿</figcaption></figure>}
          </div>}
          {shownLineArt && conversion?.previewStatus === 'ready' && <>
            <p className="text-xs text-muted-foreground">模型会重绘，不保证精确描边。先核对肩宽、腰胯和腿长，再采用。采用只替换线稿，不会自动生成母版。</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => void acceptLineArt()}>用作形体线稿</Button>
              <AndroidSaveImage dataUrl={shownLineArt.value} name="角色线稿.png" />
            </div>
          </>}
        </section>}
        <div className="grid grid-cols-3 gap-2">
          {sketchForm.sketch && thumb(sketchForm.sketch, '形体线稿')}
          {sketchForm.sketchPortrait && thumb(sketchForm.sketchPortrait, '人像参考')}
          {sketchForm.sketchOutfit && thumb(sketchForm.sketchOutfit, '服饰参考')}
        </div>
        <p className="text-xs text-muted-foreground">点击生成会将这三张图发送给 OpenAI，使用 OpenAI 模型与当前画质，可能产生费用。线稿只做参考，不保证精确锁定比例。</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={!!sketchForm.conversion || !sketchForm.sketch || !sketchForm.sketchPortrait || !sketchForm.sketchOutfit}
            onClick={() => void generateSketch()}>{busy ? '处理中…' : sketchForm.candidate ? '重新生成候选' : '生成候选母版'}</Button>
          <Button type="button" variant="outline" onClick={() => { setEditor(sketchForm.target); setSketchForm(undefined); setGenerationError('') }}>返回母版编辑</Button>
        </div>
        {!sketchForm.conversion && generationError && <p role="alert" className="select-text whitespace-pre-wrap break-words text-sm text-destructive">{generationError}</p>}
        {!sketchForm.conversion && sketchForm.candidate && <div className="space-y-2">
          <div className="grid grid-cols-2 items-start gap-2">
            {sketchForm.sketch && thumb(sketchForm.sketch, '生成所用线稿')}
            <img src={sketchForm.candidate.original.value} alt="候选母版" className="w-full rounded-md object-contain" />
          </div>
          <p className="text-xs text-muted-foreground">确认候选图的脸、体型和穿搭。采用后仅替换造型母版，已有身份图和形体基准保留；原线稿记录为来源。</p>
          <Button type="button" onClick={() => reviewSketch(sketchForm.candidate!)}>使用此候选图</Button>
          <details><summary className="text-sm">本次提示词</summary><pre className="whitespace-pre-wrap break-words text-xs">{sketchForm.candidate.sources.prompt}</pre></details>
        </div>}
      </fieldset>}
    </section>}
    {!assetMode && <>
    <section className={panel}>
      <h2 className="font-semibold">本次修改</h2>
      <p className="text-xs text-muted-foreground">只启用这张图要改的项目，其余沿用母版。</p>
      <fieldset disabled={busy} className="space-y-3">
        {coreChanges.map(renderChange)}
      </fieldset>
      <details className="space-y-3 rounded-lg border px-3 py-1">
        <summary className="min-h-11 cursor-pointer py-3 text-sm">
          更多拍摄选项{(secondaryChanges.some(key => draft.changes.includes(key)) || draft.modestCoverage) && <span className="ml-2 text-primary">
            已启用：{[...secondaryChanges.filter(key => draft.changes.includes(key)).map(shotLabel), ...(draft.modestCoverage ? ['衣物遮盖'] : [])].join('、')}
          </span>}
        </summary>
        <fieldset disabled={busy} className="space-y-3">
          {secondaryChanges.map(renderChange)}
          <div className="space-y-1 rounded-lg border p-3">
            <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="size-4 shrink-0" checked={draft.modestCoverage === true}
                onChange={e => updateDraft({ modestCoverage: e.currentTarget.checked })} />
              脱敏（衣物遮盖）
            </label>
            <p className="text-xs text-muted-foreground">勾选后，要求用不透明衣物补齐画面内的必要遮盖。不勾选则沿用原规则。</p>
          </div>

          {extraKinds.some(kind => draft.changes.includes(kind)) && <div className="flex flex-wrap gap-2">
            <label className="grid gap-1 text-sm">附加图职责<select className={field} value={draft.changes.includes(extra) ? extra : extraKinds.find(k => draft.changes.includes(k))}
              onChange={e => setExtra(e.currentTarget.value as ExtraKind)}>
              {extraKinds.filter(key => draft.changes.includes(key)).map(key => <option key={key} value={key}>{CHANGES[key]}</option>)}
            </select></label>
            <Button type="button" variant="outline" className="self-end" onClick={() => {
              const target = draft.changes.includes(extra) ? extra : extraKinds.find(k => draft.changes.includes(k))
              if (target) setSourcePicker({ target, label: CHANGES[target] + '附加图' })
            }}>选择附加图</Button>
          </div>}
          {draft.extras.map(ref => <div key={ref.kind} className="flex items-center gap-2">
            <div className="w-24">{thumb(ref.image, CHANGES[ref.kind])}</div>
            <span className="text-xs">{draft.changes.includes(ref.kind) ? '本次采用' : '本次不发送'}</span>
            <Button type="button" variant="ghost" onClick={() => updateDraft({ extras: draft.extras.filter(item => item.kind !== ref.kind) })}>移除附加图</Button>
          </div>)}
        </fieldset>

      </details>
    </section>
    <section className={panel}>
      <h2 id="studio2-request" className="scroll-mt-28 font-semibold">请求预览</h2>
      {planned.plan ? <details>
        <summary className="cursor-pointer text-sm font-medium">查看实际发送的图片和提示词</summary>
        <div className="mt-2 grid grid-cols-3 gap-2">{planned.plan.references.map(({ image, roles }, index) =>
          thumb(image, `图${index + 1} · ${roles.map(role => STUDIO2_ROLE_LABELS[role]).join('、')}`))}</div>
        <Button type="button" variant="outline" className="mt-2 min-h-11" onClick={() => copyPrompt(planned.plan!.prompt)}>复制本次提示词</Button>
        <pre className="mt-2 whitespace-pre-wrap break-words text-xs">{planned.plan.prompt}</pre>
      </details> : <p className="text-sm text-muted-foreground">配置完成后可查看实际请求。</p>}
      <p className="text-xs text-muted-foreground">点击生成仅将上方列出的参考图和提示词发送给 {provider.name}，可能产生费用。</p>
      {lastRun && state.history[0]?.id === lastRun && <div className="w-28">{thumb(state.history[0].result, '最新结果', () => showHistory(lastRun))}</div>}
    </section>
    <details id="studio2-generation-history" ref={resultHistory} className={panel + " scroll-mt-24"}>
      <summary className="cursor-pointer font-semibold">合成台 2 的生成历史（{state.history.length}）</summary>
      {state.history.length === 0 && <p className="text-sm text-muted-foreground">暂无生成记录。</p>}
      {state.history.slice(0, historyLimit).map(item => <article key={item.id}
        ref={revealId === item.id ? revealResultCard : undefined} tabIndex={revealId === item.id ? -1 : undefined}
        className={`flex min-w-0 scroll-mt-36 items-start gap-3 rounded-lg border p-2 ${revealId === item.id ? 'ring-2 ring-primary' : ''}`}>
        <div className="w-28">{thumb(item.result, '生成结果', () => showHistory(item.id))}</div>
        <div className="min-w-0 flex-1 space-y-1 break-words">
          <p className="text-sm">{item.assetName} · v{item.version.number} · {new Date(item.createdAt).toLocaleString()}</p>
          <p className="text-xs text-muted-foreground">{getAndroidProvider(item.draft.provider ?? 'gpt')?.name} · {item.draft.model}</p>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>setAgentSourceId(item.id)}>Agent 优化</Button>
          <StudioResultActions subject={item.assetName}>{close => <>
            <Button type="button" disabled={busy} variant="outline" onClick={() => close(() => { setOutfitSuggestion(undefined); setOutfitExtractError(''); saveDraft(restoreStudio2Draft(item)); window.scrollTo({ top: 0 }) })}>还原当时表单</Button>
            <AndroidHistoryBackupButton source="studio2" id={item.id} disabled={busy}
              readOriginal={() => readStudio2Image(item.result)} build={version => studio2BackupMetadata(item, version)} />
            <Button type="button" variant="outline" onClick={() => copyPrompt(item.prompt)}>复制提示词</Button>
            <Button type="button" disabled={busy} variant="outline" onClick={() => close(() => { void promoteResultVersion(item) })}>保存为人物母版</Button>
            <Button type="button" disabled={busy} variant="outline" onClick={() => { close(); void run(async () => {
              const base = await readStudio2Image(item.result)
              if (active.current) setHeadBase(base)
            }) }}>更换头部</Button>
            <details className="text-xs"><summary className="cursor-pointer">查看当时的图片和提示词</summary>
              <div className="mt-2 grid grid-cols-3 gap-1">{item.references.map(({ image, roles }, i) => thumb(image, `图${i + 1} · ${roles.map(role => STUDIO2_ROLE_LABELS[role]).join('、')}`))}</div>
              <p className="mt-2 text-muted-foreground">这里保留当时实际发送的内容。还原表单后，再生成使用当前规则。</p>
              <pre className="mt-2 whitespace-pre-wrap break-words">{item.prompt}</pre>
            </details>
            <div className="mt-1 grid border-t pt-2">
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="outline" disabled={busy} className="min-h-11 text-destructive">删除</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>删除这条生成记录？</AlertDialogTitle>
                    <AlertDialogDescription>只从合成台 2 的本机历史移除这条记录，不影响人物母版、相册或远端备份。</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="min-h-11">取消</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" className="min-h-11" disabled={busy} onClick={() => { close(); void deleteHistory(item.id) }}>确认删除</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </>}</StudioResultActions>
        </div>
      </article>)}
      {state.history.length > historyLimit && <Button type="button" variant="outline" onClick={() => setHistoryLimit(count => count + 6)}>加载更多</Button>}
    </details>
    <AndroidStudioGenerateDock className="space-y-1">
      <p className="text-sm font-medium" aria-live="polite">本次：{editSummary.length ? '改' + editSummary.join('、') : '尚未选择修改项'}</p>
      {version && <p className="text-xs text-muted-foreground">
        {!draft.changes.includes('outfit') && (draft.modestCoverage === true ? '服饰沿用母版，仅补必要遮盖 · ' : '服饰沿用母版 · ')}
        {version.identity.id !== version.master.id ? '脸和发型按身份参考' : '身份沿用母版'} · {version.shape && version.shape.id !== version.master.id ? '形体按形体基准' : '形体沿用母版'}
        {planned.plan && draft.changes.includes('pose') && (followsPoseFraming ? ' · 跟随姿势图取景' : ' · 沿用母版取景')}
      </p>}
      {!sketchForm && generationError && <p role="alert" className="max-h-28 overflow-auto select-text whitespace-pre-wrap break-words rounded-lg border border-destructive/50 p-2 text-sm text-destructive">{generationError}</p>}
      {!sketchForm && generationError && <AndroidDiagnosticCopy text={generationDiagnostic} />}
      {planned.problem && <p role="status" className="text-xs text-muted-foreground">{planned.problem}</p>}
      {keyStatus === 'missing' && <p className="text-xs">还未保存 {provider.name} API Key。{settingsLink}</p>}
      {keyStatus === 'error' && <p className="text-xs">无法读取 {provider.name} API Key 状态。{settingsLink}</p>}
      {!keyStatus && <p role="status" className="text-xs">正在检查 {provider.name} 的配置…</p>}
      {(() => {
        const disabled = busy || !!editor || !!sketchForm || !!visibleSuggestion || !planned.plan || keyStatus !== 'ready'
        const button = <Button type="button" className="min-h-11 w-full" disabled={disabled}
          onClick={() => void generate()}>{busy ? '处理中…' : '生成图片'}</Button>
        return provider.id === 'gpt' ? <StudioModerationControl scope={[draft, version]} disabled={disabled}
          prepare={async () => (await prepareEdit(latest.current!.draft)).submission}>{button}</StudioModerationControl> : button
      })()}
    </AndroidStudioGenerateDock>
    </>}
    {sourcePicker && <Dialog open onOpenChange={open => { if (!open) setSourcePicker(undefined) }}>
      <DialogContent showCloseButton={false} className="max-h-[85dvh] gap-4 overflow-y-auto" onCloseAutoFocus={event => {
        const action = nextSourceAction.current
        nextSourceAction.current = undefined
        if (action) {
          event.preventDefault()
          window.requestAnimationFrame(() => { if (active.current) action() })
        }
      }}>
        <DialogHeader>
          <DialogTitle>选择{sourcePicker.label}</DialogTitle>
          <DialogDescription>选择图片来源，不会自动发送图片。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 [&>button]:min-h-11">
          {sourcePicker.library && <Button type="button" onClick={() => {
            nextSourceAction.current = () => setGallery({ slot: sourcePicker.library!, target: sourcePicker.target })
            setSourcePicker(undefined)
          }}>从{({ portrait: '人像库', costume: '服饰库', pose: '姿势库' })[sourcePicker.library]}选</Button>}
          <Button type="button" variant="outline" onClick={() => {
            nextSourceAction.current = () => { void pick(sourcePicker.target) }
            setSourcePicker(undefined)
          }}>从相册选</Button>
          <Button type="button" variant="outline" onClick={() => {
            nextSourceAction.current = () => setHistoryPick(sourcePicker.target)
            setSourcePicker(undefined)
          }}>从生成历史选</Button>
          {sourcePicker.target === 'master' && editor && <Button type="button" variant="outline" onClick={() => {
            nextSourceAction.current = () => {
              setGenerationError('')
              setSketchForm({ target: editor })
              setEditor(undefined)
            }
            setSourcePicker(undefined)
          }}>从线稿生成母版</Button>}
          {sourcePicker.remove && <Button type="button" variant="ghost" onClick={() => {
            sourcePicker.remove?.()
            setSourcePicker(undefined)
          }}>移除当前图片</Button>}
          <Button type="button" variant="ghost" onClick={() => setSourcePicker(undefined)}>取消</Button>
        </div>
      </DialogContent>
    </Dialog>}
    {historyPick && <AndroidHistoryImagePicker currentSource="studio2" pngJpegOnly onClose={() => setHistoryPick(undefined)}
      onPick={async (url, row) => {
        const target = historyPick
        await run(async () => {
          if (target !== 'master') return setReferencePhoto(target, url)
          const snapshotNeeded = !editor?.assetId && !editor?.master
          const regular = snapshotNeeded && row.source === 'studio' ? await loadHistoryItem(row.id) : undefined
          const fromStudio2 = row.source === 'studio2' ? state.history.find(item => 'studio2:' + item.id === row.id) : undefined
          await setReferencePhoto(target, url, { id: fromStudio2?.id ?? row.id,
            body: snapshotNeeded ? regular?.snapshot?.recipe.bodyProfile ?? fromStudio2?.version.body : undefined })
        })
        if (active.current) setHistoryPick(undefined)
      }} />}
    {gallery && <AndroidGalleryDialog compactManagement slot={gallery.slot} onClose={() => setGallery(undefined)} onSelect={item => {
      const target = gallery.target
      setGallery(undefined)
      void run(() => setReferencePhoto(target, item.dataUrl))
    }} />}
    {agentSourceId && state.history.find(row=>row.id===agentSourceId) && <Studio2PromptAgent key={agentSourceId}
      item={state.history.find(row=>row.id===agentSourceId)!} history={state.history} onClose={()=>setAgentSourceId(undefined)}
      onGenerate={record=>generateAgentCandidate(agentSourceId,record)} onDiscard={(record,note)=>discardAgentResult(agentSourceId,record,note)} />}
    {headBase && <AndroidHeadEdit base={headBase} model={toolGptModel(draft)} onClose={() => setHeadBase(undefined)} />}
    {preview && <AndroidImageViewer imageUrl={previewSrc ?? ''} open onOpenChange={open => { if (!open) setPreview(undefined) }}
      compactActions={Boolean(previewRecord)}
      primaryAction={previewRecord && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>{ setPreview(undefined); setAgentSourceId(previewRecord.id) }}>Agent 优化</Button>}
      albumKey={androidAlbumKey(previewRecord)}
      loadStatus={!previewImage || previewSrc === '' ? '本机图片读取失败' : previewSrc === undefined ? '正在读取图片…' : undefined}
      sequence={previewRecord ? { index: previewIndex, count: state.history.length, onStep: stepHistory,
        onCopy: () => copyPrompt(previewRecord.prompt),
         onContinue: () => {
           setPreview(undefined)
           window.requestAnimationFrame(() => poseControl.current?.focus())
         } } : undefined} />}
  </>
}
