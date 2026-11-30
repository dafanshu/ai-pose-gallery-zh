import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lineArtContrastIssue, planPhotoLineArt, stagePhotoLineArt } from '../src/lib/androidFixedCharacter.ts'

const photo = { id: 'selected', bytes: 100, name: 'private.png' }
const form = { photo, model: 'gpt-image-2.6-flare', quality: 'medium' }

test('line-art conversion sends only the chosen photo and preserves visible geometry and coverage', () => {
  const request = planPhotoLineArt({ ...form, portrait: { id: 'unused-face' }, outfit: { id: 'unused-outfit' } })
  assert.deepEqual(request.images, [photo])
  assert.equal(request.size, 'auto')
  assert.equal(request.model, form.model)
  assert.equal(request.quality, form.quality)
  assert.match(request.prompt, /白底黑线/)
  assert.match(request.prompt, /保持原图的视角、动作、可见范围/)
  assert.match(request.prompt, /不推断衣物下方的轮廓/)
  assert.doesNotMatch(request.prompt, /private\.png|unused-face|unused-outfit/)
})

test('conversion rejects missing, oversized, or unsupported inputs without needing an asset', () => {
  assert.throws(() => planPhotoLineArt({ ...form, photo: undefined }), /请选择|请先选择/)
  assert.throws(() => planPhotoLineArt({ ...form, photo: { ...photo, bytes: 5 * 1024 ** 2 + 1 } }), /超出限制/)
  assert.throws(() => planPhotoLineArt({ ...form, model: 'unknown' }), /模型/)
  assert.throws(() => planPhotoLineArt({ ...form, quality: 'unknown' }), /输出参数/)
})

function rgba(grayValues) {
  return new Uint8ClampedArray(grayValues.flatMap(value => [value, value, value, 255]))
}

test('opaque black and nearly black line art are not accepted', () => {
  assert.match(lineArtContrastIssue(rgba(Array(100).fill(0))), /接近全黑/)
  assert.match(lineArtContrastIssue(rgba([...Array(99).fill(12), 230])), /接近全黑/)
})

test('blank backgrounds are not accepted, but sparse dark strokes on white are', () => {
  assert.match(lineArtContrastIssue(rgba(Array(100).fill(255))), /空白/)
  assert.equal(lineArtContrastIssue(rgba([...Array(999).fill(255), 75])), undefined)
})

test('missing and invalid generated output are reported instead of showing a placeholder', async () => {
  await assert.rejects(stagePhotoLineArt(''), /未返回线稿/)
  await assert.rejects(stagePhotoLineArt('data:image/png;base64,AA=='), /格式或大小/)
})
