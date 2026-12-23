import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {sharedComparisonFrameHeight} from '../src/lib/comparisonReferences.ts'
test('agent comparison overlay uses equal image frame height, not stretch or crop',()=>{
 const pane={width:170,height:560}
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:{width:500,height:500},pane}]),170)
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:{width:300,height:600},pane}]),340)
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:{width:300,height:600},pane:{width:120,height:200}}]),200)
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:undefined,pane}]),undefined)
 assert.equal(sharedComparisonFrameHeight([{image:{width:300,height:600},pane},{image:{width:0,height:0},pane}]),undefined)
})

test('agent pair uses the same on-image divider mode as Studio 1 without the visible bottom range',()=>{
 const source=readFileSync(new URL('../src/components/common/ReferenceComparisonDialog.tsx',import.meta.url),'utf8')
 assert.match(source,/wholeBody \|\| pair \? 'slider' : 'side'/)
 assert.match(source,/<ComparisonHandle split={split} onSplit={setSplit}/)
 assert.match(source,/pair \? "sr-only focus-within:not-sr-only"/)
})
