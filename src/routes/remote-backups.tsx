import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { PageHeader } from '@/components/common/PageHeader'
import { ZoomViewport } from '@/components/common/ZoomViewport'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { copyStudioPrompt } from '@/lib/copyStudioPrompt'
import { toast } from '@/lib/notifications'
import { readRemoteBackupStatus } from '@/lib/androidRemoteBackup'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import { androidStudio, isAndroidStudio, type RemoteBackupDetail, type RemoteBackupItem, type RemoteBackupPage, type RemoteBackupRequest } from '@/lib/androidStudio'

export const Route = createFileRoute('/remote-backups')({
  staticData: { title: '远端备份' },
  beforeLoad: () => { if (!isAndroidStudio()) throw redirect({ to: '/studio' }) },
  component: RemoteBackupsPage,
})

const request = async (input: RemoteBackupRequest) => {
  const result = await androidStudio.remoteBackupRequest(input)
  if (!result.ok) throw Error(result.message)
  return result.data
}
const messageOf = (error: unknown) => error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
  ? error.message : '无法读取备份，请重试。'

// Read only the native preview cache, and only for cards near the viewport.
function CachedBackupPreview({ binding, id, revision, refreshed }: {
  binding: string; id: string; revision?: string; refreshed: number
}) {
  const container = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [image, setImage] = useState<string>()

  useEffect(() => {
    const element = container.current
    if (!element) return
    if (typeof IntersectionObserver !== 'function') { setNear(true); return }
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '100px 0px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!near || !revision) { setImage(undefined); return }
    let active = true
    void request({ binding, operation: 'previewCached', id, resultSha256: revision }).then(result => {
      if (!active) return
      const url = (result as { dataUrl?: string } | undefined)?.dataUrl
      setImage(isAndroidLocalImage(url) ? url : undefined)
    }).catch(() => { if (active) setImage(undefined) })
    return () => { active = false }
  }, [binding, id, revision, near, refreshed])

  return <div ref={container} className="flex min-w-0 items-center justify-center">
    {near && image && <img src={image} alt="已缓存的备份预览" className="max-h-44 w-full object-contain" onError={() => setImage(undefined)} />}
  </div>
}

