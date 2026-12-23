import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { androidStudio } from '@/lib/androidStudio'
import { readAgentConfig, saveAgentConfig, validAgentModel } from '@/lib/promptAgent'
import { AGENT_MODEL_OPTIONS, CUSTOM_AGENT_MODEL, agentModelLabel, agentModelSelectValue } from '@/lib/promptAgentModels'

export function PromptAgentSettings() {
  const [config, setConfig] = useState(readAgentConfig)
  const [selection, setSelection] = useState(()=>agentModelSelectValue(config.model))
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  function save() {
    try { saveAgentConfig({ ...config, model: config.model.trim() }); setStatus('Agent 设置已保存。') }
    catch (err) { setStatus(err instanceof Error ? err.message : '保存设置失败') }
  }
  async function test() {
    if (pending.current || !validAgentModel(config.model.trim())) return
    pending.current = true; setBusy(true); setStatus('')
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 64
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('无法准备本地测试图')
      ctx.fillStyle = '#1055f0'; ctx.fillRect(0, 0, 64, 64)
      const response = await androidStudio.promptAgent({ model: config.model.trim(), maxTokens: 1024, operation: 'test', context: '{}', images: [canvas.toDataURL('image/jpeg', .85)] })
      if (response.ok !== true || response.color !== 'blue') throw Error('模型有返回，但未通过图像理解与 JSON 测试')
      setStatus('云端连接、图像理解与 JSON 返回通过（仅合成测试图）。')
    } catch (err) { setStatus(err instanceof Error ? err.message : typeof (err as {message?:unknown})?.message === 'string' ? String((err as {message:string}).message) : '测试未完成，请检查模型权限及用量。') }
    finally { setBusy(false); pending.current = false }
  }
  return <details className="rounded-lg border">
    <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-medium">私人 Agent 配置</summary>
    <div className="space-y-3 px-3 pb-3 text-sm">
      <p className="text-muted-foreground">OpenAI 云端多模态模型，用于分析和优化提示词，独立于生图、配文、服饰识别模型。使用本机已配置的 OpenAI API Key。</p>
      <label className="grid gap-1">Agent 模型
        <select aria-label="Agent 模型" className="min-h-11 w-full min-w-0 rounded-md border bg-background px-2" value={selection} disabled={busy} onChange={e=>{
          const value=e.target.value
          setSelection(value);setConfig(c=>({...c,model:value===CUSTOM_AGENT_MODEL?'':value}));setStatus('')
        }}>
          {AGENT_MODEL_OPTIONS.map(option=><option key={option.id} value={option.id}>{agentModelLabel(option)}</option>)}
          <option value={CUSTOM_AGENT_MODEL}>自定义模型 ID</option>
        </select>
      </label>
      {selection===CUSTOM_AGENT_MODEL&&<label className="grid gap-1">自定义 Agent 模型 ID<Input value={config.model} maxLength={128} disabled={busy} onChange={e => { setConfig(c=>({...c,model:e.target.value}));setStatus('') }} placeholder="输入 OpenAI 模型 ID" /></label>}
      <p className="text-xs text-muted-foreground">按代际从新到旧排列（滚动版本单列在末尾）。列表为公开 API 候选，是否有权限以及能否返回所需 JSON 以连接测试为准。选择不会自动保存或发起网络请求。</p>
      <label className="grid gap-1">每次分析最大输出 token
        <select className="min-h-11 rounded-md border bg-background px-2" value={config.maxTokens} disabled={busy} onChange={e=>setConfig(c=>({...c,maxTokens:Number(e.target.value)}))}>
          {[1024,2048,4096].map(n=><option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <label className="flex gap-2 items-center"><input type="checkbox" checked={config.useMemory} disabled={busy} onChange={e=>setConfig(c=>({...c,useMemory:e.target.checked}))}/>优化时参考本机历史验收经验</label>
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy} onClick={save}>保存 Agent 设置</Button><Button type="button" variant="outline" disabled={busy || !validAgentModel(config.model.trim())} onClick={()=>void test()}>测试连接（可能计费）</Button></div>
      <p className="text-xs text-muted-foreground">测试只提交一张本地合成色块，不发送个人图片。正式分析需主动确认发送选中记录的图片与文字，云端调用可能计费。</p>
      {status && <p role="status" className="break-words">{status}</p>}
    </div>
  </details>
}
