// Run against a served Android web build using Playwright (provided by the test environment).
import assert from 'node:assert/strict'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true })
  await page.addInitScript(() => {
    const raster = (w, h, draw) => {
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      draw(c.getContext('2d'))
      return c.toDataURL('image/png')
    }
    window.original = raster(320, 550, ctx => {
      ctx.fillStyle = '#ddd'; ctx.fillRect(0, 0, 320, 550)
      ctx.fillStyle = '#172728'; ctx.fillRect(98, 275, 36, 207); ctx.fillRect(181, 275, 36, 224)
      ctx.fillStyle = '#222'; ctx.fillRect(88, 482, 55, 16); ctx.fillRect(175, 499, 55, 17)
      ctx.fillStyle = '#fff'; ctx.fillRect(92, 133, 137, 145)
    })
    window.calls = []
    window.wrongSize = true
    window.Capacitor = { getPlatform: () => 'android', Plugins: { RoleStudio: {
      keyStatus: async () => ({ configured: true }),
      pickImage: async () => ({ dataUrl: window.original, name: 'original.png' }),
      editGarment: async request => {
        window.calls.push(request)
        const [w, h] = request.size.split('x').map(Number)
        // An adversarial mock changes every pixel, including shoes and the floor.
        return { dataUrl: raster(window.wrongSize ? 1 : w, window.wrongSize ? 1 : h, ctx => {
          ctx.fillStyle = '#f5003a'; ctx.fillRect(0, 0, w, h)
        }) }
      },
      saveImage: async request => { window.saved = request },
    } } }
  })
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:4188/')
  await page.locator('summary').filter({ hasText: '附加参考图' }).click()
  await page.getByRole('button', { name: '从相册添加参考图' }).click()
  await page.getByRole('button', { name: '设为整图体型基准' }).click()
  await page.getByRole('button', { name: '用原图局部换装' }).click()
  const dialog = page.getByRole('dialog', { name: '原图局部换装' })
  await dialog.getByText('款式文字').locator('textarea').fill('将下装改为蓝色长裤')
  await dialog.getByRole('checkbox').check()
  const submit = dialog.getByRole('button', { name: '生成并回贴', exact: true })
  assert.equal(await submit.isDisabled(), true)
  const overlay = dialog.locator('canvas')
  await overlay.scrollIntoViewIfNeeded()
  const draw = async (points, pointerId) => {
    const box = await overlay.boundingBox()
    assert.ok(box)
    for (const [i, p] of points.entries()) {
      if (i === 0) await pointer.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + p[0] * box.width, y: box.y + p[1] * box.height, id: pointerId }] })
      else await pointer.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + p[0] * box.width, y: box.y + p[1] * box.height, id: pointerId }] })
    }
    await pointer.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const pointer = await page.context().newCDPSession(page)
  await draw([[.36,.50],[.36,.70],[.36,.83]],1)
  await draw([[.62,.50],[.62,.70],[.62,.84]],2)
  await dialog.getByRole('button', { name: '橡皮' }).click()
  await overlay.scrollIntoViewIfNeeded()
  await draw([[.36,.70]],3)
  // Take UI preview pixels as the expected local mask (fixture is below preview size limit).
  const overlayPng = await overlay.evaluate(node => node.toDataURL('image/png'))
  assert.equal(await submit.isEnabled(), true)
  await submit.click()
  await dialog.getByRole('alert').getByText(/画布尺寸与请求不符/).waitFor()
  assert.equal(await dialog.getByRole('button', { name: '保存到相册' }).count(), 0)
  await page.evaluate(() => { window.wrongSize = false })
  await submit.click()
  await dialog.getByRole('button', { name: '保存到相册' }).click()
  const audit = await page.evaluate(async preview => {
    const read = async src => {
      const img = new Image()
      img.src = src
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      return { w: canvas.width, h: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data }
    }
    const [before, after, mask, providerMask] = await Promise.all([
      read(window.original), read(window.saved.dataUrl), read(preview), read(window.calls[1].mask),
    ])
    let outsideChanged = 0, insideChanged = 0, lowerAreaChanged = 0
    for (let i = 0; i < before.data.length; i += 4) {
      if ([0, 1, 2, 3].some(k => before.data[i+k] !== after.data[i+k])) {
        if (i / 4 >= before.w * 482) lowerAreaChanged++
        if (mask.data[i+3]) insideChanged++
        else outsideChanged++
      }
    }
    return { dimensions: [after.w, after.h], outsideChanged, insideChanged, lowerAreaChanged,
      erased: mask.data[(385 * mask.w + 115) * 4 + 3] === 0,
      calls: window.calls.length,
      providerMask: [providerMask.w, providerMask.h], hasTransparent: providerMask.data.some((x,i) => i%4 === 3 && x === 0),
      hasIdentity: 'identity' in window.calls[1], dataUrlSaved: window.saved.dataUrl.startsWith('data:image/png;base64,') }
  }, overlayPng)
  assert.deepEqual(audit.dimensions, [320, 550])
  assert.equal(audit.outsideChanged, 0)
  assert.ok(audit.insideChanged > 1000)
  assert.equal(audit.lowerAreaChanged, 0)
  assert.equal(audit.erased, true)
  assert.equal(audit.calls, 2)
  assert.deepEqual(audit.providerMask, [1024, 1536])
  assert.ok(audit.hasTransparent)
  assert.equal(audit.hasIdentity, false)
  assert.ok(audit.dataUrlSaved)
  await dialog.getByRole('slider', { name: '原图与换装结果对比' }).press('Home')
  assert.equal(await dialog.getByRole('slider', { name: '原图与换装结果对比' }).inputValue(), '0')
  await dialog.getByRole('slider', { name: '原图与换装结果对比' }).press('End')
  assert.equal(await dialog.getByRole('slider', { name: '原图与换装结果对比' }).inputValue(), '100')
  console.log(audit)
} finally {
  await browser.close()
}