function RemoteBackupsPage() {
  const running = useRef(false)
  const [reload, setReload] = useState(0)
  const [binding, setBinding] = useState<string | null>()
  const [page, setPage] = useState<RemoteBackupPage>()
  const [detail, setDetail] = useState<RemoteBackupDetail>()
  const [preview, setPreview] = useState<string>()
  const [previewChanged, setPreviewChanged] = useState<{ id: string; revision?: string; count: number }>()
  const [busy, setBusy] = useState(true)
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>()

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const config = await readRemoteBackupStatus()
        if (!active) return
        const destination = config.configured ? config.binding ?? null : null
        setBinding(destination)
        if (!destination) return
        const response = await request({ binding: destination, operation: 'list' }) as RemoteBackupPage
        if (active) setPage(response)
      } catch (error) { if (active) setNotice({ text: messageOf(error), error: true }) }
      finally { if (active) setBusy(false) }
    })()
    return () => { active = false }
  }, [reload])

  const refresh = () => {
    if (busy || running.current) return
    setBusy(true)
    setNotice(undefined)
    setPage(undefined)
    setDetail(undefined)
    setPreviewChanged(undefined)
    setReload(value => value + 1)
  }
  const run = async (task: (destination: string) => Promise<void>) => {
    if (busy || running.current || !binding) return
    running.current = true
    setBusy(true)
    setNotice(undefined)
    try { await task(binding) }
    catch (error) { setNotice({ text: messageOf(error), error: true }) }
    finally { running.current = false; setBusy(false) }
  }
  const loadMore = () => {
    const cursor = page?.nextCursor
    if (!cursor) return
    void run(async destination => {
      const next = await request({ binding: destination, operation: 'list', cursor }) as RemoteBackupPage
      setPage(previous => {
        const records = new Map((previous?.items ?? []).map(item => [item.backupId, item]))
        for (const item of next.items) records.set(item.backupId, item)
        return { items: [...records.values()], nextCursor: next.nextCursor === cursor ? null : next.nextCursor }
      })
    })
  }
  const actionsFor = (row: RemoteBackupItem) => <div className="flex min-w-0 flex-col gap-2">
    <Button type="button" variant="outline" size="sm" className="h-auto min-h-11 w-full min-w-0 whitespace-normal break-words px-1.5 py-1 text-center leading-tight" disabled={busy} onClick={() => void run(async destination => {
      const result = await request({ binding: destination, operation: 'preview', id: row.backupId, resultSha256: row.result?.sha256 }) as { dataUrl?: string }
      if (!isAndroidLocalImage(result?.dataUrl)) throw Error('无法读取图片预览。')
      setPreview(result.dataUrl)
      setPreviewChanged(previous => ({ id: row.backupId, revision: row.result?.sha256, count: (previous?.count ?? 0) + 1 }))
    })}>预览图片</Button>
    <Button type="button" variant="outline" size="sm" className="h-auto min-h-11 w-full min-w-0 whitespace-normal break-words px-1.5 py-1 text-center leading-tight" disabled={busy} onClick={() => {
      if (detail?.backupId === row.backupId) setDetail(undefined)
      else void run(async destination => setDetail(await request({ binding: destination, operation: 'detail', id: row.backupId }) as RemoteBackupDetail))
    }}>{detail?.backupId === row.backupId ? '收起详情' : '查看表单与提示词'}</Button>
    <Button type="button" variant="outline" size="sm" className="h-auto min-h-11 w-full min-w-0 whitespace-normal break-words px-1.5 py-1 text-center leading-tight" disabled={busy} onClick={() => void run(async destination => {
      await request({ binding: destination, operation: 'download', id: row.backupId })
      setNotice({ text: '原图校验一致，已保存到相册。' })
    })}>原图保存到相册</Button>
  </div>

  return <>
    <PageHeader title="远端备份" description="浏览各合成台已备份的结果，不受本机 30 条历史记录限制。" actions={<>
      {binding !== null && <Button type="button" variant="outline" size="sm" className="min-h-11" disabled={busy} onClick={refresh}>刷新列表</Button>}
      <Button variant="outline" size="sm" className="min-h-11" asChild>
        <Link to="/settings" search={{ section: 'remote-backup' }}>备份设置</Link>
      </Button>
    </>} />
    <div aria-live="polite" className="text-sm">
      {busy ? (page ? '正在处理…' : '正在读取远端备份…') : notice ? <p className={notice.error ? 'text-destructive' : ''}>{notice.text}</p>
        : binding === null ? '还没有配置备份服务，请先在「备份设置」保存服务地址和 Token。'
          : page?.items.length === 0 ? '该 Token 下还没有远端备份。' : null}
    </div>
    {page && <div className="space-y-2">
      {page.items.map(row => <article key={row.backupId} className="min-w-0 space-y-2 rounded-lg border p-3 text-sm">
        <p className="break-words font-medium">{row.source === 'studio3' ? '合成台 3' : row.source === 'studio2' ? '合成台 2' : '普通合成台'} · {new Date(row.createdAt).toLocaleString()} · {row.model === 'unknown' ? '未记录模型' : row.model}</p>
        <div className="grid min-h-44 grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
          {actionsFor(row)}
          {binding && <CachedBackupPreview
            key={JSON.stringify([binding, row.backupId, row.result?.sha256])}
            binding={binding} id={row.backupId} revision={row.result?.sha256}
            refreshed={previewChanged?.id === row.backupId && previewChanged.revision === row.result?.sha256
              ? previewChanged.count : 0}
          />}
        </div>
        {detail?.backupId === row.backupId && <>
          {detail.metadata.generation?.finalPrompt && <Button type="button" variant="outline" size="sm" className="min-h-11"
            onClick={() => void copyStudioPrompt(detail.metadata.generation.finalPrompt)
              .then(() => toast.success('已复制提示词'), () => toast.error('无法写入剪贴板，可手动复制'))}>复制提示词</Button>}
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs select-text">{JSON.stringify(detail.metadata, null, 2)}</pre>
        </>}
      </article>)}
      {page.nextCursor && <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={loadMore}>加载更多备份</Button>}
    </div>}
    <Dialog open={Boolean(preview)} onOpenChange={open => { if (!open) setPreview(undefined) }}>
      <DialogContent aria-describedby={undefined} className="flex h-[85dvh] w-[96vw] max-w-none flex-col p-3 sm:max-w-5xl">
        <DialogTitle>远端图片预览</DialogTitle>
        <ZoomViewport imageUrl={preview} onDismiss={() => setPreview(undefined)} className="min-h-0 flex-1" />
      </DialogContent>
    </Dialog>
  </>
}
