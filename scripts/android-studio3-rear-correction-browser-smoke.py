# Rear-correction opt-in mobile UI smoke test. Synthetic images and mocked bridge only.
import base64, io, json, mimetypes, os
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect
from android_studio3_completion_fixtures import completion_stress

def png(image):
    buf = io.BytesIO()
    image.save(buf, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
def pixels(url):
    return Image.open(io.BytesIO(base64.b64decode(url.split(',', 1)[1]))).convert('RGB')
def panel(bg, fg):
    im = Image.new('RGB', (512,768), bg)
    d = ImageDraw.Draw(im)
    d.rectangle((90, 3, 421, 764), fill=fg)
    d.rectangle((1, 40, 3, 80), fill='#fcaaff')
    d.rectangle((509, 60, 511, 110), fill='#aafffc')
    return im

rear = panel('#e5dfe0', '#558855')
front = panel('#e5dfe0', '#aa4444')
left = panel('#e5dfe0', '#4455aa')
extra = panel('#e5dfe0', '#eeaa66')
duo = Image.new('RGB',(1024,768))
duo.paste(front, (0,0)); duo.paste(left, (512,0))
replacement,extra,_,_,corrected,_,triple = completion_stress()
rear_url, replacement_url, extra_url, duo_url, triple_url = png(rear), png(replacement), png(extra), png(duo), png(triple)
invalid_url = png(front)
master = {'id':'master', 'bytes':len(base64.b64decode(png(front).split(',')[1]))}
asset = {'id':'asset', 'name':'测试原母版', 'description':'synthetic', 'versions':[{'number':1,'createdAt':1,'master':master,'identity':master}]}
draft = {'assetId':'asset','version':1,'changes':['outfit'],'extras':[],'descriptions':{},'provider':'gpt','model':'gpt-image-2','size':'1024x1536','quality':'medium'}
prefix = 'android_studio3_turnaround:'
seed = {'android_studio2_personal_v1':{'schema':1,'assets':[asset],'history':[]},'android_studio2_personal_v1:draft':draft,
        'android_studio2_personal_v1:image:master':png(front), 'android_studio2_personal_v1:thumb:master':png(front),
        prefix+'draft:v1':{'assetId':'asset','version':1}, prefix+'history:v1':[]}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or '/usr/bin/chromium',headless=True,
        args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--single-process'])
    ctx=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1,is_mobile=True,has_touch=True)
    def route(r):
        if not r.request.url.startswith('http://127.0.0.1:8129/'): return r.abort()
        path=Path('mobile/android/www')/urlparse(r.request.url).path.lstrip('/')
        if path.is_file():return r.fulfill(path=str(path),content_type=mimetypes.guess_type(str(path))[0] or 'application/octet-stream')
        if urlparse(r.request.url).path=='/blank-not-found':return r.fulfill(status=200,body='<html></html>',content_type='text/html')
        return r.fulfill(path='mobile/android/www/index.html',content_type='text/html')
    ctx.route('**/*',route)
    page=ctx.new_page(); page.set_default_timeout(12000); errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto('http://127.0.0.1:8129/blank-not-found')
    page.evaluate("""seed=>new Promise((ok,fail)=>{const r=indexedDB.open('android-personal:pose_atlas_studio_db',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv_store');r.onsuccess=()=>{const db=r.result,tx=db.transaction('kv_store','readwrite');for(const [k,v] of Object.entries(seed))tx.objectStore('kv_store').put(v,k);tx.oncomplete=()=>{db.close();ok()};tx.onerror=()=>fail(tx.error)}})""",seed)
    page.add_init_script("""(()=>{window.requests=[];window.saves=[];window.pickQueue=[];window.mockOutput='';window.Capacitor={getPlatform:()=> 'android',Plugins:{RoleStudio:{
      keyStatus:async()=>({configured:true}),remoteBackupStatus:async()=>({configured:false,enabled:false,appVersionCode:1134}),galleryStatus:async()=>({configured:false}),
      galleryZipStatus:async()=>({configured:false}),frameAtlasStatus:async()=>({configured:false}),
      pickImage:async()=>window.pickQueue.length?{dataUrl:window.pickQueue.shift(),name:'synthetic.png'}:{cancelled:true},
      generate:async req=>{window.requests.push(req);return {dataUrl:window.mockOutput}},
      saveImage:async req=>{window.saves.push(req);return {}}
    }}}})()""")
    def read(k):
        return page.evaluate("""k=>new Promise((ok,fail)=>{const r=indexedDB.open('android-personal:pose_atlas_studio_db',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('kv_store').objectStore('kv_store').get(k);q.onsuccess=()=>{db.close();ok(q.result)};q.onerror=()=>fail(q.error)}})""",k)
    def allrows():
        return page.evaluate("""()=>new Promise((ok,fail)=>{const r=indexedDB.open('android-personal:pose_atlas_studio_db',1);r.onsuccess=()=>{const db=r.result,s=db.transaction('kv_store').objectStore('kv_store'),k=s.getAllKeys(),v=s.getAll();v.onsuccess=()=>{db.close();ok(Object.fromEntries(k.result.map((x,i)=>[x,v.result[i]])))};v.onerror=()=>fail(v.error)}})""")
    page.goto('http://127.0.0.1:8129/')
    page.get_by_role('link',name='合成台 3：生成角色卡与三视图').click()
    page.get_by_role('radio',name='背影生成三视图').check()
    style=page.get_by_role('combobox',name='画风预设',exact=True)
    expect(style).to_contain_text('无预设（跟随参考图）')
    toggle=page.get_by_role('checkbox',name='纠正背面图（清理背景和机位、补全缺失）',exact=True)
    expect(toggle).not_to_be_checked()
    expect(toggle).to_be_disabled()
    page.evaluate('(url)=>window.pickQueue.push(url)',rear_url)
    page.get_by_role('button',name='从相册选择背影').click()
    expect(toggle).to_be_enabled()
    expect(toggle).not_to_be_checked()
    confirm_off=page.get_by_role('checkbox',name='我确认图1是单人正后方',exact=False)
    confirm_off.check()
    expect(page.get_by_role('button',name='生成正面／左侧面候选')).to_be_enabled()
    toggle.check()
    confirm_on=page.get_by_role('checkbox',name='我确认图1是可辨认的单人背面或近背面',exact=False)
    gen=page.get_by_role('button',name='生成正侧背校正候选',exact=True)
    expect(confirm_on).not_to_be_checked()
    expect(gen).to_be_disabled()
    expect(page.get_by_text('第三格会重绘像素',exact=False)).to_be_visible()
    # Changing the main source cannot carry forward consent to repaint.
    page.evaluate('(url)=>window.pickQueue.push(url)',replacement_url)
    page.get_by_role('button',name='更换背影',exact=True).click()
    expect(toggle).not_to_be_checked()
    expect(confirm_off).not_to_be_checked()
    toggle.check()
    confirm_on.check()
    page.get_by_label('脸型',exact=True).select_option('diamond')
    style.click()
    page.get_by_role('option',name='日系赛璐璐 · 干净线稿',exact=True).click()
    expect(style).to_contain_text('日系赛璐璐 · 干净线稿')
    page.evaluate('(url)=>window.pickQueue.push(url)',extra_url)
    page.get_by_role('button',name='从相册添加参考').click()
    page.get_by_label('图2 · 仅参考',exact=True).select_option('face')
    expect(gen).to_be_enabled()
    # Invalid dimensions must refuse history; plausible two-panel output still needs
    # explicit human confirmation of three correctly arranged characters.
    page.evaluate('(url)=>window.mockOutput=url',invalid_url)
    gen.click()
    expect(page.get_by_text('候选图不是约定的横版三格',exact=False)).to_be_visible()
    accept=page.get_by_role('button',name='确认并保存校正三视图（不再生图）', exact=True)
    expect(accept).to_be_disabled()
    assert read(prefix+'history:v1')==[]
    assert len(page.evaluate('window.requests'))==1
    assert read(prefix+'back-pending:v1')['inputs']['correctRear'] is True
    page.get_by_role('button',name='放弃候选',exact=True).click()
    page.get_by_role('button',name='确认放弃',exact=True).click()
    expect(gen).to_be_enabled()
    page.evaluate('(url)=>window.mockOutput=url',duo_url)
    gen.click()
    expect(page.get_by_alt_text('模型返回的正面、左侧面、校正背面三格候选')).to_be_visible()
    expect(accept).to_be_disabled()
    assert read(prefix+'history:v1')==[]
    assert len(page.evaluate('window.requests'))==2
    page.get_by_role('button',name='放弃候选',exact=True).click()
    page.get_by_role('button',name='确认放弃',exact=True).click()
    expect(gen).to_be_enabled()
    # Valid triptych: one request, exact reference order, corrected right panel not source.
    page.evaluate('(url)=>window.mockOutput=url',triple_url)
    gen.click()
    expect(page.get_by_alt_text('模型返回的正面、左侧面、校正背面三格候选')).to_be_visible()
    assert read(prefix+'history:v1')==[]
    plan=page.evaluate('window.requests.at(-1)')
    assert plan['images']==[replacement_url,extra_url]
    assert '现代日系 2D 商业插画' in plan['prompt']
    assert '自然细微毛孔' not in plan['prompt']
    assert '校正后的背面与正侧面统一画法' in plan['prompt']
    expect(style).to_be_disabled()
    assert '一次生成一张横版等宽三格图片' in plan['prompt']
    assert '右格仅校正后正背面 180°' in plan['prompt'] and '删除无关背景、杂物' in plan['prompt']
    assert '脸型按用户指定：菱形脸' in plan['prompt']
    assert len(page.evaluate('window.requests'))==3
    for marker in ['马赛克、像素化、模糊','设计虚构五官','主动合理补全画外','不要求强行露出每个肢体','所有生成格都要从头顶到鞋底完整全身入镜','一次生成一张横版等宽三格图片']:
        assert marker in plan['prompt'], marker
    assert '不补画图外身体' not in plan['prompt']
    pending=read(prefix+'back-pending:v1')
    assert pending['inputs']['rear']['value']==replacement_url and pending['candidate']==triple_url
    # Reopen before accepting; no model request, original source and opt-in stay intact.
    page.goto('http://127.0.0.1:8129/')
    page.get_by_role('link',name='合成台 3：生成角色卡与三视图').click()
    expect(page.get_by_alt_text('模型返回的正面、左侧面、校正背面三格候选')).to_be_visible()
    expect(toggle).to_be_checked()
    assert page.evaluate('window.requests')==[]
    expect(accept).to_be_disabled()
    check=page.get_by_role('checkbox',name='我确认左、中、右分别只有正面',exact=False)
    expect(check).to_have_accessible_name('我确认左、中、右分别只有正面、人物左侧面、校正后正背面，生成格均完整全身、无跨格裁切、无复制的马赛克或本应可见的缺失肢体；可见形体／服饰及姿态与原背影一致，合理补全部位及自然遮挡可接受。')
    check.check(); accept.click()
    expect(page.get_by_text('合成台 3 的生成历史（1）',exact=True)).to_be_visible()
    item=read(prefix+'history:v1')[0]
    assert item['backReference']['correctRear'] is True
    assert item['backReference']['face']=='diamond'
    assert item['backReference']['stylePreset']=='clean_cel_anime'
    expect(style).to_contain_text('日系赛璐璐 · 干净线稿')
    payload=read(prefix+'back-input:'+item['id'])
    assert payload['inputs']['rear']['value']==replacement_url
    assert payload['candidate']==triple_url
    url=read(prefix+'result:'+item['id'])
    assert url==triple_url  # Provider PNG is kept, not replaced by uncorrected rear.
    assert pixels(url).crop((1024,0,1536,768)).tobytes()==corrected.tobytes()
    assert pixels(url).crop((1024,0,1536,768)).tobytes()!=replacement.tobytes()
    assert read(prefix+'back-pending:v1')==None and page.evaluate('window.requests')==[]
    # Manual archive keeps corrected tile and independent original source.
    page.get_by_role('button',name='收录到角色档案',exact=True).click()
    page.get_by_role('button',name='选择收录目标母版版本').click()
    page.get_by_role('button',name='选用 V1',exact=True).click()
    expect(page.get_by_role('checkbox',name='校正背面',exact=True)).to_be_checked()
    page.get_by_role('button',name='确认收录').click()
    expect(page.get_by_text('已收录所选视角，原母版和历史不变',exact=True)).to_be_visible()
    rows=allrows()
    archived=[v for k,v in rows.items() if k.startswith('android_character_archive:v1:asset:1:master:')][0]
    fixed=next(x for x in archived['views'] if x['angle']=='rear')
    before=archived['rearCorrectionSource']
    assert fixed['id']!=before['id']
    assert pixels(rows['android_character_archive:v1:image:'+fixed['id']]).tobytes()==corrected.tobytes()
    assert rows['android_character_archive:v1:image:'+before['id']]==replacement_url
    assert rows['android_studio2_personal_v1']['assets'][0]==asset
    # Archive UI clearly distinguishes its corrected rear from the original source.
    page.get_by_role('radio',name='造型母版').check()
    page.get_by_role('button',name='角色档案',exact=True).click()
    page.get_by_role('button',name='全身视角',exact=True).click()
    expect(page.get_by_text('校正前原背影',exact=True)).to_be_visible()
    expect(page.get_by_text('校正背面',exact=True)).to_be_visible()
    page.keyboard.press('Escape')
    # History restore restores explicit opt-in and all inputs, not a generation request.
    page.get_by_text('合成台 3 的生成历史（1）',exact=True).click()
    page.get_by_role('article').filter(has_text='背影补全三视图').get_by_role('button',name='更多操作').click()
    page.get_by_role('button',name='还原当时表单').click()
    expect(page.get_by_role('radio',name='背影生成三视图')).to_be_checked()
    expect(toggle).to_be_checked()
    expect(confirm_on).to_be_checked()
    assert page.get_by_label('脸型',exact=True).input_value()=='diamond'
    expect(style).to_contain_text('日系赛璐璐 · 干净线稿')
    assert page.get_by_label('图2 · 仅参考',exact=True).input_value()=='face'
    assert page.evaluate('window.requests')==[]
    toggle.uncheck()
    expect(confirm_off).not_to_be_checked()
    expect(page.get_by_role('button',name='生成正面／左侧面候选')).to_be_disabled()
    page.get_by_role('article').filter(has_text='背影补全三视图').get_by_role('button',name='更多操作').click()
    page.get_by_role('button',name='删除',exact=True).click()
    page.get_by_role('button',name='确认删除',exact=True).click()
    expect(page.get_by_text('合成台 3 的生成历史（0）',exact=True)).to_be_visible()
    assert read(prefix+'back-input:'+item['id'])==None
    assert read('android_character_archive:v1:image:'+before['id'])==replacement_url
    assert pixels(read('android_character_archive:v1:image:'+fixed['id'])).tobytes()==corrected.tobytes()
    assert page.evaluate('window.requests')==[]
    assert not errors,errors
    print('PASS rear correction opt-in/replacement/toggle resets, no extra calls, expected three panels and manual confirmation, pending recovery, corrected provider PNG kept, original separate, archive separation and history/delete isolation')
    browser.close()
