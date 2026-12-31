import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const workflow = readFileSync(new URL('../.github/workflows/android-preview.yml', import.meta.url), 'utf8')
const marker = '          # Allow the new deployment to propagate before treating the mirror as ready.'
const pos = workflow.indexOf(marker)
assert.ok(pos >= 0, 'propagation verification block must exist')
const end = workflow.indexOf('\n          exit 1', pos)
assert.ok(end > pos, 'propagation verification block must fail when retries are exhausted')
const loop = workflow.slice(pos, end + '\n          exit 1'.length).split('\n').map(line => line.slice(10)).join('\n').trim()

function verify(mode) {
  const scratch = mkdtempSync(join(tmpdir(), 'role-studio-propagation-'))
  try {
    const bash = `set -euo pipefail
mkdir "$scratch/public"
version=1135
filename="role-studio-personal-$version.apk"
printf 'manifest' > "$scratch/public/update.json"
printf 'expected-apk' > "$scratch/public/$filename"
sleep() { :; }
fetch() {
  echo "attempt=$attempt target=$3"
  if [[ "$3" == update.json ]]; then
    if [[ "$mode" == manifest-mismatch ]]; then printf 'old' > "$2"; else cp "$scratch/public/update.json" "$2"; fi
  else
    if [[ "$mode" == transient-404 && "$attempt" == 1 ]]; then return 22; fi
    if [[ "$mode" == permanent-mismatch ]]; then printf 'wrong-apk' > "$2"; else cp "$scratch/public/$filename" "$2"; fi
  fi
}
${loop}`
    return spawnSync('bash', ['-c', bash], { encoding: 'utf8', env: { ...process.env, scratch, mode } })
  } finally { rmSync(scratch, { recursive: true, force: true }) }
}

test('deployment verification retries an APK 404 after the expected manifest is visible', () => {
  const result = verify('transient-404')
  assert.equal(result.status, 0, result.stderr + result.stdout)
  assert.match(result.stdout, /attempt=1 target=role-studio-personal-1135.apk/)
  assert.match(result.stdout, /attempt=2 target=role-studio-personal-1135.apk/)
  assert.doesNotMatch(result.stdout, /attempt=3/)
  assert.match(result.stdout, /Cloudflare update 1135 verified/)
})

test('deployment verification never accepts a persistent byte mismatch or an outdated manifest', () => {
  for (const mode of ['permanent-mismatch', 'manifest-mismatch']) {
    const result = verify(mode)
    assert.equal(result.status, 1, mode + result.stderr + result.stdout)
    assert.match(result.stdout, /attempt=5 target=update.json/)
    assert.doesNotMatch(result.stdout, /attempt=6|update 1135 verified/)
    if (mode === 'permanent-mismatch') assert.match(result.stdout, /attempt=5 target=role-studio-personal-1135.apk/)
    else assert.doesNotMatch(result.stdout, /target=role-studio-personal/)
  }
})
