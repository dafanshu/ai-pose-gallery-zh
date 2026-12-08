import type { ModerationReport } from './androidStudio'

type Input = { prompt: string; images: string[] }
export type ModerationRow =
  | { index: number; report: ModerationReport; at: number }
  | { index: number; failure: unknown }

/** Independent check only. These are separate prompt/image verdicts, not a
 * verdict about the combined input to generation. Never retry an item. */
export async function moderateReferences(
  { prompt, images }: Input,
  moderate: (input: Input) => Promise<ModerationReport>,
  isCurrent: () => boolean,
  onProgress: (position: number, total: number) => void,
): Promise<ModerationRow[] | null> {
  const refs = [...images]
  if (!refs.length) throw new Error('没有可审核的参考图。')
  const rows: ModerationRow[] = []
  for (const [index, image] of refs.entries()) {
    if (!isCurrent()) return null
    onProgress(index + 1, refs.length)
    try {
      const report = await moderate({ prompt, images: [image] })
      rows.push({ index: index + 1, report, at: Date.now() })
    } catch (failure) {
      rows.push({ index: index + 1, failure })
    }
  }
  return isCurrent() ? rows : null
}
