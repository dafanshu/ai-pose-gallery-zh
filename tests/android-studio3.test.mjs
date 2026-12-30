import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStudio3Record, deleteStudio3History, readStudio3Draft, writeStudio3Draft, readStudio3History, readStudio3HistoryImage, saveStudio3History, generateStudio3, planStudio3, resolveStudio3PromptVersion, studio3PromptLabel, TURNAROUND_PROMPT, TURNAROUND_SIZE } from '../src/lib/androidStudio3.ts'

import { studio3BackupMetadata } from '../src/lib/remoteBackupMetadata.ts'

const master = { id: 'chosen-master-v2', bytes: 513 }
const otherSource = { id: 'other', bytes: 74 }
const masterImage = 'data:image/jpeg;base64,/9j/AA=='
const png = 'data:image/png;base64,iVBORw0KGgo='

test('asymmetric poses keep relative head rotation, limb sides, and the planted leg', () => {
  assert.match(TURNAROUND_PROMPT, /正面 0°、人物左侧的正侧面 90°、正背面 180°/)
  assert.match(TURNAROUND_PROMPT, /保持头部相对肩胸的转角/)
  assert.match(TURNAROUND_PROMPT, /不镜像、不换左右手或支撑腿/)
  assert.match(TURNAROUND_PROMPT, /同一套服饰、鞋袜、配饰/)
  assert.match(TURNAROUND_PROMPT, /半身母版只做同范围的三视图/)
  assert.match(TURNAROUND_PROMPT, /不加新开口/)
})

test('uses the selected version master only, ignores separate identity, shape and outfit references', async () => {
  const plan = planStudio3(master, {
    provider: 'qwen', model: 'qwen-image-3.0', quality: 'high',
    identity: otherSource, shape: otherSource, outfit: otherSource, pose: otherSource,
  })
  let requested = 0
  const output = await generateStudio3(plan, async input => {
    assert.deepEqual(input, master)
    return masterImage
  }, async request => {
    requested++
    assert.deepEqual(request, { provider: 'qwen', model: 'qwen-image-3.0', quality: 'high',
      prompt: TURNAROUND_PROMPT, size: TURNAROUND_SIZE, images: [masterImage] })
    return { dataUrl: png }
  })
  assert.equal(requested, 1)
  assert.equal(output, png)
})

test('camera-locked mode changes only the camera and framing text, not the request settings or references', async () => {
  const original = planStudio3(master)
  const variant = planStudio3(master, undefined, 'camera_locked')
  const originalParts = original.prompt.split('\n\n')
  const variantParts = variant.prompt.split('\n\n')
  assert.deepEqual(variantParts.flatMap((section, index) => section !== originalParts[index] ? [index] : []), [1, 5])
  assert.match(variant.prompt, /人物自身左侧的正侧面 90°/)
  assert.match(variant.prompt, /骨盆解剖前方在地面上的投影定义 0°/)
  assert.match(variant.prompt, /相同高度、距离、焦距和俯仰/)
  assert.match(variant.prompt, /半身母版保持同类景别/)
  const requests = []
  for (const plan of [original, variant]) {
    await generateStudio3(plan, async () => masterImage, async request => {
      requests.push(request)
      return { dataUrl: png }
    })
  }
  const [{ prompt: v1, ...req1 }, { prompt: v2, ...req2 }] = requests
  assert.notEqual(v1, v2)
  assert.deepEqual(req1, req2)
  assert.equal('promptVersion' in req2, false)
  const item = createStudio3Record('character-3', '人物', 4, variant)
  assert.equal(item.snapshot.promptVersion, 'camera_locked')
  assert.equal(item.prompt, v2)
  const metadata = await studio3BackupMetadata(item, 1065)
  assert.equal(metadata.form.promptVersion, 'camera_locked')
  assert.equal(metadata.generation.finalPrompt, v2)
  assert.equal(studio3PromptLabel(), 'V1 · 原版')
  assert.equal(resolveStudio3PromptVersion('unknown'), 'original')
})

test('invalid input cannot trigger remote generation; rejection never retries', async () => {
  assert.throws(() => planStudio3(undefined), /母版/)
  assert.throws(() => planStudio3({ id: 'large', bytes: 6 * 1024 * 1024 }), /大小/)
  const plan = planStudio3(master)
  assert.equal(plan.provider, 'gpt')
  await assert.rejects(generateStudio3(plan, async () => 'https://example.invalid/photo', () => assert.fail('must not generate')), /母版/)
  let count = 0
  await assert.rejects(generateStudio3(plan, async () => masterImage, async () => {
    count++
    throw Error('provider rejected')
  }), /provider rejected/)
  assert.equal(count, 1)
})

