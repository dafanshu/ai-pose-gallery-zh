import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { backupHistoryNow, hasConfirmedBackupMark, readRemoteBackupStatus, subscribeConfirmedBackupMarks } from '@/lib/androidRemoteBackup'
import { toast } from '@/lib/notifications'
import { historyBackupId, type BackupMetadata, type BackupSource } from '@/lib/remoteBackupMetadata'

const notBackedUp = () => false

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
  const [resolved, setResolved] = useState<{ source: BackupSource; id: string; backupId: string }>()
  const backupId = resolved?.source === source && resolved.id === id ? resolved.backupId : undefined
  const backedUp = useSyncExternalStore(subscribeConfirmedBackupMarks, () => hasConfirmedBackupMark(backupId), notBackedUp)
  useEffect(() => {
    let active = true
    void readRemoteBackupStatus().catch(() => {})
    void historyBackupId(source, id).then(backupId => {
      if (active) setResolved({ source, id, backupId })
    }, () => { /* The button still reports errors on manual backup. */ })
    return () => { active = false }
  }, [source, id])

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
    title={backedUp ? '当前备份服务曾确认保存。再次点击会覆盖同一条远端记录。' : '备份这条记录；重复备份时覆盖同一条远端记录。'}
    onClick={() => void backup()}>
    {busy ? '正在备份…' : backedUp ? '已备份 · 再次备份' : '备份到远端'}
  </Button>
}
