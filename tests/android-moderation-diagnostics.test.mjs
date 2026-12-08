import assert from 'node:assert/strict'
import test from 'node:test'
import { androidDiagnosticSummary, androidGenerationError, androidModerationDiagnosticSummary } from '../src/lib/androidGenerationDiagnostics.ts'

test('preserves plain Capacitor errors and copies only structured diagnostics', () => {
  const failure = {code:'OPENAI_HTTP_400', message:'供应商原文和私有描述', data:{
    endpoint:'/v1/images/edits', httpStatus:400, kind:'unknown', model:'gpt-image-2',
    startedAt:1796695165000, requestId:'req_fixture', prompt:'私人提示词', images:['data:image/png;base64,AAAA'],
    safeMessage:'供应商原文和私有描述', moderationStage:'input', errorCode:'sk-never-copy',
  }}
  assert.equal(androidGenerationError(failure, '回退'), failure.message)
  const diagnostic = androidDiagnosticSummary(failure)
  assert.match(diagnostic, /原因未确定/)
  assert.match(diagnostic, /HTTP 400/)
  assert.match(diagnostic, /req_fixture/)
  assert.match(diagnostic, /gpt-image-2/)
  assert.doesNotMatch(diagnostic, /私有|私人|base64|sk-|审核阶段：输入/)
})

test('safety stage is unknown unless the native error provides a supported stage', () => {
  const failure = {code:'OPENAI_HTTP_400',data:{
    endpoint:'/v1/images/edits', kind:'safety', errorCode:'moderation_blocked', categories:['sexual'], moderationStage:'unknown',
  }}
  assert.match(androidDiagnosticSummary(failure), /审核阶段：未提供/)
  assert.match(androidDiagnosticSummary(failure), /类别：sexual/)
  assert.match(androidDiagnosticSummary({...failure,data:{...failure.data,moderationStage:'output'}}), /审核阶段：输出/)
  assert.equal(androidDiagnosticSummary({...failure,code:'MODERATION_HTTP_400'}),'')
})

test('moderation HTTP receipt stays separate from generation and omits raw response content', () => {
  const failure = {code:'MODERATION_HTTP_400', message:'raw body', data:{
    endpoint:'/v1/moderations', httpStatus:400, model:'omni-moderation-latest', imageCount:2,
    errorCode:'invalid_value', errorType:'invalid_request_error', param:'input[2].image_url.url',
    requestId:'req_example', message:'raw body', images:['data:image/png;base64,AAAA'],
  }}
  const receipt = androidModerationDiagnosticSummary(failure)
  assert.match(receipt, /HTTP 400/)
  assert.match(receipt, /审核未完成/)
  assert.match(receipt, /invalid_value/)
  assert.match(receipt, /input\[2\]\.image_url\.url/)
  assert.match(receipt, /参考图：2 张/)
  assert.match(receipt, /req_example/)
  assert.doesNotMatch(receipt, /raw body|base64/)
  assert.equal(androidDiagnosticSummary(failure), '')
  assert.equal(androidModerationDiagnosticSummary({...failure, code:'OPENAI_HTTP_400'}), '')
  assert.doesNotMatch(androidModerationDiagnosticSummary({...failure, data:{...failure.data,
    errorCode:'sk-secret', param:'https://example.test/private', requestId:'data:image/png;base64,AAAA',
  }}), /sk-secret|example\.test|base64/)
})
