import { useRef, useState, type ReactNode } from 'react'
import { EllipsisIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

export function StudioResultActions({ label = '更多操作', subject, children }: {
  label?: string
  subject: string
  children: (close: (afterClose?: () => void) => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const afterClose = useRef<(() => void) | undefined>(undefined)
  const close = (action?: () => void) => {
    afterClose.current = action
    setOpen(false)
  }

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="ghost" size="sm" className="min-h-11">
        <EllipsisIcon aria-hidden="true" />{label}
      </Button>
    </DialogTrigger>
    <DialogContent showCloseButton={false} className="max-h-[85dvh] overflow-y-auto" onCloseAutoFocus={event => {
      const action = afterClose.current
      afterClose.current = undefined
      if (action) {
        event.preventDefault()
        requestAnimationFrame(action)
      }
    }}>
      <DialogClose asChild>
        <Button type="button" variant="ghost" size="icon" aria-label="关闭结果操作" className="absolute top-2 right-2 min-h-11 min-w-11">
          <XIcon aria-hidden="true" />
        </Button>
      </DialogClose>
      <div className="min-w-0 space-y-1 pr-8">
        <DialogTitle>结果操作</DialogTitle>
        <DialogDescription className="break-words">{subject}</DialogDescription>
      </div>
      <div className="grid min-w-0 gap-2 [&>button]:min-h-11">{children(close)}</div>
    </DialogContent>
  </Dialog>
}
