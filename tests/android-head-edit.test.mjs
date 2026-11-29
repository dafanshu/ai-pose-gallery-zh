import assert from 'node:assert/strict'
import { test } from 'node:test'
import { headBounds, headEditSize } from '../src/lib/androidHeadEdit.ts'

test('head edit keeps the approved canvas size and refuses nonmatching frames', () => {
  for (const [width, height] of [[1024,1024],[1024,1536],[1536,1024]]) assert.equal(headEditSize({width,height}), width+'x'+height)
  assert.equal(headEditSize({width:768,height:1024}), undefined)
})

test('normalizes a reversed selection, rejects out-of-range, tiny and body-sized boxes', () => {
  const size = { width:1024, height:1536 }
  const p = { x:.25, y:.125 }, q = { x:.5, y:.25 }
  const rect = { x:256, y:192, width:256, height:192 }
  assert.deepEqual(headBounds(p,q,size),rect)
  assert.deepEqual(headBounds(q,p,size),rect)
  assert.equal(headBounds(p,p,size),undefined)
  assert.equal(headBounds(p,{ x:1.01,y:.25 },size),undefined)
  assert.equal(headBounds({ x:0,y:0 },{ x:1,y:1 },size),undefined)
})
