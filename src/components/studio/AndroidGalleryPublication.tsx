import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AndroidCredentialInput } from '@/components/studio/AndroidCredentialInput'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { androidStudio } from '@/lib/androidStudio'
import {
  GALLERY_CATEGORIES, GALLERY_ORIGIN, GalleryError, galleryEdit, galleryGet, galleryList, galleryRequest, galleryUsage, galleryWithdraw,
  newPublicationId, prepareGalleryImage, readPublication, savePublication, updatePublicationById, resolveGalleryPublicationTitle, validGalleryTitle,
  type GalleryCategory, type GalleryUsage, type GalleryWork,
} from '@/lib/androidGalleryPublication'
import { toast } from 'sonner'

const message = (e: unknown) => e instanceof Error ? e.message : '作品展操作失败，请重试。'
const mb = (n: number) => (n / 1024 / 1024).toFixed(1)
const category = (s: string): GalleryCategory => GALLERY_CATEGORIES.includes(s as GalleryCategory) ? s as GalleryCategory : '其他'
function Category({value,onChange,disabled}:{value:GalleryCategory;onChange:(v:GalleryCategory)=>void;disabled?:boolean}) {
  return <select aria-label="作品分类" className="min-h-11 w-full rounded-md border bg-background px-3 text-sm" value={value} disabled={disabled} onChange={e=>onChange(category(e.target.value))}>
    {GALLERY_CATEGORIES.map(c=><option key={c} value={c}>{c}</option>)}
  </select>
}

function Usage({usage}:{usage:GalleryUsage}) {
  return <div className="rounded-lg border bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
    <p className="font-medium text-foreground">免费额度内的作品展自限</p>
    <p>作品 {usage.published}/{usage.maxItems} · 累计预留上传 {mb(usage.reservedBytes)}/{mb(usage.maxBytes)} MiB</p>
    <p>今日新增 {usage.newToday}/{usage.maxNewToday} · 对象写入 {usage.writeToday}/{usage.maxWritesToday}</p>
    <p>今日图片读取 {usage.readToday}/{usage.maxReadsToday}（UTC 日切换）</p>
    <p className="mt-1">达到限制即停止相关操作，不自动升级套餐。其他 Cloudflare 项目的 R2 用量仍共享免费额度，超额可能计费。</p>
  </div>
}

