import assert from 'node:assert/strict'
import test from 'node:test'
import { androidReferencePlan, androidReferenceSummary } from '../src/lib/androidReferencePlan.ts'
import { androidGenerationRequest, androidFormConfig } from '../src/lib/androidStudio.ts'
import { defaultBodyProfile } from '../src/lib/bodyProfile.ts'
import { buildAndroidStudioPrompt } from '../src/services/aiGenerator.ts'
import { uploadedReferences } from '../src/lib/recipeImages.ts'
import { serializeAndroidBackup, parseAndroidBackup, androidBackupPreferences } from '../src/lib/androidBackup.ts'
import { prepareHistoryRestore, snapshotGeneration } from '../src/lib/generationSnapshot.ts'
import { comparisonReferences } from '../src/lib/comparisonReferences.ts'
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
