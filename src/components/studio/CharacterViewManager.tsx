import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { AndroidCharacterReferencePreview } from './AndroidCharacterVersionPicker'
import { AndroidHistoryImagePicker } from './AndroidHistoryImagePicker'
import { AndroidReferenceFavoritesDialog } from './AndroidReferenceFavoritesDialog'
import { AndroidExtraCrop } from './AndroidExtraCrop'
import { AndroidDiagnosticCopy } from './AndroidDiagnosticCopy'
import { ReferenceComparisonDialog, type ResultComparisonPair } from '@/components/common/ReferenceComparisonDialog'
import { androidStudio, ANDROID_PROVIDERS, getAndroidProvider, type AndroidProvider } from '@/lib/androidStudio'
import { favoriteImage, type FavoriteSlot } from '@/lib/androidReferenceFavorites'
import { useStudio } from '@/store/studioStore'
import { androidDiagnosticSummary, androidGenerationError } from '@/lib/androidGenerationDiagnostics'
import {
  type CharacterAsset, type CharacterVersion, type Studio2Draft, stageStudio2Image, readStudio2Image, MODEL_QUALITIES,
} from '@/lib/androidFixedCharacter'
import {
  CHARACTER_VIEW_ANGLES, CHARACTER_VIEW_FEATURES, type CharacterViewAngle, type CharacterViewFeature, type CharacterViews,
  type CharacterViewReference, type CharacterViewCandidate, type CharacterViewSlot,
  characterViewTarget, readCharacterViews, saveCharacterViews, acceptedCharacterView, planCharacterView,
  addViewCandidate, confirmViewCandidate, discardViewCandidate, setViewReference, removeViewReference,
} from '@/lib/androidCharacterViews'
import { drawGarmentMask, loadGarmentImage, prepareGarmentEdit, compositeGarmentEdit, type GarmentStroke } from '@/lib/androidGarmentEdit'

type Photo = Awaited<ReturnType<typeof stageStudio2Image>>
const panel = 'space-y-3 rounded-xl border p-3'
const field = 'min-h-11 w-full min-w-0 rounded-lg border bg-background px-2 text-sm'
const message = (cause: unknown) => cause instanceof Error ? cause.message : '操作失败，未自动重试。请检查本机数据。'
type Form = { angle: CharacterViewAngle; kind: 'references' | 'generate' | 'history'; startFromId?: string } |
  { angle: CharacterViewAngle; kind: 'review'; candidateId: string }

