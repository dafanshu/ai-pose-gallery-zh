import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isAndroidStudio } from '@/lib/androidStudio'
import { ANDROID_WORKSPACES, readLastAndroidWorkspace } from '@/lib/androidWorkspace'

export const Route = createFileRoute('/workspace-home')({
  staticData: { title: '主页' },
  component: () => isAndroidStudio() ? <WorkspaceHome /> : <Link to="/">返回图库</Link>,
})

function WorkspaceHome() {
  const last = readLastAndroidWorkspace(localStorage)
  return <>
    <header>
      <p className="text-xs font-medium text-muted-foreground">角色合成 · 个人版</p>
      <h1 className="mt-1 text-2xl font-semibold">今天想做什么？</h1>
    </header>
    {last && <section className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3">
      <h2 className="text-sm font-semibold">继续上次</h2>
      <Button asChild className="min-h-11">
        <Link to={last.to}>返回合成台 {last.number}<ArrowRightIcon aria-hidden="true" /></Link>
      </Button>
      <p className="text-xs text-muted-foreground">{last.name} · 保留现有草稿</p>
    </section>}
    <Button asChild variant="outline" className="min-h-11"><Link to="/characters">人物资产管理<ArrowRightIcon aria-hidden="true" /></Link></Button>
    <section className="space-y-2">
      <h2 className="text-sm font-semibold">按任务选工作台</h2>
      <div className="grid gap-2 sm:grid-cols-3">
        {ANDROID_WORKSPACES.map(item => <Link key={item.to} to={item.to}
          className="flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3 focus-visible:outline-2 focus-visible:outline-ring">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary" aria-hidden="true">{item.number}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{item.name}</span>
            <span className="mt-1 block text-xs text-muted-foreground">{item.description}</span>
          </span>
          <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Link>)}
      </div>
    </section>
  </>
}
