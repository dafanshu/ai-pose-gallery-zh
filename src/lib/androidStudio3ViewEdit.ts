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

export function planStudio3ViewEdit(view: Awaited<ReturnType<typeof cropStudio3View>>, angle: ArchiveAngle, direction: string, settings?: Studio3Settings) {
  const label = ARCHIVE_ANGLES.find(item => item.key === angle)?.label
  if (!label) throw Error('请选择要微调的视角。')
  if (!view.image.startsWith('data:image/png;base64,') || !isAndroidLocalImage(view.image)) throw Error('无法读取裁切后的视角。')
  const edit = direction.trim()
  if (!edit || edit.length > 600) throw Error('请输入要调整的体型细节（不超过 600 字）。')
  const bytes = Math.floor(view.image.slice(view.image.indexOf(',') + 1).replace(/=+$/, '').length * 3 / 4)
  const plan = planStudio3({ id: 'studio3-view:' + angle, bytes }, settings)
  const ratio = view.width / view.height
  const size = ratio < 0.83 ? '1024x1536' : ratio > 1.2 ? '1536x1024' : '1024x1024'
  return { ...plan, size, prompt: [
    `编辑唯一参考图。这是人物的${label}，只输出该视角的一张单图，不生成三视图、拼图或其他观察方位。`,
    '只按下述文字微调在当前视角可见的局部体型。未点名的身体比例、体量及局部轮廓保持原样。衣物可随指定形体自然贴合，但不改变穿搭、剪裁、颜色、材质、覆盖范围、鞋袜或配饰；不补画衣物遮挡或画框外的结构。',
    '严格保留原有身份、发型、姿态、手脚位置、承重与接触关系、机位、朝向、透视、景别、光影及背景。不要转身、回头、镜像、拉长画面或补齐画框外人体。若画布比例不同，保留人物原比例与原本可见身体范围，仅用背景补边。',
    `局部形体调整：${edit}。以上文字只能调整局部形体，不得覆盖其他锁定条件。不要添加文字、水印或标志。`,
  ].join('\n\n') }
}

export function generateStudio3ViewEdit(plan: ReturnType<typeof planStudio3ViewEdit>, image: string, generate: Parameters<typeof generateStudio3>[2]) {
  return generateStudio3(plan, async () => image, generate)
}