export function CharacterViewManager({ asset, version, settings }: {asset: CharacterAsset; version: CharacterVersion; settings: Studio2Draft}) {
  const target = useMemo(()=>characterViewTarget(asset,version),[asset.id,version.number,version.master.id])
  const [views,setViews] = useState<CharacterViews>()
  const [readAttempt,setReadAttempt]=useState(0)
  const [form,setForm] = useState<Form>()
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [unsaved,setUnsaved] = useState<{angle:CharacterViewAngle;candidate:CharacterViewCandidate;photo:Photo}>()
  const pending = useRef(false)
  const live = useRef(false)
  useEffect(()=>{
    live.current = true
    void readCharacterViews(target).then(value=>{if(live.current)setViews(value)},failure=>{if(live.current)setError(message(failure))})
    return ()=>{live.current=false}
  },[target,readAttempt])
  useBlocker({shouldBlockFn:({current,next})=>(pending.current||Boolean(unsaved)) && current.pathname!==next.pathname, enableBeforeUnload:()=>pending.current||Boolean(unsaved)})
  const execute = async (work:()=>Promise<void>) => {
    if(pending.current)return false
    pending.current=true;setBusy(true);setError('')
    try { await work();return true } catch(cause) { if(live.current)setError(message(cause));return false }
    finally { pending.current=false;if(live.current)setBusy(false) }
  }
  const persist = async (angle:CharacterViewAngle, next:CharacterViewSlot, images:Photo[]=[]) => {
    if(!views)throw Error('人物视角资料尚未加载')
    const updated={...views,revision:views.revision+1,[angle]:next}
    await saveCharacterViews(updated,images)
    if(live.current)setViews(updated)
  }
  const close = ()=>{if(!pending.current&&!unsaved){setError('');setForm(undefined)}}
  return <section className={panel} aria-label="视角形体补充">
    <h2 className="font-semibold">视角形体补充</h2>
    <p className="text-xs text-muted-foreground">原造型母版与身份图不变。导入只是局部参考，生成并验收后才成为本角色的该视角定稿。</p>
    {error && !form && <p role="alert" className="text-destructive text-sm">{error}</p>}
    {!views ? error?<Button variant="outline" onClick={()=>{setError('');setReadAttempt(n=>n+1)}}>重试读取</Button>:<p role="status" className="text-sm text-muted-foreground">正在读取人物视角资料…</p> : <>
      {(Object.keys(CHARACTER_VIEW_ANGLES) as CharacterViewAngle[]).map(angle=>{
        const slot=views[angle], accepted=acceptedCharacterView(slot)
        return <article key={angle} className="rounded-lg border p-2 space-y-2">
          <div className="flex gap-3 items-start">
            <div className="w-24 shrink-0"><AndroidCharacterReferencePreview image={accepted?.image} label={accepted?'已确认定稿':'尚未定稿'} /></div>
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="font-medium">{CHARACTER_VIEW_ANGLES[angle]}</h3>
              <p className="text-xs text-muted-foreground">局部参考 {slot.references.length} 张 · 候选及旧定稿 {slot.candidates.length} 张</p>
              {slot.references.length>0 && <p className="text-xs break-words">{slot.references.flatMap(r=>r.features.map(f=>CHARACTER_VIEW_FEATURES[f])).join('、')}</p>}
              {!accepted && <p className="text-xs">可以先导入局部，也可直接从原母版生成。</p>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="min-h-11 whitespace-normal" disabled={busy} onClick={()=>setForm({angle,kind:'references'})}>导入／管理局部</Button>
            <Button className="min-h-11 whitespace-normal" disabled={busy} onClick={()=>setForm({angle,kind:'generate'})}>{slot.candidates.length?'生成／修订候选':'生成首张候选'}</Button>
            {slot.candidates.length>0 && <Button variant="outline" className="col-span-2 min-h-11" disabled={busy} onClick={()=>setForm({angle,kind:'history'})}>查看候选和已收录视角</Button>}
          </div>
        </article>
      })}
      {form && <Dialog open onOpenChange={open=>{if(!open)close()}}>
        <DialogContent className="max-h-[92dvh] w-[96vw] max-w-2xl overflow-y-auto p-3" showCloseButton={false}>
          <DialogHeader><DialogTitle>{CHARACTER_VIEW_ANGLES[form.angle]} · {{references:'局部参考',generate:'生成候选',history:'视角记录',review:'验收候选'}[form.kind]}</DialogTitle>
            <DialogDescription>{asset.name} · V{version.number}；只操作这个视角，不改变其他视角和原身份母版。</DialogDescription></DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive break-words">{error}</p>}
          {form.kind==='references' && <ReferenceList slot={views[form.angle]} busy={busy}
            onSave={(ref,photos)=>execute(()=>persist(form.angle,setViewReference(views[form.angle],ref),photos))}
            onRemove={id=>execute(()=>persist(form.angle,removeViewReference(views[form.angle],id)))} />}
          {form.kind==='generate' && !unsaved && <ViewGenerator key={form.angle+':'+(form.startFromId??'')} startFromId={form.startFromId} angle={form.angle} version={version} slot={views[form.angle]} side={acceptedCharacterView(views.left)}
            settings={settings} parentBusy={busy} onGenerate={async (candidate,photo,work)=>{
              await execute(async()=>{
                const produced=await work()
                const next={...candidate, image:produced.image}
                try {await persist(form.angle,addViewCandidate(views[form.angle],next),[...photo,produced])}
                catch {if(live.current)setUnsaved({angle:form.angle,candidate:next,photo:produced});throw Error('已收到候选，但未能保存到本机。请重试保存或放弃本次未保存结果，不会重新生图。')}
                if(live.current)setForm({angle:form.angle,kind:'review',candidateId:next.id})
              })
            }} />}
          {unsaved && <section className="space-y-2 rounded-lg border p-2">
            <img src={unsaved.photo.value} alt="尚未保存的候选" className="max-h-72 w-full object-contain"/>
            <p className="text-sm">候选尚未写入本机历史。原定稿未修改。</p>
            <Button disabled={busy} onClick={()=>void execute(async()=>{await persist(unsaved.angle,addViewCandidate(views[unsaved.angle],unsaved.candidate),[unsaved.photo]);setForm({angle:unsaved.angle,kind:'review',candidateId:unsaved.candidate.id});setUnsaved(undefined)})}>重试保存（不生图）</Button>
            <Button disabled={busy} variant="outline" onClick={()=>setUnsaved(undefined)}>放弃未保存候选</Button>
          </section>}
          {form.kind==='history' && <div className="space-y-2">{views[form.angle].candidates.map(row=><article key={row.id} className="flex items-center gap-2 rounded-lg border p-2">
            <div className="w-20 shrink-0"><AndroidCharacterReferencePreview image={row.image} label={row.id===views[form.angle].acceptedId?'当前定稿':row.acceptedAt?'旧定稿':'候选'} /></div>
            <div className="min-w-0 flex-1 text-xs space-y-1"><p>{new Date(row.createdAt).toLocaleString()}</p><p>{row.model}</p>
              <Button variant="outline" className="min-h-11" onClick={()=>setForm({angle:form.angle,kind:'review',candidateId:row.id})}>查看／验收</Button></div></article>)}</div>}
          {form.kind==='review' && <ViewReview key={form.candidateId} slot={views[form.angle]} version={version} candidateId={form.candidateId} busy={busy}
            onConfirm={()=>execute(async()=>{await persist(form.angle,confirmViewCandidate(views[form.angle],form.candidateId));setForm({angle:form.angle,kind:'history'})})}
            onDiscard={()=>execute(async()=>{await persist(form.angle,discardViewCandidate(views[form.angle],form.candidateId));setForm({angle:form.angle,kind:'history'})})}
            onContinue={()=>setForm({angle:form.angle,kind:'generate',startFromId:form.candidateId})}/>}
          <Button variant="outline" className="min-h-11" disabled={busy||!!unsaved} onClick={close}>返回人物资产</Button>
        </DialogContent>
      </Dialog>}
    </>}
  </section>
}

function ReferenceList({slot,busy,onSave,onRemove}:{slot:CharacterViewSlot;busy:boolean;onSave:(ref:CharacterViewReference,photos:Photo[])=>Promise<boolean>;onRemove:(id:string)=>Promise<boolean>}) {
  const [editing,setEditing]=useState<CharacterViewReference|null|undefined>()
  const [removing,setRemoving]=useState<string>()
  return editing!==undefined ? <ReferenceEditor key={editing?.id??'new'} reference={editing??undefined} busy={busy}
    onCancel={()=>setEditing(undefined)} onSave={async (ref,photos)=>{if(await onSave(ref,photos))setEditing(undefined);else throw Error('参考未保存，表单保留，可重试')}} /> : <div className="space-y-3">
    <p className="text-xs text-muted-foreground">可以使用其他人物图片，仅采用用户选定的局部形体；不会自动成为该角色的定稿。</p>
    <Button className="min-h-11 w-full" disabled={busy} onClick={()=>setEditing(null)}>导入局部参考</Button>
    {slot.references.map(ref=><article key={ref.id} className="space-y-2 rounded-lg border p-2">
      <div className="flex gap-2 items-center"><div className="w-24"><AndroidCharacterReferencePreview image={ref.crop} label="实际选区"/></div>
        <div className="flex-1 min-w-0 text-sm"><p>{ref.features.map(f=>CHARACTER_VIEW_FEATURES[f]).join('、')}</p><p className="text-xs break-words text-muted-foreground">{ref.note}</p></div></div>
      <div className="flex gap-2"><Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>setEditing(ref)}>修改参考</Button>
        <Button variant="outline" className="min-h-11" disabled={busy} onClick={()=>setRemoving(ref.id)}>移除参考</Button></div>
      {removing===ref.id && <div className="space-y-2"><p className="text-xs">仅以后不再使用这条参考；既有候选、旧定稿和其他视角不变。</p>
        <Button variant="destructive" onClick={()=>{void onRemove(ref.id).then(ok=>{if(ok)setRemoving(undefined)})}} disabled={busy}>确认移除</Button>
        <Button variant="ghost" onClick={()=>setRemoving(undefined)}>取消</Button></div>}
    </article>)}
  </div>
}
async function localRaster(url:string) {
  if(/^data:image\/(png|jpeg);base64,/i.test(url))return url
  if(!/^data:image\/(webp|gif);base64,/i.test(url))throw Error('只能选用本机图片')
  const image=new Image();image.src=url;await image.decode()
  const canvas=document.createElement('canvas'),scale=Math.min(1,2048/Math.max(image.naturalWidth,image.naturalHeight))
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
  canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/png')
}
function ReferenceEditor({reference,busy,onSave,onCancel}:{reference?:CharacterViewReference;busy:boolean;onSave:(ref:CharacterViewReference,photos:Photo[])=>Promise<void>;onCancel:()=>void}) {
  const {safeMode}=useStudio()
  const [original,setOriginal]=useState('')
  const [crop,setCrop]=useState('')
  const [features,setFeatures]=useState<CharacterViewFeature[]>(reference?.features??[])
  const [note,setNote]=useState(reference?.note??'')
  const [confirmed,setConfirmed]=useState(false)
  const [sourceBusy,setSourceBusy]=useState(false)
  const [cropping,setCropping]=useState(false)
  const [history,setHistory]=useState(false)
  const [favorite,setFavorite]=useState<FavoriteSlot>()
  const [error,setError]=useState('')
  const pending=useRef(false)
  useEffect(()=>{if(!reference)return;let live=true;void Promise.all([readStudio2Image(reference.source),readStudio2Image(reference.crop)]).then(([a,b])=>{if(live){setOriginal(a);setCrop(b)}},failure=>{if(live)setError(message(failure))});return()=>{live=false}},[reference])
  const loadSource=async(url:string)=>{
    if(pending.current)return
    pending.current=true;setSourceBusy(true);setError('')
    try{setOriginal(await localRaster(url));setCrop('');setConfirmed(false);setCropping(true)}
    catch(cause){setError(message(cause))}
    finally{pending.current=false;setSourceBusy(false)}
  }
  const commit=async()=>{
    if(!confirmed||!crop||!original||!features.length||pending.current)return
    pending.current=true;setSourceBusy(true);setError('')
    try{
      const [source,part]=await Promise.all([stageStudio2Image(original,true),stageStudio2Image(crop)])
      await onSave({id:reference?.id??crypto.randomUUID(),source:source.image,crop:part.image,features,note:note.trim()},[source,part])
    }catch(cause){setError(message(cause))}
    finally{pending.current=false;setSourceBusy(false)}
  }
  return <div className="space-y-3">
    <div className="grid grid-cols-3 gap-2">
      <Button variant="outline" className="min-h-11 px-1 text-xs" disabled={busy||sourceBusy} onClick={()=>setHistory(true)}>从历史选</Button>
      <Button variant="outline" className="min-h-11 px-1 text-xs" disabled={busy||sourceBusy} onClick={async()=>{try{const p=await androidStudio.pickImage();if(!('cancelled'in p))await loadSource(p.dataUrl)}catch(cause){setError(message(cause))}}}>从相册选</Button>
      <Button variant="outline" className="min-h-11 px-1 text-xs" disabled={busy||sourceBusy} onClick={()=>setFavorite('extra')}>从收藏选</Button>
    </div>
    <section className={panel}><h3 className="font-medium">1. 框选采用区域</h3>
      <div className="grid grid-cols-2 gap-2">{original && <figure><img src={original} className="w-full h-44 object-contain" alt="本机参考原图"/><figcaption className="text-xs">原图，仅本机保存</figcaption></figure>}
        {crop && <figure><img src={crop} alt="实际发送的局部选区" className="w-full h-44 object-contain"/><figcaption className="text-xs">实际发送选区</figcaption></figure>}</div>
      <Button variant="outline" className="min-h-11 w-full" disabled={!original||sourceBusy||busy} onClick={()=>setCropping(true)}>{crop?'重新选取局部':'选取身体局部'}</Button>
      <p className="text-xs text-muted-foreground">必须裁掉参考人物的人脸。选框是输入参考，不是本角色的编辑蒙版。</p>
    </section>
    <section className={panel}><h3 className="font-medium">2. 明确采用什么</h3>
      {(Object.keys(CHARACTER_VIEW_FEATURES) as CharacterViewFeature[]).map(key=><label key={key} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" disabled={busy||sourceBusy||!crop} checked={features.includes(key)}
        onChange={e=>{setFeatures(previous=>e.target.checked?[...previous,key]:previous.filter(f=>f!==key));setConfirmed(false)}}/>{CHARACTER_VIEW_FEATURES[key]}</label>)}
      <p className="text-xs text-muted-foreground">仅勾选选区内清楚可见的形体特征；不采用身份、发型、服饰、姿势、背景和未勾选的形体特征。</p>
      <Textarea maxLength={1000} value={note} onChange={e=>setNote(e.target.value)} placeholder="可选：仅借用腰臀过渡曲线，不改变整体胯宽。"/>
      <label className="flex items-start gap-2 min-h-11 text-sm"><input className="mt-1 shrink-0" type="checkbox" disabled={!crop||!features.length||sourceBusy||busy} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>我确认选区不含人脸，且所勾选属性能清楚辨认。</label>
    </section>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="grid grid-cols-2 gap-2"><Button disabled={busy||sourceBusy||!confirmed||!crop||!features.length} className="min-h-11" onClick={()=>void commit()}>保存局部参考</Button><Button variant="outline" disabled={busy||sourceBusy} onClick={onCancel}>取消</Button></div>
    <p className="text-xs text-muted-foreground">保存不生图、不修改原角色或已确认视角。</p>
    {history&&<AndroidHistoryImagePicker currentSource="studio2" pngJpegOnly onClose={()=>setHistory(false)} onPick={async url=>{setHistory(false);await loadSource(url)}}/>}
    {favorite&&<AndroidReferenceFavoritesDialog slot={favorite} current={null} canUse safeMode={safeMode} onBrowseSlot={setFavorite}
      onClose={()=>setFavorite(undefined)} onSelect={entry=>{setFavorite(undefined);void loadSource(entry.slot==='extra'?entry.item.url:favoriteImage(entry))}}
      extraDescription="先选原图，再手动确认身体局部。不会继承收藏中的身份或其他参考规则。"/>}
    {cropping&&original&&<AndroidExtraCrop url={original} description="仅保留希望借用的身体部分，确保选区不包含该人物的脸。只发送框内像素。"
      onClose={()=>setCropping(false)} onSave={url=>{setCrop(url);setConfirmed(false);setCropping(false)}}/>}
  </div>
}

