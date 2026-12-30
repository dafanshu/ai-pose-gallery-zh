# Run after pnpm run build:android. Synthetic images and mocked bridge only.
import base64, io, json, mimetypes, os
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect

def png(im):
    buf=io.BytesIO()
    im.save(buf,format='PNG')
    data=buf.getvalue()
    return 'data:image/png;base64,'+base64.b64encode(data).decode(),len(data)

def picture(color):
    im=Image.new('RGB',(240,360),'#dadada')
    d=ImageDraw.Draw(im)
    d.rectangle((80,8,160,352),fill=color)
    return png(im)

pics={name:picture(color) for name,color in [('master','#9f5050'),('identity','#9f5050'),('left','#507e9f'),('rear','#509f7e')]}
def stored(name): return {'id':name,'bytes':pics[name][1]}
# Mock an AI 3:2 frame with content near both vertical edges: no safe crop.
ai=Image.new('RGB',(1536,1024),'#ddd');d=ImageDraw.Draw(ai)
for i,c in enumerate(['#9f5050','#507e9f','#509f7e']):
    d.rectangle((i*512+150,2,i*512+360,1021),fill=c)
ai_url=png(ai)[0]
# Old blank margins are exactly uniform; crop is safe, optional and tested.
padded=Image.new('RGB',(1536,1024),'#ddd')
for i,c in enumerate(['#9f5050','#507e9f','#509f7e']):
    ImageDraw.Draw(padded).rectangle((i*512+150,140,i*512+360,883),fill=c)
padded_url=png(padded)[0]

base={'number':1,'createdAt':1,'master':stored('master'),'identity':stored('identity')}
asset={'id':'fixture','name':'保留测试','description':'synthetic fixture','versions':[base]}
draft={'assetId':'fixture','version':1,'changes':['outfit'],'extras':[],'descriptions':{},'model':'gpt-image-2','size':'1024x1536','quality':'medium'}
target={'assetId':'fixture','version':1,'masterId':'master'}
def slot(name):
    return {'references':[],'candidates':[{'id':name,'createdAt':1,'image':stored(name),'mode':'initial','provider':'gpt','model':'gpt-image-2','size':'1024x1536','quality':'medium','prompt':'fixture','references':[],'acceptedAt':1}],'acceptedId':name}
prefix='android_studio3_turnaround:'
old=[{'id':f'old-{i}','assetName':f'旧图{i:02d}','version':1,'createdAt':i,'prompt':'fixture'} for i in reversed(range(1,31))]
seed={'android_studio2_personal_v1':{'schema':1,'assets':[asset],'history':[]},
      'android_studio2_personal_v1:draft':draft,
      prefix+'draft:v1':{'assetId':'fixture','version':1},
      prefix+'history:v1':old,
      'android_character_views:v1:fixture:1:master':{'schema':1,'revision':1,'target':target,'left':slot('left'),'rear':slot('rear')}}
for name,(data,_) in pics.items():
    for kind in ['image','thumb']:seed['android_studio2_personal_v1:'+kind+':'+name]=data
