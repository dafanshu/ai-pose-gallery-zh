// OpenAI model catalog, model cards and deprecations checked 2026-12-23.
// https://developers.openai.com/api/docs/models/all
// https://developers.openai.com/api/docs/deprecations
// Candidates accept text/vision and text/JSON on Chat Completions; access is account-specific.
// Exclude Responses-only Pro/Codex, specialized models and retired IDs. Snapshot IDs can be entered manually.
export type AgentModelOption = { id: string; sunset?: string; rolling?: true }
export const AGENT_MODEL_OPTIONS: readonly AgentModelOption[] = [
  { id: 'gpt-6.3-astra' },
  { id: 'gpt-6.2-astra' },
  { id: 'gpt-6.2-sol' },
  { id: 'gpt-6.1-sol' },
  { id: 'gpt-6.1-terra' },
  { id: 'gpt-6-astra' },
  { id: 'gpt-6-sol' },
  { id: 'gpt-6-luna' },
  { id: 'gpt-5.6-sol' },
  { id: 'gpt-5.6-terra' },
  { id: 'gpt-5.6-luna' },
  { id: 'gpt-5.5' },
  { id: 'gpt-5.4' },
  { id: 'gpt-5.4-mini' },
  { id: 'gpt-5.4-nano', sunset: '2027-04-01' },
  { id: 'gpt-5.2' },
  { id: 'gpt-5.1', sunset: '2027-04-01' },
  { id: 'gpt-4.1', sunset: '2027-01-14' },
  { id: 'gpt-4.1-mini', sunset: '2027-01-14' },
  { id: 'gpt-4o', sunset: '2027-01-14' },
  { id: 'gpt-4o-mini', sunset: '2027-01-14' },
  // This alias is not ordered by generation; its target can change without notice.
  { id: 'chat-latest', rolling: true },
]
export const DEFAULT_AGENT_MODEL_ID = 'gpt-6-luna'
export const CUSTOM_AGENT_MODEL = '__custom_agent_model__'
export const agentModelSelectValue = (id: string) => AGENT_MODEL_OPTIONS.some(option=>option.id===id) ? id : CUSTOM_AGENT_MODEL
export const agentModelLabel = (option:AgentModelOption) => option.id + (option.sunset ? ' · '+option.sunset+' 停用' : option.rolling ? ' · 滚动版本' : option.id===DEFAULT_AGENT_MODEL_ID?' · 推荐起步':'')
