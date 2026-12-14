import { test } from 'node:test'
import assert from 'node:assert/strict'
import { androidHistoryWritePlan, historySummary } from '../src/lib/androidHistoryRecords.ts'

const makeRow = (id, createdAt = 1) => ({
  id, createdAt, recipeSummary: '姓名', imageUrl: 'data:image/png;base64,AA==',
  provider: 'gpt', model: 'image', prompt: 'original prompt',
  snapshot: { recipe: { extraImages: [{ url: 'data:image/png;base64,BB==' }] } },
})
test('large index append never reads or replaces old rows, snapshots or thumbnails', () => {
  const old = Array.from({ length: 10_000 }, (_, i) => 'history-' + i)
  const item = makeRow('newest', 2)
  const extra = [['queued-backup', {}]]
  const { entries, deletes } = androidHistoryWritePlan('history', [item.id, ...old], [item], [], extra)
  assert.deepEqual(entries, [['history:index', [item.id, ...old]], ['history:item:newest', item],
    ['history:summary:newest', historySummary(item)], ...extra])
  assert.deepEqual(deletes, [])
})

test('summary carries no image, prompt or snapshot; deleting one ID removes only its row and summary', () => {
  const row = makeRow('old')
  assert.deepEqual(historySummary(row), { id: 'old', createdAt: 1, recipeSummary: '姓名', localImage: true, captionImage: true })
  assert.deepEqual(androidHistoryWritePlan('history', ['other'], [], ['old']), {
    entries: [['history:index', ['other']]], deletes: ['history:item:old', 'history:summary:old'],
  })
  const summary = historySummary({ ...row, imageUrl: 'data:image/gif;base64,AA==' })
  assert.equal(summary.localImage, true)
  assert.equal(summary.captionImage, false)
})

test('the monolithic fallback is removed only in the same commit as every migrated record', () => {
  const rows = Array.from({ length: 54 }, (_, i) => makeRow('previous-' + i))
  const { entries, deletes } = androidHistoryWritePlan('history', rows.map(x => x.id), rows, [], [], true)
  assert.deepEqual(entries[0], ['history:index', rows.map(x => x.id)])
  assert.deepEqual(entries.filter(x => x[0].startsWith('history:item:')).map(x => x[1]), rows)
  assert.deepEqual(deletes, ['history'])
})