for row in old:seed[prefix+'result:'+row['id']]=padded_url

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process'])
    ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1,is_mobile=True,has_touch=True)
    def route(r):
        if not r.request.url.startswith('http://127.0.0.1:8129/'):return r.abort()
        path=Path('mobile/android/www')/urlparse(r.request.url).path.lstrip('/')
        if path.is_file():return r.fulfill(path=str(path),content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream')
        if urlparse(r.request.url).path=='/blank-not-found':return r.fulfill(status=200,body='<html></html>',content_type='text/html')
        return r.fulfill(path='mobile/android/www/index.html',content_type='text/html')
    ctx.route('**/*',route)
    page=ctx.new_page();errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8129/blank-not-found')
    page.evaluate("""seed=>new Promise((ok,fail)=>{const r=indexedDB.open('android-personal:pose_atlas_studio_db',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv_store');r.onsuccess=()=>{const db=r.result,tx=db.transaction('kv_store','readwrite');for(const [k,v] of Object.entries(seed))tx.objectStore('kv_store').put(v,k);tx.oncomplete=()=>{db.close();ok()};tx.onerror=()=>fail(tx.error)}})""",seed)
    page.add_init_script("""(()=>{window.requests=[];window.saves=[];window.Capacitor={getPlatform:()=> 'android',Plugins:{RoleStudio:{
      keyStatus:async()=>({configured:true}),remoteBackupStatus:async()=>({configured:false,enabled:false,appVersionCode:1133}),galleryStatus:async()=>({configured:false}),
      galleryZipStatus:async()=>({configured:false}),frameAtlasStatus:async()=>({configured:false}),
      generate:async req=>{window.requests.push(req);return {dataUrl:"""+json.dumps(ai_url)+"""}},
      saveImage:async req=>{window.saves.push(req);return {}}
    }}}})()""")
    def read(k):
        return page.evaluate("""k=>new Promise((ok,fail)=>{const r=indexedDB.open('android-personal:pose_atlas_studio_db',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('kv_store').objectStore('kv_store').get(k);q.onsuccess=()=>{db.close();ok(q.result)};q.onerror=()=>fail(q.error)}})""",k)
    def pixels(data):return Image.open(io.BytesIO(base64.b64decode(data.split(',',1)[1]))).convert('RGB')
    def standard_export(expected_pixel=None):
        page.get_by_role('button',name='统一尺寸',exact=True).click()
        im=page.get_by_alt_text('统一尺寸三视图')
        expect(im).to_be_visible()
        data=im.evaluate('(im)=>im.decode().then(()=>im.src)')
        size=pixels(data)
        assert size.size==(1536,768)
        if expected_pixel:assert size.getpixel(expected_pixel[0])==expected_pixel[1]
        before=page.evaluate('window.saves.length')
        page.get_by_role('button',name='导出到相册',exact=True).last.click()
        page.wait_for_function('(count)=>window.saves.length===count+1',arg=before)
        expect(page.get_by_text('图片已保存到相册',exact=True).last).to_be_visible()
        saved=page.evaluate('window.saves').pop()
        assert pixels(saved['dataUrl']).size==(1536,768)
        page.get_by_role('button',name='返回原图',exact=True).click()
        return data
    page.goto('http://127.0.0.1:8129/')
    page.get_by_role('link',name='合成台 3：生成角色卡与三视图').click()
    expect(page.get_by_text('合成台 3 的生成历史（30）',exact=True)).to_be_visible()
    page.get_by_role('checkbox',name='我确认造型母版是正面全身图',exact=False).check()
    page.get_by_role('button',name='本地排版三视图（不生图）').click()
    expect(page.get_by_text('合成台 3 的生成历史（31）',exact=True)).to_be_visible()
    assert page.evaluate('window.requests')==[]
    local=read(prefix+'history:v1')[0]
    assert pixels(read(prefix+'result:'+local['id'])).size==(1536,768)
    assert read(prefix+'result:old-1')==padded_url
    page.get_by_role('button',name='放大查看三视图').click()
    assert standard_export()==read(prefix+'result:'+local['id'])
    page.get_by_role('button',name='关闭图片预览').click()

    # Mock AI regeneration, keep its exact source image and show another record.
    page.get_by_role('button',name='生成三视图',exact=True).click()
    expect(page.get_by_text('合成台 3 的生成历史（32）',exact=True)).to_be_visible()
    ai_record=read(prefix+'history:v1')[0]
    assert read(prefix+'result:'+ai_record['id'])==ai_url
    assert len(page.evaluate('window.requests'))==1
    page.get_by_role('button',name='放大查看三视图').click()
    standard_export(((384,4),(159,80,80)))
    page.get_by_role('button',name='关闭图片预览').click()
    assert read(prefix+'result:'+ai_record['id'])==ai_url
    assert len(read(prefix+'history:v1'))==32

    # Reopen a long history and reach the oldest active result.
    page.reload()
    page.get_by_role('link',name='合成台 3：生成角色卡与三视图').click()
    summary=page.get_by_text('合成台 3 的生成历史（32）',exact=True)
    expect(summary).to_be_visible();summary.click()
    for _ in range(5):page.get_by_role('button',name='加载更多',exact=True).click()
    expect(page.get_by_text('旧图01',exact=False).first).to_be_visible()
    assert read(prefix+'result:old-1')==padded_url

    # Both routes read all 32, not just the first 30. Old image has safe margins.
    page.get_by_role('link',name='成果',exact=True).click()
    page.get_by_role('button',name='合成台 3 32',exact=True).click()
    page.get_by_role('button',name='下一页',exact=True).click()
    page.get_by_role('button',name='下一页',exact=True).click()
    expect(page.get_by_text('3 / 3 页',exact=True)).to_be_visible()
    page.get_by_role('button',name='预览：旧图01 · 合成台 3').click()
    cropped=standard_export()
    assert pixels(cropped).getpixel((256,5))==(221,221,221)
    assert pixels(cropped).getpixel((256,30))==(159,80,80)
    assert read(prefix+'result:old-1')==padded_url
    assert not errors,errors
    print('PASS 30 -> 31 local -> 32 AI, full reload, oldest history and results pagination, original SHA-equivalent data URLs, 1536x768 export from both paths; no real/network calls')
    browser.close()
