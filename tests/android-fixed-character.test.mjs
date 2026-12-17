import assert from 'node:assert/strict'
import { test } from 'node:test'
import { emptyStudio2, historyMasterVersionDefaults, makeCharacterVersion, planFixedEdit, restoreStudio2Draft, studio2ResultMasterTarget } from '../src/lib/androidFixedCharacter.ts'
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
  assert.match(result.prompt, /以图1为编辑底图/)
  assert.match(result.prompt, /以图2为面部与发型的唯一身份来源/)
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
  assert.match(result.prompt, /以图2为面部与发型的唯一身份来源/)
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

test('style-only changes the outfit without sending or referencing the local outfit image or earlier outfit goal', () => {
  const outfit = { ...ref('ghost-mannequin', 9 * 1024 ** 2), fileName: 'private.jpg' }
  const d = draft({ outfit, outfitMode: 'style-only', outfitStyle: '  高腰水洗蓝牛仔喇叭裤，明线缝制  ',
    descriptions: { outfit: '上次按图换装的说明' } })
  const { references, modules, prompt, request } = planFixedEdit(d, version)
  assert.deepEqual(references, [{ image: master, roles: ['master', 'identity'] }])
  assert.ok(modules.CLOTHING_PROMPT.includes('款式描述：高腰水洗蓝牛仔喇叭裤，明线缝制'))
  assert.match(prompt, /不改变骨盆、膝位或腿长/)
  assert.match(prompt, /保持图1的动作/)
  assert.match(prompt, /镜头与构图沿用图1/)
  assert.doesNotMatch(prompt, /图2|上次按图换装的说明|ghost-mannequin|private.jpg/)
  assert.deepEqual(planFixedEdit({ ...d, outfit: undefined }, version), { references, modules, prompt, request })
})

test('style-only requires explicit text and refuses to send the same outfit image under another active role', () => {
  const outfit = ref('outfit')
  const d = draft({ outfit, outfitMode: 'style-only', outfitStyle: '  ', descriptions: { outfit: '旧款式不得自动采用' } })
  assert.throws(() => planFixedEdit(d, version), /请先填写款式描述/)
  const valid = { ...d, outfitStyle: '喇叭裤' }
  assert.throws(() => planFixedEdit(valid, { ...version, shape: outfit }), /重复引用/)
  assert.throws(() => planFixedEdit({ ...valid, changes: ['outfit', 'pose'], pose: outfit }, version), /重复引用/)
  assert.throws(() => planFixedEdit({ ...valid, changes: ['outfit', 'light'], extras: [{ kind: 'light', image: outfit }] }, version), /重复引用/)
  assert.doesNotThrow(() => planFixedEdit({ ...valid, pose: outfit }, version))
})

test('style-only restores from history, renumbers other active roles, and does not alter legacy modes', () => {
  const outfit = ref('outfit')
  const legacy = draft({ outfit, changes: ['outfit', 'pose'],
    pose: ref('pose'), followPoseFraming: true, descriptions: { outfit: '外套' } })
  const standard = planFixedEdit(legacy, version)
  const d = { ...legacy, outfitMode: 'style-only', outfitStyle: '牛仔裤' }
  const current = planFixedEdit(d, version)
  const restored = restoreStudio2Draft(JSON.parse(JSON.stringify({ draft: d, references: current.references })))
  assert.deepEqual(restored, d)
  assert.deepEqual(planFixedEdit(restored, version), current)
  assert.deepEqual(planFixedEdit({ ...restored, outfitMode: 'image' }, version), standard)
  assert.deepEqual(current.references.map(({ image }) => image.id), ['master', 'pose'])
  assert.match(current.prompt, /从图2提取动作/)
  assert.match(current.prompt, /镜头与构图跟随图2/)
  const poseOnly = planFixedEdit({ ...restored, changes: ['pose'], pose: outfit }, version)
  assert.match(poseOnly.prompt, /保持图1的服饰与配饰/)
  assert.doesNotMatch(poseOnly.prompt, /牛仔裤/)
})

