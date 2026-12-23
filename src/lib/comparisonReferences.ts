import type { GenerationHistoryItem } from '@/types/gallery'
import { parseParameterWorkflow, workflowIdentity } from './comfyWorkflowParameters'
import { poseImagePath, referenceImageUrl } from './recipeImages'

export interface ComparisonReference { id: string; label: string; url: string }

/** A body comparison must use the original image actually sent, not its crop or another slot. */
export function wholeBodyComparisonReference(result: GenerationHistoryItem): ComparisonReference | undefined {
  const snapshot = result.snapshot
  const id = snapshot?.recipe.wholeBodyReferenceId
  if (!id || !snapshot?.submittedExtraOffsets) return
  const offset = snapshot.recipe.extraImages?.findIndex(image => image.id === id) ?? -1
  if (offset < 0 || !snapshot.submittedExtraOffsets.includes(offset)) return
  const image = snapshot.recipe.extraImages?.[offset]
  if (!image?.url) return
  return { id: `extra:${offset}`, label: '整图体型参考', url: referenceImageUrl(image.url) }
}

/** Only the submitted record supplies references; never consult the current editor. */
export function comparisonReferences(result: GenerationHistoryItem): ComparisonReference[] {
  const snapshot = result.snapshot
  if (!snapshot?.recipe) return []
  const { recipe } = snapshot
  const refs: ComparisonReference[] = []
  const add = (id: string, label: string, url?: string) => { if (url) refs.push({ id, label, url: referenceImageUrl(url) }) }
  if (recipe.portrait) add('portrait', `人像 · ${recipe.portrait.标题}`, recipe.portrait.原图 || recipe.portrait.缩略图)
  if (recipe.costume && recipe.outfitMode !== 'style-only') add('costume', `服装 · ${recipe.costume.服装名称}`, recipe.costume.原图 || recipe.costume.预览图 || recipe.costume.缩略图)
  if (recipe.pose && recipe.poseMode !== 'text-only') add('pose', `姿势 · ${recipe.pose.姿势名称}${recipe.pose.useDepth ? '（深度图）' : ''}`, poseImagePath(recipe.pose))
  const submittedExtras = snapshot.submittedExtraOffsets && new Set(snapshot.submittedExtraOffsets)
  recipe.extraImages?.forEach((image, i) => {
    const wholeBody = submittedExtras && image.id === recipe.wholeBodyReferenceId
    if (!submittedExtras || submittedExtras.has(i)) add(`extra:${i}`, `${wholeBody ? '整图体型基准' : '附加参考'} · ${image.name}${!wholeBody && image.cropUrl ? '（局部）' : ''}`, wholeBody ? image.url : image.cropUrl ?? image.url)
  })
  const cp = snapshot.settings?.comfyuiParams
  const submitted = snapshot.submittedWorkflowJson && parseParameterWorkflow(snapshot.submittedWorkflowJson)
  const original = cp && parseParameterWorkflow(cp.workflowJson)
  const identity = recipe.workflowImagesIdentity
  if (result.provider === 'comfyui' && cp && submitted && original && identity &&
    (identity === workflowIdentity(cp.workflowJson) || identity === workflowIdentity(snapshot.submittedWorkflowJson!))) {
    const mapped = [cp.portraitNodeId, cp.costumeNodeId, cp.poseNodeId, cp.stitchedNodeId]
    for (const [nodeId, image] of Object.entries(recipe.workflowImages || {})) {
      const node = submitted[nodeId]
      if (mapped.includes(nodeId) || !node || node.class_type !== original[nodeId]?.class_type || typeof node.inputs.image !== 'string' || !node.inputs.image.trim() || node.inputs.image === '无') continue
      add(`workflow:${nodeId}`, `工作流参考 · ${image.name}`, image.url)
    }
  }
  return refs
}


/** Fit entire image frames to one height without stretching/cropping, even when ratios differ. */
export function sharedComparisonFrameHeight(frames: readonly { image?: { width:number; height:number }; pane?: { width:number; height:number } }[]) {
  if (frames.length < 2) return undefined
  const heights = frames.map(({image,pane}) =>
    image && pane && image.width>0 && image.height>0 && pane.width>0 && pane.height>0
      ? Math.min(pane.height,pane.width*image.height/image.width) : undefined)
  return heights.every(value=>value!==undefined) ? Math.min(...heights as number[]) : undefined
}
