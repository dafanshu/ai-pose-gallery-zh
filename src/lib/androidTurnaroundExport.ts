// A derived export, never a replacement for the original or a new generation.
export const TURNAROUND_EXPORT_WIDTH = 1536
export const TURNAROUND_EXPORT_HEIGHT = 768
type Size = { width: number; height: number }
type Band = { top: number; bottom: number }

export function turnaroundExportLayout(size: Size, blank: Band = { top: 0, bottom: 0 }) {
  const { width, height } = size
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
    throw Error('无法读取三视图尺寸')
  // Only trim verified uniform top/bottom margins, leaving at least 2 px of
  // each margin. Any remaining aspect mismatch is handled by contain, not cover.
  const removable = Math.max(0, height - Math.ceil(width / 2))
  const safe = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(height, Math.floor(n)) - 2) : 0
  const top = Math.min(safe(blank.top), Math.ceil(removable / 2))
  const bottom = Math.min(safe(blank.bottom), removable - top)
  const extraTop = Math.min(safe(blank.top) - top, removable - top - bottom)
  const cropTop = top + extraTop
  const cropHeight = height - cropTop - bottom
  const scale = Math.min(TURNAROUND_EXPORT_WIDTH / width, TURNAROUND_EXPORT_HEIGHT / cropHeight)
  const w = width * scale, h = cropHeight * scale
  return { cropTop, cropHeight, x: (TURNAROUND_EXPORT_WIDTH - w) / 2, y: (TURNAROUND_EXPORT_HEIGHT - h) / 2, width: w, height: h, trimmed: cropTop + bottom }
}

// Do not infer foreground or apply a tolerance. Count only consecutive,
// exactly identical opaque rows across the ENTIRE image width, including
// dividers. Texture, shadows, near-white clothing etc. prevent cropping.
export function uniformHorizontalBands(data: Uint8ClampedArray, width: number, height: number): Band {
  if (width < 1 || height < 1 || data.length !== width * height * 4) return { top: 0, bottom: 0 }
  function count(fromBottom: boolean) {
    const first = (fromBottom ? height - 1 : 0) * width * 4
    const r = data[first], g = data[first + 1], b = data[first + 2]
    if (data[first + 3] !== 255) return 0
    for (let n = 0; n < height; n++) {
      const row = (fromBottom ? height - 1 - n : n) * width * 4
      for (let i = row; i < row + width * 4; i += 4)
        if (data[i] !== r || data[i + 1] !== g || data[i + 2] !== b || data[i + 3] !== 255) return n
    }
    return height
  }
  const top = count(false), bottom = count(true)
  return top + bottom >= height ? { top: 0, bottom: 0 } : { top, bottom }
}

export async function renderTurnaroundExport(original: string) {
  if (!/^data:image\/(png|jpeg);base64,/i.test(original)) throw Error('只能排版本机有效的 PNG/JPEG 原图')
  const image = new Image()
  image.src = original
  await image.decode()
  const width = image.naturalWidth, height = image.naturalHeight
  if (!width || !height) throw Error('无法解码三视图原图')
  const source = { width, height }
  if (width === TURNAROUND_EXPORT_WIDTH && height === TURNAROUND_EXPORT_HEIGHT && original.startsWith('data:image/png;base64,'))
    return { dataUrl: original, source, trimmed: 0, padded: false }

  let bands: Band = { top: 0, bottom: 0 }
  let background = '#edecea'
  // Avoid allocating a large pixel buffer on mobiles. Oversized images still
  // get a complete, proportional export with padding, never a guessed crop.
  if (height > width / 2 && width * height <= 4_194_304) {
    const probe = document.createElement('canvas')
    probe.width = width; probe.height = height
    const ctx = probe.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      try {
        ctx.drawImage(image, 0, 0)
        const pixels = ctx.getImageData(0, 0, width, height).data
        bands = uniformHorizontalBands(pixels, width, height)
        if (bands.top > 0 && bands.bottom > 0) {
          const end = pixels.length - 4
          if (pixels[0] === pixels[end] && pixels[1] === pixels[end + 1] && pixels[2] === pixels[end + 2])
            background = 'rgb(' + [pixels[0], pixels[1], pixels[2]].join(',') + ')'
        }
      } catch { /* No verified margin: keep the complete original. */ }
      finally { probe.width = 1; probe.height = 1 }
    }
  }
  const frame = turnaroundExportLayout(source, bands)
  const canvas = document.createElement('canvas')
  canvas.width = TURNAROUND_EXPORT_WIDTH; canvas.height = TURNAROUND_EXPORT_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('设备无法排版')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, frame.cropTop, width, frame.cropHeight, frame.x, frame.y, frame.width, frame.height)
  const dataUrl = canvas.toDataURL('image/png')
  if (!dataUrl.startsWith('data:image/png;base64,')) throw Error('无法导出三视图')
  return { dataUrl, source, trimmed: frame.trimmed, padded: frame.x > .01 || frame.y > .01 }
}