test('combined edit blocks the reported conflict before building a request and preserves a valid outfit-only draft', () => {
  const outfit = ref('outfit')
  const notes = '只换服饰。保留母本的站姿、机位、取景、胯宽、大腿体量和膝盖位置。借用参考图的高腰、牛仔材质、缝线和喇叭剪裁，不复制参考图撑出的身材。裤管按母本膝位自然向下放开。'
  const combined = draft({ changes: ['outfit', 'pose', 'background'], outfit, pose: ref('pose'),
    descriptions: { outfit: notes, background: '背景改成户外美丽的风景' } })
  assert.throws(() => planFixedEdit(combined, version), /服饰说明要求只换衣或保留原动作/)
  for (const outfitNotes of ['沿用母本的站姿', '不要改动作', '保持图 1 的动作', 'Only change the outfit.']) {
    assert.throws(() => planFixedEdit({ ...combined, descriptions: { ...combined.descriptions, outfit: outfitNotes } }, version), /保留原动作/)
  }
  const onlyOutfit = planFixedEdit({ ...combined, changes: ['outfit'] }, version)
  assert.match(onlyOutfit.prompt, /本项修改目标：只换服饰。保留母本的站姿/)
  assert.doesNotMatch(onlyOutfit.prompt, /组合编辑/)
})

test('combined edit separates fixed body from target joints and allows clothing fit and framing notes', () => {
  const d = draft({ changes: ['outfit', 'pose', 'background'], outfit: ref('outfit'), pose: ref('pose'),
    descriptions: { outfit: '只换服装面料。高腰水洗牛仔。保留母本机位、胯宽和大腿体量。不要复制服饰模特动作。',
      background: '户外风景' } })
  const selected = { ...version, shape: ref('shape') }
  const { modules, references, prompt } = planFixedEdit(d, selected)
  assert.deepEqual(references.map(ref => ref.image.id), ['master', 'shape', 'outfit', 'pose'])
  assert.match(prompt, /先在图2的固定身体结构上落实目标动作/)
  assert.match(prompt, /图4是动作的视觉来源.*不回退到母版原动作/)
  assert.ok(modules.CLOTHING_PROMPT.some(x => /不沿用母版原动作里的关节画面坐标/.test(x)))
  assert.match(prompt, /镜头与构图沿用图1/)
  assert.match(prompt, /户外风景/)
  assert.deepEqual(d.changes, ['outfit', 'pose', 'background'])
})

test('combined text-only outfit checks only the text actually sent and keeps the selected pose', () => {
  const d = draft({ changes: ['outfit', 'pose'], outfit: ref('not-sent'), outfitMode: 'style-only',
    outfitStyle: '蓝色长袖针织衫。高腰直筒牛仔裤。保留缝线和剪裁。', descriptions: { outfit: '只换服饰。保持母本站姿', pose: '右手扶墙' } })
  const { prompt, references } = planFixedEdit(d, version)
  assert.deepEqual(references.map(ref => ref.image.id), ['master'])
  assert.match(prompt, /落实下方动作目标.*不回退到母版原动作/)
  assert.match(prompt, /右手扶墙/)
  assert.doesNotMatch(prompt, /保持母本站姿/)
  assert.throws(() => planFixedEdit({ ...d, outfitStyle: '深蓝牛仔裤。保留母版的站姿。' }, version), /保留原动作/)
})

