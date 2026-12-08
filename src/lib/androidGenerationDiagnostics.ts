const nativeCode = /^(?:(?:OPENAI|GEMINI|QWEN|DOUBAO)_[A-Z0-9_]+|INVALID_(?:FORM|REFERENCES|PROVIDER)|KEY_(?:REQUIRED|STORAGE)|GENERATION_(?:BUSY|FAILURE))$/

type BridgeError = { message?: unknown; code?: unknown; data?: unknown }
export function androidGenerationError(failure: unknown, fallback: string) {
  const error = failure as BridgeError | null
  if (typeof error?.code === 'string' && nativeCode.test(error.code) && typeof error.message === 'string')
    return error.message
  return failure instanceof Error ? failure.message : fallback
}

/** A copyable receipt, not a dump of supplier text, prompts, URLs, or image bytes. */
export function androidDiagnosticSummary(failure: unknown): string {
  const error = failure as BridgeError | null
  if (typeof error?.code !== 'string' || !/^OPENAI_(?:HTTP_\d{3}|NETWORK|RESPONSE)$/.test(error.code)) return ''
  if (!error.data || typeof error.data !== 'object') return ''
  const info = error.data as Record<string, unknown>
  if (info.endpoint !== '/v1/images/edits') return ''
  const token = (input: unknown) => typeof input === 'string' && /^[A-Za-z0-9_.:()[\]/-]{1,78}$/.test(input)
    && !/^sk-/i.test(input) ? input : ''
  const lines = ['OpenAI 生图诊断', '端点：/v1/images/edits']
  if (info.operation === 'masked_edit') lines.push('操作：局部编辑')
  const model = token(info.model)
  if (model) lines.push('模型：' + model)
  if (typeof info.startedAt === 'number' && Number.isFinite(info.startedAt) && info.startedAt > 0 && info.startedAt < 8.64e15)
    lines.push('请求时间：' + new Date(info.startedAt).toISOString())
  if (typeof info.httpStatus === 'number' && Number.isInteger(info.httpStatus) && info.httpStatus >= 100 && info.httpStatus <= 599)
    lines.push('HTTP ' + info.httpStatus)
  const kinds = {
    safety: '生图安全审核拒绝', parameters: '请求参数或模型问题', authentication: '凭证或权限问题',
    quota: '额度或余额限制', rate_limit: '调用频率限制', throttled: '请求受限，具体原因未提供',
    network: '连接异常，提交结果可能未知', response: '响应异常', server: '上游服务异常', unknown: '原因未确定',
  } as const
  if (typeof info.kind === 'string' && Object.hasOwn(kinds, info.kind))
    lines.push('类型：' + kinds[info.kind as keyof typeof kinds])
  if (info.kind === 'safety') {
    lines.push('审核阶段：' + (info.moderationStage === 'input' ? '输入' : info.moderationStage === 'output' ? '输出' : '未提供'))
    const categories = Array.isArray(info.categories) ? info.categories.slice(0, 20).map(token).filter(Boolean) : []
    if (categories.length) lines.push('类别：' + categories.join('、'))
  }
  for (const [key, label] of [['errorType', 'error.type'], ['errorCode', 'error.code'], ['param', '参数'], ['requestId', 'Request ID']]) {
    const value = token(info[key])
    if (value) lines.push(label + '：' + value)
  }
  return lines.join('\n')
}
