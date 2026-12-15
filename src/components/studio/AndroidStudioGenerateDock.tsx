import { useLayoutEffect, useRef, type ReactNode } from 'react'

// Android reports IME visibility through the same root attribute used by Studio 4.
export function AndroidStudioGenerateDock({ children, className = '' }: {
  children: ReactNode
  className?: string
}) {
  const bar = useRef<HTMLElement>(null)
  const spacer = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const dock = bar.current
    const reserve = spacer.current
    if (!dock || !reserve) return
    const measure = () => {
      const height = Math.ceil(dock.getBoundingClientRect().height)
      reserve.style.height = height + 'px'
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(dock)
    return () => observer.disconnect()
  }, [])

  return <>
    <div ref={spacer} aria-hidden="true" />
    <section ref={bar} aria-label="生成操作"
      className="fixed inset-x-0 bottom-0 z-20 max-h-[60dvh] overflow-y-auto border-t bg-background pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_14px_-8px_rgba(0,0,0,0.4)] [html[data-role-studio-ime=true]_&]:invisible">
      <div className={`mx-auto min-w-0 max-w-5xl px-3 ${className}`}>{children}</div>
    </section>
  </>
}
