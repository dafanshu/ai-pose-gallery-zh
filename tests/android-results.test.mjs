import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listAndroidResults, resultKey, resultSearchId, resultTitle } from '../src/lib/androidResults.ts'

test('results retain source and sort by time without modifying histories', () => {
  const same = { id: 'same', recipeSummary: '换装', createdAt: 10 }
  const other = { id: 'other', recipeSummary: '旧图', createdAt: 5 }
  const fixed = { id: 'same', createdAt: 15, assetName: '母版编辑' }
  const sheet = { id: 'same', createdAt: 20, assetName: '三视图' }
  const rows = listAndroidResults(Object.freeze([other, same]), [fixed], [sheet])
  assert.deepEqual(rows.map(resultKey), ['studio3:same', 'studio2:same', 'studio:same', 'studio:other'])
  assert.deepEqual(rows.map(resultTitle), ['三视图', '母版编辑', '换装', '旧图'])
  assert.equal(rows[2].item, same)
  assert.equal(resultTitle({source:'studio',item:{}}), '未命名结果')
})

test('only a valid bounded result ID is accepted for locating original history', () => {
  assert.equal(resultSearchId('photo'), 'photo')
  for (const invalid of ['', 'a'.repeat(121), ['test'], undefined, 42]) assert.equal(resultSearchId(invalid), undefined)
})
