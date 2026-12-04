/** Presentation-only column preferences. Original indices remain authoritative for data and export. */
const layouts=new Map();
const validIndex=(i,count)=>Number.isInteger(i)&&i>=0&&i<count;
export function normalizeColumnLayout(layout,count) {
  const list=(value)=>Array.isArray(value)?[...new Set(value.filter(i=>validIndex(i,count)))]:[];
  const order=list(layout?.order);
  const ordered=new Set(order);
  for(let i=0;i<count;i++)if(!ordered.has(i))order.push(i);
  const hidden=list(layout?.hidden).slice(0,Math.max(0,count-1));
  const hiddenSet=new Set(hidden);
  const pinned=list(layout?.pinned).filter(i=>!hiddenSet.has(i)).slice(0,2);
  const widths=Array.from({length:count},(_,i)=>{
    const value=Number(layout?.widths?.[i]);
    return Number.isFinite(value)?Math.max(72,Math.min(480,Math.round(value))):144;
  });
  return {order,hidden,pinned,widths};
}
export function readColumnLayout(key,count) { return normalizeColumnLayout(key?layouts.get(key):null,count); }
export function saveColumnLayout(key,layout,count) {
  const next=normalizeColumnLayout(layout,count);
  if(key){layouts.delete(key);layouts.set(key,next);while(layouts.size>32)layouts.delete(layouts.keys().next().value);}
  return normalizeColumnLayout(next,count);
}
export function moveLayoutColumn(layout,from,to,count) {
  const next=normalizeColumnLayout(layout,count);
  if(!validIndex(from,count)||!validIndex(to,count)||from===to)return next;
  const at=next.order.indexOf(to);next.order=next.order.filter(i=>i!==from);next.order.splice(at,0,from);return next;
}
export function gridColumns(names,layout,gutter=78) {
  const normal=normalizeColumnLayout(layout,names.length);
  const hidden=new Set(normal.hidden),pinnedIndices=new Set(normal.pinned);
  const indices=normal.order.filter(i=>!hidden.has(i));
  const ordered=[...indices.filter(i=>pinnedIndices.has(i)),...indices.filter(i=>!pinnedIndices.has(i))];
  let left=gutter;
  return ordered.map(index=>{
    const pinned=pinnedIndices.has(index);
    const width=normal.widths[index];
    const offset=pinned?left:null;
    if(pinned)left+=width;
    return {index,name:names[index],width,pinned,left:offset};
  });
}
export function gridColumnStyle(column,header=false){
  return {width:column.width+'px',minWidth:column.width+'px',maxWidth:column.width+'px',...(column.pinned?{position:'sticky',left:column.left+'px',zIndex:header?3:1}:{})};
}