export function GallerySettingsPanel() {
  const [configured,setConfigured]=useState<boolean>()
  const [migrationPending,setMigrationPending]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [usage,setUsage]=useState<GalleryUsage>()
  const input=useRef<HTMLInputElement>(null)
  const locked=useRef(false)
  useEffect(()=>{let live=true;const field=input.current;void androidStudio.galleryStatus().then(s=>{if(live){setConfigured(s.configured);setMigrationPending(!!s.migrationPending)}},()=>{if(live)setError('无法读取本机配置。')});return()=>{live=false;if(field)field.value=''}},[])
  async function run(action:()=>Promise<void>) {
    if(locked.current)return;locked.current=true;setBusy(true);setError('')
    try{await action()}catch(e){setError(message(e))}finally{setBusy(false);locked.current=false}
  }
  return <div className="space-y-3">
    <p className="text-sm font-medium break-all">{GALLERY_ORIGIN}</p>
    <p className="text-xs text-muted-foreground">公开作品展使用独立 Pages 域名；发布和管理通过同一地址访问原作品展服务。</p>
    <p className="text-xs text-muted-foreground">作品展使用独立发布凭证（不是生图 API Key 或 Cloudflare 部署 Token）。先在后台 Worker 的 Variables and Secrets 中设置 PUBLISH_TOKEN，再在这里输入同一值。仅存储于本机 Android 安全存储。</p>
    <p role="status" className="text-sm">{configured===undefined?'读取配置中…':configured?(migrationPending?'已保存专用发布凭证，首次连接时将验证迁移':'已配置专用发布凭证'):'尚未配置发布凭证'}</p>
    <div className="flex gap-2">
      <AndroidCredentialInput ref={input} aria-label="作品展发布凭证" placeholder="输入或粘贴专用发布凭证" maxLength={1024} disabled={busy} />
      <Button variant="outline" type="button" className="min-h-11 shrink-0" disabled={busy} onClick={()=>run(async()=>{
        const field=input.current;if(!field)return;const previous=field.value
        const {key}=await androidStudio.pasteKeyFromClipboard({purpose:'gallery-token'})
        if(input.current===field&&field.value===previous)field.value=key
      })}>粘贴</Button>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" type="button" disabled={busy} onClick={()=>run(async()=>{
        const bytes=crypto.getRandomValues(new Uint8Array(32));const token=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
        if(input.current)input.current.value=token
        toast.info('已生成随机凭证，请先复制到 Cloudflare 的 PUBLISH_TOKEN Secret。')
      })}>生成随机凭证</Button>
      <Button variant="outline" type="button" disabled={busy} onClick={()=>run(async()=>{
        const value=input.current?.value.trim()||'';if(!value)throw new Error('先输入或生成凭证。')
        await androidStudio.copyGalleryTokenToClipboard({token:value});toast.success('已复制，请仅粘贴到自己的 Cloudflare Secret。')
      })}>复制输入值</Button>
      <Button type="button" disabled={busy} onClick={()=>run(async()=>{
        const token=input.current?.value.trim()||'';if(!token)throw new Error('请先输入发布凭证。')
        const s=await androidStudio.galleryConfigure({token});if(input.current)input.current.value='';setConfigured(s.configured);setMigrationPending(false);setUsage(await galleryUsage());toast.success('连接验证和凭证保存成功')
      })}>验证并保存</Button>
      {configured&&<Button type="button" variant="outline" disabled={busy} onClick={()=>run(async()=>{setUsage(await galleryUsage());setMigrationPending(false);toast.success('已读取作品展额度')})}>检测连接与额度</Button>}
      {configured&&<Button type="button" variant="outline" disabled={busy} onClick={()=>run(async()=>{await androidStudio.galleryClear();setConfigured(false);setMigrationPending(false);setUsage(undefined);if(input.current)input.current.value='';toast.success('已清除本机凭证，网站已发布作品不受影响')})}>清除本机凭证</Button>}
      <Button type="button" variant="ghost" onClick={()=>void androidStudio.galleryOpen().catch(e=>toast.error(message(e)))}>打开公开作品展</Button>
    </div>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
    {usage&&<Usage usage={usage}/>}
  </div>
}

