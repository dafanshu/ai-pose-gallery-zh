export const FACE_TEMPLATE_GROUPS = [
  { id: 'outline', label: '脸型下颌', options: [
    { label: '柔和鹅蛋', phrase: '外轮廓呈柔和鹅蛋形，颧部过渡平缓，下颌收束到圆润下巴' },
    { label: '利落方圆', phrase: '中下面部略宽，下颌角清晰但圆顺，下巴偏宽而不尖' },
    { label: '修长窄椭圆', phrase: '脸型修长，面中到下颌平顺收窄，下巴短圆，不做尖长下巴' },
    { label: '宽脸稳下颌', phrase: '面中横向舒展，颧骨不过高，饱满的脸颊平滑过渡到有支撑感的下颌，下巴偏宽、边缘圆钝' },
  ] },
  { id: 'eyes', label: '眉眼', options: [
    { label: '舒展杏眼', phrase: '眉线舒展微弯，杏眼自然睁开，眼尾平缓' },
    { label: '平眉长眼', phrase: '眉形偏平、眉尾干净，眼形横向偏长，外眼角微微上扬' },
    { label: '弧眉圆眼', phrase: '眉峰圆缓，眼形圆润但不夸张，上下眼睑线条清晰' },
    { label: '舒眉深眼', phrase: '眉线略平而舒展，眉骨转折柔和，眼窝有层次，眼形略长、眼尾不挑' },
  ] },
  { id: 'noseLips', label: '鼻唇', options: [
    { label: '圆鼻尖柔唇', phrase: '鼻梁自然，鼻尖圆润，唇峰柔和、上下唇厚度接近' },
    { label: '直鼻梁清唇峰', phrase: '鼻梁轮廓较直，鼻尖收敛，唇峰清晰，下唇略厚于上唇' },
    { label: '轻鼻梁短唇形', phrase: '鼻梁起伏柔和，鼻翼较窄，唇形横向略短、唇珠自然' },
  ] },
] as const

export type FaceTemplate = readonly [number, number, number]
export const FACE_TEMPLATE_PRESETS: readonly { label: string; selection: FaceTemplate }[] = [
  { label: '温婉大气', selection: [0, 0, 0] },
  { label: '冷静利落', selection: [1, 1, 1] },
  { label: '清秀灵动', selection: [2, 2, 2] },
  { label: '沉稳大气', selection: [3, 3, 0] },
]

export function faceTemplateRows(selection: FaceTemplate) {
  return FACE_TEMPLATE_GROUPS.map((group, index) => ({
    id: group.id, groupLabel: group.label, ...group.options[selection[index]],
  }))
}

export function faceTemplatePrompt(selection: FaceTemplate): string {
  return '设计一位成年人物。以下只定义脸部结构，不改变表情、头部大小、形体或镜头。\n'
    + faceTemplateRows(selection).map(row => `${row.groupLabel}：${row.phrase}。`).join('\n')
}

// Store choices in the existing draft string so backup, reload and history restore
// retain them. Only the resolved phrases, never this marker, are sent to a provider.
const TOKEN = /\n\n\[\[RS_FACE_V1:([0-3]),([0-3]),([0-2]);(auto|custom)\]\]$/

export function readFaceTemplateDraft(draft: string | null): { text: string | null; face: FaceTemplate | null } {
  const match = draft?.match(TOKEN)
  if (!match || draft === null) return { text: draft, face: null }
  return {
    text: match[4] === 'auto' ? null : draft.slice(0, match.index),
    face: [Number(match[1]), Number(match[2]), Number(match[3])],
  }
}

export function writeFaceTemplateDraft(text: string | null, face: FaceTemplate | null): string | null {
  return face ? `${text ?? ''}\n\n[[RS_FACE_V1:${face.join(',')};${text === null ? 'auto' : 'custom'}]]` : text
}
