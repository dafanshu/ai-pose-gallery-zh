import { useEffect, useRef, useState } from 'react'
import { FrameAtlasPicker } from '@/components/studio/FrameAtlasPicker'
import { AndroidImageViewer } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { androidStudio } from '@/lib/androidStudio'
import { STUDIO4_PROMPT_LIMIT } from '@/lib/androidStudio4'
import { toast } from '@/lib/notifications'
import {
  STUDIO4_TEMPLATES, STUDIO4_EXTRA_TEMPLATES, STUDIO4_TEMPLATE_NAME_LIMIT, deleteStudio4UserTemplate,
  makeStudio4UserTemplate, readStudio4UserTemplates, readStudio4TemplateCover, saveStudio4UserTemplate, type Studio4UserTemplate,
} from '@/lib/studio4Templates'
import { STUDIO4_STYLE_CATEGORIES, STUDIO4_STYLE_TEMPLATES, appendStudio4Style, findStudio4StyleTemplates } from '@/lib/studio4StyleTemplates'

type Preview = { id: string; name: string; prompt: string }
type Editor = { name: string; prompt: string; original?: Studio4UserTemplate; cover?: string }

export function Studio4TemplatePicker({ currentPrompt, onClose, onApply, onRestoreFocus, onGenerateCover }: {
  currentPrompt: string; onClose: () => void; onApply: (prompt: string) => void; onRestoreFocus: () => void
  onGenerateCover: (prompt: string) => Promise<string>
}) {
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<'built-in' | 'style' | 'mine'>('built-in')
  const [styleCategory, setStyleCategory] = useState<typeof STUDIO4_STYLE_CATEGORIES[number] | '全部'>('全部')
  const [styleSearch, setStyleSearch] = useState('')
  const [frameAtlasOpen, setFrameAtlasOpen] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const [coverPreview, setCoverPreview] = useState<{ url: string; key: string }>()
  const [rows, setRows] = useState<Studio4UserTemplate[]>()
  const [editor, setEditor] = useState<Editor>()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [readError, setReadError] = useState(false)
  const [error, setError] = useState('')
  const [coverBusy, setCoverBusy] = useState<string>()
  const [coverError, setCoverError] = useState<{ target: string; message: string }>()
  const unsavedCovers = useRef(new Map<string, { prompt: string; url: string }>())
  const pending = useRef(false)
  const promptEditor = useRef<HTMLTextAreaElement>(null)
  const detailTrigger = useRef<HTMLElement | null>(null)
  const coverTrigger = useRef<HTMLButtonElement | null>(null)
  const selected = rows?.find(row => row.id === preview?.id)
  const selectedStyle = STUDIO4_STYLE_TEMPLATES.find(row => row.id === preview?.id)
  const filteredStyles = findStudio4StyleTemplates(styleCategory, styleSearch)
  useEffect(() => {
    let live = true
    void readStudio4UserTemplates().then(list => { if (live) setRows(list) }, () => { if (live) setReadError(true) })
    return () => { live = false }
  }, [])

  function showPreview(item: Preview, trigger?: HTMLElement) {
    if (trigger) detailTrigger.current = trigger
    setError('')
    setConfirmRemove(false)
    setPreview(item)
  }

  function startEditor(prompt: string, trigger: HTMLButtonElement) {
    detailTrigger.current = trigger
    setPreview(undefined)
    setConfirmRemove(false)
    setError('')
    setEditor({ name: '', prompt })
  }

  function closeDetail() {
    if (pending.current) return
    setPreview(undefined)
    setEditor(undefined)
    setConfirmRemove(false)
    setError('')
    setCoverError(old => old?.target === 'editor' ? undefined : old)
  }

  function switchTab(next: typeof tab) {
    setTab(next)
    setPreview(undefined)
    setEditor(undefined)
    setConfirmRemove(false)
    setError('')
    setCoverError(undefined)
  }

  async function save() {
    if (!editor || pending.current || !rows) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const next = makeStudio4UserTemplate(editor.name, editor.prompt, editor.original)
      const saved = await saveStudio4UserTemplate(next, editor.cover)
      setRows([saved, ...rows.filter(row => row.id !== saved.id)])
      showPreview(saved)
      setTab('mine')
      setEditor(undefined)
      toast.success('已保存到我的模板')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败，请重试')
    } finally { pending.current = false; setBusy(false) }
  }

  async function generateCover(item?: Studio4UserTemplate) {
    const prompt = item?.prompt ?? editor?.prompt
    if (!prompt?.trim() || pending.current) return
    const target = item?.id ?? 'editor'
    pending.current = true
    setBusy(true)
    setCoverBusy(target)
    setCoverError(undefined)
    try {
      const previous = item ? unsavedCovers.current.get(item.id) : undefined
      const url = previous?.prompt === prompt ? previous.url : await onGenerateCover(prompt)
      if (item) {
        unsavedCovers.current.set(item.id, { prompt, url })
        const saved = await saveStudio4UserTemplate(makeStudio4UserTemplate(item.name, prompt, item), url)
        unsavedCovers.current.delete(item.id)
        setRows(old => [saved, ...(old ?? []).filter(row => row.id !== item.id)])
        toast.success('已保存模板效果图')
      } else {
        setEditor(old => old?.prompt === prompt ? { ...old, cover: url } : old)
      }
    } catch (failure) {
      setCoverError({ target, message: item && unsavedCovers.current.has(item.id)
        ? '效果图已生成，保存失败。点击重试保存，不必重新生图。'
        : failure instanceof Error ? failure.message : '未能生成效果图，请重试。' })
    } finally {
      pending.current = false
      setBusy(false)
      setCoverBusy(undefined)
    }
  }

  function updateEditorPrompt(prompt: string) {
    setEditor(old => old ? { ...old, prompt, cover: undefined } : old)
    setCoverError(undefined)
  }

  async function remove() {
    if (!selected || pending.current || !rows) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await deleteStudio4UserTemplate(selected.id)
      unsavedCovers.current.delete(selected.id)
      setRows(rows.filter(row => row.id !== selected.id))
      setPreview(undefined)
      setConfirmRemove(false)
    } catch { setError('未能删除模板，请重试') }
    finally { pending.current = false; setBusy(false) }
  }

  function applyStyle() {
    if (!selectedStyle) return
    try {
      onApply(appendStudio4Style(currentPrompt, selectedStyle.prompt))
      close()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '未能追加画风')
    }
  }

  function close() { if (!pending.current) setOpen(false) }

  return <Dialog open={open} onOpenChange={next => { if (!next) close() }}>
    <DialogContent onEscapeKeyDown={event => { if (pending.current) event.preventDefault() }} className="max-h-[85dvh] w-[94vw] min-w-0 gap-3 overflow-y-auto p-4 sm:max-w-lg" onCloseAutoFocus={() => {
      onClose()
      requestAnimationFrame(onRestoreFocus)
    }}>
      <DialogTitle className="pr-8">生图模板</DialogTitle>
      <DialogDescription>从内置模板或画风库开始，在「我的模板」保存自己的提示词和效果图。</DialogDescription>
      <div role="group" aria-label="模板分类" className="grid grid-cols-3 gap-2">
        <Button type="button" variant={tab === 'built-in' ? 'default' : 'outline'} aria-pressed={tab === 'built-in'} disabled={busy || !!editor}
          onClick={() => switchTab('built-in')}>内置模板</Button>
        <Button type="button" variant={tab === 'style' ? 'default' : 'outline'} aria-pressed={tab === 'style'} disabled={busy || !!editor}
          onClick={() => switchTab('style')}>画风库</Button>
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
      {tab === 'style' && <>
        <Button type="button" variant="outline" className="min-h-11 justify-start whitespace-normal" onClick={() => setFrameAtlasOpen(true)}>Frame Atlas 原版图鉴 · 本地导入</Button>
        <p className="text-xs text-muted-foreground">32 种画风方向，按通用美术特征独立编写。灵感参考：Frame Atlas（Hailey）；色板仅作配色示意，不是生成效果图。</p>
        <label className="block text-sm">搜索画风
          <input value={styleSearch} onChange={event => setStyleSearch(event.target.value)}
            placeholder="例如：工笔、绘本、布偶" className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2 text-base" />
        </label>
        <div role="group" aria-label="画风媒介" className="flex flex-wrap gap-1.5">
          {(['全部', ...STUDIO4_STYLE_CATEGORIES] as const).map(category => <Button key={category} type="button" size="sm"
            variant={styleCategory === category ? 'default' : 'outline'} aria-pressed={styleCategory === category}
            onClick={() => setStyleCategory(category)}>{category}</Button>)}
        </div>
        <div className="text-xs text-muted-foreground" role="status">共 {filteredStyles.length} 种</div>
        <section aria-label="画风模板" className="grid min-w-0 grid-cols-2 gap-2">
          {filteredStyles.map(item => <button key={item.id} type="button"
            aria-haspopup="dialog" className="min-w-0 space-y-1.5 rounded-xl border bg-card p-2 text-left"
            onClick={event => showPreview(item, event.currentTarget)}>
            <div aria-hidden="true" className="flex h-12 overflow-hidden rounded-md border">
              {item.palette.map(color => <span key={color} className="min-w-0 flex-1" style={{backgroundColor: color}} />)}
            </div>
            <span className="block break-words text-sm font-medium">{item.name}</span>
            <span className="block break-words text-xs text-muted-foreground">{item.hint}</span>
          </button>)}
        </section>
        {filteredStyles.length === 0 && <p className="text-sm text-muted-foreground">没有匹配画风，试试其他关键词。</p>}
      </>}
      {tab === 'mine' && <>
        <p className="text-xs text-muted-foreground">效果图使用当前生图设置，只发送模板提示词，不带附件。</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={!rows || !!editor || busy}
            onClick={event => startEditor('', event.currentTarget)}>新建模板</Button>
          <Button type="button" variant="outline" disabled={!rows || !!editor || busy || !currentPrompt.trim()}
            onClick={event => startEditor(currentPrompt, event.currentTarget)}>将当前提示词存为模板</Button>
        </div>
        {readError ? <p role="alert" className="text-sm text-destructive">未能读取我的模板，请关闭后重新打开。</p>
          : !rows ? <p role="status" className="text-sm">正在读取本机模板…</p>
          : !rows.length && !editor ? <p className="text-sm text-muted-foreground">还没有自定义模板。模板只保存在本机。</p> : null}
        {!!rows?.length && <section aria-label="本机自定义模板" className="grid min-w-0 grid-cols-2 gap-2">
          {rows.map(item => <article key={item.id} className="min-w-0 space-y-2 rounded-2xl border bg-background p-2">
            <TemplateCover stored={item} disabled={busy} pending={coverBusy === item.id}
              retrySave={unsavedCovers.current.has(item.id)}
              onGenerate={() => void generateCover(item)}
              onOpen={(url, trigger) => {
                coverTrigger.current = trigger
                setCoverPreview({ url, key: 'studio4-template:' + item.id })
              }} />
            <button type="button" className="block w-full truncate text-left text-sm font-medium" aria-haspopup="dialog"
              disabled={busy} onClick={event => showPreview(item, event.currentTarget)}>{item.name}</button>
            {coverError?.target === item.id && <p role="alert" className="break-words text-xs text-destructive">{coverError.message}</p>}
          </article>)}
        </section>}
      </>}
      <Dialog open={!!preview || !!editor} onOpenChange={next => { if (!next) closeDetail() }}>
        <DialogContent className="flex max-h-[85dvh] w-[92vw] min-w-0 flex-col gap-3 overflow-y-auto p-4 sm:max-w-lg"
          onEscapeKeyDown={event => { if (pending.current) event.preventDefault() }}
          onCloseAutoFocus={event => {
            event.preventDefault()
            detailTrigger.current?.focus({ preventScroll: true })
          }}>
          <DialogTitle className="pr-10 leading-snug [overflow-wrap:anywhere]">
            {editor ? (editor.original ? '编辑模板' : '新建模板') : preview?.name}
          </DialogTitle>
          <DialogDescription className="sr-only">{editor ? '修改模板名称和提示词' : '模板提示词与操作'}</DialogDescription>
          {editor && <form className="min-w-0 space-y-2 rounded-lg border p-3" aria-label={editor.original ? '编辑模板' : '新建模板'}
              onSubmit={event => { event.preventDefault(); void save() }}>
              <TemplateCover stored={editor.original} image={editor.cover} disabled={busy || !editor.prompt.trim()}
                pending={coverBusy === 'editor'} onGenerate={() => void generateCover()} eager />
              {coverError?.target === 'editor' && <p role="alert" className="break-words text-sm text-destructive">{coverError.message}</p>}
              <label className="block text-sm">模板名称
                <input value={editor.name} maxLength={STUDIO4_TEMPLATE_NAME_LIMIT} disabled={busy}
                  onChange={event => setEditor({ ...editor, name: event.target.value })} className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2 text-base" />
              </label>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="studio4-template-prompt" className="text-sm">模板提示词</label>
                <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={busy || !editor.prompt}
                  onClick={() => {
                    updateEditorPrompt('')
                    promptEditor.current?.focus()
                  }}>清空</Button>
              </div>
              <textarea id="studio4-template-prompt" ref={promptEditor} rows={5} value={editor.prompt}
                maxLength={STUDIO4_PROMPT_LIMIT} disabled={busy} onChange={event => updateEditorPrompt(event.target.value)}
                className="block w-full min-w-0 rounded-md border bg-background p-2 text-base" />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy || !editor.name.trim() || !editor.prompt.trim()}>保存模板</Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => {
                  if (!preview) closeDetail()
                  else { setEditor(undefined); setError(''); setCoverError(old => old?.target === 'editor' ? undefined : old) }
                }}>取消编辑</Button>
              </div>
            </form>}
          {preview && !editor && <div className="flex min-h-0 min-w-0 flex-col gap-3">
            <div className="text-xs font-medium text-muted-foreground">提示词</div>
            <div tabIndex={0} aria-label="完整提示词"
              className="min-h-0 min-w-0 overflow-y-auto overscroll-contain whitespace-pre-wrap rounded-lg border bg-muted/40 p-3 text-sm leading-relaxed [overflow-wrap:anywhere]">{preview.prompt}</div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {selectedStyle ? <>
                <Button type="button" disabled={busy} onClick={applyStyle}>{currentPrompt.trim() ? '追加画风到当前提示词' : '填入画风提示词'}</Button>
                {currentPrompt.trim() && <Button type="button" variant="outline" disabled={busy}
                  onClick={() => { onApply(selectedStyle.prompt); close() }}>仅使用画风词（替换）</Button>}
                <Button type="button" variant="outline" disabled={busy || !rows}
                  onClick={() => setEditor({ name: selectedStyle.name, prompt: selectedStyle.prompt })}>另存为我的模板</Button>
              </> : <Button type="button" disabled={busy} onClick={() => { onApply(preview.prompt); close() }}>
                {currentPrompt.trim() ? '替换当前提示词' : '填入提示词'}
              </Button>}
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
      {frameAtlasOpen && <FrameAtlasPicker currentPrompt={currentPrompt}
        onClose={() => setFrameAtlasOpen(false)} onApply={prompt => { onApply(prompt); close() }}
        onSave={saved => {
          setRows(old => [saved, ...(old ?? []).filter(row => row.id !== saved.id)])
          setTab('mine')
        }} />}
      {coverPreview && <AndroidImageViewer open imageUrl={coverPreview.url} albumKey={coverPreview.key}
        onOpenChange={next => { if (!next) setCoverPreview(undefined) }}
        onCloseAutoFocus={event => {
          event.preventDefault()
          coverTrigger.current?.focus({ preventScroll: true })
        }} />}
    </DialogContent>
  </Dialog>
}

