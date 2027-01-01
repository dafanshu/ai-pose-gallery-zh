// Keep placement independent of the DOM so chronological append and swipe
// semantics can be verified without loading a single image or calling an API.
export function planMasonry(items, columnCount, gap) {
 const heights=Array(columnCount).fill(0);
 const placements=items.map(item=>{
  // Already placed cards keep their columns; only a column-count change resets
  // assignments. A newly appended card goes to the shortest column (left tie).
  const column=Number.isInteger(item.column)&&item.column>=0&&item.column<columnCount
   ?item.column:heights.indexOf(Math.min(...heights));
  const top=heights[column];
  heights[column]+=item.height+gap;
  return {column,top};
 });
 return {placements,height:Math.max(0,...heights.map(h=>h-gap))};
}
export function newWorks(existing, incoming) {
 const ids=new Set(existing.map(w=>w.id));
 return incoming.filter(w=>{
  if(ids.has(w.id))return false;
  ids.add(w.id);return true;
 });
}
export function swipeAction(dx,dy) {
 const x=Math.abs(dx),y=Math.abs(dy);
 if(x>=56&&x>y*1.35)return dx<0?'next':'previous';
 if(dy>=76&&y>x*1.35)return 'close';
 return null;
}
