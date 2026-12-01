import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { androidStudio, type RemoteBackupDetail, type RemoteBackupItem, type RemoteBackupPage, type RemoteBackupRequest, type RemoteBackupStatus } from '@/lib/androidStudio'
import { discardBackupJobs, listBackupJobs, readRemoteBackupStatus, retryBlockedBackups, setRemoteBackupStatus, subscribeRemoteBackup } from '@/lib/androidRemoteBackup'

type Jobs = Awaited<ReturnType<typeof listBackupJobs>>
const messageOf = (error: unknown) => error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
  ? error.message : '无法读取备份，请重试。'

export function AndroidRemoteBackupPanel() {
  const token = useRef<HTMLInputElement>(null)
  const operation = useRef(false)
  const [config, setConfig] = useState<RemoteBackupStatus>()
  const [origin, setOrigin] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [allowHttp, setAllowHttp] = useState(false)
  const [jobs, setJobs] = useState<Jobs>([])
  const [queueError, setQueueError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<RemoteBackupItem[]>()
  const [cursor, setCursor] = useState<string | null>(null)
  const [detail, setDetail] = useState<RemoteBackupDetail>()
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()
  const [confirm, setConfirm] = useState<'clear' | 'old' | 'failed'>()

  const apply = (next: RemoteBackupStatus) => {
    setConfig(next)
    setOrigin(next.origin ?? '')
    setEnabled(next.enabled)
    setAllowHttp(next.origin?.startsWith('http://') === true)
  }
  useEffect(() => {
    let active = true
    void readRemoteBackupStatus().then(value => { if (active) apply(value) },
      reason => { if (active) setNotice({ text: messageOf(reason), error: true }) })
    const refresh = () => { void listBackupJobs().then(value => {
      if (active) { setJobs(value); setQueueError(false) }
    }, () => { if (active) setQueueError(true) }) }
    const unsubscribe = subscribeRemoteBackup(refresh)
    refresh()
    const input = token.current
    return () => { active = false; if (input) input.value = ''; unsubscribe() }
  }, [])
  const withBusy = async (task: () => Promise<void>) => {
    if (operation.current) return
    operation.current = true
    setBusy(true)
    setNotice(undefined)
    try { await task() }
    catch (error) { setNotice({ text: messageOf(error), error: true }) }
    finally { operation.current = false; setBusy(false) }
  }
  const pasteToken = () => void withBusy(async () => {
    const input = token.current
    if (!input) return
    const previous = input.value
    try {
      const { key } = await androidStudio.pasteKeyFromClipboard({ purpose: 'backup-token' })
      if (token.current === input && input.value === previous) {
        input.value = key
        setNotice({ text: '已粘贴备份 Token，点击「保存配置」后生效。' })
      }
    } catch {
      if (token.current === input) setNotice({ text: '无法读取可用的备份 Token，请复制纯文本 Token 后重试。', error: true })
    }
  })
  const clearResults = () => { setRows(undefined); setCursor(null); setDetail(undefined) }
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void withBusy(async () => {
      const next = await androidStudio.remoteBackupConfigure({ origin, enabled, allowPlainHttp: allowHttp, token: token.current?.value ?? '' })
      if (token.current) token.current.value = ''
      const changed = next.binding !== config?.binding
      apply(next)
      setRemoteBackupStatus(next)
      if (changed) clearResults()
      setNotice({ text: next.enabled ? '已保存。之后生成的结果会进入备份队列。' : '已保存。自动备份已暂停，待上传记录仍保留。' })
    })
  }
  const remote = async (input: RemoteBackupRequest) => {
    const result = await androidStudio.remoteBackupRequest(input)
    if (!result.ok) throw Error(result.message)
    return result.data
  }
  const load = (more = false) => void withBusy(async () => {
    if (!config?.binding) return
    const response = await remote({ binding: config.binding, operation: 'list', ...(more && cursor ? { cursor } : {}) }) as RemoteBackupPage
    setRows(old => more ? [...(old ?? []), ...response.items.filter(item => !old?.some(previous => previous.backupId === item.backupId))] : response.items)
    setCursor(more && response.nextCursor === cursor ? null : response.nextCursor)
    setDetail(undefined)
    if (!more) setNotice({ text: '已连接备份服务，读取列表成功。' })
  })
  const openRecord = (id: string) => void withBusy(async () => {
    if (!config?.binding) return
    setDetail(await remote({ binding: config.binding, operation: 'detail', id }) as RemoteBackupDetail)
  })
  const download = (id: string) => void withBusy(async () => {
    if (!config?.binding) return
    await remote({ binding: config.binding, operation: 'download', id })
    setNotice({ text: '原图校验一致，已保存到相册。' })
  })
  const confirmAction = () => void withBusy(async () => {
    if (confirm === 'clear') {
      const next = await androidStudio.remoteBackupClear()
      if (token.current) token.current.value = ''
      apply(next)
      setRemoteBackupStatus(next)
      clearResults()
      setNotice({ text: '已清除本机备份地址和 Token。远端历史不变。' })
    } else if (confirm) {
      await discardBackupJobs(config?.binding, confirm === 'old')
      setNotice({ text: '已移除所选本机待上传副本。本机历史和远端备份均未删除。' })
    }
    setConfirm(undefined)
  })
  const current = jobs.filter(job => job.binding === config?.binding)
  const blocked = current.filter(job => job.blocked)
  const pending = current.filter(job => !job.blocked)
  const unmatched = jobs.length - current.length
  const problem = current.find(job => job.problem)?.problem

  return <div className="space-y-3">
    <p className="text-xs text-muted-foreground">开启后，两个合成台之后的正式生图结果会将原图、表单快照和最终提示词上传到你设置的服务。不补传旧历史，不上传参考原图或生图密钥。请勿在提示词和备注中填写密钥。</p>
    <form className="space-y-3" onSubmit={save} autoComplete="off">
      <label className="grid gap-1 text-sm">协议、IP／域名和端口
        <Input className="min-h-11" type="text" maxLength={350} value={origin} onChange={event => setOrigin(event.currentTarget.value)} placeholder="http://192.168.1.10:8080" disabled={busy} autoCapitalize="none" spellCheck={false} required />
      </label>
      <div className="grid gap-1 text-sm">
        <label htmlFor="android-remote-backup-token">备份 Token</label>
        <div className="flex gap-2">
          <Input id="android-remote-backup-token" ref={token} type="text" inputMode="text" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} maxLength={1024} disabled={busy}
            className="min-h-11 font-mono [-webkit-text-security:disc]" placeholder={config?.configured ? '同一地址留空可保留已保存的 Token' : '不是生图 API Key'} />
          <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={busy} onClick={pasteToken}>粘贴</Button>
        </div>
      </div>
      <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={allowHttp} onChange={event => setAllowHttp(event.currentTarget.checked)} disabled={busy} /> 允许 HTTP 明文连接</label>
      {allowHttp && <p className="text-xs text-destructive">HTTP 不加密 Token、提示词或原图。公网传输可被旁路读取；建议通过可信网络或 VPN 使用。</p>}
      <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.currentTarget.checked)} disabled={busy} /> 自动备份新生成的图片</label>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" type="submit" disabled={busy}>保存配置</Button>
        <Button className="min-h-11" type="button" variant="outline" disabled={busy || !config?.configured} onClick={() => load()}>测试连接／查看远程历史</Button>
        <Button className="min-h-11" type="button" variant="ghost" disabled={busy} onClick={() => setConfirm('clear')}>清除本机配置</Button>
      </div>
    </form>
    {config?.origin && <p className="break-all text-xs text-muted-foreground">已保存：{config.origin}（{config.enabled ? '启用' : '暂停'}）</p>}
    {confirm && <div className="space-y-2 rounded-md border p-2 text-sm">
      <p>{confirm === 'clear' ? '清除服务地址和 Token，并暂停自动备份？已有远端记录不变，旧队列不会跟随新配置上传。'
        : '永久移除这些本机待上传副本？已淘汰且未上传的本地历史可能无法找回。'}</p>
      <div className="flex gap-2"><Button type="button" variant="destructive" disabled={busy} onClick={confirmAction}>确认</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirm(undefined)}>取消</Button></div>
    </div>}
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div>{queueError ? '无法读取本机备份队列' : `待上传 ${pending.length} · 需处理 ${blocked.length}${unmatched ? ` · 旧配置 ${unmatched}` : ''}`}</div>
      <p className="text-xs text-muted-foreground">上传失败不影响生图。App 打开时会重试临时错误。更换地址或 Token 后，旧配置的队列不会发送给新配置。</p>
      {problem && <p className="text-xs text-destructive">{problem}</p>}
      {(blocked.length > 0 || unmatched > 0) && <div className="flex flex-wrap gap-2">
        {blocked.length > 0 && <>
          <Button type="button" variant="outline" size="sm" disabled={busy || !config?.enabled}
            onClick={() => void withBusy(async () => { await retryBlockedBackups(); setNotice({ text: '已重新检查待上传队列。' }) })}>重试失败项</Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm('failed')}>移除失败项副本</Button>
        </>}
        {unmatched > 0 && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm('old')}>移除旧配置队列副本</Button>}
      </div>}
    </div>
    <div aria-live="polite" className="text-sm">
      {busy ? '正在处理…' : notice && <p className={notice.error ? 'text-destructive' : ''}>{notice.text}</p>}
    </div>
    {rows && <div className="space-y-2">
      <h3 className="text-sm font-semibold">远程历史</h3>
      <p className="text-xs text-muted-foreground">不受本机 30 条限制。表单只供查看与复制，不会自动覆盖当前草稿。</p>
      {!rows.length && <p className="text-sm">该 Token 下还没有远程备份。</p>}
      {rows.map(row => <div key={row.backupId} className="space-y-1 rounded-md border p-2 text-sm">
        <p className="break-words">{row.source === 'studio2' ? '合成台 2' : '普通合成台'} · {new Date(row.createdAt).toLocaleString()} · {row.model}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => detail?.backupId === row.backupId ? setDetail(undefined) : openRecord(row.backupId)}>
            {detail?.backupId === row.backupId ? '收起详情' : '查看表单与提示词'}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => download(row.backupId)}>原图保存到相册</Button>
        </div>
        {detail?.backupId === row.backupId && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs select-text">{JSON.stringify(detail.metadata, null, 2)}</pre>}
      </div>)}
      {cursor && <Button type="button" variant="outline" disabled={busy} onClick={() => load(true)}>加载更多备份</Button>}
    </div>}
  </div>
}