export function GalleryPublishDialog({rowKey,loadOriginal,onClose,onChanged}:{rowKey:string;loadOriginal:()=>Promise<string>;onClose:()=>void;onChanged:()=>void}) {
  const [display,setDisplay]=useState<{url:string;bytes:number}>()
  const [work,setWork]=useState<GalleryWork>()
  const [storedId,setStoredId]=useState('')
  const [title,setTitle]=useState('')
  const [cat,setCat]=useState<GalleryCategory>('人物')
  const [consent,setConsent]=useState(false)
  const [configured,setConfigured]=useState<boolean>()
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(true)
  const [busy,setBusy]=useState(false)
  const [check,setCheck]=useState(0)
  const lock=useRef(false)
  useEffect(()=>{
    let live=true
    void (async()=>{
      try {
        const status=await androidStudio.galleryStatus()
        if(!live)return;setConfigured(status.configured)
        const previous=await readPublication(rowKey)
        if(!live)return
        setStoredId(previous?.id||'')
        setWork(undefined)
        if(previous && status.configured){
          try{
            const result=await galleryGet(previous.id)
            await savePublication(rowKey,result.id,result.status)
            if(!live)return
            setWork(result);setTitle(result.title);setCat(category(result.category))
            if(result.status==='published')return
          } catch(e){
            if(!(e instanceof GalleryError&&e.status===404))throw e
            // A missing cloud ID is not proof of withdrawal. Preserve its identity for
            // safe retry, but no longer present an old published record as confirmed.
            if(previous.status==='published')await savePublication(rowKey,previous.id,'pending')
          }
        }
        if(status.configured){
          const original=await loadOriginal()
          const img=await prepareGalleryImage(original)
          if(live)setDisplay(img)
        }
      }catch(e){if(live)setError(message(e))}
      finally{if(live)setLoading(false)}
    })()
    return()=>{live=false}
  },[rowKey,loadOriginal,check])
  const retry=()=>{setLoading(true);setError('');setCheck(x=>x+1)}
  const publicationTitle=resolveGalleryPublicationTitle(title,cat)
  async function publish() {
    if(lock.current||!display||!configured||!consent||!publicationTitle)return
    lock.current=true;setBusy(true);setError('')
    try{
      const id=work?.status==='withdrawn'||!storedId?newPublicationId():storedId
      // Persist the identity before network transmission so an uncertain response may be checked safely.
      await savePublication(rowKey,id,'pending');setStoredId(id)
      const result=await galleryRequest<GalleryWork>({operation:'publish',id,title:publicationTitle,category:cat,image:display.url,consent:true})
      await savePublication(rowKey,id,result.status);setWork(result);onChanged();toast.success('作品已公开发布')
    }catch(e){setError(message(e));onChanged()}
    finally{setBusy(false);lock.current=false}
  }
  const published=work?.status==='published'
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}>
    <DialogContent showCloseButton={!busy} className="flex max-h-[90dvh] flex-col overflow-hidden">
      <DialogTitle>发布到作品展</DialogTitle>
      <DialogDescription>仅上传你确认的展示图与标题、分类。不上传原始提示词、素材和生图密钥。公开后他人可以保存副本。</DialogDescription>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
      {loading&&<p role="status" className="text-sm">读取本机作品及云端状态…</p>}
      {configured===false&&<p className="text-sm text-muted-foreground">请在设置 → 作品展发布配置中验证并保存专用凭证。</p>}
      {error&&<div role="alert" className="space-y-2"><p className="text-sm text-destructive">{error}</p><Button type="button" variant="outline" disabled={busy} onClick={retry}>查询云端状态 / 重试准备</Button></div>}
      {published&&<div className="space-y-2 rounded-lg border p-3"><p className="font-medium">已发布 · {work.title}</p><p className="text-xs">请在「作品展管理」修改或撤下。不会覆盖本机历史。</p><Button variant="outline" onClick={()=>void androidStudio.galleryOpen().catch(e=>toast.error(message(e)))}>查看公开作品展</Button></div>}
      {!published&&display&&<><img className="max-h-[34dvh] w-full rounded-md bg-muted object-contain" src={display.url} alt="将公开的展示版照片（带AI生成标识）"/>
        <p className="text-xs text-muted-foreground">展示版约 {Math.ceil(display.bytes/1024)} KB，保留原图构图并附加 AI 生成标识。压缩版本可能不保留全部元数据；本机原图不变。</p>
        <label className="grid gap-1 text-sm">公开标题（选填）<Input aria-label="公开标题（选填）" maxLength={80} value={title} onChange={e=>setTitle(e.target.value)} placeholder={`留空使用「${cat}作品」`} disabled={busy}/></label>
        <p className="text-xs text-muted-foreground">留空时按分类生成默认标题，不使用提示词或历史名称。</p>
        <Category value={cat} onChange={setCat} disabled={busy}/>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0" checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy}/>我确认作品适合公开展示、拥有相关授权，并接受公开后可能被他人保存。</label>
        </>}
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-2 border-t bg-background pt-2">
      <Button type="button" variant="outline" disabled={busy} onClick={onClose}>关闭</Button>
      {!published&&display&&<Button type="button" disabled={loading||busy||!!error||!consent||!publicationTitle} onClick={()=>void publish()}>{busy?'发布中…':'确认公开发布'}</Button>}
      </div>
    </DialogContent>
  </Dialog>
}

