import { createFileRoute, Link, useBlocker } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { AndroidImageOptions, AndroidImageViewer, AndroidSaveImage } from '@/components/studio/AndroidStudioUi'
import { AndroidDiagnosticCopy } from '@/components/studio/AndroidDiagnosticCopy'
import { Button } from '@/components/ui/button'
import { Studio4Attachments } from '@/components/studio/Studio4Attachments'
import { Studio4SaveResultTemplate } from '@/components/studio/Studio4SaveResultTemplate'
import { HistoryDeleteConfirmation } from '@/components/studio/HistoryDeleteConfirmation'
import { StudioResultActions } from '@/components/studio/StudioResultActions'
import { Studio4TemplatePicker } from '@/components/studio/Studio4TemplatePicker'
import { ANDROID_IMAGE_MODELS, androidStudio, isAndroidStudio } from '@/lib/androidStudio'
import { androidDiagnosticSummary } from '@/lib/androidGenerationDiagnostics'
import { resultSearchId, revealResultCard } from '@/lib/androidResults'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { copyStudioPrompt } from '@/lib/copyStudioPrompt'
import { toast } from '@/lib/notifications'
import { createStudio4Record, deleteStudio4History, planStudio4, readStudio4Draft, readStudio4History, readStudio4HistoryImage,
  readStudio4Attachments, saveStudio4History, STUDIO4_PROMPT_LIMIT, studio4Title, writeStudio4Attachments, writeStudio4Draft,
  type Studio4Attachment, type Studio4Draft, type Studio4History } from '@/lib/androidStudio4'

export const Route = createFileRoute('/studio4')({
  validateSearch: (search: Record<string, unknown>): { result?: string } => ({ result: resultSearchId(search.result) }),
  component: () => isAndroidStudio() ? <Studio4Page /> : <Link to="/studio">返回合成台</Link>,
})

const PAGE_SIZE = 8