test('unseen garment surfaces are completed only inside the selected framing, using the active garment source', () => {
  const pose = ref('rear-pose')
  const outfit = ref('front-only-outfit')
  const combo = draft({ changes: ['outfit', 'pose'], outfit, pose, followPoseFraming: true })
  const image = planFixedEdit(combo, version)
  assert.equal(image.references.length, 3)
  assert.ok(image.modules.CLOTHING_PROMPT.some(x => /新视角衣物补全.*延续图2的服装.*不透明衣料.*不凭空增加开口、镂空、透视或露肤.*不为展示衣物改变动作、体型或取景/.test(x)))
  assert.match(image.prompt, /镜头与构图跟随图3.*半身不补全全身/)
  const keep = planFixedEdit({ ...combo, changes: ['pose'] }, version)
  assert.match(keep.prompt, /保持图1的服饰与配饰/)
  assert.match(keep.prompt, /新视角衣物补全.*延续图1的原服装/)
  const text = planFixedEdit({ ...combo, outfitMode: 'style-only', outfitStyle: '蓝色长袖上衣' }, version)
  assert.deepEqual(text.references.map(x => x.image.id), ['master', 'rear-pose'])
  assert.match(text.prompt, /新视角衣物补全.*延续已指定的服装/)
  const still = planFixedEdit({ ...combo, changes: ['outfit'] }, version)
  assert.doesNotMatch(still.prompt, /新视角衣物补全/)
})

test('outfit edits keep visible chest shape from the master while adapting the new garment design', () => {
  const { modules, references } = planFixedEdit(draft({ outfit: ref('outfit') }), version)
  assert.deepEqual(references.map(({ image }) => image.id), ['master', 'outfit'])
  const body = modules.BODY_PROMPT.join('\n')
  const clothing = modules.CLOTHING_PROMPT.join('\n')
  assert.match(body, /以图1为准，保持可辨认的胸部体量、侧面轮廓以及与肩、腰的相对比例/)
  assert.match(body, /无法判断的部位不推断具体尺寸/)
  assert.match(clothing, /只采用图2的服装与配饰/)
  assert.match(clothing, /领口、胸省、松量、面料和剪裁属于服装设计/)
  assert.match(clothing, /不把参考服装撑出的胸部轮廓当作人物体型/)
  assert.match(clothing, /不复刻母版旧衣的外轮廓/)
})

test('style-only uses the actual shape image number, and pose-only does not add the outfit fit rule', () => {
  const shape = ref('shape')
  const selected = { ...version, identity: ref('identity'), shape }
  const d = draft({ changes: ['outfit', 'pose'], outfit: ref('reference-not-sent'), pose: ref('pose'),
    outfitMode: 'style-only', outfitStyle: '蓝色衬衫' })
  const combined = planFixedEdit(d, selected)
  assert.deepEqual(combined.references.map(({ image }) => image.id), ['master', 'identity', 'shape', 'pose'])
  assert.match(combined.prompt, /以图3为准，保持可辨认的胸部体量/)
  assert.match(combined.prompt, /图4是动作的视觉来源/)
  assert.match(combined.prompt, /款式描述：蓝色衬衫/)
  const poseOnly = planFixedEdit({ ...d, changes: ['pose'] }, selected)
  assert.doesNotMatch(poseOnly.prompt, /保持可辨认的胸部体量|领口、胸省/)
  assert.match(poseOnly.prompt, /保持图1的服饰与配饰/)
})

test('background-only with a separate portrait applies identity while keeping the master as body and styling source', () => {
  const identity = ref('front-portrait')
  const d = draft({ changes: ['background'], descriptions: { background: '客厅阳台' } })
  const { references, modules, prompt } = planFixedEdit(d, { ...version, identity })
  assert.deepEqual(references, [{ image: master, roles: ['master'] }, { image: identity, roles: ['identity'] }])
  assert.match(prompt, /以图1为编辑底图。只修改：按身份参考应用面部与发型、背景；/)
  assert.match(modules.IDENTITY_PROMPT.join(' '), /以图2为面部与发型的唯一身份来源.*不沿用底图原来的面部与发型/)
  assert.match(prompt, /图1是身体形体的唯一视觉基准/)
  assert.match(prompt, /保持图1的服饰与配饰/)
  assert.match(prompt, /保持图1的动作/)
  assert.match(prompt, /镜头与构图沿用图1/)
  assert.match(prompt, /本项修改目标：客厅阳台/)
  assert.match(prompt, /核对面部与发型来自图2，身体形体以图1为准/)
  assert.doesNotMatch(prompt, /保持图1的人物身份|图3/)
})