export function GalleryManagerDialog({onClose,onChanged}:{onClose:()=>void;onChanged:()=>void}) {
  const [works,setWorks]=useState<GalleryWork[]>([])
  const [usage,setUsage]=useState<GalleryUsage>()
  const [page,setPage]=useState(1)
  const [more,setMore]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [selected,setSelected]=useState<GalleryWork>()
  const [title,setTitle]=useState('')
  const [cat,setCat]=useState<GalleryCategory>('其他')
  const [confirm,setConfirm]=useState(false)
  const lock=useRef(false)
  async function run(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await action()}catch(e){setError(message(e))}finally{setBusy(false);lock.current=false}}
  async function refresh(next=1){const [result,budget]=await Promise.all([galleryList(next),galleryUsage()]);setWorks(result.works);setPage(next);setMore(result.hasMore);setUsage(budget);setSelected(undefined);setConfirm(false)}
  useEffect(()=>{void run(()=>refresh())},[])
  return <Dialog open onOpenChange={open=>{if(!open&&!busy)onClose()}}>
    <DialogContent showCloseButton={!busy} className="max-h-[90dvh] overflow-y-auto">
      <DialogTitle>作品展管理</DialogTitle>
      <DialogDescription>这里读取云端发布记录，即使已删除本机历史也可以撤下。撤下不删除本机原图。</DialogDescription>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>void androidStudio.galleryOpen().catch(e=>toast.error(message(e)))}>打开作品展</Button><Button variant="outline" disabled={busy} onClick={()=>void run(()=>refresh(page))}>刷新</Button></div>
      {usage&&<Usage usage={usage}/>}
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      {!works.length&&!busy&&!error&&<p className="text-sm text-muted-foreground">暂无发布记录。</p>}
      {works.map(w=><div key={w.id} className="rounded-md border p-2 space-y-1">
        <div className="flex items-center justify-between gap-2"><p className="text-sm break-all">{w.title}</p><span className="text-xs text-muted-foreground shrink-0">{w.status==='published'?'已发布':'待完成'}</span></div>
        <p className="text-xs text-muted-foreground">{w.category}</p>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={()=>{setSelected(w);setTitle(w.title);setCat(category(w.category));setConfirm(false)}}>管理</Button>
        {selected?.id===w.id&&<div className="space-y-2 rounded-md bg-muted/30 p-2">
          {w.status==='published'&&w.kind==='ai'&&<><Input aria-label="编辑公开标题" value={title} maxLength={80} onChange={e=>setTitle(e.target.value)} disabled={busy}/><Category value={cat} onChange={setCat} disabled={busy}/><Button disabled={busy||!validGalleryTitle(title)} onClick={()=>void run(async()=>{await galleryEdit(w.id,title.trim(),cat);await refresh(page);onChanged();toast.success('作品信息已更新')})}>保存信息</Button></>}
          {confirm?<div className="space-y-1"><p className="text-xs text-destructive">撤下后公开链接不可访问；已保存的副本无法收回，本机原图保留。</p><Button variant="destructive" disabled={busy} onClick={()=>void run(async()=>{await galleryWithdraw(w.id);await updatePublicationById(w.id,'withdrawn');onChanged();toast.success('作品已撤下');await refresh(page)})}>确认撤下</Button><Button variant="ghost" disabled={busy} onClick={()=>setConfirm(false)}>取消</Button></div>:<Button variant="outline" className="text-destructive" disabled={busy} onClick={()=>setConfirm(true)}>撤下作品</Button>}
        </div>}
      </div>)}
      <div className="flex items-center justify-between"><Button variant="outline" disabled={busy||page===1} onClick={()=>void run(()=>refresh(page-1))}>上一页</Button><span className="text-xs">第 {page} 页</span><Button variant="outline" disabled={busy||!more} onClick={()=>void run(()=>refresh(page+1))}>下一页</Button></div>
      <Button variant="outline" disabled={busy} onClick={onClose}>关闭</Button>
    </DialogContent>
  </Dialog>
}
