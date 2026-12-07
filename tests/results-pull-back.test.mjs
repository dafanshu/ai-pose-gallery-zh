import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canStartResultsPull, resultsPullPhase } from '../src/lib/resultsPullBack.ts'

test('pull back may begin only at the top with a single touch and outside excluded controls', () => {
  assert.equal(canStartResultsPull(0, 1, false), true)
  assert.equal(canStartResultsPull(2, 1, false), false)
  assert.equal(canStartResultsPull(0, 2, false), false)
  assert.equal(canStartResultsPull(0, 1, true), false)
})

test('only a deliberate vertical pull reaches back threshold', () => {
  assert.equal(resultsPullPhase(1, 1), 'pending')
  assert.equal(resultsPullPhase(88, 1), 'cancel')
  assert.equal(resultsPullPhase(85, 100), 'cancel')
  assert.equal(resultsPullPhase(1, -80), 'cancel')
  assert.equal(resultsPullPhase(0, 79), 'pulling')
  assert.equal(resultsPullPhase(20, 80), 'ready')
})