function TargetPainter({image,strokes,onChange,disabled}:{image:HTMLImageElement;strokes:GarmentStroke[];onChange:(strokes:GarmentStroke[])=>void;disabled:boolean}) {
  const [brush,setBrush]=useState(10),[erase,setErase]=useState(false)
  const canvas=useRef<HTMLCanvasElement>(null)
  const drawing=useRef<{pointer:number;stroke:GarmentStroke}|undefined>(undefined)
  const scale=Math.min(1,640/Math.max(image.naturalWidth,image.naturalHeight))
  useEffect(()=>{if(canvas.current&&!drawing.current)drawGarmentMask(canvas.current,strokes)},[strokes,image])
  const point=(e:PointerEvent<HTMLCanvasElement>)=>{const r=e.currentTarget.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))}}
  const start=(e:PointerEvent<HTMLCanvasElement>)=>{if(disabled||drawing.current||e.button!==0)return;const stroke={erase,width:brush/100,points:[point(e)]};drawing.current={pointer:e.pointerId,stroke};e.currentTarget.setPointerCapture(e.pointerId);drawGarmentMask(e.currentTarget,[...strokes,stroke])}
  const move=(e:PointerEvent<HTMLCanvasElement>)=>{const d=drawing.current;if(d?.pointer!==e.pointerId)return;d.stroke.points.push(point(e));drawGarmentMask(e.currentTarget,[...strokes,d.stroke])}
  const finish=(e:PointerEvent<HTMLCanvasElement>)=>{const d=drawing.current;if(d?.pointer!==e.pointerId)return;drawing.current=undefined;if(e.type==='pointerup'){d.stroke.points.push(point(e));onChange([...strokes,d.stroke])}else drawGarmentMask(e.currentTarget,strokes)}
  return <section className={panel}><h3 className="font-medium">在本角色的底图上圈出目标修改区</h3>
    <p className="text-xs text-muted-foreground">蓝色选区允许变化。扩形时留出轮廓外余量。不要涂到头脸、发型和不需要改变的部位。</p>
    <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-lg">
      <img src={image.src} className="block max-h-[54dvh] max-w-full w-auto object-contain" alt="同角度目标编辑底图" draggable={false}/>
      <canvas ref={canvas} aria-label="本角色局部编辑蒙版" width={Math.round(image.naturalWidth*scale)} height={Math.round(image.naturalHeight*scale)}
        className="absolute inset-0 size-full touch-none cursor-crosshair opacity-50" onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}/>
    </div>
    <div className="flex flex-wrap gap-2"><Button variant={erase?'outline':'default'} disabled={disabled} onClick={()=>setErase(false)}>画笔</Button><Button variant={erase?'default':'outline'} disabled={disabled} onClick={()=>setErase(true)}>橡皮</Button>
      <Button variant="outline" disabled={disabled||!strokes.length} onClick={()=>onChange(strokes.slice(0,-1))}>撤销</Button><Button variant="outline" disabled={disabled||!strokes.length} onClick={()=>onChange([])}>清空</Button></div>
    <label className="grid gap-1 text-xs">笔刷大小<input type="range" min={1} max={25} value={brush} onChange={e=>setBrush(Number(e.target.value))} disabled={disabled}/></label>
    <p className="text-xs text-muted-foreground">同画布结果经过目标蒙版合成，区外保留本角色原图像素。其他厂商不自动改为整图重绘。</p>
  </section>
}