test('background-only with the master as identity preserves its face and sends one image', () => {
  const { references, prompt } = planFixedEdit(draft({ changes: ['background'], descriptions: { background: '客厅阳台' } }), version)
  assert.deepEqual(references, [{ image: master, roles: ['master', 'identity'] }])
  assert.match(prompt, /只修改：背景；未选的属性保持母版原样/)
  assert.match(prompt, /保持图1的人物身份/)
  assert.doesNotMatch(prompt, /应用面部与发型|图2/)
})

test('the coverage option is off by default and legacy drafts keep exactly the same plan', () => {
  assert.equal(emptyStudio2('gpt-image-2').draft.modestCoverage, false)
  const off = draft({ changes: ['pose'], pose: ref('pose') })
  const legacy = { ...off }
  delete legacy.modestCoverage
  assert.deepEqual(planFixedEdit(off, version), planFixedEdit(legacy, version))
  assert.doesNotMatch(planFixedEdit(off, version).prompt, /严格衣物遮盖/)
  assert.match(planFixedEdit(off, version).prompt, /新视角衣物补全/)
})

test('strict coverage can run on its own with only the original master image', () => {
  const d = draft({ changes: [], modestCoverage: true })
  const { references, prompt } = planFixedEdit(d, version)
  assert.deepEqual(references, [{ image: master, roles: ['master', 'identity'] }])
  assert.match(prompt, /只修改：必要的衣物遮盖/)
  assert.match(prompt, /除下述必要遮盖外，保持图1的服饰与配饰/)
  assert.match(prompt, /胸部、臀部和裆部必须由完整、连续、不透明的衣物覆盖/)
  assert.match(prompt, /不改变人物身份、形体、姿势或构图/)
  assert.equal(restoreStudio2Draft({ draft: d, references }).modestCoverage, true)
})

test('strict coverage takes priority over outfit details without changing pose framing or image roles', () => {
  const d = draft({ changes: ['outfit', 'pose'], outfit: ref('outfit'), pose: ref('pose'), followPoseFraming: true })
  const off = planFixedEdit(d, version)
  const on = planFixedEdit({ ...d, modestCoverage: true }, version)
  assert.deepEqual(on.references, off.references)
  assert.deepEqual(on.modules.POSE_PROMPT, off.modules.POSE_PROMPT)
  assert.deepEqual(on.modules.BODY_PROMPT, off.modules.BODY_PROMPT)
  assert.match(on.prompt, /此要求优先于服饰参考、原服饰及局部修改描述/)
  assert.match(on.prompt, /除必要遮盖外，保留已经明确可见的款式/)
  assert.match(on.prompt, /不补画画面之外的部位/)
})

test('explicit rear pose separates head and torso facing from camera framing and keeps image refs', () => {
  const input = draft({ changes: ['pose', 'outfit'], pose: ref('pose'), outfit: ref('outfit'),
    poseFacing: 'rear', descriptions: { pose: '正脸看镜头，画面右侧手撑桌' } })
  const fixedVersion = { ...version, identity: ref('identity') }
  const normal = planFixedEdit({ ...input, poseFacing: 'auto' }, fixedVersion)
  const back = planFixedEdit(input, fixedVersion)
  assert.deepEqual(back.references, normal.references)
  assert.deepEqual(back.modules.BODY_PROMPT, normal.modules.BODY_PROMPT)
  assert.match(back.prompt, /人物朝向：正背面.*头部不回转，不出现正脸或侧脸/)
  assert.match(back.prompt, /镜头与构图沿用图1/)
  assert.match(back.prompt, /不覆盖上面选定的人物朝向/)
  assert.match(back.prompt, /画面右侧手撑桌/)
  assert.doesNotMatch(back.modules.POSE_PROMPT.join(' '), /提取动作、关节角度、身体朝向/)
  assert.equal(planFixedEdit({ ...input, poseFacing: undefined }, fixedVersion).prompt, normal.prompt)
})

