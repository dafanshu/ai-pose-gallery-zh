import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultBodyProfile } from '../src/lib/bodyProfile.ts'
import { historyBackupId, studioBackupMetadata, studio2BackupMetadata } from '../src/lib/remoteBackupMetadata.ts'
import { androidStudio } from '../src/lib/androidStudio.ts'
import { backupHistoryNow, backgroundRetryAt, hasManualBackupMark, setRemoteBackupStatus } from '../src/lib/androidRemoteBackup.ts'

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
    assert.equal(hasManualBackupMark(item.id), false)
    assert.equal(data.size, 0)
    rejectUpload = false
    await run()
    assert.equal(hasManualBackupMark(item.id), true)
    assert.ok([...data.values()].some(v => v.includes(item.id)))
    await run()
    assert.deepEqual(calls.map(c => [c.operation, c.binding, c.id]), Array.from({ length: 3 }, () => ['uploadManual', config.binding, item.id]))
    rejectUpload = true
    await assert.rejects(run, /未覆盖/)
    assert.equal(hasManualBackupMark(item.id), true)
    setRemoteBackupStatus({ ...config, binding: 'test-binding-b' })
    assert.equal(hasManualBackupMark(item.id), false)
    setRemoteBackupStatus(config)
    assert.equal(hasManualBackupMark(item.id), true)
  } finally {
    androidStudio.remoteBackupRequest = send
    if (windowBefore === undefined) delete globalThis.window
    else globalThis.window = windowBefore
    setRemoteBackupStatus({ configured: false, enabled: false, appVersionCode: 1046 })
    if (documentBefore === undefined) delete globalThis.document
    else globalThis.document = documentBefore
  }
})
