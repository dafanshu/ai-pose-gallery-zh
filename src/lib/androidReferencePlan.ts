import type { ExtraReferenceImage, RecipeState } from '@/types/gallery'
import { resolveLocalBodySources } from './bodyProfile'
import { EXTRA_REFERENCE_RULE_MAX } from './recipeImages'

// Match only stand-alone known labels, not arbitrary prose. In particular an old
// free-text body label must never become authorization to transfer anatomy.
const BODY_LABEL = /^(?:(?:胸部(?:形态|形状)?|胸型|胸围)(?:(?:[：:]\s*)?(?:偏丰满|自然适中|偏纤细)|[：:]\s*[^、，,；;]+)?|(?:臀部|臀型|腿长|腿长比例|腿身比例|腰臀比例|胯宽|腿部长度|大腿小腿粗细和长度比例)(?:[：:]\s*)?|(?:粗腿|细腿|大粗腿|宽胯|窄胯)(?:\s+(?:粗腿|细腿|大粗腿|宽胯|窄胯))*|(?:腿部粗细|臀胯宽度|胯宽)(?:[：:]\s*)?(?:偏粗|偏细|偏宽|偏窄|适中)?)$/
const OUTFIT_LABEL = /^(?:服装|服饰|衣服|穿搭|整套服装|整套服饰|上衣|外套|裤子|下装|裙子|连衣裙|帽子|鞋|鞋子|鞋袜|配饰|图中服装)$/
const POSE_LABEL = /^(?:姿势|站姿|坐姿|跪姿|蹲姿|躺姿|动作|肢体动作|构图|镜头|机位|视角|景别|正面|侧面|斜侧|俯视|仰视)$/
const normalizeLabel = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
const DETAIL_LABEL = /^(?:场景|背景|表情|光线|灯光|材质|纹样|色调|道具)$/
const knownLabel = (key: string) => [BODY_LABEL, POSE_LABEL, OUTFIT_LABEL, DETAIL_LABEL].some(pattern => pattern.test(key))
const labels = (value?: string) => (value ?? '').trim().slice(0, EXTRA_REFERENCE_RULE_MAX)
  .split(/[、，,；;\n]/).flatMap(part => {
    const trimmed = part.trim()
    if (!trimmed) return []
    const words = trimmed.split(/\s+/)
    // Recover known legacy lists without treating prose with spaces as separate permissions.
    return words.every(word => knownLabel(normalizeLabel(word))) ? words : [trimmed]
  })

export function extraRuleHasReservedLabels(use?: string): boolean {
  return labels(use).some(part => {
    const key = normalizeLabel(part)
    return BODY_LABEL.test(key) || POSE_LABEL.test(key)
  })
}

const excludesPose = (item: ExtraReferenceImage) => labels(item.excludeFeatures).some(part => POSE_LABEL.test(normalizeLabel(part)))

export function selectExtraPose(extras: readonly ExtraReferenceImage[], id: string, selected: boolean): ExtraReferenceImage[] {
  if (!extras.some(item => item.id === id)) return [...extras]
  return extras.map(item => {
    if (item.id === id) return { ...item, useAsPose: selected || undefined }
    if (!selected || !item.useAsPose) return item
    return { ...item, useAsPose: undefined }
  })
}

