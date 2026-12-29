import { acceptedCharacterView, characterViewTarget, characterViewsKey, type CharacterViews } from './androidCharacterViews'
import type { CharacterAsset, CharacterVersion, StoredImage } from './androidFixedCharacter'
import type { Studio3Output } from './androidStudio3'

export type CharacterLayoutSources = { front: StoredImage; left: StoredImage; rear: StoredImage; identity: StoredImage }
export function confirmedLayoutSources(asset: CharacterAsset, version: CharacterVersion, views: CharacterViews): CharacterLayoutSources {
  if (characterViewsKey(views.target)!==characterViewsKey(characterViewTarget(asset,version))) throw Error('视角资料与当前母版版本不匹配')
  const left=acceptedCharacterView(views.left),rear=acceptedCharacterView(views.rear)
  if(!left||!rear)throw Error('请先确认左侧面与背面定稿，再进行本地排版')
  return {front:version.master,left:left.image,rear:rear.image,identity:version.identity}
}
type Dimensions={width:number;height:number}
type Frame={x:number;y:number;width:number;height:number}
export function equalHeightLayout(sizes: Dimensions[], paneWidth:number, maxHeight:number, x=0,y=0):Frame[] {
  if(sizes.length!==3||paneWidth<=0||maxHeight<=0||sizes.some(s=>!Number.isFinite(s.width)||!Number.isFinite(s.height)||s.width<=0||s.height<=0))throw Error('不能排版无效视角图片')
  const height=Math.min(maxHeight,...sizes.map(s=>paneWidth*s.height/s.width))
  return sizes.map((s,i)=>{const width=height*s.width/s.height;return {x:x+i*paneWidth+(paneWidth-width)/2,y:y+maxHeight-height,width,height}})
}
// A standalone turnaround has no fixed header/footer. Fit the widest
// view into its third, then size the canvas to the common image height.
export function turnaroundCanvasLayout(sizes: Dimensions[]) {
  const width=1536, paneWidth=width/3
  const fitted=equalHeightLayout(sizes,paneWidth,1024)
  const height=Math.floor(fitted[0].height)
  if(height<1)throw Error('视角图片比例过宽，无法排版')
  return {width,height,frames:equalHeightLayout(sizes,paneWidth,height)}
}
async function decode(url:string) {
  if(!/^data:image\/(png|jpeg);base64,/i.test(url))throw Error('只能排版本机已保存的有效 PNG/JPEG')
  const image=new Image();image.src=url;await image.decode()
  if(!image.naturalWidth||!image.naturalHeight)throw Error('无法解码定稿图片')
  return image
}
/** Compose confirmed images deterministically: no model call, no crop/stretch/redraw. */
export async function renderCharacterLayout(sources:CharacterLayoutSources,kind:Studio3Output,read:(image:StoredImage)=>Promise<string>) {
  const [front,left,rear,identity]=await Promise.all([sources.front,sources.left,sources.rear,...(kind==='character_card'?[sources.identity]:[])].map(async image=>decode(await read(image))))
  const views=[front,left,rear]
  const sizes=views.map(image=>({width:image.naturalWidth,height:image.naturalHeight}))
  const card=kind==='character_card'
  const layout=card?{width:1536,height:1024,frames:equalHeightLayout(sizes,Math.floor((1536-424-24)/3),800,424,96)}:turnaroundCanvasLayout(sizes)
  const canvas=document.createElement('canvas');canvas.width=layout.width;canvas.height=layout.height
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('当前设备无法本地排版')
  ctx.fillStyle='#edecea';ctx.fillRect(0,0,canvas.width,canvas.height)
  const {frames}=layout
  for(let i=0;i<3;i++){const f=frames[i];ctx.drawImage(views[i],f.x,f.y,f.width,f.height)}
  if(card&&identity){
    ctx.fillStyle='#fff';ctx.fillRect(16,16,392,992)
    const scale=Math.min(360/identity.naturalWidth,820/identity.naturalHeight)
    const w=scale*identity.naturalWidth,h=scale*identity.naturalHeight
    ctx.drawImage(identity,32+(360-w)/2,120+(820-h)/2,w,h)
    ctx.fillStyle='#333';ctx.font='bold 28px sans-serif';ctx.fillText('角色设定卡 · 本地排版',36,55)
    ctx.font='21px sans-serif';ctx.fillText('身份参考',36,91)
    const labels=['正面 0°','左侧面 90°','背面 180°']
    for(let i=0;i<3;i++)ctx.fillText(labels[i],424+i*Math.floor((1536-424-24)/3)+16,935)
    ctx.font='18px sans-serif';ctx.fillText('已验收三视角 · 原图等比排版 · 未生成额外视角或细节',440,985)
  }
  const data=canvas.toDataURL('image/png')
  if(!data.startsWith('data:image/png;base64,')||data.length>Math.ceil(16*1024*1024/3)*4+22)throw Error('本地排版超出图片保存限制')
  return data
}
