// Optional local Chromium integration test. All server responses and pictures
// are synthetic; there is no Cloudflare request, token, or personal image.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const publicDir=join(dirname(fileURLToPath(import.meta.url)),'../public');
const types={'/':'text/html','/style.css':'text/css','/gallery.js':'text/javascript','/gallery-layout.js':'text/javascript'};
const publicFiles={'/':'index.html','/style.css':'style.css','/gallery.js':'gallery.js','/gallery-layout.js':'gallery-layout.js'};
const headers={'Content-Security-Policy':"default-src 'self'; img-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",'Cache-Control':'no-store'};
const id=n=>String(n).padStart(2,'0');
const work=n=>({id:id(n),title:'合成作品 '+id(n),category:n%2?'人物':'场景',kind:'ai',imageUrl:'/api/works/'+id(n)+'/image'});
const original=Array.from({length:24},(_,i)=>work(i+1));
const older=[work(24),...Array.from({length:23},(_,i)=>work(i+25))];
const oldest=[work(47),...Array.from({length:23},(_,i)=>work(i+48))];
let listCalls=[],imageCalls=[],failSecond=false;
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/works'){
  const page=Number(url.searchParams.get('page')),category=url.searchParams.get('category');
  listCalls.push({page,category});
  if(!category&&page===2&&failSecond){failSecond=false;res.writeHead(503).end();return}
  if(category==='穿搭')await new Promise(resolve=>setTimeout(resolve,300));
  const data=category?{works:category==='穿搭'?[work(2),work(4)]:[work(1),work(3),work(5)],hasMore:false}:page===1?{works:original,hasMore:true}:page===2?{works:older,hasMore:true}:{works:oldest,hasMore:false};
  res.writeHead(200,{'Content-Type':'application/json',...headers}).end(JSON.stringify(data));return;
 }
 const m=/^\/api\/works\/(\d+)\/image$/.exec(url.pathname);
 if(m){
  imageCalls.push(m[1]);
  const n=Number(m[1]),height=[650,1100,1450,850,1300,1000][n%6];
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="800" height="'+height+'"><rect width="800" height="'+height+'" fill="#b9c6bb"/><text x="400" y="100" font-size="50" text-anchor="middle">'+m[1]+'</text></svg>';
  res.writeHead(200,{'Content-Type':'image/svg+xml',...headers}).end(svg);return;
 }
 if(publicFiles[url.pathname]){
  res.writeHead(200,{'Content-Type':types[url.pathname],...headers}).end(await readFile(join(publicDir,publicFiles[url.pathname])));return;
 }
 res.writeHead(404).end();
});
const readyPage=async(p,total)=>p.waitForFunction(total=>document.querySelectorAll('.work').length===total&&document.querySelector('#status').textContent==='',total,{timeout:15000});
const settle=async(p)=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
async function positions(p){
 return p.evaluate(()=>[...document.querySelectorAll('.work')].map(el=>{
  const r=el.getBoundingClientRect();return{id:el.dataset.workId,x:r.x,y:r.y,w:r.width,h:r.height};
 }));
}
function checkColumns(cards,count){
 const byColumn=new Map();
 for(const c of cards){
  const key=Math.round(c.x);if(!byColumn.has(key))byColumn.set(key,[]);
  byColumn.get(key).push(c);
 }
 assert.equal(byColumn.size,count);
 for(const column of byColumn.values()){
  for(let i=1;i<column.length;i++)assert.ok(column[i].y>=column[i-1].y+column[i-1].h-1,'cards in same column must not overlap');
 }
}
async function viewer(p,index){
 await p.locator('.work button').nth(index).click();
 await p.waitForFunction(()=>document.querySelector('dialog').open&&document.querySelector('#detailImage').naturalWidth>0&&document.querySelector('#detailImage').complete);
 assert.equal(await p.locator('#detailTitle').textContent(),'合成作品 '+id(index+1));
 assert.equal(await p.locator('#detailLabel').textContent(),((index+1)%2?'人物':'场景')+' · AI 生成');
 assert.ok(await p.evaluate(()=>document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth));
}
async function swipe(p,client,dx,dy,{cancel=false,multi=false}={}){
 const r=await p.locator('#previewStage').boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
 const send=(type,points)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:points});
 await send('touchStart',[{x,y,id:1}]);
 if(multi)await send('touchStart',[{x,y,id:1},{x:x+25,y:y+25,id:2}]);
 for(let i=1;i<=4;i++){
  const point={x:x+dx*i/4,y:y+dy*i/4,id:1};
  await send('touchMove',multi?[point,{x:x+25+dx*i/4,y:y+25+dy*i/4,id:2}]:[point]);
 }
 await send(cancel?'touchCancel':'touchEnd',[]);
 await settle(p);
}
let browser;
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port+'/';
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 for(const [width,height,count] of [[390,844,2],[768,1024,2],[1440,900,3]]){
  listCalls=[];imageCalls=[];failSecond=true;
  const ctx=await browser.newContext({viewport:{width,height},isMobile:width===390,hasTouch:width===390,deviceScaleFactor:1});
  const p=await ctx.newPage(),cspErrors=[];
  p.on('console',m=>{if(/violates the following Content Security Policy/.test(m.text()))cspErrors.push(m.text())});
  await p.goto(url);await readyPage(p,24);
  await p.waitForFunction(()=>document.querySelector('.work img').naturalWidth>0);
  await settle(p);
  assert.equal(await p.evaluate(()=>document.querySelector('#gallery').clientWidth<window.innerWidth),true);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  let before=await positions(p);checkColumns(before,count);
  assert.equal(await p.locator('.work h2,.work p').count(),0,'metadata must not occupy the image-only gallery');
  assert.equal(await p.locator('.work').first().innerText(),'');
  assert.equal(await p.locator('.work button').first().getAttribute('aria-label'),'预览 合成作品 01');
  assert.ok(await p.locator('.work').first().evaluate(e=>Math.abs(e.getBoundingClientRect().height-e.querySelector('button').getBoundingClientRect().height)<1));
  const columnsBefore=before.map(c=>c.x);
  assert.deepEqual(before.map(x=>x.id),original.map(x=>x.id));
  if(width===390)assert.ok(new Set(imageCalls).size<24,'native lazy loading should not eagerly read all 24 images');
  assert.deepEqual(listCalls,[{page:1,category:null}]);
  await p.getByRole('button',{name:'全部',exact:true}).click();assert.equal(listCalls.length,1);
  // Real swipe/keyboard on the normal preview entry, with no list request.
  await viewer(p,0);
  assert.equal(await p.locator('#previous').isDisabled(),true);
  const client=width===390?await ctx.newCDPSession(p):null;
  if(client){
   await swipe(p,client,-25,5);assert.equal(await p.locator('#detailPosition').textContent(),'1 / 24');
   await swipe(p,client,-100,5);assert.equal(await p.locator('#detailPosition').textContent(),'2 / 24');assert.equal(await p.locator('#detailTitle').textContent(),'合成作品 02');assert.equal(await p.locator('#detailLabel').textContent(),'场景 · AI 生成');
   await swipe(p,client,100,-6);assert.equal(await p.locator('#detailPosition').textContent(),'1 / 24');
   await swipe(p,client,100,0);assert.equal(await p.locator('#detailPosition').textContent(),'1 / 24');
   await swipe(p,client,65,70);assert.equal(await p.locator('#detailPosition').textContent(),'1 / 24');
   await swipe(p,client,-100,105,{cancel:true});assert.equal(await p.locator('#detailPosition').textContent(),'1 / 24');
   await swipe(p,client,5,105);assert.equal(await p.locator('dialog').evaluate(d=>d.open),false);
  }else{
   await p.locator('#next').click();assert.equal(await p.locator('#detailPosition').textContent(),'2 / 24');assert.equal(await p.locator('#detailTitle').textContent(),'合成作品 02');assert.equal(await p.locator('#detailLabel').textContent(),'场景 · AI 生成');
   await p.locator('#previous').click();assert.equal(await p.locator('#detailPosition').textContent(),'1 / 24');
   await p.keyboard.press('ArrowRight');assert.equal(await p.locator('#detailPosition').textContent(),'2 / 24');assert.equal(await p.locator('#detailTitle').textContent(),'合成作品 02');assert.equal(await p.locator('#detailLabel').textContent(),'场景 · AI 生成');
   await p.keyboard.press('ArrowLeft');assert.equal(await p.locator('#detailPosition').textContent(),'1 / 24');
   await p.keyboard.press('Escape');assert.equal(await p.locator('dialog').evaluate(d=>d.open),false);
  }
  assert.equal(listCalls.length,1);
  // A failed load retries the same page, then appends into both/all columns.
  await p.locator('#more').click();
  await p.waitForFunction(()=>document.querySelector('#status').textContent.includes('重试'));
  assert.equal((await positions(p)).length,24);
  await p.locator('#more').click();await readyPage(p,47);await settle(p);
  const after=await positions(p);checkColumns(after,count);
  assert.deepEqual(after.slice(0,24).map(c=>c.x),columnsBefore);
  assert.equal(new Set(after.slice(24).map(c=>Math.round(c.x))).size,count);
  assert.deepEqual(after.map(c=>c.id),Array.from({length:47},(_,i)=>id(i+1)));
  assert.equal(await p.locator('.work h2,.work p').count(),0,'appended items remain image-only');
  assert.deepEqual(listCalls,[{page:1,category:null},{page:2,category:null},{page:2,category:null}]);
  // A second successful append must again fill all columns without moving
  // any of the existing 47 cards across columns.
  await p.locator('#more').click();await readyPage(p,70);await settle(p);
  const final=await positions(p);checkColumns(final,count);
  assert.deepEqual(final.slice(0,47).map(c=>c.x),after.map(c=>c.x));
  assert.equal(new Set(final.slice(47).map(c=>Math.round(c.x))).size,count);
  assert.deepEqual(final.map(c=>c.id),Array.from({length:70},(_,i)=>id(i+1)));
  assert.deepEqual(listCalls.at(-1),{page:3,category:null});
  assert.equal(await p.locator('#more').isVisible(),false);
  await viewer(p,69);
  assert.equal(await p.locator('#next').isDisabled(),true);
  if(client){
   await swipe(p,client,-100,5);assert.equal(await p.locator('#detailPosition').textContent(),'70 / 70');
   await swipe(p,client,100,0,{multi:true});assert.equal(await p.locator('#detailPosition').textContent(),'70 / 70');
   await p.locator('#close').click();
  }else{
   await p.keyboard.press('ArrowRight');assert.equal(await p.locator('#detailPosition').textContent(),'70 / 70');
   await p.keyboard.press('Escape');
  }
  assert.equal(listCalls.length,4,'preview should not read another list page');
  // A stale response to a previous category must not replace the new list.
  await p.getByRole('button',{name:'穿搭',exact:true}).click();
  await p.getByRole('button',{name:'人物',exact:true}).click();await readyPage(p,3);
  await p.waitForTimeout(350);
  assert.deepEqual((await positions(p)).map(c=>c.id),['01','03','05']);
  assert.deepEqual(listCalls.at(-1),{page:1,category:'人物'});
  assert.equal(cspErrors.length,0,cspErrors.join('\n'));
  console.log('PASS '+width+'×'+height+' '+count+' columns, repeated append/retry/dedupe, chronological viewer, category reset and stale response and '+(client?'touch gestures':'keyboard'));
  await ctx.close();
 }
}finally{
 if(browser)await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
