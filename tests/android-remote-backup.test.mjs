import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultBodyProfile } from '../src/lib/bodyProfile.ts'
import { historyBackupId, studioBackupMetadata, studio2BackupMetadata } from '../src/lib/remoteBackupMetadata.ts'
import { androidStudio } from '../src/lib/androidStudio.ts'
import { backupHistoryNow, backgroundRetryAt, hasConfirmedBackupMark, remoteBackupEntries, retryBlockedBackups, runRemoteBackups, setRemoteBackupStatus, subscribeConfirmedBackupMarks } from '../src/lib/androidRemoteBackup.ts'

const item = { id: '11111111-1111-4111-8111-111111111111', createdAt: Date.UTC(2026, 10, 30), prompt: '最终提示词' }

test('ordinary backup is allowlisted, keeps snapshot and uses actual native request fields', async () => {
  const data = await studioBackupMetadata({
    ...item, model: 'qwen-image-3.0-pro', provider: 'qwen', imageUrl: 'data:image/png;base64,SECRET_IMAGE',
    snapshot: {
      recipe: { portrait: { id: 'https://signed.invalid/private?token=secret', 原图: 'file:///internal/ref' },
        costume: { id: 'costume-1', selectedView: 'back' }, pose: null, bodyProfile: { ...defaultBodyProfile(true), headRatio: 8.2, secret: 'hidden' },
        extraImages: [{ id: 'extra-1', useFeatures: '袖口', excludeFeatures: '脸', cropUrl: 'data:image/png;base64,CROP',
          bodyOverrides: ['chestShape', 'unexpected'], url: 'file:///private/reference' }], workflowImages: { a: 'hidden' } },
      submittedExtraOffsets: [], customPrompt: '用户填写',
      settings: { gptParams: { size: '1024x1536', quality: 'high' }, stylePreset: '自然写实', apiKey: 'hidden' },
      models: { qwen: { apiKey: 'hidden', baseUrl: 'https://provider.invalid' } },
    },
  }, 1042)
  assert.equal(data.appVersionCode, 1042)
  assert.equal(data.source, 'studio')
  assert.equal(data.historyId, item.id)
  assert.equal(data.generation.finalPrompt, item.prompt)
  assert.deepEqual(data.generation.params, { n: 1, watermark: true, responseFormat: 'b64_json' })
  assert.match(data.form.slots.portrait.refId, /^ref-[a-f0-9]{64}$/)
  assert.equal(data.form.bodyProfile.headRatio, 8.2)
  assert.deepEqual(data.form.extras[0], { refId: 'extra-1', include: '袖口', exclude: '脸', useAsPose: false,
    hasCrop: true, sent: false, bodyOverrides: { chestShape: true } })
  assert.doesNotMatch(JSON.stringify(data), /secret|hidden|file:|data:image|provider.invalid|cropUrl|baseUrl/)
})

test('ordinary remote metadata records back-to-front only for the confirmed shape source and text pose', async () => {
  const recipe = { portrait: null, costume: null, pose: null, poseMode: 'text-only', poseDescription: '正面全身',
    wholeBodyReferenceId: 'back', poseBackToFrontReferenceId: 'back', extraImages: [{ id: 'back', url: 'file:///private/back' }] }
  const row = { ...item, provider:'gpt', model:'gpt-image-2', snapshot: { recipe, settings: { gptParams: { size: 'auto', quality: 'high' } } } }
  const metadata = await studioBackupMetadata(row, 1128)
  assert.equal(metadata.form.poseBackToFront, true)
  assert.doesNotMatch(JSON.stringify(metadata), /file:\/\/|poseBackToFrontReferenceId/)
  const stale = await studioBackupMetadata({...row,snapshot:{...row.snapshot,recipe:{...recipe,poseBackToFrontReferenceId:'other'}}},1128)
  assert.equal(stale.form.poseBackToFront, undefined)
  const imageMode = await studioBackupMetadata({...row,snapshot:{...row.snapshot,recipe:{...recipe,poseMode:'image'}}},1128)
  assert.equal(imageMode.form.poseBackToFront, undefined)
})

