import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { STYLE_PRESETS } from '../src/services/aiGenerator.ts'
import { backReferencePanelBounds, backReferencePrompt, backReferenceSnapshot, emptyBackReference, resolveBackReferenceStyle, planBackReference } from '../src/lib/androidStudio3BackReference.ts'
import { createBackStudio3Record, studio3ResultLabel } from '../src/lib/androidStudio3.ts'
import { archiveTarget } from '../src/lib/androidCharacterArchive.ts'
import { studio3BackupMetadata } from '../src/lib/remoteBackupMetadata.ts'
import { planStudio3, TURNAROUND_PROMPT } from '../src/lib/androidStudio3.ts'

const photo = id => {
  const bytes = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.from(id)])
  const value = 'data:image/png;base64,' + bytes.toString('base64')
  return { image: { id, bytes: bytes.length }, value, thumb: value }
}
const rear = photo('rear-fixture')
const one = { ...emptyBackReference(), rear, confirmed: true }

test('rear-only mode keeps visible dimensions as fixed constraints, and treats missing face and chest as inference', () => {
  const plan = planBackReference(one)
  assert.deepEqual(plan.images, [rear.value])
  assert.equal(plan.size, '1536x1024')
  assert.match(plan.prompt, /严格保留其已知可见形状与视觉体量：肩宽、腰宽、胯宽/)
  assert.match(plan.prompt, /大腿、小腿粗细、腿间距/)
  assert.match(plan.prompt, /不得瘦身、收胯、缩腿粗、拉长腿/)
  assert.match(plan.prompt, /脸型、五官在背影中不可见/)
  assert.match(plan.prompt, /不可见的真实身体尺寸不能仅凭背影确定/)
  assert.match(plan.prompt, /背面原图由应用在本地作为三视图右格/)
  assert.match(plan.prompt, /无第三格、无背面、无图1拼贴/)
  assert.match(plan.prompt, /左半格仅一张正面 0°，右半格仅一张人物左正侧面 90°/)
  const preset = planBackReference({ ...one, face: 'oval' })
  assert.match(preset.prompt, /脸型按用户指定：鹅蛋脸/)
  assert.deepEqual(preset.images, plan.images)
  assert.equal(planStudio3(rear.image).prompt, TURNAROUND_PROMPT)
  assert.notEqual(plan.prompt, TURNAROUND_PROMPT)
})

test('multi-reference roles and order are exact, and never override known rear body proportions', () => {
  const refs = ['face','left','body','front'].map(role => ({ photo: photo(role), role }))
  const plan = planBackReference({ ...one, face: 'diamond', extras: refs }, { provider: 'doubao', model: 'doubao-seedream-4-5-251128', quality: 'medium' })
  assert.deepEqual(plan.images, [rear.value,...refs.map(row => row.photo.value)])
  assert.match(plan.prompt, /图2：只采用脸部身份与五官特征，忽略其身体/)
  assert.match(plan.prompt, /图3：用户指定同一角色左侧面/)
  assert.match(plan.prompt, /图4：只采用与图1相容的可见形体厚度/)
  assert.match(plan.prompt, /图5：用户指定同一角色正面/)
  assert.match(plan.prompt, /脸型按用户指定：菱形脸/)
  assert.match(plan.prompt, /任何与图1可确认的轮廓、动作或服饰冲突的信息均舍弃/)
  assert.match(backReferencePrompt('auto', ['front']), /脸型优先采用用户指定脸部参考或同一角色正侧面/)
  assert.throws(() => planBackReference({ ...one, extras: refs }, { provider: 'gemini', quality: 'medium' }), /最多支持 3 张/)
  assert.throws(() => planBackReference({ ...one, extras: [{ role: 'body', photo: rear }] }), /重复/)
  assert.throws(() => planBackReference({ ...one, confirmed: false }), /确认图1/)
  assert.throws(() => planBackReference({ ...one, rear: undefined }), /确认图1/)
  assert.throws(() => planBackReference({ ...one, rear: { ...rear, value: 'https://example.invalid/image.png' } }), /本机/)
  assert.throws(() => planBackReference({ ...one, rear: { ...rear, image: { ...rear.image, bytes: 7 } } }), /大小/)
  assert.throws(() => planBackReference({ ...one, face: 'unknown' }), /脸型/)
})

