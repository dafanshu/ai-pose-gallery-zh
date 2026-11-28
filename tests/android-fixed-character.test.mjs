import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyStudio2, makeCharacterVersion, planFixedEdit, restoreStudio2Draft } from '../src/lib/androidFixedCharacter.ts'
import { defaultBodyProfile } from '../src/lib/bodyProfile.ts'

const ref = (id, bytes = 50) => ({ id, bytes })
const master = ref('master')
const version = makeCharacterVersion({ master, identity: master, body: { ...defaultBodyProfile(true), headRatio: 8.1 } }, undefined, 123)
const draft = overrides => ({ ...emptyStudio2('gpt-image-2').draft, ...overrides })

test('fixed edit puts the master first, combines identical refs and keeps all other attributes', () => {
  const { references, modules, prompt } = planFixedEdit(draft({ outfit: ref('outfit') }), version)
  assert.deepEqual(references, [{ image: master, roles: ['master', 'identity'] }, { image: ref('outfit'), roles: ['outfit'] }])
  assert.deepEqual(Object.keys(modules), ['REFERENCE_RULES', 'IDENTITY_PROMPT', 'BODY_PROMPT', 'CLOTHING_PROMPT', 'POSE_PROMPT', 'STYLE_PROMPT', 'OUTPUT_PROMPT'])
  assert.match(prompt, /只采用图2的服装与配饰/)
  assert.match(prompt, /保持图1的动作/)
  assert.match(prompt, /镜头与构图沿用图1/)
  assert.match(prompt, /图1是身体形体的唯一视觉基准/)
  assert.doesNotMatch(prompt, /8.1 头身/)
  assert.doesNotMatch(prompt, /图3/)
})

test('only checked roles are sent; pose defaults to master framing and an extra cannot define body/outfit', () => {
  const d = draft({ changes: ['pose', 'light'], outfit: ref('ignored'), pose: ref('pose'),
    extras: [{ kind: 'background', image: ref('ignored-bg') }, { kind: 'light', image: ref('lighting') }] })
  const { references, prompt } = planFixedEdit(d, { ...version, identity: ref('identity') })
  assert.deepEqual(references.map(({ image }) => image.id), ['master', 'identity', 'pose', 'lighting'])
  assert.match(prompt, /从图3提取动作/)
  assert.match(prompt, /镜头与构图沿用图1/)
  assert.doesNotMatch(prompt, /半身不补全全身|镜头与构图跟随图3/)
  assert.match(prompt, /图4只提供光影/); assert.match(prompt, /保持图1的服饰与配饰/)
  assert.match(prompt, /附加图不提供身份或任何形体属性/)
})

test('confirmed version body and master references are detached snapshots', () => {
  const body = { ...defaultBodyProfile(true), headRatio: 7.5 }
  const newImage = ref('new')
  const next = makeCharacterVersion({ master: newImage, identity: master, body },
    { id: 'asset', name: 'local', description: '', versions: [version] })
  newImage.id = 'modified'
  body.headRatio = 8.5
  assert.equal(next.number, 2)
  assert.equal(next.body.headRatio, 7.5)
  assert.equal(next.master.id, 'new')
  assert.equal(version.body.headRatio, 8.1)
})

test('invalid model, unavailable inputs, and native size limits fail before calling the bridge', () => {
  assert.throws(() => planFixedEdit(draft({}), version), /填写目标或选择参考图/)
  assert.throws(() => planFixedEdit(draft({ model: 'external', outfit: master }), version), /模型/)
  assert.throws(() => planFixedEdit(draft({ outfit: ref('large', 6 * 1024 ** 2) }), version), /大小/)
  assert.throws(() => planFixedEdit(draft({ outfit: master })), /母版/)
})

