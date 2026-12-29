import assert from 'node:assert/strict'
import {test} from 'node:test'
import {characterManagementSearch, characterReturnTarget, isCharacterImport} from '../src/lib/androidCharacterNavigation.ts'
import {emptyCharacterViews, characterViewTarget, characterViewsKey, readCharacterViews, saveCharacterViews, setViewReference, removeViewReference, addViewCandidate, confirmViewCandidate, discardViewCandidate, acceptedCharacterView, planCharacterView} from '../src/lib/androidCharacterViews.ts'
import {confirmedLayoutSources,equalHeightLayout,turnaroundCanvasLayout,renderCharacterLayout} from '../src/lib/androidCharacterLayout.ts'
import {createLocalStudio3Record,studio3ResultLabel} from '../src/lib/androidStudio3.ts'
import {archiveTarget} from '../src/lib/androidCharacterArchive.ts'
import {studio3BackupMetadata} from '../src/lib/remoteBackupMetadata.ts'
const ref=(id,bytes=30)=>({id,bytes})
const version={number:1,master:ref('master'),identity:ref('identity'),shape:ref('legacy-shape'),createdAt:0}
const asset={id:'person',name:'character',description:'',versions:[version]}
const target=characterViewTarget(asset,version)
const donor={id:'hint',source:ref('other-full'),crop:ref('other-crop'),features:['waistHipCurve'],note:'只修改过渡弧线'}
const base={id:'candidate',image:ref('candidate-image'),mode:'initial',createdAt:1,provider:'gpt',model:'gpt-image-2',size:'1024x1536',quality:'medium',prompt:'fixture',references:[]}
const initial={version,angle:'left',mode:'initial',provider:'gpt',model:'gpt-image-2',quality:'medium',references:[donor],note:''}

test('asset task navigation preserves origin, isolates management from saving paths and validates selectors',()=>{
  const one=characterManagementSearch({source:'ordinary-1',fixedSource:'ignored'})
  assert.ok(isCharacterImport(one));assert.deepEqual(characterReturnTarget(one),{to:'/studio',result:'ordinary-1'})
  assert.deepEqual(characterReturnTarget(characterManagementSearch({fixedSource:'fixed-2'})),{to:'/studio2',result:'fixed-2'})
  const management=characterManagementSearch({from:'studio3',assetId:'person',version:'2'})
  assert.equal(management.version,2);assert.equal(isCharacterImport(management),false)
  assert.deepEqual(characterReturnTarget(management),{to:'/studio3'})
  assert.equal(characterReturnTarget(characterManagementSearch({from:'https://example.invalid'})),undefined)
  assert.equal(characterManagementSearch({assetId:'person',version:-2}).version,undefined)
})

test('first side view submits only the mother, existing identity and explicitly selected donor crop; back never automatically sends the portrait',()=>{
  const side=planCharacterView(initial)
  assert.deepEqual(side.references.map(r=>r.image.id),['master','identity','other-crop'])
  assert.match(side.prompt,/人物自身左侧朝向镜头/)
  assert.match(side.prompt,/仅采用：腰臀过渡曲线/)
  assert.doesNotMatch(JSON.stringify(side),/other-full|legacy-shape/)
  const rear=planCharacterView({...initial,angle:'rear',side:{...base,acceptedAt:4}})
  assert.deepEqual(rear.references.map(r=>r.image.id),['master','candidate-image','other-crop'])
  assert.match(rear.prompt,/不回头，不出现正脸/)
  assert.deepEqual(planCharacterView({...initial,angle:'rear',side:base,references:[]}).references.map(r=>r.image.id),['master'])
  assert.deepEqual(planCharacterView({...initial,references:[],version:{...version,identity:version.master}}).references.map(r=>r.roles),[['造型母版','身份图']])
})

