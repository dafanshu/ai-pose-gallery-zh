import assert from 'node:assert/strict'
import { test } from 'node:test'
import { archivePanelBounds, archiveTarget, archiveVersionPrefix, orderedArchiveViews, readCharacterArchive, readCharacterArchiveImage, saveCharacterArchive } from '../src/lib/androidCharacterArchive.ts'

const image = { id: 'master-1', bytes: 40 }
const master1 = { number: 1, master: image }
const master2 = { number: 2, master: { ...image, id: 'master-2' } }
const asset = { id: 'person:1', name: '参考角色', versions: [master1, master2] }
const item = { id: 'source-1', version: 1, createdAt: 1, snapshot: { assetId: asset.id, masterId: image.id } }

test('archive grouping follows the original recorded version and exact master; legacy or removed versions cannot be attached', () => {
  assert.deepEqual(archiveTarget([asset], item), { assetId: asset.id, version: 1, masterId: image.id, name: asset.name })
  assert.equal(archiveTarget([asset], { ...item, version: 2 }), undefined)
  assert.equal(archiveTarget([asset], { ...item, snapshot: undefined }), undefined)
  assert.equal(archiveTarget([], item), undefined)
  const target = archiveTarget([asset], item)
  assert.notEqual(archiveVersionPrefix(target), archiveVersionPrefix({ ...target, version: 2 }))
  assert.notEqual(archiveVersionPrefix(target), archiveVersionPrefix({ ...target, masterId: 'other' }))
})

test('history-based results require an explicit existing destination and cannot redirect mother-sourced results', () => {
  const historical = { ...item, version: 0, historySource: { id: 'studio4:abc', label: '历史参考图' } }
  const manual = { assetId: asset.id, version: 2, masterId: master2.master.id }
  assert.equal(archiveTarget([asset], historical), undefined)
  assert.deepEqual(archiveTarget([asset], historical, manual), { ...manual, name: asset.name })
  assert.equal(archiveTarget([asset], historical, { ...manual, masterId: image.id }), undefined)
  assert.equal(archiveTarget([asset], historical, { ...manual, assetId: 'deleted' }), undefined)
  assert.equal(archiveTarget([asset], historical, { ...manual, version: 3 }), undefined)
  assert.deepEqual(archiveTarget([asset], item, manual), archiveTarget([asset], item))
})

test('three crops cover the original dimensions exactly with odd widths and preserve height', () => {
  assert.deepEqual([0, 1, 2].map(i => archivePanelBounds(1537, 1024, i)), [
    { x: 0, width: 512, height: 1024 }, { x: 512, width: 513, height: 1024 }, { x: 1025, width: 512, height: 1024 },
  ])
  assert.throws(() => archivePanelBounds(1024, 1536, 0), /横版/)
  assert.throws(() => archivePanelBounds(1536, 1024, 3), /横版/)
})

