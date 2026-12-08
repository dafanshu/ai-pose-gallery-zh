import { useId, useState } from 'react'
import { CheckIcon, ChevronDownIcon, SlidersHorizontalIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/lib/notifications'
import { cn } from '@/lib/utils'
import {
  FACE_TEMPLATE_GROUPS, FACE_TEMPLATE_PRESETS, faceTemplateRows, type FaceTemplate,
} from '@/lib/androidFaceTemplate'

const choiceStyle = 'min-w-0 min-h-11 h-auto px-1.5 py-2 rounded-md whitespace-normal text-center text-xs leading-tight [overflow-wrap:anywhere] focus-visible:z-10'

export function AndroidFaceTemplates({ applied, portraitSelected, needsReference, disabled, onApply }: {
  applied: FaceTemplate | null
  portraitSelected: boolean
  needsReference: boolean
  disabled: boolean
  onApply: (face: FaceTemplate | null) => void
}) {
  const name = useId()
  const [pending, setPending] = useState<FaceTemplate>(applied ?? FACE_TEMPLATE_PRESETS[0].selection)
  const [groupIndex, setGroupIndex] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const matchesPreset = FACE_TEMPLATE_PRESETS.some(preset => preset.selection.every((pick, index) => pick === pending[index]))
  const unchanged = Boolean(applied && applied.every((pick, index) => pick === pending[index]))
  const appliedLabel = portraitSelected ? '已暂停' : open && !unchanged ? '待应用' : '已应用'
  return <details open={open} onToggle={event => setOpen(event.currentTarget.open)} className="group/face min-w-0 rounded-xl border bg-card text-card-foreground">
    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
      <SlidersHorizontalIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 text-sm font-semibold">选脸模板{applied && <span className="sr-only"> · {appliedLabel}</span>}</span>
      {applied && <span aria-hidden="true" className={cn('flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] leading-none',
        appliedLabel !== '已应用' ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary')}>
        {appliedLabel === '已应用' && <CheckIcon className="size-3" />}{appliedLabel}
      </span>}
      <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform group-open/face:rotate-180" />
    </summary>
    {portraitSelected
      ? <p className="border-t px-3 py-3 text-xs leading-relaxed text-muted-foreground">已选人像参考，脸型和五官以人像图为准。移除人像参考后可使用模板。</p>
      : <div className="space-y-4 border-t px-3 py-3">
        {needsReference && <p className="rounded-md bg-muted/60 px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">模板只准备文字；生成前还需要至少一张可发送的参考图，例如姿势图。</p>}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <p id={`${name}-base`} className="font-semibold">基础脸</p>
            {!matchesPreset && <span className="text-muted-foreground">混搭</span>}
          </div>
          <div className="grid auto-rows-fr grid-cols-2 gap-1.5 rounded-lg bg-muted/60 p-1" role="group" aria-labelledby={`${name}-base`}>
            {FACE_TEMPLATE_PRESETS.map(preset => {
              const selected = preset.selection.every((pick, index) => pick === pending[index])
              return <Button key={preset.label} type="button" variant="ghost" aria-pressed={selected} disabled={disabled}
                className={cn(choiceStyle, selected
                  ? 'bg-background font-semibold text-foreground shadow-sm ring-1 ring-border hover:bg-background'
                  : 'text-muted-foreground hover:text-foreground')}
                onClick={() => setPending(preset.selection)}>
                {preset.label}
              </Button>
            })}
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-xs font-semibold">分组微调</p>
          <div className="divide-y rounded-lg border">
            {FACE_TEMPLATE_GROUPS.map((group, index) => {
              const expanded = groupIndex === index
              return <div key={group.id}>
                <button type="button" aria-expanded={expanded} aria-controls={`${name}-${group.id}`} disabled={disabled}
                  className="grid min-h-11 w-full grid-cols-[4.75em_minmax(0,1fr)_auto] items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => setGroupIndex(expanded ? null : index)}>
                  <span className="font-medium">{group.label}</span>
                  <span className="break-words text-right text-muted-foreground">{group.options[pending[index]].label}</span>
                  <ChevronDownIcon aria-hidden="true" className={cn('size-3.5 text-muted-foreground transition-transform', expanded && 'rotate-180')} />
                </button>
                <div id={`${name}-${group.id}`} hidden={!expanded} className={expanded
                    ? cn('grid auto-rows-fr gap-1.5 px-2.5 pb-2.5', group.options.length === 4 ? 'grid-cols-2' : 'grid-cols-3')
                    : 'hidden'}>
                  {group.options.map((option, pick) => <Button key={option.label} type="button" variant="outline"
                    aria-pressed={pick === pending[index]} disabled={disabled} className={cn(choiceStyle, 'shadow-none',
                      pick === pending[index] && 'border-primary/40 bg-primary/10 font-semibold text-primary hover:bg-primary/15')}
                    onClick={() => {
                      const next: [number, number, number] = [...pending]
                      next[index] = pick
                      setPending(next)
                    }}><span className="min-w-0 text-balance">{option.label}</span></Button>)}
                </div>
              </div>
            })}
          </div>
        </div>
        <div className="space-y-2 rounded-lg bg-muted/55 px-2.5 py-2.5 text-xs leading-relaxed" aria-label="模板文字预览" role="region">
          <p className="font-semibold">将写入提示词</p>
          <dl className="space-y-1.5">
            {faceTemplateRows(pending).map((row, index) => <div key={row.id} className="grid grid-cols-[4.5em_minmax(0,1fr)] gap-1.5">
              <dt className="font-medium">{row.groupLabel}</dt>
              <dd className="break-words text-muted-foreground">{row.phrase}{applied && applied[index] !== pending[index]
                && <span className="ml-1 whitespace-nowrap font-medium text-primary">已调整</span>}</dd>
            </div>)}
          </dl>
        </div>
      </div>}
    {open && (!portraitSelected || applied) && <div className="flex items-center justify-end gap-2 border-t px-3 py-2.5">
      {applied && <Button type="button" size="sm" variant="ghost" className="min-h-11 text-muted-foreground"
        disabled={disabled} onClick={() => { setOpen(false); onApply(null) }}>移除模板</Button>}
      {!portraitSelected && <Button type="button" size="sm" className="min-h-11 px-4" disabled={disabled || unchanged}
        onClick={() => { setOpen(false); onApply(pending); toast.success('已应用选脸模板') }}>应用到草稿</Button>}
    </div>}
  </details>
}