test('rear generation requests one person and one rear-only camera view, never a front/rear layout',()=>{
  const refWithFeatures={...donor,features:['waistHipCurve','hipWidth','hipDepth']}
  for(const spec of [
    {...initial,angle:'rear',references:[]},
    {...initial,angle:'rear',references:[refWithFeatures]},
    {...initial,angle:'rear',references:[refWithFeatures],side:{...base,acceptedAt:4}},
    {...initial,angle:'rear',provider:'qwen',model:'qwen-image-3.0',references:[refWithFeatures]},
  ]){
    const plan=planCharacterView(spec)
    assert.match(plan.prompt,/仅生成一张该人物的正后方 180° 全身候选照/)
    assert.match(plan.prompt,/最终画面只有一人、一个机位、一张照片/)
    assert.match(plan.prompt,/不生成正面照、前后对照、并排图、多格图或参考图拼接/)
    assert.match(plan.prompt,/参考图只提供指定属性，不参与最终画面排版/)
    assert.match(plan.prompt,/不回头，不出现正脸/)
    assert.match(plan.prompt,/骨段比例、动作、承重/)
    assert.match(plan.prompt,/不是正面图的精确三维重建/)
    assert.doesNotMatch(plan.prompt,/正背面/)
    assert.equal(plan.references[0].image.id,'master')
    assert.ok(!plan.references.some(r=>r.image.id==='identity'||r.image.id==='other-full'))
    if(spec.references.length){
      assert.match(plan.prompt,/仅采用：腰臀过渡曲线、臀胯横向宽度、臀部前后厚度/)
      assert.match(plan.prompt,/不采用其身份、服饰、动作、镜头、背景或未勾选的体型属性/)
      assert.equal(plan.references.at(-1).image.id,'other-crop')
    }
  }
  const left=planCharacterView(initial)
  assert.match(left.prompt,/人物左侧面 90°全身候选照/)
  assert.doesNotMatch(left.prompt,/最终画面只有一人|正后方 180°/)
  const revise=planCharacterView({...initial,angle:'rear',mode:'revise',base})
  assert.match(revise.prompt,/已经存在的背面 180°底图/)
  assert.match(revise.prompt,/只在用户圈定的目标身体区域内/)
  assert.doesNotMatch(revise.prompt,/正背面|仅生成一张该人物/)
  assert.deepEqual(revise.references.map(r=>r.image.id),['candidate-image','other-crop'])
})

test('local same-view edit has its own base first and cannot silently fall back or send another full portrait',()=>{
  const plan=planCharacterView({...initial,mode:'revise',base})
  assert.deepEqual(plan.references.map(r=>r.image.id),['candidate-image','other-crop'])
  assert.match(plan.prompt,/只在用户圈定的目标身体区域内/)
  assert.match(plan.prompt,/局部形体参考的选区不是目标蒙版/)
  assert.throws(()=>planCharacterView({...initial,mode:'revise'}),/同角度/)
  assert.throws(()=>planCharacterView({...initial,mode:'revise',base,provider:'qwen',model:'qwen-image-3.0'}),/OpenAI/)
  assert.throws(()=>planCharacterView({...initial,references:[{...donor,crop:donor.source}]}),/身体局部/)
  assert.throws(()=>planCharacterView({...initial,references:[{...donor,features:[]}]}),/身体局部/)
  assert.throws(()=>planCharacterView({...initial,provider:'qwen',model:'qwen-image-3.0',references:[donor,{...donor,id:'hint2',crop:ref('crop2')}]}),/最多 3 张/)
})

test('individual reference edits and candidate review preserve other angles, original master and old accepted images',()=>{
  const data=emptyCharacterViews(target)
  const left=setViewReference(data.left,donor)
  assert.deepEqual(left.candidates,[]);assert.deepEqual(data.rear.references,[])
  const pending=addViewCandidate(left,base)
  assert.equal(acceptedCharacterView(pending),undefined)
  const approved=confirmViewCandidate(pending,base.id,20)
  const candidate2={...base,id:'new',image:ref('new-image')}
  const next=addViewCandidate(approved,candidate2)
  assert.equal(acceptedCharacterView(next).id,base.id)
  const newApproved=confirmViewCandidate(next,candidate2.id,21)
  assert.equal(acceptedCharacterView(newApproved).id,'new')
  assert.equal(newApproved.candidates.find(x=>x.id===base.id).acceptedAt,20)
  assert.throws(()=>discardViewCandidate(newApproved,base.id),/已收录/)
  const other={...candidate2,id:'draft2'}
  assert.equal(discardViewCandidate(addViewCandidate(newApproved,other),other.id).candidates.length,2)
  assert.deepEqual(removeViewReference(newApproved,donor.id).candidates,newApproved.candidates)
  assert.equal(version.master.id,'master')
  assert.notEqual(characterViewsKey(target), characterViewsKey({...target,version:2}))
  assert.notEqual(characterViewsKey(target), characterViewsKey({...target,masterId:'other-master'}))
})

test('view writes are isolated, atomic, check version and reject stale revisions',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB')
  const values=new Map()
  const key='android_studio2_personal_v1'
  const draft={assetId:'person',version:1,model:'fixture',outfit:'keep'}
  const manifest={schema:1,assets:[asset],history:[{id:'original-history'}]}
  values.set(key,structuredClone(manifest));values.set(key+':draft',structuredClone(draft))
  const req=result=>{const r={result};queueMicrotask(()=>r.onsuccess?.());return r}
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open:()=>req({close(){},transaction:(_name,mode)=>{
    const tx={objectStore:()=>({get:k=>req(values.get(k)),put:(v,k)=>values.set(k,structuredClone(v))})}
    if(mode==='readwrite')queueMicrotask(()=>tx.oncomplete?.());return tx
  }})}})
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB})
  const empty=await readCharacterViews(target);assert.equal(empty.revision,0)
  const left=confirmViewCandidate(addViewCandidate(empty.left,base),base.id,20)
  const saved={...empty,left,revision:1}
  await saveCharacterViews(saved,[{image:base.image,value:'synthetic-candidate-data',thumb:'thumb'}])
  assert.deepEqual(await readCharacterViews(target),saved)
  assert.deepEqual(values.get(key),manifest);assert.deepEqual(values.get(key+':draft'),draft)
  assert.equal(values.get(key+':image:'+base.image.id),'synthetic-candidate-data')
  await assert.rejects(saveCharacterViews({...saved,left:empty.left}),/其他操作更新/)
  assert.equal(acceptedCharacterView((await readCharacterViews(target)).left).id,base.id)
  await assert.rejects(saveCharacterViews({...empty,target:{...target,version:2},revision:1}),/版本已不可用/)
})