export function androidReferencePlan(recipe: RecipeState) {
  const extras = recipe.extraImages ?? []
  const wholeOffset = recipe.wholeBodyReferenceId ? extras.findIndex(item => item.id === recipe.wholeBodyReferenceId) : -1
  const missingWholeBody = Boolean(recipe.wholeBodyReferenceId && wholeOffset < 0)
  const portrait = recipe.portrait ? 1 : null
  const outfitText = recipe.outfitMode === 'style-only' ? (recipe.outfitStyle ?? '').trim() : null
  const hasOutfit = outfitText !== null || Boolean(recipe.costume)
  const costume = outfitText === null && recipe.costume ? 1 + Number(portrait !== null) : null
  const mainSlots = Number(portrait !== null) + Number(costume !== null)
  const poseText = recipe.poseMode === 'text-only' ? (recipe.poseDescription ?? '').trim() : null
  const mainPose = poseText === null && recipe.pose ? 1 + mainSlots : null
  const extraPoseOffset = poseText === null && mainPose === null ? extras.findIndex((item, offset) => offset !== wholeOffset && item.useAsPose === true && !excludesPose(item)) : -1
  const first = 1 + mainSlots + Number(mainPose !== null)
  const useBodyForm = !recipe.wholeBodyReferenceId && recipe.bodyProfile?.enabled === true
  const selectedBody = useBodyForm ? resolveLocalBodySources(extras, 1) : {}
  const bodyOwners = new Set(Object.values(selectedBody).map(value => value - 1))
  const sent = extras.flatMap((item, offset) => {
    // The standalone whole-body role never sends a crop or grants other roles.
    if (offset === wholeOffset) return [{ item, offset, use: [], avoid: [], bodyAuthorized: false, poseAuthorized: false, wholeBody: true, url: item.url }]
    const avoid = labels(item.excludeFeatures).filter(part => !BODY_LABEL.test(normalizeLabel(part)))
    const excluded = new Set(avoid.map(normalizeLabel))
    const ordinary = labels(item.useFeatures)
    const use = ordinary.filter(part => {
      const key = normalizeLabel(part)
      return !BODY_LABEL.test(key) && !POSE_LABEL.test(key) && !excluded.has(key) && !(hasOutfit && OUTFIT_LABEL.test(key))
    })
    const poseAuthorized = offset === extraPoseOffset
    const bodyAuthorized = bodyOwners.has(offset)
    // Preserve the legacy bare-reference behavior only for ordinary cards with
    // no competing main (or explicitly selected) role.
    const generic = !hasOutfit && poseText === null && mainPose === null && extraPoseOffset === -1 &&
      item.useAsPose !== true && !ordinary.length && !bodyAuthorized && (!recipe.wholeBodyReferenceId || !item.bodyOverrides?.length)
    if (!use.length && !bodyAuthorized && !poseAuthorized && !generic) return []
    return [{ item, offset, use, avoid, bodyAuthorized, poseAuthorized, wholeBody: false, url: item.cropUrl ?? item.url }]
  }).map((entry, idx) => ({ ...entry, index: first + idx }))
  const sources = useBodyForm ? resolveLocalBodySources(sent.map(entry => entry.item), first) : {}
  const wholeBody = sent.find(entry => entry.wholeBody) ?? null
  const extraPose = sent.find(entry => entry.poseAuthorized)
  const pose = mainPose !== null ? { index: mainPose, kind: 'main' as const }
    : extraPose ? { index: extraPose.index, kind: 'extra' as const } : null
  const backToFront = Boolean(poseText && wholeBody && recipe.poseBackToFrontReferenceId === wholeBody.item.id)
  return { sent, sources, pose, portrait, costume, outfitText, poseText, backToFront, wholeBody, missingWholeBody, useBodyForm, imageCount: first - 1 + sent.length }
}

/** Uses the same slot order and filtered extras as the actual request. */
export function androidReferenceSummary(recipe: RecipeState, plan = androidReferencePlan(recipe)): string[] {
  const { pose, portrait, costume, sources } = plan
  const rows: string[] = []
  if (portrait !== null) rows.push(`身份：图${portrait}`)
  if (pose) rows.push(`动作、镜头与景别：图${pose.index}`)
  if (plan.poseText !== null) rows.push(plan.poseText ? '动作、镜头与景别：只发文字，不发送姿势槽图片' : '姿势：请先填写或采用姿势描述')
  if (plan.backToFront) rows.push('背面补正面：保胯宽、腿部体量（正面全身）')
  if (costume !== null) rows.push(`服饰：图${costume}`)
  if (plan.outfitText !== null) rows.push(plan.outfitText ? '服饰：只发文字，不发送服饰槽图片' : '服饰：请先填写或采用款式描述')
  if (plan.wholeBody) rows.push(`整图保体型：图${plan.wholeBody.index}（用整图，停用形体表单与局部覆盖）`)
  if (plan.missingWholeBody) rows.push('整图体型基准已丢失，请重选附加图或返回形体表单')
  if (plan.useBodyForm && plan.imageCount > 0) {
    rows.push('头身比、腿长：形体表单')
    if (sources.legThickness !== undefined && sources.legThickness === sources.hipWidth) {
      rows.push(`腿粗、臀胯宽：图${sources.legThickness}（看不清时用表单值）`)
    } else {
      const source = (index?: number) => index === undefined ? '形体表单' : `图${index}（看不清时用表单值）`
      rows.push(`腿粗：${source(sources.legThickness)}`, `臀胯宽：${source(sources.hipWidth)}`)
    }
    rows.push('腰宽：按表单腰臀比例')
  }
  return rows
}
