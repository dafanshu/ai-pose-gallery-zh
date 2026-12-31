import { useEffect, useState } from 'react'
import { AndroidImageViewer } from '@/components/studio/AndroidStudioUi'
import { AndroidCharacterReferencePreview } from '@/components/studio/AndroidCharacterVersionPicker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ARCHIVE_ANGLES, orderedArchiveViews, readCharacterArchive, readCharacterArchiveImage, type ArchiveAngle, type CharacterArchiveSheet } from '@/lib/androidCharacterArchive'
import { isAndroidLocalImage } from '@/lib/androidReferenceFavorites'
import type { CharacterAsset, CharacterVersion } from '@/lib/androidFixedCharacter'

export function AndroidCharacterArchive({ asset, version, disabled }: { asset: CharacterAsset; version: CharacterVersion; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={disabled} onClick={() => setOpen(true)}>角色档案</Button>
    {open && <ArchiveDialog key={JSON.stringify([asset.id, version.number, version.master.id])} asset={asset} version={version} close={() => setOpen(false)} />}
  </>
}

function ArchiveDialog({ asset, version, close }: { asset: CharacterAsset; version: CharacterVersion; close: () => void }) {
  const [tab, setTab] = useState<'identity' | 'views' | 'cards'>('identity')
  const [sheets, setSheets] = useState<CharacterArchiveSheet[]>()
  const [loadingError, setLoadingError] = useState(false)
  const [visible, setVisible] = useState(3)
  useEffect(() => {
    if (tab === 'identity') return
    let live = true
    void readCharacterArchive(asset, version).then(rows => { if (live) setSheets(rows) },
      () => { if (live) setLoadingError(true) })
    return () => { live = false }
  }, [asset, version, tab])
  const sections = sheets?.filter(sheet => tab === 'cards' ? Boolean(sheet.card) : sheet.views.length > 0)
  const showTab = (next: typeof tab) => { setVisible(3); setLoadingError(false); setTab(next) }

  return <Dialog open onOpenChange={next => { if (!next) close() }}>
    <DialogContent className="flex max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-3 p-3 sm:p-5">
      <DialogHeader className="shrink-0 pr-9">
        <DialogTitle>角色档案</DialogTitle>
        <DialogDescription className="break-words">{asset.name} · V{version.number}。仅在本机查看和验收，不改变生图参考。</DialogDescription>
      </DialogHeader>
      <div role="group" aria-label="档案分类" className="flex shrink-0 flex-wrap gap-2">
        <Button type="button" className="min-h-11" variant={tab === 'identity' ? 'secondary' : 'outline'} aria-pressed={tab === 'identity'} onClick={() => showTab('identity')}>身份与基准</Button>
        <Button type="button" className="min-h-11" variant={tab === 'views' ? 'secondary' : 'outline'} aria-pressed={tab === 'views'} onClick={() => showTab('views')}>全身视角</Button>
        <Button type="button" className="min-h-11" variant={tab === 'cards' ? 'secondary' : 'outline'} aria-pressed={tab === 'cards'} onClick={() => showTab('cards')}>角色卡</Button>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto">
        {tab === 'identity' ? <div className="grid grid-cols-3 gap-2">
          <AndroidCharacterReferencePreview label="造型母版" image={version.master} />
          <AndroidCharacterReferencePreview label="身份图" image={version.identity} note={version.identity.id === version.master.id ? '与母版同图' : undefined} />
          <AndroidCharacterReferencePreview label="形体基准" image={version.shape} note={!version.shape ? '未单独设置，沿用母版' : undefined} />
        </div> : <>
          <p className="text-xs text-muted-foreground">{tab === 'cards' ? '这里保留手动收录的完整角色卡，点击可看原图。' : '这里保留手动收录的三视图和单视角新图，不改变原取景。'}</p>
          {loadingError ? <p role="alert" className="text-sm text-destructive">无法读取本机档案，关闭后可重试。</p> : !sections ?
            <p role="status" className="text-sm">正在读取档案…</p> : !sections.length ?
            <p className="text-sm text-muted-foreground">{tab === 'cards' ? '还没有收录角色卡。在合成台 3 的角色卡结果上点「收录到角色档案」。' : '还没有收录视角。在合成台 3 的三视图结果上点「收录到角色档案」。'}</p> :
            sections.slice(0, visible).map(sheet => tab === 'cards'
              ? <div key={sheet.id} className="rounded-lg border p-2">
                <AndroidCharacterReferencePreview label="角色设定卡" image={sheet.card} readImage={readCharacterArchiveImage}
                  note={new Date(sheet.createdAt).toLocaleString()} />
              </div>
              : <ArchiveSheet key={sheet.id} sheet={sheet} />)}
          {sections && sections.length > visible && <Button type="button" variant="outline" onClick={() => setVisible(n => n + 3)}>加载更多</Button>}
        </>}
      </div>
    </DialogContent>
  </Dialog>
}

function ArchiveSheet({ sheet }: { sheet: CharacterArchiveSheet }) {
  const [angle, setAngle] = useState<ArchiveAngle>()
  const [loaded, setLoaded] = useState<{ id: string; url?: string }>()
  const views = orderedArchiveViews(sheet)
  const index = views.findIndex(view => view.key === angle)
  const selected = views[index]
  const image = selected?.image

  useEffect(() => {
    if (!image) return
    let current = true
    void readCharacterArchiveImage(image).then(url => {
      if (current) setLoaded({ id: image.id, url: isAndroidLocalImage(url) ? url : undefined })
    }, () => { if (current) setLoaded({ id: image.id }) })
    return () => { current = false }
  }, [image])

  const result = loaded?.id === image?.id ? loaded : undefined

  return <div className="space-y-2 rounded-lg border p-2">
    <p className="text-xs text-muted-foreground">{sheet.viewEdit ? views[0]?.label + ' · 新增图 · ' : ''}{new Date(sheet.createdAt).toLocaleString()}</p>
    <div className={sheet.viewEdit ? 'max-w-36' : 'grid grid-cols-3 gap-2'}>
      {(sheet.viewEdit ? views : ARCHIVE_ANGLES).map(({ key, label }) => <AndroidCharacterReferencePreview key={key} label={views.find(view => view.key === key)?.label ?? label}
        image={views.find(view => view.key === key)?.image} readImage={readCharacterArchiveImage}
        onPreview={() => { setLoaded(undefined); setAngle(key) }} />)}
    </div>
    {sheet.rearCorrectionSource && <div className="max-w-36 rounded border p-2"><AndroidCharacterReferencePreview label="校正前原背影" image={sheet.rearCorrectionSource} readImage={readCharacterArchiveImage} note="独立参考，不是当前校正背面" /></div>}
    {selected && <AndroidImageViewer imageUrl={result?.url ?? ''} open onOpenChange={open => { if (!open) setAngle(undefined) }}
      loadStatus={result?.url ? undefined : result ? '无法读取本机原图。' : '正在读取本机原图…'}
      albumKey={`character-archive:${selected.image.id}`} sequence={{
        index, count: views.length, label: selected.label, groupLabel: '全身视角切换',
        onStep: direction => {
          const next = views[index + direction]
          if (next) { setLoaded(undefined); setAngle(next.key) }
        },
      }} />}
  </div>
}
