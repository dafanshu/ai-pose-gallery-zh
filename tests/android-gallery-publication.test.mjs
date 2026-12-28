import test from 'node:test'
import assert from 'node:assert/strict'
import { GALLERY_ORIGIN, GALLERY_CATEGORIES, validGalleryTitle, newPublicationId } from '../src/lib/androidGalleryPublication.ts'
test('gallery destination, separate public title and stable-size identity',()=>{
  assert.equal(GALLERY_ORIGIN,'https://role-studio-gallery.pages.dev')
  assert.equal(GALLERY_CATEGORIES.includes('测试'),false)
  assert.equal(validGalleryTitle(''),false)
  assert.equal(validGalleryTitle('买\n卖'),false)
  assert.equal(validGalleryTitle('a'.repeat(81)),false)
  assert.equal(validGalleryTitle('作品 1'),true)
  assert.match(newPublicationId(),/^[0-9a-f]{32}$/)
  assert.notEqual(newPublicationId(),newPublicationId())
})

test('all gallery actions target neutral Pages and publication still requires explicit consent', async()=>{
  const {readFileSync}=await import('node:fs')
  const ui=readFileSync(new URL('../src/components/studio/AndroidGalleryPublication.tsx',import.meta.url),'utf8')
  const nativePath='../mobile/android/native/app/src/main/java/com/dafanshu/rolestudio/'
  const publisher=readFileSync(new URL(nativePath+'GalleryPublisher.java',import.meta.url),'utf8')
  const bridge=readFileSync(new URL(nativePath+'RoleStudioPlugin.java',import.meta.url),'utf8')
  assert.match(publisher,/ORIGIN = "https:\/\/role-studio-gallery\.pages\.dev"/)
  assert.match(publisher,/getHost\(\)\.equals\("role-studio-gallery\.pages\.dev"\)/)
  assert.match(bridge,/Uri\.parse\(GalleryPublisher\.ORIGIN\)/)
  assert.match(bridge,/resolveCredential\(stored\.workspaceId,stored\.key,GalleryPublisher::verifyUsage,vault::save\)/)
  assert.match(ui,/consent:true\}/)
  assert.match(publisher,/if\(!consent\)throw new IllegalArgumentException/)
  assert.doesNotMatch(ui+publisher+bridge,/temporaryConsent|role-studio-gallery\.\d+\.workers\.dev/)
})
