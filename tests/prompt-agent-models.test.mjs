import {test} from 'node:test'
import assert from 'node:assert/strict'
import { AGENT_MODEL_OPTIONS, DEFAULT_AGENT_MODEL_ID, CUSTOM_AGENT_MODEL, agentModelSelectValue, agentModelLabel } from '../src/lib/promptAgentModels.ts'
import { readAgentConfig, saveAgentConfig, validAgentModel } from '../src/lib/promptAgent.ts'
test('public Chat Completions Agent candidates in model generation order',()=>{
 const ids=AGENT_MODEL_OPTIONS.map(m=>m.id)
 assert.equal(ids.length,22)
 assert.equal(new Set(ids).size,ids.length)
 assert.equal(ids[0],'gpt-6.3-astra')
 assert.ok(ids.indexOf('gpt-6.2-sol')<ids.indexOf('gpt-6.1-terra'))
 assert.ok(ids.indexOf('gpt-6-luna')<ids.indexOf('gpt-5.6-sol'))
 assert.ok(ids.indexOf('gpt-5.4-nano')<ids.indexOf('gpt-5.2'))
 assert.ok(ids.indexOf('gpt-5.1')<ids.indexOf('gpt-4.1'))
 assert.equal(ids.at(-1),'chat-latest')
 assert.ok(ids.every(validAgentModel))
 assert.ok(ids.every(id=>!id.includes('-pro')&&!id.includes('codex')))
 assert.equal(AGENT_MODEL_OPTIONS.find(m=>m.id==='gpt-4.1-mini').sunset,'2027-01-14')
 assert.match(agentModelLabel(AGENT_MODEL_OPTIONS.find(m=>m.id==='gpt-5.4-nano')),/2027-04-01 停用/)
})
test('new default is Luna, configured legacy model or custom model is preserved, no automatic replacement',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)}
 assert.equal(readAgentConfig(storage).model,DEFAULT_AGENT_MODEL_ID)
 assert.equal(DEFAULT_AGENT_MODEL_ID,'gpt-6-luna')
 saveAgentConfig({model:'gpt-4.1-mini',maxTokens:2048,useMemory:false},storage)
 assert.equal(readAgentConfig(storage).model,'gpt-4.1-mini')
 assert.equal(agentModelSelectValue(readAgentConfig(storage).model),'gpt-4.1-mini')
 saveAgentConfig({model:'gpt-6.1-terra-2026-10-01',maxTokens:4096,useMemory:true},storage)
 assert.equal(readAgentConfig(storage).model,'gpt-6.1-terra-2026-10-01')
 assert.equal(agentModelSelectValue(readAgentConfig(storage).model),CUSTOM_AGENT_MODEL)
})
