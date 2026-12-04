/** Presentation-only directory pagination; native listing and authorization are unchanged. */
export const TREE_PAGE_SIZE = 200;
export function treePageCount(length, size = TREE_PAGE_SIZE) {
  return Math.max(1, Math.ceil(length / size));
}
export function treePageForIndex(index, length, size = TREE_PAGE_SIZE) {
  if (!Number.isInteger(index) || index < 0 || index >= length) return null;
  return Math.floor(index / size);
}
export function treePageSlice(entries, page, size = TREE_PAGE_SIZE) {
  const current = Math.max(0, Math.min(treePageCount(entries.length, size)-1, Number.isInteger(page)?page:0));
  return entries.slice(current*size,(current+1)*size);
}

/** Only flatten already loaded and expanded directories; no native IO.
 * The cap prevents pathological scroll geometry, with an explicit fallback.
 */
export const VIRTUAL_TREE_ROW_HEIGHT=34;
export const MAX_VIRTUAL_TREE_ROWS=150000;
export function flattenVisibleTree(roots,children,expanded,loading,errors,limit=MAX_VIRTUAL_TREE_ROWS){
  const rows=[],seen=new Set(),stack=[...roots].reverse().map(entry=>({kind:'entry',entry,depth:0,key:'entry:'+entry.path}));
  while(stack.length&&rows.length<limit){
    const row=stack.pop();
    if(row.kind==='entry'){
      const entry=row.entry;
      if(seen.has(entry.path))continue;
      seen.add(entry.path);rows.push(row);
      if(!entry.is_dir||!expanded.has(entry.path))continue;
      const descendants=children.get(entry.path)||[];
      const status=loading.has(entry.path)?'loading':errors.has(entry.path)?'error':descendants.length?'':'empty';
      if(status)stack.push({kind:status,parent:entry.path,depth:row.depth+1,key:'status:'+entry.path,text:status==='error'?String(errors.get(entry.path)):status==='loading'?'加载中…':'(空目录)'});
      if(!status)for(let i=descendants.length-1;i>=0;i--){
        const child=descendants[i];stack.push({kind:'entry',entry:child,depth:row.depth+1,key:'entry:'+child.path});
      }
    }else rows.push(row);
  }
  return {rows,limited:stack.length>0};
}
export function treeViewportRange(length,top,height,rowHeight=VIRTUAL_TREE_ROW_HEIGHT,overscan=8){
  const n=Math.max(0,length),scroll=Math.max(0,Number.isFinite(top)?top:0);
  const visible=Math.max(1,Math.ceil(Math.max(0,Number.isFinite(height)?height:0)/rowHeight));
  const first=Math.min(Math.max(0,n-1),Math.floor(scroll/rowHeight));
  return {start:Math.max(0,first-overscan),end:Math.min(n,first+visible+overscan+1)};
}
export function treeRenderIndices(range,pinnedIndex,length){
  const indices=Array.from({length:Math.max(0,range.end-range.start)},(_,i)=>range.start+i);
  for(const index of Array.isArray(pinnedIndex)?pinnedIndex:[pinnedIndex]){
    if(Number.isInteger(index)&&index>=0&&index<length&&!indices.includes(index))indices.push(index);
  }
  return indices.sort((a,b)=>a-b);
}
