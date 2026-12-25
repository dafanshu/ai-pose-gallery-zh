import { useRef, useState } from 'react'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'

/** Keep the confirmation visible during the storage transaction, and leave the row
 * intact on failure. The caller closes the dialog only after a successful commit. */
export function HistoryDeleteConfirmation({ source, unsaved, onCancel, onDelete }: {
  source: string; unsaved?: boolean; onCancel: () => void; onDelete: () => Promise<void>
}) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function confirm() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError(false)
    try { await onDelete() }
    catch { setError(true) }
    finally { pending.current = false; setBusy(false) }
  }
  return <AlertDialog open onOpenChange={open => { if (!open && !pending.current) onCancel() }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>删除这条生成记录？</AlertDialogTitle>
        <AlertDialogDescription>{unsaved
          ? '这张图尚未保存到历史。删除后无法恢复，不影响其他记录。'
          : `只删除${source}的这条本机生成记录，成果列表同步移除。不影响已独立保存的母版、角色档案、模板、相册或远端备份。`}</AlertDialogDescription>
      </AlertDialogHeader>
      {error && <p role="alert" className="text-sm text-destructive">删除失败，记录未更改。请重试。</p>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy} className="min-h-11">取消</AlertDialogCancel>
        <Button type="button" variant="destructive" className="min-h-11" disabled={busy}
          onClick={() => void confirm()}>{busy ? '正在删除…' : '确认删除'}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
}