function Studio4Page() {
  const { result } = Route.useSearch()
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const [draft, setDraft] = useState(() => readStudio4Draft(localStorage))
  const [attachments, setAttachments] = useState<Studio4Attachment[]>()
  const [attachmentReadError, setAttachmentReadError] = useState(false)
  const [attachmentAttempt, setAttachmentAttempt] = useState(0)
  const [history, setHistory] = useState<Studio4History[]>()
  const [readError, setReadError] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [selected, setSelected] = useState<string>()
  const [deleteTarget, setDeleteTarget] = useState<string>()
  const [resultTemplate, setResultTemplate] = useState<{ id: string; prompt: string; unsavedImage?: string }>()
  const [revealId, setRevealId] = useState<string>()
  const [unsaved, setUnsaved] = useState<{ item: Studio4History; dataUrl: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [diagnostics, setDiagnostics] = useState('')
  const pending = useRef(false)
  const templateApplied = useRef(false)
  const templateButton = useRef<HTMLButtonElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const historySection = useRef<HTMLDetailsElement>(null)
  const attempted = useRef<string>(undefined)

  useBlocker({ shouldBlockFn: ({ current, next }) => pending.current && current.pathname !== next.pathname, enableBeforeUnload: () => pending.current })
  useEffect(() => {
    let live = true
    void readStudio4History().then(rows => { if (live) setHistory(rows) },
      () => { if (live) setReadError(true) })
    return () => { live = false }
  }, [])
  useEffect(() => {
    let live = true
    void readStudio4Attachments().then(rows => { if (live) setAttachments(rows) },
      () => { if (live) setAttachmentReadError(true) })
    return () => { live = false }
  }, [attachmentAttempt])
  useEffect(() => {
    if (!result) { attempted.current = undefined; return }
    if (!history || attempted.current === result) return
    attempted.current = result
    const index = history.findIndex(item => item.id === result)
    if (index < 0) { toast.error('这条本机记录已不可用'); return }
    setHistoryOpen(true)
    setLimit(n => Math.max(n, index + 1))
    setRevealId(result)
  }, [result, history])

  function update(changes: Partial<Studio4Draft>) {
    const next = { ...draft, ...changes }
    setDraft(next)
    try { writeStudio4Draft(localStorage, next) }
    catch { toast.error('未能保存输入草稿，本次仍可使用') }
  }

  async function persist(item: Studio4History, dataUrl: string) {
    try {
      await saveStudio4History(item, dataUrl)
      setHistory(old => [item, ...(old ?? []).filter(row => row.id !== item.id)])
      setUnsaved(undefined)
    } catch {
      setError('图片已生成，但未写入本机历史。请重试保存或先导出原图，不必重新生图。')
    }
  }

  function updateAttachments(items: Studio4Attachment[]) {
    setAttachments(items)
    void writeStudio4Attachments(items).catch(() => toast.error('附件未能保存到草稿，本次仍可使用'))
  }

  async function generate() {
    if (pending.current || unsaved || !attachments || !draft.prompt.trim()) return
    pending.current = true
    setBusy(true)
    setError('')
    setDiagnostics('')
    try {
      const request = planStudio4(draft, attachments)
      const { dataUrl } = await androidStudio.generate(request)
      if (!isAndroidLocalImage(dataUrl)) throw Error('未收到有效图片，未写入历史')
      const item = createStudio4Record(request)
      setUnsaved({ item, dataUrl })
      await persist(item, dataUrl)
      setSelected(item.id)
    } catch (failure) {
      const message = (failure as { message?: unknown })?.message
      setError(typeof message === 'string' ? message : '生成失败，未自动重试。')
      setDiagnostics(androidDiagnosticSummary(failure))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  async function generateTemplateCover(prompt: string) {
    if (pending.current) throw Error('正在处理图片，请稍后再试')
    pending.current = true
    setBusy(true)
    try {
      const { dataUrl } = await androidStudio.generate(planStudio4({ ...draft, prompt }, []))
      if (!isAndroidLocalImage(dataUrl)) throw Error('未收到有效效果图')
      return dataUrl
    } finally { pending.current = false; setBusy(false) }
  }

  async function retrySave() {
    if (!unsaved || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try { await persist(unsaved.item, unsaved.dataUrl) }
    finally { pending.current = false; setBusy(false) }
  }

  async function remove(id: string) {
    if (pending.current) throw Error('正在处理图片')
    pending.current = true
    setBusy(true)
    try {
      if (unsaved?.item.id === id) {
        // An unsaved result exists only in memory; discard it without touching storage.
        setUnsaved(undefined)
        setError('')
      } else {
        await deleteStudio4History(id)
        setHistory(old => old?.filter(item => item.id !== id))
      }
      setSelected(old => old === id ? undefined : old)
      setDeleteTarget(undefined)
      toast.success('已删除本机生成记录')
    } finally { pending.current = false; setBusy(false) }
  }

  function reuse(item: Studio4History) {
    update({ prompt: item.prompt })
    if (item.attachmentCount || attachments?.length) toast.info('已填入历史提示词，当前附件不变')
    setSelected(undefined)
    requestAnimationFrame(() => textarea.current?.focus())
  }

  const rows = unsaved ? [unsaved.item, ...(history ?? [])] : history ?? []
  const index = rows.findIndex(row => row.id === selected)
  const current = rows[index]
  const preview = useStudio4Image(current?.id, unsaved?.item.id === current?.id ? unsaved?.dataUrl : undefined)
  return <>
    <header>
      <div className="flex items-center justify-between gap-2">
        <h1 className="min-w-0 text-xl font-semibold">合成台 4 · 通用文生图</h1>
        <Button type="button" variant="outline" className="min-h-11 shrink-0" aria-controls="studio4-generation-history" onClick={() => {
          setHistoryOpen(true)
          historySection.current?.scrollIntoView({ block: 'start' })
        }}>生成历史</Button>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">不加附件时只发送提示词；有附件时连同提示词一起发送，不自动添加人物模板。</p>
    </header>
    <section className="min-w-0 space-y-3 rounded-xl border bg-card p-3" aria-labelledby="studio4-prompt-label">
      <div className="flex items-center justify-between gap-2">
        <label id="studio4-prompt-label" htmlFor="studio4-prompt" className="text-sm font-semibold">提示词</label>
        <div className="flex flex-wrap justify-end gap-2">
          <Button ref={templateButton} type="button" variant="outline" size="sm" className="min-h-11" disabled={busy}
            onClick={() => setTemplatesOpen(true)}>生图模板</Button>
          <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={!draft.prompt || busy}
            onClick={() => { update({ prompt: '' }); textarea.current?.focus() }}>清空</Button>
        </div>
      </div>
      <textarea id="studio4-prompt" ref={textarea} value={draft.prompt} onChange={event => update({ prompt: event.target.value })}
        disabled={busy} maxLength={STUDIO4_PROMPT_LIMIT} rows={6}
        placeholder="例如：雨后山城的清晨，雾从石阶间升起，横版风景插画"
        className="block min-h-36 w-full min-w-0 resize-y rounded-md border bg-background p-3 text-base" />
      {attachments ? <Studio4Attachments items={attachments} disabled={busy} onChange={updateAttachments} />
        : attachmentReadError ? <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">无法读取附件草稿，未发送任何内容。</p>
          <Button type="button" variant="outline" size="sm" onClick={() => {
            setAttachmentReadError(false); setAttachmentAttempt(n => n + 1)
          }}>重试读取附件</Button>
        </div> : <p role="status" className="text-xs text-muted-foreground">正在读取附件草稿…</p>}
      <details className="rounded-lg border p-2">
        <summary className="flex min-h-10 cursor-pointer flex-wrap items-center justify-between gap-1 text-sm">
          <span className="font-medium">生成设置</span>
          <span className="text-muted-foreground">{ANDROID_IMAGE_MODELS.find(row => row.value === draft.model)?.label}</span>
        </summary>
        <div className="space-y-2 pt-2">
          <p className="text-xs text-muted-foreground">使用设置中配置的 OpenAI API Key。</p>
          <label className="block text-sm">生图模型<select className="mt-1 block min-h-11 w-full rounded-md border bg-background px-2"
            value={draft.model} disabled={busy} onChange={event => update({ model: event.target.value })}>
            {ANDROID_IMAGE_MODELS.map(model => <option key={model.value} value={model.value}>{model.label}</option>)}
          </select></label>
          <fieldset disabled={busy} className="min-w-0 space-y-2">
            <AndroidImageOptions params={draft} onChange={({ size, quality }) => update({ size: size ?? draft.size, quality: quality ?? draft.quality })} />
          </fieldset>
        </div>
      </details>
      {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
      {diagnostics && <AndroidDiagnosticCopy text={diagnostics} />}
      {unsaved && <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => void retrySave()} disabled={busy}>重试保存到历史</Button>
        <AndroidSaveImage dataUrl={unsaved.dataUrl} name={'studio4-' + unsaved.item.id + '.png'} />
      </div>}
    </section>
    <div className="min-w-0 pb-16">
      <details id="studio4-generation-history" ref={historySection} open={historyOpen} onToggle={event => setHistoryOpen(event.currentTarget.open)}
        className="min-w-0 scroll-mt-24 rounded-xl border bg-card px-3">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">生成历史（{rows.length}）</summary>
        {historyOpen && <div className="min-w-0 space-y-2 pb-3">
          {readError && <p role="alert" className="text-sm">未能读取已有历史。请重新打开合成台 4 后重试。</p>}
          {!readError && !history && <p role="status" className="text-sm">正在读取本机历史…</p>}
          {history && !rows.length && <p className="text-sm text-muted-foreground">还没有生成结果。</p>}
          <div className="grid min-w-0 grid-cols-2 gap-2" aria-label="合成台 4 历史图片">
          {rows.slice(0, limit).map(item => <article key={item.id} tabIndex={-1}
            ref={item.id === revealId ? revealResultCard : undefined} className="min-w-0 scroll-mt-16 space-y-2 rounded-2xl border bg-background p-2">
            <Studio4HistoryThumbnail id={item.id} unsaved={item.id === unsaved?.item.id ? unsaved.dataUrl : undefined}
              label={studio4Title(item)} onOpen={() => setSelected(item.id)} />
            <h3 className="truncate text-sm font-medium">{studio4Title(item)}</h3>
            <p className="break-words text-xs text-muted-foreground">{new Date(item.createdAt).toLocaleString()} · {item.model}{item.attachmentCount ? ` · ${item.attachmentCount} 张附件` : ''}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => reuse(item)}>再次使用</Button>
              <StudioResultActions subject={studio4Title(item)}>
                {close => <>
                  <Button type="button" variant="outline" onClick={() => close(() => void copy(item.prompt))}>复制提示词</Button>
                  {!!item.prompt.trim() && <Button type="button" variant="outline" onClick={() => close(() => setResultTemplate({ id: item.id, prompt: item.prompt, unsavedImage: unsaved?.item.id === item.id ? unsaved.dataUrl : undefined }))}>存为模板</Button>}
                  <div className="mt-1 grid border-t pt-2">
                    <Button type="button" variant="outline" className="min-h-11 text-destructive" disabled={busy}
                      onClick={() => close(() => setDeleteTarget(item.id))}>删除</Button>
                  </div>
                </>}
              </StudioResultActions>
            </div>
            <details className="text-sm"><summary className="min-h-8 cursor-pointer">查看完整提示词</summary><p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{item.prompt}</p></details>
          </article>)}
          </div>
          {rows.length > limit && <Button type="button" variant="outline" onClick={() => setLimit(n => n + PAGE_SIZE)}>加载更多</Button>}
        </div>}
      </details>
    </div>
    <section aria-label="生成操作" className="fixed inset-x-0 bottom-0 z-20 border-t bg-background pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_14px_-8px_rgba(0,0,0,0.4)] [html[data-role-studio-ime=true]_&]:invisible">
      <div className="mx-auto max-w-5xl px-4">
        <Button type="button" className="min-h-11 w-full" onClick={() => void generate()} disabled={busy || !!unsaved || !attachments || !draft.prompt.trim()}>
          {busy ? '处理中…' : '生成图片'}
        </Button>
      </div>
    </section>
    {templatesOpen && <Studio4TemplatePicker currentPrompt={draft.prompt} onGenerateCover={generateTemplateCover} onClose={() => setTemplatesOpen(false)}
      onApply={prompt => {
        update({ prompt })
        templateApplied.current = true
      }} onRestoreFocus={() => {
        if (templateApplied.current) { templateApplied.current = false; textarea.current?.focus() }
        else templateButton.current?.focus()
      }} />}
    {resultTemplate !== undefined && <Studio4SaveResultTemplate prompt={resultTemplate.prompt}
      readImage={() => resultTemplate.unsavedImage ? Promise.resolve(resultTemplate.unsavedImage) : readStudio4HistoryImage(resultTemplate.id)} onClose={() => setResultTemplate(undefined)} />}
    {deleteTarget && <HistoryDeleteConfirmation source="合成台 4" unsaved={unsaved?.item.id === deleteTarget}
      onCancel={() => setDeleteTarget(undefined)} onDelete={() => remove(deleteTarget)} />}
    {current && <AndroidImageViewer open imageUrl={preview ?? ''} onOpenChange={open => { if (!open) setSelected(undefined) }}
      albumKey={'studio4:' + current.id} loadStatus={preview === undefined ? '正在读取本机图片…' : !preview ? '本机原图不可用' : undefined}
      sequence={{ index, count: rows.length, hideControls: true, onStep: direction => {
        const next = rows[index + direction]
        if (next) setSelected(next.id)
      } }} />}
  </>
}

async function copy(prompt: string) {
  try { await copyStudioPrompt(prompt); toast.success('已复制提示词') }
  catch { toast.error('复制失败，可以展开完整提示词手动复制') }
}

function useStudio4Image(id?: string, unsaved?: string) {
  const [loaded, setLoaded] = useState<{ id: string; url: string }>()
  useEffect(() => {
    if (!id || unsaved) return
    let live = true
    void readStudio4HistoryImage(id).then(url => { if (live) setLoaded({ id, url: isAndroidLocalImage(url) ? url : '' }) },
      () => { if (live) setLoaded({ id, url: '' }) })
    return () => { live = false }
  }, [id, unsaved])
  return unsaved ?? (loaded?.id === id ? loaded?.url : undefined)
}

function Studio4HistoryThumbnail({ id, unsaved, label, onOpen }: {
  id: string; unsaved?: string; label: string; onOpen: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver !== 'function')
  useEffect(() => {
    if (!button.current || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '300px' })
    observer.observe(button.current)
    return () => observer.disconnect()
  }, [])
  return <button type="button" ref={button} aria-label={'预览图片：' + label} onClick={onOpen}
    className="block aspect-3/4 w-full cursor-zoom-in overflow-hidden rounded-xl bg-muted text-xs text-muted-foreground">
    {near ? <Studio4HistoryThumbnailImage id={id} unsaved={unsaved} /> : '预览图片'}
  </button>
}

function Studio4HistoryThumbnailImage({ id, unsaved }: { id: string; unsaved?: string }) {
  const url = useStudio4Image(id, unsaved)
  return url ? <img className="h-full w-full object-cover" src={url} alt="" decoding="async" />
    : url === '' ? '本机原图不可用' : '预览图片'
}
