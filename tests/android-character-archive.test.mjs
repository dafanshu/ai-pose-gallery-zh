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
})


test('preview sequence contains only approved views in front, side, rear order', () => {
  const back = { id: 'back', angle: 'rear' }
  const front = { id: 'front', angle: 'front' }
  const side = { id: 'side', angle: 'left' }
  const sheet = { id: 'source', createdAt: 1, views: [back, front] }
  assert.deepEqual(orderedArchiveViews(sheet).map(view => [view.label, view.image.id]), [['正面', 'front'], ['背面', 'back']])
  assert.deepEqual(orderedArchiveViews({ ...sheet, views: [back, front, side] }).map(view => view.key), ['front', 'left', 'rear'])
})
