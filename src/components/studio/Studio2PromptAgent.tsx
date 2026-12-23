import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { AndroidImageViewer } from './AndroidStudioUi'
import { ReferenceComparisonDialog, type ResultComparisonPair } from '@/components/common/ReferenceComparisonDialog'
import { androidStudio } from '@/lib/androidStudio'
import { readStudio2Image, STUDIO2_ROLE_LABELS, type Studio2History, type StoredImage } from '@/lib/androidFixedCharacter'
import { makeAgentRecord, originalGenerationParameters, parseAgentEvaluation, readAgentConfig, readAgentRecords, relevantExperiences, saveAgentRecord, type AgentFeedback, type AgentRecord } from '@/lib/promptAgent'

async function analysisImage(image: StoredImage) {
  const src = await readStudio2Image(image)
  const photo = new Image(); photo.src = src; await photo.decode()
  const ratio = Math.min(1, 1024 / Math.max(photo.naturalWidth, photo.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(photo.naturalWidth*ratio)); canvas.height = Math.max(1, Math.round(photo.naturalHeight*ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('无法准备分析图片')
  ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(photo,0,0,canvas.width,canvas.height)
  const result = canvas.toDataURL('image/jpeg', .82)
  if (!result.startsWith('data:image/jpeg;base64,') || result.length > 1_300_000) throw Error('分析图片无法压缩，请检查源图')
  return result
}
function AgentThumb({image,label,onOpen,disabled}: {image: StoredImage;label:string;onOpen:(url:string)=>void;disabled:boolean}) {
  const [loaded,setLoaded] = useState<{ id:string; url:string }>()
  useEffect(()=>{ let live=true; void readStudio2Image(image).then(url=>{if(live)setLoaded({id:image.id,url})},()=>{if(live)setLoaded({id:image.id,url:''})});return()=>{live=false} },[image])
  const src=loaded?.id===image.id ? loaded.url : undefined
  return <button type="button" aria-label={'预览'+label} disabled={disabled||!src} onClick={()=>{if(src)onOpen(src)}}
    className="min-w-0 rounded-lg border p-1 text-center text-xs disabled:opacity-70">
    <p>{label}</p>{src ? <img src={src} alt={label} className="h-52 w-full object-contain" /> : <p>{src===undefined?'正在读取图片…':'未能读取图片'}</p>}
  </button>
}
const feedbackLabels: Record<AgentFeedback,string> = { satisfied:'满意',partial:'部分改善',ineffective:'无效' }
const errText = (err: unknown) => err instanceof Error ? err.message : typeof (err as {message?:unknown})?.message === 'string' ? String((err as {message:string}).message) : '操作未完成，请核对用量和本机存储。没有自动重试。'
export function Studio2PromptAgent({item,history,onClose,onGenerate,onDiscard}: {
  item: Studio2History; history: Studio2History[]; onClose:()=>void; onGenerate:(record:AgentRecord)=>Promise<AgentRecord>; onDiscard:(record:AgentRecord,note:string)=>Promise<AgentRecord>
}) {
  const config = readAgentConfig()
  const [records,setRecords] = useState<AgentRecord[]>()
  const [selected,setSelected] = useState<AgentRecord>()
  const [goal,setGoal] = useState('')
  const [note,setNote] = useState('')
  const [applied,setApplied] = useState(false)
  const [busy,setBusy] = useState('')
  const [error,setError] = useState('')
  const [preview,setPreview] = useState<{url:string;label:string}>()
  const [comparison,setComparison] = useState<ResultComparisonPair>()
  const previewTrigger = useRef<HTMLElement|null>(null)
  const pending = useRef(false)
  const current = selected
  const candidate = current?.candidateId && !current.discardedAt ? history.find(row=>row.id===current.candidateId) : undefined
  async function refresh() {
    const rows = await readAgentRecords()
    setRecords(rows)
    return rows
  }
  useEffect(()=>{
    let active = true
    void readAgentRecords().then(rows=>{
      if (!active) return
      const latest=rows.filter(r=>r.sourceId===item.id).sort((a,b)=>b.createdAt-a.createdAt)[0]
      setRecords(rows);setSelected(latest);setGoal(latest?.goal??'');setNote(latest?.feedbackNote??'')
    },()=>{if(active)setError('读取本机 Agent 优化记录失败，请关闭后重试')})
    return ()=>{active=false}
  },[item.id])
  async function perform(label:string,fn:()=>Promise<void>) {
    if(pending.current) return
    pending.current=true;setBusy(label);setError('')
    try { await fn() } catch(err) { setError(errText(err)) }
    finally {pending.current=false;setBusy('')}
  }
  async function analyze() {
    if (!records || !goal.trim()) return
    await perform('云端正在分析…',async()=>{
      const referenceImages: string[]=[]
      for(const r of item.references) referenceImages.push(await analysisImage(r.image))
      const original = await analysisImage(item.result)
      const payload = {goal:goal.trim(), originalPrompt:item.prompt, parameters:originalGenerationParameters(item),
        references:item.references.map((r,i)=>({number:i+1,roles:r.roles.map(role=>STUDIO2_ROLE_LABELS[role])})),
        requestedChanges:item.draft.changes, memory:config.useMemory?relevantExperiences(records,item):[]}
      const raw = await androidStudio.promptAgent({ operation:'optimize', model:config.model,maxTokens:config.maxTokens,context:JSON.stringify(payload),images:[...referenceImages,original] })
      const record=makeAgentRecord(item,goal.trim(),config,raw)
      await saveAgentRecord(record);setSelected(record);setRecords(old=>[record,...(old??[])]);setNote('');setApplied(false)
    })
  }
  async function generate() {
    if (!current || current.attemptedAt || !applied || !current.suggestion.patches.length) return
    await perform('正在生成候选图…',async()=>{
      const started = {...current,attemptedAt:Date.now()}
      // Persist before submitting. An interrupted session never silently resubmits a paid request.
      await saveAgentRecord(started);setSelected(started)
      setRecords(old=>old?.map(r=>r.id===started.id?started:r))
      try {
        const finished=await onGenerate(started)
        setSelected(finished);setRecords(old=>old?.map(r=>r.id===finished.id?finished:r))
      } catch(err) {
        const failed={...started,generationFailure:errText(err).slice(0,1000)}
        await saveAgentRecord(failed);setSelected(failed)
        setRecords(old=>old?.map(r=>r.id===failed.id?failed:r));throw err
      }
    })
  }
  async function evaluate() {
    if(!current||!candidate||current.evaluation) return
    await perform('云端正在对比…',async()=>{
      const images:string[]=[]
      for(const r of item.references) images.push(await analysisImage(r.image))
      images.push(await analysisImage(item.result),await analysisImage(candidate.result))
      const raw=await androidStudio.promptAgent({operation:'evaluate',model:current.agentModel,maxTokens:config.maxTokens,
        context:JSON.stringify({goal:current.goal,originalPrompt:current.originalPrompt,optimizedPrompt:current.optimizedPrompt,
          references:item.references.map((r,i)=>({number:i+1,roles:r.roles})),requestedChanges:item.draft.changes}),
        images})
      const next={...current,evaluation:parseAgentEvaluation(raw)}
      await saveAgentRecord(next);setSelected(next);await refresh()
    })
  }
  async function feedback(value:AgentFeedback) {
    if(!current||!candidate) return
    await perform('保存验收…',async()=>{
      const next=value==='ineffective' ? await onDiscard(current,note) : {...current,feedback:value,feedbackNote:note.trim().slice(0,1000)}
      if(value!=='ineffective') await saveAgentRecord(next)
      setSelected(next);setRecords(old=>old?.map(r=>r.id===next.id?next:r))
    })
  }
  function openPreview(url:string,label:string) {
    previewTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setPreview({url,label})
  }
  function stepPreview(direction: -1|1) {
    if(!preview || !candidate) return
    const next=preview.label==='原结果' && direction===1 ? {image:candidate.result,label:'优化结果'} :
      preview.label==='优化结果' && direction===-1 ? {image:item.result,label:'原结果'} : undefined
    if(!next) return
    const from=preview
    void readStudio2Image(next.image).then(url=>setPreview(current=>current===from?{url,label:next.label}:current),
      ()=>setError('本机图片读取失败，请关闭预览后重试'))
  }
  async function compare() {
    if(!candidate||!current||preview||comparison) return
    await perform('正在读取对比图片…',async()=>{
      const [original,optimized]=await Promise.all([readStudio2Image(item.result),readStudio2Image(candidate.result)])
      setComparison({id:current.id,original:{url:original,label:'原结果'},candidate:{url:optimized,label:'优化结果'}})
    })
  }
  const previous=records?.filter(r=>r.sourceId===item.id).sort((a,b)=>b.createdAt-a.createdAt)??[]
  return <><Dialog open onOpenChange={open=>{if(!open&&!pending.current)onClose()}}>
    <DialogContent showCloseButton={!busy} className="max-h-[90dvh] w-[96vw] max-w-none overflow-y-auto p-3 gap-3 sm:max-w-xl" onEscapeKeyDown={e=>{if(pending.current)e.preventDefault()}} onInteractOutside={e=>{if(pending.current)e.preventDefault()}}>
      <DialogHeader><DialogTitle>私人 Agent · 提示词优化</DialogTitle><DialogDescription>{item.assetName} · v{item.version.number} · {item.draft.model}；不修改人物母版、参考图顺序或生图参数。</DialogDescription></DialogHeader>
      <div className="grid grid-cols-2 gap-2"><AgentThumb key={'original:'+item.result.id} image={item.result} label="原结果" disabled={!!busy} onOpen={url=>openPreview(url,'原结果')}/>{candidate?<AgentThumb key={'candidate:'+candidate.result.id} image={candidate.result} label="优化结果" disabled={!!busy} onOpen={url=>openPreview(url,'优化结果')}/>:<div className="grid place-items-center rounded-lg border text-xs text-muted-foreground">{current?.discardedAt?'无效候选已删除':current?.candidateId?'候选图已不可用':'候选图待生成'}</div>}</div>
      {candidate&&<Button type="button" variant="outline" disabled={!!busy} className="min-h-11" onClick={()=>void compare()}>对比体型</Button>}
      <details><summary className="cursor-pointer text-xs">原始参考图及发送顺序（{item.references.length} 张）</summary>
        <ol className="mt-1 list-decimal pl-4 text-xs">{item.references.map((r,i)=><li key={i}>{'图'+(i+1)+'：'+r.roles.map(role=>STUDIO2_ROLE_LABELS[role]).join('、')}</li>)}</ol>
      </details>
      <label className="grid gap-1 text-sm">哪里不满意？<Textarea maxLength={1000} value={goal} disabled={!!busy||!!current} onChange={e=>setGoal(e.target.value)} placeholder="例如：人物衣服正确，但希望保持母版的肩宽和头身比例。" /></label>
      <p className="text-xs text-muted-foreground">分析模型：{current?.agentModel??config.model}。确认分析会发送原提示词、压缩参考图和原结果至 OpenAI，{config.useMemory?'以及同模型、同修改类型的已验收经验。':'不使用历史经验。'}可能计费；不会发起生图。</p>
      {!current && <Button type="button" disabled={!records||!goal.trim()||!!busy} onClick={()=>void analyze()}>确认云端分析</Button>}
      {current&&<section className="space-y-2 rounded-lg border p-2 text-sm">
        <p className="font-semibold">为什么改</p><p className="whitespace-pre-wrap break-words">{current.suggestion.reason}</p>
        <p className="font-semibold">改了什么</p>
        {current.suggestion.patches.length===0?<p>没有可靠的文字修改建议。不发起生图。</p>:current.suggestion.patches.map((p,i)=><div key={i} className="space-y-1 rounded border p-2 text-xs break-words whitespace-pre-wrap"><div className="text-red-600 dark:text-red-300">原：{p.before}</div><div className="text-green-700 dark:text-green-300">新：{p.after||'（删除）'}</div></div>)}
        <p className="text-xs text-muted-foreground break-words whitespace-pre-wrap">{current.suggestion.limitations}</p>
        <details><summary className="cursor-pointer">完整优化提示词</summary><pre className="whitespace-pre-wrap break-words text-xs">{current.optimizedPrompt}</pre></details>
        {!current.attemptedAt && current.suggestion.patches.length>0 && <div className="flex flex-wrap gap-2">
          {!applied?<Button variant="outline" disabled={!!busy} onClick={()=>setApplied(true)}>应用建议</Button>:<Button disabled={!!busy} onClick={()=>void generate()}>确认生成（可能计费）</Button>}
        </div>}
        {applied&&!current.attemptedAt&&<p className="text-xs text-muted-foreground">只用优化后的文字，沿用原生图模型、参数及全部原参考图，不将原结果当作新参考图。</p>}
        {current.attemptedAt&&!current.candidateId&&<p role="status" className="break-words">已记录生成尝试。{current.generationFailure??'结果尚未确认，请先核对历史及用量。'}不自动重试。</p>}
        {current.discardedAt?<div className="space-y-1 border-t pt-2">
          <p className="font-semibold">改完有没有效果</p>
          <p role="status">已保存：无效 · 候选图已从生成历史删除，失败经验保留。</p>
          {current.evaluation&&<p className="whitespace-pre-wrap break-words">{current.evaluation}</p>}
          {current.feedbackNote&&<p className="whitespace-pre-wrap break-words">验收意见：{current.feedbackNote}</p>}
        </div>:current.candidateId&&!candidate&&<p>候选历史已不可用，不进行自动补生成。</p>}
        {candidate&&<div className="space-y-2 border-t pt-2">
          <p className="font-semibold">改完有没有效果</p>
          {!current.evaluation?<Button variant="outline" disabled={!!busy} onClick={()=>void evaluate()}>让 Agent 对比效果（可能计费）</Button>:<p className="whitespace-pre-wrap break-words">{current.evaluation}</p>}
          <label className="grid gap-1">你的验收意见（可选）<Textarea maxLength={1000} disabled={!!busy} value={note} onChange={e=>setNote(e.target.value)} /></label>
          <p className="text-xs text-muted-foreground">点击「无效」会直接删除候选图的生成历史，保留原图和失败经验。</p>
          <div className="flex flex-wrap gap-2">{(Object.keys(feedbackLabels) as AgentFeedback[]).map(key=><Button key={key} variant={current.feedback===key?'default':'outline'} disabled={!!busy} onClick={()=>void feedback(key)}>{feedbackLabels[key]}</Button>)}</div>
          <p className="text-xs text-muted-foreground">{current.feedback?'已保存：'+feedbackLabels[current.feedback]:'待人工验收，不视作已验证经验。'}</p>
        </div>}
        <Button variant="outline" disabled={!!busy} onClick={()=>{setSelected(undefined);setApplied(false);setNote('')}}>重新提出优化目标</Button>
      </section>}
      {previous.length>0&&<details><summary className="cursor-pointer text-sm">本结果的优化记录（{previous.length}）</summary>
        <div className="grid gap-2 pt-2">{previous.map(r=><Button key={r.id} variant="outline" className="h-auto min-h-11 justify-start whitespace-normal text-left break-words" disabled={!!busy} onClick={()=>{setSelected(r);setGoal(r.goal);setNote(r.feedbackNote??'');setApplied(false)}}>{new Date(r.createdAt).toLocaleString()} · {r.goal.slice(0,80)} · {r.feedback?feedbackLabels[r.feedback]:r.candidateId?'待验收':'待验证'}</Button>)}</div>
      </details>}
      {busy&&<p role="status">{busy} 请勿重复提交。</p>}
      {error&&<p role="alert" className="break-words text-destructive">{error}</p>}
    </DialogContent>
  </Dialog>
  {preview && <AndroidImageViewer imageUrl={preview.url} open onOpenChange={open=>{if(!open)setPreview(undefined)}} onCloseAutoFocus={event=>{if(previewTrigger.current?.isConnected){event.preventDefault();previewTrigger.current.focus()}}}
    sequence={{index:preview.label==='原结果'?0:1,count:candidate?2:1,onStep:stepPreview,label:preview.label,hideControls:true}} />}
  <ReferenceComparisonDialog result={null} pair={comparison} open={!!comparison} onOpenChange={open=>{if(!open)setComparison(undefined)}} />
  </>
}