test('rear lookback persists through history restore, respects pose framing and is inert without pose', () => {
  const input = draft({ changes: ['pose'], pose: ref('pose'), poseFacing: 'rear-lookback', followPoseFraming: true })
  const planned = planFixedEdit(input, version)
  assert.match(planned.prompt, /肩胸和骨盆仍背向镜头，只转动头部/)
  assert.match(planned.prompt, /镜头与构图跟随图2/)
  const restored = restoreStudio2Draft({ draft: input, references: planned.references })
  assert.equal(restored.poseFacing, 'rear-lookback')
  assert.equal(planFixedEdit(restored, version).prompt, planned.prompt)
  const outfitOnly = { ...input, changes: ['outfit'], outfit: ref('outfit') }
  assert.equal(planFixedEdit(outfitOnly, version).prompt, planFixedEdit({ ...outfitOnly, poseFacing: undefined }, version).prompt)
})

test('fixed edit uses the selected native provider and leaves legacy GPT settings intact', () => {
  const base = draft({ outfit: ref('outfit') })
  const legacy = planFixedEdit(base, version)
  assert.deepEqual(legacy.request, {
    provider: 'gpt', model: 'gpt-image-2', prompt: legacy.prompt, size: '1024x1536', quality: 'medium',
  })
  for (const [provider, model] of [
    ['gemini', 'gemini-3.1-flash-image'],
    ['qwen', 'qwen-image-3.0-pro'],
    ['doubao', 'doubao-seedream-4-5-251128'],
  ]) {
    const selected = { ...base, provider, model }
    const plan = planFixedEdit(selected, version)
    assert.deepEqual(plan.request, { provider, model, prompt: legacy.prompt, size: '', quality: '' })
    assert.deepEqual(plan.references, legacy.references)
    assert.equal(restoreStudio2Draft({ draft: selected, references: plan.references }).provider, provider)
  }
  assert.throws(() => planFixedEdit({ ...base, provider: 'qwen' }, version), /当前厂商支持的模型/)
})

test('the selected provider can reject oversized requests without silently dropping references', () => {
  const d = draft({ provider: 'gemini', model: 'gemini-3.1-flash-image', changes: ['outfit', 'pose'],
    outfit: ref('outfit'), pose: ref('pose') })
  assert.throws(() => planFixedEdit(d, { ...version, identity: ref('identity') }), /最多发送 3 张参考图，当前 4 张/)
  assert.throws(() => planFixedEdit({ ...d, outfit: ref('outfit', 5 << 20), pose: ref('pose', 5 << 20) },
    { ...version, master: ref('master', 5 << 20), identity: ref('master', 5 << 20) }), /合计最多 14 MiB/)
  assert.throws(() => planFixedEdit({ ...d, descriptions: { pose: '走'.repeat(4000) } }, version), /最多支持 4000 个提示词字符/)
})

test('history import presets a new master and keeps only standalone references from the selected base', () => {
  const image = ref('history-photo')
  const identity = ref('identity')
  const shape = ref('shape')
  const body = { ...defaultBodyProfile(true), headRatio: 7.6 }
  const base = { ...version, identity, shape }
  const settings = historyMasterVersionDefaults(image, base, body)
  assert.deepEqual(settings.master, image)
  assert.deepEqual(settings.identity, identity)
  assert.deepEqual(settings.shape, shape)
  assert.equal(settings.body.headRatio, 7.6)
  const next = makeCharacterVersion({ ...settings, sourceHistoryId: 'record' }, { versions: [base] })
  assert.equal(next.number, 2)
  assert.equal(next.sourceHistoryId, 'record')
  assert.deepEqual(base.master, master)
})

