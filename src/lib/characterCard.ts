export const CARD_ANGLES = [
  ['front', '正面'], ['left', '侧面'], ['rear', '背面'], ['threeQuarter', '45°'],
] as const
export type CardAngle = typeof CARD_ANGLES[number][0]
export const CARD_DETAILS = ['妆容', '发饰', '服饰'] as const
export type CardDetail = typeof CARD_DETAILS[number]
export type CardPoint = { x: number; y: number }
export type CardImage = { image: HTMLImageElement; point?: CardPoint }
export type CharacterCard = {
  name: string; version: number; description: string; prompt: string
  makeup?: string
  portrait?: HTMLImageElement; master?: HTMLImageElement; angles: Partial<Record<CardAngle, HTMLImageElement>>
  details: Partial<Record<CardDetail, CardImage>>; colors: string[]
}

export function cardDetailBounds(width: number, height: number, { x, y }: CardPoint) {
  const size = Math.max(1, Math.floor(Math.min(width, height) * .31))
  return { size, x: Math.max(0, Math.min(width - size, Math.round(x * width - size / 2))),
    y: Math.max(0, Math.min(height - size, Math.round(y * height - size / 2))) }
}

export function cardContain(iw: number, ih: number, x: number, y: number, w: number, h: number) {
  const scale = Math.min(w / iw, h / ih)
  const width = iw * scale, height = ih * scale
  return { x: x + (w - width) / 2, y: y + (h - height) / 2, width, height }
}

export function cardLines(text: string, width: number, measure: (s: string) => number) {
  return text.split(/\r?\n/).flatMap(p => {
    const lines: string[] = []
    let line = ''
    for (const ch of p) {
      if (line && measure(line + ch) > width) { lines.push(line); line = '' }
      line += ch
    }
    lines.push(line)
    return lines
  })
}

export function renderCharacterCard(data: CharacterCard) {
  const canvas = document.createElement('canvas')
  canvas.width = 1440; canvas.height = 1460
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('本机不支持角色卡排版')
  const paper = '#f6f1e8', ink = '#21372f', muted = '#576458', border = '#d8cfbd', empty = '#ebe5da'
  const serif = '"Noto Serif CJK SC","Songti SC",serif'
  const sans = '"Noto Sans CJK SC","PingFang SC",sans-serif'
  const rect = (x: number, y: number, w: number, h: number, fill: string) => {
    ctx.fillStyle = fill; ctx.fillRect(x, y, w, h)
  }
  const type = (str: string, x: number, y: number, size: number, color = ink, heavy = false, face = sans, maxWidth?: number) => {
    ctx.font = `${heavy ? '600 ' : ''}${size}px ${face}`; ctx.fillStyle = color
    ctx.textAlign = 'left'; ctx.textBaseline = 'top'; if (maxWidth) ctx.fillText(str,x,y,maxWidth); else ctx.fillText(str,x,y)
  }
  const section = (n: string, label: string, x: number, y: number, w: number) => {
    rect(x,y,w,2,border); type(n,x,y+14,19,'#775c47',true); type(label,x+42,y+9,30,ink,true,serif)
  }
  const frame = (im: HTMLImageElement | undefined, label: string, x: number, y: number, w: number, h: number, point?: CardPoint) => {
    rect(x,y,w,h,empty)
    if (im) {
      if (point) {
        const crop = cardDetailBounds(im.naturalWidth, im.naturalHeight, point)
        ctx.drawImage(im,crop.x,crop.y,crop.size,crop.size,x,y,w,h)
      } else {
        const d = cardContain(im.naturalWidth,im.naturalHeight,x,y,w,h)
        ctx.drawImage(im,d.x,d.y,d.width,d.height)
      }
    } else {
      rect(x+w/2-26,y+h/2-19,52,2,border)
      ctx.font = `19px ${sans}`; ctx.fillStyle = muted; ctx.textAlign = 'center'; ctx.textBaseline = 'top'
      ctx.fillText('未收录',x+w/2,y+h/2+3)
    }
    type(label,x,y+h+10,21,muted)
  }
  const left = 52, right = 1388
  rect(0,0,1440,1800,paper)
  rect(left,51,40,10,'#9c7655')
  type('ROLE STUDIO  /  CHARACTER SHEET',left+56,46,20,muted,true)
  const heading = (data.name.trim() || '未命名角色')
  type(heading,left,89,65,ink,true,serif,1040)
  type(`角色设定卡  /  V${data.version}`,1117,118,26,muted,true)
  section('01','身份肖像',left,183,534)
  section('02','定稿视角',620,183,768)
  frame(data.portrait,'身份参考',left,236,534,505)
  CARD_ANGLES.forEach(([key,label],i) => frame(data.angles[key],label,620+i*195,236,183,505))
  section('03','原图细节',left,815,815)
  section('04','配色参考',908,815,480)
  CARD_DETAILS.forEach((key,i) => {
    const detail = data.details[key]
    frame(detail?.image,key,left+i*202,870,182,182,detail?.point)
  })
  // Do not give a guessed camera angle to a master image.
  frame(data.master,'母版缩览',left+3*202,870,182,182)
  const colors = data.colors.filter(v => /^#[0-9a-f]{6}$/i.test(v)).slice(0,4)
  if (!colors.length) type('未填写',908,893,23,muted)
  colors.forEach((color,i) => {
    const x = 908+i*120
    rect(x,874,106,106,border); rect(x+1,875,104,104,color)
    type(color.toUpperCase(),x,993,18,muted)
  })
  const blocks = [['05','人物简介',data.description],['06','提示词备注',data.prompt]]
  if (data.makeup?.trim()) blocks.push(['07','妆容说明',data.makeup])
  let y = 1128
  // Reserve enough vertical room for multiline notes while keeping the canvas bounded for Android.
  const layout = blocks.map(([n,label,value]) => {
    ctx.font = `25px ${sans}`
    const parts = value.trim().split(/\r?\n/).filter(line => line.trim())
    const text = [...parts.slice(0,6), parts.slice(6).join(' ')].filter(Boolean).join('\n') || '未填写'
    return { n, label, lines: cardLines(text,right-left-8,s => ctx.measureText(s).width) }
  })
  const needed = y + layout.reduce((size,b) => size+85+b.lines.length*37,0)+85
  if (needed > canvas.height) {
    const snapshot = document.createElement('canvas')
    snapshot.width = canvas.width; snapshot.height = 1128
    snapshot.getContext('2d')?.drawImage(canvas,0,0)
    canvas.height = needed
    rect(0,0,canvas.width,needed,paper)
    ctx.drawImage(snapshot,0,0)
  }
  for (const b of layout) {
    section(b.n,b.label,left,y,right-left)
    b.lines.forEach((line,i) => type(line,left,y+58+i*37,25,muted))
    y+=85+b.lines.length*37
  }
  rect(left,canvas.height-61,right-left,1,border)
  type('既有素材排版 · 不补画未收录视角',left,canvas.height-46,19,muted)
  return canvas.toDataURL('image/png')
}