test('fixed-character backup keeps selected slots apart from actual ordered images', async () => {
  const master = { id: 'master-id', bytes: 42 }
  const pose = { id: 'pose-id', bytes: 42 }
  const data = await studio2BackupMetadata({
    ...item, version: { number: 2, master, identity: master, body: defaultBodyProfile(true) },
    draft: { assetId: 'char-1', changes: ['outfit', 'pose'], outfitMode: 'style-only', outfitStyle: '白上衣', outfit: { id: 'outfit-42' },
      pose, extras: [], descriptions: { pose: '回头', unknown: 'hidden' }, model: 'gpt-image-2', size: 'auto', quality: 'high' },
    references: [{ image: master, roles: ['master', 'identity'] }, { image: pose, roles: ['pose'] }],
  }, 1042)
  assert.equal(data.form.character.version, 2)
  assert.deepEqual(data.form.slots.outfit, { refId: 'outfit-42' })
  assert.deepEqual(data.form.references, [
    { order: 1, roles: ['master', 'identity'], refId: 'master-id' }, { order: 2, roles: ['pose'], refId: 'pose-id' },
  ])
  assert.deepEqual(data.generation.params, { size: 'auto', quality: 'high', n: 1, outputFormat: 'png' })
  assert.doesNotMatch(JSON.stringify(data), /hidden|bytes/)
})

test('automatic retry backs off and never goes before Retry-After', () => {
  const now = 100_000
  assert.equal(backgroundRetryAt(1, undefined, now), now + 15_000)
  assert.equal(backgroundRetryAt(2, now + 120_000, now), now + 120_000)
  assert.equal(backgroundRetryAt(99, undefined, now), now + 900_000)
})

test('manual backups preserve existing remote UUID and deterministically map legacy IDs', async () => {
  assert.equal(await historyBackupId('studio', item.id), item.id)
  assert.equal(await historyBackupId('studio2', item.id), item.id)
  const id = 'legacy:http://internal/path?token=do-not-expose'
  const mapped = await historyBackupId('studio', id)
  assert.match(mapped, /^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
  assert.equal(await historyBackupId('studio', id), mapped)
  assert.notEqual(await historyBackupId('studio2', id), mapped)
})


test('manual backup marks only confirmed records and still overwrites when marked', async () => {
  const send = androidStudio.remoteBackupRequest
  const windowBefore = globalThis.window
  const documentBefore = globalThis.document
  globalThis.document = { visibilityState: 'hidden' }
  const data = new Map()
  globalThis.window = { localStorage: { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) } }
  const config = { configured: true, enabled: false, appVersionCode: 1046, binding: 'test-binding-a' }
  const calls = []
  let rejectUpload = true
  androidStudio.remoteBackupRequest = async input => {
    calls.push(input)
    return rejectUpload ? { ok: false, code: 'BACKUP_HTTP_409', message: 'conflict' } : { ok: true }
  }
  const run = () => backupHistoryNow('studio', item.id, async () => 'data:image/png;base64,fixture', async () => ({ historyId: item.id }))
  try {
    setRemoteBackupStatus(config)
    await assert.rejects(run, /未覆盖/)
    assert.equal(hasConfirmedBackupMark(item.id), false)
    assert.equal(data.size, 0)
    rejectUpload = false
    await run()
    assert.equal(hasConfirmedBackupMark(item.id), true)
    assert.ok([...data.values()].some(v => v.includes(item.id)))
    await run()
    assert.deepEqual(calls.map(c => [c.operation, c.binding, c.id]), Array.from({ length: 3 }, () => ['uploadManual', config.binding, item.id]))
    rejectUpload = true
    await assert.rejects(run, /未覆盖/)
    assert.equal(hasConfirmedBackupMark(item.id), true)
    setRemoteBackupStatus({ ...config, binding: 'test-binding-b' })
    assert.equal(hasConfirmedBackupMark(item.id), false)
    setRemoteBackupStatus(config)
    assert.equal(hasConfirmedBackupMark(item.id), true)
  } finally {
    androidStudio.remoteBackupRequest = send
    if (windowBefore === undefined) delete globalThis.window
    else globalThis.window = windowBefore
    setRemoteBackupStatus({ configured: false, enabled: false, appVersionCode: 1046 })
    if (documentBefore === undefined) delete globalThis.document
    else globalThis.document = documentBefore
  }
})