test('local layout uses only explicitly accepted views, fits full frames at the same height, and records no model request',async t=>{
  const empty=emptyCharacterViews(target)
  assert.throws(()=>confirmedLayoutSources(asset,version,empty),/先确认/)
  const left=confirmViewCandidate(addViewCandidate(empty.left,base),base.id,1)
  const rearBase={...base,id:'rear',image:ref('rear-result')}
  const rear=confirmViewCandidate(addViewCandidate(empty.rear,rearBase),rearBase.id,2)
  const views={...empty,left,rear}
  const sources=confirmedLayoutSources(asset,version,views)
  assert.deepEqual(sources,{front:version.master,left:base.image,rear:rearBase.image,identity:version.identity})
  assert.throws(()=>confirmedLayoutSources(asset,version,{...views,target:{...target,version:3}}),/不匹配/)
  const frames=equalHeightLayout([{width:512,height:1024},{width:800,height:1024},{width:256,height:512}],512,1024)
  assert.equal(frames[0].height,frames[1].height);assert.equal(frames[0].height,frames[2].height)
  assert.ok(frames.every((f,i)=>f.x>=512*i&&f.x+f.width<=512*(i+1)+1e-6))
  assert.equal(frames[1].width/frames[1].height,800/1024)
  const record=createLocalStudio3Record(asset.id,asset.name,1,sources,'character_card')
  assert.equal(record.snapshot,undefined);assert.match(studio3ResultLabel(record),/本地排版/)
  assert.equal(archiveTarget([asset],record).masterId,version.master.id)
  const meta=await studio3BackupMetadata(record,1129)
  assert.equal(meta.generation.provider,'local');assert.equal(meta.generation.params.n,0)
  assert.equal(meta.form.slots.left.refId,'candidate-image')
  const read=[],rendered=[],canvases=[]
  const restore=(key,value)=>{const p=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value});t.after(()=>{if(p)Object.defineProperty(globalThis,key,p);else delete globalThis[key]})}
  restore('Image',class{naturalWidth=200;naturalHeight=300;async decode(){}})
  restore('document',{createElement:()=>{const canvas={getContext:()=>({fillRect(){},fillText(){},drawImage(...args){rendered.push(args)}}),toDataURL:()=> 'data:image/png;base64,iVBORw0KGgo='};canvases.push(canvas);return canvas}})
  await renderCharacterLayout(sources,'turnaround',async image=>{read.push(image.id);return 'data:image/png;base64,iVBORw0KGgo='})
  assert.deepEqual(read,['master','candidate-image','rear-result'])
  assert.equal(rendered.length,3);assert.ok(rendered.every(x=>x.length===5))
  assert.deepEqual([canvases[0].width,canvases[0].height],[1536,768])
  assert.deepEqual(rendered.map(x=>x.slice(1)),[[0,0,512,768],[512,0,512,768],[1024,0,512,768]])
  await renderCharacterLayout(sources,'character_card',async()=> 'data:image/png;base64,iVBORw0KGgo=')
  assert.deepEqual([canvases[1].width,canvases[1].height],[1536,1024])
  assert.equal(rendered.length,7)
})

test('standalone turnaround tightly fits common height without cropping or uneven scaling',()=>{
  for(const sizes of [
    Array(3).fill({width:1024,height:1536}),
    [{width:768,height:1024},{width:1024,height:1536},{width:512,height:1024}],
    Array(3).fill({width:512,height:1024}),
    Array(3).fill({width:1024,height:1024}),
  ]){
    const {width,height,frames}=turnaroundCanvasLayout(sizes)
    assert.equal(width,1536)
    assert.equal(height,Math.floor(Math.min(1024,...sizes.map(s=>512*s.height/s.width))))
    frames.forEach((f,i)=>{
      assert.equal(f.y,0);assert.equal(f.height,height)
      assert.ok(Math.abs(f.width/f.height-sizes[i].width/sizes[i].height)<1e-10)
      assert.ok(f.x>=512*i-1e-8 && f.x+f.width<=512*(i+1)+1e-8)
    })
  }
  assert.throws(()=>turnaroundCanvasLayout([{width:0,height:1},{width:1,height:1},{width:1,height:1}]),/无效/)
})
