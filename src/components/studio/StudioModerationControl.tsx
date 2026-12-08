import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { AndroidDiagnosticCopy } from './AndroidDiagnosticCopy'
import { androidModerationDiagnosticSummary } from '@/lib/androidGenerationDiagnostics'
import { androidStudio, type ModerationReport } from '@/lib/androidStudio'

type Props = {
  children: ReactNode
  disabled: boolean
  scope: readonly [unknown, unknown?, unknown?]
  subscribe?: (listener: () => void) => () => void
  prepare: () => { provider: string; prompt: string; images: string[] } | Promise<{ provider: string; prompt: string; images: string[] }>
}

export function StudioModerationControl({ children, disabled, scope: [a, b, c], subscribe, prepare }: Props) {
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ report: ModerationReport; count: number; at: number } | { error: string; diagnostic: string }>()
  const revision = useRef(0)
  const pending = useRef(false)
  const live = useRef(false)
  useLayoutEffect(() => {
    live.current = true
    return () => { live.current = false; revision.current++ }
  }, [])
  useLayoutEffect(() => {
    const invalidate = () => { revision.current++; setResult(undefined) }
    invalidate()
    return subscribe?.(invalidate)
  }, [a, b, c, subscribe])

  async function check() {
    if (!checked || disabled || pending.current) return
    pending.current = true
    const captured = revision.current
    const isCurrent = () => live.current && captured === revision.current
    setBusy(true)
    setResult(undefined)
    try {
      const { provider, prompt, images } = await prepare()
      if (!isCurrent()) return
      if (provider !== 'gpt') throw new Error('仅支持当前 OpenAI 输入。')
      const report = await androidStudio.moderate({ prompt, images })
      if (isCurrent()) setResult({ report, count: images.length, at: Date.now() })
    } catch (failure) {
      if (isCurrent()) {
        const message = (failure as { message?: unknown } | null)?.message
        setResult({ error: typeof message === 'string' ? message : '未收到可用的审核结果。', diagnostic: androidModerationDiagnosticSummary(failure) })
      }
    } finally {
      pending.current = false
      if (live.current) setBusy(false)
    }
  }

  const report = result && 'report' in result ? result.report : undefined
  const marks = report ? Object.entries(report.categories).filter(([, marked]) => marked).map(([name]) => name) : []
  return <div className="min-w-0 space-y-1">
    <div className="flex min-w-0 items-center gap-2">
      <label className="flex min-h-11 shrink-0 items-center gap-1.5 px-1 text-xs">
        <input type="checkbox" checked={checked} disabled={busy || (disabled && !checked)}
          onChange={e => { setChecked(e.currentTarget.checked); setResult(undefined) }} />仅审核
      </label>
      <div className="min-w-0 flex-1">
        {checked ? <Button type="button" className="min-h-11 w-full" disabled={disabled || busy}
          onClick={() => void check()}>{busy ? '正在审核…' : '审核本次输入'}</Button> : children}
      </div>
    </div>
    {checked && <p className="text-xs text-muted-foreground">点击后将实际发送的提示词和参考图提交给 OpenAI，仅审核，不生图。</p>}
    {checked && result && ('error' in result
      ? <div className="space-y-1">
          <p role="alert" className="break-words text-xs text-destructive">审核未完成：{result.error}</p>
          <AndroidDiagnosticCopy text={result.diagnostic} label="复制审核错误诊断" />
        </div>
      : <details className="break-words text-xs">
        <summary className="min-h-8 cursor-pointer">
          {result.report.flagged ? '独立审核已标记' + (marks.length ? '：' + marks.join('、') : '') : '独立审核未标记'} · {result.count} 张参考图
        </summary>
        <p>独立审核不是生图服务的判定，不能保证生成结果。</p>
        <p className="text-muted-foreground">{result.report.model} · {new Date(result.at).toLocaleString()}</p>
        {result.report.requestId && <p className="select-text text-muted-foreground">Request ID：{result.report.requestId}</p>}
        {marks.map(name => {
          const types = result.report.category_applied_input_types[name]
          const score = result.report.category_scores[name]
          return <p key={name}>{name}{types?.length ? ' · 适用输入：' + types.map(x => x === 'text' ? '文字' : '图片').join('、') : ''}
            {typeof score === 'number' ? ' · 分类置信度 ' + score.toPrecision(3) : ''}</p>
        })}
      </details>)}
  </div>
}