function ViewGenerator({angle,version,slot,side,settings,parentBusy,onGenerate,startFromId}:{startFromId?:string;angle:CharacterViewAngle;version:CharacterVersion;slot:CharacterViewSlot;side?:CharacterViewCandidate;settings:Studio2Draft;parentBusy:boolean;
  onGenerate:(candidate:Omit<CharacterViewCandidate,'image'>,photos:Photo[],work:()=>Promise<Photo>)=>Promise<void>}) {
  const accepted=acceptedCharacterView(slot)
  const [mode,setMode]=useState<'initial'|'revise'>(startFromId||slot.candidates.length&&(!settings.provider||settings.provider==='gpt')?'revise':'initial')
  const [baseId,setBaseId]=useState(startFromId??accepted?.id??slot.candidates[0]?.id??'')
  const [providerId,setProviderId]=useState<AndroidProvider>(settings.provider??'gpt')
  const provider=getAndroidProvider(providerId)??ANDROID_PROVIDERS[0]
  const [model,setModel]=useState<string>(provider.models.find(m=>m.value===settings.model)?.value??provider.models[0].value)
  const [quality,setQuality]=useState(settings.quality)
  const [enabled,setEnabled]=useState<string[]>(slot.references.map(r=>r.id))
  const [useSide,setUseSide]=useState(false)
  const [note,setNote]=useState('')
  const [consent,setConsent]=useState(false)
  const [strokes,setStrokes]=useState<GarmentStroke[]>([])
  const [image,setImage]=useState<HTMLImageElement>()
  const [error,setError]=useState('')
  const [diagnostic,setDiagnostic]=useState('')
  const [generating,setGenerating]=useState(false)
  const pending=useRef(false)
  const base=slot.candidates.find(row=>row.id===baseId)
  useEffect(()=>{
    setImage(undefined);setStrokes([]);setConsent(false)
    if(mode!=='revise'||!base)return
    let live=true
    void readStudio2Image(base.image).then(loadGarmentImage).then(img=>{if(live)setImage(img)},failure=>{if(live)setError(message(failure))})
    return()=>{live=false}
  },[mode,base?.image.id])
  const plan=useMemo(()=>{
    try{return {value:planCharacterView({angle,version,mode,provider:providerId,model,quality,base,side:useSide?side:undefined,note,references:slot.references.filter(r=>enabled.includes(r.id))})}}
    catch(cause){return {error:message(cause)}}
  },[angle,version,mode,providerId,model,quality,base,side,useSide,note,slot.references,enabled])
  const generate=async()=>{
    if(!plan.value||pending.current||!consent||parentBusy||mode==='revise'&&(!image||!strokes.length))return
    pending.current=true;setGenerating(true);setError('');setDiagnostic('')
    const current=plan.value
    try{
      await onGenerate({id:crypto.randomUUID(),createdAt:Date.now(),mode,provider:current.provider,model:current.model,quality:current.quality,size:mode==='initial'?current.size:'same-canvas',
        prompt:current.prompt,references:current.references,...(mode==='revise'?{baseId:base!.id}:{})},[],async()=>{
        try{
          const images=await Promise.all(current.references.map(ref=>readStudio2Image(ref.image)))
          if(mode==='initial'){
            const r=await androidStudio.generate({provider:current.provider,model:current.model,prompt:current.prompt,images,size:current.size,quality:current.quality})
            return stageStudio2Image(r.dataUrl,true)
          }
          const prepared=prepareGarmentEdit(image!,strokes)
          const res=await androidStudio.editBodySelection({model:current.model,prompt:current.prompt,quality:current.quality,size:prepared.frame.width+'x'+prepared.frame.height,base:prepared.image,mask:prepared.mask,references:images.slice(1),consent})
          const composite=compositeGarmentEdit(image!,await loadGarmentImage(res.dataUrl),prepared)
          return stageStudio2Image(composite,true)
        }catch(cause){setDiagnostic(androidDiagnosticSummary(cause));throw Error(androidGenerationError(cause,'生成失败，未自动重试。'))}
      })
    }catch(cause){setError(message(cause))}
    finally{pending.current=false;setGenerating(false)}
  }
  const busy=parentBusy||generating
  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-2"><Button disabled={busy} variant={mode==='initial'?'default':'outline'} onClick={()=>setMode('initial')}>首次／重新生成</Button>
      <Button disabled={busy||!slot.candidates.length} variant={mode==='revise'?'default':'outline'} onClick={()=>setMode('revise')}>同角度局部修订</Button></div>
    {mode==='initial' ? <p className="text-xs text-muted-foreground">新视角来自原造型母版与必要的原身份图，按需发送局部形体选区。不可见处由模型补全，非三维精确还原。</p> :
      <><label className="grid gap-1 text-sm">选择本角色已有同角度图<select className={field} disabled={busy} value={baseId} onChange={e=>setBaseId(e.target.value)}>{slot.candidates.map(row=><option key={row.id} value={row.id}>{row.id===slot.acceptedId?'当前定稿':row.acceptedAt?'旧定稿':'候选'} · {new Date(row.createdAt).toLocaleString()}</option>)}</select></label>
      {image&&<TargetPainter key={baseId} image={image} strokes={strokes} onChange={next=>{setStrokes(next);setConsent(false)}} disabled={busy}/>}</>}
    <section className={panel}><h3 className="font-medium">局部参考（只发送所勾选的裁切图）</h3>
      {slot.references.map(ref=><label key={ref.id} className="flex items-center gap-2 min-h-12 text-sm"><input type="checkbox" checked={enabled.includes(ref.id)} disabled={busy}
        onChange={e=>{setEnabled(old=>e.target.checked?[...old,ref.id]:old.filter(id=>id!==ref.id));setConsent(false)}}/>
        <div className="w-16 shrink-0"><AndroidCharacterReferencePreview image={ref.crop} label="选区"/></div><span>{ref.features.map(key=>CHARACTER_VIEW_FEATURES[key]).join('、')}</span></label>)}
      {!slot.references.length&&<p className="text-xs">未导入局部参考，可直接按母版及文字生成。</p>}
      {mode==='initial'&&angle==='rear'&&side&&<label className="flex items-center gap-2 min-h-11 text-sm"><input type="checkbox" checked={useSide} disabled={busy} onChange={e=>{setUseSide(e.target.checked);setConsent(false)}}/>同时借用本角色已验收侧面的形体信息</label>}
    </section>
    <label className="grid gap-1 text-sm">本次目标／修订说明（可选）<Textarea maxLength={1000} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);setConsent(false)}} placeholder="例如：只调整腰臀过渡曲线，保持其他体型。"/></label>
    <section className={panel}><h3 className="font-medium">本次生成设置</h3>
      <select aria-label="视角生图厂商" className={field} disabled={busy} value={provider.id} onChange={e=>{const selected=getAndroidProvider(e.target.value)!;setProviderId(selected.id);setModel(selected.models[0].value);setConsent(false)}}>{ANDROID_PROVIDERS.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <select aria-label="视角生图模型" className={field} disabled={busy} value={model} onChange={e=>{setModel(e.target.value);setConsent(false)}}>{provider.models.map(m=><option key={m.value} value={m.value}>{m.label}</option>)}</select>
      {provider.id==='gpt'&&<select aria-label="视角生图画质" className={field} disabled={busy} value={quality} onChange={e=>setQuality(e.target.value)}>{MODEL_QUALITIES.map(q=><option key={q}>{q}</option>)}</select>}
      {mode==='revise'&&provider.id!=='gpt'&&<p className="text-xs text-destructive">局部蒙版修订目前只支持 OpenAI。若需局部修订，请在此主动选择 OpenAI；不会自动切换厂商或重绘整图。</p>}
    </section>
    {plan.value&&<section className={panel}><h3 className="font-medium">本次实际输入 · {plan.value.references.length} 张图{mode==='revise'?'（另有目标蒙版）':''}</h3>
      <div className="grid grid-cols-3 gap-2">{plan.value.references.map((ref,i)=><AndroidCharacterReferencePreview key={ref.image.id} image={ref.image} label={`图${i+1} · ${ref.roles.join('、')}`}/>)}</div>
      <details><summary className="cursor-pointer text-xs">查看实际发送的提示词</summary><pre className="whitespace-pre-wrap break-words text-xs">{plan.value.prompt}</pre></details>
    </section>}
    {plan.error&&<p role="status" className="text-sm text-destructive">{plan.error}</p>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {diagnostic&&<AndroidDiagnosticCopy text={diagnostic}/>}
    <label className="flex min-h-11 items-start gap-2 text-sm"><input className="mt-1 shrink-0" type="checkbox" disabled={busy} checked={consent} onChange={e=>setConsent(e.target.checked)}/>我确认有权使用这些图片，并已核对{mode==='revise'?'本角色目标选区不包含头脸，以及局部参考':'本次参考图和角色身份'}。</label>
    <p className="text-xs text-muted-foreground">只有点击生成才会调用所选厂商一次，可能计费。先保存为候选，不自动替换定稿。</p>
    <Button className="min-h-11 w-full" disabled={!plan.value||busy||!consent||mode==='revise'&&(!image||!strokes.length)}
      onClick={()=>void generate()}>{busy?'处理中…':mode==='initial'?'生成 1 张视角候选':'生成 1 张局部修订候选'}</Button>
  </div>
}

function ViewReview({slot,version,candidateId,busy,onConfirm,onDiscard,onContinue}:{slot:CharacterViewSlot;version:CharacterVersion;candidateId:string;busy:boolean;onConfirm:()=>void;onDiscard:()=>void;onContinue:()=>void}) {
  const row=slot.candidates.find(c=>c.id===candidateId)
  const original=(row?.baseId?slot.candidates.find(c=>c.id===row.baseId):acceptedCharacterView(slot))?.image
  const [pair,setPair]=useState<ResultComparisonPair>()
  const [checks,setChecks]=useState<boolean[]>([false,false,false])
  const [error,setError]=useState('')
  if(!row)return <p role="alert">候选已不存在</p>
  const compare=async()=>{
    if(!original)return
    try{const [a,b]=await Promise.all([readStudio2Image(original),readStudio2Image(row.image)]);setPair({id:row.id,original:{url:a,label:'同视角原图'},candidate:{url:b,label:'候选'}})}
    catch(cause){setError(message(cause))}
  }
  return <div className="space-y-3">
    <p className="text-sm font-medium">{row.id===slot.acceptedId?'当前定稿':row.acceptedAt?'旧定稿':'候选 · 尚未收录'}</p>
    <div className="grid grid-cols-2 items-start gap-2"><AndroidCharacterReferencePreview image={original??version.master} label={original?'同视角原图':'原造型母版（不同角度）'}/><AndroidCharacterReferencePreview image={row.image} label="当前候选"/></div>
    {original?<Button variant="outline" className="min-h-11 w-full" onClick={()=>void compare()}>对比体型（拖动、等高）</Button>:<p className="text-xs text-muted-foreground">首次视角无同角度原图；按原身份及正面可确认结构核对，不以像素相同为验收依据。</p>}
    <div className="w-28"><AndroidCharacterReferencePreview image={version.identity} label="原身份图"/></div>
    {['人物身份、头部和五官符合预期（背面不回头）','指定体型达到预期，其他体量无明显漂移','动作、服饰、取景无非预期变化'].map((s,i)=><label key={s} className="flex min-h-11 gap-2 items-center text-sm"><input type="checkbox" checked={checks[i]} onChange={e=>setChecks(old=>old.map((v,j)=>j===i?e.target.checked:v))}/>{s}</label>)}
    <p className="text-xs text-muted-foreground">只更新此角色版本的当前视角定稿；保留旧定稿，不更改原母版、身份图或另一视角。不会重新生图。</p>
    <details><summary className="cursor-pointer text-xs">当时实际参考与提示词</summary><div className="grid grid-cols-3 gap-2">{row.references.map((ref,i)=><AndroidCharacterReferencePreview key={ref.image.id} image={ref.image} label={`图${i+1} · ${ref.roles.join('、')}`}/>)}</div><pre className="whitespace-pre-wrap break-words text-xs">{row.prompt}</pre></details>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="grid grid-cols-2 gap-2">
      <Button variant="outline" disabled={busy} onClick={onContinue}>继续修改</Button>
      {!row.acceptedAt&&<Button variant="outline" disabled={busy} className="text-destructive" onClick={onDiscard}>舍弃候选</Button>}
      <Button className="col-span-2 min-h-11" disabled={busy||!checks.every(Boolean)||slot.acceptedId===row.id} onClick={onConfirm}>满意，收录当前视角</Button>
    </div>
    {pair&&<ReferenceComparisonDialog result={null} pair={pair} open onOpenChange={open=>{if(!open)setPair(undefined)}}/>}
  </div>
}