test('history import uses the new photo for identity when the old base had no standalone references', () => {
  const image = ref('history-photo')
  const settings = historyMasterVersionDefaults(image, { ...version, shape: master })
  assert.deepEqual(settings.identity, image)
  assert.equal(settings.shape, undefined)
  assert.equal(settings.body.headRatio, 8.1)
  assert.deepEqual(historyMasterVersionDefaults(image).identity, image)
})


test('saving a Studio 2 result targets its original role and version, not the newest or currently selected role', () => {
  const newer = { ...version, number: 2, master: ref('newer-source'), identity: ref('newer-face') }
  const other = { ...version, master: ref('other-source') }
  const assets = [
    { id: 'active', name: 'Same visible name', versions: [other] },
    { id: 'source', name: 'Same visible name', versions: [version, newer] },
  ]
  const result = { draft: { assetId: 'source', version: version.number }, version }
  const selection = studio2ResultMasterTarget(assets, result)
  assert.deepEqual(selection, { assetId: 'source', version: version.number })
  const original = assets[1].versions.find(row => row.number === selection.version)
  const next = makeCharacterVersion(historyMasterVersionDefaults(ref('result'), original), assets[1])
  assert.equal(next.number, 3)
  assert.equal(next.master.id, 'result')
  assert.equal(assets[1].versions.length, 2)

  assert.equal(studio2ResultMasterTarget([assets[0]], result), undefined)
  assert.equal(studio2ResultMasterTarget([assets[0], { ...assets[1], versions: [newer] }], result), undefined)
  assert.equal(studio2ResultMasterTarget(assets, { ...result, version: { ...version, master: other.master } }), undefined)
})

test('upright is opt-in and keeps the selected camera, facing and image roles', () => {
  const base = draft({ changes: ['pose'], pose: ref('pose'), poseFacing: 'rear',
    followPoseFraming: true, descriptions: { pose: '手臂自然下垂' } })
  const off = planFixedEdit(base, version)
  const on = planFixedEdit({ ...base, uprightPose: true }, version)
  assert.doesNotMatch(off.prompt, /人物直立（独立站立）/)
  assert.deepEqual(off.references, on.references)
  assert.equal(on.request.prompt, on.prompt)
  assert.match(on.prompt, /人物直立（独立站立）.*不再倚靠.*不拉长腿/)
  assert.match(on.prompt, /不覆盖直立与落地支撑.*手臂自然下垂/)
  assert.match(on.prompt, /镜头与构图跟随图2/)
  assert.match(on.prompt, /人物朝向：正背面/)
  assert.match(on.prompt, /保持图1的服饰与配饰/)
  const restored = restoreStudio2Draft({ draft: { ...base, uprightPose: true }, references: on.references })
  assert.equal(planFixedEdit(restored, version).prompt, on.prompt)
})

test('upright alone supplies an action without an image and is ignored when action is off', () => {
  const on = planFixedEdit(draft({ changes: ['pose'], uprightPose: true, followPoseFraming: true }), version)
  assert.deepEqual(on.references.map(row => row.image.id), ['master'])
  assert.match(on.prompt, /镜头与构图沿用图1/)
  assert.match(on.prompt, /人物直立（独立站立）/)
  const inactive = draft({ outfit: ref('outfit'), uprightPose: true })
  assert.equal(planFixedEdit(inactive, version).prompt, planFixedEdit({ ...inactive, uprightPose: false }, version).prompt)
})

test('a new character version uses the highest existing number independent of the selected base or storage order', () => {
  const later = { ...version, number: 7 }
  const existing = { versions: [later, version] }
  const next = makeCharacterVersion({ master: version.master, identity: version.identity, body: version.body }, existing)
  assert.equal(next.number, 8)
  assert.deepEqual(existing.versions, [later, version])
})
