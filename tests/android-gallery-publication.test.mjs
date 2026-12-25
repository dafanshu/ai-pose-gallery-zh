import test from 'node:test'
import assert from 'node:assert/strict'
import { GALLERY_ORIGIN, GALLERY_CATEGORIES, validGalleryTitle, newPublicationId } from '../src/lib/androidGalleryPublication.ts'
test('gallery destination, separate public title and stable-size identity',()=>{
  assert.equal(GALLERY_ORIGIN,'https://role-studio-gallery.1091246874.workers.dev')
  assert.equal(GALLERY_CATEGORIES.includes('测试'),false)
  assert.equal(validGalleryTitle(''),false)
  assert.equal(validGalleryTitle('买\n卖'),false)
  assert.equal(validGalleryTitle('a'.repeat(81)),false)
  assert.equal(validGalleryTitle('作品 1'),true)
  assert.match(newPublicationId(),/^[0-9a-f]{32}$/)
  assert.notEqual(newPublicationId(),newPublicationId())
})
