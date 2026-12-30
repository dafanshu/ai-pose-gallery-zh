import { Studio3TurnaroundExport } from '@/components/studio/Studio3TurnaroundExport'
import { characterViewTarget, readCharacterViews, acceptedCharacterView, type CharacterViews } from '@/lib/androidCharacterViews'
import { confirmedLayoutSources, renderCharacterLayout } from '@/lib/androidCharacterLayout'
import { Studio3ViewEdit } from '@/components/studio/Studio3ViewEdit'
import { AndroidHistoryImagePicker, historyImageSourceLabel } from '@/components/studio/AndroidHistoryImagePicker'
import { AndroidStudioGenerateDock } from '@/components/studio/AndroidStudioGenerateDock'
import { AndroidDiagnosticCopy } from '@/components/studio/AndroidDiagnosticCopy'
import { androidDiagnosticSummary } from '@/lib/androidGenerationDiagnostics'
import { StudioModerationControl } from '@/components/studio/StudioModerationControl'
import { resultSearchId, revealResultCard } from '@/lib/androidResults'
import { StudioResultActions } from '@/components/studio/StudioResultActions'
import { createFileRoute, Link, useBlocker } from '@tanstack/react-router'
import { AndroidCharacterVersionStepper } from '@/components/studio/AndroidCharacterVersionStepper'
import { useEffect, useRef, useState } from 'react'
import { AndroidImageViewer, AndroidSaveImage } from '@/components/studio/AndroidStudioUi'
import { AndroidCharacterReferencePreview, AndroidCharacterVersionPicker, type CharacterVersionSelection } from '@/components/studio/AndroidCharacterVersionPicker'
import { AndroidCharacterArchive } from '@/components/studio/AndroidCharacterArchive'
import { AndroidHistoryBackupButton } from '@/components/studio/AndroidHistoryBackupButton'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { ARCHIVE_ANGLES, archiveTarget, saveCharacterArchive, type ArchiveAngle, type ArchiveTargetSelection } from '@/lib/androidCharacterArchive'
import { MODEL_QUALITIES, readStudio2, readStudio2Image, stageStudio2Image, type Studio2State } from '@/lib/androidFixedCharacter'
import { CHARACTER_CARD_PROMPT, resolveStudio3Output, studio3ResultLabel, createStudio3Record, createLocalStudio3Record, deleteStudio3History, generateStudio3, planStudio3, prepareStudio3Request, readStudio3Draft, readStudio3History, readStudio3HistoryImage, saveStudio3History, resolveStudio3PromptVersion, STUDIO3_PROMPT_VERSIONS, TURNAROUND_SIZE, studio3Prompt, studio3PromptLabel, writeStudio3Draft, type Studio3Draft, type Studio3History } from '@/lib/androidStudio3'
import { remoteBackupEntries, wakeRemoteBackups } from '@/lib/androidRemoteBackup'
import { studio3BackupMetadata } from '@/lib/remoteBackupMetadata'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { ANDROID_PROVIDERS, androidStudio, getAndroidProvider, isAndroidStudio } from '@/lib/androidStudio'
import { copyStudioPrompt } from '@/lib/copyStudioPrompt'
import { toast } from '@/lib/notifications'

export const Route = createFileRoute('/studio3')({
  validateSearch: (search: Record<string, unknown>): { result?: string } => ({ result: resultSearchId(search.result) }),
  component: () => isAndroidStudio() ? <Studio3Page /> : <Link to="/studio">返回合成台</Link>,
})

