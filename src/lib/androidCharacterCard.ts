export const CARD_VIEWS = [
  { id: 'front', label: '正面', description: '人物解剖正面 0°' },
  { id: 'three_quarter', label: '四分之三侧面', description: '人物左前方四分之三侧面 45°' },
  { id: 'left', label: '左正侧面', description: '人物自身左正侧面 90°' },
  { id: 'back', label: '背面', description: '正背面 180°' },
] as const

type CardView = typeof CARD_VIEWS[number]
export type CardMasterView = 'reference' | CardView['id']
export const resolveCardMasterView = (value?: string): CardMasterView =>
  CARD_VIEWS.find(view => view.id === value)?.id ?? 'reference'

export const cardSupplementViews = (masterView: CardMasterView) => CARD_VIEWS.filter(view => view.id !== masterView)

export const characterCardPrompt = (masterView: CardMasterView) => {
  const views = cardSupplementViews(masterView)
  const known = CARD_VIEWS.find(view => view.id === masterView)
  return [
    `根据唯一参考图（定稿造型母版）生成一张横版角色视角素材，只生成供本地排版的视角分镜，不画参考图本身，不生成整张设定卡。${known ? `母版是${known.description}，该视角保留原图，不准再画。` : '母版视角未标注，不假定母版是正面。'}`,
    `从左到右严格并排 ${views.length} 格等宽视角：${views.map(view => view.description).join('、')}。每格独立完整，同一暖白纯色背景，人物居中并留边，不跨格。各格不得添加文字、分隔线、色卡、头像或细节小窗。`,
    '以原图清楚可辨的骨盆、髋、膝、踝为形体锚点，保持肩、躯干与腿的骨段长度及比例分配，不把裤腰或裙腰当作骨盆位置，不抬高骨盆、压短躯干、拉长大腿或小腿。保留可确认的腰到臀胯再到大腿外轮廓的转折与体量。改变观察方向可改变投影和遮挡，不重塑臀部；母版不能确定的侧后厚度只作保守补全，不按标准模特体型重画。',
    '各格只绕人物改变相机方位，保持同一高度、距离、焦距、俯仰和成像比例。保留头部相对肩部的方向、肩和骨盆的姿态、支撑侧及脚的接触关系，不为展示服装而重摆角色。不独立缩放人物。全身母版各格保留头脚、采用共同地面基准；半身或局部母版各格保留同类可见范围和裁切基准，不拉远、不补出框外部位。',
    '保持同一脸型五官、发型、发色、肤色、画风和妆容；同一衣饰鞋袜的颜色、剪裁、长度和覆盖范围不变。看不到的衣面只作保守连续补全，不加开口、透视、纹样、配饰或露肤。',
  ].join('\n\n')
}

export function containCardImage(width: number, height: number, boxWidth: number, boxHeight: number) {
  const scale = Math.min(boxWidth / width, boxHeight / height)
  return { width: width * scale, height: height * scale }
}

function loadCardImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(Error('读取角色卡素材失败，未保存结果。'))
    image.src = url
  })
}

/** Draw original and generated panels proportionally. The original never goes through the generated strip. */
export async function assembleCharacterCard(original: string, supplement: string, masterView: CardMasterView) {
  const [master, generated] = await Promise.all([loadCardImage(original), loadCardImage(supplement)])
  if (!(master.naturalWidth && master.naturalHeight && generated.naturalWidth && generated.naturalHeight))
    throw Error('角色卡素材尺寸无效，未保存结果。')
  const views = cardSupplementViews(masterView)
  if (generated.naturalWidth < views.length * 96 || generated.naturalHeight < 128 || generated.naturalWidth <= generated.naturalHeight)
    throw Error('新增视角没有按要求返回横版，未保存角色卡，不会自动重试。')
  const panels = masterView === 'reference'
    ? [{ id: 'reference', label: '造型母版' }, ...CARD_VIEWS]
    : CARD_VIEWS
  const canvas = document.createElement('canvas')
  canvas.width = 1920
  canvas.height = 1080
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('无法在本机排版角色卡，未保存结果。')
  const margin = 48
  const gap = 14
  const top = 119
  const bottom = 997
  const panelWidth = (canvas.width - margin * 2 - gap * (panels.length - 1)) / panels.length
  ctx.fillStyle = '#f7f4ed'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#27241f'
  ctx.font = '600 40px sans-serif'
  ctx.fillText('角色设定卡', margin, 75)
  ctx.font = '24px sans-serif'
  ctx.fillStyle = '#51493f'
  ctx.fillText('母版原图未重绘。补绘视角需对照母版核验。', margin, 1042)

  panels.forEach((panel, i) => {
    const x = margin + (panelWidth + gap) * i
    const isMaster = panel.id === masterView
    const j = views.findIndex(view => view.id === panel.id)
    const image = isMaster ? master : generated
    const sx = isMaster ? 0 : Math.round(j * generated.naturalWidth / views.length)
    const right = isMaster ? master.naturalWidth : Math.round((j + 1) * generated.naturalWidth / views.length)
    const sourceWidth = right - sx
    const sourceHeight = image.naturalHeight
    const fitted = containCardImage(sourceWidth, sourceHeight, panelWidth - 20, bottom - top - 65)
    ctx.fillStyle = '#fffcf6'
    ctx.fillRect(x, top, panelWidth, bottom - top)
    ctx.strokeStyle = isMaster ? '#756049' : '#d7cfc0'
    ctx.lineWidth = isMaster ? 3 : 1
    ctx.strokeRect(x, top, panelWidth, bottom - top)
    ctx.drawImage(image, sx, 0, sourceWidth, sourceHeight,
      x + (panelWidth - fitted.width) / 2, bottom - 10 - fitted.height, fitted.width, fitted.height)
    ctx.fillStyle = '#302a22'
    ctx.textAlign = 'center'
    ctx.font = '600 25px sans-serif'
    ctx.fillText(panel.label, x + panelWidth / 2, top + 30, panelWidth - 16)
    ctx.font = '20px sans-serif'
    ctx.fillText(isMaster ? '母版原图' : 'AI 补绘', x + panelWidth / 2, top + 54, panelWidth - 16)
  })
  return canvas.toDataURL('image/png')
}
