import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deleteAndroidResult } from '../src/lib/androidResults.ts'
import { readStudio2 } from '../src/lib/androidFixedCharacter.ts'
import { readStudio3History, readStudio3HistoryImage } from '../src/lib/androidStudio3.ts'
import { readStudio4History, readStudio4HistoryImage } from '../src/lib/androidStudio4.ts'

// Model transaction commit/failure, keeping all writes staged until commit.
function memoryIdb(data) {
  let fail = false
  const db = { close() {}, transaction(_name, mode) {
    const changes = []
    const req = result => {
      const request = { result }
      queueMicrotask(() => request.onsuccess?.())
      return request
    }
    const tx = { objectStore: () => ({
      get: key => req(data.get(key)),
      getAll: ([from, to]) => req([...data].filter(([key]) => key >= from && key <= to).map(([, value]) => value)),
      put: (value, key) => changes.push(() => data.set(key, value)),
      delete: key => changes.push(() => data.delete(key)),
    }) }
    queueMicrotask(() => {
      if (mode === 'readwrite' && fail) {
        fail = false
        tx.error = Error('test storage failure')
        tx.onabort?.()
      } else {
        changes.forEach(change => change())
        tx.oncomplete?.()
      }
    })
    return tx
  } }
  const old = globalThis.indexedDB, oldRange = globalThis.IDBKeyRange
  globalThis.indexedDB = { open: () => {
    const request = { result: db }
    queueMicrotask(() => request.onsuccess())
    return request
  } }
  globalThis.IDBKeyRange = { bound: (from, to) => [from, to] }
  return { failNextWrite: () => { fail = true }, restore: () => {
    if (old === undefined) delete globalThis.indexedDB
    else globalThis.indexedDB = old
    if (oldRange === undefined) delete globalThis.IDBKeyRange
    else globalThis.IDBKeyRange = oldRange
  } }
}
const fixedKey = 'android_studio2_personal_v1'
const viewPrefix = 'android_studio3_turnaround:'
const textPrefix = 'android_studio4:'
const pic = 'data:image/png;base64,AAAA'
const row = id => ({ id, createdAt: 1 })
const src = source => ({ source, item: row('same') })
const noOrdinary = () => { throw Error('incorrect ordinary deletion') }

test('all four results delete by source even when IDs match, preserving saved assets, draft and other histories', async () => {
  const assets = [{ id: 'asset', versions: [{ master: { id: 'same' } }] }]
  const draft = { assetId: 'asset' }
  const template = { id: 'same', hasCover: true }
  const data = new Map([
    [fixedKey, { schema: 1, assets, history: [row('same'), row('other')] }],
    [fixedKey + ':draft', draft], [fixedKey + ':image:same', pic], [fixedKey + ':thumb:same', pic],
    [viewPrefix + 'history:v1', [row('same'), row('other')]], [viewPrefix + 'result:same', pic],
    [viewPrefix + 'result:other', pic], [viewPrefix + 'draft:v1', draft],
    [textPrefix + 'record:same', row('same')], [textPrefix + 'image:same', pic],
    [textPrefix + 'record:other', row('other')], [textPrefix + 'image:other', pic],
    [textPrefix + 'template:same', template], [textPrefix + 'template-cover:same', pic],
    [textPrefix + 'attachments:v1', [{ id: 'same', url: pic }]],
    ['unrelated-archive', pic], ['unrelated-backup', pic],
  ])
  const mock = memoryIdb(data)
  try {
    const ordinary = []
    await deleteAndroidResult(src('studio'), async id => { ordinary.push(id) })
    assert.deepEqual(ordinary, ['same'])
    assert.equal(data.get(textPrefix + 'image:same'), pic)
    await deleteAndroidResult(src('studio4'), noOrdinary)
    assert.deepEqual((await readStudio4History()).map(x => x.id), ['other'])
    assert.equal(await readStudio4HistoryImage('same'), undefined)
    assert.deepEqual((await readStudio2()).history.map(x => x.id), ['same','other'])
    assert.deepEqual((await readStudio3History()).map(x => x.id), ['same','other'])
    await deleteAndroidResult(src('studio2'), noOrdinary)
    assert.deepEqual((await readStudio2()).history.map(x => x.id), ['other'])
    assert.deepEqual((await readStudio2()).assets, assets)
    assert.deepEqual((await readStudio2()).draft, draft)
    assert.equal(data.get(fixedKey + ':image:same'), pic)
    assert.equal(data.get(fixedKey + ':thumb:same'), pic)
    await deleteAndroidResult(src('studio3'), noOrdinary)
    assert.deepEqual((await readStudio3History()).map(x => x.id), ['other'])
    assert.equal(await readStudio3HistoryImage('same'), undefined)
    assert.deepEqual(data.get(textPrefix + 'template:same'), template)
    assert.equal(data.get(textPrefix + 'template-cover:same'), pic)
    assert.deepEqual(data.get(textPrefix + 'attachments:v1'), [{ id:'same',url:pic }])
    assert.equal(data.get('unrelated-archive'), pic)
    assert.equal(data.get('unrelated-backup'), pic)
    assert.equal(data.get(viewPrefix + 'result:other'), pic)
    assert.equal(data.get(textPrefix + 'image:other'), pic)
  } finally { mock.restore() }
})

test('legacy studio3 deletion migrates and removes the selected record so it cannot reappear', async () => {
  const data = new Map([[viewPrefix + 'last', { ...row('same'), dataUrl: pic }]])
  const mock = memoryIdb(data)
  try {
    assert.deepEqual((await readStudio3History({migrateLegacy:false})).map(x => x.id), ['same'])
    await deleteAndroidResult(src('studio3'), noOrdinary)
    assert.deepEqual(await readStudio3History({migrateLegacy:false}), [])
    assert.equal(await readStudio3HistoryImage('same', true), undefined)
    assert.equal(data.has(viewPrefix + 'last'), false)
  } finally { mock.restore() }
})

test('failed storage transaction rejects and retains studio4 metadata and original image', async () => {
  const data = new Map([[textPrefix+'record:same',row('same')],[textPrefix+'image:same',pic]])
  const mock = memoryIdb(data)
  try {
    mock.failNextWrite()
    await assert.rejects(deleteAndroidResult(src('studio4'), noOrdinary), /test storage failure/)
    assert.deepEqual((await readStudio4History()).map(x => x.id), ['same'])
    assert.equal(await readStudio4HistoryImage('same'), pic)
    await deleteAndroidResult(src('studio4'), noOrdinary)
    assert.deepEqual(await readStudio4History(), [])
  } finally { mock.restore() }
})
