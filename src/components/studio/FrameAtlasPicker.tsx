import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AndroidImageViewer } from '@/components/studio/AndroidStudioUi'
import { androidStudio } from '@/lib/androidStudio'
import { filterFrameAtlas, frameAtlasPrompt, readFrameAtlasImage, type FrameAtlasCatalog, type FrameAtlasItem } from '@/lib/androidFrameAtlas'
import { makeStudio4UserTemplate, saveStudio4UserTemplate, type Studio4UserTemplate } from '@/lib/studio4Templates'
import { appendStudio4Style } from '@/lib/studio4StyleTemplates'
import { toast } from '@/lib/notifications'

type Kind = 'style'|'scene'|'video'|'negative'
const failure = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。'
const labels: Record<Kind,string> = { style:'通用画风词',scene:'画面复现',video:'动态建议',negative:'负面提示词' }

export function FrameAtlasPicker({ currentPrompt, onClose, onApply, onSave }: {
  currentPrompt: string; onClose: () => void; onApply: (prompt: string) => void; onSave: (row: Studio4UserTemplate) => void
}) {
  const [catalog, setCatalog] = useState<FrameAtlasCatalog>()
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [category, setCategory] = useState('全部')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<FrameAtlasItem>()
  const [kind, setKind] = useState<Kind>('style')
  const [imageIndex, setImageIndex] = useState(0)
  const [preview, setPreview] = useState<{url: string; key: string}>()
  const [confirmClear, setConfirmClear] = useState(false)
  const locked = useRef(false)
  useEffect(() => {
    let active = true
    void androidStudio.frameAtlasStatus().then(status => {
      if (active && status.installed) setCatalog(status)
    }, error => { if (active) setError(failure(error)) }).finally(() => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [])
  const categories = catalog ? [...new Set(catalog.items.map(item => item.category))] : []
  const filtered = filterFrameAtlas(catalog?.items ?? [], category, query)
  const prompt = selected ? frameAtlasPrompt(selected, kind, imageIndex) : ''

  async function importZip() {
    if (locked.current) return
    locked.current = true; setBusy(true); setError('')
    try {
      const result = await androidStudio.pickFrameAtlasZip()
      if ('cancelled' in result) return
      setCatalog(result); setCategory('全部'); setQuery(''); setSelected(undefined); setConfirmClear(false)
      toast.success('原版图鉴已导入本机')
    } catch (error) { setError(failure(error)) }
    finally { locked.current = false; setBusy(false) }
  }
  async function clearZip() {
    if (locked.current) return
    locked.current = true; setBusy(true); setError('')
    try { await androidStudio.clearFrameAtlas(); setCatalog(undefined); setSelected(undefined); setConfirmClear(false) }
    catch (error) { setError(failure(error)) }
    finally { locked.current = false; setBusy(false) }
  }
  function choose(item: FrameAtlasItem) {
    setSelected(item); setKind('style'); setImageIndex(0); setError('')
  }
  async function openImage(item: FrameAtlasItem, index: number) {
    if (!catalog || locked.current) return
    const source = item.images[index]?.src
    if (!source) return
    locked.current = true; setBusy(true); setError('')
    try {
      const url = await readFrameAtlasImage(androidStudio,catalog.revision,source)
      setPreview({url,key:catalog.revision+':'+source})
    } catch (error) { setError(failure(error)) }
    finally { locked.current = false; setBusy(false) }
  }
  function apply(append: boolean) {
    if (!prompt.trim()) return
    try { onApply(append ? appendStudio4Style(currentPrompt,prompt) : prompt); onClose() }
    catch (error) { setError(failure(error)) }
  }
  async function save() {
    if (!catalog || !selected || !prompt.trim() || locked.current) return
    locked.current = true; setBusy(true); setError('')
    try {
      const source = selected.images[imageIndex]?.src
      const cover = source ? await readFrameAtlasImage(androidStudio,catalog.revision,source) : undefined
      const row = makeStudio4UserTemplate(('图鉴 · '+selected.name+' · '+labels[kind]+(kind==='scene'?' '+(imageIndex+1):'')).slice(0,60),prompt)
      const saved = await saveStudio4UserTemplate(row,cover)
      toast.success('已另存提示词和原图至我的模板')
      onSave(saved); onClose()
    } catch (error) { setError(failure(error)) }
    finally { locked.current = false; setBusy(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent onEscapeKeyDown={event => { if (busy) event.preventDefault() }}
      className="max-h-[88dvh] w-[94vw] min-w-0 gap-3 overflow-y-auto p-4 sm:max-w-lg">
      <DialogTitle className="pr-8">Frame Atlas 原版图鉴</DialogTitle>
      <DialogDescription>原作者 Hailey · 只读取从本机选择的 ZIP；不执行其中代码、不联网、不自动生图。</DialogDescription>
      <p className="break-all text-xs text-muted-foreground">从 github.com/lhlGitHub/frame-atlas 下载仓库 ZIP，不必解压。导入后保留原图、原提示词和动态/负面建议。</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!loaded || busy} onClick={() => void importZip()}>{busy && !selected ? '处理中…' : catalog ? '重新导入 ZIP' : '导入原版 ZIP'}</Button>
        {(catalog || (loaded && error)) && <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmClear(true)}>移除本地图鉴</Button>}
      </div>
      {confirmClear && <div role="group" aria-label="确认移除原版图鉴" className="space-y-2 rounded-lg border p-2">
        <p className="text-sm">只移除应用内的原版 ZIP，不删除手机上的源文件、我的模板或生成历史。</p>
        <div className="flex gap-2"><Button type="button" variant="destructive" disabled={busy} onClick={() => void clearZip()}>确认移除</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirmClear(false)}>取消</Button></div>
      </div>}
      {!loaded && <p role="status" className="text-sm">读取本地图鉴…</p>}
      {catalog && <>
        <label className="block text-sm">搜索原版画风
          <input className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2 text-base" value={query} onChange={e => setQuery(e.target.value)} placeholder="画风、材质、英文名" /></label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="图鉴分类">
          {['全部',...categories].map(c => <Button key={c} type="button" size="sm" variant={category===c?'default':'outline'} onClick={() => setCategory(c)}>{c}</Button>)}
        </div>
        <p role="status" className="text-xs text-muted-foreground">共 {filtered.length} / {catalog.items.length} 种画风 · {catalog.items.reduce((count,row)=>count+row.images.length,0)} 张原图</p>
        <section aria-label="原版画风列表" className="grid min-w-0 grid-cols-2 gap-2">
          {filtered.map(item => <article key={catalog.revision+':'+item.id} className="min-w-0 space-y-1 rounded-xl border bg-card p-2 text-left">
            <button type="button" className="block w-full" disabled={busy} aria-haspopup="dialog" aria-label={'预览原图：'+item.name}
              onClick={() => void openImage(item,0)}>
              <AtlasThumb revision={catalog.revision} path={item.images[0]?.thumb} name={item.name} />
            </button>
            <button type="button" disabled={busy} aria-haspopup="dialog" onClick={() => choose(item)} className="block w-full min-h-11 break-words text-left text-sm font-medium">{item.name}</button>
            <span className="block text-xs text-muted-foreground">{item.category}</span>
          </article>)}
        </section>
      </>}
      {error && !selected && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Dialog open={!!selected} onOpenChange={open=> {if(!open&&!busy) { setSelected(undefined);setError('') }}}>
        <DialogContent onEscapeKeyDown={event=>{if(busy)event.preventDefault()}} className="max-h-[88dvh] w-[92vw] min-w-0 gap-3 overflow-y-auto p-3 sm:max-w-lg">
          <DialogTitle className="pr-8 break-words">{selected?.name}</DialogTitle>
          <DialogDescription>{selected?.note || '选择要使用的原版提示词。'}</DialogDescription>
          {selected&&catalog&&<>
            <button type="button" aria-label="查看原版大图" disabled={busy} onClick={()=>void openImage(selected,imageIndex)} className="mx-auto w-full rounded-lg border">
              <AtlasThumb key={imageIndex} revision={catalog.revision} path={selected.images[imageIndex]?.thumb} name={selected.name} large />
            </button>
            {selected.images.length>1&&<div className="flex flex-wrap gap-2" role="group" aria-label="选择对应参考图">
              {selected.images.map((img,index)=><Button type="button" key={img.src} disabled={busy} variant={imageIndex===index?'default':'outline'} onClick={()=>setImageIndex(index)}>图 {index+1}</Button>)}
            </div>}
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="选择提示词类型">
              {(['style','scene','video','negative'] as const).filter(mode=>frameAtlasPrompt(selected,mode,imageIndex).trim()).map(mode=><Button key={mode} type="button" size="sm" disabled={busy} variant={kind===mode?'default':'outline'} onClick={()=>setKind(mode)}>{labels[mode]}</Button>)}
            </div>
            <div tabIndex={0} aria-label="原版提示词" className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 text-sm [overflow-wrap:anywhere]">{prompt}</div>
            {(kind==='video'||kind==='negative')&&<p className="text-xs text-muted-foreground">这是辅助创作信息；不会自动加入生图请求。</p>}
            <div className="flex flex-wrap gap-2">
              {prompt.trim()&&<>
                <Button type="button" disabled={busy} onClick={()=>apply(!!currentPrompt.trim())}>{currentPrompt.trim()?'追加到当前提示词':'填入提示词'}</Button>
                {currentPrompt.trim()&&<Button type="button" variant="outline" disabled={busy} onClick={()=>apply(false)}>替换提示词</Button>}
                <Button type="button" variant="outline" disabled={busy} onClick={()=>void save()}>保存原图与提示词</Button>
              </>}
            </div>
          </>}
          {selected&&error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        </DialogContent>
      </Dialog>
      {preview&&<AndroidImageViewer open imageUrl={preview.url} albumKey={preview.key} onOpenChange={open=>{if(!open)setPreview(undefined)}} />}
    </DialogContent>
  </Dialog>
}

function AtlasThumb({revision,path,name,large=false}:{revision:string;path?:string;name:string;large?:boolean}) {
  const element=useRef<HTMLDivElement>(null)
  const [near,setNear]=useState(large||typeof IntersectionObserver!=='function')
  const [url,setUrl]=useState('')
  useEffect(()=>{
    if(near||!element.current)return
    const observer=new IntersectionObserver(([entry])=>{if(entry.isIntersecting)setNear(true)},{rootMargin:'120px'})
    observer.observe(element.current);return ()=>observer.disconnect()
  },[near])
  useEffect(()=>{
    if(!near||!path)return
    let active=true
    void readFrameAtlasImage(androidStudio,revision,path).then(image=>{if(active)setUrl(image)},()=>{})
    return ()=>{active=false}
  },[near,path,revision])
  return <div ref={element} className="aspect-video grid w-full place-items-center overflow-hidden rounded-md bg-muted">
    {url?<img src={url} alt={name} className="h-full w-full object-contain" decoding="async" />:<span className="text-xs text-muted-foreground">原图预览</span>}
  </div>
}
