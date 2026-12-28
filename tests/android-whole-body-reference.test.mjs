import assert from 'node:assert/strict'
import test from 'node:test'
import { androidReferencePlan, androidReferenceSummary } from '../src/lib/androidReferencePlan.ts'
import { androidGenerationRequest, androidFormConfig } from '../src/lib/androidStudio.ts'
import { defaultBodyProfile } from '../src/lib/bodyProfile.ts'
import { buildAndroidStudioPrompt, prepareAndroidStudioRequest } from '../src/services/aiGenerator.ts'
import { uploadedReferences } from '../src/lib/recipeImages.ts'
import { serializeAndroidBackup, parseAndroidBackup, androidBackupPreferences } from '../src/lib/androidBackup.ts'
import { prepareHistoryRestore, snapshotGeneration } from '../src/lib/generationSnapshot.ts'
import { comparisonReferences, wholeBodyComparisonReference } from '../src/lib/comparisonReferences.ts'
import { DEFAULT_API_CONFIG } from '../src/store/apiConfig.ts'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJm0AAAAASUVORK5CYII=','base64')
const img=name=>'data:image/png;base64,'+Buffer.concat([png,Buffer.from(name)]).toString('base64')
const refs=uploadedReferences('fixture',img('slots'),1,1,68)
const whole={id:'whole',name:'未发送的本地备注.png',url:img('whole original'),cropUrl:img('torso crop'),
  useFeatures:'曝光专用背景',excludeFeatures:'干扰词不得传入',useAsPose:true,bodyOverrides:['chestShape','legThickness','hipWidth']}
const local={id:'local',name:'局部图',url:img('local'),bodyOverrides:['legThickness']}
const config=androidFormConfig({...DEFAULT_API_CONFIG,activeProvider:'gpt'})
const recipe={...refs,wholeBodyReferenceId:'whole',extraImages:[local,whole],bodyProfile:{
  ...defaultBodyProfile(true),headRatio:8.1,legRatio:'偏长',waistHipRatio:'曲线明显',
}}
const promptFor=(r=recipe)=>buildAndroidStudioPrompt(r,'realistic',null)

const galleryPortrait={...refs.portrait, 分区:'本机图库', 原图:img('headshot'), 缩略图:img('headshot')}

test('gallery headshot is an identity reference, not a face overlay or head scale guide', () => {
  const useGallery={...recipe, portrait:galleryPortrait}
  const custom='柔和窗光，衣料质感清晰。'
  const prompt=buildAndroidStudioPrompt(useGallery, config.stylePreset, custom)
  const request=prepareAndroidStudioRequest(useGallery, config, custom)
  assert.equal(request.prompt,prompt)
  assert.deepEqual(request.images,[img('headshot'),img('slots'),img('slots'),whole.url])
  assert.match(prompt,/图1仅提供脸型、五官、面部内部比例/)
  assert.match(prompt,/不要沿用头像在原图中的大小、头肩比例.*布光/)
  assert.match(prompt,/按图4能可靠判断的头身关系定头部尺度/)
  assert.doesNotMatch(prompt,/按形体表单的头身比例/)
  assert.match(prompt,/脸、耳、下颌、颈肩与身体作为同一个人物连续绘制/)
  assert.match(prompt,/同一光源和白平衡.*保留自然明暗差异/)
  assert.match(prompt,/避免接缝、硬边、光晕和肤色或质感突变/)
  assert.match(prompt,/柔和窗光，衣料质感清晰。/)
})

test('gallery-only recipe uses natural head scaling, or the enabled body form when present', () => {
  const solo={portrait:galleryPortrait,costume:null,pose:null}
  const brief='半身取景，穿米色上衣。'
  const auto=buildAndroidStudioPrompt(solo,'realistic',brief)
  assert.match(auto,/按目标人物的肩宽、颈长、景别与透视确定头部尺度/)
  assert.match(auto,/半身取景，穿米色上衣。/)
  assert.doesNotMatch(auto,/保留图1人物原有可见服装|图2|整图保体型/)
  const form={...solo,bodyProfile:{...defaultBodyProfile(true),headRatio:8.1}}
  assert.match(promptFor(form),/按形体表单的头身比例定头部尺度/)
  assert.match(promptFor(form),/8\.1 头身比例/)
  assert.doesNotMatch(promptFor({...recipe, portrait:null}),/颈肩与身体作为同一个人物连续绘制/)
})

