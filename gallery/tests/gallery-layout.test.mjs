import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planMasonry,newWorks,swipeAction} from '../public/gallery-layout.js';

test('masonry inserts API order into shortest column, resolving equal heights to the left',()=>{
 const heights=[300,100,80,280,120,180];
 const result=planMasonry(heights.map(height=>({height})),2,10);
 assert.deepEqual(result.placements,[{column:0,top:0},{column:1,top:0},{column:1,top:110},{column:1,top:200},{column:0,top:310},{column:0,top:440}]);
 assert.equal(result.height,620);
});
test('append preserves prior assignments and positions; later image size updates stay in their column',()=>{
 const items=[150,400,160,110].map(height=>({height}));
 const initial=planMasonry(items,2,10);
 const assigned=items.map((item,i)=>({...item,column:initial.placements[i].column}));
 const append=planMasonry([...assigned,...[100,90,130,200,170].map(height=>({height}))],2,10);
 assert.deepEqual(append.placements.slice(0,items.length),initial.placements);
 assert.equal(new Set(append.placements.slice(items.length).map(x=>x.column)).size,2);
 const loaded=assigned.map((item,i)=>i===0?{...item,height:item.height+75}:item);
 assert.deepEqual(planMasonry(loaded,2,10).placements.map(x=>x.column),initial.placements.map(x=>x.column));
});
test('column-count reset distributes cards chronologically for tablet or desktop',()=>{
 const items=[150,300,220,150,130,200,170].map(height=>({height}));
 const r=planMasonry(items,3,18);
 assert.deepEqual(r.placements.slice(0,3),[{column:0,top:0},{column:1,top:0},{column:2,top:0}]);
 assert.ok(r.placements.every((p,i)=>i===0||p.top>=r.placements[i-1].top));
 assert.equal(planMasonry([],2,18).height,0);
});
test('offset-pagination duplicates are removed in original API chronology, without sorting or reusing IDs',()=>{
 const w=id=>({id});
 assert.deepEqual(newWorks([w('newest'),w('second')],[w('second'),w('third'),w('third'),w('older')]),[w('third'),w('older')]);
});
test('touch thresholds distinguish horizontal directions, down and ambiguous or too-short moves',()=>{
 assert.equal(swipeAction(-70,12),'next');
 assert.equal(swipeAction(75,-20),'previous');
 assert.equal(swipeAction(5,90),'close');
 for(const [x,y] of [[30,8],[80,80],[10,-110],[0,30],[70,62],[56,42]])assert.equal(swipeAction(x,y),null);
});