test('two equal-width source pieces cover every pixel, invalid landscape shape is rejected', () => {
  assert.deepEqual(backReferencePanelBounds(1536, 1024), [{ x:0,width:768,height:1024 }, {x:768,width:768,height:1024}])
  const odd = backReferencePanelBounds(1537, 1024)
  assert.equal(odd[0].width + odd[1].width, 1537)
  assert.equal(odd[1].x, odd[0].width)
  assert.throws(() => backReferencePanelBounds(512, 768), /双格/)
  assert.throws(() => backReferencePanelBounds(3000, 1024), /双格/)
})

test('back record remains independent of existing mother, backup preserves ordered opaque metadata not image bytes', async () => {
  const inputs = {...one,face:'long',extras:[{photo:photo('https://private.invalid/source'),role:'face'}]}
  const plan = planBackReference(inputs)
  const snapshot = backReferenceSnapshot(inputs)
  const item = createBackStudio3Record(plan, snapshot)
  assert.equal(studio3ResultLabel(item), '三视图 · 背影补全')
  assert.deepEqual(item.backReference, snapshot)
  assert.equal(item.snapshot.masterId, rear.image.id)
  assert.equal(item.snapshot.assetId, '')
  const assets = [{id:'a',name:'existing',versions:[{number:1,master:{id:'m',bytes:3}}]}]
  assert.equal(archiveTarget(assets,item), undefined)
  assert.equal(archiveTarget(assets,item,{assetId:'a',version:1,masterId:'m'}).assetId,'a')
  const meta = await studio3BackupMetadata(item, 1134)
  assert.equal(meta.form.inputMode, 'back-reference')
  assert.equal(meta.form.composition, 'back-original-layout-v1')
  assert.equal(meta.form.face, 'long')
  assert.equal(meta.form.slots.master.refId, rear.image.id)
  assert.equal(meta.form.references[0].role,'face')
  assert.match(meta.form.references[0].refId,/^ref-[a-f0-9]{64}$/)
  assert.equal(meta.generation.finalPrompt,plan.prompt)
  assert.equal(meta.generation.params.n,1)
  assert.doesNotMatch(JSON.stringify(meta),/data:image|private.invalid/)
})

test('rear correction is explicit opt-in; omitted and false modes remain equivalent', () => {
  assert.equal(emptyBackReference().correctRear, false)
  const legacy = { rear, confirmed: true, face: 'auto', extras: [] }
  const off = { ...legacy, correctRear: false }
  assert.deepEqual(planBackReference(off), planBackReference(legacy))
  assert.deepEqual(backReferenceSnapshot(off), backReferenceSnapshot(legacy))
  assert.equal(backReferenceSnapshot(off).correctRear, undefined)
  assert.match(planBackReference(off).prompt, /绝不要求模型重绘或输出第三格/)
  assert.match(planBackReference(off).prompt, /严格等宽两格/)
  assert.doesNotMatch(planBackReference(off).prompt, /正后方校正、动作及背景/)
})

test('one correction request explicitly targets three views while preserving source order and morphology', () => {
  const refs = [{photo: photo('face-ref'),role:'face'}, {photo: photo('same-left'),role:'left'}]
  const inputs = { ...one, correctRear: true, face: 'round', extras: refs }
  const plan = planBackReference(inputs)
  assert.deepEqual(plan.images,[rear.value,...refs.map(x=>x.photo.value)])
  assert.equal(plan.size,'1536x1024')
  assert.match(plan.prompt,/严格保留其已知可见形状与视觉体量/)
  assert.match(plan.prompt,/不得瘦身、收胯、缩腿粗、拉长腿/)
  assert.match(plan.prompt,/删除无关背景、杂物/)
  assert.match(plan.prompt,/统一简洁浅灰背景/)
  assert.match(plan.prompt,/右为正后方 180°/)
  assert.match(plan.prompt,/完整全身头顶到鞋底入镜/)
  assert.match(plan.prompt,/一次生成一张横版等宽三格图片/)
  assert.match(plan.prompt,/右格仅校正后正背面 180°/)
  assert.match(plan.prompt,/第三格是校正候选而不是背影原始像素/)
  assert.match(plan.prompt,/图2：只采用脸部身份与五官/)
  assert.match(plan.prompt,/图3：用户指定同一角色左侧面/)
  assert.match(plan.prompt,/脸型按用户指定：圆脸/)
  assert.doesNotMatch(plan.prompt,/无第三格|绝不要求模型重绘或输出第三格/)
  assert.throws(()=>planBackReference({...inputs,confirmed:false}),/允许校正/)
  assert.equal(backReferenceSnapshot(inputs).correctRear,true)
  assert.equal(backReferenceSnapshot(inputs).rear.id,rear.image.id)
})

