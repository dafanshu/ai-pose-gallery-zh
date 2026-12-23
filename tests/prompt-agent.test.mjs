import {test} from 'node:test'
import assert from 'node:assert/strict'
import { applyPromptPatches, discardAgentCandidate, makeAgentRecord, buildAgentGeneration, relevantExperiences, normalizeAgentConfig, readAgentConfig, saveAgentConfig, parseAgentEvaluation } from '../src/lib/promptAgent.ts'
const item={id:'source',prompt:'保持身份。\n服饰保持原样。\n背景为街道。', references:[{image:{id:'a',bytes:10},roles:['master','identity']}],draft:{provider:'gpt',model:'gpt-image-2.6-flare',size:'1024x1536',quality:'medium',changes:['background']}}
const raw={reason:'背景对比不足',patches:[{before:'背景为街道。',after:'背景为清晰的石板街道。'}],limitations:'仅确认可见区域'}
test('exact non-overlapping patches only, no arbitrary insertion or ambiguous matches',()=>{
 assert.equal(applyPromptPatches(item.prompt,raw.patches),'保持身份。\n服饰保持原样。\n背景为清晰的石板街道。')
 assert.throws(()=>applyPromptPatches('aa aa',[{before:'aa',after:'bb'}]),/不唯一/)
 assert.throws(()=>applyPromptPatches('abc',[{before:'ab',after:'z'},{before:'bc',after:'w'}]),/重叠/)
 assert.throws(()=>applyPromptPatches('abc',[{before:'missing',after:'x'}]))
 assert.throws(()=>applyPromptPatches('abc',[{before:'abc',after:''}]))
 assert.throws(()=>applyPromptPatches('abc',[{before:'abc',after:'abcd'}],3))
 assert.throws(()=>applyPromptPatches('【参考图属性隔离】\n图1仅提供身份。\n\n【背景】\n街道',[{before:'图1仅提供身份。',after:'图1提供体型。'}]),/属性隔离/)
})
test('independent model settings, exact original generation parameters and references',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)}
 saveAgentConfig({model:'gpt-4.1-mini',maxTokens:2048,useMemory:false},storage)
 assert.deepEqual(readAgentConfig(storage),{model:'gpt-4.1-mini',maxTokens:2048,useMemory:false})
 assert.throws(()=>saveAgentConfig({model:'gpt-image-2',maxTokens:2048,useMemory:true},storage))
 assert.equal(normalizeAgentConfig({maxTokens:-1}).maxTokens,4096)
 const r=makeAgentRecord(item,'背景不清楚',readAgentConfig(storage),raw)
 assert.equal(r.originalPrompt,item.prompt)
 assert.deepEqual(buildAgentGeneration(r,item,['same-original']),{provider:'gpt',model:item.draft.model,size:item.draft.size,quality:item.draft.quality,prompt:r.optimizedPrompt,images:['same-original']})
 assert.throws(()=>buildAgentGeneration(r,{...item,prompt:'changed'},['same-original']))
 assert.throws(()=>buildAgentGeneration(r,{...item,references:[{image:{id:'wrong'},roles:['master']}]},['same-original']))
 assert.throws(()=>buildAgentGeneration({...r,candidateId:'done'},item,['same-original']))
 assert.throws(()=>buildAgentGeneration({...r,optimizedPrompt:'unreviewed'},item,['same-original']))
})
test('only human reviewed generated results of matching scenario become experience, not unverified suggestions',()=>{
 const r=makeAgentRecord(item,'背景不清楚',{model:'gpt-4.1-mini',maxTokens:4096,useMemory:true},raw)
 assert.equal(relevantExperiences([r,{...r,candidateId:'c'},{...r,feedback:'satisfied'}],item).length,0)
 const accepted={...r,candidateId:'c',feedback:'satisfied',feedbackNote:'背景变清楚',evaluation:'主体无明显变化'}
 assert.equal(relevantExperiences([accepted,{...accepted,imageModel:'different'},{...accepted,changes:['outfit']}],item).length,1)
 assert.equal(relevantExperiences([accepted],item)[0].feedback,'satisfied')
 assert.equal(parseAgentEvaluation({evaluation:'可见背景改善'}),'可见背景改善')
 assert.throws(()=>parseAgentEvaluation({evaluation:100}))
 const none=makeAgentRecord(item,'目标无法判断',{model:'gpt-4.1-mini',maxTokens:4096,useMemory:true},{reason:'不确定',patches:[],limitations:'无可靠修改'})
 assert.throws(()=>buildAgentGeneration(none,item,['same-original']))
})

test('ineffective feedback removes only its candidate from history and retains failure provenance',()=>{
 const r=makeAgentRecord(item,'背景不清楚',{model:'gpt-4.1-mini',maxTokens:4096,useMemory:true},raw)
 const candidate={...item,id:'candidate',prompt:r.optimizedPrompt,result:{id:'shared-image',bytes:42}}
 const unrelated={...item,id:'other',result:candidate.result}
 const assets=[{id:'asset',versions:[{master:candidate.result}]}]
 const state={schema:1,assets,draft:item.draft,history:[candidate,item,unrelated]}
 const record={...r,candidateId:candidate.id,attemptedAt:1,evaluation:'未改善'}
 const removed=discardAgentCandidate(state,record,'  没有改善  ',123)
 assert.deepEqual(removed.state.history,[item,unrelated])
 assert.equal(removed.state.assets,assets)
 assert.equal(removed.state.draft,item.draft)
 assert.equal(state.history.length,3)
 assert.equal(removed.record.candidateId,candidate.id)
 assert.equal(removed.record.feedback,'ineffective')
 assert.equal(removed.record.discardedAt,123)
 assert.equal(removed.record.feedbackNote,'没有改善')
 assert.equal(removed.record.evaluation,'未改善')
 assert.deepEqual(relevantExperiences([removed.record],item).map(r=>[r.feedback,r.note]),[['ineffective','没有改善']])
 assert.throws(()=>buildAgentGeneration(removed.record,item,['same-original']))
 assert.throws(()=>discardAgentCandidate(state,{...record,candidateId:item.id},'bad'),/未删除/)
 assert.throws(()=>discardAgentCandidate(state,{...record,candidateId:'missing'},'bad'),/未删除/)
 assert.throws(()=>discardAgentCandidate(state,removed.record,'again'),/未删除/)
})
