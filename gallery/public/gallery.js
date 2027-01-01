import {planMasonry,newWorks,swipeAction} from './gallery-layout.js';

const $=s=>document.querySelector(s);
const gallery=$('#gallery'),preview=$('#preview'),stage=$('#previewStage');
const categories=['全部','人物','穿搭','角色设定','场景','其他','测试'];
let category='全部',page=0,epoch=0,loading=false,hasMore=false,works=[],cards=[];
let lastCount=0,lastWidth=0,layoutFrame=0,activeIndex=-1,opener=null,gesture=null;
const touchPointers=new Set();
const cardObserver=typeof ResizeObserver==='function'?new ResizeObserver(scheduleLayout):null;
// Absolute cards start at (0,0) while we measure them. Assigning every src
// before placement can defeat native lazy loading, so observe only after
// masonry positions are set. No downloads just to discover aspect ratios.
const imageObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
 for(const entry of entries){
  if(!entry.isIntersecting)continue;
  const img=entry.target;imageObserver.unobserve(img);img.src=img.dataset.source;
 }
},{rootMargin:'500px 0px'}):null;

function label(w){return w.kind==='test'?'接口测试样图 · 非正式作品':'AI 生成'}

// The listing does not expose image dimensions. Unknown lazy images reserve a
// 3:4 area; once a natural aspect ratio is known only vertical positions in
// that column change. Never reassign existing columns just because another
// page or image arrived. DOM order remains newest first for the viewer/keys.
function layout(){
 if(!cards.length){gallery.style.height='';lastCount=0;lastWidth=0;return}
 const width=gallery.clientWidth;
 if(!width)return;
 const css=getComputedStyle(gallery);
 const count=Number(css.getPropertyValue('--masonry-columns'))||2;
 const columnGap=parseFloat(css.getPropertyValue('--masonry-column-gap'))||0;
 const rowGap=parseFloat(css.getPropertyValue('--masonry-row-gap'))||0;
 const cardWidth=(width-(count-1)*columnGap)/count;
 const reset=lastCount!==count;
 for(const r of cards){
  r.el.style.width=cardWidth+'px';
  if(r.aspectRatio)r.btn.style.aspectRatio=r.aspectRatio;
 }
 const result=planMasonry(cards.map(r=>({height:r.el.getBoundingClientRect().height,column:reset?undefined:r.column})),count,rowGap);
 result.placements.forEach(({column,top},i)=>{
  const r=cards[i];r.column=column;
  r.el.style.left=(column*(cardWidth+columnGap))+'px';
  r.el.style.top=top+'px';
 });
 gallery.style.height=Math.ceil(result.height)+'px';
 lastCount=count;lastWidth=width;
}
function scheduleLayout(){
 if(layoutFrame)return;
 layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;layout()});
}
if(typeof ResizeObserver==='function'){
 new ResizeObserver(()=>{if(gallery.clientWidth!==lastWidth)scheduleLayout()}).observe(gallery);
}
addEventListener('resize',scheduleLayout);
if(document.fonts)document.fonts.ready.then(scheduleLayout);