test('three-pane correction splits the entire width, not the default two-pane partition', () => {
  assert.deepEqual(backReferencePanelBounds(1536,1024,true),[
    {x:0,width:512,height:1024}, {x:512,width:512,height:1024}, {x:1024,width:512,height:1024}
  ])
  const odd=backReferencePanelBounds(1537,1024,true)
  assert.equal(odd.reduce((sum,pane)=>sum+pane.width,0),1537)
  assert.equal(odd[1].x,odd[0].width)
  assert.equal(odd[2].x,odd[0].width+odd[1].width)
  assert.equal(backReferencePanelBounds(1536,1024).length,2)
  assert.throws(()=>backReferencePanelBounds(512,768,true),/横版三格/)
})

test('rear correction is traceable in history, remote metadata and archive labels without uploading source bytes', async () => {
  const inputs={...one,correctRear:true}
  const item=createBackStudio3Record(planBackReference(inputs),backReferenceSnapshot(inputs))
  assert.equal(item.backReference.correctRear,true)
  assert.equal(studio3ResultLabel(item),'三视图 · 背影校正补全')
  const meta=await studio3BackupMetadata(item,1135)
  assert.equal(meta.form.rearCorrection,true)
  assert.equal(meta.form.composition,'back-corrected-triptych-v1')
  assert.equal(meta.generation.params.n,1)
  assert.equal(meta.form.slots.master.refId,rear.image.id)
  assert.doesNotMatch(JSON.stringify(meta),/data:image/)
  const {orderedArchiveViews}=await import('../src/lib/androidCharacterArchive.ts')
  const corrected={id:'generated-rear',bytes:34,angle:'rear'}
  const archive={id:'test',createdAt:1,views:[corrected],rearCorrectionSource:rear.image}
  assert.equal(orderedArchiveViews(archive)[0].label,'校正背面')
  assert.equal(orderedArchiveViews(archive)[0].image.id,corrected.id)
  assert.equal(archive.rearCorrectionSource.id,rear.image.id)
  assert.equal(orderedArchiveViews({...archive,rearCorrectionSource:undefined})[0].label,'背面')
})


test('generated-view completeness overrides mosaic and source crop in both modes without relaxing observed geometry or requiring hidden limbs to appear', () => {
  for (const correctRear of [false, true]) {
    for (const face of ['auto', 'round']) {
      const masked = photo('synthetic-mosaic-face-ref')
      const cropped = photo('synthetic-cropped-occluded-rear')
      const inputs = { ...one, rear: cropped, correctRear, face, extras: [{ photo: masked, role: 'front' }] }
      const plan = planBackReference(inputs)
      assert.deepEqual(plan.images, [cropped.value, masked.value])
      assert.match(plan.prompt, /图1及全部附加参考中的马赛克、像素化、模糊、遮脸贴纸、黑块、外部遮挡及画幅裁切仅表示信息缺失/)
      assert.match(plan.prompt, /不复制到任何生成格/)
      assert.match(plan.prompt, /没有清晰证据时新设计虚构五官，不反推、复原或声称识别被遮蔽的真实面容/)
      assert.match(plan.prompt, /主动合理补全画外或被无关物体遮挡的头、手臂、手、腿、脚及相应衣物鞋履/)
      assert.match(plan.prompt, /绝不为补全而改变已知形状、体量或姿态/)
      assert.match(plan.prompt, /侧面远侧手臂被躯干挡住/)
      assert.match(plan.prompt, /不要求强行露出每个肢体/)
      assert.match(plan.prompt, /所有生成格都要从头顶到鞋底完整全身入镜/)
      assert.match(plan.prompt, /不重绘默认模式本地使用的背影原图/)
      assert.doesNotMatch(plan.prompt, /半身保持原有裁切|不补画图外身体/)
      assert.match(plan.prompt, /严格保留其已知可见形状与视觉体量/)
      assert.match(plan.prompt, /保持服饰覆盖，不移除衣物/)
      assert.equal(backReferenceSnapshot(inputs).rear.id, cropped.image.id)
      assert.equal(backReferencePanelBounds(1536,1024,correctRear).length, correctRear ? 3 : 2)
      assert.equal(createBackStudio3Record(plan, backReferenceSnapshot(inputs)).snapshot.masterId, cropped.image.id)
      if(correctRear) assert.match(plan.prompt, /一次生成一张横版等宽三格图片/)
      else assert.match(plan.prompt, /绝不要求模型重绘或输出第三格/)
    }
  }
  assert.match(TURNAROUND_PROMPT, /半身母版只做同范围的三视图/)
  assert.doesNotMatch(TURNAROUND_PROMPT, /生成候选完整性/)
})