test('unrelated description and local photo metadata do not enter the prompt', () => {
  const d = draft({ changes: ['outfit'], outfit: { ...ref('clothes'), fileName: 'local-file.png' },
    descriptions: { background: 'private inactive background', outfit: '帽子与外套' } })
  const { prompt } = planFixedEdit(d, { ...version, body: defaultBodyProfile(false) })
  assert.match(prompt, /帽子与外套/)
  assert.doesNotMatch(prompt, /local-file|private inactive|头身/)
})


test('the explicit pose-framing switch keeps the half-body reference crop without modifying actual references', () => {
  const d = draft({ changes: ['outfit', 'pose'], outfit: ref('garment'), pose: ref('half-body') })
  const off = planFixedEdit(d, version)
  const on = planFixedEdit({ ...d, followPoseFraming: true }, version)
  assert.deepEqual(off.references, on.references)
  assert.match(off.prompt, /只修改：服饰与配饰、动作；/)
  assert.match(on.prompt, /只修改：服饰与配饰、动作、镜头与构图；/)
  assert.match(on.prompt, /镜头与构图跟随图3.*半身不补全全身/)
  assert.doesNotMatch(on.prompt, /镜头与构图沿用图1/)
  assert.match(on.prompt, /不为展示服装而拉远或扩大裁切/)
})

test('an old 1030 draft and a text-only pose cannot accidentally borrow reference framing', () => {
  const legacy = draft({ changes: ['pose'], pose: ref('pose') })
  delete legacy.followPoseFraming
  assert.match(planFixedEdit(legacy, version).prompt, /镜头与构图沿用图1/)
  const textOnly = draft({ changes: ['pose'], followPoseFraming: true, descriptions: { pose: '转身回望' } })
  assert.match(planFixedEdit(textOnly, version).prompt, /镜头与构图沿用图1/)
  const inactive = draft({ changes: ['outfit'], outfit: ref('garment'), pose: ref('pose'), followPoseFraming: true })
  assert.equal(planFixedEdit(inactive, version).references.length, 2)
  assert.match(planFixedEdit(inactive, version).prompt, /只修改：服饰与配饰；/)
})

test('even the reported combination with an enabled shape snapshot sends none of its text', () => {
  const d = draft({ changes: ['outfit', 'pose'], outfit: ref('garment'), pose: ref('pose') })
  const stored = { ...version, body: { ...defaultBodyProfile(true), bodyVolume: 'plus_size',
    headRatio: 7.5, customDescription: '仅本机记录' } }
  const result = planFixedEdit(d, stored)
  assert.deepEqual(result, planFixedEdit(d, { ...version, body: undefined }))
  assert.match(result.prompt, /不为适应款式而收窄躯干、腰胯或四肢/)
  assert.doesNotMatch(result.prompt, /7.5|大体量|明显收束|仅本机记录/)
  assert.equal(stored.body.bodyVolume, 'plus_size')
})


test('restoring a 1030 history keeps its actual pose framing, including a shared image with a pose role', () => {
  const pose = ref('shared-outfit-pose')
  const oldDraft = draft({ changes: ['outfit', 'pose'], outfit: pose, pose })
  delete oldDraft.followPoseFraming
  const history = { draft: oldDraft, prompt: '旧提示词原样保留', references: [
    { image: master, roles: ['master', 'identity'] }, { image: pose, roles: ['outfit', 'pose'] },
  ] }
  const restored = restoreStudio2Draft(history)
  assert.equal(restored.followPoseFraming, true)
  const plan = planFixedEdit(restored, version)
  assert.deepEqual(plan.references, history.references)
  assert.match(plan.prompt, /镜头与构图跟随图2.*半身不补全全身/)
  assert.doesNotMatch(plan.prompt, /8.1 头身/)
  assert.equal(history.prompt, '旧提示词原样保留')
  assert.equal('followPoseFraming' in history.draft, false)
})

