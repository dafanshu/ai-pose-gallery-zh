import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { toast } from '@/lib/notifications'
import { makeStudio4UserTemplate, saveStudio4UserTemplate, STUDIO4_TEMPLATE_NAME_LIMIT } from '@/lib/studio4Templates'

export function Studio4SaveResultTemplate({ prompt, readImage, onClose }: { prompt: string; readImage: () => Promise<string | undefined>; onClose: () => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)

  async function save() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const row = makeStudio4UserTemplate(name, prompt)
      const image = await readImage()
      if (!isAndroidLocalImage(image)) throw Error('本机结果图不可用，未保存模板。')
      await saveStudio4UserTemplate(row, image)
      toast.success('已保存到「我的模板」')
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '未能保存模板，请重试。')
    } finally { pending.current = false; setBusy(false) }
  }

  return <Dialog open onOpenChange={open => { if (!open && !pending.current) onClose() }}>
    <DialogContent className="max-h-[85dvh] w-[94vw] min-w-0 overflow-y-auto p-4 sm:max-w-lg">
      <DialogTitle className="pr-8">将结果存为模板</DialogTitle>
      <DialogDescription>同时保存当次提示词和这张结果图，结果图用作模板封面；不修改当前草稿。</DialogDescription>
      <form className="min-w-0 space-y-3" onSubmit={event => { event.preventDefault(); void save() }}>
        <label className="block text-sm">模板名称
          <input value={name} onChange={event => setName(event.target.value)} disabled={busy} maxLength={STUDIO4_TEMPLATE_NAME_LIMIT}
            className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2 text-base" />
        </label>
        <label className="block text-sm">当次提示词
          <textarea rows={5} readOnly value={prompt} className="mt-1 block w-full min-w-0 rounded-md border bg-muted p-2 text-base" />
        </label>
        {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>取消</Button>
          <Button type="submit" disabled={busy || !name.trim()}>保存到我的模板</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}
