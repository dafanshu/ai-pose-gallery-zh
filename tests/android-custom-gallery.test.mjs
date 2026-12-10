import test from 'node:test'
import assert from 'node:assert/strict'
import { customGalleryLabels, filterCustomGallery, planPromptCustomGalleryAsset, planCustomGalleryAsset } from '../src/lib/androidCustomGallery.ts'

test('custom labels are trimmed, normalized and deduplicated without changing display order', () => {
  assert.deepEqual(customGalleryLabels('  深蓝  西装 ', '通勤， #国风； #ＰＯＳＥ, pose、通勤'), {
    name: '深蓝 西装', tags: ['通勤', '国风', 'POSE'],
  })
  assert.throws(() => customGalleryLabels(' ', ''), /名称/)
  assert.throws(() => customGalleryLabels('人脸', '甲'.repeat(25)), /标签/)
  assert.throws(() => customGalleryLabels('服饰', Array.from({ length: 13 }, (_, i) => String(i)).join(',')), /标签/)
})

test('custom gallery supports name plus case-insensitive tags and exact tag chips', () => {
  const entries = [
    { name: '短款西装', tags: ['通勤', 'Blue'] },
    { name: '长风衣', tags: ['通勤'] },
    { name: '长风衣', tags: ['休闲'] },
  ]
  assert.deepEqual(filterCustomGallery(entries, '西装 ＃ＢＬＵＥ', '通勤'), [entries[0]])
  assert.deepEqual(filterCustomGallery(entries, '风衣', '休闲'), [entries[2]])
  assert.deepEqual(filterCustomGallery(entries, '侧面'), [])
})

test('three asset plans isolate outfit, pose and identity while using a supported editor', () => {
  const face = planCustomGalleryAsset('portrait', 'gpt-image-2')
  assert.equal(face.model, 'gpt-image-2')
  assert.equal(face.size, '1024x1024')
  assert.match(face.prompt, /不去除口罩/)
  const outfit = planCustomGalleryAsset('costume', 'unrecognized-model')
  assert.equal(outfit.provider, 'gpt')
  assert.equal(outfit.model, 'gpt-image-2.6-flare')
  assert.match(outfit.prompt, /不要人物、人体轮廓或体型信息/)
  const pose = planCustomGalleryAsset('pose')
  assert.match(pose.prompt, /半身仍是半身/)
  assert.match(pose.prompt, /不复制原人物身份、身材、服装或背景/)
})

test('a prompt-only portrait isolates all visual inputs and rejects an empty description', () => {
  const plan = planPromptCustomGalleryAsset('portrait', '  成年女性，柔和眉眼，赛璐璐上色  ', 'gpt-image-2')
  assert.equal(plan.provider, 'gpt')
  assert.equal(plan.model, 'gpt-image-2')
  assert.equal(plan.size, '1024x1024')
  assert.deepEqual(plan.images, [])
  assert.match(plan.prompt, /虚构成年人物/)
  assert.match(plan.prompt, /人物正视镜头/)
  assert.ok(plan.prompt.endsWith('成年女性，柔和眉眼，赛璐璐上色'))
  assert.throws(() => planPromptCustomGalleryAsset('portrait', ' '), /人脸描述/)
  assert.throws(() => planPromptCustomGalleryAsset('portrait', '字'.repeat(2001)), /2000/)
})

test('custom outfit and pose can generate from text with separate asset instructions and no images', () => {
  const outfit = planPromptCustomGalleryAsset('costume', '  墨绿立领旗袍  ', 'gpt-image-2')
  assert.equal(outfit.model, 'gpt-image-2')
  assert.equal(outfit.provider, 'gpt')
  assert.deepEqual(outfit.images, [])
  assert.match(outfit.prompt, /不带人物的服饰参考图/)
  assert.ok(outfit.prompt.endsWith('墨绿立领旗袍'))

  const pose = planPromptCustomGalleryAsset('pose', '坐姿侧面，手搭膝盖')
  assert.deepEqual(pose.images, [])
  assert.match(pose.prompt, /遵循指定的视角与取景/)
  assert.match(pose.prompt, /重心和支撑点/)
  assert.ok(pose.prompt.endsWith('坐姿侧面，手搭膝盖'))
  assert.throws(() => planPromptCustomGalleryAsset('costume', ' '), /服饰描述/)
  assert.throws(() => planPromptCustomGalleryAsset('pose', '字'.repeat(2001)), /姿势描述/)
})
