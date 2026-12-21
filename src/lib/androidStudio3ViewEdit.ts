import { ARCHIVE_ANGLES, archivePanelBounds, type ArchiveAngle } from './androidCharacterArchive'
import { isAndroidLocalImage } from './androidReferenceFavorites'
import { generateStudio3, planStudio3, type Studio3Settings } from './androidStudio3'

// Both full images use the same height, bounded by whichever is wider.
export function studio3ComparisonImageFraction(referenceRatio: number, candidateRatio?: number) {
  return candidateRatio && candidateRatio > referenceRatio ? referenceRatio / candidateRatio : 1
}

export async function cropStudio3View(dataUrl: string, angle: ArchiveAngle) {
  if (!isAndroidLocalImage(dataUrl)) throw Error('无法读取三视图原图。')
  const source = new Image()
  source.src = dataUrl
  try { await source.decode() } catch { throw Error('无法解码三视图原图。') }
  const index = ARCHIVE_ANGLES.findIndex(view => view.key === angle)
  const bounds = archivePanelBounds(source.naturalWidth, source.naturalHeight, index)
  const canvas = document.createElement('canvas')
  canvas.width = bounds.width
  canvas.height = bounds.height
  const context = canvas.getContext('2d')
  if (!context) throw Error('无法裁切此视角。')
  context.drawImage(source, bounds.x, 0, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height)
  const image = canvas.toDataURL('image/png')
  if (!isAndroidLocalImage(image)) throw Error('无法导出此视角。')
  return { image, width: bounds.width, height: bounds.height }
}

export function isStudio3DetailReference(image?: string): image is string {
  return isAndroidLocalImage(image) && /^data:image\/(?:png|jpeg);base64,/.test(image)
}

const imageBytes = (image: string) => Math.floor(image.slice(image.indexOf(',') + 1).replace(/=+$/, '').length * 3 / 4)

export function planStudio3ViewEdit(view: Awaited<ReturnType<typeof cropStudio3View>>, angle: ArchiveAngle, direction: string, settings?: Studio3Settings, detailReference?: string) {
  const label = ARCHIVE_ANGLES.find(item => item.key === angle)?.label
  if (!label) throw Error('请选择要微调的视角。')
  if (!view.image.startsWith('data:image/png;base64,') || !isAndroidLocalImage(view.image)) throw Error('无法读取裁切后的视角。')
  const edit = direction.trim()
  if (detailReference !== undefined && (!isStudio3DetailReference(detailReference) || imageBytes(detailReference) > 5 * 1024 * 1024))
    throw Error('局部参考图须为不超过 5 MB 的本机 PNG 或 JPEG 图片。')
  if (!edit && !detailReference) throw Error('请输入要调整的体型细节，或添加一张局部参考图。')
  if (edit.length > 600) throw Error('体型调整说明不能超过 600 字。')
  const bytes = imageBytes(view.image)
  const plan = planStudio3({ id: 'studio3-view:' + angle, bytes }, settings)
  const ratio = view.width / view.height
  const size = ratio < 0.83 ? '1024x1536' : ratio > 1.2 ? '1536x1024' : '1024x1024'
  return { ...plan, size, detailReference, prompt: [
    `编辑图1（当前视角底图）。这是人物的${label}，只输出该视角的一张单图，不生成三视图、拼图或其他观察方位。`,
    '只微调当前视角可见且明确指定或可明确对应的局部体型。其余身体比例、体量及局部轮廓保持原样。衣物可随指定形体自然贴合，但不改变穿搭、剪裁、颜色、材质、覆盖范围、鞋袜或配饰；不补画衣物遮挡或画框外的结构。',
    '严格保留原有身份、发型、姿态、手脚位置、承重与接触关系、机位、朝向、透视、景别、光影及背景。不要转身、回头、镜像、拉长画面或补齐画框外人体。若画布比例不同，保留人物原比例与原本可见身体范围，仅用背景补边。',
    ...(detailReference ? [
      '图1是身份、姿态、服饰、机位、构图和整体形体的唯一基准。图2仅提供局部形体参考，只借用同一部位清楚可见的轮廓、曲线或厚度。不采用图2的人物身份、服装、动作、机位、背景或整体比例。不复制像素尺寸，不改变其他部位。',
      edit ? '以文字指定的部位和修改方向为准；图2仅补充相容的局部细节，冲突时忽略图2。' : '未提供文字时，只调整图2能明确对应到图1的可见局部；不能确认部位或形体时保持图1原样。',
    ] : []),
    ...(edit ? [`局部形体调整：${edit}。文字只能调整局部形体，不得覆盖其他锁定条件。`] : []),
    '不要添加文字、水印或标志。',
  ].join('\n\n') }
}

export function generateStudio3ViewEdit(plan: ReturnType<typeof planStudio3ViewEdit>, image: string, generate: Parameters<typeof generateStudio3>[2]) {
  const { detailReference, ...basePlan } = plan
  return generateStudio3(basePlan, async () => image, request => generate(
    detailReference ? { ...request, images: [...request.images, detailReference] } : request,
  ))
}