test('archives selected views or a complete card atomically and independently of history', async t => {
  const values = new Map()
  const writes = []
  const crops = []
  const restore = (key, value) => {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => { if (prior) Object.defineProperty(globalThis, key, prior); else delete globalThis[key] })
  }
  const req = result => { const r = { result }; queueMicrotask(() => r.onsuccess?.()); return r }
  restore('indexedDB', { open: () => req({
    close() {},
    transaction: (_store, mode) => {
      const tx = { objectStore: () => ({
        get: key => req(values.get(key)),
        getAll: range => req([...values.entries()].filter(([key]) => key >= range[0] && key <= range[1]).map(([,v]) => v)),
        put: (value, key) => { writes.push(key); values.set(key, structuredClone(value)) },
      }) }
      if (mode === 'readwrite') queueMicrotask(() => tx.oncomplete?.())
      return tx
    },
  }) })
  restore('IDBKeyRange', { bound: (start, end) => [start, end] })
  const data = n => 'data:image/png;base64,' + btoa(String.fromCharCode(137,80,78,71,13,10,26,10,n))
  restore('Image', class { naturalWidth = 1537; naturalHeight = 1024; async decode() {} })
  restore('document', { createElement: () => ({
    getContext: () => ({ drawImage: (...args) => { if (args.length === 9) crops.push(args[1]) }, fillRect() {} }),
    toDataURL: () => data(crops.length),
  }) })
  const historyKey = 'android_studio3_turnaround:result:source-1'
  values.set(historyKey, data(0))
  assert.equal(await saveCharacterArchive([asset], item, data(0), ['front']), 'saved')
  assert.equal(writes.length, 3)
  assert.equal(await saveCharacterArchive([asset], item, data(0), ['front']), 'exists')
  assert.deepEqual((await readCharacterArchive(asset, master1))[0].views.map(view => view.angle), ['front'])
  assert.equal(await saveCharacterArchive([asset], item, data(0)), 'saved')
  assert.deepEqual(crops, [0, 512, 1025])
  assert.equal(writes.length, 8)
  assert.equal(await saveCharacterArchive([asset], item, data(0)), 'exists')
  assert.equal(writes.length, 8)
  assert.equal(values.get(historyKey), data(0))
  values.delete(historyKey)
  const [saved] = await readCharacterArchive(asset, master1)
  assert.equal(saved.views.length, 3)
  assert.deepEqual(saved.views.map(view => view.angle), ['front','left','rear'])
  assert.equal(await readCharacterArchiveImage(saved.views[2]), data(3))
  assert.deepEqual(await readCharacterArchive(asset, master2), [])
  await assert.rejects(saveCharacterArchive([asset], { ...item, snapshot: undefined }, data(0)), /原母版版本/)
  assert.equal(writes.length, 8)

  const itemCard = { ...item, id: 'card-1', kind: 'character_card', createdAt: 2 }
  const cardHistoryKey = 'android_studio3_turnaround:result:card-1'
  const cardUrl = data(8)
  values.set(cardHistoryKey, cardUrl)
  assert.equal(await saveCharacterArchive([asset], itemCard, cardUrl, []), 'saved')
  assert.equal(writes.length, 11)
  assert.equal(await saveCharacterArchive([asset], itemCard, cardUrl, []), 'exists')
  assert.equal(writes.length, 11)
  assert.deepEqual(crops, [0, 512, 1025])
  values.delete(cardHistoryKey)
  const [card, views] = await readCharacterArchive(asset, master1)
  assert.equal(card.id, itemCard.id)
  assert.deepEqual(card.views, [])
  assert.equal(await readCharacterArchiveImage(card.card), cardUrl)
  assert.ok(await readCharacterArchiveImage(card.card, true))
  assert.equal(views.id, item.id)
  assert.deepEqual(await readCharacterArchive(asset, master2), [])
  await assert.rejects(saveCharacterArchive([asset], { ...itemCard, id: 'broken-card' }, 'invalid'), /角色卡原图/)
  assert.equal(writes.length, 11)

  const manual = { assetId: asset.id, version: 2, masterId: master2.master.id }
  const historic = { ...item, id: 'history-turnaround', version: 0, historySource: { id: 'studio1:source', label: '历史参考图' } }
  const historicCard = { ...historic, id: 'history-card', kind: 'character_card' }
  const unchanged = structuredClone(historic)
  const originalArchive = await readCharacterArchive(asset, master1)
  await assert.rejects(saveCharacterArchive([asset], historic, data(0)), /目标母版版本/)
  await assert.rejects(saveCharacterArchive([asset], historicCard, cardUrl, [], { ...manual, masterId: 'removed' }), /目标母版版本/)
  assert.equal(writes.length, 11)
  assert.equal(await saveCharacterArchive([asset], historic, data(0), ['left'], manual), 'saved')
  assert.equal(await saveCharacterArchive([asset], historic, data(0), ['left'], manual), 'exists')
  assert.equal(await saveCharacterArchive([asset], historic, data(0), ['rear'], manual), 'saved')
  assert.equal(await saveCharacterArchive([asset], historicCard, cardUrl, [], manual), 'saved')
  assert.equal(await saveCharacterArchive([asset], historicCard, cardUrl, [], manual), 'exists')
  const manualArchive = await readCharacterArchive(asset, master2)
  const savedViews = manualArchive.find(sheet => sheet.id === historic.id)
  const savedCard = manualArchive.find(sheet => sheet.id === historicCard.id)
  assert.deepEqual(savedViews.views.map(view => view.angle), ['left', 'rear'])
  assert.deepEqual(savedCard.views, [])
  assert.equal(await readCharacterArchiveImage(savedCard.card), cardUrl)
  assert.deepEqual(await readCharacterArchive(asset, master1), originalArchive)
  assert.deepEqual(historic, unchanged)
  assert.deepEqual(asset.versions, [master1, master2])
})


