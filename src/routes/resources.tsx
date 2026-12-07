import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { PersonStandingIcon, ShirtIcon, UserRoundIcon } from 'lucide-react'
import { AndroidGalleryDialog } from '@/components/studio/AndroidGalleryDialog'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ZoomViewport } from '@/components/common/ZoomViewport'
import { isAndroidStudio } from '@/lib/androidStudio'
import type { AndroidGalleryItem } from '@/lib/androidGallery'
import type { ReferenceSlot } from '@/lib/randomRecipe'

const groups = [
  { slot: 'portrait', name: '人物', icon: UserRoundIcon, details: '身份照、人像参考与自制人物素材' },
  { slot: 'costume', name: '服饰', icon: ShirtIcon, details: '服装款式和配饰参考' },
  { slot: 'pose', name: '姿势', icon: PersonStandingIcon, details: '站姿、动作和镜头视角参考' },
] as const
export const Route = createFileRoute('/resources')({
  staticData: { title: '资源库' },
  component: () => isAndroidStudio() ? <ResourceLibrary /> : <Link to="/">返回图库</Link>,
})

function ResourceLibrary() {
  const [slot, setSlot] = useState<ReferenceSlot | null>(null)
  const [preview, setPreview] = useState<AndroidGalleryItem>()
  return <>
    <header>
      <h1 className="text-xl font-semibold">资源库</h1>
      <p className="mt-1 text-sm text-muted-foreground">进入分类查看或导入。素材包可批量导入，「我的素材」可直接从相册加入，不会替换当前草稿。</p>
    </header>
    <div className="grid gap-2 sm:grid-cols-3">
      {groups.map(({ slot, name, details, icon: Icon }) => <button type="button" key={slot} onClick={() => setSlot(slot)}
        className="flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3 text-left focus-visible:outline-2 focus-visible:outline-ring">
        <Icon className="size-6 shrink-0 text-primary" aria-hidden="true" />
        <span><span className="block text-sm font-semibold">{name}</span><span className="mt-1 block text-xs text-muted-foreground">{details}</span></span>
      </button>)}
    </div>
    {slot && <AndroidGalleryDialog slot={slot} manageOnly onClose={() => setSlot(null)} onSelect={setPreview} />}
    {preview && <Dialog open onOpenChange={open => { if (!open) setPreview(undefined) }}>
      <DialogContent className="flex h-[84dvh] w-[94vw] flex-col gap-3 p-3 sm:max-w-4xl">
        <div className="min-w-0 pr-9">
          <DialogTitle className="truncate">{preview.name}</DialogTitle>
          <DialogDescription>仅预览，没有设为参考图。</DialogDescription>
        </div>
        <ZoomViewport imageUrl={preview.dataUrl} alt={preview.name} className="min-h-0 flex-1" />
      </DialogContent>
    </Dialog>}
  </>
}
