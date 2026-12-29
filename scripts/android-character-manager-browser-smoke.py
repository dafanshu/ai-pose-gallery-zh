# Optional Playwright/Pillow smoke test (run npm run build:android first).
# All source images and native bridge responses are synthetic; external requests are blocked.
from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw
import io,base64,json,os,mimetypes
from pathlib import Path
from urllib.parse import urlparse
output_dir=os.environ.get('ROLE_UI_OUTPUT','/tmp/role-assets-qa')
os.makedirs(output_dir,exist_ok=True)
def fixture(color,hip=55):
    im=Image.new('RGB',(240,360),'#eee');d=ImageDraw.Draw(im)
    d.ellipse((95,18,145,67),fill='#806254');d.rectangle((98,65,142,83),fill='#bd9683')
    d.polygon([(89,82),(150,82),(165,150),(147,182),(156,220),(84,220),(93,182),(75,150)],fill=color)
    d.polygon([(120-hip,214),(120+hip,214),(148,337),(121,337),(120,260),(118,337),(92,337)],fill='#809498')
    d.rectangle((87,337,118,348),fill='white');d.rectangle((121,337,153,348),fill='white')
    f=io.BytesIO();im.save(f,format='PNG');b=f.getvalue();return 'data:image/png;base64,'+base64.b64encode(b).decode(),len(b)
pics={k:fixture(c,h) for k,c,h in [('master','#557f87',52),('identity','#557f87',52),('history','#a5b2a9',57),('donor','#b48c73',61),('side','#6d8e96',54),('rear','#5d6d85',56)]}
def img(k):return {'id':k,'bytes':pics[k][1]}
base={'number':1,'createdAt':1,'master':img('master'),'identity':img('identity')}
asset={'id':'test-person','name':'测试既有人物','description':'synthetic fixture','versions':[base]}
draft={'assetId':'test-person','version':1,'changes':['outfit'],'followPoseFraming':False,'extras':[],'descriptions':{'outfit':'蓝色服装'},'model':'gpt-image-2','size':'1024x1536','quality':'medium'}
history={'id':'fixture-history','createdAt':1,'prompt':'fixture','imageUrl':pics['history'][0],'recipeSummary':'测试全身图','provider':'gpt','model':'gpt-image-2'}
fixed={'id':'fixture-fixed','createdAt':2,'assetName':asset['name'],'version':base,'draft':draft,'references':[{'image':img('master'),'roles':['master']}],'prompt':'fixture','result':img('side')}
seed={'android_studio2_personal_v1':{'schema':1,'assets':[asset],'history':[fixed]},'android_studio2_personal_v1:draft':draft,
      'android-personal:pose_atlas_history_v3:index':[history['id']],
      'android-personal:pose_atlas_history_v3:item:'+history['id']:history,'android-personal:pose_atlas_history_v3:summary:'+history['id']:{'id':history['id'],'createdAt':1,'recipeSummary':history['recipeSummary'],'localImage':True,'captionImage':True}}
