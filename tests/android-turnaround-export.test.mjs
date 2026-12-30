import assert from 'node:assert/strict'
import { test } from 'node:test'
import { turnaroundExportLayout, uniformHorizontalBands } from '../src/lib/androidTurnaroundExport.ts'

test('2:1 export preserves full image and aspect when no safe crop exists', () => {
  const f = turnaroundExportLayout({ width: 1536, height: 1024 })
  assert.deepEqual(f, { cropTop: 0, cropHeight: 1024, x: 192, y: 0, width: 1152, height: 768, trimmed: 0 })
  const g = turnaroundExportLayout({ width: 1536, height: 768 })
  assert.deepEqual(g, { cropTop: 0, cropHeight: 768, x: 0, y: 0, width: 1536, height: 768, trimmed: 0 })
  const wide = turnaroundExportLayout({ width: 1536, height: 512 })
  assert.equal(wide.cropHeight, 512)
  assert.equal(wide.y, 128)
  assert.equal(wide.width, 1536)
  assert.throws(() => turnaroundExportLayout({width:0,height:768}), /尺寸/)
})

test('only removes verified pure edge margins, not any additional content', () => {
  const f = turnaroundExportLayout({ width: 1536, height: 1024 }, { top: 260, bottom: 0 })
  assert.equal(f.trimmed, 256)
  assert.equal(f.cropTop, 256)
  assert.equal(f.cropHeight, 768)
  assert.equal(f.width, 1536)
  assert.equal(f.height, 768)
  const g = turnaroundExportLayout({ width: 1536, height: 1024 }, { top: 22, bottom: 12 })
  assert.equal(g.cropTop, 20)
  assert.equal(g.cropHeight, 994)
  assert.equal(g.trimmed, 30)
  assert.ok(g.x > 0)
  assert.equal(g.height, 768)
})

test('edge recognition is exact, full width, opaque and rejects uniform-only images', () => {
  const w = 5, h = 8
  const data = new Uint8ClampedArray(w*h*4)
  for (let i=0;i<data.length;i+=4) data.set([190,190,190,255],i)
  assert.deepEqual(uniformHorizontalBands(data,w,h), {top:0,bottom:0})
  // One pixel with only one channel one value different is content.
  data[2*w*4+4] = 189
  data[5*w*4+12] = 191
  assert.deepEqual(uniformHorizontalBands(data,w,h), {top:2,bottom:2})
  // A divider, outline, shadow or transparency at the first row blocks trimming.
  data[4] = 189
  data[(h-1)*w*4+3] = 254
  assert.deepEqual(uniformHorizontalBands(data,w,h), {top:0,bottom:0})
})
