// Ephemeral, bounded read-only result snapshots. No persistence or native calls.
export const MAX_PINNED_RESULTS = 3;
export const PINNED_RESULT_BYTES = 8 * 1024 * 1024;
export function capturePinnedResult(existing,entry,maxBytes=PINNED_RESULT_BYTES){
  if(existing.length>=MAX_PINNED_RESULTS)throw Error('最多固定 3 个结果，请先关闭一个固定结果。');
  if(!entry.docId||!entry.connId||!entry.origin||!Array.isArray(entry.raw?.columns)||!entry.raw.columns.length||!Array.isArray(entry.raw?.rows))throw Error('当前结果没有可固定的数据列。');
  const serialized=JSON.stringify(entry);
  const bytes=new TextEncoder().encode(serialized).byteLength;
  if(bytes+existing.reduce((sum,item)=>sum+item.bytes,0)>maxBytes)throw Error('固定结果超过 8 MiB 会话预算，请先关闭其他结果或缩小查询范围。');
  return {...JSON.parse(serialized),bytes};
}

// A comparison refers to existing snapshots by identity. Missing sides stay
// missing until the user makes another explicit selection.
export function comparePinnedSides(pins,left,right){
  const a=pins.find(item=>item.id===left)||null;
  const b=left===right?null:pins.find(item=>item.id===right)||null;
  return {left:a,right:b};
}
