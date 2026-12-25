export type FrameAtlasImage = { src: string; thumb: string }
export type FrameAtlasItem = { id: string; name: string; en: string; category: string; keys: string[]; colors: string[]; note: string;
  caption: string; style: string; scenes: string[]; video: string; negative: string; images: FrameAtlasImage[] }
export type FrameAtlasCatalog = { installed: true; revision: string; items: FrameAtlasItem[] }
export type FrameAtlasStatus = FrameAtlasCatalog | { installed: false }
export interface FrameAtlasBridge {
  frameAtlasStatus(): Promise<FrameAtlasStatus>
  pickFrameAtlasZip(): Promise<FrameAtlasCatalog | { cancelled: true }>
  readFrameAtlasImage(input: {revision: string; path: string; offset: number}): Promise<{data: string; mime: string; nextOffset: number | null}>
  clearFrameAtlas(): Promise<void>
}
const CHUNK = 192 * 1024, MAX = 6 * 1024 * 1024

export async function readFrameAtlasImage(bridge: FrameAtlasBridge, revision: string, path: string) {
  const chunks: string[] = []
  let format = ''
  for (let offset = 0; offset < MAX;) {
    const part = await bridge.readFrameAtlasImage({revision,path,offset})
    if (!/^image\/(?:png|jpeg|webp)$/.test(part.mime) || (format && format !== part.mime) ||
      !part.data || part.data.length > Math.ceil(Math.min(CHUNK, MAX-offset)/3)*4 ||
      part.data.length % 4 !== 0 || !/^[a-z0-9+/]+={0,2}$/i.test(part.data)) throw Error('无效的图鉴图片')
    format = part.mime
    chunks.push(part.data)
    if (part.nextOffset === null) return 'data:' + format + ';base64,' + chunks.join('')
    if (part.nextOffset !== offset + CHUNK || part.data.length !== CHUNK / 3 * 4 || part.data.endsWith('='))
      throw Error('图鉴图片分段异常')
    offset = part.nextOffset
  }
  throw Error('图鉴图片超过大小限制')
}

export function filterFrameAtlas(items: readonly FrameAtlasItem[], category: string, query: string) {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(item => (category === '全部' || item.category === category) &&
    tokens.every(token => [item.name,item.en,item.category,item.note,item.style,...item.keys].join(' ').toLowerCase().includes(token)))
}

export function frameAtlasPrompt(item: FrameAtlasItem, kind: 'style'|'scene'|'video'|'negative', index = 0) {
  if (kind === 'scene') return item.scenes[index] ?? ''
  return item[kind]
}
