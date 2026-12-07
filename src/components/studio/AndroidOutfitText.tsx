import { useEffect, useRef, useState } from 'react'
import { androidStudio, describeOutfitStyle, OUTFIT_STYLE_LABELS, type OutfitStyleFields } from '@/lib/androidStudio'
import { stageStudio2Image } from '@/lib/androidFixedCharacter'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

/** Same image preparation and native outfit cache as Studio 2, without saving another image. */
async function extract(source: string, cachedOnly: boolean) {
  const { value } = await stageStudio2Image(source)
  return androidStudio.extractOutfitStyle({ image: value, cachedOnly })
}

export function AndroidOutfitText({ source, value, disabled, onChange }: {
  source: string; value: string; disabled: boolean; onChange: (value: string) => void
}) {
  const [suggestion, setSuggestion] = useState<{ fields: OutfitStyleFields; cached: boolean }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const manuallyRequested = useRef(false)
  useEffect(() => {
    active.current = true
    let current = true
    if (source) void extract(source, true).then(result => {
      if (current && !manuallyRequested.current && result?.fields && describeOutfitStyle(result.fields)) {
        setSuggestion({ fields: result.fields, cached: result.cached })
      }
    }).catch(() => { /* Cache check is local and never falls back to a model. */ })
    return () => { current = false; active.current = false }
  }, [source])
  const request = async () => {
    if (!source || busy) return
    manuallyRequested.current = true
    setBusy(true)
    setError('')
    try {
      const result = await extract(source, false)
      if (!result?.fields || !describeOutfitStyle(result.fields)) throw new Error('没有识别到可确认的服饰细节。')
      if (active.current) setSuggestion({ fields: result.fields, cached: result.cached })
    } catch (cause) {
      if (active.current) setError(cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string'
        ? cause.message : '自动提取失败，原说明未改动。')
    } finally {
      if (active.current) setBusy(false)
    }
  }
  const description = suggestion ? describeOutfitStyle(suggestion.fields) : ''
  return <div className="basis-full min-w-0 space-y-2">
    <Textarea aria-label="款式描述" value={value} maxLength={1000} rows={3} disabled={disabled}
      placeholder="例如：高腰水洗蓝直筒牛仔裤，浅色明线，裤脚不卷边"
      onChange={event => onChange(event.currentTarget.value)} />
    <p className="text-xs text-muted-foreground">可手填或采用识别结果。生成只发送确认后的文字，不发送服饰槽图片。</p>
    <Button type="button" variant="outline" className="min-h-11" disabled={disabled || !source || busy || !!suggestion} onClick={() => void request()}>
      {busy ? '正在提取…' : '自动提取款式'}
    </Button>
    <p className="text-xs text-muted-foreground">复用合成台 2 的本机缓存。只有主动点击且未命中缓存，才会把服饰图发给 OpenAI 识图，可能产生费用。</p>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {suggestion && <div className="space-y-2 rounded-lg border p-2">
      <p className="text-sm font-medium">检查识别结果{suggestion.cached ? '（本机缓存）' : ''}</p>
      {(Object.keys(OUTFIT_STYLE_LABELS) as Array<keyof OutfitStyleFields>).map(part => <label key={part} className="block space-y-1 text-xs">
        <span>{OUTFIT_STYLE_LABELS[part]}</span>
        <Textarea aria-label={OUTFIT_STYLE_LABELS[part]} maxLength={180} value={suggestion.fields[part] ?? ''} disabled={disabled}
          onChange={event => setSuggestion({ ...suggestion, fields: { ...suggestion.fields, [part]: event.currentTarget.value } })} />
      </label>)}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="min-h-11" disabled={disabled || !description} onClick={() => {
          onChange(description)
          setSuggestion(undefined)
        }}>采用款式</Button>
        <Button type="button" className="min-h-11" variant="ghost" onClick={() => setSuggestion(undefined)}>取消采用</Button>
      </div>
      {value && <p className="text-xs text-muted-foreground">采用后会替换当前款式描述。</p>}
    </div>}
  </div>
}
