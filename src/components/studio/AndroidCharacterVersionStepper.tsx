import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function AndroidCharacterVersionStepper({ versions, current, disabled, onChange }: {
  versions: readonly { number: number }[]
  current: number
  disabled: boolean
  onChange: (version: number) => void
}) {
  const ordered = versions.map(row => row.number).sort((a, b) => a - b)
  const index = ordered.indexOf(current)
  if (ordered.length < 2 || index < 0) return null
  const previous = ordered[index - 1]
  const next = ordered[index + 1]
  return <div className="flex shrink-0 items-center gap-1" role="group" aria-label="切换当前母版版本">
    <Button type="button" variant="outline" size="icon" className="size-11 shrink-0"
      aria-label="上一版" disabled={disabled || previous === undefined}
      onClick={() => { if (!disabled && previous !== undefined) onChange(previous) }}>
      <ChevronLeftIcon aria-hidden="true" />
    </Button>
    <span className="min-w-8 text-center text-sm font-medium tabular-nums" aria-live="polite">V{current}</span>
    <Button type="button" variant="outline" size="icon" className="size-11 shrink-0"
      aria-label="下一版" disabled={disabled || next === undefined}
      onClick={() => { if (!disabled && next !== undefined) onChange(next) }}>
      <ChevronRightIcon aria-hidden="true" />
    </Button>
  </div>
}
