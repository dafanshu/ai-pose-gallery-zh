import { useEffect, useState } from 'react'
import { AndroidCharacterReferencePreview } from '@/components/studio/AndroidCharacterVersionPicker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ARCHIVE_ANGLES, readCharacterArchive, readCharacterArchiveImage, type CharacterArchiveSheet } from '@/lib/androidCharacterArchive'
import type { CharacterAsset, CharacterVersion } from '@/lib/androidFixedCharacter'

export function AndroidCharacterArchive({ asset, version, disabled }: { asset: CharacterAsset; version: CharacterVersion; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={disabled} onClick={() => setOpen(true)}>角色档案</Button>
    {open && <ArchiveDialog key={JSON.stringify([asset.id, version.number, version.master.id])} asset={asset} version={version} close={() => setOpen(false)} />}
  </>
}

function ArchiveDialog({ asset, version, close }: { asset: CharacterAsset; version: CharacterVersion; close: () => void }) {
  const [tab, setTab] = useState<'identity' | 'views'>('identity')
  const [sheets, setSheets] = useState<CharacterArchiveSheet[]>()
  const [loadingError, setLoadingError] = useState(false)
  const [visible, setVisible] = useState(3)
  useEffect(() => {
    if (tab !== 'views') return
    let live = true
    void readCharacterArchive(asset, version).then(rows => { if (live) setSheets(rows) },
      () => { if (live) setLoadingError(true) })
    return () => { live = false }
  }, [asset, version, tab])

  return <Dialog open onOpenChange={next => { if (!next) close() }}>
    <DialogContent className="flex max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-3 p-3 sm:p-5">
      <DialogHeader className="shrink-0 pr-9">
        <DialogTitle>角色档案</DialogTitle>
        <DialogDescription className="break-words">{asset.name} · V{version.number}。仅在本机查看和验收，不改变生图参考。</DialogDescription>
      </DialogHeader>
      <div role="group" aria-label="档案分类" className="flex shrink-0 flex-wrap gap-2">
        <Button type="button" className="min-h-11" variant={tab === 'identity' ? 'secondary' : 'outline'} aria-pressed={tab === 'identity'} onClick={() => setTab('identity')}>身份与基准</Button>
        <Button type="button" className="min-h-11" variant={tab === 'views' ? 'secondary' : 'outline'} aria-pressed={tab === 'views'} onClick={() => setTab('views')}>全身视角</Button>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto">
        {tab === 'identity' ? <div className="grid grid-cols-3 gap-2">
          <AndroidCharacterReferencePreview label="造型母版" image={version.master} />
          <AndroidCharacterReferencePreview label="身份图" image={version.identity} note={version.identity.id === version.master.id ? '与母版同图' : undefined} />
          <AndroidCharacterReferencePreview label="形体基准" image={version.shape} note={!version.shape ? '未单独设置，沿用母版' : undefined} />
        </div> : <>
          <p className="text-xs text-muted-foreground">这里只显示手动确认收录的三视图，保留当时取景；半身母版不会补成全身。</p>
          {loadingError ? <p role="alert" className="text-sm text-destructive">无法读取本机档案，关闭后可重试。</p> : !sheets ?
            <p role="status" className="text-sm">正在读取档案…</p> : !sheets.length ?
            <p className="text-sm text-muted-foreground">还没有收录视角。在合成台 3 的三视图结果上点「收录到角色档案」。</p> :
            sheets.slice(0, visible).map(sheet => <div key={sheet.id} className="space-y-2 rounded-lg border p-2">
              <p className="text-xs text-muted-foreground">{new Date(sheet.createdAt).toLocaleString()}</p>
              <div className="grid grid-cols-3 gap-2">
                {ARCHIVE_ANGLES.map(({ key, label }) => <AndroidCharacterReferencePreview key={key} label={label}
                  image={sheet.views.find(view => view.angle === key)} readImage={readCharacterArchiveImage} />)}
              </div>
            </div>)}
          {sheets && sheets.length > visible && <Button type="button" variant="outline" onClick={() => setVisible(n => n + 3)}>加载更多</Button>}
        </>}
      </div>
    </DialogContent>
  </Dialog>
}
