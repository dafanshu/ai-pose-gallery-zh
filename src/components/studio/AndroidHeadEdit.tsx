import { useRef, useState, type MouseEvent } from 'react'
import { AndroidGalleryDialog } from '@/components/studio/AndroidGalleryDialog'
import { AndroidSaveImage } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { androidStudio } from '@/lib/androidStudio'
import { HEAD_EDIT_PROMPT, headBounds, headEditSize, makeHeadMask, mergeHeadEdit, type Pixels, type Point } from '@/lib/androidHeadEdit'

export function AndroidHeadEdit({ base, model, onClose }: { base: string; model: string; onClose: () => void }) {
  const [pixels, setPixels] = useState<Pixels>()
  const [anchor, setAnchor] = useState<Point>()
  const [corner, setCorner] = useState<Point>()
  const [reference, setReference] = useState('')
  const [portraitLibraryOpen, setPortraitLibraryOpen] = useState(false)
  const [consent, setConsent] = useState(false)
  const [result, setResult] = useState('')
  const [showResult, setShowResult] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const size = pixels && headEditSize(pixels)
  const box = pixels && anchor && corner && headBounds(anchor, corner, pixels)
  const tooLarge = base.length > 22 + 4 * Math.ceil((5 * 1024 * 1024) / 3)

  const run = async (task: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try { await task() } catch (failure) {
      if (failure instanceof Error) setError(failure.message)
      else if (failure && typeof failure === 'object' && 'code' in failure && typeof failure.code === 'string' &&
        /^(OPENAI_[A-Z0-9_]+|INVALID_(FORM|REFERENCES)|KEY_(REQUIRED|STORAGE)|GENERATION_(BUSY|FAILURE)|PICKER_[A-Z_]+)$/.test(failure.code) &&
        'message' in failure && typeof failure.message === 'string') setError(failure.message)
      else setError('操作失败，未收到可显示的错误详情。')
    } finally { lock.current = false; setBusy(false) }
  }
  const resetSelection = () => { setAnchor(undefined); setCorner(undefined); setResult(''); setShowResult(false); setError('') }
  const select = (event: MouseEvent<HTMLButtonElement>) => {
    if (busy || showResult || event.detail === 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    const clamp = (n: number) => Math.max(0, Math.min(1, n))
    const point = { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) }
    if (!anchor || corner) {
      resetSelection()
      setAnchor(point)
    } else {
      setCorner(point)
      if (pixels && !headBounds(anchor, point, pixels)) setError('请框住头部和颈部接缝，选区不要小到看不清，也不要包含躯干。')
    }
  }
  const applyReference = (dataUrl: string) => {
    setReference(dataUrl)
    setConsent(false)
    setResult('')
    setShowResult(false)
    setError('')
  }
  const chooseReference = () => run(async () => {
    const picked = await androidStudio.pickImage()
    if (!('cancelled' in picked)) applyReference(picked.dataUrl)
  })
  const generate = () => {
    if (!pixels || !box || !size || !reference || !consent || tooLarge || !base.startsWith('data:image/png;base64,')) return
    void run(async () => {
      const edited = await androidStudio.editHead({ model, prompt: HEAD_EDIT_PROMPT, size, base,
        identity: reference, mask: makeHeadMask(pixels, box), consent })
      const image = await mergeHeadEdit(base, edited.dataUrl, pixels, box)
      setResult(image)
      setShowResult(true)
    })
  }

  return <Dialog open onOpenChange={open => { if (!open && !lock.current) onClose() }}>
    <DialogContent className="max-h-[90dvh] w-[96vw] overflow-auto" showCloseButton={false}>
      <DialogTitle>更换头部 · 保留身体</DialogTitle>
      <DialogDescription>在原图上依次点选左上角和右下角，只框头部与少量颈部接缝。别把肩、衣领或躯干框进去。</DialogDescription>
      <div className="mx-auto w-full max-w-[19rem]">
        <button type="button" onClick={select} disabled={busy || showResult} aria-label="点选头部区域"
          className="relative block w-full cursor-crosshair touch-manipulation overflow-hidden rounded-md border-0 p-0">
          <img src={showResult ? result : base} alt={showResult ? '头部编辑结果' : '原始身体底图'} draggable={false} className="block h-auto w-full"
            onError={() => setError('未能读取本机图片。')}
            onLoad={event => { if (!showResult) setPixels({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight }) }} />
          {!showResult && box && pixels && <span className="pointer-events-none absolute border-2 border-sky-400 bg-sky-500/15"
            style={{ left: (box.x / pixels.width * 100) + '%', top: (box.y / pixels.height * 100) + '%',
              width: (box.width / pixels.width * 100) + '%', height: (box.height / pixels.height * 100) + '%' }} />}
          {!showResult && anchor && !corner && <span className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-400"
            style={{ left: (anchor.x * 100) + '%', top: (anchor.y * 100) + '%' }} />}
        </button>
      </div>
      {((pixels && !size) || tooLarge) && <p role="status" className="text-sm">此版本仅支持常用尺寸（1024×1024、1024×1536、1536×1024）且不超过 5 MiB 的 PNG 底图。</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={resetSelection}>重新框选</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => void chooseReference()}>从相册或文件选择</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setPortraitLibraryOpen(true)}>从人像资源库选择</Button>
        {reference && <img src={reference} alt="头部参考" className="size-12 rounded object-contain" />}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" className="size-5 shrink-0" checked={consent} disabled={busy} onChange={event => setConsent(event.currentTarget.checked)} />
        我确认图片中的人物为本人、已授权使用或虚构人物
      </label>
      <p className="text-xs text-muted-foreground">点击生成才会把底图、参考图和选区提交给 OpenAI，可能产生费用。不覆盖原图或人物母版。</p>
      {error && <p role="alert" className="select-text whitespace-pre-wrap break-words text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy || !box || !size || !reference || !consent || tooLarge || !base.startsWith('data:image/png;base64,')}
          onClick={generate}>{busy ? '处理中…' : '生成头部编辑'}</Button>
        {result && <><Button type="button" variant="outline" disabled={busy} onClick={() => setShowResult(value => !value)}>{showResult ? '看原图' : '看结果'}</Button>
          {!busy && <AndroidSaveImage dataUrl={result} name="character-head-edit.png" />}</>}
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>关闭</Button>
      </div>
      {portraitLibraryOpen && <AndroidGalleryDialog slot="portrait" onClose={() => setPortraitLibraryOpen(false)}
        onSelect={item => {
          applyReference(item.dataUrl)
          setPortraitLibraryOpen(false)
        }} />}
    </DialogContent>
  </Dialog>
}
