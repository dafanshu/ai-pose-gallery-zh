import { androidStudio, type RemoteBackupStatus } from './androidStudio'
import { idbDeleteMany, idbListPrefix, idbRead, idbWrite } from './idbStorage'
import type { BackupMetadata } from './remoteBackupMetadata'

const PREFIX = 'android_remote_backup_v1:job:'
const imageKey = (id: string) => 'android_remote_backup_v1:image:' + id
const jobKey = (id: string) => PREFIX + id
type QueueJob = {
  id: string; binding: string; metadata: BackupMetadata; attempts: number; nextAttempt: number
  blocked?: boolean; problem?: string
}
let status: RemoteBackupStatus | undefined
let loaded: Promise<RemoteBackupStatus> | undefined
let running: Promise<void> | undefined
const listeners = new Set<() => void>()
const changed = () => listeners.forEach(callback => callback())
export function subscribeRemoteBackup(callback: () => void) {
  listeners.add(callback)
  return () => { listeners.delete(callback) }
}

export function setRemoteBackupStatus(next: RemoteBackupStatus) {
  status = next
  changed()
  void runRemoteBackups().catch(() => {})
}
export async function readRemoteBackupStatus() {
  if (status) return status
  if (!loaded) {
    loaded = androidStudio.remoteBackupStatus().then(value => (status ??= value)).finally(() => { loaded = undefined })
  }
  return loaded
}

export async function remoteBackupEntries(build: (version: number | null) => Promise<BackupMetadata>, image: string): Promise<[string, unknown][]> {
  const config = await readRemoteBackupStatus()
  if (!config.enabled || !config.binding) return []
  if (!/^data:image\/(?:png|jpeg);base64,/.test(image)) throw Error('备份原图格式不受支持')
  const metadata = await build(Number.isSafeInteger(config.appVersionCode) ? config.appVersionCode : null)
  const job: QueueJob = { id: metadata.historyId, binding: config.binding, metadata, attempts: 0, nextAttempt: 0 }
  return [[jobKey(job.id), job], [imageKey(job.id), image]]
}
export const listBackupJobs = () => idbListPrefix<QueueJob>(PREFIX)
function removeBackupJob(job: QueueJob) {
  return idbDeleteMany([jobKey(job.id), imageKey(job.id)])
}
export async function discardBackupJobs(binding: string | undefined, onlyUnmatched: boolean) {
  if (running) await running
  const jobs = (await listBackupJobs()).filter(job => onlyUnmatched ? job.binding !== binding : job.binding === binding && job.blocked)
  await idbDeleteMany(jobs.flatMap(job => [jobKey(job.id), imageKey(job.id)]))
  changed()
}
export async function retryBlockedBackups() {
  if (running) await running
  const { binding } = await readRemoteBackupStatus()
  for (const job of await listBackupJobs()) if (job.binding === binding && job.blocked) {
    await idbWrite(jobKey(job.id), { ...job, blocked: false, attempts: 0, nextAttempt: 0, problem: undefined })
  }
  changed()
  return runRemoteBackups()
}
export function backgroundRetryAt(attempts: number, serverTime: number | undefined, now: number) {
  return Math.max(now + Math.min(15 * 60_000, 15_000 * (2 ** Math.min(attempts - 1, 6))), serverTime || 0)
}
export function runRemoteBackups(): Promise<void> {
  if (!status?.enabled || !status.binding) return Promise.resolve()
  if (running) return running
  const binding = status.binding
  running = (async () => {
    const jobs = (await listBackupJobs()).filter(job => !job.blocked && job.binding === binding)
      .sort((a, b) => a.metadata.createdAt.localeCompare(b.metadata.createdAt))
    if (jobs.some(job => job.nextAttempt > Date.now())) return
    for (const job of jobs) {
      if (!status?.enabled || status.binding !== binding) break
      const image = await idbRead<string>(imageKey(job.id))
      if (!image) {
        await idbWrite(jobKey(job.id), { ...job, blocked: true, problem: '待上传原图已无法读取' })
        changed()
        continue
      }
      let response: Awaited<ReturnType<typeof androidStudio.remoteBackupRequest>>
      try { response = await androidStudio.remoteBackupRequest({ operation: 'upload', binding, id: job.id, metadata: job.metadata, image }) }
      catch { response = { ok: false, code: 'BACKUP_LOCAL', message: '本机无法调用备份组件' } }
      if (response.ok) {
        await removeBackupJob(job)
        changed()
        continue
      }
      if (response.code === 'BACKUP_PAUSED') break
      const retry = response.code === 'BACKUP_RETRY'
      await idbWrite(jobKey(job.id), { ...job, attempts: job.attempts + 1, blocked: !retry,
        problem: response.message, nextAttempt: retry ? backgroundRetryAt(job.attempts + 1, response.retryAt, Date.now()) : 0 })
      changed()
      // Rate limits and authentication errors usually affect every upload.
      if (retry || ['BACKUP_HTTP_401', 'BACKUP_HTTP_403', 'BACKUP_TLS', 'BACKUP_FORMAT'].includes(response.code)) break
    }
  })().finally(() => { running = undefined })
  return running
}

export function startRemoteBackupWorker() {
  const tick = () => {
    if (document.visibilityState === 'visible' && navigator.onLine !== false) {
      void readRemoteBackupStatus().then(runRemoteBackups).catch(() => {})
    }
  }
  const timer = window.setInterval(tick, 15_000)
  window.addEventListener('online', tick)
  document.addEventListener('visibilitychange', tick)
  tick()
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('online', tick)
    document.removeEventListener('visibilitychange', tick)
  }
}
export function wakeRemoteBackups() {
  changed()
  if (navigator.onLine !== false) void runRemoteBackups().catch(() => {})
}