test('automatic uploads mark history only after confirmation and preserve the destination', async t => {
  const ids = ['22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333']
  const sources = ['studio', 'studio2']
  const config = { configured: true, enabled: true, appVersionCode: 1048, binding: 'auto-fixture-a' }
  const other = { ...config, enabled: false, binding: 'auto-fixture-b' }
  const previous = Object.fromEntries(['indexedDB', 'IDBKeyRange', 'window', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
  const storage = new Map()
  const persisted = new Map()
  const send = androidStudio.remoteBackupRequest
  const putGlobal = (key, value) => Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  const fakeRequest = result => {
    const req = { result }
    queueMicrotask(() => req.onsuccess?.())
    return req
  }
  putGlobal('IDBKeyRange', { bound: (lower, upper) => ({ lower, upper }) })
  putGlobal('indexedDB', { open: () => fakeRequest({
    close() {},
    transaction: () => {
      const tx = { objectStore: () => ({
        get: key => fakeRequest(persisted.get(key)),
        getAll: ({ lower, upper }) => fakeRequest([...persisted].filter(([key]) => key >= lower && key <= upper).map(([, value]) => value)),
        put: (value, key) => persisted.set(key, value),
        delete: key => persisted.delete(key),
      }) }
      queueMicrotask(() => tx.oncomplete?.())
      return tx
    },
  }) })
  putGlobal('window', { localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } })
  const visibility = { visibilityState: 'hidden' }
  putGlobal('document', visibility)
  const notifications = []
  const stop = subscribeConfirmedBackupMarks(() => notifications.push(ids.map(hasConfirmedBackupMark)))
  t.after(() => {
    stop()
    androidStudio.remoteBackupRequest = send
    setRemoteBackupStatus({ configured: false, enabled: false, appVersionCode: 1048 })
    for (const [key, value] of Object.entries(previous)) {
      if (value) Object.defineProperty(globalThis, key, value)
      else delete globalThis[key]
    }
  })

  setRemoteBackupStatus(config)
  for (const [i, source] of sources.entries()) {
    const entries = await remoteBackupEntries(async () => ({ historyId: ids[i], source, createdAt: `2026-12-01T00:00:0${i}Z` }), 'data:image/png;base64,fixture')
    for (const [key, value] of entries) persisted.set(key, value)
  }

  const seen = []
  let startFirst
  let confirmFirst
  const firstPending = new Promise(resolve => { startFirst = resolve })
  androidStudio.remoteBackupRequest = async request => {
    seen.push([request.operation, request.binding, request.id, request.metadata.source])
    if (request.id === ids[0]) return new Promise(resolve => { confirmFirst = resolve; startFirst() })
    return { ok: false, code: 'BACKUP_HTTP_403', message: 'fixture forbidden' }
  }
  visibility.visibilityState = 'visible'
  const queue = runRemoteBackups()
  await firstPending
  assert.deepEqual(ids.map(hasConfirmedBackupMark), [false, false])
  confirmFirst({ ok: true })
  await queue

  assert.deepEqual(seen, ids.map((id, i) => ['upload', config.binding, id, sources[i]]))
  assert.deepEqual(ids.map(hasConfirmedBackupMark), [true, false])
  assert.ok(notifications.some(([first, second]) => first && !second))
  assert.ok([...storage.values()].some(value => value.includes(ids[0]) && !value.includes(ids[1])))

  visibility.visibilityState = 'hidden'
  setRemoteBackupStatus(other)
  assert.deepEqual(ids.map(hasConfirmedBackupMark), [false, false])
  setRemoteBackupStatus(config)
  androidStudio.remoteBackupRequest = async request => {
    assert.equal(request.id, ids[1])
    return { ok: true }
  }
  visibility.visibilityState = 'visible'
  await retryBlockedBackups()
  assert.deepEqual(ids.map(hasConfirmedBackupMark), [true, true])
  assert.equal(persisted.size, 0)
})

test('fixed-character backups report the actual non-OpenAI generation provider', async () => {
  const master = { id: 'master-id', bytes: 42 }
  const data = await studio2BackupMetadata({
    ...item, version: { number: 1, master, identity: master },
    draft: { assetId: 'char-1', changes: ['background'], extras: [], descriptions: { background: '客厅' },
      provider: 'doubao', model: 'doubao-seedream-5-5-261028', size: 'auto', quality: 'high' },
    references: [{ image: master, roles: ['master', 'identity'] }],
  }, 1054)
  assert.deepEqual(data.generation, {
    provider: 'doubao', model: 'doubao-seedream-5-5-261028', finalPrompt: item.prompt,
    params: { size: '2K', watermark: true, responseFormat: 'b64_json', outputFormat: 'png' },
  })
})
