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

test('template metadata stays small and edits retain a saved cover flag without image data', async () => {
  const { makeStudio4UserTemplate } = await import('../src/lib/studio4Templates.ts')
  const old = { id: 'old', name: '旧模板', prompt: '旧词', updatedAt: 1 }
  const plain = makeStudio4UserTemplate('纯文字模板', '新提示词', old)
  assert.equal(plain.id, 'old')
  assert.equal(plain.hasCover, undefined)
  const covered = makeStudio4UserTemplate('有封面模板', '  新提示词  ', { ...old, hasCover: true })
  assert.equal(covered.id, 'old')
  assert.equal(covered.hasCover, true)
  assert.equal(covered.prompt, '  新提示词  ')
  assert.deepEqual(Object.keys(covered).sort(), ['hasCover', 'id', 'name', 'prompt', 'updatedAt'])
})

test('template cover writes, reads and deletes on independent keys, without touching Studio 4 history', async () => {
  const { makeStudio4UserTemplate, saveStudio4UserTemplate, readStudio4TemplateCover,
    readStudio4UserTemplates, deleteStudio4UserTemplate } = await import('../src/lib/studio4Templates.ts')
  const image = 'data:image/png;base64,AAAA'
  const studio4HistoryImage = 'android_studio4:image:result'
  const data = new Map([[studio4HistoryImage, image]])
  const transactions = []
  const db = {
    close() {},
    transaction(_store, mode) {
      const changed = []
      const tx = {
        objectStore: () => ({
          put: (value, key) => { changed.push(['put', key, value]); data.set(key, value) },
          delete: key => { changed.push(['delete', key]); data.delete(key) },
          get: key => {
            const req = { result: data.get(key) }
            queueMicrotask(() => req.onsuccess())
            return req
          },
          getAll: ([from, through]) => {
            const req = { result: [...data].filter(([key]) => from <= key && key <= through).map(([, value]) => value) }
            queueMicrotask(() => req.onsuccess())
            return req
          },
        }),
      }
      queueMicrotask(() => {
        if (mode === 'readwrite') transactions.push(changed)
        tx.oncomplete?.()
      })
      return tx
    },
  }
  const oldIdb = globalThis.indexedDB
  const oldRange = globalThis.IDBKeyRange
  globalThis.indexedDB = { open: () => {
    const request = { result: db }
    queueMicrotask(() => request.onsuccess())
    return request
  } }
  globalThis.IDBKeyRange = { bound: (from, through) => [from, through] }
  try {
    const row = makeStudio4UserTemplate('从结果保存', '  原提示词  ')
    await assert.rejects(saveStudio4UserTemplate(row, 'https://example.test/example.png'), /效果图不可用/)
    assert.equal(transactions.length, 0)
    const saved = await saveStudio4UserTemplate(row, image)
    assert.equal(saved.hasCover, true)
    assert.equal(transactions[0].length, 2)
    assert.deepEqual(await readStudio4UserTemplates(), [saved])
    assert.equal(await readStudio4TemplateCover(row.id), image)
    await saveStudio4UserTemplate(makeStudio4UserTemplate('只改名字', row.prompt, saved))
    assert.equal(await readStudio4TemplateCover(row.id), image)
    await deleteStudio4UserTemplate(row.id)
    assert.deepEqual(await readStudio4UserTemplates(), [])
    assert.equal(await readStudio4TemplateCover(row.id), undefined)
    assert.equal(data.get(studio4HistoryImage), image)
  } finally {
    if (oldIdb === undefined) delete globalThis.indexedDB
    else globalThis.indexedDB = oldIdb
    if (oldRange === undefined) delete globalThis.IDBKeyRange
    else globalThis.IDBKeyRange = oldRange
  }
})