test('four-photo mode sends the full body source, never its crop or competing shape parameters',()=>{
  const p=androidReferencePlan(recipe)
  const prompt=promptFor()
  assert.deepEqual(p.pose,{kind:'main',index:3})
  assert.equal(p.wholeBody?.index,4)
  assert.deepEqual(p.sources,{})
  assert.equal(p.useBodyForm,false)
  assert.match(androidReferenceSummary(recipe).join('|'),/动作、镜头与景别：图3.*服饰：图2.*整图保体型：图4/)
  assert.match(prompt,/根据提供的 4 张参考图/)
  assert.match(prompt,/图4是可确认形体的唯一基准.*肩宽.*腰胯比例.*四肢骨段比例.*体量/)
  assert.match(prompt,/图3确定左右腿的承重、屈伸、交叠与可见脚落点，再用图4可确认的骨段比例与体量落实动作/)
  assert.match(prompt,/只提取图2.*颜色、款式/)
  assert.doesNotMatch(prompt,/8\.1|躯干长度倾向|曲线明显|独立人物形体设定|曝光专用背景|干扰词不得传入|未发送的本地备注|图5/)
  const r=androidGenerationRequest(recipe,config,prompt)
  assert.deepEqual(r.images,[img('slots'),img('slots'),img('slots'),whole.url])
})

test('whole body source cannot double as pose even if previously enabled on that card',()=>{
  const noPose={...recipe,pose:null,bodyProfile:undefined}
  assert.equal(androidReferencePlan(noPose).pose,null)
  assert.match(promptFor(noPose),/未提供姿势图/)
  const second={...noPose,extraImages:[...noPose.extraImages,{id:'pose',name:'备用姿势图',url:img('other pose'),useAsPose:true}]}
  const p=androidReferencePlan(second)
  assert.equal(p.wholeBody?.index,3)
  assert.deepEqual(p.pose,{kind:'extra',index:4})
  assert.match(promptFor(second),/图4确定左右腿.*用图3可确认的骨段比例/)
  const legacy={...recipe,wholeBodyReferenceId:undefined}
  assert.match(promptFor(legacy),/独立人物形体设定[\s\S]*8\.1 头身/)
  assert.deepEqual(legacy.extraImages,recipe.extraImages)
})

test('a missing selected reference is blocked, rather than silently using a different shape',()=>{
  const stale={...recipe,wholeBodyReferenceId:'missing'}
  assert.match(promptFor(stale),/整图体型基准已丢失/)
  assert.throws(()=>androidGenerationRequest(stale,config,promptFor(stale)),/整图体型基准已丢失/)
})

test('backup and history round trips retain reference selection and compare the actual full image',async()=>{
  const prompt=promptFor()
  const snapshot=await snapshotGeneration(recipe,config,prompt,null)
  snapshot.submittedExtraOffsets=[1]
  const row={provider:'gpt',prompt,id:'whole-shape',createdAt:1,model:'gpt-image-1',imageUrl:img('result'),recipeSummary:'fixture',snapshot}
  assert.deepEqual(comparisonReferences(row).slice(3).map(item=>item.url),[whole.url])
  assert.match(comparisonReferences(row)[3].label,/整图体型基准/)
  const restored=prepareHistoryRestore(row)
  assert.equal(restored.kind,'full')
  assert.equal(restored.snapshot.recipe.wholeBodyReferenceId,'whole')
  const b={recipe,history:[row],customPrompt:null,poseDepthMode:false,preferences:androidBackupPreferences(config)}
  const decoded=parseAndroidBackup(new TextDecoder().decode(serializeAndroidBackup(b)))
  assert.equal(decoded.recipe.wholeBodyReferenceId,'whole')
  assert.equal(decoded.history[0].snapshot.recipe.wholeBodyReferenceId,'whole')
  assert.equal(decoded.recipe.extraImages[1].cropUrl,whole.cropUrl)
  assert.equal(promptFor(decoded.recipe),prompt)
})

test('partially visible shape does not define stature or the output crop', () => {
  const partial = { ...whole, url: img('reference with lower legs outside frame') }
  const full = { ...recipe, extraImages: [partial] }
  const prompt = buildAndroidStudioPrompt(full, 'realistic', '全身取景')
  assert.match(prompt, /只有从头到脚完整可见.*才保留该图的全身头身比和腿身比/)
  assert.match(prompt, /不要把裁切边缘当脚底，不用可见像素高度推算全身头身比/)
  assert.match(prompt, /目标是全身时.*补足画框内缺失的小腿、脚踝或脚.*头脚完整/)
  assert.match(prompt, /目标是半身或局部时.*不为补齐四肢而拉远/)
  assert.match(prompt, /图3（姿势槽）是动作、镜头与构图的唯一来源/)
  assert.deepEqual(androidGenerationRequest(full, config, prompt).images, [img('slots'), img('slots'), img('slots'), partial.url])

  const noPose = { ...full, pose: null }
  const textOnly = buildAndroidStudioPrompt(noPose, 'realistic', '半身取景')
  assert.match(textOnly, /图3是可确认形体的唯一基准/)
  assert.match(textOnly, /未提供姿势图[\s\S]*半身取景/)
  assert.doesNotMatch(textOnly, /图4/)
  assert.doesNotMatch(promptFor({ ...full, wholeBodyReferenceId: undefined }), /缺失骨段视为未知/)
})

