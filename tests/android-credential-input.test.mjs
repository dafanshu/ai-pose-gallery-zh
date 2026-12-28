import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { androidStudio } from '../src/lib/androidStudio.ts'

const source = name => readFileSync(new URL('../src/components/studio/' + name + '.tsx', import.meta.url), 'utf8')

test('Android credential entry uses the same masked, selectable normal-text input for API keys, backup and gallery', () => {
  const field = source('AndroidCredentialInput')
  assert.match(field, /type="text"\s+inputMode="text"/)
  assert.match(field, /autoComplete="off"\s+autoCorrect="off"/)
  assert.match(field, /autoCapitalize="none"\s+spellCheck=\{false\}/)
  assert.match(field, /\[-webkit-text-security:disc\]/)
  for (const name of ['AndroidStudioSettings','AndroidRemoteBackupPanel','AndroidGalleryPublication']) {
    const panel = source(name)
    assert.match(panel, /<AndroidCredentialInput\b/)
    assert.doesNotMatch(panel, /type="password"/)
  }
  const gallery = source('AndroidGalleryPublication')
  assert.match(gallery, /pasteKeyFromClipboard\(\{purpose:'gallery-token'\}\)/)
  assert.match(gallery, /copyGalleryTokenToClipboard\(\{token:value\}\)/)
  assert.match(gallery, /if\(input.current===field&&field.value===previous\)field.value=key/)
  assert.match(gallery, /if\(input.current\)input.current.value='';setConfigured\(s.configured\)/)
  assert.doesNotMatch(gallery, /navigator\.clipboard/)
})

test('gallery clipboard uses explicit native operations and separate purpose; no stored secret read', async () => {
  const token = 'fixture_' + 'x'.repeat(36)
  const calls = []
  globalThis.__ANDROID_STUDIO__ = true
  globalThis.window = { Capacitor: { getPlatform: () => 'android', Plugins: { RoleStudio: {
    pasteKeyFromClipboard: async input => { calls.push(['paste', input]); return {key:token} },
    copyGalleryTokenToClipboard: async input => { calls.push(['copy', input]) },
  } } } }
  try {
    assert.deepEqual(calls, [])
    assert.equal((await androidStudio.pasteKeyFromClipboard({purpose:'gallery-token'})).key, token)
    await androidStudio.copyGalleryTokenToClipboard({token})
    assert.deepEqual(calls, [['paste',{purpose:'gallery-token'}],['copy',{token}]])
    window.Capacitor.getPlatform = () => 'web'
    await assert.rejects(androidStudio.copyGalleryTokenToClipboard({token}), /需要安装并打开安卓版/)
  } finally {
    delete globalThis.window
    delete globalThis.__ANDROID_STUDIO__
  }
})
