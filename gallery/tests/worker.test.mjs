import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import pages from '../pages/worker.js';
const token=randomBytes(32).toString('base64url');
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:'src/worker.js',compatibilityDate:'2026-12-07',bindings:{PUBLISH_TOKEN:token},d1Databases:['DB'],r2Buckets:['IMAGES']}));
const db=await mf.getD1Database('DB'); const bucket=await mf.getR2Bucket('IMAGES');
for(const sql of (await readFile('schema.sql','utf8')).split(';').map(x=>x.trim()).filter(Boolean)) await db.prepare(sql).run();
const id='00000000000000000000000000000001',another='00000000000000000000000000000002',third='00000000000000000000000000000003';
const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWVsAAAAASUVORK5CYII=','base64');
const headers={authorization:'Bearer '+token};
// Exercise the same Pages forwarding surface as production, backed by real local workerd/R2/D1.
const viaPages=async(url,init)=>{
 const request=new Request(url,init);
 return pages.fetch(request,{GALLERY:{fetch:async r=>mf.dispatchFetch(r.url,{method:r.method,headers:Object.fromEntries(r.headers),...(r.body?{body:await r.arrayBuffer()}: {})})},ASSETS:{fetch:async()=>new Response('ROLE STUDIO')}});
};
const admin=async(id,method='GET',body,auth=headers)=>{
 const req=new Request('http://gallery.test/api/admin/works/'+id,{method,body,headers:auth});
 return viaPages(req.url,{method,headers:Object.fromEntries(req.headers),...(body!==undefined?{body:await req.arrayBuffer()}:{})});
};
const list=()=>viaPages('http://gallery.test/api/works');
const img=id=>viaPages('http://gallery.test/api/works/'+id+'/image');
const form=(image=data,mime='image/png',title='测试作品',category='测试',kind='test')=>{const f=new FormData();f.set('image',new File([image],'test.png',{type:mime}));f.set('title',title);f.set('category',category);f.set('kind',kind);return f};
test('Pages forwarding with real local workerd: publish, validate, idempotency, visibility, metadata, conflict, withdrawal',async()=>{
 try{
 assert.equal((await viaPages('http://gallery.test/')).status,200);assert.equal((await list()).status,200);assert.equal((await (await list()).json()).works.length,0);
 assert.equal((await admin(id,'PUT',form(),{})).status,401);assert.equal((await admin(id,'PUT',form(),{authorization:'Bearer '+'a'.repeat(43)})).status,401);
 assert.equal((await admin(id,'PUT',form(Buffer.from('HTML'), 'image/png'))).status,415);
 assert.equal((await admin(id,'PUT',form(data,'image/png','测试','人物'))).status,400);
 assert.equal((await admin(id,'PUT',form(Buffer.alloc(2*1024*1024+1)))).status,413);
 assert.equal((await admin(id,'PUT',form())).status,201);
 assert.equal((await admin(id,'PUT',form())).status,200);
 assert.equal((await (await list()).json()).works.length,1);assert.equal((await bucket.list()).objects.length,1);
 const usage=await viaPages('http://gallery.test/api/admin/usage',{headers});assert.equal(usage.status,200);assert.equal((await usage.json()).writeToday,1);
 const own=await viaPages('http://gallery.test/api/admin/works',{headers});assert.equal(own.status,200);assert.equal((await own.json()).works.length,1);
 const r=await img(id);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(Buffer.from(await r.arrayBuffer()),data);
 await db.prepare("UPDATE gallery_daily_budget SET image_reads=20000").run();assert.equal((await img(id)).status,429);
 await db.prepare("UPDATE gallery_daily_budget SET image_reads=1").run();
 const different=Buffer.concat([data,Buffer.from([1])]);assert.equal((await admin(id,'PUT',form(different))).status,409);
 assert.equal((await admin(id,'PATCH',JSON.stringify({title:'已修改'}),{...headers,'content-type':'application/json'})).status,200);
 assert.equal((await (await list()).json()).works[0].title,'已修改');
 assert.equal((await admin(id,'DELETE',undefined,{})).status,401);
 assert.equal((await admin(id,'DELETE')).status,200);assert.equal((await img(id)).status,404);assert.equal((await (await list()).json()).works.length,0);assert.equal((await bucket.list()).objects.length,0);
 assert.equal((await admin(id,'DELETE')).status,200);assert.equal((await admin(id,'PUT',form())).status,409);
 // A failed/pending write is not publicly visible; quota applies before storage.
 await db.prepare("INSERT INTO works VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(another,'hash','pending/key','待完成','测试',100,'image/png','test','pending',new Date().toISOString(),new Date().toISOString()).run();
 assert.equal((await img(another)).status,404);assert.equal((await (await list()).json()).works.length,0);
 await db.prepare("UPDATE works SET size=? WHERE id=?").bind(1024*1024*1024,another).run();
 assert.equal((await admin(third,'PUT',form())).status,429);assert.equal((await bucket.list()).objects.length,0);
 }finally{await mf.dispose()}
});
