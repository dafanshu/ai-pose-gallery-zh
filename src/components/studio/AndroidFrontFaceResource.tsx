import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { androidStudio } from '@/lib/androidStudio'
import { saveCustomGallery } from '@/lib/androidCustomGallery'
import { DEFAULT_FACE_CROP, frontFaceCropBounds, suggestedFaceCrop, type FaceCrop, type FaceDetection } from '@/lib/androidFrontFace'

const edges = [['left', '左'], ['right', '右'], ['top', '上'], ['bottom', '下']] as const
const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
const advisory = {
  suggested: '已建议裁剪框。请确认是正脸，头顶完整，下缘尽量止于肩线。',
  uncertain: '未能自动确认正脸。若原图是正脸，可手动调整；侧脸或遮挡请换图。',
  notFront: '检测到头部角度偏离正面，请换一张正脸图。',
  multiple: '检测到多张脸，请换一张单人正面图。',
}

export function AndroidFrontFaceResource({ url, onSaved, onClose }: {
  url: string; onSaved: () => void; onClose: () => void
}) {
  const [crop, setCrop] = useState<FaceCrop>(DEFAULT_FACE_CROP)
  const [status, setStatus] = useState<FaceDetection['status']>()
  const [name, setName] = useState('正脸参考')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [readable, setReadable] = useState(false)
  const original = useRef<HTMLImageElement | null>(null)
  const writePending = useRef(false)
  const blocked = status === 'notFront' || status === 'multiple'

  useEffect(() => {
    let active = true
    const source = new Image()
    source.src = url
    const initialize = async () => {
      try { await source.decode() } catch {
        if (active) setError('原图读取失败，请返回成果换一张。')
        return
      }
      if (!active) return
      original.current = source
      setReadable(true)
      if (source.naturalHeight / source.naturalWidth < 1.18) setCrop({ left: 0, right: 0, top: 0, bottom: 12 })
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1024 / Math.max(source.naturalWidth, source.naturalHeight))
      canvas.width = Math.max(2, 2 * Math.floor(source.naturalWidth * scale / 2))
      canvas.height = Math.max(2, Math.round(source.naturalHeight * scale))
      try {
        const ctx = canvas.getContext('2d')
        if (!ctx) throw Error()
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
        const info = await androidStudio.suggestFrontFace({ image: canvas.toDataURL('image/jpeg', 0.85) })
        if (!active) return
        if (info.status === 'suggested') {
          const box = suggestedFaceCrop(info.face, canvas.width, canvas.height)
          if (box) { setCrop(box); setStatus('suggested'); return }
          setStatus('uncertain')
        } else setStatus(info.status)
      } catch { if (active) setStatus('uncertain') }
    }
    void initialize()
    return () => { active = false; original.current = null }
  }, [url])

  async function save() {
    if (writePending.current || !status || blocked || !original.current) return
    writePending.current = true
    setBusy(true)
    setError('')
    try {
      const source = original.current
      const b = frontFaceCropBounds(crop, source.naturalWidth, source.naturalHeight)
      const scale = Math.min(1, 1024 / Math.max(b.width, b.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(b.width * scale))
      canvas.height = Math.max(1, Math.round(b.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('无法裁剪，请重试。')
      ctx.drawImage(source, b.x, b.y, b.width, b.height, 0, 0, canvas.width, canvas.height)
      await saveCustomGallery('portrait', name, '人头正面脸', canvas.toDataURL('image/png'))
      onSaved()
    } catch (failure) {
      setError(failure instanceof Error && failure.message.startsWith('请输入') ? failure.message
        : '未保存，请检查裁剪范围或本机存储后重试。')
    } finally {
      writePending.current = false
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent showCloseButton={!busy} className="max-h-[90dvh] gap-3 overflow-y-auto p-4">
      <DialogHeader className="pr-7 text-left">
        <DialogTitle>存为正脸资源</DialogTitle>
        <DialogDescription>只裁原图，不换脸、不生图、不保存到相册。</DialogDescription>
      </DialogHeader>
      <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-lg bg-muted">
        <img src={url} alt="正脸裁剪预览" className="block max-h-[42dvh] max-w-full w-auto" />
        {status && !blocked && <div aria-hidden className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_999px_rgb(0_0_0/0.55)]"
          style={{ left: crop.left + '%', right: crop.right + '%', top: crop.top + '%', bottom: crop.bottom + '%' }} />}
      </div>
      <p role="status" className="text-xs text-muted-foreground">{status ? advisory[status] : !error ? '正在本机定位头部…' : ''}</p>
      {status && !blocked && <>
        <details open={status === 'uncertain' ? true : undefined} className="rounded-lg border px-3 py-2">
          <summary className="cursor-pointer text-sm">微调裁剪框</summary>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {edges.map(([edge, label]) => <label key={edge} className="grid gap-1 text-xs">
              {label}边裁去 {crop[edge]}%
              <input type="range" min={0} max={Math.max(crop[edge], 98 - crop[opposite[edge]])} step={1}
                value={crop[edge]} disabled={busy}
                onChange={e => { const value = e.currentTarget.valueAsNumber; setCrop(current => ({ ...current, [edge]: value })) }} />
            </label>)}
          </div>
        </details>
        <label className="grid gap-1 text-xs">素材名称
          <input className="min-h-11 w-full rounded-md border bg-background px-3 text-sm" value={name}
            maxLength={60} disabled={busy} onChange={e => setName(e.target.value)} />
        </label>
        <p className="text-xs text-muted-foreground">确认即保存到「人像图库 → 我的素材」，标记为「人头正面脸」。请只收录你有权使用的正脸图。</p>
      </>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>{blocked ? '返回换图' : '取消'}</Button>
        {!blocked && <Button disabled={!readable || !status || busy || !name.trim()} onClick={() => void save()}>
          {busy ? '正在保存…' : '确认正脸并保存'}
        </Button>}
      </div>
    </DialogContent>
  </Dialog>
}