test('Studio 3 backup captures the exact prompt and settings, with only an opaque master reference', async () => {
  const plan = planStudio3({ ...master, id: 'https://private.invalid/token=secret' }, { provider: 'qwen', quality: 'high' })
  const item = createStudio3Record('character-3', '人物', 4, plan)
  const metadata = await studio3BackupMetadata(item, 1059)
  assert.equal(metadata.source, 'studio3')
  assert.equal(metadata.historyId, item.id)
  assert.deepEqual(metadata.form.character, { assetId: 'character-3', name: '人物', version: 4 })
  assert.match(metadata.form.slots.master.refId, /^ref-[a-f0-9]{64}$/)
  assert.deepEqual(metadata.generation, { provider: 'qwen', model: plan.model, finalPrompt: plan.prompt,
    params: { n: 1, watermark: true, responseFormat: 'b64_json' } })
  assert.doesNotMatch(JSON.stringify(metadata), /secret|data:image|private.invalid/)
  const legacy = await studio3BackupMetadata({ ...item, snapshot: undefined }, null)
  assert.equal(legacy.generation.model, 'unknown')
  assert.deepEqual(legacy.generation.params, {})
  assert.equal(legacy.form.slots.master, null)
})

test('Studio 3 migrates its old image, retains all history, and deletes only the selected record', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  const storage = new Map()
  let failNextWrite = false
  const legacy = { id: 'legacy', assetName: '旧结果', version: 1, createdAt: 1, dataUrl: png }
  const legacyKey = 'android_studio3_turnaround:last'
  storage.set(legacyKey, legacy)
  const request = result => {
    const req = { result }
    queueMicrotask(() => req.onsuccess?.())
    return req
  }
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: () => request({
    close() {},
    transaction: (_store, mode) => {
      const changes = []
      const tx = { objectStore: () => ({
        get: key => request(storage.get(key)),
        put: (value, key) => changes.push(() => storage.set(key, structuredClone(value))),
        delete: key => changes.push(() => storage.delete(key)),
      }) }
      if (mode === 'readwrite') queueMicrotask(() => {
        if (failNextWrite) {
          failNextWrite = false
          tx.error = new Error('storage full')
          tx.onabort?.()
        } else {
          changes.forEach(apply => apply())
          tx.oncomplete?.()
        }
      })
      return tx
    },
  }) } })
  t.after(() => { if (original) Object.defineProperty(globalThis, 'indexedDB', original); else delete globalThis.indexedDB })
  assert.equal(await readStudio3Draft(), undefined)
  const draft = { assetId: 'character', version: 1, promptVersion: 'camera_locked' }
  await writeStudio3Draft(draft)
  assert.deepEqual(await readStudio3Draft(), draft)
  let history = await readStudio3History()
  assert.equal(history.length, 1)
  assert.equal(history[0].prompt, TURNAROUND_PROMPT)
  assert.equal(history[0].snapshot, undefined)
  assert.equal(history[0].dataUrl, undefined)
  assert.equal(await readStudio3HistoryImage('legacy'), png)
  assert.equal(storage.has(legacyKey), false)
  assert.deepEqual(await readStudio3History(), history)
  const stale = history
  for (let i = 1; i <= 65; i++) {
    const row = { ...createStudio3Record('character', '人物', i, planStudio3(master)), id: 'record-' + i }
    if (i % 2 === 0) row.composition = { assetId: 'character', masterId: master.id, leftId: 'left', rearId: 'rear' }
    history = await saveStudio3History(stale, row, png + i, [[`queued-${i}`, png]])
    assert.equal(history.length, i + 1)
  }
  assert.equal(history[0].id, 'record-65')
  assert.equal(await readStudio3HistoryImage('legacy'), png)
  assert.equal(await readStudio3HistoryImage('record-1'), png + 1)
  assert.deepEqual(await readStudio3History(), history)
  const { listAndroidResults } = await import('../src/lib/androidResults.ts')
  assert.equal(listAndroidResults([], [], await readStudio3History()).length, 66)
  failNextWrite = true
  const failed = { ...history[0], id: 'failed-write' }
  await assert.rejects(saveStudio3History(history, failed, png), /storage full/)
  assert.deepEqual(await readStudio3History(), history)
  assert.equal(await readStudio3HistoryImage('failed-write'), undefined)
  assert.equal(await readStudio3HistoryImage('record-1'), png + 1)
  history = await deleteStudio3History(stale, 'record-65')
  assert.equal(history.length, 65)
  assert.equal(await readStudio3HistoryImage('record-65'), undefined)
  assert.equal(storage.get('queued-65'), png)
  assert.equal(await readStudio3HistoryImage('record-30'), png + 30)
  assert.equal(await readStudio3HistoryImage('legacy'), png)
  assert.deepEqual(await readStudio3History(), history)
})

