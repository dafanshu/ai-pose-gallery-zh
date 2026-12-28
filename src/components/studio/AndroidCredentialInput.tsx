import type { ComponentProps } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/**
 * Android/WebView credential fields must not invoke password-mode secure keyboards.
 * Use normal text selection/paste and visually mask the characters; the native vault
 * still owns persistent secrets. Never populate this field from stored credentials.
 */
export function AndroidCredentialInput({ className, ...props }: Omit<ComponentProps<'input'>,
  'type' | 'inputMode' | 'autoComplete' | 'autoCorrect' | 'autoCapitalize' | 'spellCheck'>) {
  return <Input {...props} type="text" inputMode="text" autoComplete="off" autoCorrect="off"
    autoCapitalize="none" spellCheck={false}
    className={cn('min-h-11 font-mono [-webkit-text-security:disc]', className)} />
}
