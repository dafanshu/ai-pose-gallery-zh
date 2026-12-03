import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateStudio3, planStudio3, TURNAROUND_PROMPT, TURNAROUND_SIZE } from '../src/lib/androidStudio3.ts'

const master = { id: 'chosen-master-v2', bytes: 513 }
const otherSource = { id: 'other', bytes: 74 }
const masterImage = 'data:image/jpeg;base64,/9j/AA=='
const png = 'data:image/png;base64,iVBORw0KGgo='

test('asymmetric poses keep relative head rotation, limb sides, and the planted leg', () => {
  assert.match(TURNAROUND_PROMPT, /正面 0°、人物左侧的正侧面 90°、正背面 180°/)
  assert.match(TURNAROUND_PROMPT, /保持头部相对肩胸的转角/)
  assert.match(TURNAROUND_PROMPT, /不镜像、不换左右手或支撑腿/)
  assert.match(TURNAROUND_PROMPT, /同一套服饰、鞋袜、配饰/)
  assert.match(TURNAROUND_PROMPT, /半身母版只做同范围的三视图/)
  assert.match(TURNAROUND_PROMPT, /不加新开口/)
})

test('uses the selected version master only, ignores separate identity, shape and outfit references', async () => {
  const plan = planStudio3(master, {
    provider: 'qwen', model: 'qwen-image-3.0', quality: 'high',
    identity: otherSource, shape: otherSource, outfit: otherSource, pose: otherSource,
  })
  let requested = 0
  const output = await generateStudio3(plan, async input => {
    assert.deepEqual(input, master)
    return masterImage
  }, async request => {
    requested++
    assert.deepEqual(request, { provider: 'qwen', model: 'qwen-image-3.0', quality: 'high',
      prompt: TURNAROUND_PROMPT, size: TURNAROUND_SIZE, images: [masterImage] })
    return { dataUrl: png }
  })
  assert.equal(requested, 1)
  assert.equal(output, png)
})

test('invalid input cannot trigger remote generation; rejection never retries', async () => {
  assert.throws(() => planStudio3(undefined), /母版/)
  assert.throws(() => planStudio3({ id: 'large', bytes: 6 * 1024 * 1024 }), /大小/)
  const plan = planStudio3(master)
  assert.equal(plan.provider, 'gpt')
  await assert.rejects(generateStudio3(plan, async () => 'https://example.invalid/photo', () => assert.fail('must not generate')), /母版/)
  let count = 0
  await assert.rejects(generateStudio3(plan, async () => masterImage, async () => {
    count++
    throw Error('provider rejected')
  }), /provider rejected/)
  assert.equal(count, 1)
})
