import { AndroidWorkspaceContent } from '@/components/studio/AndroidWorkspaceContent'
import { useEffect } from 'react'
import { EllipsisIcon } from 'lucide-react'
import { ANDROID_WORKSPACES, rememberAndroidWorkspace } from '@/lib/androidWorkspace'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { isAndroidStudio } from '@/lib/androidStudio'
import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Link, Outlet, useRouterState } from '@tanstack/react-router'
import { AppHeader } from '@/components/layout/AppHeader'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { RecipeDock } from '@/components/layout/RecipeDock'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
})

function AndroidTopBar() {
  const pathname = useRouterState({ select: state => state.location.pathname })
  const toolsActive = ['/workspace-home', '/characters', '/resources', '/poses', '/remote-backups', '/settings'].includes(pathname)
  useEffect(() => { rememberAndroidWorkspace(pathname, localStorage) }, [pathname])
  const action = 'flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring'
  const active = { className: 'bg-primary/10 font-semibold text-primary' }
  return <header className="sticky top-0 z-40 border-b bg-background/95 px-2 py-1 backdrop-blur sm:px-4">
    <nav aria-label="主要页面" className="mx-auto flex max-w-5xl min-w-0 items-center gap-1">
      <span className="mr-0.5 hidden shrink-0 whitespace-nowrap text-sm font-semibold min-[360px]:inline sm:mr-2">合成台</span>
      {ANDROID_WORKSPACES.map(({ to, number, name }) => <Link key={to} to={to} aria-label={`合成台 ${number}：${name}`}
        className={action + ' lg:px-3'} activeOptions={{ exact: true, includeSearch: false }} activeProps={active}>
        <span className="lg:hidden">{number}</span><span className="hidden lg:inline">{name}</span>
      </Link>)}
      <Link to="/results" className={action + ' ml-auto px-2'} activeProps={active}>成果</Link>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant={toolsActive ? 'secondary' : 'ghost'} size="icon"
            aria-label="更多页面" className="min-h-11 min-w-11 shrink-0"><EllipsisIcon aria-hidden="true" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild className="min-h-11"><Link to="/workspace-home">主页</Link></DropdownMenuItem>
          <DropdownMenuItem asChild className="min-h-11"><Link to="/characters">人物资产管理</Link></DropdownMenuItem>
          <DropdownMenuItem asChild className="min-h-11"><Link to="/resources">资源库</Link></DropdownMenuItem>
          <DropdownMenuItem asChild className="min-h-11"><Link to="/remote-backups">远端备份</Link></DropdownMenuItem>
          <DropdownMenuItem asChild className="min-h-11"><Link to="/settings">设置</Link></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  </header>
}

function RootLayout() {
  const hideTopBar = useRouterState({ select: state => state.location.pathname === '/characters' && Boolean(state.location.searchStr.includes('source=') || state.location.searchStr.includes('fixedSource=')) })
  if (isAndroidStudio()) return <TooltipProvider>
    <div className="flex min-h-dvh min-w-0 flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {!hideTopBar && <AndroidTopBar />}
      <AndroidWorkspaceContent />
    </div>
    <Toaster />
  </TooltipProvider>
  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <AppHeader />
          <main className="@container/main flex min-w-0 flex-1 flex-col px-4 pt-4 pb-10 sm:px-6 md:px-8">
            <div className="mx-auto flex min-w-0 w-full max-w-7xl flex-1 flex-col gap-4 md:gap-6">
              <Outlet />
            </div>
            <RecipeDock />
          </main>
        </SidebarInset>
      </SidebarProvider>
      <Toaster />
    </TooltipProvider>
  )
}