test('text outfit replaces the image, renumbers pose and shape, and blocks clothing-only extras', () => {
  const costume = { ...recipe.costume, 预览图: img('only the outfit slot'), 服装名称: '不应发出的本地服饰名称' }
  const outfitText = '水洗蓝直筒裤，浅色明线'
  const textRecipe = { ...recipe, costume, outfitMode: 'style-only', outfitStyle: outfitText,
    extraImages: [...recipe.extraImages, { id:'outfit-extra', name:'冲突图', url:img('other outfit'), useFeatures:'服装' }] }
  const plan = androidReferencePlan(textRecipe)
  assert.equal(plan.costume, null)
  assert.equal(plan.pose.index, 2)
  assert.equal(plan.wholeBody.index, 3)
  assert.deepEqual(androidGenerationRequest(textRecipe, config, promptFor(textRecipe)).images, [img('slots'), img('slots'), whole.url])
  assert.match(promptFor(textRecipe), /图2（姿势槽）.*动作、镜头与构图/)
  assert.match(promptFor(textRecipe), /按已确认的款式描述穿搭：水洗蓝直筒裤/)
  assert.match(promptFor(textRecipe), /体量和比例分别保持.*躯干厚度、臀胯宽度及大腿厚度/)
  assert.doesNotMatch(promptFor(textRecipe), /图4|不应发出的本地服饰名称|只提取图/)
  assert.match(androidReferenceSummary(textRecipe).join('|'), /服饰：只发文字/)
  const imageRecipe = { ...textRecipe, outfitMode: 'image' }
  assert.deepEqual(androidGenerationRequest(imageRecipe, config, promptFor(imageRecipe)).images, [img('slots'), costume.预览图, img('slots'), whole.url])
  assert.doesNotMatch(promptFor(imageRecipe), /水洗蓝直筒裤/)
})

test('text-only outfit needs confirmation text and at least one actual image; manual text needs no outfit image', () => {
  const manual = { portrait: recipe.portrait, costume: null, pose: null, outfitMode: 'style-only', outfitStyle: '棉质白衬衫' }
  assert.deepEqual(androidGenerationRequest(manual, config, promptFor(manual)).images, [img('slots')])
  assert.match(promptFor(manual), /棉质白衬衫/)
  const blank = { ...recipe, outfitMode: 'style-only', outfitStyle: ' ' }
  assert.match(promptFor(blank), /填写或采用/)
  assert.throws(() => androidGenerationRequest(blank, config, promptFor(blank)), /填写或采用/)
  const noImages = { ...manual, portrait: null, costume: recipe.costume }
  assert.match(promptFor(noImages), /至少一张可发送的参考图/)
  assert.throws(() => androidGenerationRequest(noImages, config, promptFor(noImages)), /至少一张可发送的参考图/)
})

test('outfit mode and confirmed text survive history and local backup, but comparison does not show the unsent outfit image', async () => {
  const textRecipe = { ...recipe, outfitMode: 'style-only', outfitStyle: '水洗蓝直筒裤' }
  const prompt = promptFor(textRecipe)
  const snapshot = await snapshotGeneration(textRecipe, config, prompt, null)
  snapshot.submittedExtraOffsets = [1]
  const row = { provider:'gpt', prompt, id:'text-outfit', createdAt:1, model:'gpt-image-1', imageUrl:img('result'), recipeSummary:'fixture', snapshot }
  assert.deepEqual(comparisonReferences(row).map(item => item.id), ['portrait', 'pose', 'extra:1'])
  const restored = prepareHistoryRestore(row)
  assert.equal(restored.kind, 'full')
  assert.equal(restored.snapshot.recipe.outfitMode, 'style-only')
  assert.equal(restored.snapshot.recipe.outfitStyle, '水洗蓝直筒裤')
  const b = { recipe:textRecipe, history:[row], customPrompt:null, poseDepthMode:false, preferences:androidBackupPreferences(config) }
  const decoded = parseAndroidBackup(new TextDecoder().decode(serializeAndroidBackup(b)))
  assert.equal(promptFor(decoded.recipe), prompt)
  assert.equal(decoded.history[0].snapshot.recipe.outfitStyle, '水洗蓝直筒裤')
})

