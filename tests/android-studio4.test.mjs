import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStudio4Record, planStudio4, readStudio4Draft, studio4DefaultDraft, writeStudio4Draft } from '../src/lib/androidStudio4.ts'
import { listAndroidResults, resultKey, resultTitle } from '../src/lib/androidResults.ts'

test('Studio 4 passes exact non-person prompt and no images to native text generation', () => {
  const prompt = '  雨后山城：石阶与晨雾\n画面不加文字。  '
  const request = planStudio4({ ...studio4DefaultDraft, size: '1536x1024', quality: 'high', prompt })
  assert.deepEqual(request, { provider: 'gpt', model: studio4DefaultDraft.model,
    size: '1536x1024', quality: 'high', prompt, images: [] })
  const record = createStudio4Record(request)
  assert.equal(record.prompt, prompt)
  assert.equal('images' in record, false)
  const rows = listAndroidResults([], [], [], [record])
  assert.equal(resultKey(rows[0]), 'studio4:' + record.id)
  assert.equal(resultTitle(rows[0]), '雨后山城：石阶与晨雾 画面不加文字。')
})

test('Studio 4 rejects empty and excessive prompts but keeps an independent editable draft', () => {
  assert.throws(() => planStudio4({ ...studio4DefaultDraft, prompt: ' \n ' }), /请先输入提示词/)
  assert.throws(() => planStudio4({ ...studio4DefaultDraft, prompt: '字'.repeat(32001) }), /超过 32000/)
  const data = new Map()
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) }
  data.set('studio1', '其他合成台的草稿')
  writeStudio4Draft(storage, { ...studio4DefaultDraft, prompt: '天空' })
  assert.equal(readStudio4Draft(storage).prompt, '天空')
  writeStudio4Draft(storage, { ...readStudio4Draft(storage), prompt: '' })
  assert.equal(readStudio4Draft(storage).prompt, '')
  assert.equal(data.get('studio1'), '其他合成台的草稿')
})

test('every Studio 4 template is a distinct editable text-only prompt', async () => {
  const { STUDIO4_TEMPLATES } = await import('../src/lib/studio4Templates.ts')
  assert.equal(new Set(STUDIO4_TEMPLATES.map(row => row.id)).size, STUDIO4_TEMPLATES.length)
  assert.ok(STUDIO4_TEMPLATES.length >= 6)
  for (const { prompt } of STUDIO4_TEMPLATES) {
    const request = planStudio4({ ...studio4DefaultDraft, prompt })
    assert.equal(request.prompt, prompt)
    assert.deepEqual(request.images, [])
  }
})

test('custom templates preserve exact text and retain identity when edited', async () => {
  const { makeStudio4UserTemplate, STUDIO4_EXTRA_TEMPLATES } = await import('../src/lib/studio4Templates.ts')
  const item = makeStudio4UserTemplate(' 我的壁纸 ', '  留白\n保留文字格式  ')
  assert.equal(item.name, '我的壁纸')
  assert.equal(item.prompt, '  留白\n保留文字格式  ')
  const edit = makeStudio4UserTemplate('改名', '改过的描述', item)
  assert.equal(edit.id, item.id)
  assert.notEqual(makeStudio4UserTemplate('其他', '光线').id, item.id)
  assert.throws(() => makeStudio4UserTemplate(' ', 'x'), /模板名称/)
  assert.throws(() => makeStudio4UserTemplate('abc', ' \n '), /提示词/)
  assert.throws(() => makeStudio4UserTemplate('abc', '字'.repeat(32001)), /提示词/)
  assert.ok(STUDIO4_EXTRA_TEMPLATES.some(row => row.id === 'wallpaper'))
  for (const { prompt } of STUDIO4_EXTRA_TEMPLATES) assert.deepEqual(planStudio4({ ...studio4DefaultDraft, prompt }).images, [])
})

test('Studio 4 submits only the effective attachments in displayed order and keeps history text-only apart from count', () => {
  const draft = { ...studio4DefaultDraft, prompt: '  图 1 的色调，图 2 的构图。\n保留留白。  ' }
  const image = (type, data) => `data:image/${type};base64,${data}`
  const first = { id: 'first', name: '本机备注不进请求', url: image('png', 'AAAA'), cropUrl: image('png', 'BBBB') }
  const second = { id: 'second', name: '从历史选的图', url: image('jpeg', 'CCCC') }
  const request = planStudio4(draft, [first, second])
  assert.equal(request.prompt, draft.prompt)
  assert.deepEqual(request.images, [first.cropUrl, second.url])
  assert.equal(createStudio4Record(request).attachmentCount, 2)
  assert.ok(!JSON.stringify(createStudio4Record(request)).includes('base64'))
  assert.deepEqual(planStudio4(draft, []).images, [])
  assert.throws(() => planStudio4(draft, [{ ...first, cropUrl: 'https://example.test/image.png' }]), /本机 PNG 或 JPEG/)
  assert.throws(() => planStudio4(draft, Array(7).fill(second)), /附件最多 6 张/)
})
