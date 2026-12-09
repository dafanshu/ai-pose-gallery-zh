import { useEffect, useRef, useState } from 'react'
import { AndroidSaveImage } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { readCharacterArchive, readCharacterArchiveImage, type CharacterArchiveSheet } from '@/lib/androidCharacterArchive'
import { readStudio2Image, type CharacterAsset, type CharacterVersion } from '@/lib/androidFixedCharacter'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { androidStudio } from '@/lib/androidStudio'
import { CARD_ANGLES, CARD_DETAILS, renderCharacterCard, type CardAngle, type CardDetail, type CardImage, type CardPoint } from '@/lib/characterCard'

type SampleSource = 'portrait' | 'master'
type DetailSelection = { source: SampleSource; point: CardPoint }
const field = 'min-h-11 w-full min-w-0 rounded-md border bg-background px-2 py-1.5'

async function decodeLocal(url?: string) {
  if (!isAndroidLocalImage(url)) return
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

function imageColor(image: HTMLImageElement, { x, y }: CardPoint) {
  const c = document.createElement('canvas')
  c.width = c.height = 1
  const ctx = c.getContext('2d')
  if (!ctx) throw Error('不能从图中取色')
  const px = Math.min(image.naturalWidth-1,Math.max(0,Math.floor(x*image.naturalWidth)))
  const py = Math.min(image.naturalHeight-1,Math.max(0,Math.floor(y*image.naturalHeight)))
  ctx.drawImage(image,px,py,1,1,0,0,1,1)
  return '#'+Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3),v=>v.toString(16).padStart(2,'0')).join('')
}

