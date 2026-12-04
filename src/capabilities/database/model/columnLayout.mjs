/** Presentation-only column preferences. Original indices remain authoritative for data and export. */
const layouts=new Map();
const validIndex=(i,count)=>Number.isInteger(i)&&i>=0&&i<count;
export function normalizeColumnLayout(layout,count) {
  const list=(value)=>Array.isArray(value)?[...new Set(value.filter(i=>validIndex(i,count)))]:[];
  const order=list(layout?.order);
  for(let i=0;i<count;i++)if(!order.includes(i))order.push(i);
  const hidden=list(layout?.hidden).slice(0,Math.max(0,count-1));
  const pinned=list(layout?.pinned).filter(i=>!hidden.includes(i)).slice(0,2);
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
  const indices=normal.order.filter(i=>!normal.hidden.includes(i));
  const ordered=[...indices.filter(i=>normal.pinned.includes(i)),...indices.filter(i=>!normal.pinned.includes(i))];
  let left=gutter;
  return ordered.map(index=>{
    const pinned=normal.pinned.includes(index);
    const width=normal.widths[index];
    const offset=pinned?left:null;
    if(pinned)left+=width;
    return {index,name:names[index],width,pinned,left:offset};
  });
}
export function gridColumnStyle(column,header=false){
  return {width:column.width+'px',minWidth:column.width+'px',maxWidth:column.width+'px',...(column.pinned?{position:'sticky',left:column.left+'px',zIndex:header?3:1}:{})};
}