function Studio3Page() {
  const { result: targetResult } = Route.useSearch()
  const [state, setState] = useState<Studio2State>()
  const [loading, setLoading] = useState(true)
  const [selection, setSelection] = useState<Studio3Draft>({ assetId: '', version: 0 })
  const [pickerOpen, setPickerOpen] = useState(false)
  const [historyPickerOpen, setHistoryPickerOpen] = useState(false)
  const [historyReference, setHistoryReference] = useState<{
    image: Awaited<ReturnType<typeof stageStudio2Image>>
    source: NonNullable<Studio3History['historySource']>
  }>()
  const [history, setHistory] = useState<Studio3History[]>([])
  const [historyReady, setHistoryReady] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyLimit, setHistoryLimit] = useState(6)
  const [revealId, setRevealId] = useState<string>()
  const handledResult = useRef<string>(undefined)
  useEffect(() => {
    if (!targetResult) {
      handledResult.current = undefined
      setRevealId(undefined)
      return
    }
    if (!historyReady || handledResult.current === targetResult) return
    handledResult.current = targetResult
    const index = history.findIndex(item => item.id === targetResult)
    if (index < 0) {
      toast.error('这条本机记录已不可用。')
      return
    }
    setHistoryOpen(true)
    setHistoryLimit(n => Math.max(n, index + 1))
    setRevealId(targetResult)
  }, [historyReady, targetResult, history])

  const [unsaved, setUnsaved] = useState<{ item: Studio3History; dataUrl: string }>()
  const [previewId, setPreviewId] = useState<string>()
  const [viewEdit, setViewEdit] = useState<Studio3History>()
  const [archiveItem, setArchiveItem] = useState<Studio3History>()
  const [archiving, setArchiving] = useState(false)
  const [manualArchiveTarget, setManualArchiveTarget] = useState<ArchiveTargetSelection>()
  const [archivePickerOpen, setArchivePickerOpen] = useState(false)
  const [archiveAngles, setArchiveAngles] = useState<ArchiveAngle[]>([])
  const historySection = useRef<HTMLDetailsElement>(null)
  const formSection = useRef<HTMLElement>(null)
  const [error, setError] = useState('')
  const [generationDiagnostic, setGenerationDiagnostic] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const live = useRef(false)
  const asset = state?.assets.find(row => row.id === selection.assetId)
  const version = asset?.versions.find(row => row.number === selection.version)
  const master = historyReference?.image.image ?? version?.master
  const [confirmedViews,setConfirmedViews]=useState<CharacterViews>()
  const [confirmFront,setConfirmFront]=useState(false)
  const [viewDataError,setViewDataError]=useState('')
  useEffect(()=>{
    setConfirmedViews(undefined);setConfirmFront(false);setViewDataError('')
    if(!asset||!version||historyReference)return
    let live=true;void readCharacterViews(characterViewTarget(asset,version)).then(rows=>{if(live)setConfirmedViews(rows)},cause=>{if(live)setViewDataError(cause instanceof Error?cause.message:'无法读取视角定稿')})
    return()=>{live=false}
  },[asset?.id,version?.number,version?.master.id,Boolean(historyReference)])
  const left=confirmedViews&&acceptedCharacterView(confirmedViews.left)
  const rear=confirmedViews&&acceptedCharacterView(confirmedViews.rear)
  const readMaster = historyReference ? async () => historyReference.image.value : readStudio2Image
  const settings = selection.settings ?? state?.draft
  const promptVersion = resolveStudio3PromptVersion(selection.promptVersion)
  const output = resolveStudio3Output(selection.output)
  const isCard = output === 'character_card'
  const outputLabel = isCard ? '角色卡' : '三视图'
  const currentPrompt = isCard ? CHARACTER_CARD_PROMPT : studio3Prompt(promptVersion)
  const provider = getAndroidProvider(settings?.provider ?? 'gpt') ?? ANDROID_PROVIDERS[0]
  const model = provider.models.find(item => item.value === settings?.model) ?? provider.models[0]
  const quality = MODEL_QUALITIES.find(item => item === settings?.quality) ?? 'medium'
  const results = unsaved ? [unsaved.item, ...history] : history
  const latest = results[0]
  const image = useHistoryImage(latest?.id, unsaved)
  const previewIndex = results.findIndex(row => row.id === previewId)
  const preview = results[previewIndex]
  const previewImage = useHistoryImage(preview?.id, unsaved)
  const archiveImage = useHistoryImage(archiveItem?.id, unsaved)
  const viewEditImage = useHistoryImage(viewEdit?.id, unsaved)
  const archiveAssets = state?.assets ?? []
  const canEditView = (item: Studio3History) => !item.composition && item.kind !== 'character_card' && Boolean(archiveTarget(archiveAssets, item))
  const archivingCard = archiveItem?.kind === 'character_card'
  const archiveDestination = archiveItem && archiveTarget(archiveAssets, archiveItem, manualArchiveTarget)
  const canArchive = (item: Studio3History) => Boolean(item.historySource || archiveTarget(archiveAssets, item))

  useBlocker({
    shouldBlockFn: ({ current, next }) => pending.current && current.pathname !== next.pathname,
    enableBeforeUnload: () => pending.current,
  })

  useEffect(() => {
    live.current = true
    let current = true
    void Promise.all([readStudio2(), readStudio3Draft().catch(() => undefined)]).then(([saved, draft]) => {
      if (!current) return
      if (saved && (saved.schema !== 1 || !Array.isArray(saved.assets))) throw Error('无法读取造型母版')
      setState(saved)
      const preferred = saved?.assets.find(row => row.id === saved?.draft.assetId) ?? saved?.assets[0]
      const preferredVersion = preferred?.versions.find(row => row.number === saved?.draft.version) ?? preferred?.versions.at(-1)
      setSelection(draft && saved?.assets.some(asset => asset.id === draft.assetId && asset.versions.some(v => v.number === draft.version))
        ? draft : { assetId: preferred?.id ?? '', version: preferredVersion?.number ?? 0, promptVersion: resolveStudio3PromptVersion(draft?.promptVersion), output: resolveStudio3Output(draft?.output) })
    }).catch(() => { if (current) setError('无法读取造型母版，请先到合成台 2 核对本机人物资源。') })
      .finally(() => { if (current) setLoading(false) })
    void readStudio3History().then(saved => {
      if (current) { setHistory(saved); setHistoryReady(true) }
    }, () => { if (current) setHistoryError('无法读取本机历史。请重新打开合成台 3 后重试。') })
    return () => { current = false; live.current = false }
  }, [])


  const select = (next: Studio3Draft) => {
    setSelection(next)
    void writeStudio3Draft(next).catch(() => toast.error('未能记住选择，本次仍可使用'))
  }
  const pick = (next: CharacterVersionSelection) => {
    setHistoryReference(undefined)
    select({ ...next, settings: selection.settings, promptVersion, output })
    setPickerOpen(false)
  }
  const restore = (item: Studio3History) => {
    const snapshot = item.snapshot
    const link=item.composition??snapshot
    const matches = (state?.assets ?? []).filter(row => link ? row.id === link.assetId : row.name === item.assetName)
      .filter(row => row.versions.some(v => v.number === item.version && (!link || v.master.id === link.masterId)))
    const match = matches.length === 1 ? matches[0] : undefined
    if (!match) { toast.error('本机找不到唯一匹配的母版版本，当前表单未更改。'); return }
    if (snapshot && !getAndroidProvider(snapshot.provider)?.models.some(model => model.value === snapshot.model)) {
      toast.error('当时的生图模型已不可用，当前表单未更改。')
      return
    }
    setHistoryReference(undefined)
    select({ assetId: match.id, version: item.version, output: resolveStudio3Output(item.kind), promptVersion: resolveStudio3PromptVersion(snapshot?.promptVersion), settings: snapshot &&
      { provider: snapshot.provider, model: snapshot.model, quality: snapshot.quality } })
    setPreviewId(undefined)
    formSection.current?.scrollIntoView({ block: 'start' })
    toast.success(item.composition ? '已定位历史母版版本；本地排版前需核对当前定稿与历史记录中的视角来源。' : snapshot ? '已还原当时表单，未重新生成' : '已还原母版版本。旧记录未保存厂商与模型，沿用合成台 2 当前设置。')
  }
  const remove = async (id: string) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      setHistory(await deleteStudio3History(history, id))
      if (previewId === id) setPreviewId(undefined)
      toast.success('已删除本机记录')
    } catch { toast.error('删除失败，已保留原记录。') }
    finally { pending.current = false; setBusy(false) }
  }

  const openArchive = (item: Studio3History) => {
    setArchiveAngles(ARCHIVE_ANGLES.map(view => view.key))
    setManualArchiveTarget(undefined)
    setArchivePickerOpen(false)
    setArchiveItem(item)
  }
  const confirmArchive = async () => {
    if (!archiveItem || !archiveImage.url || !archiveDestination || (!archivingCard && !archiveAngles.length) || pending.current) return
    pending.current = true
    setArchiving(true)
    try {
      const fresh = await readStudio2()
      const result = await saveCharacterArchive(fresh?.assets ?? [], archiveItem, archiveImage.url, archiveAngles, manualArchiveTarget)
      setArchiveItem(undefined)
      const subject = archivingCard ? '角色卡' : '所选视角'
      toast.success(result === 'exists' ? `${subject}已在该版本的角色档案里` : `已收录${subject}，原母版和历史不变`)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : '未能收录，原母版和历史不变。')
    } finally { pending.current = false; setArchiving(false) }
  }

  const generate = async (local = false) => {
    if (!master || (!historyReference && (!asset || !version)) || pending.current || !historyReady) return
    if(local&&(!asset||!version||historyReference||!confirmedViews||!left||!rear||!confirmFront))return
    pending.current = true
    setBusy(true)
    setError('')
    setGenerationDiagnostic('')
    try {
      let dataUrl: string, item: Studio3History
      if(local){
        const fresh=await readCharacterViews(characterViewTarget(asset!,version!))
        const sources=confirmedLayoutSources(asset!,version!,fresh)
        if(sources.left.id!==left!.image.id||sources.rear.id!==rear!.image.id)throw Error('当前已确认视角发生变化，请重新打开合成台3核对定稿')
        dataUrl=await renderCharacterLayout(sources,output,readStudio2Image)
        item=createLocalStudio3Record(asset!.id,asset!.name,version!.number,sources,output)
      }else{
        const plan = planStudio3(master, settings, promptVersion, output)
        dataUrl = await generateStudio3(plan, readMaster, androidStudio.generate)
        item = historyReference
          ? createStudio3Record('', historyReference.source.label, 0, plan, historyReference.source)
          : createStudio3Record(asset!.id, asset!.name, version!.number, plan)
      }
      if (live.current) setUnsaved({ item, dataUrl })
      let entries: [string, unknown][] = []
      let backupProblem = false
      try { entries = await remoteBackupEntries(code => studio3BackupMetadata(item, code), dataUrl) }
      catch { backupProblem = true }
      try {
        let next: Studio3History[]
        try { next = await saveStudio3History(history, item, dataUrl, entries) }
        catch (failure) {
          if (!entries.length) throw failure
          next = await saveStudio3History(history, item, dataUrl)
          backupProblem = true
        }
        if (live.current) { setHistory(next); setUnsaved(undefined) }
        if (backupProblem) toast.error('已保存本机历史，但这张图未加入远程备份队列')
        else if (entries.length) wakeRemoteBackups()
      } catch { if (live.current) setError(`${outputLabel}已生成，但本机没能保留结果。可手动导出到相册。`) }
    } catch (failure) {
      if (live.current) {
        const message = (failure as { message?: unknown } | null)?.message
        setError(typeof message === 'string' ? message : `未能生成${outputLabel}，不会自动重试。`)
        setGenerationDiagnostic(androidDiagnosticSummary(failure))
      }
    } finally {
      pending.current = false
      if (live.current) setBusy(false)
    }
  }

  return <>
    <header className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">合成台 3 · 角色卡与三视图</h1>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => {
          setHistoryOpen(true)
          historySection.current?.scrollIntoView({ block: 'start' })
        }}>生成历史</Button>
      </div>
      <p className="text-sm text-muted-foreground">基于已定稿的造型母版，生成角色设定卡或独立三视图。</p>
    </header>
    <section ref={formSection} className="min-w-0 scroll-mt-28 space-y-3 rounded-lg border p-3">
      <h2 className="text-sm font-semibold">造型母版</h2>
      {loading ? <p role="status" className="text-sm">正在读取本机母版…</p> : !state?.assets.length ?
        <p className="text-sm text-muted-foreground">本机还没有已保存的造型母版。<Link to="/characters" search={{ from: 'studio3' }} className="text-primary underline">去人物资产管理建立母版</Link></p> :
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words text-sm" aria-label="当前母版版本">
            {asset && version ? asset.name + (asset.versions.length === 1 ? ` · V${version.number}` : '') : '尚未选用母版'}
          </p>
          <div className="flex items-center gap-2">
            {asset && version && <AndroidCharacterVersionStepper versions={asset.versions} current={version.number}
              disabled={busy || archiving}
              onChange={number => { if (!pending.current) select({ ...selection, version: number }) }} />}
            <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={busy || archiving} onClick={() => setPickerOpen(true)}>
              {asset && version ? '换母版' : '选择母版版本'}
            </Button>
          </div>
        </div>}
      {pickerOpen && state && <AndroidCharacterVersionPicker assets={state.assets} selected={selection} onClose={() => setPickerOpen(false)}
        onSelect={pick} />}
      {asset && version && <div className="flex flex-wrap gap-2">
        <AndroidCharacterArchive asset={asset} version={version} disabled={busy || archiving} />
        <Button variant="outline" className="min-h-11" asChild><Link to="/characters" search={{from:'studio3',assetId:asset.id,version:version.number}}>完善当前人物</Link></Button>
      </div>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" disabled={busy || archiving || loading}
          onClick={() => setHistoryPickerOpen(true)}>从生成历史选</Button>
        {historyReference && <Button type="button" variant="ghost" className="min-h-11" disabled={busy || archiving}
          onClick={() => setHistoryReference(undefined)}>移除历史参考图</Button>}
      </div>
      {historyPickerOpen && <AndroidHistoryImagePicker currentSource="studio3" pngJpegOnly onClose={() => setHistoryPickerOpen(false)}
        onPick={async (url, item) => {
          const image = await stageStudio2Image(url)
          if (!live.current) return
          setHistoryReference({ image, source: { id: item.id, label: historyImageSourceLabel(item.source) + ' 历史参考图' } })
          setHistoryPickerOpen(false)
        }} />}
      {historyReference ? <div className="flex items-center gap-3 text-sm">
        <img className="h-24 w-20 rounded border object-contain" src={historyReference.image.thumb} alt="当前历史参考图" />
        <p>{historyReference.source.label}。仅用于当前生成，不替换母版。</p>
      </div> : version && <div key={JSON.stringify([asset?.id, version.number])} className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="当前版本的参考图">
        <AndroidCharacterReferencePreview label="造型母版" image={version.master} note="用于生成" />
        <AndroidCharacterReferencePreview label="身份图" image={version.identity} note={version.identity?.id === version.master.id ? '与母版同图' : '仅供核对'} />
        <AndroidCharacterReferencePreview label="形体基准" image={version.shape} note={version.shape ? '仅供核对' : undefined} />
      </div>}
      <p className="text-xs text-muted-foreground">{historyReference ? '本次只发送选中的历史参考图。' : '生成时只发送造型母版，身份图和形体基准仅供本机预览。全身母版保留头脚，半身母版不补画。'}</p>
      {!historyReference&&asset&&version&&<section className="space-y-2 rounded-lg border bg-card p-3" aria-label="已验收视角本地排版">
        <h3 className="text-sm font-semibold">已验收视角 · 本地排版</h3>
        {viewDataError&&<p role="alert" className="text-xs text-destructive">{viewDataError}</p>}
        <div className="grid grid-cols-3 gap-2"><AndroidCharacterReferencePreview image={version.master} label="正面母版"/><AndroidCharacterReferencePreview image={left?.image} label="已确认左侧面"/><AndroidCharacterReferencePreview image={rear?.image} label="已确认背面"/></div>
        {left&&rear?<><label className="flex items-center gap-2 min-h-11 text-sm"><input type="checkbox" checked={confirmFront} disabled={busy} onChange={e=>setConfirmFront(e.target.checked)}/>我确认造型母版是正面全身图，三张定稿的身份及造型一致。</label>
          <Button className="min-h-11 w-full" disabled={!confirmFront||busy||loading||!historyReady} onClick={()=>void generate(true)}>本地排版{outputLabel}（不生图）</Button>
          <p className="text-xs text-muted-foreground">等比例排版已验收的图，不重绘人体。角色卡为三个已确认视角及原身份图，不补未确认的45°或细节；原 AI 角色卡路径保留。</p></>:
          <p className="text-xs text-muted-foreground">先在人物资产管理确认左侧面与背面，便可用原正面母版本地组图。现有 AI 生成路径仍可使用。</p>}
      </section>}
      <details className="space-y-2 rounded-lg border px-3 pb-2">
        <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-medium">
          生成设置
          <span className="ml-2 break-words text-xs font-normal text-muted-foreground">
            {[model.label, TURNAROUND_SIZE, provider.id === 'gpt' ? quality : '', selection.settings ? '本台配置' : '沿用合成台 2'].filter(Boolean).join(' · ')}
          </span>
        </summary>
        <fieldset disabled={busy || loading} className="grid min-w-0 grid-cols-2 gap-2 text-sm">
          <label className="grid min-w-0 gap-1">生图厂商
            <select className="min-h-11 min-w-0 rounded-lg border bg-background px-2" value={provider.id} onChange={e => {
              const next = getAndroidProvider(e.currentTarget.value)
              if (next) select({ ...selection, settings: { provider: next.id, model: next.models[0].value, quality } })
            }}>{ANDROID_PROVIDERS.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select>
          </label>
          <label className="grid min-w-0 gap-1">生图模型
            <select className="min-h-11 min-w-0 rounded-lg border bg-background px-2" value={model.value} onChange={e =>
              select({ ...selection, settings: { provider: provider.id, model: e.currentTarget.value, quality } })}>
              {provider.models.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          {provider.id === 'gpt' && <label className="grid min-w-0 gap-1">质量
            <select className="min-h-11 min-w-0 rounded-lg border bg-background px-2" value={quality} onChange={e =>
              select({ ...selection, settings: { provider: provider.id, model: model.value, quality: e.currentTarget.value } })}>
              {MODEL_QUALITIES.map(option => <option key={option}>{option}</option>)}
            </select>
          </label>}
        </fieldset>
        <p className="text-xs text-muted-foreground">两种结果均按横版 {TURNAROUND_SIZE} 提交。这里的设置不会改合成台 2。</p>
        {selection.settings && <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={busy || loading}
          onClick={() => select({ ...selection, settings: undefined })}>改用合成台 2 当前配置</Button>}
      </details>
      <fieldset disabled={busy || loading} className="space-y-1">
        <legend className="text-sm font-semibold">生成类型</legend>
        <div className="flex flex-wrap gap-2">
          {[['turnaround', '三视图'], ['character_card', '角色卡']].map(([value, label]) => <label key={value} className="flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm">
            <input type="radio" name="studio3-output" value={value} checked={output === value}
              onChange={() => select({ ...selection, output: resolveStudio3Output(value) })} />
            {label}
          </label>)}
        </div>
        {isCard && <p className="text-xs text-muted-foreground">一次生图生成完整角色卡，包括头肩肖像、同服饰多角度和妆发服饰细节。会使用当前厂商的生图额度，不改母版。</p>}
      </fieldset>
      {!isCard && <fieldset disabled={busy || loading} className="space-y-1">
        <legend className="text-sm font-semibold">三视图提示词版本</legend>
        <div className="flex flex-wrap gap-2">
          {STUDIO3_PROMPT_VERSIONS.map(option => <label key={option.id} className="flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm">
            <input type="radio" name="studio3-prompt-version" value={option.id} checked={promptVersion === option.id}
              onChange={() => select({ ...selection, promptVersion: option.id })} />
            {option.label}
          </label>)}
        </div>
        <p className="text-xs text-muted-foreground">切换只替换提示词，母版和生图设置不变。每次只生成当前版本。</p>
      </fieldset>}
      {error && <p role="alert" className="whitespace-pre-wrap break-words text-sm text-destructive">{error}</p>}
      {error && <AndroidDiagnosticCopy text={generationDiagnostic} />}
    </section>
    {latest && <section className="min-w-0 space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">最近一次结果 · {latest.assetName}{!latest.historySource && ' V' + latest.version} · {studio3ResultLabel(latest)}</h2>
        {canArchive(latest) && <Button type="button" variant="outline" className="min-h-11"
          disabled={busy || archiving} onClick={() => openArchive(latest)}>收录到角色档案</Button>}
        {canEditView(latest) && <Button type="button" variant="outline" className="min-h-11"
          disabled={busy || archiving} onClick={() => setViewEdit(latest)}>单视角修体型</Button>}
        <StudioResultActions subject={latest.assetName}>{() => <>
          <Button type="button" variant="outline" onClick={() => copyPrompt(latest.prompt)}>复制提示词</Button>
          <AndroidSaveImage key={latest.id} dataUrl={image.url ?? ''} name={`${latest.kind === 'character_card' ? 'character-card' : 'turnaround'}-${latest.createdAt}.png`} albumKey={`studio3:${latest.id}`} />
        </>}</StudioResultActions>
      </div>
      <button type="button" className="block w-full rounded border p-1" aria-label={latest.kind === 'character_card' ? '放大查看角色卡' : '放大查看三视图'} onClick={() => setPreviewId(latest.id)}>
        {image.url ? <img className="mx-auto max-h-[65dvh] w-full object-contain" src={image.url} alt={latest.kind === 'character_card' ? '角色设定卡' : '角色三视图，从左到右为正面、左侧面、背面'} />
          : <span className="text-sm text-muted-foreground">{image.failed ? '无法读取原图' : '正在读取原图…'}</span>}
      </button>
      <p className="text-xs text-muted-foreground">{latest.composition ? '已验收原图本地等比排版，未调用模型；如需修改视角，请返回人物资产管理。' : latest.kind === 'character_card' ? '请对照母版核对身份、服装和细节。新视角和细节由模型补全，结果不会替换母版。' : '请对照母版验收姿势、服装和比例。侧背面不可见细节由模型补全，不是精确测绘图。'}</p>
    </section>}
    <details ref={historySection} open={historyOpen} onToggle={event => setHistoryOpen(event.currentTarget.open)}
      className="min-w-0 scroll-mt-28 space-y-2 rounded-lg border p-3">
      <summary className="cursor-pointer font-semibold">合成台 3 的生成历史（{history.length}）</summary>
      {historyError ? <p role="alert" className="text-sm text-destructive">{historyError}</p>
        : !historyReady ? <p role="status" className="text-sm">正在读取本机历史…</p>
        : !history.length && <p className="text-sm text-muted-foreground">暂无生成记录。</p>}
      {historyOpen && history.slice(0, historyLimit).map(item => <article key={item.id}
        ref={revealId === item.id ? revealResultCard : undefined} tabIndex={revealId === item.id ? -1 : undefined}
        className={`flex min-w-0 scroll-mt-36 items-start gap-3 rounded-lg border p-2 ${revealId === item.id ? 'ring-2 ring-primary' : ''}`}>
        <div className="w-28 min-w-0"><HistoryThumbnail id={item.id} onOpen={() => setPreviewId(item.id)} /></div>
        <div className="min-w-0 flex-1 space-y-1 break-words">
          <p className="break-words text-sm">{item.assetName}{!item.historySource && ' · V' + item.version} · {studio3ResultLabel(item)} · {new Date(item.createdAt).toLocaleString()}</p>
          <p className="text-xs text-muted-foreground">{item.composition ? '本地排版 · 未调用模型' : item.snapshot ? `${getAndroidProvider(item.snapshot.provider)?.name ?? item.snapshot.provider} · ${item.snapshot.model}` : '旧版结果 · 未记录模型'}</p>
          <StudioResultActions subject={item.assetName}>{close => <>
            {!item.historySource && <Button type="button" variant="outline" disabled={busy || loading} onClick={() => close(() => restore(item))}>还原当时表单</Button>}
            {canArchive(item) && <Button type="button" variant="outline" className="min-h-11"
              disabled={busy || archiving} onClick={() => close(() => openArchive(item))}>收录到角色档案</Button>}
            {canEditView(item) && <Button type="button" variant="outline" className="min-h-11"
              disabled={busy || archiving} onClick={() => close(() => setViewEdit(item))}>单视角修体型</Button>}
            <AndroidHistoryBackupButton source="studio3" id={item.id} disabled={busy} readOriginal={async () => (await readStudio3HistoryImage(item.id)) ?? ''}
              build={code => studio3BackupMetadata(item, code)} />
            <Button type="button" variant="outline" onClick={() => copyPrompt(item.prompt)}>复制提示词</Button>
            <details className="text-xs">
              <summary className="cursor-pointer">查看当时的表单和提示词</summary>
              <p className="mt-2 text-muted-foreground">{item.historySource ? '参考：' + item.assetName : '母版：' + item.assetName + ' V' + item.version}{item.composition ? ' · 采用已确认三视角，本地排版' : item.snapshot ? ` · ${item.snapshot.model} · ${item.snapshot.size} · 质量 ${item.snapshot.quality}` : ' · 旧版未记录生成参数'}</p>
              <pre className="mt-2 whitespace-pre-wrap break-words select-text">{item.prompt}</pre>
            </details>
            <div className="mt-1 grid border-t pt-2">
              <AlertDialog>
                <AlertDialogTrigger asChild><Button type="button" variant="outline" disabled={busy} className="min-h-11 text-destructive">删除</Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>删除这条生成记录？</AlertDialogTitle>
                    <AlertDialogDescription>只移除合成台 3 的本机记录，不影响人物母版、角色档案、相册、已提交的备份任务或远端备份。</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="min-h-11">取消</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" className="min-h-11" disabled={busy} onClick={() => { close(); void remove(item.id) }}>确认删除</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </>}</StudioResultActions>
        </div>
      </article>)}
      {historyOpen && history.length > historyLimit && <Button type="button" variant="outline" onClick={() => setHistoryLimit(count => count + 6)}>加载更多</Button>}
    </details>
    {archiveItem && !archivePickerOpen && <AlertDialog open onOpenChange={open => { if (!open && !archiving) setArchiveItem(undefined) }}>
      <AlertDialogContent className="max-h-[88dvh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>收录到角色档案</AlertDialogTitle>
          <AlertDialogDescription>
            {archiveItem.historySource ? (archiveDestination ? `目标：${archiveDestination.name} · V${archiveDestination.version}。` : '历史参考图生成的结果，须手动选择收录目标。') : `目标：${archiveDestination?.name ?? archiveItem.assetName} · V${archiveItem.version}。`}{archivingCard ? '保存整张角色卡，不裁切，不替换母版。' : '请确认左、中、右分别是正面、人物左侧面、背面，且每个视角没有跨格。只收录勾选的视角，按三等分裁切，不替换已有参考图。'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {archiveItem.historySource && <div className="space-y-2 rounded-lg border p-3">
          <p className="text-sm font-medium">收录目标母版</p>
          <p className="break-words text-sm" aria-label="收录目标母版版本">{archiveDestination ? `${archiveDestination.name} · V${archiveDestination.version}` : '尚未选择目标母版及版本'}</p>
          <Button type="button" variant="outline" className="min-h-11 w-full"
            disabled={archiving || !archiveAssets.some(asset => asset.versions.length)}
            onClick={() => setArchivePickerOpen(true)}>{archiveDestination ? '更换收录目标' : '选择收录目标母版版本'}</Button>
          {!archiveAssets.some(asset => asset.versions.length) && <p className="text-xs text-muted-foreground">尚无可用母版，请先到合成台 2 建立母版。</p>}
          <p className="text-xs text-muted-foreground">仅追加到所选版本的角色档案，不更改当前生成来源或替换原母版。</p>
        </div>}
        {archiveImage.url ? <div className="space-y-1">
          <div className="relative overflow-hidden rounded border">
            <img src={archiveImage.url} className="block h-auto w-full" alt={archivingCard ? '收录前核对角色卡' : '收录前核对三视图'} />
            {!archivingCard && <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid grid-cols-3"><i className="border-r-2 border-dashed border-sky-500" /><i className="border-r-2 border-dashed border-sky-500" /><i /></div>}
          </div>
          {!archivingCard && <div className="grid grid-cols-3 gap-1 text-xs">
            {ARCHIVE_ANGLES.map(({ key, label }) => <label key={key} className="flex min-h-11 cursor-pointer items-center justify-center gap-1 text-center">
              <input type="checkbox" disabled={archiving} checked={archiveAngles.includes(key)}
                onChange={event => setArchiveAngles(event.currentTarget.checked ? [...archiveAngles, key] : archiveAngles.filter(angle => angle !== key))} />
              <span>{label}</span>
            </label>)}
          </div>}
        </div> : <p role={archiveImage.failed ? 'alert' : 'status'} className="text-sm">{archiveImage.failed ? '无法读取原图，不能收录。' : '正在读取原图…'}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11" disabled={archiving}>取消</AlertDialogCancel>
          <Button type="button" className="min-h-11" disabled={busy || archiving || !archiveImage.url || !archiveDestination || (!archivingCard && !archiveAngles.length)}
            onClick={() => void confirmArchive()}>{archiving ? '正在收录…' : '确认收录'}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>}
    {archiveItem?.historySource && archivePickerOpen && <AndroidCharacterVersionPicker assets={archiveAssets}
      selected={manualArchiveTarget ?? { assetId: '', version: 0 }} onClose={() => setArchivePickerOpen(false)}
      onSelect={next => {
        const selectedVersion = archiveAssets.find(asset => asset.id === next.assetId)?.versions.find(version => version.number === next.version)
        if (!selectedVersion) { toast.error('该母版版本已不可用，请重新选择'); return }
        setManualArchiveTarget({ ...next, masterId: selectedVersion.master.id })
        setArchivePickerOpen(false)
      }} />}
    {viewEdit && <Studio3ViewEdit key={viewEdit.id} item={viewEdit} original={viewEditImage.url} failed={viewEditImage.failed}
      assets={archiveAssets} settings={{ provider: provider.id, model: model.value, quality }}
      close={() => setViewEdit(undefined)} onBusy={next => { pending.current = next; setBusy(next) }} />}
    {preview && <AndroidImageViewer imageUrl={previewImage.url ?? ''} open onOpenChange={open => { if (!open) setPreviewId(undefined) }}
      loadStatus={previewImage.failed ? '无法读取本机原图' : previewImage.url ? undefined : '正在读取本机原图…'}
      compactActions primaryAction={preview.kind !== 'character_card' && <Studio3TurnaroundExport key={preview.id} id={preview.id} original={previewImage.url} />} albumKey={`studio3:${preview.id}`} sequence={{ index: previewIndex, count: results.length,
        onStep: direction => { const next = results[previewIndex + direction]; if (next) setPreviewId(next.id) },
        onCopy: () => copyPrompt(preview.prompt) }} />}
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer">查看{outputLabel}提示词{isCard ? '' : ` · ${studio3PromptLabel(promptVersion)}`}</summary>
      <Button type="button" variant="outline" size="sm" className="my-2 min-h-11" onClick={() => copyPrompt(currentPrompt)}>复制提示词</Button>
      <p className="whitespace-pre-wrap text-sm text-muted-foreground">{currentPrompt}</p>
    </details>
    <AndroidStudioGenerateDock>
      {(() => {
        const disabled = !master || busy || loading || !historyReady
        const button = <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={disabled}
          onClick={() => void generate()}>{busy ? `正在生成${outputLabel}…` : `生成${outputLabel}`}</Button>
        return provider.id === 'gpt' ? <StudioModerationControl scope={[master, settings, currentPrompt]} disabled={disabled}
          prepare={() => prepareStudio3Request(planStudio3(master, settings, promptVersion, output), readMaster)}>{button}</StudioModerationControl> : button
      })()}
    </AndroidStudioGenerateDock>
  </>
}

const copyPrompt = (prompt: string) => {
  void copyStudioPrompt(prompt).then(() => toast.success('已复制提示词'), () => toast.error('无法写入剪贴板，可手动复制'))
}

function useHistoryImage(id?: string, unsaved?: { item: Studio3History; dataUrl: string }): { url?: string; failed?: boolean } {
  const [value, setValue] = useState<{ id: string; url?: string; failed?: boolean }>()
  const direct = unsaved?.item.id === id ? unsaved?.dataUrl : undefined
  useEffect(() => {
    if (!id || direct) return
    let current = true
    void readStudio3HistoryImage(id).then(url => {
      if (current) setValue(isAndroidLocalImage(url) ? { id, url } : { id, failed: true })
    }, () => { if (current) setValue({ id, failed: true }) })
    return () => { current = false }
  }, [id, direct])
  return direct ? { url: direct } : id && value?.id === id ? value : {}
}

function HistoryThumbnail({ id, onOpen }: { id: string; onOpen: () => void }) {
  const target = useRef<HTMLButtonElement>(null)
  const [thumb, setThumb] = useState<string>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const original = await readStudio3HistoryImage(id)
        if (!active) return
        if (!original) throw Error('找不到原图')
        const result = await stageStudio2Image(original, true)
        if (active) setThumb(result.thumb)
      } catch { if (active) setFailed(true) }
    }

    let observer: IntersectionObserver | undefined
    if (target.current && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(entries => {
        if (active && entries.some(entry => entry.isIntersecting)) {
          observer?.disconnect()
          void load()
        }
      }, { rootMargin: '80px 0px' })
      observer.observe(target.current)
    } else { void load() }
    return () => { active = false; observer?.disconnect() }
  }, [id])

  return <button ref={target} type="button" onClick={onOpen} aria-label="预览图片"
    className="grid aspect-[3/2] w-full max-w-64 place-items-center rounded-md border bg-muted p-1 focus-visible:outline-2 focus-visible:outline-ring">
    {thumb ? <img src={thumb} alt="合成台 3 历史缩略图" className="h-full min-h-0 w-full object-contain" />
      : <span className="text-xs text-muted-foreground">{failed ? '缩略图不可用 · 查看原图' : '点击查看原图'}</span>}
  </button>
}
