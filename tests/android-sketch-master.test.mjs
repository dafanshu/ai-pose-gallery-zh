import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyStudio2, makeCharacterVersion, planFixedEdit, planSketchMaster, stageSketchMasterResult } from '../src/lib/androidFixedCharacter.ts'

const ref = (id, bytes = 42) => ({ id, bytes })
const inputs = { sketch: ref('sketch'), portrait: ref('face'), outfit: ref('garment'), model: 'gpt-image-2', quality: 'high' }

test('candidate requires no master and sends sketch, portrait and outfit in prompt order', () => {
  const plan = planSketchMaster(inputs)
  assert.deepEqual(plan.images.map(image => image.id), ['sketch', 'face', 'garment'])
  assert.equal(plan.size, '1024x1536')
  assert.match(plan.prompt, /图1是身体比例与可见体型轮廓的唯一来源/)
  assert.match(plan.prompt, /图2只提供人物身份/)
  assert.match(plan.prompt, /图3只提供服装和配饰/)
  assert.match(plan.prompt, /从头到脚均在画面内/)
})

test('invalid candidate inputs are refused before a generation request', () => {
  for (const patch of [{ sketch: undefined }, { portrait: undefined }, { outfit: undefined }]) {
    assert.throws(() => planSketchMaster({ ...inputs, ...patch }), /请先选齐/)
  }
  assert.throws(() => planSketchMaster({ ...inputs, portrait: inputs.sketch }), /不同的图片/)
  assert.throws(() => planSketchMaster({ ...inputs, outfit: ref('too-big', 5 * 1024 ** 2 + 1) }), /大小/)
  assert.throws(() => planSketchMaster({ ...inputs, model: 'invalid' }), /模型/)
})

test('append saves source provenance but does not send it on the next fixed edit', () => {
  const oldMaster = ref('old')
  const old = makeCharacterVersion({ identity: oldMaster, master: oldMaster, shape: ref('old-shape') })
  const master = ref('new')
  const plan = planSketchMaster(inputs)
  const source = { ...inputs, original: ref('original'), prompt: plan.prompt, size: plan.size }
  const next = makeCharacterVersion({ master, identity: master, sketchSources: source },
    { id: 'person', name: '人物', description: '', versions: [old] })
  source.sketch.id = 'modified'
  assert.equal(next.number, 2)
  assert.equal(next.sketchSources.sketch.id, 'sketch')
  assert.equal(old.shape.id, 'old-shape')
  assert.equal(next.shape, undefined)
  const draft = { ...emptyStudio2(inputs.model).draft, changes: ['background'], descriptions: { background: '户外' } }
  const edit = planFixedEdit(draft, next)
  assert.deepEqual(edit.references.map(item => item.image.id), ['new'])
  assert.match(edit.prompt, /图1是身体形体的唯一视觉基准/)
})

test('a result exceeding the reference cap retains original and stages a sendable copy', async () => {
  globalThis.Image = class { naturalWidth = 2304; naturalHeight = 4096; async decode() {} }
  globalThis.document = { createElement: () => ({
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toDataURL: (mime) => `data:${mime};base64,${mime === 'image/jpeg' ? '/9j/AA==' : 'AQ=='}`,
  }) }
  try {
    const large = 'data:image/png;base64,' + Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.alloc(8 * 1024 ** 2 - 8)]).toString('base64')
    const { original, master } = await stageSketchMasterResult(large)
    assert.equal(original.value, large)
    assert.equal(original.image.bytes, 8 * 1024 ** 2)
    assert.ok(master.image.bytes < 5 * 1024 ** 2)
    assert.notEqual(master.image.id, original.image.id)
    const small = await stageSketchMasterResult('data:image/png;base64,iVBORw0KGgo=')
    assert.equal(small.original, small.master)
  } finally {
    delete globalThis.Image
    delete globalThis.document
  }
})
