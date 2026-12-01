import { createAndroidAlbumMarks } from './androidAlbumMarks'
import { androidStudio, type RemoteBackupStatus } from './androidStudio'
import { idbDeleteMany, idbListPrefix, idbRead, idbWrite } from './idbStorage'
import { historyBackupId, type BackupMetadata, type BackupSource } from './remoteBackupMetadata'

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
let manualActive = false
const visibleOnline = () => document.visibilityState === 'visible' && navigator.onLine !== false
const listeners = new Set<() => void>()
const changed = () => listeners.forEach(callback => callback())
export function subscribeRemoteBackup(callback: () => void) {
  listeners.add(callback)
  return () => { listeners.delete(callback) }
}

// Keep the existing key so prior manual confirmations survive the upgrade.
const confirmedBackupMarks = createAndroidAlbumMarks(() => window.localStorage, 'android-personal:manual-backup-marks:v1')
const markKey = (binding: string, backupId: string) => JSON.stringify([binding, backupId])
export function hasConfirmedBackupMark(backupId?: string) {
  return Boolean(status?.configured && status.binding && backupId && confirmedBackupMarks.has(markKey(status.binding, backupId)))
}
export function subscribeConfirmedBackupMarks(callback: () => void) {
  const stopConfig = subscribeRemoteBackup(callback)
  const stopMarks = confirmedBackupMarks.subscribe(callback)
  return () => { stopConfig(); stopMarks() }
}

export function setRemoteBackupStatus(next: RemoteBackupStatus) {
  status = next
  changed()
  void runRemoteBackups().catch(() => {})
}
export async function readRemoteBackupStatus() {
  if (status) return status
  if (!loaded) {
    loaded = androidStudio.remoteBackupStatus().then(value => {
      if (!status) {
        status = value
        changed()
      }
      return status
    }).finally(() => { loaded = undefined })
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
export async function backupHistoryNow(
  source: BackupSource, localId: string, readOriginal: () => Promise<string>,
  build: (version: number | null) => Promise<BackupMetadata>,
) {
  if (manualActive) throw Error('已有一条手动备份在进行，请稍后再试。')
  manualActive = true
  try {
    const config = await readRemoteBackupStatus()
    if (!config.configured || !config.binding) throw Error('请先到「设置 → 远程结果备份」保存服务地址和 Token。')
    if (running) await running.catch(() => {})
    const id = await historyBackupId(source, localId)
    const [image, queued] = await Promise.all([
      readOriginal(), idbRead<QueueJob>(jobKey(id)).catch(() => undefined),
    ])
    if (!/^data:image\/(?:png|jpeg);base64,/.test(image)) throw Error('本机没有可备份的 PNG 或 JPEG 原图。')
    const matching = queued?.binding === config.binding ? queued : undefined
    const metadata = { ...await build(matching?.metadata.appVersionCode ?? null), historyId: id }
    if (status?.binding !== config.binding) throw Error('备份配置已变更，请重新点击备份。')
    const reply = await androidStudio.remoteBackupRequest({ operation: 'uploadManual', binding: config.binding, id, metadata, image })
    if (!reply.ok) {
      if (reply.code === 'BACKUP_HTTP_409') throw Error('远端返回 409，未覆盖。请确认服务支持手动覆盖更新。')
      throw Error(reply.message)
    }
    confirmedBackupMarks.mark(markKey(config.binding, id))
    // A successful manual update supersedes any pending automatic copy for
    // this same destination; never remove a different destination's copy.
    if (matching) await removeBackupJob(matching).catch(() => {})
  } finally {
    manualActive = false
    wakeRemoteBackups()
  }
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
  if (manualActive || !visibleOnline() || !status?.enabled || !status.binding) return Promise.resolve()
  if (running) return running
  const binding = status.binding
  running = (async () => {
    const jobs = (await listBackupJobs()).filter(job => !job.blocked && job.binding === binding)
      .sort((a, b) => a.metadata.createdAt.localeCompare(b.metadata.createdAt))
    if (jobs.some(job => job.nextAttempt > Date.now())) return
    for (const job of jobs) {
      if (manualActive || !visibleOnline() || !status?.enabled || status.binding !== binding) break
      const image = await idbRead<string>(imageKey(job.id))
      if (manualActive || !visibleOnline() || !status?.enabled || status.binding !== binding) break
      if (!image) {
        await idbWrite(jobKey(job.id), { ...job, blocked: true, problem: '待上传原图已无法读取' })
        changed()
        continue
      }
      let response: Awaited<ReturnType<typeof androidStudio.remoteBackupRequest>>
      try { response = await androidStudio.remoteBackupRequest({ operation: 'upload', binding, id: job.id, metadata: job.metadata, image }) }
      catch { response = { ok: false, code: 'BACKUP_LOCAL', message: '本机无法调用备份组件' } }
      if (response.ok) {
        confirmedBackupMarks.mark(markKey(binding, job.id))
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
