import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sharedComparisonFrameHeight} from '../src/lib/comparisonReferences.ts'
test('agent comparison uses equal image frame height, not stretch or crop',()=>{
 const pane={width:170,height:560}
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:{width:500,height:500},pane}]),170)
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:{width:300,height:600},pane}]),340)
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:{width:300,height:600},pane:{width:120,height:200}}]),200)
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:undefined,pane}]),undefined)
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:{width:0,height:0},pane}]),undefined)
})