test('restoring legacy history requires matching sent pose evidence and never overrides a new explicit switch', () => {
  const pose = ref('pose')
  const d = draft({ changes: ['pose'], pose })
  delete d.followPoseFraming
  const sent = [{ image: pose, roles: ['pose'] }]
  assert.equal(restoreStudio2Draft({ draft: d, references: [] }).followPoseFraming, false)
  assert.equal(restoreStudio2Draft({ draft: d, references: [{ image: pose, roles: ['outfit'] }] }).followPoseFraming, false)
  assert.equal(restoreStudio2Draft({ draft: d, references: [{ image: ref('unrelated'), roles: ['pose'] }] }).followPoseFraming, false)
  assert.equal(restoreStudio2Draft({ draft: { ...d, changes: ['outfit'] }, references: sent }).followPoseFraming, false)
  assert.equal(restoreStudio2Draft({ draft: { ...d, pose: undefined }, references: sent }).followPoseFraming, false)
  assert.equal(restoreStudio2Draft({ draft: { ...d, followPoseFraming: false }, references: sent }).followPoseFraming, false)
  assert.equal(restoreStudio2Draft({ draft: { ...d, followPoseFraming: true }, references: sent }).followPoseFraming, true)
})

test('a confirmed shape image is authoritative only for shape and leaves styling master first', () => {
  const shape = ref('shape')
  const selected = makeCharacterVersion({ master, identity: ref('identity'), shape, body: defaultBodyProfile(true) })
  const d = draft({ changes: ['outfit', 'pose'], outfit: ref('flat-lay'), pose: ref('pose') })
  const result = planFixedEdit(d, selected)
  assert.deepEqual(result.references.map(x => [x.image.id, x.roles]), [
    ['master', ['master']], ['identity', ['identity']], ['shape', ['shape']],
    ['flat-lay', ['outfit']], ['pose', ['pose']],
  ])
  assert.match(result.prompt, /编辑图1中的同一人物/)
  assert.match(result.prompt, /参考图2的脸型/)
  assert.match(result.prompt, /图3在形体基准角色下.*唯一视觉基准/)
  assert.match(result.prompt, /不以图1的衣服外轮廓推断身体/)
  assert.match(result.prompt, /只采用图4的服装与配饰/)
  assert.match(result.prompt, /从图5提取动作/)
  assert.match(result.prompt, /镜头与构图沿用图1/)
  assert.doesNotMatch(result.prompt, /7\.5 头身/)
  shape.id = 'mutated'
  assert.equal(selected.shape.id, 'shape')
})

test('same image is sent once with its separate roles, and keeps the pose framing reference', () => {
  const img = ref('shared-identity-shape')
  const another = { ...version, identity: img, shape: img }
  const result = planFixedEdit(draft({ changes: ['pose'], pose: ref('pose'), followPoseFraming: true }), another)
  assert.deepEqual(result.references.map(x => x.roles), [['master'], ['identity', 'shape'], ['pose']])
  assert.match(result.prompt, /参考图2的脸型/)
  assert.match(result.prompt, /图2在形体基准角色下/)
  assert.match(result.prompt, /镜头与构图跟随图3/)
  const explicitMaster = planFixedEdit(draft({ outfit: ref('outfit') }), { ...version, shape: master })
  assert.deepEqual(explicitMaster.references[0].roles, ['master', 'identity', 'shape'])
  assert.match(explicitMaster.prompt, /图1是身体形体的唯一视觉基准/)
})

test('adding a shape image never silently drops an existing reference or alters a prior version', () => {
  const v1 = { ...version, identity: ref('identity') }
  const v2 = makeCharacterVersion({ master: v1.master, identity: v1.identity, shape: ref('shape') },
    { id: 'asset', name: 'same', description: '', versions: [v1] })
  const d = draft({ changes: ['outfit', 'pose', 'background', 'style'], outfit: ref('outfit'), pose: ref('pose'),
    extras: [{ kind: 'background', image: ref('bg') }, { kind: 'style', image: ref('style') }] })
  assert.equal(planFixedEdit(d, v1).references.length, 6)
  assert.throws(() => planFixedEdit(d, v2), /最多发送 6 张参考图/)
  assert.equal(v1.shape, undefined)
  assert.equal(v2.number, 2)
})
