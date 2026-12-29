# Mobile-size integration test: real Android web bundle, synthetic local history and native bridge.
# No external network, actual publication, private assets or API charges.
import base64, io, mimetypes, os
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image
from playwright.sync_api import sync_playwright, expect

im=Image.new('RGB',(240,360),'#81a5a3')
f=io.BytesIO();im.save(f,format='PNG')
image='data:image/png;base64,'+base64.b64encode(f.getvalue()).decode()
names={'never':'测试未发布','live':'测试已发布','removed':'测试已撤下','pending':'测试待确认'}
rows=[dict(id=i,createdAt=n+1,prompt='fixture',imageUrl=image,recipeSummary=name,provider='gpt',model='gpt-image-2') for n,(i,name) in enumerate(names.items())]
prefix='android-personal:pose_atlas_history_v3:'
pub='android-personal:gallery-publication:'
seed={prefix+'index':[i['id'] for i in rows[::-1]]}
for r in rows:
    seed[prefix+'item:'+r['id']]=r
    seed[prefix+'summary:'+r['id']]={k:r[k] for k in ('id','createdAt','recipeSummary')}|{'localImage':True,'captionImage':True}
for name,status in [('live','published'),('removed','withdrawn'),('pending','pending')]:
    key='studio:'+name
    seed[pub+key]={'rowKey':key,'id':'fixture-'+name+'-id-000001','status':status}

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process'])
    ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1,is_mobile=True,has_touch=True)
    def route(r):
        if not r.request.url.startswith('http://127.0.0.1:8129/'): return r.abort()
        url=urlparse(r.request.url).path
        path=Path('mobile/android/www')/url.lstrip('/')
        if path.is_file():return r.fulfill(path=str(path),content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream')
        if url=='/seed':return r.fulfill(status=200,body='<html></html>',content_type='text/html')
        return r.fulfill(path='mobile/android/www/index.html',content_type='text/html')
    ctx.route('**/*',route)
    page=ctx.new_page()
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8129/seed')
    page.evaluate("""async seed=>{localStorage.setItem('android-personal:last-workspace:v1','/studio');await new Promise((ok,fail)=>{const r=indexedDB.open('android-personal:pose_atlas_studio_db',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv_store');r.onsuccess=()=>{const db=r.result,t=db.transaction('kv_store','readwrite');for(const [k,v] of Object.entries(seed))t.objectStore('kv_store').put(v,k);t.oncomplete=()=>{db.close();ok()};t.onerror=()=>fail(t.error)};r.onerror=()=>fail(r.error)})}""",seed)
    mock="""(() => {
      const works=new Map();window.galleryCalls=[];
      const make=(id,status,title,category='人物')=>({id,status,title,category,kind:'ai',createdAt:'2026-01-01',updatedAt:'2026-01-01',imageUrl:null});
      for(const [name,status] of [['live','published'],['removed','withdrawn'],['pending','published']]){
        const id='fixture-'+name+'-id-000001';works.set(id,make(id,status,name));
      }
      const reply=data=>({ok:true,data});
      window.Capacitor={getPlatform:()=> 'android',Plugins:{RoleStudio:{
        keyStatus:async()=>({configured:true}),remoteBackupStatus:async()=>({configured:false,enabled:false,appVersionCode:1131}),galleryStatus:async()=>({configured:true}),
        galleryZipStatus:async()=>({configured:false}),frameAtlasStatus:async()=>({configured:false}),
        galleryRequest:async req=>{
          window.galleryCalls.push({operation:req.operation,id:req.id,consent:req.consent,title:req.title,category:req.category});
          switch(req.operation){
            case 'get':return works.has(req.id)?reply(works.get(req.id)):{ok:false,status:404,message:'作品不存在'};
            case 'publish':if(req.consent!==true)throw Error('consent missing');works.set(req.id,make(req.id,'published',req.title,req.category));return reply(works.get(req.id));
            case 'list':return reply({works:[...works.values()].filter(x=>x.status!=='withdrawn'),hasMore:false,page:req.page});
            case 'usage':return reply({reservedBytes:0,published:2,newToday:0,readToday:0,writeToday:0,maxBytes:1073741824,maxItems:1000,maxNewToday:50,maxReadsToday:20000,maxWritesToday:200});
            case 'edit':if(!req.title.trim())throw Error('title missing');Object.assign(works.get(req.id),{title:req.title,category:req.category});return reply(works.get(req.id));
            case 'withdraw':if(req.consent!==true)throw Error('consent missing');works.get(req.id).status='withdrawn';return reply(works.get(req.id));
            default:throw Error('unexpected operation');
          }
        }
      }}};
    })();"""
    page.add_init_script(mock)
    page.goto('http://127.0.0.1:8129/')
    page.get_by_role('link',name='成果',exact=True).click()
    def card(key):
        return page.locator('article').filter(has=page.get_by_role('button',name='预览：'+names[key]+' · 普通合成台',exact=True))
    def status(key,value):
        expect(card(key).locator('[data-gallery-state]')).to_have_attribute('data-gallery-state',value)
    for key,value in [('never','unpublished'),('live','published'),('removed','withdrawn'),('pending','pending')]:status(key,value)
    assert page.evaluate('window.galleryCalls')==[]
    page.screenshot(path=os.getenv('ROLE_STATUS_SCREENSHOT','/tmp/role-gallery-status.png'),full_page=True)
    def action(key,label):
        card(key).get_by_role('button',name='更多操作',exact=True).click()
        page.get_by_role('button',name=label,exact=True).click()
    action('pending','查看发布状态')
    page.get_by_text('已发布 · pending',exact=True).wait_for()
    page.get_by_role('button',name='关闭',exact=True).click()
    status('pending','published')
    action('never','发布到作品展')
    title=page.get_by_label('公开标题（选填）')
    expect(title).to_have_value('')
    expect(title).to_have_attribute('placeholder','留空使用「人物作品」')
    before=page.evaluate('window.galleryCalls.length')
    page.get_by_label('作品分类').select_option('穿搭')
    expect(title).to_have_attribute('placeholder','留空使用「穿搭作品」')
    expect(title).to_have_value('')
    assert page.evaluate('window.galleryCalls.length')==before
    confirm=page.get_by_role('button',name='确认公开发布',exact=True)
    expect(confirm).to_be_disabled()
    page.get_by_role('checkbox').check()
    confirm.click()
    page.get_by_text('已发布 · 穿搭作品',exact=True).wait_for()
    page.get_by_role('button',name='关闭',exact=True).click()
    status('never','published')
    page.get_by_role('button',name='作品展管理',exact=True).click()
    dlg=page.get_by_role('dialog')
    entry=dlg.locator('div.rounded-md.border').filter(has=page.get_by_text('穿搭作品',exact=True))
    entry.get_by_role('button',name='管理',exact=True).click()
    edit=dlg.get_by_label('编辑公开标题')
    edit.fill('')
    expect(dlg.get_by_role('button',name='保存信息')).to_be_disabled()
    edit.fill('测试后续修改')
    dlg.get_by_role('button',name='保存信息').click()
    entry=dlg.locator('div.rounded-md.border').filter(has=page.get_by_text('测试后续修改',exact=True))
    expect(entry.get_by_role('button',name='管理',exact=True)).to_be_visible()
    entry.get_by_role('button',name='管理',exact=True).click()
    dlg.get_by_role('button',name='撤下作品',exact=True).click()
    dlg.get_by_role('button',name='确认撤下',exact=True).click()
    expect(dlg.get_by_text('测试后续修改',exact=True)).to_have_count(0)
    dlg.get_by_role('button',name='关闭',exact=True).click()
    status('never','withdrawn')
    action('never','重新发布到作品展')
    page.get_by_label('公开标题（选填）').fill('测试重新发布')
    page.get_by_role('checkbox').check()
    page.get_by_role('button',name='确认公开发布',exact=True).click()
    page.get_by_text('已发布 · 测试重新发布',exact=True).wait_for()
    page.get_by_role('button',name='关闭',exact=True).click()
    status('never','published')
    calls=page.evaluate('window.galleryCalls')
    published=[c for c in calls if c['operation']=='publish']
    assert len(published)==2 and published[0]['id']!=published[1]['id']
    assert all(c['consent'] for c in published)
    assert [(c['title'],c['category']) for c in published]==[('穿搭作品','穿搭'),('测试重新发布','穿搭')]
    assert 'fixture' not in published[0]['title'] and names['never'] not in published[0]['title']
    assert not errors,errors
    print('PASS: local badges, no automatic gallery requests, explicit pending reconciliation, category-derived optional title, metadata editing, withdrawal, custom re-publication with new ID and consent')
    browser.close()
