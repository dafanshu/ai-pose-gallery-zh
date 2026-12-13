import { test } from 'node:test'
import assert from 'node:assert/strict'
import { adjacentWorkspace, canStartWorkspaceSwipe, workspaceSwipePhase } from '../src/lib/workspaceSwipe.ts'

test('workbench swipe switches only between immediate neighbors without wrapping', () => {
  assert.equal(adjacentWorkspace('/studio', -100), '/studio2')
  assert.equal(adjacentWorkspace('/studio2', -100), '/studio3')
  assert.equal(adjacentWorkspace('/studio3', 100), '/studio2')
  assert.equal(adjacentWorkspace('/studio2', 100), '/studio')
  assert.equal(adjacentWorkspace('/studio', 100), undefined)
  assert.equal(adjacentWorkspace('/studio3', -100), '/studio4')
  assert.equal(adjacentWorkspace('/studio4', 100), '/studio3')
  assert.equal(adjacentWorkspace('/studio4', -100), undefined)
  assert.equal(adjacentWorkspace('/results', 100), undefined)
})

test('swipe rejects edge touches, controls, multiple fingers, vertical and short gestures', () => {
  assert.equal(canStartWorkspaceSwipe(130, 320, 1, false), true)
  assert.equal(canStartWorkspaceSwipe(15, 320, 1, false), false)
  assert.equal(canStartWorkspaceSwipe(307, 320, 1, false), false)
  assert.equal(canStartWorkspaceSwipe(130, 320, 2, false), false)
  assert.equal(canStartWorkspaceSwipe(130, 320, 1, true), false)
  assert.equal(workspaceSwipePhase(6, 2), 'pending')
  assert.equal(workspaceSwipePhase(45, 5), 'tracking')
  assert.equal(workspaceSwipePhase(2, -120), 'cancel')
  assert.equal(workspaceSwipePhase(-95, 80), 'cancel')
  assert.equal(workspaceSwipePhase(-95, 10), 'ready')
})
