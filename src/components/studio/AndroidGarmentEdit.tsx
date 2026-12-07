import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { AndroidSaveImage } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { androidStudio } from '@/lib/androidStudio'
import {
  compositeGarmentEdit, drawGarmentMask, loadGarmentImage, prepareGarmentEdit, type GarmentStroke,
} from '@/lib/androidGarmentEdit'

interface Props { base: string; model: string; quality: string; initialOutfit: string; onSaved?: (imageUrl: string, prompt: string) => Promise<void>; onClose: () => void }

export function AndroidGarmentEdit({ base, model, quality, initialOutfit, onSaved, onClose }: Props) {
  const [outfit, setOutfit] = useState(initialOutfit)
  const [source, setSource] = useState<HTMLImageElement>()
  const [strokes, setStrokes] = useState<GarmentStroke[]>([])
  const [brush, setBrush] = useState(8)
  const [erase, setErase] = useState(false)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const [split, setSplit] = useState(50)
  const [resultView, setResultView] = useState(false)
  const overlay = useRef<HTMLCanvasElement>(null)
  const lock = useRef(false)
  const drawing = useRef<{ pointer: number; stroke: GarmentStroke } | null>(null)

  useEffect(() => {
    let current = true
    loadGarmentImage(base).then(img => { if (current) setSource(img) },
      failure => { if (current) setError(failure.message) })
    return () => { current = false }
  }, [base])
  useEffect(() => {
    if (overlay.current && !drawing.current) drawGarmentMask(overlay.current, strokes)
  }, [strokes, source, resultView])

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) }
  }
  const appendPoint = (stroke: GarmentStroke, next: ReturnType<typeof point>) => {
    const last = stroke.points[stroke.points.length - 1]
    if (!last || last.x !== next.x || last.y !== next.y) stroke.points.push(next)
  }
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (lock.current || drawing.current || event.button !== 0) return
    const stroke = { erase, width: brush / 100, points: [point(event)] }
    drawing.current = { stroke, pointer: event.pointerId }
    event.currentTarget.setPointerCapture(event.pointerId)
    drawGarmentMask(event.currentTarget, [...strokes, stroke])
  }
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = drawing.current
    if (active?.pointer !== event.pointerId) return
    appendPoint(active.stroke, point(event))
    drawGarmentMask(event.currentTarget, [...strokes, active.stroke])
  }
  const finish = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = drawing.current
    if (active?.pointer !== event.pointerId) return
    drawing.current = null
    if (event.type === 'pointerup') {
      appendPoint(active.stroke, point(event))
      setStrokes(previous => [...previous, active.stroke])
      setResult('')
      setError('')
    } else drawGarmentMask(event.currentTarget, strokes)
  }

  const generate = async () => {
    if (!source || !consent || !outfit.trim() || lock.current || drawing.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const prepared = prepareGarmentEdit(source, strokes)
      const { width, height } = prepared.frame
      const response = await androidStudio.editGarment({
        model, quality, size: width + 'x' + height, base: prepared.image, mask: prepared.mask, consent,
        prompt: '在原图不透明衣物的选区内完成指定换装。保持身体位置、比例、动作、手脚接触点、取景与画布不变。新衣服沿原身体自然贴合；输出完整画布，不移动或旋转人物。服饰要求：\n' + outfit.trim(),
      })
      const edited = compositeGarmentEdit(source, await loadGarmentImage(response.dataUrl), prepared)
      setResult(edited)
      try { await onSaved?.(edited, outfit.trim()) } catch {
        setError('图已生成，但未能保存到本机历史。请检查存储空间，再决定是否导出。')
      }
      setSplit(50)
      setResultView(true)
    } catch (failure) {
      setError(failure && typeof failure === 'object' && 'message' in failure && typeof failure.message === 'string'
        ? failure.message : '没有收到可回贴的结果。未自动重试。')
    } finally { lock.current = false; setBusy(false) }
  }

  const displayWidth = source ? Math.min(380, 470 * source.naturalWidth / source.naturalHeight) : 280
  const previewScale = source ? Math.min(1, 640 / Math.max(source.naturalWidth, source.naturalHeight)) : 1
  return <Dialog open onOpenChange={open => { if (!open && !lock.current) onClose() }}>
    <DialogContent className="max-h-[92dvh] w-[96vw] overflow-y-auto" showCloseButton={false}>
      <DialogTitle>原图局部换装</DialogTitle>
      <DialogDescription>涂上旧衣物和新衣服要覆盖的区域。短裙换长裤时涂到裤脚，在鞋、地面和手边留一点空隙。蓝色区外保留原图像素。</DialogDescription>
      {!resultView && <div className="flex flex-wrap items-center gap-2" aria-label="蒙版画笔工具">
        <Button type="button" variant={erase ? 'outline' : 'default'} aria-pressed={!erase} disabled={busy} onClick={() => setErase(false)}>画笔</Button>
        <Button type="button" variant={erase ? 'default' : 'outline'} aria-pressed={erase} disabled={busy} onClick={() => setErase(true)}>橡皮</Button>
        <Button type="button" variant="outline" disabled={busy || !strokes.length} onClick={() => { setStrokes(s => s.slice(0, -1)); setResult('') }}>撤销</Button>
        <Button type="button" variant="outline" disabled={busy || !strokes.length} onClick={() => { setStrokes([]); setResult('') }}>清空蒙版</Button>
        <label className="flex min-h-10 items-center gap-2 text-xs">笔刷大小
          <input type="range" min={1} max={25} value={brush} onChange={e => setBrush(Number(e.target.value))} disabled={busy} />
        </label>
      </div>}
      <div className="relative mx-auto w-full overflow-hidden rounded-md" style={{ maxWidth: displayWidth }}>
        <img src={base} alt="局部换装原图" draggable={false} className="block h-auto w-full" />
        {source && !resultView && <canvas ref={overlay} aria-label="衣物编辑蒙版"
          width={Math.max(1, Math.round(source.naturalWidth * previewScale))} height={Math.max(1, Math.round(source.naturalHeight * previewScale))}
          className="absolute inset-0 size-full touch-none cursor-crosshair opacity-50"
          onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} />}
        {resultView && result && <>
          <img src={result} alt="局部换装回贴结果" draggable={false} className="absolute inset-0 size-full"
            style={{ clipPath: 'inset(0 0 0 ' + split + '%)' }} />
          {split > 0 && split < 100 && <span className="pointer-events-none absolute inset-y-0 border-l-2 border-white" style={{ left: split + '%' }} />}
        </>}
      </div>
      {error && <p role="alert" className="select-text whitespace-pre-wrap break-words text-sm text-destructive">{error}</p>}
      {resultView && result ? <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm">仅结果
          <input className="min-h-11 flex-1" aria-label="原图与换装结果对比" type="range" min={0} max={100} value={split} onChange={e => setSplit(Number(e.target.value))} />
          仅原图
        </label>
        <div className="flex flex-wrap gap-2">
          <AndroidSaveImage dataUrl={result} name="role-studio-garment-edit.png" />
          <Button type="button" variant="outline" onClick={() => setResultView(false)}>返回修改蒙版</Button>
          <Button type="button" variant="outline" onClick={onClose}>关闭</Button>
        </div>
      </div> : <>
        <label className="grid gap-1 text-sm">款式文字
          <Textarea value={outfit} onChange={e => { setOutfit(e.target.value); setResult('') }} maxLength={2000} disabled={busy} placeholder="例如：保留上衣，把短裙改成深蓝直筒裤，裤脚到脚踝" />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5 shrink-0" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} />
          我确认图片中的人物为本人、已授权使用或虚构人物
        </label>
        <p className="text-xs text-muted-foreground">只在点击生成时向 OpenAI 发送底图、蒙版和款式文字，可能计费。不发送其他参考图，不覆盖底图。结果保存在应用内生成历史，只有主动导出才写入相册。</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={!source || !strokes.length || !outfit.trim() || !consent || busy}
            onClick={() => void generate()}>{busy ? '生成并回贴中…' : '生成并回贴'}</Button>
          {result && <Button type="button" variant="outline" disabled={busy} onClick={() => setResultView(true)}>查看上次结果</Button>}
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>关闭</Button>
        </div>
      </>}
    </DialogContent>
  </Dialog>
}
