import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { backupHistoryNow } from '@/lib/androidRemoteBackup'
import { toast } from '@/lib/notifications'
import type { BackupMetadata, BackupSource } from '@/lib/remoteBackupMetadata'

export function AndroidHistoryBackupButton({ source, id, readOriginal, build, disabled, className }: {
  source: BackupSource
  id: string
  readOriginal: () => Promise<string>
  build: (version: number | null) => Promise<BackupMetadata>
  disabled?: boolean
  className?: string
}) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const backup = async () => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    try {
      await backupHistoryNow(source, id, readOriginal, build)
      toast.success('远端已确认保存，可再次备份这条记录。')
    } catch (error) {
      const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message : '备份未完成，请稍后手动重试。'
      toast.error(message)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return <Button type="button" variant="outline" className={className} disabled={disabled || busy} aria-busy={busy}
    title="备份这条记录；已备份时覆盖同一远端记录" onClick={() => void backup()}>
    {busy ? '正在备份…' : '备份到远端'}
  </Button>
}