test('no style preset retains the exact 1137 prompts and snapshot shape for legacy restore', () => {
  const old = { rear, confirmed: true, face: 'auto', extras: [] }
  assert.equal(emptyBackReference().stylePreset, 'none')
  for (const [correctRear, hash] of [
    [false, 'ef068644ab62963f83c9695a1836e073791bc1a76bcbe1164d676c6ae7adaef8'],
    [true, '8e4819e6e6eab7ff08b1f88fcc21e070180848f1c91d6980538716120710bd21'],
  ]) {
    const legacy = { ...old, correctRear }
    const none = { ...legacy, stylePreset: 'none' }
    const prompt = planBackReference(legacy).prompt
    assert.equal(createHash('sha256').update(prompt).digest('hex'), hash)
    assert.deepEqual(planBackReference(none), planBackReference(legacy))
    assert.deepEqual(backReferenceSnapshot(none), backReferenceSnapshot(legacy))
    assert.equal(backReferenceSnapshot(none).stylePreset, undefined)
  }
  assert.equal(resolveBackReferenceStyle('toString'), 'none')
  assert.equal(resolveBackReferenceStyle('unknown'), 'none')
})

test('all Studio 1 visual presets apply only to new panes; photographic presets avoid plastic skin', async () => {
  const photoreal = ['realistic', 'fashion', 'film']
  for (const [stylePreset, info] of Object.entries(STYLE_PRESETS)) {
    if (stylePreset === 'none') continue
    for (const correctRear of [false, true]) {
      const inputs = { ...one, correctRear, stylePreset, face: 'round', extras: [{ photo: photo('face'), role: 'face' }] }
      const plan = planBackReference(inputs)
      assert.deepEqual(plan.images, [rear.value, inputs.extras[0].photo.value])
      assert.equal(plan.size, '1536x1024')
      assert.ok(plan.prompt.includes(info.label + '：'), stylePreset)
      assert.match(plan.prompt, /画风只按用户选定预设/)
      assert.doesNotMatch(plan.prompt, /已见服饰及画风/)
      assert.match(plan.prompt, /严格保留其已知可见形状与视觉体量/)
      assert.match(plan.prompt, /脸型按用户指定：圆脸/)
      assert.match(plan.prompt, /不新增马赛克、模糊块或缺肢/)
      assert.match(plan.prompt, /不因画风加入新场景、道具或视角/)
      assert.match(plan.prompt, /不要求强行露出每个肢体/)
      if (correctRear) {
        assert.match(plan.prompt, /统一简洁浅灰背景/)
        assert.match(plan.prompt, /一次生成一张横版等宽三格图片/)
        assert.match(plan.prompt, /原背影独立保留/)
      } else {
        assert.match(plan.prompt, /严格等宽两格/)
        assert.match(plan.prompt, /右格仍本地等比显示原背影，可能存在画风差异/)
      }
      if (photoreal.includes(stylePreset)) {
        assert.match(plan.prompt, /自然细微毛孔/)
        assert.match(plan.prompt, /避免磨皮、美颜滤镜、蜡像感、塑料反光/)
        assert.match(plan.prompt, /不改变五官、年龄或肤色/)
      } else {
        assert.doesNotMatch(plan.prompt, /自然细微毛孔|避免磨皮、美颜滤镜/)
      }
      const snapshot = backReferenceSnapshot(inputs)
      assert.equal(snapshot.stylePreset, stylePreset)
      const meta = await studio3BackupMetadata(createBackStudio3Record(plan, snapshot), 1138)
      assert.deepEqual(meta.form.style, { name: stylePreset })
      assert.equal(meta.generation.finalPrompt, plan.prompt)
      assert.equal(meta.generation.params.n, 1)
      assert.doesNotMatch(JSON.stringify(meta), /data:image/)
      assert.equal(planStudio3(rear.image).prompt, TURNAROUND_PROMPT)
    }
  }
})
