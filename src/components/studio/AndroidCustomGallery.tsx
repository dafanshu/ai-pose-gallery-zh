import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { androidStudio } from '@/lib/androidStudio'
import { useStudio } from '@/store/studioStore'
import { stageStudio2Image } from '@/lib/androidFixedCharacter'
import { galleryPage } from '@/lib/androidGalleryZip'
import {
  CUSTOM_GALLERY_TYPES, customGalleryLabels, deleteCustomGallery, filterCustomGallery, listCustomGallery,
  planCustomGalleryAsset, planPromptCustomGalleryAsset, CUSTOM_ASSET_PROMPT_LIMIT, renameCustomGallery, saveCustomGallery, selectCustomGallery, type CustomGalleryEntry,
} from '@/lib/androidCustomGallery'
import type { AndroidGalleryItem } from '@/lib/androidGallery'
import type { ReferenceSlot } from '@/lib/randomRecipe'

type Draft = { localImport?: boolean; description?: string; name: string; tags: string; source?: string; candidate?: string; consent: boolean; entry?: CustomGalleryEntry }
const empty = (): Draft => ({ name: '', tags: '', consent: false })

export function AndroidCustomGallery({ slot, onSelect, onBusy }: {
  slot: ReferenceSlot
  onSelect: (item: AndroidGalleryItem) => void
  onBusy: (busy: boolean) => void
}) {
  const label = CUSTOM_GALLERY_TYPES[slot]
  const promptTitle = `用提示词生成${label}`
  const promptId = `custom-${slot}-creation-prompt`
  const promptPlaceholder = {
    portrait: '例如：成年女性，圆润下颌，舒展眉眼，黑色齐肩短发，写实棚拍',
    costume: '例如：墨绿立领旗袍，竹叶暗纹，珍珠盘扣，搭配米白色低跟鞋',
    pose: '例如：全身正侧面，坐在矮凳上，双脚踩实，右手搭在大腿上',
  }[slot]
  const { apiConfig } = useStudio()
  const [items, setItems] = useState<CustomGalleryEntry[]>([])
  const [query, setQuery] = useState('')
  const [tag, setTag] = useState('')
  const [page, setPage] = useState(0)
  const [draft, setDraft] = useState<Draft>()
  const [remove, setRemove] = useState<CustomGalleryEntry>()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const operation = useRef(false)
  const mounted = useRef(false)
  const tags = useMemo(() => [...new Set(items.flatMap(item => item.tags))].slice(0, 20), [items])
  const filtered = useMemo(() => filterCustomGallery(items, query, tag), [items, query, tag])
  const shown = galleryPage(filtered, page)
  useEffect(() => {
    mounted.current = true
    void listCustomGallery(slot).then(rows => { if (mounted.current) setItems(rows) }, () => {
      if (mounted.current) setError('无法读取我的素材。')
    })
    return () => { mounted.current = false }
  }, [slot])

  const run = async (status: string, action: () => Promise<void>) => {
    if (operation.current) return
    operation.current = true
    onBusy(true)
    setBusy(status)
    setError('')
    setMessage('')
    try { await action() }
    catch (e) {
      if (mounted.current) {
        const detail = e && typeof e === 'object' && 'message' in e && typeof e.message === 'string' ? e.message : ''
        setError(detail || '处理失败，请重试。')
      }
    } finally {
      operation.current = false
      onBusy(false)
      if (mounted.current) setBusy('')
    }
  }
  const selectPhoto = (form: Draft) => run('正在读取参考图…', async () => {
    const photo = await androidStudio.pickImage()
    if ('cancelled' in photo) return
    const source = await stageStudio2Image(photo.dataUrl)
    if (mounted.current) setDraft({ ...form, source: source.value, candidate: form.localImport ? source.value : undefined, consent: false,
      name: form.localImport && !form.name ? (photo.name || '').replace(/\.[^.]+$/, '').slice(0, 60) : form.name })
  })
  const promptMode = draft?.description !== undefined
  const generate = (form: Draft) => run('正在制作素材，完成后可预览…', async () => {
    const model = apiConfig.providers.gpt.model
    let request
    if (form.description !== undefined) {
      request = planPromptCustomGalleryAsset(slot, form.description, model)
    } else {
      if (!form.source || (slot === 'portrait' && !form.consent)) return
      request = { ...planCustomGalleryAsset(slot, model), images: [form.source] }
    }
    const result = await androidStudio.generate(request)
    const candidate = await stageStudio2Image(result.dataUrl)
    if (mounted.current) setDraft({ ...form, candidate: candidate.value })
  })
  const save = (form: Draft) => run('正在保存…', async () => {
    customGalleryLabels(form.name, form.tags)
    if (form.entry) {
      const next = await renameCustomGallery(form.entry, form.name, form.tags)
      if (mounted.current) setItems(rows => rows.map(row => row.id === next.id ? next : row))
    } else {
      if (!form.candidate || (form.localImport && slot === 'portrait' && !form.consent)) return
      const next = await saveCustomGallery(slot, form.name, form.tags, form.candidate)
      if (mounted.current) { setItems(rows => [next, ...rows]); setTag(''); setQuery(''); setPage(0) }
    }
    if (mounted.current) { setDraft(undefined); setMessage('已保存到「我的素材」。') }
  })

  return <div className="min-h-0 flex-1 space-y-3 overflow-y-auto" aria-label={`我的${label}素材`}>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {busy && <p role="status" className="text-sm text-muted-foreground">{busy}</p>}
    {draft ? <div className="space-y-3 rounded-xl border p-3">
      <h3 className="font-medium">{draft.entry ? '编辑名称和标签' : promptMode ? promptTitle : `${draft.localImport ? '导入' : '制作'}${label}素材`}</h3>
      {!draft.entry && <>
        <p className="text-xs text-muted-foreground">{draft.localImport
          ? '直接保存到本机「我的素材」，不调用生图，不修改相册原图。'
          : promptMode ? '仅将文字发送给 OpenAI，不上传图片。生成可能产生 API 费用，确认效果后再保存到本机。'
          : '制作会把你选的参考图发送给 OpenAI，并可能产生 API 费用。确认效果再保存到本机。'}</p>
        {promptMode ? <>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={promptId} className="text-sm">{label}描述</label>
              <Button type="button" variant="ghost" size="sm" className="min-h-10 px-2"
                disabled={!!busy || !draft.description}
                onClick={() => { setDraft({ ...draft, description: '' }); setError('') }}>清空提示词</Button>
            </div>
            <Textarea id={promptId} rows={4} maxLength={CUSTOM_ASSET_PROMPT_LIMIT} value={draft.description ?? ''} disabled={!!busy}
              placeholder={promptPlaceholder}
              onChange={e => setDraft({ ...draft, description: e.target.value, candidate: undefined })} />
          </div>
          {draft.candidate && <img src={draft.candidate} alt={`生成的${label}预览`} className="mx-auto max-h-56 w-full rounded bg-muted object-contain" />}
        </> : <>
          <Button type="button" variant="outline" disabled={!!busy} onClick={() => void selectPhoto(draft)}>{draft.source ? '更换图片' : draft.localImport ? '从相册选图' : '从相册选参考图'}</Button>
          {draft.source && <div className={draft.localImport ? 'max-w-48' : 'grid grid-cols-2 gap-2'}>
            <div className="text-xs"><img src={draft.source} alt="原始参考图" className="h-36 w-full rounded bg-muted object-contain" />{draft.localImport ? '待导入图片' : '原始参考'}</div>
            {!draft.localImport && draft.candidate && <div className="text-xs"><img src={draft.candidate} alt="制作预览" className="h-36 w-full rounded bg-muted object-contain" />制作预览</div>}
          </div>}
          {slot === 'portrait' && draft.source && <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.consent} disabled={!!busy} onChange={e => setDraft({ ...draft, consent: e.target.checked })} />
            我有权使用这张人脸参考图
          </label>}
        </>}
        {!draft.localImport && <Button type="button" variant="secondary" disabled={!!busy || (promptMode ? !draft.description?.trim() : !draft.source || (slot === 'portrait' && !draft.consent))} onClick={() => void generate(draft)}>
          {promptMode ? draft.candidate ? '重新生成' : `生成${label}` : draft.candidate ? '重新制作' : '制作预览'}
        </Button>}
      </>}
      <label className="block space-y-1 text-sm">素材名称
        <Input maxLength={60} value={draft.name} disabled={!!busy} onChange={e => setDraft({ ...draft, name: e.target.value })} />
      </label>
      <label className="block space-y-1 text-sm">自定义标签
        <Input placeholder="例如：国风，通勤，侧面（用逗号分隔）" maxLength={320} value={draft.tags} disabled={!!busy} onChange={e => setDraft({ ...draft, tags: e.target.value })} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!!busy || !draft.name.trim() || (!draft.entry && (!draft.candidate || (draft.localImport && slot === 'portrait' && !draft.consent)))} onClick={() => void save(draft)}>保存素材</Button>
        <Button type="button" variant="outline" disabled={!!busy} onClick={() => { setDraft(undefined); setError('') }}>取消</Button>
      </div>
    </div> : <>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={!!busy} onClick={() => {
          setError(''); setMessage(''); setRemove(undefined); setDraft(empty())
        }}>从参考图制作{label}</Button>
        <Button type="button" variant="outline" disabled={!!busy} onClick={() => {
          setError(''); setMessage(''); setRemove(undefined); setDraft({ ...empty(), description: '' })
        }}>{promptTitle}</Button>
        <Button type="button" variant="secondary" disabled={!!busy} onClick={() => {
          setError(''); setMessage(''); setRemove(undefined); setDraft({ ...empty(), localImport: true })
        }}>直接导入图片</Button>
      </div>
      <Input type="search" aria-label="搜索我的素材" placeholder="按名称或自定义标签搜索" maxLength={120} value={query} disabled={!!busy} onChange={e => { setQuery(e.target.value); setPage(0) }} />
      {tags.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="我的标签">
        {['', ...tags].map(value => <Button key={value} type="button" size="sm" variant={tag === value ? 'default' : 'outline'} aria-pressed={tag === value} disabled={!!busy}
          onClick={() => { setTag(value); setPage(0) }}>{value || '全部'}</Button>)}
      </div>}
      {!filtered.length && <p className="text-sm text-muted-foreground">{items.length ? '没有匹配的素材。' : '还没有自制素材，可以用提示词生成，也可以选择参考图制作。'}</p>}
      {remove && <div className="space-y-2 rounded-lg border p-2 text-sm">
        <p>从我的素材删除「{remove.name}」？已选入的配方和历史不受影响。</p>
        <Button type="button" size="sm" variant="destructive" disabled={!!busy} onClick={() => void run('正在删除…', async () => {
          await deleteCustomGallery(remove)
          if (mounted.current) { setItems(rows => rows.filter(row => row.id !== remove.id)); setRemove(undefined); setTag(''); setPage(0) }
        })}>确认删除</Button>{' '}
        <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={() => setRemove(undefined)}>取消删除</Button>
      </div>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {shown.visible.map(entry => <div key={entry.id} className="min-w-0 overflow-hidden rounded-xl border">
          <button type="button" disabled={!!busy} className="block w-full text-left" onClick={() => void run('正在读取素材…', async () => {
            const item = await selectCustomGallery(entry)
            if (mounted.current) onSelect(item)
          })}>
            <img src={entry.thumbnail} alt="" loading="lazy" decoding="async" className="aspect-4/3 w-full bg-muted object-contain" />
            <span className="block truncate p-2 text-sm">{entry.name}</span>
            <span className="block truncate px-2 pb-1 text-xs text-muted-foreground" title={entry.tags.join(' · ')}>{entry.tags.join(' · ')}</span>
          </button>
          <div className="flex flex-wrap gap-1 px-1 pb-1">
            <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => {
              setError(''); setRemove(undefined); setDraft({ ...empty(), entry, name: entry.name, tags: entry.tags.join('，') })
            }}>编辑标签</Button>
            <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={() => setRemove(entry)}>删除</Button>
          </div>
        </div>)}
      </div>
      {shown.pages > 1 && <div className="flex items-center justify-between gap-2 text-sm">
        <Button type="button" size="sm" variant="outline" disabled={!!busy || shown.index === 0} onClick={() => setPage(shown.index - 1)}>上一页</Button>
        <span>{shown.index + 1} / {shown.pages} 页</span>
        <Button type="button" size="sm" variant="outline" disabled={!!busy || shown.index + 1 >= shown.pages} onClick={() => setPage(shown.index + 1)}>下一页</Button>
      </div>}
    </>}
  </div>
}
