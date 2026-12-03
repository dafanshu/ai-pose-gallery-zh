import { createFileRoute, Link, useBlocker } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { AndroidImageViewer, AndroidSaveImage } from '@/components/studio/AndroidStudioUi'
import { Button } from '@/components/ui/button'
import { readStudio2, readStudio2Image, type Studio2State } from '@/lib/androidFixedCharacter'
import { createStudio3Result, generateStudio3, planStudio3, readStudio3Result, TURNAROUND_PROMPT, writeStudio3Result, type Studio3Result } from '@/lib/androidStudio3'
import { androidStudio, getAndroidProvider, isAndroidStudio } from '@/lib/androidStudio'
import { copyStudioPrompt } from '@/lib/copyStudioPrompt'
import { toast } from '@/lib/notifications'

export const Route = createFileRoute('/studio3')({
  component: () => isAndroidStudio() ? <Studio3Page /> : <Link to="/studio">返回合成台</Link>,
})

const field = 'min-h-11 w-full rounded-md border bg-background px-3 text-sm'

function Studio3Page() {
  const [state, setState] = useState<Studio2State>()
  const [loading, setLoading] = useState(true)
  const [selection, setSelection] = useState({ assetId: '', version: 0 })
  const [masterPreview, setMasterPreview] = useState('')
  const [result, setResult] = useState<Studio3Result>()
  const [showResult, setShowResult] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const live = useRef(false)
  const asset = state?.assets.find(row => row.id === selection.assetId)
  const version = asset?.versions.find(row => row.number === selection.version)
  const master = version?.master
  const provider = getAndroidProvider(state?.draft.provider ?? 'gpt')

  useBlocker({
    shouldBlockFn: ({ current, next }) => pending.current && current.pathname !== next.pathname,
    enableBeforeUnload: () => pending.current,
  })

  useEffect(() => {
    live.current = true
    let current = true
    void readStudio2().then(saved => {
      if (!current) return
      if (saved && (saved.schema !== 1 || !Array.isArray(saved.assets))) throw Error('无法读取造型母版')
      setState(saved)
      const preferred = saved?.assets.find(row => row.id === saved?.draft.assetId) ?? saved?.assets[0]
      const preferredVersion = preferred?.versions.find(row => row.number === saved?.draft.version) ?? preferred?.versions.at(-1)
      setSelection({ assetId: preferred?.id ?? '', version: preferredVersion?.number ?? 0 })
    }).catch(() => { if (current) setError('无法读取造型母版，请先到合成台 2 核对本机人物资源。') })
      .finally(() => { if (current) setLoading(false) })
    void readStudio3Result().then(saved => { if (current) setResult(previous => previous ?? saved) }, () => {})
    return () => { current = false; live.current = false }
  }, [])

  useEffect(() => {
    if (!master) return
    let current = true
    void readStudio2Image(master, true).then(dataUrl => { if (current) setMasterPreview(dataUrl) }, () => {})
    return () => { current = false }
  }, [master])

  const generate = async () => {
    if (!asset || !version || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const plan = planStudio3(version.master, state?.draft)
      const dataUrl = await generateStudio3(plan, readStudio2Image, androidStudio.generate)
      const entry = createStudio3Result(asset.name, version.number, dataUrl)
      if (live.current) setResult(entry)
      try { await writeStudio3Result(entry) }
      catch { if (live.current) setError('三视图已生成，但本机没能保留结果。请先保存到相册。') }
    } catch (failure) {
      if (live.current) {
        const message = (failure as { message?: unknown } | null)?.message
        setError(typeof message === 'string' ? message : '未能生成三视图，不会自动重试。')
      }
    } finally {
      pending.current = false
      if (live.current) setBusy(false)
    }
  }

  return <>
    <header className="space-y-1">
      <h1 className="text-xl font-semibold">合成台 3 · 角色三视图</h1>
      <p className="text-sm text-muted-foreground">从造型母版生成正面、左侧面、背面。保留同一动作、服饰和形体，只改变观察角度。</p>
    </header>
    <section className="min-w-0 space-y-3 rounded-lg border p-3">
      <h2 className="text-sm font-semibold">造型母版</h2>
      {loading ? <p role="status" className="text-sm">正在读取本机母版…</p> : !state?.assets.length ?
        <p className="text-sm text-muted-foreground">本机还没有已保存的造型母版。<Link to="/studio2" search={{ source: undefined }} className="text-primary underline">去合成台 2 建立母版</Link></p> :
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <label className="space-y-1 text-sm"><span>人物</span>
            <select className={field} value={selection.assetId} disabled={busy} onChange={event => {
              const next = state.assets.find(row => row.id === event.target.value)
              setMasterPreview('')
              setSelection({ assetId: next?.id ?? '', version: next?.versions.at(-1)?.number ?? 0 })
            }}>
              {state.assets.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm"><span>母版版本</span>
            <select className={field} value={selection.version} disabled={busy || !asset} onChange={event => {
              setMasterPreview('')
              setSelection(previous => ({ ...previous, version: Number(event.target.value) }))
            }}>
              {asset?.versions.map(row => <option key={row.number} value={row.number}>V{row.number}</option>)}
            </select>
          </label>
          {masterPreview && <img className="h-28 max-w-full rounded border object-contain" src={masterPreview} alt="当前造型母版" />}
        </div>}
      <p className="text-xs text-muted-foreground">只发送这一张母版。全身母版保留头脚，半身母版不补画。沿用合成台 2 的生图厂商：{provider?.name ?? 'OpenAI GPT Image'}。</p>
      <Button type="button" className="min-h-11 w-full sm:w-auto" disabled={!master || busy || loading} onClick={() => void generate()}>
        {busy ? '正在生成三视图…' : '生成三视图'}
      </Button>
      {error && <p role="alert" className="whitespace-pre-wrap break-words text-sm text-destructive">{error}</p>}
    </section>
    {result && <section className="min-w-0 space-y-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">最近一次结果 · {result.assetName} V{result.version}</h2>
        <AndroidSaveImage key={result.id} dataUrl={result.dataUrl} name={`turnaround-${result.createdAt}.png`} albumKey={`studio3:${result.id}`} />
      </div>
      <button type="button" className="block w-full rounded border p-1" aria-label="放大查看三视图" onClick={() => setShowResult(true)}>
        <img className="mx-auto max-h-[65dvh] w-full object-contain" src={result.dataUrl} alt="角色三视图，从左到右为正面、左侧面、背面" />
      </button>
      <p className="text-xs text-muted-foreground">请对照母版验收姿势、服装和比例。侧背面不可见细节由模型补全，不是精确测绘图。</p>
      {showResult && <AndroidImageViewer imageUrl={result.dataUrl} open onOpenChange={setShowResult} albumKey={`studio3:${result.id}`} />}
    </section>}
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer">查看三视图提示词</summary>
      <Button type="button" variant="outline" size="sm" className="my-2 min-h-11" onClick={() =>
        void copyStudioPrompt(TURNAROUND_PROMPT).then(() => toast.success('已复制提示词'), () => toast.error('无法写入剪贴板，可手动复制'))
      }>复制提示词</Button>
      <p className="whitespace-pre-wrap text-sm text-muted-foreground">{TURNAROUND_PROMPT}</p>
    </details>
  </>
}