test('style catalog has 32 independent prompts and unique stable IDs across six media', async () => {
  const { STUDIO4_STYLE_TEMPLATES, STUDIO4_STYLE_CATEGORIES, findStudio4StyleTemplates } = await import('../src/lib/studio4StyleTemplates.ts')
  assert.equal(STUDIO4_STYLE_TEMPLATES.length, 32)
  assert.equal(new Set(STUDIO4_STYLE_TEMPLATES.map(row => row.id)).size, 32)
  assert.equal(new Set(STUDIO4_STYLE_TEMPLATES.map(row => row.category)).size, 6)
  for (const row of STUDIO4_STYLE_TEMPLATES) {
    assert.ok(STUDIO4_STYLE_CATEGORIES.includes(row.category))
    assert.ok(row.palette.every(color => /^#[a-f0-9]{6}$/i.test(color)))
    assert.ok(!row.prompt.includes('http'))
    assert.ok(row.prompt.includes('不自行更换角色身份'))
    assert.deepEqual(planStudio4({ ...studio4DefaultDraft, prompt: row.prompt }).images, [])
  }
  assert.ok(findStudio4StyleTemplates('全部', '工笔').some(row => row.id === 'style-blue-gongbi'))
  assert.ok(findStudio4StyleTemplates('手工定格', '').every(row => row.category === '手工定格'))
  assert.deepEqual(findStudio4StyleTemplates('全部', 'zz-no-result'), [])
})

test('append style keeps existing prompt byte-for-byte and refuses overflow', async () => {
  const { appendStudio4Style } = await import('../src/lib/studio4StyleTemplates.ts')
  assert.equal(appendStudio4Style('  人物\n保持原样  ', '画风'), '  人物\n保持原样  \n\n画风')
  assert.equal(appendStudio4Style(' ', '画风'), '画风')
  assert.throws(() => appendStudio4Style('字'.repeat(32000), '画风'), /超过 32000/)
})

test('Frame Atlas selects original prompt for the corresponding reference and filters locally', async () => {
  const { frameAtlasPrompt, filterFrameAtlas } = await import('../src/lib/androidFrameAtlas.ts')
  const item = {id:'test',name:'双图测试',en:'Dual',category:'二维动画',keys:['蓝'],note:'测试',colors:[],caption:'',style:'通用风格',scenes:['原图一', ' 原图二 '],video:'动态',negative:'负面',images:[{src:'a',thumb:'a'},{src:'b',thumb:'b'}]}
  assert.equal(frameAtlasPrompt(item,'scene',1),' 原图二 ')
  assert.equal(frameAtlasPrompt(item,'style',1),'通用风格')
  assert.equal(frameAtlasPrompt(item,'video'),'动态')
  assert.equal(frameAtlasPrompt(item,'negative'),'负面')
  assert.deepEqual(filterFrameAtlas([item],'全部','dual 蓝'),[item])
  assert.deepEqual(filterFrameAtlas([item],'手工定格',''),[])
})

test('Frame Atlas reads bounded image chunks without changing original bytes or mime', async () => {
  const { readFrameAtlasImage } = await import('../src/lib/androidFrameAtlas.ts')
  const first = Buffer.alloc(192 * 1024, 1), second = Buffer.from([2,3,4,5])
  const calls = []
  const bridge = {readFrameAtlasImage: async input => {
    calls.push(input)
    return {data:(input.offset === 0 ? first : second).toString('base64'),mime:'image/webp',nextOffset:input.offset === 0 ? first.length : null}
  }}
  const result = await readFrameAtlasImage(bridge,'rev','frame-atlas-main/images/a.webp')
  assert.equal(result,'data:image/webp;base64,'+Buffer.concat([first,second]).toString('base64'))
  assert.equal(calls.length,2)
  await assert.rejects(readFrameAtlasImage({readFrameAtlasImage:async()=>({data:'AAAA',mime:'text/html',nextOffset:null})},'rev','bad'))
  await assert.rejects(readFrameAtlasImage({readFrameAtlasImage:async()=>({data:'AAAA',mime:'image/png',nextOffset:2})},'rev','bad'))
})
