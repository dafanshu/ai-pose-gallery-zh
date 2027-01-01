# Synthetic fixtures and isolated browser only. Requires built Android frontend and Playwright.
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
rear_url, extra_url, duo_url = png(rear), png(extra), png(duo)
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
    page=ctx.new_page(); errors=[]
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
    expect(page.get_by_role('button',name='生成三视图',exact=True)).to_be_enabled()
    page.get_by_role('radio',name='背影生成三视图').check()
    style=page.get_by_role('combobox',name='画风预设',exact=True)
    expect(style).to_contain_text('无预设（跟随参考图）')
    generate=page.get_by_role('button',name='生成正面／左侧面候选')
    expect(generate).to_be_disabled()
    page.evaluate('(url)=>window.pickQueue.push(url)',rear_url)
    page.get_by_role('button',name='从相册选择背影').click()
    confirm=page.get_by_role('checkbox',name='我确认图1是单人正后方',exact=False)
    expect(confirm).to_be_enabled(); expect(generate).to_be_disabled()
    confirm.check()
    expect(generate).to_be_enabled()
    # Invalid geometry: no silent history, no automatic retry.
    page.evaluate('(url)=>window.mockOutput=url',invalid_url)
    generate.click()
    expect(page.get_by_text('候选图不是约定的横版双格',exact=False)).to_be_visible()
    expect(page.get_by_role('button',name='确认并排版三视图（不再生图）')).to_be_disabled()
    assert read(prefix+'history:v1')==[]
    assert len(page.evaluate('window.requests'))==1
    assert page.evaluate('window.requests[0].images')==[rear_url]
    assert read(prefix+'back-pending:v1')['candidate']==invalid_url
    page.get_by_role('button',name='放弃候选',exact=True).click()
    page.get_by_role('button',name='确认放弃',exact=True).click()
    expect(generate).to_be_enabled()
    assert read(prefix+'back-pending:v1')==None
    page.get_by_label('脸型',exact=True).select_option('diamond')
    style.click()
    page.get_by_role('option',name='写实人像写真',exact=True).click()
    expect(style).to_contain_text('写实人像写真')
    page.evaluate('(url)=>window.pickQueue.push(url)',extra_url)
    page.get_by_role('button',name='从相册添加参考').click()
    page.get_by_label('图2 · 仅参考',exact=True).select_option('face')
    expect(generate).to_be_enabled()
    page.evaluate('(url)=>window.mockOutput=url',duo_url)
    generate.click()
    expect(page.get_by_alt_text('正面、左侧面、原背影等高预览')).to_be_visible()
    assert read(prefix+'history:v1')==[]
    plan=page.evaluate('window.requests.at(-1)')
    assert plan['images']==[rear_url,extra_url]
    assert '写实人像写真' in plan['prompt'] and '避免磨皮、美颜滤镜、蜡像感、塑料反光' in plan['prompt']
    assert '右格仍本地等比显示原背影' in plan['prompt']
    expect(style).to_be_disabled()
    assert '脸型按用户指定：菱形脸' in plan['prompt'] and '图2：只采用脸部身份' in plan['prompt']
    assert len(page.evaluate('window.requests'))==2
    pre=page.get_by_alt_text('正面、左侧面、原背影等高预览').evaluate('(im)=>im.decode().then(()=>im.src)')
    result=pixels(pre)
    assert result.size==(1536,768)
    assert result.crop((0,0,512,768)).tobytes()==front.tobytes()
    assert result.crop((512,0,1024,768)).tobytes()==left.tobytes()
    assert result.crop((1024,0,1536,768)).tobytes()==rear.tobytes()
    accept=page.get_by_role('button',name='确认并排版三视图（不再生图）')
    expect(accept).to_be_disabled()
    page.get_by_role('checkbox',name='我确认左半格只有正面',exact=False).check()
    # Reopen the normal entry before confirming; raw candidate is durable, no auto-generation.
    page.goto('http://127.0.0.1:8129/')
    page.get_by_role('link',name='合成台 3：生成角色卡与三视图').click()
    expect(page.get_by_alt_text('正面、左侧面、原背影等高预览')).to_be_visible()
    assert page.evaluate('window.requests')==[]
    accept=page.get_by_role('button',name='确认并排版三视图（不再生图）')
    expect(accept).to_be_disabled()
    page.get_by_role('checkbox',name='我确认左半格只有正面',exact=False).check()
    accept.click()
    expect(page.get_by_text('合成台 3 的生成历史（1）',exact=True)).to_be_visible()
    history=read(prefix+'history:v1'); item=history[0]
    assert item['backReference']['face']=='diamond'
    assert item['backReference']['stylePreset']=='realistic'
    expect(style).to_contain_text('写实人像写真')
    payload=read(prefix+'back-input:'+item['id'])
    assert payload['inputs']['rear']['value']==rear_url
    assert payload['candidate']==duo_url
    assert read(prefix+'result:'+item['id'])==pre
    assert page.evaluate('window.requests')==[]
    assert read(prefix+'back-pending:v1')==None
    # Archive manually into the existing asset, keeping independent original bytes.
    page.get_by_role('button',name='收录到角色档案',exact=True).click()
    page.get_by_role('button',name='选择收录目标母版版本').click()
    page.get_by_role('button',name='选用 V1',exact=True).click()
    page.get_by_role('button',name='确认收录').click()
    expect(page.get_by_text('已收录所选视角，原母版和历史不变',exact=True)).to_be_visible()
    rows=allrows()
    archive=[v for k,v in rows.items() if k.startswith('android_character_archive:v1:asset:1:master:')][0]
    rear_saved=next(x for x in archive['views'] if x['angle']=='rear')['id']
    assert rows['android_character_archive:v1:image:'+rear_saved]==rear_url
    assert rows['android_studio2_personal_v1']['assets'][0]==asset
    # Change draft style, then restore the exact saved style without requesting again.
    style.click()
    page.get_by_role('option',name='无预设（跟随参考图）',exact=True).click()
    expect(style).to_contain_text('无预设（跟随参考图）')
    # Restore history and verify no request. Delete history only; archive and draft kept.
    page.get_by_role('radio',name='造型母版').check()
    page.get_by_text('合成台 3 的生成历史（1）',exact=True).click()
    page.get_by_role('article').filter(has_text='背影补全三视图').get_by_role('button',name='更多操作').click()
    page.get_by_role('button',name='还原当时表单').click()
    expect(page.get_by_role('radio',name='背影生成三视图')).to_be_checked()
    assert page.get_by_label('脸型',exact=True).input_value()=='diamond'
    expect(style).to_contain_text('写实人像写真')
    assert page.get_by_label('图2 · 仅参考',exact=True).input_value()=='face'
    assert page.evaluate('window.requests')==[]
    page.get_by_role('article').filter(has_text='背影补全三视图').get_by_role('button',name='更多操作').click()
    page.get_by_role('button',name='删除',exact=True).click()
    page.get_by_role('button',name='确认删除',exact=True).click()
    expect(page.get_by_text('合成台 3 的生成历史（0）',exact=True)).to_be_visible()
    assert read(prefix+'back-input:'+item['id'])==None
    assert read('android_character_archive:v1:image:'+rear_saved)==rear_url
    assert read(prefix+'back-draft:v1')['rear']['value']==rear_url
    # Partial rear and pixelated optional face reference; synthetic profile
    # intentionally has a naturally occluded far arm.
    crop,mosaic,full_front,full_left,full_rear,full_duo,_=completion_stress()
    crop_url,mosaic_url,full_duo_url=png(crop),png(mosaic),png(full_duo)
    page.evaluate('(url)=>window.pickQueue.push(url)',crop_url)
    page.get_by_role('button',name='更换背影',exact=True).click()
    page.get_by_role('checkbox',name='我确认图1是单人正后方',exact=False).check()
    page.get_by_role('button',name='移除图2',exact=True).click()
    page.evaluate('(url)=>window.pickQueue.push(url)',mosaic_url)
    page.get_by_role('button',name='从相册添加参考').click()
    page.get_by_label('图2 · 仅参考',exact=True).select_option('face')
    page.evaluate('(url)=>window.mockOutput=url',full_duo_url)
    generate.click()
    expect(page.get_by_alt_text('正面、左侧面、原背影等高预览')).to_be_visible()
    requests=page.evaluate('window.requests')
    assert len(requests)==1 and requests[0]['images']==[crop_url,mosaic_url]
    for marker in ['马赛克、像素化、模糊','设计虚构五官','主动合理补全画外','不要求强行露出每个肢体','所有生成格都要从头顶到鞋底完整全身入镜','绝不要求模型重绘或输出第三格']:
        assert marker in requests[0]['prompt'], marker
    assert '不补画图外身体' not in requests[0]['prompt']
    check=page.get_by_role('checkbox',name='我确认左半格只有正面',exact=False)
    expect(check).to_have_accessible_name('我确认左半格只有正面、右半格只有左侧面，两生成格均完整全身、无跨格裁切、无复制的马赛克或本应可见的缺失肢体；可见形体／服饰及姿态与原背影一致，合理补全部位及自然遮挡可接受（第三格为原背影）。')
    expect(accept).to_be_disabled()
    pending=read(prefix+'back-pending:v1')
    assert pending['inputs']['rear']['value']==crop_url and pending['candidate']==full_duo_url
    pre=page.get_by_alt_text('正面、左侧面、原背影等高预览').evaluate('(im)=>im.decode().then(()=>im.src)')
    image=pixels(pre)
    # Common height 576, front/profile width 384 centered in each 512-pixel
    # pane, source rear width 512 so original tile is unscaled.
    assert image.size==(1536,576)
    assert image.crop((1024,0,1536,576)).tobytes()==crop.tobytes()
    for x in [0,511,512,1023]:
        assert image.getpixel((x,0))==(237,236,234)
    check.check(); accept.click()
    expect(page.get_by_text('合成台 3 的生成历史（1）',exact=True)).to_be_visible()
    item=read(prefix+'history:v1')[0]
    assert read(prefix+'back-input:'+item['id'])['inputs']['rear']['value']==crop_url
    assert read(prefix+'result:'+item['id'])==pre
    assert len(page.evaluate('window.requests'))==1
    assert not errors, errors
    print('PASS independent back mode: single ref, invalid candidate no save/retry, multi-reference role order, checked composition, exact rear and candidate bytes, manual archive, restore without request, deletion isolation; synthetic partial rear/mosaic and natural profile one-request completeness contract')
    browser.close()