function updatePreviewControls(){
 if(activeIndex<0)return;
 $('#detailPosition').textContent=(activeIndex+1)+' / '+works.length;
 const previous=$('#previous'),next=$('#next'),focused=document.activeElement;
 previous.disabled=activeIndex===0;
 next.disabled=activeIndex===works.length-1;
 // A control which just reached a list boundary becomes disabled. Keep focus
 // inside the modal so keyboard navigation remains usable after button clicks.
 if(focused===previous&&previous.disabled)(next.disabled?$('#close'):next).focus({preventScroll:true});
 if(focused===next&&next.disabled)(previous.disabled?$('#close'):previous).focus({preventScroll:true});
}
function show(index){
 const w=works[index];if(!w)return;
 activeIndex=index;
 $('#detailImage').src=w.imageUrl;
 $('#detailImage').alt=w.title;
 $('#detailTitle').textContent=w.title;
 $('#detailLabel').textContent=w.category+' · '+label(w);
 updatePreviewControls();
}
function openPreview(w,button){
 const index=works.findIndex(item=>item.id===w.id);if(index<0)return;
 opener=button;show(index);document.body.classList.add('preview-open');preview.showModal();
}
function navigate(delta){
 const next=activeIndex+delta;
 if(!preview.open||activeIndex<0||next<0||next>=works.length)return;
 show(next);
}
function card(w){
 const el=document.createElement('article');el.className='work';el.dataset.workId=w.id;
 const btn=document.createElement('button');btn.type='button';btn.setAttribute('aria-label','预览 '+w.title);
 const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.alt=w.title;
 const record={el,img,btn};
 img.addEventListener('load',()=>{
  // Apply the newly known ratio in the same animation frame as all card
  // positions, not before it (otherwise cards below can overlap briefly).
  if(img.naturalWidth&&img.naturalHeight)record.aspectRatio=img.naturalWidth+' / '+img.naturalHeight;
  scheduleLayout();
 });
 img.dataset.source=w.imageUrl;btn.append(img);btn.onclick=()=>openPreview(w,btn);
 // Image-only gallery. Accessible names remain on the preview button and image;
 // visible metadata is presented in the detail dialog only.
 el.append(btn);return record;
}
function clearCards(){
 for(const r of cards){cardObserver?.unobserve(r.el);imageObserver?.unobserve(r.img)}
 cards=[];works=[];gallery.replaceChildren();gallery.style.height='';lastCount=0;lastWidth=0;
}
function appendWorks(incoming){
 const fresh=newWorks(works,incoming);
 gallery.querySelector('.empty')?.remove();
 works.push(...fresh);
 const fragment=document.createDocumentFragment();
 for(const w of fresh){
  const r=card(w);cards.push(r);fragment.append(r.el);
 }
 gallery.append(fragment);
 const appended=cards.slice(cards.length-fresh.length);
 if(!cards.length){
  const empty=document.createElement('p');empty.className='empty';empty.textContent='作品尚未发布，敬请期待。';gallery.append(empty);
 }
 layout();
 for(const r of appended){
  cardObserver?.observe(r.el);
  if(imageObserver)imageObserver.observe(r.img);
  else r.img.src=r.img.dataset.source;
 }
 updatePreviewControls();
}
async function load(){
 if(loading)return;
 const own=epoch,target=page+1;
 loading=true;$('#more').disabled=true;$('#status').textContent='正在加载…';
 try{
  const query=new URLSearchParams({page:String(target)});
  if(category!=='全部')query.set('category',category);
  const r=await fetch('/api/works?'+query,{cache:'no-store'});
  if(!r.ok)throw Error();
  const data=await r.json();
  if(own!==epoch)return;
  if(!Array.isArray(data.works)||typeof data.hasMore!=='boolean')throw Error();
  appendWorks(data.works);
  // Commit a page only after a successful response. Retrying a failed page
  // never skips it; duplicate IDs from shifting offsets are ignored.
  page=target;hasMore=data.hasMore;
  $('#status').textContent='';$('#more').hidden=!hasMore;
 }catch{
  if(own===epoch)$('#status').textContent=page?'暂时无法加载，请点击查看更多重试。':'暂时无法加载，请刷新页面。';
 }finally{
  if(own===epoch){loading=false;$('#more').disabled=false}
 }
}
for(const c of categories){
 const b=document.createElement('button');b.textContent=c;b.setAttribute('aria-pressed',String(c===category));
 b.onclick=()=>{
  if(c===category&&(page||loading))return;
  category=c;page=0;epoch++;loading=false;hasMore=false;
  if(preview.open)preview.close();
  for(const v of $('#filters').children)v.setAttribute('aria-pressed',String(v===b));
  clearCards();$('#more').hidden=true;load();
 };
 $('#filters').append(b);
}
$('#more').onclick=()=>{if(hasMore)load()};
$('#close').onclick=()=>preview.close();
$('#previous').onclick=()=>navigate(-1);
$('#next').onclick=()=>navigate(1);
document.addEventListener('keydown',event=>{
 if(!preview.open||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
 if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
  event.preventDefault();navigate(event.key==='ArrowLeft'?-1:1);
 }
});
preview.addEventListener('close',()=>{
 $('#detailImage').removeAttribute('src');activeIndex=-1;gesture=null;touchPointers.clear();
 document.body.classList.remove('preview-open');opener?.focus({preventScroll:true});opener=null;
});

// Scope touch gestures to the image surface, not the close and navigation
// buttons. A second finger, cancellation, or pinch-zoom invalidates the swipe.
preview.addEventListener('pointerdown',event=>{
 if(event.pointerType!=='touch')return;
 touchPointers.add(event.pointerId);
 if(touchPointers.size>1)gesture=null;
},true);
stage.addEventListener('pointerdown',event=>{
 if(event.pointerType!=='touch'||!event.isPrimary||touchPointers.size!==1)return;
 if((window.visualViewport?.scale||1)>1.05)return;
 gesture={id:event.pointerId,x:event.clientX,y:event.clientY};
});
preview.addEventListener('pointercancel',event=>{
 touchPointers.delete(event.pointerId);gesture=null;
});
preview.addEventListener('pointerup',event=>{
 if(event.pointerType!=='touch')return;
 touchPointers.delete(event.pointerId);
 if(gesture?.id!==event.pointerId)return;
 const start=gesture;gesture=null;
 if(touchPointers.size||(window.visualViewport?.scale||1)>1.05)return;
 const action=swipeAction(event.clientX-start.x,event.clientY-start.y);
 if(action==='next')navigate(1);
 else if(action==='previous')navigate(-1);
 else if(action==='close')preview.close();
});
load();
