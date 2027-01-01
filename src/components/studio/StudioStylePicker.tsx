import { Field } from '@/components/common/FormSection'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { STYLE_PRESETS } from '@/services/aiGenerator'

/** Same preset catalog and picker for Studio 1 and independent generation forms. */
export function StudioStylePicker({ value, onValueChange, android, disabled }: {
  value: string; onValueChange: (value: string) => void; android: boolean; disabled?: boolean
}) {
  return <Field label="画风预设">
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger aria-label="画风预设" className={android ? "min-h-11 w-full" : "w-full"}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(STYLE_PRESETS).map(([key, info]) => (
          <SelectItem key={key} value={key}>{info.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  </Field>
}
