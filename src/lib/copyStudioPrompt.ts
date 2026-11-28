/** Prefer the WebView clipboard, with a selection-based fallback for older WebViews. */
export async function copyStudioPrompt(prompt: string) {
  if (!prompt) throw Error('没有可复制的提示词')
  try {
    if (typeof navigator.clipboard?.writeText === 'function') {
      await navigator.clipboard.writeText(prompt)
      return
    }
  } catch { /* A WebView may expose Clipboard but still reject the write. */ }
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const field = document.createElement('textarea')
  field.value = prompt
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0'
  ;(previous?.closest('[role="dialog"]') ?? document.body).appendChild(field)
  try {
    field.focus({ preventScroll: true })
    field.select()
    field.setSelectionRange(0, prompt.length)
    if (!document.execCommand('copy')) throw Error('无法写入剪贴板')
  } finally {
    field.remove()
    previous?.focus({ preventScroll: true })
  }
}
