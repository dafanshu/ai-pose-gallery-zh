import assert from 'node:assert/strict'
import test from 'node:test'
import { FACE_TEMPLATE_PRESETS, faceTemplateRows, readFaceTemplateDraft, writeFaceTemplateDraft } from '../src/lib/androidFaceTemplate.ts'
import { buildAndroidStudioPrompt, prepareAndroidStudioRequest } from '../src/services/aiGenerator.ts'
import { uploadedReferences } from '../src/lib/recipeImages.ts'
import { DEFAULT_API_CONFIG } from '../src/store/apiConfig.ts'
import { androidFormConfig } from '../src/lib/androidStudio.ts'

const empty = { portrait: null, costume: null, pose: null, extraImages: [] }
const face = [0, 1, 2]
const png = 'data:image/png;base64,iVBORw0KGgo='
const jpeg = 'data:image/jpeg;base64,/9j/'
const pose = uploadedReferences('pose', png, 10, 10, 0).pose
const costume = uploadedReferences('costume', jpeg, 10, 10, 0).costume
const portrait = uploadedReferences('portrait', png, 10, 10, 0).portrait
const brief = '使用窗边柔光。\n背景放一株绿植。'
const config = androidFormConfig({ ...structuredClone(DEFAULT_API_CONFIG), activeProvider: 'gpt' })

test('applied template is replaceable and preserves null, empty or handwritten text', () => {
  for (const text of [null, '', brief, brief + '\n']) {
    let draft = writeFaceTemplateDraft(text, face)
    assert.deepEqual(readFaceTemplateDraft(draft), { text, face })
    draft = writeFaceTemplateDraft(readFaceTemplateDraft(draft).text, [2, 1, 2])
    assert.equal(draft.match(/RS_FACE_V1/g).length, 1)
    assert.deepEqual(readFaceTemplateDraft(draft), { text, face: [2, 1, 2] })
    assert.equal(writeFaceTemplateDraft(readFaceTemplateDraft(draft).text, null), text)
    assert.deepEqual(readFaceTemplateDraft(text), { text, face: null })
  }
})

test('a group change affects only that group and keeps separate instructions', () => {
  const recipe = { ...empty, costume, pose }
  const a = buildAndroidStudioPrompt(recipe, 'realistic', writeFaceTemplateDraft(brief, face))
  const b = buildAndroidStudioPrompt(recipe, 'realistic', writeFaceTemplateDraft(brief, [0, 2, 2]))
  const [oldEye, newEye] = [faceTemplateRows(face)[1].phrase, faceTemplateRows([0, 2, 2])[1].phrase]
  assert.ok(a.includes(oldEye))
  assert.equal(b, a.replace(oldEye, newEye))
  assert.ok(b.includes(brief))
  assert.match(b, /服饰槽.*穿搭的唯一来源/)
  assert.match(b, /姿势槽.*动作、镜头与构图的唯一来源/)
  assert.doesNotMatch(b, /不添加五官|RS_FACE_V1/)
  assert.match(buildAndroidStudioPrompt(recipe, 'realistic', brief), /不添加五官/)
  const request = prepareAndroidStudioRequest(recipe, config, writeFaceTemplateDraft(brief, face))
  assert.deepEqual(request.images, [jpeg, png])
  assert.equal(request.prompt, a)
})

test('reference portrait takes priority, regardless of recipe branch', () => {
  for (const recipe of [{ ...empty, portrait }, { ...empty, portrait, pose, costume }]) {
    for (const text of [null, brief]) {
      assert.equal(buildAndroidStudioPrompt(recipe, 'realistic', writeFaceTemplateDraft(text, face)),
        buildAndroidStudioPrompt(recipe, 'realistic', text))
    }
  }
})

test('with a costume reference alone, automatic and handwritten prompts remain intact', () => {
  const recipe = { ...empty, costume }
  for (const text of [null, brief]) {
    const base = buildAndroidStudioPrompt(recipe, 'realistic', text)
    const prompt = buildAndroidStudioPrompt(recipe, 'realistic', writeFaceTemplateDraft(text, face))
    assert.ok(prompt.startsWith(base + '\n\n【人物身份】'))
    assert.doesNotMatch(prompt, /RS_FACE_V1/)
  }
  assert.throws(() => prepareAndroidStudioRequest(empty, config, writeFaceTemplateDraft(brief, face)), /1–6/)
})


test('the distinct fourth preset adds a broad face and relaxed deeper eyes without resetting saved presets', () => {
  const preset = FACE_TEMPLATE_PRESETS.find(item => item.label === '沉稳大气')
  assert.deepEqual(preset.selection, [3, 3, 0])
  const draft = writeFaceTemplateDraft(brief, preset.selection)
  assert.deepEqual(readFaceTemplateDraft(draft), { text: brief, face: [3, 3, 0] })
  assert.deepEqual(readFaceTemplateDraft(brief + '\n\n[[RS_FACE_V1:2,2,2;custom]]'), { text: brief, face: [2, 2, 2] })
  const prompt = buildAndroidStudioPrompt({ ...empty, pose }, 'realistic', draft)
  assert.match(prompt, /颧骨不过高.*有支撑感的下颌/)
  assert.match(prompt, /眼窝有层次.*眼尾不挑/)
  assert.match(prompt, /使用窗边柔光/)
  assert.doesNotMatch(prompt, /RS_FACE_V1/)
})