test('body comparison requires a confirmed submitted whole-body image and never falls back to a crop', async () => {
  const snapshot = await snapshotGeneration(recipe, config, promptFor(), null)
  const row = { imageUrl: img('result'), snapshot }
  assert.equal(wholeBodyComparisonReference({ imageUrl: row.imageUrl }), undefined)
  assert.equal(wholeBodyComparisonReference(row), undefined)
  assert.equal(wholeBodyComparisonReference({ ...row, snapshot: { ...snapshot, submittedExtraOffsets: [0] } }), undefined)
  row.snapshot.submittedExtraOffsets = [1]
  assert.deepEqual(wholeBodyComparisonReference(row), { id: 'extra:1', label: '整图体型参考', url: whole.url })
  assert.equal(wholeBodyComparisonReference({ ...row, snapshot: { ...snapshot, recipe: { ...snapshot.recipe, wholeBodyReferenceId: 'missing' } } }), undefined)
  const missingOriginal = { ...whole, url: '' }
  assert.equal(wholeBodyComparisonReference({ ...row, snapshot: { ...snapshot, recipe: { ...snapshot.recipe, extraImages: [local, missingOriginal] } } }), undefined)
})

test('pose text is authoritative, reindexes body refs and never sends pose-only assets', () => {
  const pose = {...recipe.pose, 原图:img('pose source'), 缩略图:img('pose thumbnail')}
  const body = {...recipe, pose, poseMode:'text-only', poseDescription:'画面右侧膝盖弯曲，双脚落地，正面全身。', extraImages:[whole,{id:'backup-pose',name:'备用',url:img('backup pose'),useAsPose:true}]}
  const plan=androidReferencePlan(body)
  const prompt=promptFor(body)
  assert.equal(plan.pose,null)
  assert.equal(plan.wholeBody.index,3)
  assert.deepEqual(androidGenerationRequest(body,config,prompt).images,[img('slots'),img('slots'),whole.url])
  assert.match(prompt,/姿势文字是动作、镜头与构图的唯一来源/)
  assert.match(prompt,/画面右侧膝盖弯曲，双脚落地，正面全身/)
  assert.match(prompt,/图3是可确认形体的唯一基准/)
  assert.doesNotMatch(prompt,/未提供姿势图，按创作要求|对照图3确定左右腿|姿势图取景/)
  assert.match(androidReferenceSummary(body).join('|'),/只发文字，不发送姿势槽图片/)
  assert.equal(androidReferencePlan({...body,poseMode:'image'}).pose.index,3)
})

test('pose text can be typed without pose image, but cannot silently fall back when blank or without any sent image', () => {
  const textPose={portrait:refs.portrait,costume:null,pose:null,poseMode:'text-only',poseDescription:'自然坐姿，正面中景。'}
  assert.match(promptFor(textPose),/自然坐姿/)
  assert.equal(androidGenerationRequest(textPose,config,promptFor(textPose)).images.length,1)
  const blank={...textPose,poseDescription:'   '}
  assert.throws(()=>androidGenerationRequest(blank,config,promptFor(blank)),/请先填写或采用姿势描述/)
  const noImage={...textPose,portrait:null,pose:refs.pose}
  assert.throws(()=>androidGenerationRequest(noImage,config,promptFor(noImage)),/姿势仅文字不计作参考图/)
  const both={...recipe,poseMode:'text-only',poseDescription:'自然坐姿，正面中景。',outfitMode:'style-only',outfitStyle:'蓝色牛仔裤'}
  assert.equal(androidReferencePlan(both).wholeBody.index,2)
  assert.match(promptFor(both),/蓝色牛仔裤/)
  assert.deepEqual(androidGenerationRequest(both,config,promptFor(both)).images,[img('slots'),whole.url])
})

test('pose text mode and description survive history and backup without claiming pose input in comparison',async()=>{
  const r={...recipe,poseMode:'text-only',poseDescription:'低机位，全身站姿。'}
  const prompt=promptFor(r)
  const snapshot=await snapshotGeneration(r,config,prompt,null)
  snapshot.submittedExtraOffsets=[1]
  const row={provider:'gpt',prompt,id:'pose-text',createdAt:1,model:'gpt-image-1',imageUrl:img('result'),recipeSummary:'fixture',snapshot}
  assert.equal(comparisonReferences(row).some(x=>x.slot==='pose' || /^姿势/.test(x.label)),false)
  const restored=prepareHistoryRestore(row)
  assert.equal(restored.kind,'full')
  assert.equal(restored.snapshot.recipe.poseDescription,r.poseDescription)
  const b={recipe:r,history:[row],customPrompt:null,poseDepthMode:false,preferences:androidBackupPreferences(config)}
  const decoded=parseAndroidBackup(new TextDecoder().decode(serializeAndroidBackup(b)))
  assert.equal(decoded.recipe.poseMode,'text-only')
  assert.equal(decoded.history[0].snapshot.recipe.poseDescription,r.poseDescription)
  assert.equal(promptFor(decoded.recipe),prompt)
})

