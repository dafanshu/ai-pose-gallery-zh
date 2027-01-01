import type { GenerationHistoryItem } from '@/types/gallery'
import type { Studio3History } from './androidStudio3'
import type { Studio2History } from './androidFixedCharacter'
import { androidReferencePlan } from './androidReferencePlan'
import { BODY_FIELDS, LOCAL_BODY_FIELDS, type BodyProfile } from './bodyProfile'

export type BackupSource = 'studio' | 'studio2' | 'studio3'
export interface BackupMetadata {
  schemaVersion: 1
  source: BackupSource
  historyId: string
  createdAt: string
  appVersionCode: number | null
  generation: { provider: string; model: string; finalPrompt: string; params: Record<string, string | boolean | number> }
  form: Record<string, unknown> | null
}

// Do not serialize internal store objects. Identifiers containing paths, data
// URLs, whitespace or other unexpected material are replaced by opaque hashes.
async function identifier(value: string): Promise<string> {
  if (/^[a-zA-Z0-9_-]{1,150}$/.test(value)) return value
  const bytes = new TextEncoder().encode(value)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return 'ref-' + Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}
// 1043 uses the history UUID for the remote ID. Keep it for repeated uploads.
export async function historyBackupId(source: BackupSource, localId: string): Promise<string> {
  if (/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(localId)) return localId
  if (!localId) throw Error('这条历史没有可用的记录 ID。')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('role-studio-history-v1:' + source + ':' + localId))
  const bytes = new Uint8Array(digest).slice(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x80
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
const ref = async (image?: { id: string } | null) => image ? { refId: await identifier(image.id) } : null
function bodySnapshot(body?: BodyProfile) {
  if (!body) return null
  return {
    enabled: body.enabled, headRatio: body.headRatio, customDescription: body.customDescription,
    ...(body.presetId && /^[a-z0-9-]{1,70}$/i.test(body.presetId) ? { presetId: body.presetId } : {}),
    ...Object.fromEntries(BODY_FIELDS.map(field => [field, body[field]])),
  }
}
const base = (source: BackupSource, item: { id: string; createdAt: number }, appVersionCode: number | null) =>
  ({ schemaVersion: 1 as const, source, historyId: item.id, createdAt: new Date(item.createdAt).toISOString(), appVersionCode })

// Match the Android native provider request, not merely the options visible
// in a saved form. Other providers do not send the GPT size/quality fields.
function params(provider: string, model: string, size?: string, quality?: string): BackupMetadata['generation']['params'] {
  switch (provider) {
    case 'gpt': return { ...(size ? { size } : {}), ...(quality ? { quality } : {}), n: 1, outputFormat: 'png' }
    case 'qwen': return { n: 1, watermark: true, responseFormat: 'b64_json' }
    case 'doubao': return { size: '2K', watermark: true, responseFormat: 'b64_json',
      ...(model === 'doubao-seedream-5-5-261028' ? { outputFormat: 'png' } : { sequentialImageGeneration: 'disabled' }) }
    default: return {}
  }
}

export async function studioBackupMetadata(item: GenerationHistoryItem, version: number | null): Promise<BackupMetadata> {
  const snapshot = item.snapshot
  const recipe = snapshot?.recipe
  const style = snapshot?.settings.stylePreset
  const form = recipe ? {
    kind: 'studio',
    ...(recipe.outfitMode === 'style-only' ? { outfitMode: 'style-only', outfitStyle: { description: recipe.outfitStyle ?? '' } } : {}),
    ...(recipe.poseMode === 'text-only' ? { poseMode: 'text-only', poseDescription: recipe.poseDescription ?? '' } : {}),
    ...(androidReferencePlan(recipe).backToFront && { poseBackToFront: true }),
    slots: {
      portrait: await ref(recipe.portrait),
      outfit: recipe.costume ? { ...(await ref(recipe.costume)),
        ...(recipe.costume.selectedView ? { viewId: await identifier(recipe.costume.selectedView) } : {}) } : null,
      pose: recipe.pose ? { ...(await ref(recipe.pose)), useDepth: recipe.pose.useDepth === true } : null,
    },
    extras: await Promise.all((recipe.extraImages ?? []).map(async (image, i) => ({
      refId: await identifier(image.id), include: image.useFeatures ?? '', exclude: image.excludeFeatures ?? '',
      useAsPose: image.useAsPose === true && image.id !== recipe.wholeBodyReferenceId,
      hasCrop: !!image.cropUrl && image.id !== recipe.wholeBodyReferenceId,
      ...(image.id === recipe.wholeBodyReferenceId ? { useAsWholeBody: true } : {}),
      ...(image.role === 'character_sheet' ? { role: image.role } : {}),
      ...(snapshot?.submittedExtraOffsets ? { sent: snapshot.submittedExtraOffsets.includes(i) } : {}),
      ...(image.bodyOverrides?.length ? { bodyOverrides: Object.fromEntries(LOCAL_BODY_FIELDS.filter(field => image.bodyOverrides?.includes(field)).map(field => [field, true])) } : {}),
    }))),
    bodyProfile: recipe.wholeBodyReferenceId ? null : bodySnapshot(recipe.bodyProfile), style: style ? { name: style } : null, customPrompt: snapshot?.customPrompt ?? '',
  } : null
  return { ...base('studio', item, version), form, generation: {
    provider: item.provider, model: item.model, finalPrompt: item.prompt,
    params: params(item.provider, item.model, snapshot?.settings.gptParams.size, snapshot?.settings.gptParams.quality),
  } }
}

export async function studio2BackupMetadata(item: Studio2History, version: number | null): Promise<BackupMetadata> {
  const draft = item.draft
  const provider = draft.provider ?? 'gpt'
  const edits = ['outfit', 'pose', 'background', 'light', 'style'] as const
  const form = {
    kind: 'studio2', changes: draft.changes.filter(key => edits.includes(key)),
    outfitMode: draft.outfitMode ?? (draft.changes.includes('outfit') ? 'image' : null),
    followPoseFraming: draft.followPoseFraming === true,
    ...(draft.changes.includes('pose') && draft.uprightPose === true ? { uprightPose: true } : {}),
    descriptions: Object.fromEntries(edits.flatMap(key => typeof draft.descriptions[key] === 'string' ? [[key, draft.descriptions[key]]] : [])),
    outfitStyle: draft.outfitStyle ? { description: draft.outfitStyle } : null,
    character: { assetId: await identifier(draft.assetId), version: item.version.number, bodyProfile: bodySnapshot(item.version.body) },
    slots: { master: await ref(item.version.master), identity: await ref(item.version.identity), shape: await ref(item.version.shape),
      outfit: await ref(draft.outfit), pose: await ref(draft.pose),
      extras: await Promise.all(draft.extras.map(async extra => ({ kind: extra.kind, refId: await identifier(extra.image.id) }))) },
    references: await Promise.all(item.references.map(async (entry, i) =>
      ({ order: i + 1, roles: [...entry.roles], refId: await identifier(entry.image.id) }))),
  }
  return { ...base('studio2', item, version), form, generation: {
    provider, model: draft.model, finalPrompt: item.prompt, params: params(provider, draft.model, draft.size, draft.quality),
  } }
}

export async function studio3BackupMetadata(item: Studio3History, version: number | null): Promise<BackupMetadata> {
  const snapshot = item.snapshot
  if (item.backReference) {
    const back = item.backReference
    return { ...base('studio3', item, version), form: {
      kind: 'studio3', output: 'turnaround', inputMode: 'back-reference', composition: back.correctRear ? 'back-corrected-triptych-v1' : 'back-original-layout-v1',
      ...(back.correctRear ? { rearCorrection: true } : {}),
      face: back.face,
      ...(back.stylePreset ? { style: { name: back.stylePreset } } : {}),
      slots: { master: await ref(back.rear) },
      references: await Promise.all(back.references.map(async (entry, i) =>
        ({ order: i + 2, role: entry.role, refId: await identifier(entry.image.id) }))),
    }, generation: { provider: snapshot?.provider ?? 'unknown', model: snapshot?.model ?? 'unknown',
      finalPrompt: item.prompt, params: snapshot ? params(snapshot.provider, snapshot.model, snapshot.size, snapshot.quality) : {} } }
  }
  if (item.composition) {
    const c=item.composition
    return { ...base('studio3',item,version),form:{kind:'studio3',output:item.kind??'turnaround',composition:'local-layout-v1',
      character:{name:item.assetName,version:item.version,assetId:await identifier(c.assetId)},
      slots:{master:await ref({id:c.masterId}),left:await ref({id:c.leftId}),rear:await ref({id:c.rearId}),identity:c.identityId?await ref({id:c.identityId}):null}},
      generation:{provider:'local',model:'local-layout-v1',finalPrompt:item.prompt,params:{n:0}} }
  }
  return { ...base('studio3', item, version), form: {
    kind: 'studio3',
    ...(item.kind === 'character_card' ? { output: item.kind } :
      { promptVersion: snapshot?.promptVersion === 'camera_locked' ? 'camera_locked' : 'original' }),
    ...(item.historySource ? {} : { character: { name: item.assetName, version: item.version,
      ...(snapshot ? { assetId: await identifier(snapshot.assetId) } : {}) } }),
    slots: { master: snapshot ? await ref({ id: snapshot.masterId }) : null },
  }, generation: {
    provider: snapshot?.provider ?? 'unknown', model: snapshot?.model ?? 'unknown', finalPrompt: item.prompt,
    params: snapshot ? params(snapshot.provider, snapshot.model, snapshot.size, snapshot.quality) : {},
  } }
}
