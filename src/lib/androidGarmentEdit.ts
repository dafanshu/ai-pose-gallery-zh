/** Work in the decoded source coordinate space, never in preview coordinates. */
export type GarmentPoint = { x: number; y: number }
export type GarmentStroke = { erase: boolean; width: number; points: GarmentPoint[] }

const MAX_PIXELS = 6_000_000
export function loadGarmentImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight ||
          image.naturalWidth * image.naturalHeight > MAX_PIXELS ||
          Math.max(image.naturalWidth, image.naturalHeight) > 4096) {
        reject(new Error('图片超过局部换装支持的尺寸（600 万像素）'))
      } else resolve(image)
    }
    image.onerror = () => reject(new Error('无法读取图片'))
    image.src = url
  })
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  return element
}

export function drawGarmentMask(element: HTMLCanvasElement, strokes: GarmentStroke[]) {
  const { width, height } = element
  const ctx = element.getContext('2d')!
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = ctx.strokeStyle = '#1167ff'
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const { points, width: fraction, erase } of strokes) {
    if (!points.length) continue
    ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    ctx.lineWidth = fraction * Math.min(width, height)
    ctx.beginPath()
    if (points.length === 1) {
      ctx.arc(points[0].x * width, points[0].y * height, ctx.lineWidth / 2, 0, Math.PI * 2)
      ctx.fill()
    } else {
      ctx.moveTo(points[0].x * width, points[0].y * height)
      for (const point of points.slice(1)) ctx.lineTo(point.x * width, point.y * height)
      ctx.stroke()
    }
  }
  ctx.globalCompositeOperation = 'source-over'
}

export function garmentProviderFrame(w: number, h: number) {
  const ratio = w / h
  const [width, height] = ratio < 0.82 ? [1024, 1536] : ratio > 1.22 ? [1536, 1024] : [1024, 1024]
  const scale = Math.min(width / w, height / h)
  const dw = Math.max(1, Math.round(w * scale))
  const dh = Math.max(1, Math.round(h * scale))
  return { width, height, x: Math.floor((width - dw) / 2), y: Math.floor((height - dh) / 2), dw, dh }
}

export function prepareGarmentEdit(base: HTMLImageElement, strokes: GarmentStroke[]) {
  const originalMask = canvas(base.naturalWidth, base.naturalHeight)
  drawGarmentMask(originalMask, strokes)
  const maskData = originalMask.getContext('2d')!.getImageData(0, 0, originalMask.width, originalMask.height).data
  if (!maskData.some((value, idx) => idx % 4 === 3 && value > 0)) throw new Error('请先涂出要换装的区域')
  const frame = garmentProviderFrame(originalMask.width, originalMask.height)
  const { width, height, x, y, dw, dh } = frame
  const reference = canvas(width, height)
  const referenceCtx = reference.getContext('2d')!
  referenceCtx.fillStyle = '#888'
  referenceCtx.fillRect(0, 0, width, height)
  referenceCtx.drawImage(base, x, y, dw, dh)
  const providerMask = canvas(width, height)
  const ctx = providerMask.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'destination-out'
  ctx.drawImage(originalMask, x, y, dw, dh)
  // Provider sees exactly transparent pixels as editable. Local anti-aliasing
  // remains confined to pixels where the original mask has nonzero alpha.
  const imageData = ctx.getImageData(0, 0, width, height)
  let editable = false
  for (let i = 3; i < imageData.data.length; i += 4) {
    if (imageData.data[i] < 255) {
      imageData.data[i] = 0
      editable = true
    }
  }
  if (!editable) throw new Error('蒙版缩放后太小，请扩大涂抹区域')
  ctx.putImageData(imageData, 0, 0)
  return { originalMask, frame, image: reference.toDataURL('image/png'), mask: providerMask.toDataURL('image/png') }
}

export function compositeGarmentEdit(base: HTMLImageElement, edited: HTMLImageElement, prepared: ReturnType<typeof prepareGarmentEdit>) {
  const { frame: { width, height, x, y, dw, dh }, originalMask } = prepared
  if (edited.naturalWidth !== width || edited.naturalHeight !== height) {
    throw new Error('模型返回的画布尺寸与请求不符，已拒绝回贴，未保存结果')
  }
  const output = canvas(base.naturalWidth, base.naturalHeight)
  const patch = canvas(output.width, output.height)
  const px = patch.getContext('2d')!
  px.drawImage(edited, x, y, dw, dh, 0, 0, patch.width, patch.height)
  px.globalCompositeOperation = 'destination-in'
  px.drawImage(originalMask, 0, 0)
  const ctx = output.getContext('2d')!
  ctx.drawImage(base, 0, 0)
  ctx.drawImage(patch, 0, 0)
  const png = output.toDataURL('image/png')
  const data = png.slice('data:image/png;base64,'.length)
  if (!png.startsWith('data:image/png;base64,') || data.length * 3 / 4 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0) > 16 * 1024 * 1024) {
    throw new Error('最终 PNG 超出相册保存限制，原图未改动')
  }
  return png
}
