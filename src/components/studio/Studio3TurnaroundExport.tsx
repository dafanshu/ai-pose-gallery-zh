import { useEffect, useState } from 'react'
import { AndroidSaveImage } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { renderTurnaroundExport, TURNAROUND_EXPORT_WIDTH, TURNAROUND_EXPORT_HEIGHT } from '@/lib/androidTurnaroundExport'

type Prepared = Awaited<ReturnType<typeof renderTurnaroundExport>>

// Shared by Studio 3 and Results. The export is transient, separate from
// history, archives, backup and public publication; no model/network request.
export function Studio3TurnaroundExport({ original, id }: { original?: string; id: string }) {
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState<{ original: string; image?: Prepared; error?: string }>()
  useEffect(() => {
    if (!open || !original) return
    let active = true
    void renderTurnaroundExport(original).then(image => {
      if (active) setLoaded({ original, image })
    }, error => {
      if (active) setLoaded({ original, error: error instanceof Error ? error.message : '无法排版原图' })
    })
    return () => { active = false }
  }, [open, original])
  const current = loaded?.original === original ? loaded : undefined
  const image = current?.image
  return <>
    <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={!original}
      onClick={() => { setLoaded(undefined); setOpen(true) }}>统一尺寸</Button>
    {open && <Dialog open onOpenChange={setOpen}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto">
        <DialogTitle>统一尺寸 · {TURNAROUND_EXPORT_WIDTH} × {TURNAROUND_EXPORT_HEIGHT}</DialogTitle>
        <DialogDescription>仅另存 2:1 三视图。保留本机原图、不拉伸人物、不调用模型。</DialogDescription>
        {image ? <>
          <p className="text-xs text-muted-foreground">原图 {image.source.width} × {image.source.height}，{image.trimmed ? '仅移除确认的纯色边缘留白' : '未裁切原图'}{image.padded ? '；按比例补边以保留全部人物。' : '。'}</p>
          <img className="w-full rounded border object-contain" src={image.dataUrl} alt="统一尺寸三视图" />
          <AndroidSaveImage dataUrl={image.dataUrl} name={'turnaround-1536x768-' + id + '.png'} albumKey={'studio3:unified:' + id} />
        </> : <p role="status" className="text-sm text-muted-foreground">{current?.error ?? '正在本地排版…'}</p>}
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>返回原图</Button>
      </DialogContent>
    </Dialog>}
  </>
}
