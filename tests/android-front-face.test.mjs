import test from 'node:test'
import assert from 'node:assert/strict'
import { frontFaceCropBounds, suggestedFaceCrop, DEFAULT_FACE_CROP } from '../src/lib/androidFrontFace.ts'

test('suggested head crop uses eye spacing and the actual image dimensions', () => {
  const crop = suggestedFaceCrop({ x: 205, y: 100, eyeDistance: 40 }, 400, 600)
  const b = frontFaceCropBounds(crop, 400, 600)
  assert.equal(crop.bottom, 74)
  assert.ok(b.x < 205 && b.x + b.width > 205)
  assert.ok(b.y < 100 && b.y + b.height > 150)
  assert.ok(b.width < 150 && b.height < 130)
})

test('crop clamps to the image and rejects invalid detector values', () => {
  assert.equal(suggestedFaceCrop({ x: 9, y: 9, eyeDistance: 26 }, 200, 400).top, 0)
  assert.equal(suggestedFaceCrop({ x: NaN, y: 9, eyeDistance: 26 }, 200, 400), undefined)
  assert.equal(suggestedFaceCrop({ x: 201, y: 9, eyeDistance: 26 }, 200, 400), undefined)
})

test('crop coordinates keep source aspect and cannot go outside the image', () => {
  assert.deepEqual(frontFaceCropBounds(DEFAULT_FACE_CROP, 1024, 1536),
    { x: 204, y: 0, width: 616, height: 768 })
  assert.throws(() => frontFaceCropBounds({ left: 80, right: 30, top: 0, bottom: 0 }, 100, 200), /无效/)
  assert.throws(() => frontFaceCropBounds({ left: -10, right: 30, top: 0, bottom: 0 }, 100, 200), /无效/)
})
