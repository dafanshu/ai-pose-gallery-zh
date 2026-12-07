import { Outlet, useRouter, useRouterState } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { getAndroidWorkspace } from '@/lib/androidWorkspace'
import { adjacentWorkspace, canStartWorkspaceSwipe, workspaceSwipePhase } from '@/lib/workspaceSwipe'

function ownsHorizontalGesture(target: EventTarget | null, surface: Element) {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, select, [contenteditable], [role="slider"], [role="combobox"], [data-no-workspace-swipe]')) return true
  for (let parent: Element | null = target; parent && parent !== surface; parent = parent.parentElement) {
    if (parent.scrollWidth > parent.clientWidth + 1 && /^(auto|scroll)$/.test(getComputedStyle(parent).overflowX)) return true
  }
  return false
}

export function AndroidWorkspaceContent() {
  const router = useRouter()
  const pathname = useRouterState({ select: state => state.location.pathname })
  const main = useRef<HTMLElement>(null)

  useEffect(() => {
    const surface = main.current
    if (!surface || !getAndroidWorkspace(pathname)) return
    const hasOverlay = () => Boolean(document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]'))
    let point: { id: number; x: number; y: number } | undefined
    let claimed = false
    const reset = () => { point = undefined; claimed = false }
    const start = (event: TouchEvent) => {
      reset()
      const touch = event.touches[0]
      if (!touch || hasOverlay() || !canStartWorkspaceSwipe(touch.clientX, window.innerWidth, event.touches.length,
        ownsHorizontalGesture(event.target, surface))) return
      point = { id: touch.identifier, x: touch.clientX, y: touch.clientY }
    }
    const move = (event: TouchEvent) => {
      if (!point) return
      const touch = event.touches[0]
      if (!touch || event.touches.length !== 1 || touch.identifier !== point.id || !event.cancelable) { reset(); return }
      const dx = touch.clientX - point.x
      const phase = workspaceSwipePhase(dx, touch.clientY - point.y)
      if (phase === 'cancel') { reset(); return }
      if (phase === 'pending') {
        if (claimed) event.preventDefault()
        return
      }
      if (!adjacentWorkspace(pathname, dx) && !claimed) { reset(); return }
      event.preventDefault()
      claimed = true
    }
    const end = (event: TouchEvent) => {
      if (!point) return
      const touch = Array.from(event.changedTouches).find(touch => touch.identifier === point?.id)
      const dx = touch ? touch.clientX - point.x : 0
      const next = touch && claimed && event.touches.length === 0 && !hasOverlay()
        && workspaceSwipePhase(dx, touch.clientY - point.y) === 'ready' ? adjacentWorkspace(pathname, dx) : undefined
      reset()
      if (!next) return
      if (event.cancelable) event.preventDefault()
      // Normal router navigation keeps existing task guards and draft persistence in effect.
      void router.navigate({ to: next })
    }
    surface.addEventListener('touchstart', start, { passive: true })
    surface.addEventListener('touchmove', move, { passive: false })
    surface.addEventListener('touchend', end, { passive: false })
    surface.addEventListener('touchcancel', reset, { passive: true })
    return () => {
      surface.removeEventListener('touchstart', start)
      surface.removeEventListener('touchmove', move)
      surface.removeEventListener('touchend', end)
      surface.removeEventListener('touchcancel', reset)
    }
  }, [router, pathname])

  return <main ref={main} className="@container/main mx-auto flex w-full min-w-0 max-w-5xl flex-1 flex-col gap-4 px-4 pt-4 pb-8"><Outlet /></main>
}
