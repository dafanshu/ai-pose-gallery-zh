import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { AndroidDiagnosticCopy } from './AndroidDiagnosticCopy'
import { androidModerationDiagnosticSummary } from '@/lib/androidGenerationDiagnostics'
import { androidStudio, type ModerationReport } from '@/lib/androidStudio'
import { moderateReferences, type ModerationRow } from '@/lib/androidModerationBatch'

type Props = {
  children: ReactNode
  disabled: boolean
  scope: readonly [unknown, unknown?, unknown?]
  subscribe?: (listener: () => void) => () => void
  prepare: () => { provider: string; prompt: string; images: string[] } | Promise<{ provider: string; prompt: string; images: string[] }>
}

const caution = '独立审核不是生图服务的判定，不能保证生成结果。'
const categoryNames = (report: ModerationReport) => Object.entries(report.categories).filter(([, marked]) => marked).map(([name]) => name)

function ReportDetails({ report, at }: { report: ModerationReport; at: number }) {
  return <>
    <p className="text-muted-foreground">{report.model} · {new Date(at).toLocaleString()}</p>
    {report.requestId && <p className="select-text text-muted-foreground">Request ID：{report.requestId}</p>}
    {categoryNames(report).map(name => {
      const types = report.category_applied_input_types[name]
      const score = report.category_scores[name]
      return <p key={name}>{name}{types?.length ? ' · 适用输入：' + types.map(x => x === 'text' ? '文字' : '图片').join('、') : ''}
        {typeof score === 'number' ? ' · 分类置信度 ' + score.toPrecision(3) : ''}</p>
    })}
  </>
}

function ModerationFailure({ failure, index }: { failure: unknown; index?: number }) {
  const message = (failure as { message?: unknown } | null)?.message
  const diagnostic = androidModerationDiagnosticSummary(failure)
  return <div className="space-y-1">
    <p role={index === undefined ? 'alert' : undefined} className="break-words text-xs text-destructive">
      {index === undefined ? '审核未完成' : `图${index} · 审核未完成`}：{typeof message === 'string' ? message : '未收到可用的审核结果。'}
    </p>
    <AndroidDiagnosticCopy text={diagnostic && (index === undefined ? diagnostic : `逐张审核：图${index}\n${diagnostic}`)}
      label={index === undefined ? '复制审核错误诊断' : `复制图${index}审核错误诊断`} />
  </div>
}

function ModerationResults({ rows }: { rows: ModerationRow[] }) {
  if (rows.length === 1) {
    const row = rows[0]
    if ('failure' in row) return <ModerationFailure failure={row.failure} />
    const marks = categoryNames(row.report)
    return <details className="break-words text-xs">
      <summary className="min-h-8 cursor-pointer">
        {row.report.flagged ? '独立审核已标记' + (marks.length ? '：' + marks.join('、') : '') : '独立审核未标记'} · 1 张参考图
      </summary>
      <p>{caution}</p>
      <ReportDetails report={row.report} at={row.at} />
    </details>
  }

  const completed = rows.filter(row => 'report' in row).length
  return <section className="min-w-0 space-y-2 rounded-lg border p-2.5 text-xs">
    <p role={completed !== rows.length ? 'alert' : 'status'} className="font-medium">
      {completed !== rows.length ? '逐张审核未完成' : '逐张审核完成'} · {completed}/{rows.length} 张
    </p>
    <p className="break-words text-muted-foreground">每条结果对应同一份提示词＋该图，不是单图归因，也不是整组审核。{caution}</p>
    <div className="divide-y">
      {rows.map(row => <div key={row.index} className="min-w-0 py-1.5">
        {'failure' in row ? <ModerationFailure failure={row.failure} index={row.index} />
          : <details className="break-words">
            <summary className="min-h-8 cursor-pointer py-1">
              图{row.index} · {row.report.flagged ? '已标记' : '未标记'}
              {row.report.flagged && categoryNames(row.report).length > 0 && '：' + categoryNames(row.report).join('、')}
            </summary>
            <ReportDetails report={row.report} at={row.at} />
          </details>}
      </div>)}
    </div>
  </section>
}

export function StudioModerationControl({ children, disabled, scope: [a, b, c], subscribe, prepare }: Props) {
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<{ position: number; total: number }>()
  const [result, setResult] = useState<{ rows: ModerationRow[] } | { failure: unknown }>()
  const revision = useRef(0)
  const pending = useRef(false)
  const live = useRef(false)
  useLayoutEffect(() => {
    live.current = true
    return () => { live.current = false; revision.current++ }
  }, [])
  useLayoutEffect(() => {
    const invalidate = () => { revision.current++; setResult(undefined); setProgress(undefined) }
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
    setProgress(undefined)
    try {
      const { provider, prompt, images } = await prepare()
      if (!isCurrent()) return
      if (provider !== 'gpt') throw new Error('仅支持当前 OpenAI 输入。')
      const rows = await moderateReferences({ prompt, images }, androidStudio.moderate, isCurrent,
        (position, total) => setProgress({ position, total }))
      if (rows && isCurrent()) setResult({ rows })
    } catch (failure) {
      if (isCurrent()) setResult({ failure })
    } finally {
      pending.current = false
      if (live.current) { setBusy(false); setProgress(undefined) }
    }
  }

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
    {checked && <p className="text-xs text-muted-foreground">仅审核，不生图。点击后把最终提示词和参考图提交给 OpenAI；多张图按实际发送顺序逐张审核，每次发送同一份提示词和一张图。</p>}
    {checked && progress && progress.total > 1 && <p role="status" className="text-xs text-muted-foreground">正在审核图{progress.position} / {progress.total}</p>}
    {checked && result && ('failure' in result ? <ModerationFailure failure={result.failure} /> : <ModerationResults rows={result.rows} />)}
  </div>
}
