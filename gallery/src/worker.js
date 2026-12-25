const MAX_IMAGE=2*1024*1024, MAX_TOTAL=1024*1024*1024, MAX_ITEMS=1000, MAX_DAY=50, MAX_READS=20000, MAX_WRITES=200;
const encoder=new TextEncoder();
const safeId=/^[a-zA-Z0-9_-]{16,80}$/;
const categories=['人物','穿搭','角色设定','场景','其他','测试'];
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
function fail(status,message){throw new HttpError(status,message)}
function json(data,status=200){
 return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'}});
}
async function digest(bytes){return new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))}
function hex(bytes){return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')}
async function admin(request,env){
 const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43,128})$/)?.[1];
 if(!env.PUBLISH_TOKEN || !/^[A-Za-z0-9_-]{43,128}$/.test(env.PUBLISH_TOKEN)) fail(503,'管理发布凭证未配置');
 if(!token) fail(401,'需要发布凭证');
 const a=await digest(encoder.encode(token)),b=await digest(encoder.encode(env.PUBLISH_TOKEN));let delta=0;
 for(let i=0;i<a.length;i++)delta|=a[i]^b[i];if(delta)fail(401,'需要有效发布凭证');
}
function titleCat(title,category){
 if(typeof title!=='string'||!(title=title.trim())||title.length>80||/[\u0000-\u001f\u007f]/.test(title))fail(400,'标题须为1到80字符');
 if(!categories.includes(category))fail(400,'分类不支持');
 return {title,category};
}
function detect(b){
 if(b.length>=12&&b[0]===255&&b[1]===216&&b[2]===255&&b.at(-2)===255&&b.at(-1)===217)return 'image/jpeg';
 if(b.length>=12&&b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10)return 'image/png';
 if(b.length>=16&&String.fromCharCode(...b.subarray(0,4))==='RIFF'&&String.fromCharCode(...b.subarray(8,12))==='WEBP'&&new DataView(b.buffer,b.byteOffset).getUint32(4,true)===b.length-8)return 'image/webp';
 fail(415,'仅支持 JPEG、PNG 或 WebP 图像');
}
async function readLimited(request,max){
 const len=request.headers.get('content-length');
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>max))fail(413,'文件过大');
 if(!request.body)fail(400,'请求为空');
 const reader=request.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel();fail(413,'文件过大')}chunks.push(value)}}finally{reader.releaseLock()}
 const result=new Uint8Array(total);let offset=0;for(const c of chunks){result.set(c,offset);offset+=c.length}return result;
}
const current=(env,id)=>env.DB.prepare('SELECT * FROM works WHERE id=?').bind(id).first();
const summary=r=>({id:r.id,title:r.title,category:r.category,kind:r.kind,status:r.state,createdAt:r.created_at,updatedAt:r.updated_at,imageUrl:r.state==='published'?'/api/works/'+r.id+'/image':null});
// Reserve an operation before contacting metered R2. A failed attempt still consumes budget.
async function reserveOperation(env,kind){
 const day=new Date().toISOString().slice(0,10);
 const field=kind==='read'?'image_reads':'object_writes', max=kind==='read'?MAX_READS:MAX_WRITES;
 const r=await env.DB.prepare(`INSERT INTO gallery_daily_budget(day,${field}) VALUES(?,1)
  ON CONFLICT(day) DO UPDATE SET ${field}=${field}+1 WHERE ${field}<?`).bind(day,max).run();
 if(!r.meta.changes)fail(429,'今日作品展资源额度已用完，请明日再试');
}
async function adminList(url,env){
 const page=Number(url.searchParams.get('page')||'1');if(!Number.isInteger(page)||page<1||page>100)fail(400,'无效页码');
 const {results}=await env.DB.prepare("SELECT * FROM works WHERE state!='withdrawn' ORDER BY created_at DESC,id DESC LIMIT 25 OFFSET ?").bind((page-1)*24).all();
 return json({works:results.slice(0,24).map(summary),hasMore:results.length>24,page});
}
async function usage(env){
 const day=new Date().toISOString().slice(0,10);
 const usage=await env.DB.prepare("SELECT COALESCE(SUM(size),0) AS reservedBytes, SUM(CASE WHEN state='published' THEN 1 ELSE 0 END) AS published FROM works").first();
 const count=await env.DB.prepare("SELECT COUNT(*) AS newToday FROM works WHERE created_at>=?").bind(day).first();
 const ops=await env.DB.prepare("SELECT image_reads,object_writes FROM gallery_daily_budget WHERE day=?").bind(day).first();
 return json({reservedBytes:usage.reservedBytes,published:usage.published||0,newToday:count.newToday,readToday:ops?.image_reads||0,writeToday:ops?.object_writes||0,maxBytes:MAX_TOTAL,maxItems:MAX_ITEMS,maxNewToday:MAX_DAY,maxReadsToday:MAX_READS,maxWritesToday:MAX_WRITES});
}
async function put(req,env,id){
 const c=req.headers.get('content-type')||'';
 if(!c.startsWith('multipart/form-data;'))fail(415,'使用 multipart/form-data');
 const bytes=await readLimited(req,MAX_IMAGE+16*1024);
 let f;try{f=await new Response(bytes,{headers:{'content-type':c}}).formData()}catch{fail(400,'上传表单无效')}
 const file=f.get('image');if(!(file instanceof File)||!file.size||file.size>MAX_IMAGE)fail(413,'图片最大2 MiB');
 const {title,category}=titleCat(f.get('title'),f.get('category'));
 const kind=f.get('kind');if(kind!=='ai'&&kind!=='test')fail(400,'必须声明AI生成或测试图');
 if((category==='测试')!==(kind==='test'))fail(400,'测试图片须使用测试分类');
 const data=new Uint8Array(await file.arrayBuffer()),mime=detect(data);if(file.type!==mime)fail(415,'图片类型不匹配');
 const hash=hex(await digest(data)),key='works/'+id+'/'+hash,now=new Date().toISOString(),day=now.slice(0,10);
 // Reserve once with the quotas checked in a single SQLite statement. Pending entries are never public.
 let r=await current(env,id);
 if(!r){
  await env.DB.prepare(`INSERT OR IGNORE INTO works(id,content_hash,object_key,title,category,size,mime,kind,state,created_at,updated_at)
  SELECT ?,?,?,?,?,?,?,?,'pending',?,?
  WHERE (SELECT COUNT(*) FROM works WHERE state!='withdrawn') < ?
    AND (SELECT COALESCE(SUM(size),0) FROM works)+? <= ?
    AND (SELECT COUNT(*) FROM works WHERE created_at>=?) < ?`)
   .bind(id,hash,key,title,category,file.size,mime,kind,now,now,MAX_ITEMS,file.size,MAX_TOTAL,day,MAX_DAY).run();
  r=await current(env,id);if(!r)fail(429,'作品数量、容量或今日上传额度已达上限');
 }
 if(r.state==='withdrawn')fail(409,'作品已撤下；重新发布请使用新ID');
 if(r.content_hash!==hash||r.kind!==kind)fail(409,'同一作品ID不能覆盖为不同图片');
 if(r.state==='published')return json(summary(r));
 await reserveOperation(env,'write');
 await env.IMAGES.put(r.object_key,data,{httpMetadata:{contentType:r.mime,cacheControl:'no-store'}});
 await env.DB.prepare("UPDATE works SET state='published',updated_at=? WHERE id=? AND state='pending'").bind(now,id).run();
 r=await current(env,id);
 if(r.state!=='published'){await env.IMAGES.delete(r.object_key);fail(409,'上传期间作品已撤下')}
 return json(summary(r),201);
}
async function patch(req,env,id){
 let obj;try{obj=JSON.parse(new TextDecoder().decode(await readLimited(req,4096)))}catch(e){if(e instanceof HttpError)throw e;fail(400,'数据格式无效')}
 const r=await current(env,id);if(!r||r.state!=='published')fail(404,'作品不存在或未发布');
 const {title,category}=titleCat(obj?.title??r.title,obj?.category??r.category);
 if((category==='测试')!==(r.kind==='test'))fail(400,'测试分类与图像声明不匹配');
 await env.DB.prepare("UPDATE works SET title=?,category=?,updated_at=? WHERE id=? AND state='published'").bind(title,category,new Date().toISOString(),id).run();
 return json(summary(await current(env,id)));
}
async function withdraw(env,id){
 const r=await current(env,id);if(!r)fail(404,'作品不存在');
 await env.DB.prepare("UPDATE works SET state='withdrawn',updated_at=? WHERE id=?").bind(new Date().toISOString(),id).run();
 // Public access is already closed before object deletion. A failed deletion may be retried.
 await env.IMAGES.delete(r.object_key);
 return json(summary(await current(env,id)));
}
async function list(url,env){
 const cat=url.searchParams.get('category');if(cat&&!categories.includes(cat))fail(400,'无效分类');
 const p=Number(url.searchParams.get('page')||'1');if(!Number.isInteger(p)||p<1||p>100)fail(400,'无效页码');
 const sql="SELECT id,title,category,kind,state,created_at,updated_at FROM works WHERE state='published'"+(cat?' AND category=?':'')+' ORDER BY created_at DESC,id DESC LIMIT 25 OFFSET ?';
 const q=env.DB.prepare(sql);const {results}=await (cat?q.bind(cat,(p-1)*24):q.bind((p-1)*24)).all();
 return json({works:results.slice(0,24).map(summary),hasMore:results.length>24,page:p});
}
async function image(env,id){
 const r=await current(env,id);if(!r||r.state!=='published')fail(404,'作品已下架或不存在');
 await reserveOperation(env,'read');
 const o=await env.IMAGES.get(r.object_key);if(!o)fail(404,'图片不存在');
 // Recheck publication after reading the object to avoid stale access after withdrawal.
 if((await current(env,id))?.state!=='published')fail(404,'作品已下架');
 return new Response(o.body,{headers:{'content-type':r.mime,'cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox",'referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'}});
}
export default {async fetch(req,env){
 const url=new URL(req.url),path=url.pathname,m=req.method;
 try{
  if(path==='/api/works'&&m==='GET')return await list(url,env);
  const pub=path.match(/^\/api\/works\/([^/]+)\/image$/);
  if(pub&&m==='GET'&&safeId.test(pub[1]))return await image(env,pub[1]);
  if(path.startsWith('/api/admin/')){
   await admin(req,env);
   if(path==='/api/admin/works'&&m==='GET')return await adminList(url,env);
   if(path==='/api/admin/usage'&&m==='GET')return await usage(env);
   const match=path.match(/^\/api\/admin\/works\/([^/]+)$/);
   if(!match||!safeId.test(match[1]))fail(404,'未知接口');
   const id=match[1];
   if(m==='PUT')return await put(req,env,id);
   if(m==='PATCH'||m==='POST')return await patch(req,env,id);
   if(m==='DELETE')return await withdraw(env,id);
   if(m==='GET'){const r=await current(env,id);if(!r)fail(404,'作品不存在');return json(summary(r))}
   fail(405,'请求方法不支持');
  }
  if(path.startsWith('/api/'))fail(404,'未知接口');
  return env.ASSETS.fetch(req);
 }catch(e){if(e instanceof HttpError)return json({error:e.message},e.status);return json({error:'暂时无法完成请求，请重试'},503)}
}};
