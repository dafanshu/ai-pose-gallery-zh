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
