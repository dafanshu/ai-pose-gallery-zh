export type Point = { x: number; y: number }
export type HeadBounds = { x: number; y: number; width: number; height: number }
export type Pixels = { width: number; height: number }

const HEAD_EDIT_SIZES = ['1024x1024', '1024x1536', '1536x1024']
const PNG_PREFIX = 'data:image/png;base64,'
export const HEAD_EDIT_PROMPT = '编辑图1中选中的头部，以图2作为头部外观参考，匹配图1的头部位置、大小、朝向和光线。仅更换发型、面部及耳朵等头部特征，必要时自然衔接可见颈部。保留图1的肩线、服装、动作、身体比例、背景和画幅。不采用图2的服饰、身体或背景。只输出编辑后的图1。'

export function headEditSize({ width, height }: Pixels) {
  const size = width + 'x' + height
  return HEAD_EDIT_SIZES.includes(size) ? size : undefined
}

export function headBounds(start: Point, end: Point, { width, height }: Pixels): HeadBounds | undefined {
  if (![start.x, start.y, end.x, end.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return
  const x = Math.floor(Math.min(start.x, end.x) * width)
  const y = Math.floor(Math.min(start.y, end.y) * height)
  const right = Math.ceil(Math.max(start.x, end.x) * width)
  const bottom = Math.ceil(Math.max(start.y, end.y) * height)
  const w = right - x
  const h = bottom - y
  if (w < 24 || h < 24 || w * h > width * height / 3) return
  return { x, y, width: w, height: h }
}

function canvasOf({ width, height }: Pixels) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('当前设备无法处理图片')
  return { canvas, context }
}

async function pngImage(dataUrl: string) {
  if (!dataUrl.startsWith(PNG_PREFIX)) throw new Error('头部编辑仅支持本机 PNG 底图和返回结果')
  const image = new Image()
  image.src = dataUrl
  await image.decode()
  return image
}

export function makeHeadMask(size: Pixels, box: HeadBounds) {
  const { canvas, context } = canvasOf(size)
  context.fillRect(0, 0, size.width, size.height)
  context.clearRect(box.x, box.y, box.width, box.height)
  return canvas.toDataURL('image/png')
}

export async function mergeHeadEdit(base: string, edited: string, size: Pixels, box: HeadBounds) {
  const [original, changed] = await Promise.all([pngImage(base), pngImage(edited)])
  if ([original, changed].some(img => img.naturalWidth !== size.width || img.naturalHeight !== size.height))
    throw new Error('返回图尺寸与底图不一致，已停止合成，底图未修改。')

  const result = canvasOf(size)
  result.context.drawImage(original, 0, 0)
  const patch = canvasOf(box)
  patch.context.drawImage(changed, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height)

  // Feather only inside the chosen rectangle so nothing can spill onto the body.
  const pixels = patch.context.getImageData(0, 0, box.width, box.height)
  const fade = Math.min(8, Math.floor(Math.min(box.width, box.height) * 0.07))
  for (let y = 0; y < box.height; y++) {
    for (let x = 0; x < box.width; x++) {
      const edge = Math.min(x, y, box.width - 1 - x, box.height - 1 - y)
      if (edge < fade) {
        const i = (y * box.width + x) * 4 + 3
        pixels.data[i] = Math.round(pixels.data[i] * edge / fade)
      }
    }
  }
  patch.context.putImageData(pixels, 0, 0)
  result.context.drawImage(patch.canvas, box.x, box.y)
  return result.canvas.toDataURL('image/png')
}