test('explicit back-to-front option preserves the validated hip and leg prompt only for the selected whole-body source in text mode', () => {
  const base = {...recipe, portrait:null, costume:null, poseMode:'text-only', poseDescription:'正面全身，自然站立。', extraImages:[whole]}
  const enabled = {...base, poseBackToFrontReferenceId:whole.id}
  const oldPrompt = promptFor(base)
  const request = prepareAndroidStudioRequest(enabled, config, null)
  assert.equal(androidReferencePlan(enabled).backToFront, true)
  assert.deepEqual(request.images, [whole.url])
  assert.deepEqual(request.images, prepareAndroidStudioRequest(base, config, null).images)
  assert.match(request.prompt, /将图1中的参考人物转换为正面全身视角，不重新设计体型/)
  assert.match(request.prompt, /保持胯部最大宽度与肩宽的相对比例、腰胯宽度差、大腿相对躯干的粗细及腿部外轮廓/)
  assert.match(request.prompt, /不自动收胯、瘦腿或修长化。不可见的正面细节自然补全/)
  assert.match(request.prompt, /正面全身取景优先，其余动作按已确认的姿势描述：\n正面全身，自然站立。/)
  assert.match(androidReferenceSummary(enabled).join('|'), /背面补正面：保胯宽、腿部体量/)
  assert.doesNotMatch(oldPrompt, /背面补正面|不重新设计体型/)
  assert.equal(promptFor({...enabled, poseBackToFrontReferenceId:undefined}), oldPrompt)
  const imageMode = {...enabled, poseMode:'image'}
  assert.equal(androidReferencePlan(imageMode).backToFront,false)
  assert.equal(promptFor(imageMode),promptFor({...imageMode,poseBackToFrontReferenceId:undefined}))
  const other = {...enabled, wholeBodyReferenceId:'different', extraImages:[{...whole,id:'different'}]}
  assert.equal(androidReferencePlan(other).backToFront,false)
  assert.equal(promptFor(other),promptFor({...other,poseBackToFrontReferenceId:undefined}))
  const noWhole = {...enabled, wholeBodyReferenceId:undefined, portrait:refs.portrait}
  assert.equal(androidReferencePlan(noWhole).backToFront,false)
  assert.doesNotMatch(promptFor(noWhole), /背面补正面/)
  assert.throws(()=>prepareAndroidStudioRequest({...enabled,poseDescription:' '}, config, null), /请先填写或采用姿势描述/)
})

test('back-to-front source confirmation survives history and offline backup; legacy snapshots remain off', async () => {
  const r = {...recipe,poseMode:'text-only',poseDescription:'正面全身站立。',poseBackToFrontReferenceId:whole.id}
  const prompt = promptFor(r)
  const snapshot = await snapshotGeneration(r,config,prompt,null)
  const row = {provider:'gpt',prompt,id:'back-front',createdAt:1,model:'gpt-image-1',imageUrl:img('result'),recipeSummary:'fixture',snapshot}
  const b = {recipe:r,history:[row],customPrompt:null,poseDepthMode:false,preferences:androidBackupPreferences(config)}
  const decoded = parseAndroidBackup(new TextDecoder().decode(serializeAndroidBackup(b)))
  assert.equal(decoded.recipe.poseBackToFrontReferenceId,whole.id)
  const restored = prepareHistoryRestore(decoded.history[0])
  assert.equal(restored.kind,'full')
  assert.equal(restored.snapshot.recipe.poseBackToFrontReferenceId,whole.id)
  assert.equal(promptFor(restored.snapshot.recipe),prompt)
  const {poseBackToFrontReferenceId: _removed, ...oldRecipe} = r
  const legacy = {...b, recipe:oldRecipe, history:[{...row,snapshot:{...snapshot, recipe:oldRecipe}}]}
  const old = parseAndroidBackup(new TextDecoder().decode(serializeAndroidBackup(legacy)))
  assert.equal(androidReferencePlan(old.recipe).backToFront,false)
  assert.equal(androidReferencePlan(prepareHistoryRestore(old.history[0]).snapshot.recipe).backToFront,false)
})
