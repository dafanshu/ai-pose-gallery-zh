import assert from 'node:assert/strict'
import test from 'node:test'
import { moderateReferences } from '../src/lib/androidModerationBatch.ts'

test('moderation preserves the final prompt and checks each image once, in order', async () => {
  const calls = []
  const progress = []
  const error = new Error('provider rejected image 2')
  const report = { flagged: false }
  let inFlight = 0
  const rows = await moderateReferences({ prompt: 'final prompt', images: ['one', 'two', 'three'] }, async (input) => {
    assert.equal(++inFlight, 1)
    await Promise.resolve()
    inFlight--
    calls.push(input)
    if (input.images[0] === 'two') throw error
    return report
  }, () => true, (position, total) => progress.push([position, total]))
  assert.deepEqual(calls, ['one', 'two', 'three'].map(image => ({ prompt: 'final prompt', images: [image] })))
  assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]])
  assert.deepEqual(rows.map(({ at: _at, ...row }) => row), [
    { index: 1, report }, { index: 2, failure: error }, { index: 3, report },
  ])
})

test('changing the draft during a request prevents sending the remaining images and drops stale results', async () => {
  let current = true
  const calls = []
  const rows = await moderateReferences({ prompt: 'final prompt', images: ['one', 'two'] }, async (input) => {
    calls.push(input)
    current = false
    return { flagged: false }
  }, () => current, () => {})
  assert.equal(rows, null)
  assert.deepEqual(calls, [{ prompt: 'final prompt', images: ['one'] }])
})
