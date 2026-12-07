import test from 'node:test'
import assert from 'node:assert/strict'
import { androidHistoryChanges } from '../src/lib/androidHistoryRecords.ts'

test('migrates an entire legacy history without clipping older results, and deletes only the old array', () => {
  const history = Array.from({ length: 54 }, (_, i) => ({ id: 'history-' + i, imageUrl: 'original-' + i }))
  const { entries, deletes } = androidHistoryChanges('history', undefined, history)
  assert.deepEqual(entries[0], ['history:index', history.map(x => x.id)])
  assert.deepEqual(entries.slice(1).map(x => x[1]), history)
  assert.deepEqual(deletes, ['history'])
})

test('new result comes first and does not rewrite prior images; removal does not touch other data', () => {
  const older = { id: 'older' }
  const newer = { id: 'newer' }
  const existing = { id: 'existing' }
  assert.deepEqual(androidHistoryChanges('history', [existing, older], [newer, existing]), {
    entries: [['history:index', ['newer', 'existing']], ['history:item:newer', newer]],
    deletes: ['history:item:older'],
  })
  assert.deepEqual(androidHistoryChanges('history', [existing, older], []), {
    entries: [['history:index', []]],
    deletes: ['history:item:existing', 'history:item:older'],
  })
})