function TemplateCover({ stored, image, disabled, pending, retrySave, onGenerate, onOpen, eager = false }: {
  stored?: Studio4UserTemplate; image?: string; disabled: boolean; pending: boolean; retrySave?: boolean
  onGenerate: () => void; onOpen?: (url: string, trigger: HTMLButtonElement) => void; eager?: boolean
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(eager || typeof IntersectionObserver !== 'function')
  const [loaded, setLoaded] = useState<{ key: string; image?: string }>()
  const key = stored?.hasCover ? stored.id + ':' + stored.updatedAt : undefined
  const id = stored?.id
  useEffect(() => {
    if (near || !frame.current || !key) return
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true) }, { rootMargin: '240px' })
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [near, key])
  useEffect(() => {
    if (!near || !key || !id || image) return
    let live = true
    void readStudio4TemplateCover(id).then(url => {
      if (live) setLoaded({ key, image: url })
    }, () => {
      if (live) setLoaded({ key })
    })
    return () => { live = false }
  }, [near, key, id, image])
  const url = image ?? (loaded?.key === key ? loaded?.image : undefined)
  const loading = !url && key !== undefined && loaded?.key !== key
  const art = url ? <img className="h-full w-full object-cover" src={url} alt="模板效果图" decoding="async" /> : null
  return <div ref={frame} className={eager
    ? 'mx-auto grid aspect-3/4 w-full max-w-48 place-items-center overflow-hidden rounded-xl bg-muted'
    : 'grid aspect-3/4 w-full place-items-center overflow-hidden rounded-xl bg-muted'}>
    {art ? (onOpen && url ? <button type="button" disabled={disabled} aria-label={'预览效果图：' + stored?.name} aria-haspopup="dialog"
      className="h-full w-full overflow-hidden" onClick={event => onOpen(url, event.currentTarget)}>{art}</button> : art)
      : loading ? <span className="text-xs text-muted-foreground">读取效果图…</span>
      : <Button type="button" variant="outline" size="sm" className="h-auto min-h-11 max-w-full whitespace-normal text-center"
        disabled={disabled} onClick={onGenerate}>{pending ? '生成中…' : retrySave ? '重试保存' : '生成效果图'}</Button>}
  </div>
}

function TemplateGrid({ label, items, selected, onSelect }: {
  label: string; items: readonly (Preview & { hint?: string })[]; selected?: string; onSelect: (item: Preview, trigger: HTMLButtonElement) => void
}) {
  return <section className="space-y-1.5" aria-label={label}>
    <h3 className="text-xs text-muted-foreground">{label}</h3>
    <div className="grid grid-cols-2 gap-2">
      {items.map(item => <button key={item.id} type="button" aria-pressed={selected === item.id}
        className="min-h-11 min-w-0 rounded-lg border bg-card p-2 text-left aria-pressed:border-primary aria-pressed:bg-primary/5"
        aria-haspopup="dialog" onClick={event => onSelect(item, event.currentTarget)}>
        <span className="block break-words text-sm font-medium [overflow-wrap:anywhere]">{item.name}</span>
        {item.hint && <span className="mt-1 block text-xs text-muted-foreground">{item.hint}</span>}
      </button>)}
    </div>
  </section>
}
