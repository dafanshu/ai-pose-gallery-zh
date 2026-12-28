import { useEffect, useRef, useState } from 'react'
import { androidStudio } from '@/lib/androidStudio'
import { stageStudio2Image } from '@/lib/androidFixedCharacter'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

export function AndroidPoseText({ source, value, disabled, onChange, backToFront, hasWholeBody, onBackToFront }: {
  source: string; value: string; disabled: boolean; onChange: (value: string) => void
  backToFront: boolean; hasWholeBody: boolean; onBackToFront: (enabled: boolean) => void
}) {
  const [suggestion, setSuggestion] = useState<{ description: string; cached: boolean }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const pending = useRef(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const identify = async () => {
    if (pending.current || disabled || !source) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const { value: image } = await stageStudio2Image(source)
      if (!active.current) return
      const result = await androidStudio.extractPoseDescription({ image })
      if (!result.description?.trim()) throw new Error('没有识别到可确认的姿势，可手动填写。')
      if (active.current) setSuggestion({ ...result, description: result.description.slice(0, 1000) })
    } catch (cause) {
      if (active.current) setError(cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string'
        ? cause.message : '未能识别姿势，原描述未改动。')
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }
  return <div className="basis-full min-w-0 space-y-2">
    <Textarea aria-label="姿势描述" value={value} maxLength={1000} rows={3} disabled={disabled}
      placeholder="例如：正面全身，重心在左腿，右膝微弯，双手扶腰"
      onChange={event => onChange(event.currentTarget.value)} />
    <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium">
      <input type="checkbox" className="size-4 shrink-0" checked={backToFront} disabled={disabled || !hasWholeBody}
        onChange={event => onBackToFront(event.currentTarget.checked)} />
      背面补正面（保胯宽、腿部体量）
    </label>
    <p className="text-xs text-muted-foreground">{hasWholeBody
      ? '仅当整图体型基准是背面人物图时勾选。固定正面全身取景，其余动作按姿势文字；不保证精确体型。'
      : '先将背面人物图设为整图体型基准，才可勾选。'}</p>
    <p className="text-xs text-muted-foreground">可手填或采用识别结果。生图和生图前独立审核不发送姿势槽图片。</p>
    <Button type="button" variant="outline" className="min-h-11" disabled={disabled || !source || busy || !!suggestion} onClick={() => void identify()}>
      {busy ? '正在识别…' : '识别姿势'}
    </Button>
    <p className="text-xs text-muted-foreground">点击后，未命中本机缓存时仅把选中的姿势图发给 OpenAI 识图，可能产生费用。</p>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {suggestion && <div className="space-y-2 rounded-lg border p-2">
      <label className="block space-y-1 text-xs">
        <span>检查识别结果{suggestion.cached ? '（本机缓存）' : ''}</span>
        <Textarea aria-label="识别出的姿势描述" value={suggestion.description} maxLength={1000} rows={4} disabled={disabled}
          onChange={event => setSuggestion({ ...suggestion, description: event.currentTarget.value })} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11" disabled={disabled || !suggestion.description.trim()} onClick={() => {
          onChange(suggestion.description.trim())
          setSuggestion(undefined)
        }}>采用姿势</Button>
        <Button type="button" className="min-h-11" variant="ghost" onClick={() => setSuggestion(undefined)}>取消采用</Button>
      </div>
    </div>}
  </div>
}
