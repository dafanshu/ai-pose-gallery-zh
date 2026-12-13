import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { androidStudio } from '@/lib/androidStudio'
import { STUDIO4_PROMPT_LIMIT } from '@/lib/androidStudio4'
import { toast } from '@/lib/notifications'
import {
  STUDIO4_TEMPLATES, STUDIO4_EXTRA_TEMPLATES, STUDIO4_TEMPLATE_NAME_LIMIT, deleteStudio4UserTemplate,
  makeStudio4UserTemplate, readStudio4UserTemplates, saveStudio4UserTemplate, type Studio4UserTemplate,
} from '@/lib/studio4Templates'

type Preview = { id: string; name: string; prompt: string }
type Editor = { name: string; prompt: string; original?: Studio4UserTemplate }

export function Studio4TemplatePicker({ currentPrompt, onClose, onApply, onRestoreFocus }: {
  currentPrompt: string; onClose: () => void; onApply: (prompt: string) => void; onRestoreFocus: () => void
}) {
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<'built-in' | 'mine'>('built-in')
  const [preview, setPreview] = useState<Preview>()
  const [rows, setRows] = useState<Studio4UserTemplate[]>()
  const [editor, setEditor] = useState<Editor>()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [readError, setReadError] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const promptEditor = useRef<HTMLTextAreaElement>(null)
  const previewPanel = useRef<HTMLDivElement>(null)
  const selected = rows?.find(row => row.id === preview?.id)
  useEffect(() => {
    let live = true
    void readStudio4UserTemplates().then(list => { if (live) setRows(list) }, () => { if (live) setReadError(true) })
    return () => { live = false }
  }, [])

  function showPreview(item: Preview) {
    setPreview(item)
    requestAnimationFrame(() => previewPanel.current?.scrollIntoView({ block: 'nearest' }))
  }

  function switchTab(next: typeof tab) {
    setTab(next)
    setPreview(undefined)
    setEditor(undefined)
    setConfirmRemove(false)
    setError('')
  }

  async function save() {
    if (!editor || pending.current || !rows) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const next = makeStudio4UserTemplate(editor.name, editor.prompt, editor.original)
      await saveStudio4UserTemplate(next)
      setRows([next, ...rows.filter(row => row.id !== next.id)])
      showPreview(next)
      setEditor(undefined)
      toast.success('已保存到我的模板')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败，请重试')
    } finally { pending.current = false; setBusy(false) }
  }

  async function remove() {
    if (!selected || pending.current || !rows) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await deleteStudio4UserTemplate(selected.id)
      setRows(rows.filter(row => row.id !== selected.id))
      setPreview(undefined)
      setConfirmRemove(false)
    } catch { setError('未能删除模板，请重试') }
    finally { pending.current = false; setBusy(false) }
  }

  function close() { if (!pending.current) setOpen(false) }

  return <Dialog open={open} onOpenChange={next => { if (!next) close() }}>
    <DialogContent className="max-h-[85dvh] w-[94vw] min-w-0 gap-3 overflow-y-auto p-4 sm:max-w-lg" onCloseAutoFocus={() => {
      onClose()
      requestAnimationFrame(onRestoreFocus)
    }}>
      <DialogTitle className="pr-8">生图模板</DialogTitle>
      <DialogDescription>挑一个起点，也可以把常用提示词存到「我的模板」。</DialogDescription>
      <div role="group" aria-label="模板分类" className="grid grid-cols-2 gap-2">
        <Button type="button" variant={tab === 'built-in' ? 'default' : 'outline'} aria-pressed={tab === 'built-in'} disabled={busy || !!editor}
          onClick={() => switchTab('built-in')}>内置模板</Button>
        <Button type="button" variant={tab === 'mine' ? 'default' : 'outline'} aria-pressed={tab === 'mine'} disabled={busy || !!editor}
          onClick={() => switchTab('mine')}>我的模板</Button>
      </div>
      {tab === 'built-in' && <>
        <Button type="button" variant="outline" className="min-h-11 justify-start whitespace-normal"
          onClick={() => void androidStudio.openOfficialImageTemplates().catch(() => toast.error('暂时无法打开网页，请在浏览器访问 chatgpt.com/images/'))}>
          查看 ChatGPT 官方热门与模板
        </Button>
        <TemplateGrid label="参考 OpenAI 官方示例改写 · 非实时榜单" items={STUDIO4_TEMPLATES} selected={preview?.id} onSelect={showPreview} />
        <TemplateGrid label="Role Studio 常用模板" items={STUDIO4_EXTRA_TEMPLATES} selected={preview?.id} onSelect={showPreview} />
      </>}
      {tab === 'mine' && <>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!rows || !!editor || busy}
            onClick={() => { setPreview(undefined); setError(''); setConfirmRemove(false); setEditor({ name: '', prompt: '' }) }}>新建模板</Button>
          <Button type="button" variant="outline" disabled={!rows || !!editor || busy || !currentPrompt.trim()}
            onClick={() => { setPreview(undefined); setError(''); setConfirmRemove(false); setEditor({ name: '', prompt: currentPrompt }) }}>将当前提示词存为模板</Button>
        </div>
        {readError ? <p role="alert" className="text-sm text-destructive">未能读取我的模板，请关闭后重新打开。</p>
          : !rows ? <p role="status" className="text-sm">正在读取本机模板…</p>
          : !rows.length && !editor ? <p className="text-sm text-muted-foreground">还没有自定义模板。模板只保存在本机。</p> : null}
        {!editor && !!rows?.length && <TemplateGrid label="本机自定义模板" items={rows} selected={preview?.id} onSelect={item => {
          showPreview(item); setConfirmRemove(false); setError('')
        }} />}
        {editor && <form className="min-w-0 space-y-2 rounded-lg border p-3" aria-label={editor.original ? '编辑模板' : '新建模板'}
          onSubmit={event => { event.preventDefault(); void save() }}>
          <label className="block text-sm">模板名称
            <input value={editor.name} maxLength={STUDIO4_TEMPLATE_NAME_LIMIT} disabled={busy}
              onChange={event => setEditor({ ...editor, name: event.target.value })} className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2 text-base" />
          </label>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="studio4-template-prompt" className="text-sm">模板提示词</label>
            <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={busy || !editor.prompt}
              onClick={() => {
                setEditor({ ...editor, prompt: '' })
                promptEditor.current?.focus()
              }}>清空</Button>
          </div>
          <textarea id="studio4-template-prompt" ref={promptEditor} rows={5} value={editor.prompt}
            maxLength={STUDIO4_PROMPT_LIMIT} disabled={busy} onChange={event => setEditor({ ...editor, prompt: event.target.value })}
            className="block w-full min-w-0 rounded-md border bg-background p-2 text-base" />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !editor.name.trim() || !editor.prompt.trim()}>保存模板</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setEditor(undefined); setError('') }}>取消编辑</Button>
          </div>
        </form>}
      </>}
      {preview && !editor && <div ref={previewPanel} className="min-w-0 space-y-2 rounded-lg border p-3">
        <h3 className="break-words text-sm font-semibold [overflow-wrap:anywhere]">{preview.name}</h3>
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed [overflow-wrap:anywhere]">{preview.prompt}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy} onClick={() => { onApply(preview.prompt); close() }}>
            {currentPrompt.trim() ? '替换当前提示词' : '填入提示词'}
          </Button>
          {selected && <>
            <Button type="button" variant="outline" disabled={busy || confirmRemove}
              onClick={() => setEditor({ name: selected.name, prompt: selected.prompt, original: selected })}>编辑模板</Button>
            <Button type="button" variant="outline" disabled={busy || confirmRemove}
              onClick={() => setConfirmRemove(true)}>删除模板</Button>
          </>}
        </div>
        {confirmRemove && <div className="space-y-2 rounded-lg border p-2" role="group" aria-label="确认删除模板">
          <p className="text-sm">只删除这条自定义模板，不影响提示词草稿和生成历史。</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" disabled={busy} onClick={() => void remove()}>确认删除</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => { setConfirmRemove(false); setError('') }}>保留模板</Button>
          </div>
        </div>}
      </div>}
      {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    </DialogContent>
  </Dialog>
}

function TemplateGrid({ label, items, selected, onSelect }: {
  label: string; items: readonly (Preview & { hint?: string })[]; selected?: string; onSelect: (item: Preview) => void
}) {
  return <section className="space-y-1.5" aria-label={label}>
    <h3 className="text-xs text-muted-foreground">{label}</h3>
    <div className="grid grid-cols-2 gap-2">
      {items.map(item => <button key={item.id} type="button" aria-pressed={selected === item.id}
        className="min-h-11 min-w-0 rounded-lg border bg-card p-2 text-left aria-pressed:border-primary aria-pressed:bg-primary/5"
        onClick={() => onSelect(item)}>
        <span className="block break-words text-sm font-medium [overflow-wrap:anywhere]">{item.name}</span>
        {item.hint && <span className="mt-1 block text-xs text-muted-foreground">{item.hint}</span>}
      </button>)}
    </div>
  </section>
}
