import assert from 'node:assert/strict'
import test from 'node:test'
import { CARD_ANGLES, cardContain, cardDetailBounds, cardLines, renderCharacterCard } from '../src/lib/characterCard.ts'

test('card places each original without stretching or cutting off the frame', () => {
  assert.deepEqual(cardContain(400,800,100,100,300,300), {x:175,y:100,width:150,height:300})
  assert.deepEqual(cardContain(800,400,0,0,300,300), {x:0,y:75,width:300,height:150})
  assert.deepEqual(cardDetailBounds(400,800,{x:0,y:1}), {size:124,x:0,y:676})
  assert.deepEqual(cardDetailBounds(400,800,{x:1,y:0}), {size:124,x:276,y:0})
  assert.deepEqual(cardLines('甲乙丙丁\n戊',2,s=>s.length), ['甲乙','丙丁','戊'])
})

test('missing views are labelled as such, without passing the mother image off as a view', () => {
  const paints=[], drawn=[]
  const ctx={fillRect(){},fillText(s){paints.push(s)},drawImage(im){drawn.push(im)},measureText(s){return {width:s.length*25}}}
  const portrait={naturalWidth:200,naturalHeight:300}
  const master={naturalWidth:250,naturalHeight:750}
  const back={naturalWidth:900,naturalHeight:1200}
  const old=globalThis.document
  globalThis.document={createElement(){return {getContext(){return ctx},toDataURL(){return 'test-png'}}}}
  try{
    assert.equal(renderCharacterCard({name:'原角色',version:2,description:'介绍',prompt:'备注',portrait,master,angles:{rear:back},details:{},colors:[]}), 'test-png')
    assert.equal(CARD_ANGLES.length,4)
    assert.deepEqual(drawn,[portrait,back,master])
    assert(paints.includes('母版缩览'))
    assert(paints.includes('45°'))
    assert.equal(paints.filter(s=>s==='未收录').length,6)
  }finally{globalThis.document=old}
})

test('only confirmed makeup text is rendered, in its own block', () => {
  const paints=[]
  const ctx={fillRect(){},fillText(s){paints.push(s)},drawImage(){},measureText(s){return {width:s.length*25}}}
  const old=globalThis.document
  globalThis.document={createElement(){return {getContext(){return ctx},toDataURL(){return 'test-png'}}}}
  try {
    const base={name:'角色',version:1,description:'',prompt:'',angles:{},details:{},colors:[]}
    renderCharacterCard({...base,makeup:'  '})
    assert(!paints.includes('妆容说明'))
    renderCharacterCard({...base,makeup:'眉形：平缓自然\n唇妆：未确认'})
    for (const value of ['妆容说明','眉形：平缓自然','唇妆：未确认']) assert(paints.includes(value))
  } finally {globalThis.document=old}
})