test('generated card uses one master and one request, labels its history and resolves the original archive target', async () => {
  const {CHARACTER_CARD_PROMPT, studio3ResultLabel} = await import('../src/lib/androidStudio3.ts')
  const {archiveTarget} = await import('../src/lib/androidCharacterArchive.ts')
  const plan = planStudio3(master, undefined, 'camera_locked', 'character_card')
  assert.equal(plan.prompt, CHARACTER_CARD_PROMPT)
  assert.match(plan.prompt,/不换装、不改妆、不添加新饰物/)
  assert.match(plan.prompt,/大幅头肩肖像[\s\S]*四分之三侧面[\s\S]*妆容的眼唇特写/)
  assert.match(plan.prompt,/半身母版保持半身景别/)
  const sections = plan.prompt.split('\n\n')
  assert.equal(sections.length, 6)
  assert.match(sections[2], /^形体校准：.*髋至膝和膝至踝.*服装腰头不是骨盆位置.*臀胯横向宽度.*轮廓.*等比缩放/)
  assert.match(sections[3], /^版式：暖白底，细线分栏。左栏约三分之一宽.*大幅头肩肖像.*右栏约三分之二宽.*正面、四分之三侧面、人物左正侧面、背面/)
  assert.match(sections[4], /^底部排三张小窗：原有妆容的眼唇特写、原有发型或发饰细节、原有服装领口或面料细节。另放 3 至 4 枚/)
  assert.doesNotMatch(plan.prompt, /母版视角|补绘分格|新增原图列/)
  const requests=[]
  const output=await generateStudio3(plan, async input => {
    assert.deepEqual(input,master)
    return masterImage
  }, async request => { requests.push(request); return {dataUrl:png} })
  assert.equal(output,png)
  assert.equal(requests.length,1)
  assert.deepEqual(requests[0].images,[masterImage])
  assert.equal(requests[0].prompt,CHARACTER_CARD_PROMPT)
  assert.equal(requests[0].kind,undefined)
  assert.equal(requests[0].promptVersion,undefined)
  const item = createStudio3Record('same-asset','定稿角色',2,plan)
  assert.equal(item.kind,'character_card')
  assert.equal(studio3ResultLabel(item),'角色设定卡')
  const assets=[{id:'same-asset',name:'定稿角色',versions:[{number:2,master}]}]
  assert.deepEqual(archiveTarget(assets,item), {assetId: 'same-asset',version: 2,masterId: master.id,name: '定稿角色'})
  assert.ok(archiveTarget(assets,createStudio3Record('same-asset','定稿角色',2,planStudio3(master))))
  const backedUp = await studio3BackupMetadata(item,1087)
  assert.equal(backedUp.form.output,'character_card')
  assert.equal(backedUp.form.promptVersion,undefined)
})

test('history reference generates from one image without binding the result to an existing mother asset', async () => {
  const { archiveTarget } = await import('../src/lib/androidCharacterArchive.ts')
  const plan = planStudio3(otherSource, undefined, undefined, 'character_card')
  const source = { id: 'studio4:history-a', label: '合成台 4 历史参考图' }
  const item = createStudio3Record('', source.label, 0, plan, source)
  assert.deepEqual(item.historySource, source)
  assert.equal(item.snapshot.masterId, otherSource.id)
  assert.equal(item.snapshot.assetId, '')
  assert.equal(archiveTarget([{ id: '', versions: [{ number: 0, master: otherSource }] }], item), undefined)
  const metadata = await studio3BackupMetadata(item, 1108)
  assert.equal(metadata.form.character, undefined)
  assert.equal(metadata.form.output, 'character_card')
  await generateStudio3(plan, async image => {
    assert.equal(image.id, otherSource.id)
    return masterImage
  }, async request => {
    assert.deepEqual(request.images, [masterImage])
    assert.equal(request.prompt, item.prompt)
    return { dataUrl: png }
  })
})
