import test from 'node:test'
import assert from 'node:assert/strict'
import { GALLERY_ORIGIN, GALLERY_CATEGORIES, validGalleryTitle, resolveGalleryPublicationTitle, newPublicationId, readResultPublicationState, RESULT_PUBLICATION_LABEL, RESULT_PUBLICATION_ACTION } from '../src/lib/androidGalleryPublication.ts'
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

test('result publication badge reflects local success, withdrawn history, unknown and unconfirmed states',async()=>{
  const key='studio3:picture'
  assert.equal(await readResultPublicationState(key,async()=>undefined),'unpublished')
  for(const status of ['published','withdrawn','pending']){
    assert.equal(await readResultPublicationState(key,async()=>({rowKey:key,id:'test-id',status})),status)
  }
  assert.equal(await readResultPublicationState(key,async()=>{throw Error('IDB unavailable')}),'unavailable')
  assert.equal(await readResultPublicationState(key,async()=>({rowKey:'studio2:picture',id:'test-id',status:'published'})),'unavailable')
  assert.equal(await readResultPublicationState(key,async()=>({rowKey:key,id:'',status:'published'})),'unavailable')
  assert.equal(await readResultPublicationState(key,async()=>({rowKey:key,id:'test-id',status:'invalid'})),'unavailable')
  assert.deepEqual(['unpublished','published','withdrawn','pending','loading','unavailable'].map(s=>RESULT_PUBLICATION_LABEL[s]),
    ['未发布','已发布','已撤下','待确认','读取中','状态未知'])
  assert.equal(RESULT_PUBLICATION_ACTION.published,'查看发布状态')
  assert.equal(RESULT_PUBLICATION_ACTION.withdrawn,'重新发布到作品展')
  assert.equal(RESULT_PUBLICATION_ACTION.pending,'查看发布状态')
})


test('optional publication title uses selected category only and preserves explicit title validation',()=>{
  for(const category of GALLERY_CATEGORIES){
    assert.equal(resolveGalleryPublicationTitle('', category),category+'作品')
    assert.equal(resolveGalleryPublicationTitle(' 　', category),category+'作品')
    assert.equal(resolveGalleryPublicationTitle('  自定义作品  ', category),'自定义作品')
  }
  assert.equal(resolveGalleryPublicationTitle('a'.repeat(80),'人物'),'a'.repeat(80))
  assert.equal(resolveGalleryPublicationTitle('a'.repeat(81),'人物'),undefined)
  assert.equal(resolveGalleryPublicationTitle('买\n卖','人物'),undefined)
  assert.equal(resolveGalleryPublicationTitle('\t','人物'),undefined)
  assert.equal(validGalleryTitle(''),false) // published-work metadata editing still requires title
})