export function AndroidCharacterCard({ asset, version, disabled }: { asset: CharacterAsset; version: CharacterVersion; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button type="button" variant="outline" className="min-h-11" disabled={disabled} onClick={() => setOpen(true)}>制作角色卡</Button>
    {open && <CardDialog key={JSON.stringify([asset.id, version.number, version.master.id])} asset={asset} version={version} close={() => setOpen(false)} />}
  </>
}

function CardDialog({ asset, version, close }: { asset: CharacterAsset; version: CharacterVersion; close: () => void }) {
  const [name, setName] = useState(asset.name.slice(0,28))
  const [description, setDescription] = useState(asset.description.slice(0,320))
  const [prompt, setPrompt] = useState('')
  const [makeupDraft, setMakeupDraft] = useState('')
  const [makeup, setMakeup] = useState('')
  const [makeupStatus, setMakeupStatus] = useState('')
  const [identifyingMakeup, setIdentifyingMakeup] = useState(false)
  const [archive, setArchive] = useState<CharacterArchiveSheet[]>()
  const [archiveFailed, setArchiveFailed] = useState(false)
  const [sheetId, setSheetId] = useState('')
  const [portrait, setPortrait] = useState<HTMLImageElement>()
  const [master, setMaster] = useState<HTMLImageElement>()
  const [localFailed, setLocalFailed] = useState(false)
  const [overrides, setOverrides] = useState<Partial<Record<CardAngle, { url: string }>>>({})
  const [details, setDetails] = useState<Partial<Record<CardDetail, DetailSelection>>>({})
  const [active, setActive] = useState<CardDetail | '取色'>('妆容')
  const [source, setSource] = useState<SampleSource>('portrait')
  const [colors, setColors] = useState<string[]>([])
  const [preview, setPreview] = useState('')
  const [issue, setIssue] = useState('')
  const [busy, setBusy] = useState(false)
  const previewAnchor = useRef<HTMLImageElement>(null)
  useEffect(() => { if (preview) previewAnchor.current?.scrollIntoView({block:'nearest'}) },[preview])
  const pending = useRef(false)
  const live = useRef(true)
  const chosen = archive?.find(row => row.id === sheetId)
  const archivedFront = chosen?.views.find(view => view.angle === 'front')
  const separatePortrait = version.identity.id !== version.master.id ? portrait : undefined
  const makeupSource = separatePortrait ? '身份图' : overrides.front ? '手动选择的正面图' : archivedFront ? '同版本档案正面图' : (portrait || master) ? '造型母版' : ''
  const sampleImage = source === 'portrait' ? portrait : master
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  useEffect(() => {
    let current = true
    void Promise.allSettled([
      readStudio2Image(version.identity).then(decodeLocal),
      (version.master.id === version.identity.id ? readStudio2Image(version.identity) : readStudio2Image(version.master)).then(decodeLocal),
      readCharacterArchive(asset, version),
    ]).then(([p,m,a]) => {
      if (!current) return
      if (p.status==='fulfilled') setPortrait(p.value)
      if (m.status==='fulfilled') setMaster(m.value)
      setLocalFailed(p.status==='rejected' || m.status==='rejected' || !p.value || !m.value)
      if (a.status==='fulfilled') { setArchive(a.value); setSheetId(a.value[0]?.id ?? '') }
      else { setArchive([]); setArchiveFailed(true) }
    })
    return () => { current = false }
  }, [asset, version])
  const invalidate = () => { setPreview(''); setIssue('') }
  const choose = async (key: CardAngle) => {
    if (pending.current) return
    pending.current = true; setBusy(true); setIssue('')
    try {
      const picked = await androidStudio.pickImage()
      if (!('dataUrl' in picked) || !live.current) return
      if (!isAndroidLocalImage(picked.dataUrl)) throw Error('无法读取所选本机图片')
      setOverrides(old => ({ ...old, [key]: { url:picked.dataUrl } }))
      setPreview('')
    } catch { if (live.current) setIssue('选图失败，原素材不变。') }
    finally { pending.current=false; if(live.current)setBusy(false) }
  }
  const takeSample = (point: CardPoint) => {
    if (!sampleImage) return
    invalidate()
    if (active === '取色') {
      try {
        const hex = imageColor(sampleImage, point)
        setColors(old => old.includes(hex) || old.length>=4 ? old : [...old,hex])
      } catch { setIssue('取色失败，原图不变。') }
    } else setDetails(old => ({ ...old, [active]: { source, point } }))
  }
  const identifyMakeup = async () => {
    if (pending.current || !makeupSource) return
    pending.current = true; setBusy(true); setIdentifyingMakeup(true); setMakeupStatus('')
    try {
      const image = separatePortrait?.src ?? overrides.front?.url
        ?? (archivedFront ? await readCharacterArchiveImage(archivedFront) : (portrait ?? master)?.src)
      if (!isAndroidLocalImage(image)) {
        if (live.current) setMakeupStatus('当前来源无法读取，可手动填写妆容。')
        return
      }
      const { description: result } = await androidStudio.extractMakeupDescription({ image })
      if (!live.current) return
      if (typeof result !== 'string' || !result.trim()) throw Error('没有识别到可确认的妆容。')
      setMakeupDraft(result.slice(0,160))
      setMakeupStatus('草稿已生成，可修改后点「采用妆容」上卡。')
    } catch (error) {
      if (!live.current) return
      const message = (error as { message?: unknown } | null)?.message
      setMakeupStatus(typeof message === 'string' && message ? message : '识别未完成，可手动填写。')
    } finally {
      pending.current = false
      if (live.current) { setBusy(false); setIdentifyingMakeup(false) }
    }
  }
  const compose = async () => {
    if (pending.current) return
    pending.current=true; setBusy(true); setIssue(''); setPreview('')
    try {
      const errors: string[] = []
      const pairs = await Promise.all(CARD_ANGLES.map(async ([key,label]) => {
        const stored = chosen?.views.find(v=>v.angle===key)
        try {
          const url=overrides[key]?.url ?? (stored ? await readCharacterArchiveImage(stored) : undefined)
          const image=await decodeLocal(url)
          if ((url || stored) && !image) errors.push(label)
          return [key,image] as const
        } catch { errors.push(label); return [key,undefined] as const }
      }))
      if (!live.current) return
      const sources={portrait,master}
      const detailImages: Partial<Record<CardDetail, CardImage>> = {}
      for (const key of CARD_DETAILS) {
        const selection=details[key]
        if (selection && sources[selection.source]) detailImages[key]={image:sources[selection.source]!,point:selection.point}
      }
      if (!master && !portrait && !pairs.some(([,image])=>image)) throw Error('这张卡没有可读取的本机素材。')
      setPreview(renderCharacterCard({name,version:version.number,description,prompt,makeup,portrait,master,
        angles:Object.fromEntries(pairs),details:detailImages,colors}))
      if (errors.length) setIssue(`${errors.join('、')}原图无法读取，角色卡保留空位。`)
    } catch(e) {
      if(live.current)setIssue(e instanceof Error ? e.message : '无法排版，原素材未改动。')
    } finally { pending.current=false; if(live.current)setBusy(false) }
  }

  return <Dialog open onOpenChange={next=>{if(!next && !pending.current)close()}}>
    <DialogContent className="flex max-h-[91dvh] w-[calc(100%-1rem)] max-w-3xl flex-col gap-2.5 p-3 sm:p-5">
      <DialogHeader className="shrink-0 pr-8">
        <DialogTitle>制作角色卡</DialogTitle>
        <DialogDescription>{asset.name} · V{version.number}。本机排版，不消耗生图额度，不改母版。</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 min-w-0 space-y-3 overflow-y-auto overscroll-contain">
        <fieldset disabled={busy} className="grid min-w-0 gap-2 text-sm">
          <label className="grid gap-1">卡片名称<input className={field} value={name} maxLength={28} onChange={e=>{setName(e.currentTarget.value);invalidate()}} /></label>
          <label className="grid gap-1">人物简介<textarea className={field} rows={2} value={description} maxLength={320} placeholder="可补写角色身份、性格等，不从图猜测"
            onChange={e=>{setDescription(e.currentTarget.value);invalidate()}} /></label>
          <label className="grid gap-1">三视图档案<select className={field} value={sheetId} disabled={!archive?.length} onChange={e=>{setSheetId(e.currentTarget.value);invalidate()}}>
            <option value="">{archive ? '不使用已收录三视图' : '读取已有档案…'}</option>
            {archive?.map((row,i)=><option key={row.id} value={row.id}>{i===0?'最新 · ':''}{new Date(row.createdAt).toLocaleString()} · {row.views.length} 张</option>)}
          </select></label>
          {archiveFailed && <p className="text-xs text-destructive">档案读取失败，可手动选已有角度。</p>}
          {localFailed && <p className="text-xs text-destructive">部分母版素材不可读取，角色卡将留空。</p>}
          <details className="rounded-md border px-2 pb-2">
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium">补录已有角度</summary>
            <p className="mb-2 text-xs text-muted-foreground">只选这个版本现有的图。不选就留空，不会生成 45°。</p>
            <div className="grid grid-cols-2 gap-2">
              {CARD_ANGLES.map(([key,label])=><div key={key} className="min-w-0 rounded border p-1.5">
                <p className="text-xs">{label} · {overrides[key] ? '手动选图' : chosen?.views.some(x=>x.angle===key) ? '已收录' : '未收录'}</p>
                <div className="flex flex-wrap gap-1">
                  <Button type="button" size="sm" variant="outline" className="min-h-10" aria-label={`从相册选${label}`} onClick={()=>void choose(key)}>选图</Button>
                  {overrides[key]&&<Button type="button" size="sm" variant="ghost" className="min-h-10" onClick={()=>{setOverrides(old=>{const next={...old};delete next[key];return next});invalidate()}}>还原</Button>}
                </div>
              </div>)}
            </div>
          </details>
          <details className="rounded-md border px-2 pb-2">
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium">原图细节与配色</summary>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1">取自<select aria-label="细节来源" className={field} value={source} onChange={e=>setSource(e.currentTarget.value as SampleSource)}>
                <option value="portrait">身份图</option><option value="master">造型母版</option>
              </select></label>
              <label className="grid gap-1">用于<select aria-label="用于" className={field} value={active} onChange={e=>setActive(e.currentTarget.value as CardDetail|'取色')}>
                {([...CARD_DETAILS,'取色'] as const).map(x=><option key={x}>{x}</option>)}
              </select></label>
            </div>
            {sampleImage ? <button type="button" aria-label={`从原图选择${active}区域`} className="mt-2 block max-w-full overflow-hidden rounded border"
              onClick={e=>{
                const r=e.currentTarget.getBoundingClientRect()
                takeSample(e.detail ? {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height} : {x:.5,y:.5})
              }}>
              <img src={sampleImage.src} alt="点图上要裁切或取色的位置" draggable={false} className="block max-h-52 max-w-full object-contain" />
            </button> : <p className="mt-1 text-xs">这张原图未收录或不可读。</p>}
            <div className="mt-2 flex flex-wrap gap-1">
              {CARD_DETAILS.filter(k=>details[k]).map(k=><Button key={k} type="button" size="sm" variant="outline" className="min-h-10"
                onClick={()=>{setDetails(old=>({...old,[k]:undefined}));invalidate()}}>{k} · 清除</Button>)}
              {colors.map(hex=><Button key={hex} type="button" size="sm" variant="outline" className="min-h-10" aria-label={`移除色卡 ${hex}`}
                onClick={()=>{setColors(old=>old.filter(c=>c!==hex));invalidate()}}><span className="size-4 rounded border" style={{backgroundColor:hex}} />{hex}</Button>)}
            </div>
            <p className="text-xs text-muted-foreground">点图选择裁切中心或颜色，最多 4 色。</p>
          </details>
          <details className="rounded-md border px-2 pb-2">
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium">妆容说明{makeup ? ' · 已采用' : ''}</summary>
            <p className="mb-2 text-xs text-muted-foreground">
              {makeupSource ? `点击识别会将${makeupSource}的压缩图发送给 OpenAI 视觉模型，可能产生识图费用。不生图，不修改母版。` : '没有可识别的同版本素材，仍可手动填写。'}
            </p>
            <label className="grid gap-1">妆容草稿<textarea className={field} rows={4} value={makeupDraft} maxLength={160}
              placeholder="填写可确认的眉形、眼妆、唇色和妆面"
              onChange={e=>{setMakeupDraft(e.currentTarget.value);setMakeupStatus('')}} /></label>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="min-h-11" disabled={!makeupSource || busy} onClick={()=>void identifyMakeup()}>
                {identifyingMakeup ? '识别中…' : '识别妆容'}
              </Button>
              <Button type="button" variant="secondary" className="min-h-11" disabled={!makeupDraft.trim() || makeupDraft.trim() === makeup}
                onClick={()=>{setMakeup(makeupDraft.trim());setMakeupStatus('已采用到当前角色卡。');invalidate()}}>采用妆容</Button>
              {makeup && <Button type="button" variant="ghost" className="min-h-11"
                onClick={()=>{setMakeup('');setMakeupStatus('已从角色卡移除，保留草稿。');invalidate()}}>移除说明</Button>}
            </div>
            {(identifyingMakeup || makeupStatus) && <p role="status" className="mt-1 break-words text-xs">{identifyingMakeup ? '正在识别妆容…' : makeupStatus}</p>}
          </details>
          <details className="rounded-md border px-2 pb-2">
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium">提示词备注</summary>
            <label className="grid gap-1">已有提示词<textarea className={field} rows={2} value={prompt} maxLength={720} placeholder="可粘贴原词，没有就留空"
              onChange={e=>{setPrompt(e.currentTarget.value);invalidate()}} /></label>
          </details>
        </fieldset>
        {issue && <p role="alert" className="text-sm text-destructive">{issue}</p>}
        {preview && <img ref={previewAnchor} className="w-full rounded border" alt="角色卡排版预览" src={preview} />}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 border-t pt-2">
        <Button type="button" className="min-h-11" disabled={busy || !archive} onClick={()=>void compose()}>{busy?'处理中…':'预览角色卡'}</Button>
        {preview && <AndroidSaveImage dataUrl={preview} name={`${name || '角色'}-V${version.number}-角色卡.png`} />}
      </div>
    </DialogContent>
  </Dialog>
}