for key in ['master','identity','side']:
    seed['android_studio2_personal_v1:image:'+key]=pics[key][0]
    seed['android_studio2_personal_v1:thumb:'+key]=pics[key][0]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process'])
    ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1,is_mobile=True,has_touch=True)
    def route(r):
        if not r.request.url.startswith('http://127.0.0.1:8129/'):
            return r.abort()
        path=Path('mobile/android/www')/urlparse(r.request.url).path.lstrip('/')
        if path.is_file(): return r.fulfill(path=str(path),content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream')
        if urlparse(r.request.url).path=='/blank-not-found': return r.fulfill(status=200,body='<html></html>',content_type='text/html')
        return r.fulfill(path='mobile/android/www/index.html',content_type='text/html')
    ctx.route('**/*',route)
    page=ctx.new_page()
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8129/blank-not-found')
    page.evaluate("""async seed=>{ localStorage.setItem('android-personal:last-workspace:v1','/studio'); await new Promise((ok,fail)=>{const req=indexedDB.open('android-personal:pose_atlas_studio_db',1);req.onupgradeneeded=()=>req.result.createObjectStore('kv_store');req.onerror=()=>fail(req.error);req.onsuccess=()=>{const db=req.result,tx=db.transaction('kv_store','readwrite');for(const [k,v] of Object.entries(seed))tx.objectStore('kv_store').put(v,k);tx.oncomplete=()=>{db.close();ok()};tx.onerror=()=>fail(tx.error)}})}""",seed)
    mock="""(() => {const pics = """+json.dumps({k:v[0] for k,v in pics.items()})+"""; window.requests=[];window.Capacitor={getPlatform:()=> 'android',Plugins:{RoleStudio:{
      keyStatus:async()=>({configured:true}),remoteBackupStatus:async()=>({configured:false,enabled:false,appVersionCode:1129}),galleryStatus:async()=>({configured:false}),
      galleryZipStatus:async()=>({configured:false}),frameAtlasStatus:async()=>({configured:false}),pickImage:async()=>({dataUrl:pics.donor,name:'fixture.png'}),extractOutfitStyle:async()=>({cached:false}),
      generate:async req=>{window.requests.push({type:'generate',req});return {dataUrl:req.prompt.includes('正后方 180°')?pics.rear:pics.side}},
      editBodySelection:async req=>{window.requests.push({type:'edit',req});const im=new Image();im.src=req.base;await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const ctx=c.getContext('2d');ctx.fillStyle='#bd8888';ctx.fillRect(0,0,c.width,c.height);return {dataUrl:c.toDataURL('image/png')}},
      remoteBackupRequest:async()=>({ok:false,code:'test',message:'no remote'})
    }}}})();"""
    page.add_init_script(mock)
    page.goto('http://127.0.0.1:8129/')
    page.get_by_role('button',name='生成历史',exact=True).wait_for(timeout=15000)
    page.get_by_role('button',name='生成历史',exact=True).click()
    page.get_by_role('button',name='更多操作',exact=True).first.click()
    page.get_by_role('link',name='存为母版',exact=True).click()
    page.get_by_text('历史图已带入。',exact=False).wait_for(timeout=15000)
    print('FORM',page.locator('body').inner_text()[:1000])
    page.screenshot(path=output_dir+'/form.png')
    assert page.get_by_role('heading',name='人物母版表单').is_visible()
    assert not page.get_by_role('heading',name='本次修改',exact=True).is_visible()
    assert not page.get_by_role('navigation',name='主要页面').is_visible()
    # Existing target choice preserved; change to new then back to existing.
    page.get_by_role('button',name='新建人物',exact=True).click()
    page.get_by_text('保存为新角色',exact=False).wait_for()
    page.get_by_role('button',name='给已有母版新增版本',exact=True).click()
    page.get_by_role('button',name='选用 V1').click()
    page.get_by_text('保存到「测试既有人物」的新版本',exact=False).wait_for()
    page.get_by_role('checkbox',name='我确认身份图及母版可作为该版本基准').check()
    page.get_by_role('checkbox',name='我已检查形体快照（仅本地保留，不发送）').check()
    page.get_by_role('button',name='保存为「测试既有人物」的新版本').click()
    page.get_by_role('button',name='生成历史',exact=True).wait_for(timeout=15000)
    def read(k):
        return page.evaluate("""k=>new Promise((ok,fail)=>{const r=indexedDB.open('android-personal:pose_atlas_studio_db',1);r.onsuccess=()=>{const db=r.result,tx=db.transaction('kv_store','readonly'),q=tx.objectStore('kv_store').get(k);q.onsuccess=()=>{ok(q.result);db.close()};q.onerror=()=>fail(q.error)}})""",k)
    state=read('android_studio2_personal_v1')
    assert len(state['assets'])==1 and len(state['assets'][0]['versions'])==2
    assert state['assets'][0]['versions'][0]==base and state['assets'][0]['versions'][1]['sourceHistoryId']=='fixture-history'
    assert read('android_studio2_personal_v1:draft')['descriptions']==draft['descriptions']
    print('PASS existing version and return')
    # Re-enter from original history, new independent character and return.
    page.get_by_role('button',name='更多操作',exact=True).first.wait_for(timeout=10000)
    page.get_by_role('button',name='更多操作',exact=True).first.click()
    page.get_by_role('link',name='存为母版',exact=True).click()
    page.get_by_role('button',name='新建人物',exact=True).wait_for()
    page.get_by_role('button',name='新建人物',exact=True).click()
    page.get_by_label('人物名称').fill('测试新建人物')
    page.get_by_role('checkbox',name='我确认身份图及母版可作为该版本基准').check()
    page.get_by_role('checkbox',name='我已检查形体快照（仅本地保留，不发送）').check()
    page.get_by_role('button',name='保存为新人物',exact=True).click()
    page.get_by_role('button',name='生成历史',exact=True).wait_for(timeout=15000)
    state=read('android_studio2_personal_v1');assert len(state['assets'])==2
    assert next(a for a in state['assets'] if a['name']=='测试新建人物')['versions'][0]['number']==1
    print('PASS new character and return')
    # Studio 2 remains actual editing page, management is separate.
    page.get_by_role('link',name='合成台 2：固定角色换装／换姿势').click()
    page.get_by_role('heading',name='合成台 2',exact=True).wait_for()
    assert page.get_by_role('heading',name='本次修改',exact=True).is_visible()
    assert not page.get_by_text('视角形体补充',exact=True).is_visible()
    page.get_by_role('link',name='管理人物资产').click()
    page.get_by_role('heading',name='人物资产管理').wait_for()
    assert page.get_by_text('视角形体补充',exact=True).is_visible()
    assert not page.get_by_role('heading',name='本次修改',exact=True).is_visible()
    print('PASS isolated manager')
    page.screenshot(path=output_dir+'/manager.png',full_page=True)
    # Test donor crop form and first generation.
    page.get_by_role('button',name='导入／管理局部',exact=True).first.click()
    page.get_by_role('button',name='导入局部参考',exact=True).click()
    page.get_by_role('button',name='从相册选',exact=True).click()
    page.get_by_role('heading',name='选取附图局部').wait_for()
    sliders=page.get_by_role('slider')
    sliders.nth(2).fill('40');sliders.nth(3).fill('25')
    page.get_by_role('button',name='使用框内局部').click()
    page.get_by_role('checkbox',name='腰臀过渡曲线',exact=True).check()
    page.get_by_role('checkbox',name='我确认选区不含人脸',exact=False).check()
    page.get_by_role('button',name='保存局部参考',exact=True).click()
    page.get_by_text('腰臀过渡曲线',exact=True).first.wait_for()
    page.get_by_role('button',name='返回人物资产',exact=True).click()
    page.get_by_role('button',name='生成首张候选',exact=True).first.click()
    page.get_by_role('checkbox',name='我确认有权使用这些图片',exact=False).check()
    page.get_by_role('button',name='生成 1 张视角候选',exact=True).click()
    page.get_by_text('候选 · 尚未收录',exact=True).wait_for(timeout=15000)
    requests=page.evaluate('window.requests')
    assert len(requests)==1 and len(requests[0]['req']['images'])==2 # same master/identity dedup + crop
    assert pics['donor'][0] not in requests[0]['req']['images']
    assert '腰臀过渡曲线' in requests[0]['req']['prompt']
    for check in page.get_by_role('dialog').get_by_role('checkbox').all():check.check()
    page.get_by_role('button',name='满意，收录当前视角',exact=True).click()
    page.get_by_text('当前定稿',exact=True).first.wait_for()
    page.get_by_role('button',name='返回人物资产',exact=True).click()
    print('PASS cropped reference only, one mock generation, explicit acceptance')
    # A masked revision must keep the original pixels outside the target.
    page.get_by_role('button',name='生成／修订候选',exact=True).first.click()
    canvas=page.get_by_label('本角色局部编辑蒙版')
    canvas.wait_for();canvas.scroll_into_view_if_needed()
    box=canvas.bounding_box()
    page.mouse.move(box['x']+box['width']*.35,box['y']+box['height']*.55)
    page.mouse.down();page.mouse.move(box['x']+box['width']*.65,box['y']+box['height']*.55,steps=6);page.mouse.up()
    page.get_by_role('checkbox',name='我确认有权使用这些图片',exact=False).check()
    page.get_by_role('button',name='生成 1 张局部修订候选').click()
    page.get_by_text('候选 · 尚未收录',exact=True).wait_for(timeout=15000)
    requests=page.evaluate('window.requests')
    assert len(requests)==2 and requests[1]['type']=='edit'
    assert len(requests[1]['req']['references'])==1
    assert pics['donor'][0]!=requests[1]['req']['references'][0]
    new=next(a for a in state['assets'] if a['name']=='测试新建人物')
    key='android_character_views:v1:'+new['id']+':1:'+new['versions'][0]['master']['id']
    slot=read(key)['left']
    original=next(c for c in slot['candidates'] if c['id']==slot['acceptedId'])
    candidate=next(c for c in slot['candidates'] if c['id']!=slot['acceptedId'])
    def decode_image(row):
        data=read('android_studio2_personal_v1:image:'+row['image']['id'])
        return Image.open(io.BytesIO(base64.b64decode(data.split(',',1)[1]))).convert('RGB')
    before,after=decode_image(original),decode_image(candidate)
    assert before.size==after.size and before.crop((0,0,240,150)).tobytes()==after.crop((0,0,240,150)).tobytes()
    assert before.getpixel((120,198))!=after.getpixel((120,198))
    assert slot['acceptedId']==original['id']
    page.screenshot(path=output_dir+'/masked-review.png')
    for check in page.get_by_role('dialog').get_by_role('checkbox').all():check.check()
    page.get_by_role('button',name='满意，收录当前视角').click()
    page.get_by_role('button',name='返回人物资产').click()
    slot=read(key)['left'];assert slot['acceptedId']==candidate['id'] and len(slot['candidates'])==2
    print('PASS mask target independent, outside pixels preserved, old approved reference retained')
    # Back candidate seeded from canonical character, no separate identity photo.
    page.get_by_role('button',name='生成首张候选',exact=True).click()
    page.get_by_role('checkbox',name='我确认有权使用这些图片',exact=False).check()
    page.get_by_role('button',name='生成 1 张视角候选').click()
    page.get_by_text('候选 · 尚未收录',exact=True).wait_for()
    for check in page.get_by_role('dialog').get_by_role('checkbox').all():check.check()
    page.get_by_role('button',name='满意，收录当前视角').click()
    page.get_by_role('button',name='返回人物资产',exact=True).click()
    requests=page.evaluate('window.requests')
    assert len(requests)==3 and len(requests[2]['req']['images'])==1
    prompt=requests[2]['req']['prompt']
    assert '仅生成一张该人物的正后方 180° 全身候选照' in prompt
    assert '只有一人、一个机位、一张照片' in prompt
    assert '不参与最终画面排版' in prompt and '不回头，不出现正脸' in prompt
    assert '正背面' not in prompt
    print('PASS separate rear acceptance')
    # Local layout in Studio 3: no model invocation.
    page.get_by_role('link',name='合成台 3：生成角色卡与三视图').click()
    page.get_by_role('checkbox',name='我确认造型母版是正面全身图',exact=False).wait_for(timeout=15000)
    page.get_by_role('checkbox',name='我确认造型母版是正面全身图',exact=False).check()
    page.get_by_role('button',name='本地排版三视图（不生图）').click()
    page.get_by_text('三视图 · 本地排版',exact=False).first.wait_for(timeout=15000)
    assert len(page.evaluate('window.requests'))==3
    result=page.get_by_role('button',name='放大查看三视图').locator('img')
    result.wait_for()
    data=result.evaluate("(im)=>im.decode().then(()=>im.src)")
    composite=Image.open(io.BytesIO(base64.b64decode(data.split(',',1)[1]))).convert('RGB')
    assert composite.size==(1536,768), composite.size
    # Synthetic sources have a different top row from the canvas background.
    assert all(composite.getpixel((x,0))==(238,238,238) for x in [256,768,1280])
    assert all(composite.getpixel((x,767))==(238,238,238) for x in [256,768,1280])
    composite.save(output_dir+'/turnaround-output.png')
    print('PASS local composition: 1536x768, no added top/bottom padding, no model requests; pageerrors=',errors)
    page.screenshot(path=output_dir+'/layout.png',full_page=True)
    assert not errors, errors
    browser.close()
