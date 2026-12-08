export type FaceCrop = { left: number; top: number; right: number; bottom: number }
export type FaceFrame = { x: number; y: number; eyeDistance: number }
export type FaceDetection = { status: 'suggested'; face: FaceFrame } | { status: 'uncertain' | 'notFront' | 'multiple' }

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)))
export const DEFAULT_FACE_CROP: FaceCrop = { left: 20, right: 20, top: 0, bottom: 50 }

export function suggestedFaceCrop(face: FaceFrame, width: number, height: number): FaceCrop | undefined {
  const { x, y, eyeDistance: eye } = face
  if (![x, y, eye, width, height].every(Number.isFinite) || width <= 0 || height <= 0 ||
      x < 0 || x > width || y < 0 || y > height || eye <= 0) return
  return {
    left: clamp((x - eye * 1.6) / width * 100),
    right: clamp((1 - (x + eye * 1.6) / width) * 100),
    top: clamp((y - eye * 1.43) / height * 100),
    bottom: clamp((1 - (y + eye * 1.42) / height) * 100),
  }
}

export function frontFaceCropBounds(crop: FaceCrop, width: number, height: number) {
  const x = Math.floor(crop.left / 100 * width)
  const y = Math.floor(crop.top / 100 * height)
  const w = Math.ceil((100 - crop.right) / 100 * width) - x
  const h = Math.ceil((100 - crop.bottom) / 100 * height) - y
  if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w < 1 || h < 1 || x + w > width || y + h > height) {
    throw Error('裁剪框无效，请重新调整。')
  }
  return { x, y, width: w, height: h }
}
