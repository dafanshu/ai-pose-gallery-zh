import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ANDROID_LAST_WORKSPACE_KEY, readLastAndroidWorkspace, rememberAndroidWorkspace } from '../src/lib/androidWorkspace.ts'

test('only workbenches become the next launch destination', () => {
  const map = new Map()
  const store = { getItem: k => map.get(k), setItem: (k, v) => map.set(k, v) }
  assert.equal(readLastAndroidWorkspace(store), undefined)
  rememberAndroidWorkspace('/studio2', store)
  for (const route of ['/workspace-home', '/resources', '/results', '/settings']) rememberAndroidWorkspace(route, store)
  assert.equal(readLastAndroidWorkspace(store).to, '/studio2')
  map.set(ANDROID_LAST_WORKSPACE_KEY, '/settings')
  assert.equal(readLastAndroidWorkspace(store), undefined)
  assert.equal(readLastAndroidWorkspace({getItem: () => { throw Error('blocked') }}), undefined)
})