test('preview sequence contains only approved views in front, side, rear order', () => {
  const back = { id: 'back', angle: 'rear' }
  const front = { id: 'front', angle: 'front' }
  const side = { id: 'side', angle: 'left' }
  const sheet = { id: 'source', createdAt: 1, views: [back, front] }
  assert.deepEqual(orderedArchiveViews(sheet).map(view => [view.label, view.image.id]), [['正面', 'front'], ['背面', 'back']])
  assert.deepEqual(orderedArchiveViews({ ...sheet, views: [back, front, side] }).map(view => view.key), ['front', 'left', 'rear'])
})

test('single-view edits crop the selected panel, accept optional local guidance, and append only on acceptance', async t => {
  const { cropStudio3View, generateStudio3ViewEdit, planStudio3ViewEdit } = await import('../src/lib/androidStudio3ViewEdit.ts')
  const { appendCharacterArchiveView } = await import('../src/lib/androidCharacterArchive.ts')
  const data = n => 'data:image/png;base64,' + btoa(String.fromCharCode(137,80,78,71,13,10,26,10,n))
  const values = new Map()
  const crops = []
  const writes = []
  const req = result => { const r = { result }; queueMicrotask(() => r.onsuccess?.()); return r }
  const mock = (key, value) => {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key] })
  }
  mock('Image', class { naturalWidth = 1537; naturalHeight = 1024; async decode() {} })
  mock('document', { createElement: () => ({
    getContext: () => ({ drawImage: (...args) => { if (args.length === 9) crops.push(args.slice(1)) }, fillRect() {} }),
    toDataURL: () => data(crops.length),
  }) })
  mock('indexedDB', { open: () => req({
    close() {},
    transaction: (_store, mode) => {
      const tx = { objectStore: () => ({
        get: key => req(values.get(key)),
        getAll: range => req([...values].filter(([key]) => key >= range[0] && key <= range[1]).map(([,v]) => v)),
        put: (value, key) => { writes.push(key); values.set(key, structuredClone(value)) },
      }) }
      if (mode === 'readwrite') queueMicrotask(() => tx.oncomplete?.())
      return tx
    },
  }) })
  mock('IDBKeyRange', { bound: (start, end) => [start, end] })

  await saveCharacterArchive([asset], item, data(0))
  const [original] = await readCharacterArchive(asset, master1)
  crops.length = 0
  const viewImages = []
  for (const angle of ['front', 'left', 'rear']) {
    const cropped = await cropStudio3View(data(0), angle)
    const plan = planStudio3ViewEdit(cropped, angle, '微调腰侧', { provider: 'gpt', quality: 'high' })
    assert.equal(plan.size, '1024x1536')
    assert.match(plan.prompt, /微调腰侧/)
    assert.match(plan.prompt, /保留原有身份、发型、姿态/)
    assert.match(plan.prompt, /不改变穿搭、剪裁/)
    let emitted = 0
    assert.equal(await generateStudio3ViewEdit(plan, cropped.image, async request => {
      emitted++
      assert.deepEqual(request.images, [cropped.image])
      assert.notEqual(request.images[0], data(0))
      return { dataUrl: data(99) }
    }), data(99))
    assert.equal(emitted, 1)
    viewImages.push(cropped.image)
  }
  assert.equal(new Set(viewImages).size, 3)
  assert.deepEqual(crops.map(x => x.slice(0, 4)), [[0, 0, 512, 1024], [512, 0, 513, 1024], [1025, 0, 512, 1024]])
  assert.equal(writes.length, 7, 'generating does not archive a candidate')
  assert.throws(() => planStudio3ViewEdit({ image: data(1), width: 512, height: 1024 }, 'front', ' '), /请输入/)
  await assert.rejects(cropStudio3View('https://example.invalid/photo', 'front'), /原图/)
  const rear = { image: viewImages[2], width: 512, height: 1024 }
  const detail = data(55)
  const pictureOnly = planStudio3ViewEdit(rear, 'rear', ' ', { provider: 'gemini' }, detail)
  assert.match(pictureOnly.prompt, /图2仅提供局部形体参考/)
  assert.match(pictureOnly.prompt, /不能确认部位或形体时保持图1原样/)
  assert.doesNotMatch(pictureOnly.prompt, /局部形体调整：/)
  const mixed = planStudio3ViewEdit(rear, 'rear', '只微调髋外侧弧度', undefined, detail)
  assert.match(mixed.prompt, /以文字指定的部位和修改方向为准/)
  assert.match(mixed.prompt, /只微调髋外侧弧度/)
  for (const plan of [pictureOnly, mixed]) {
    assert.equal(await generateStudio3ViewEdit(plan, rear.image, async request => {
      assert.deepEqual(request.images, [rear.image, detail])
      assert.equal(request.detailReference, undefined, 'only the ordered images carry the attachment')
      assert.equal(request.provider, plan.provider)
      return { dataUrl: data(99) }
    }), data(99))
  }
  assert.throws(() => planStudio3ViewEdit(rear, 'rear', '微调', undefined, 'https://example.invalid/detail'), /局部参考图须/)
  assert.throws(() => planStudio3ViewEdit(rear, 'rear', '长'.repeat(601), undefined, detail), /600 字/)
  assert.equal(writes.length, 7, 'references and candidate results are not written before acceptance')

  const edited = { id: 'new-left', angle: 'left', image: data(99), prompt: '局部体型', model: 'test' }
  await assert.rejects(appendCharacterArchiveView([asset], item, { ...edited, id: item.id }), /未收录/)
  await assert.rejects(appendCharacterArchiveView([asset], { ...item, kind: 'character_card' }, edited), /未收录/)
  await assert.rejects(appendCharacterArchiveView([asset], { ...item, version: 2 }, edited), /未收录/)
  assert.equal(await appendCharacterArchiveView([asset], item, edited), 'saved')
  assert.equal(await appendCharacterArchiveView([asset], item, edited), 'exists')
  assert.equal(writes.length, 10)
  const [added, unchanged] = await readCharacterArchive(asset, master1)
  assert.deepEqual(unchanged, original)
  assert.deepEqual(added.views.map(view => view.angle), ['left'])
  assert.equal(await readCharacterArchiveImage(added.views[0]), data(99))
  assert.deepEqual(added.viewEdit, { sourceId: item.id, prompt: edited.prompt, model: edited.model })
  assert.deepEqual(await readCharacterArchive(asset, master2), [])
})

test('studio three compares full previews at an equal height even if the new canvas is wider', async () => {
  const { studio3ComparisonImageFraction } = await import('../src/lib/androidStudio3ViewEdit.ts')
  assert.equal(studio3ComparisonImageFraction(0.5), 1)
  assert.equal(studio3ComparisonImageFraction(0.5, 0.5), 1)
  assert.equal(studio3ComparisonImageFraction(0.5, 0.25), 1)
  assert.equal(studio3ComparisonImageFraction(0.5, 1), 0.5)
  assert.equal(studio3ComparisonImageFraction(0.5, 1.5) * 1.5, 0.5)
})
