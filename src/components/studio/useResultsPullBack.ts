import { useEffect, useState, type RefObject } from 'react'
import { canStartResultsPull, resultsPullPhase } from '@/lib/resultsPullBack'

type Hint = 'pulling' | 'ready' | undefined

export function useResultsPullBack(surface: RefObject<HTMLElement | null>, enabled: boolean, onBack: () => void) {
  const [hint, setHint] = useState<Hint>()
  useEffect(() => {
    const element = surface.current
    if (!enabled || !element) return
    let first: { id: number; x: number; y: number } | undefined
    let captured = false
    const reset = () => {
      first = undefined
      captured = false
      setHint(undefined)
    }
    const scrollTop = () => document.scrollingElement?.scrollTop ?? window.scrollY
    const start = (event: TouchEvent) => {
      reset()
      const touch = event.touches[0]
      const excluded = event.target instanceof Element && Boolean(event.target.closest('[data-no-pull-back], input, select, textarea, [contenteditable]'))
      if (!touch || !canStartResultsPull(scrollTop(), event.touches.length, excluded)) return
      first = { id: touch.identifier, x: touch.clientX, y: touch.clientY }
    }
    const move = (event: TouchEvent) => {
      if (!first) return
      const touch = event.touches[0]
      if (!touch || event.touches.length !== 1 || touch.identifier !== first.id || scrollTop() > 1 || !event.cancelable) {
        reset()
        return
      }
      const phase = resultsPullPhase(touch.clientX - first.x, touch.clientY - first.y)
      if (phase === 'cancel') { reset(); return }
      if (phase === 'pending') {
        if (captured) event.preventDefault()
        setHint(undefined)
        return
      }
      // Claim only a deliberate downward drag that started at the top; keep ordinary scrolling native.
      event.preventDefault()
      captured = true
      setHint(phase)
    }
    const end = (event: TouchEvent) => {
      if (!first) return
      const touch = Array.from(event.changedTouches).find(touch => touch.identifier === first?.id)
      const shouldBack = captured && event.touches.length === 0 && scrollTop() <= 1 && touch
        && resultsPullPhase(touch.clientX - first.x, touch.clientY - first.y) === 'ready'
      reset()
      if (shouldBack) {
        if (event.cancelable) event.preventDefault()
        onBack()
      }
    }
    element.addEventListener('touchstart', start, { passive: true })
    element.addEventListener('touchmove', move, { passive: false })
    element.addEventListener('touchend', end, { passive: false })
    element.addEventListener('touchcancel', reset, { passive: true })
    return () => {
      element.removeEventListener('touchstart', start)
      element.removeEventListener('touchmove', move)
      element.removeEventListener('touchend', end)
      element.removeEventListener('touchcancel', reset)
    }
  }, [enabled, onBack, surface])
  return enabled ? hint : undefined
}
