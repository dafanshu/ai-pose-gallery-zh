import { Button } from '@/components/ui/button'
import { copyStudioPrompt } from '@/lib/copyStudioPrompt'
import { toast } from '@/lib/notifications'

export function AndroidDiagnosticCopy({ text, label = '复制错误诊断' }: { text: string; label?: string }) {
  if (!text) return null
  return <Button type="button" variant="outline" size="sm" className="min-h-11"
    onClick={() => void copyStudioPrompt(text).then(() => toast.success('已复制错误诊断'),
      () => toast.error('无法写入剪贴板'))}>{label}</Button>
}
