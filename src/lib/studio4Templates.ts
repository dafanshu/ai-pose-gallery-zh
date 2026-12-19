import { idbDeleteMany, idbListPrefix, idbRead, idbWrite, idbWriteMany } from './idbStorage'
import { isAndroidLocalImage } from './androidReferenceFavorites'
import { STUDIO4_PROMPT_LIMIT } from './androidStudio4'

// Local Chinese adaptations of public OpenAI use cases, not ChatGPT's ranking or raw presets.
// Sources: https://developers.openai.com/api/docs/guides/image-prompting
// and https://openai.com/index/introducing-chatgpt-images-2-5/

export const STUDIO4_TEMPLATES = [
  { id: 'poster', name: '活动海报', hint: '活动信息、品牌色和文字层级',
    prompt: '制作一张社区夜市的竖版活动海报，暖黄灯串与墨绿色底，画面中央是三辆手绘小餐车。标题只写「河畔夜市」，副标题只写「周六 17:00」。标题大而清晰，时间独立成行，四边留足安全边距。不添加其他文字、标志或水印。' },
  { id: 'logo', name: '品牌标志', hint: '简洁图形、清楚字标',
    prompt: '为一家虚构烘焙店设计原创标志。图形用一束麦穗和圆形面包组合，字标准确写出「麦间」。用深棕与奶油白，轮廓简练，缩小到头像尺寸仍可辨识。标志居中放在纯色底上，不要包装样机、浮雕或额外标语。' },
  { id: 'product', name: '产品主图', hint: '材质表现、灯光和留白',
    prompt: '为一件虚构的青瓷便携茶杯制作方形商品主图。杯体为淡青釉，杯盖为浅木色，主视角略高于杯口，杯子完整可见。以柔和的左侧光表现釉面微光和木纹，浅灰无缝背景，留出呼吸感。不出现人物、品牌、贴纸或说明文字。' },
  { id: 'merch', name: '周边设计', hint: '适合印在帆布袋上的图案',
    prompt: '设计一款可印在浅米色帆布袋中央的原创插画。主体是戴围巾的小水獭，抱着一杯热茶，身旁两片落叶。轮廓清晰，只用靛蓝、砖红、土黄三种油墨，避免细碎线条和渐变。单独展示平面图案，不画袋子、摄影背景或文字。' },
  { id: 'diagram', name: '流程信息图', hint: '按步骤解释过程',
    prompt: '做一张适合手机阅读的竖版信息图，解释雨水如何形成。用四个清楚的图解从上到下排列：蒸发、凝结、降水、汇流。每一格只出现对应的中文步骤标题和一个示意图，用箭头指示流程。保持色彩克制、字号清楚，留足空白，不加额外长文。' },
  { id: 'comic', name: '四格漫画', hint: '固定角色和逐格叙事',
    prompt: '画一张四格无字漫画，主角始终是戴黄色小帽的灰兔。第一格：灰兔在窗台播种。第二格：它每天浇水，窗外连续下雨。第三格：它以为种子没发芽，失望地离开。第四格：晨光中，一株嫩芽从泥土冒出。四格顺序清楚，保持帽子、花盆和场景连贯，柔和的绘本色彩。' },
] as const

export const STUDIO4_EXTRA_TEMPLATES = [
  { id: 'wallpaper', name: '手机壁纸', hint: '避开锁屏时钟区域',
    prompt: '绘制一张无字手机竖屏壁纸。主题是初雪夜里的旧书店，暖光从橱窗落到淡蓝色积雪上，远处只有两三个柔和的窗灯。主要场景放在下半部，画面顶端留一片安静低对比的深蓝天空，给锁屏时钟留白。无文字、徽标或边框。' },
  { id: 'interior', name: '室内空间', hint: '布局、采光与材料',
    prompt: '生成一张小户型阅读角的室内设计效果图：窗旁有一把浅灰布面扶手椅和浅木书架，暖白墙，奶油色亚麻窗帘。用接近坐姿的视角，清楚展示窗、座椅与书架的空间关系，午后侧光，自然材料，不用夸张广角。' },
  { id: 'landscape', name: '风景插画', hint: '前中远景和统一色调',
    prompt: '画一张横版风景插画：雨后山城清晨，前景是带反光的青石阶，中景是紧凑的坡屋顶，远景是雾中的群山。以青蓝和灰绿色为主，用少量橘黄窗灯作为视觉焦点，纸面版画质感。画面中没有文字。' },
  { id: 'sticker', name: '贴纸套组', hint: '统一画法、主体不相连',
    prompt: '制作一张 2×3 的卡通贴纸套组，主角是同一只戴蓝色围巾的小海獭，六格动作分别是打招呼、喝茶、专心写字、发呆、伸懒腰和晚安。各主体独立、留出裁切间距，统一白描边、柔和的平涂色块与纯浅灰底，不写字。' },
  { id: 'cover', name: '图文封面', hint: '缩略图也清晰',
    prompt: '设计一张 3:4 竖版图文封面，主题为「用一周整理书桌」。只写这行标题。画面下半部放一盏灯、一叠整齐书本和一个收纳盒，上半部大留白放标题。奶油白底，墨蓝标题和一点柿子橙点缀，缩小后也能读清，不加多余文字。' },
  { id: 'food', name: '美食摄影', hint: '实物质感和视角',
    prompt: '生成一张俯拍的家常早餐照片：白瓷盘里放烤吐司和煎蛋，旁边是陶杯与几片柑橘。哑光浅木桌，左侧自然窗光，保留煎蛋焦边、面包孔洞和亚麻餐巾的纹理。构图简洁，不出现包装、品牌或文字。' },
] as const

const USER_TEMPLATE_PREFIX = 'android_studio4:template:'
const coverKey = (id: string) => 'android_studio4:template-cover:' + id
export const STUDIO4_TEMPLATE_NAME_LIMIT = 60
export type Studio4UserTemplate = { id: string; name: string; prompt: string; updatedAt: number; hasCover?: true }
export function makeStudio4UserTemplate(name: string, prompt: string, original?: Studio4UserTemplate): Studio4UserTemplate {
  const title = name.trim()
  if (!title || title.length > STUDIO4_TEMPLATE_NAME_LIMIT) throw Error('请输入不超过 60 字符的模板名称')
  if (!prompt.trim() || prompt.length > STUDIO4_PROMPT_LIMIT) throw Error('请输入不超过 32000 字符的提示词')
  return { id: original?.id ?? crypto.randomUUID(), name: title, prompt, updatedAt: Date.now(), ...(original?.hasCover ? { hasCover: true } : {}) }
}
export async function readStudio4UserTemplates() {
  const rows = await idbListPrefix<Studio4UserTemplate>(USER_TEMPLATE_PREFIX)
  return rows.sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name))
}
export async function saveStudio4UserTemplate(row: Studio4UserTemplate, cover?: string) {
  const key = USER_TEMPLATE_PREFIX + row.id
  if (cover === undefined) {
    await idbWrite(key, row)
    return row
  }
  if (!isAndroidLocalImage(cover)) throw Error('效果图不可用，未保存模板')
  const next: Studio4UserTemplate = { ...row, hasCover: true }
  // Store a standalone copy; gallery metadata reads never pull image payloads.
  await idbWriteMany([[key, next], [coverKey(row.id), cover]])
  return next
}

export async function readStudio4TemplateCover(id: string) {
  const cover = await idbRead<string>(coverKey(id))
  return isAndroidLocalImage(cover) ? cover : undefined
}

export const deleteStudio4UserTemplate = (id: string) => idbDeleteMany([USER_TEMPLATE_PREFIX + id, coverKey(id)])
