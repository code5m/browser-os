/** UI-only result selection; never reads additional database rows or changes write authority. */
export function nextColumnOrder(current, column, append = false, limit = 8) {
  const old = current.find(item => item.column === column);
  const next = {column, descending: old ? !old.descending : false};
  if (!append) return [next];
  if (old) return current.map(item => item.column === column ? next : item);
  if (current.length >= limit) return current;
  return [...current, next];
}
export function sortResultRows(rows, order, compare) {
  return order.length ? [...rows].sort((a,b) => {
    for (const item of order) {
      const diff = compare(a[item.column],b[item.column]) * (item.descending ? -1 : 1);
      if (diff) return diff;
    }
    return 0;
  }) : rows;
}
export function projectResultExport(columns, rows, indices) {
  if (!indices.length || new Set(indices).size !== indices.length ||
      indices.some(i => !Number.isInteger(i) || i < 0 || i >= columns.length)) throw new Error('DB_EXPORT_COLUMN_SCOPE_INVALID');
  return {columns: indices.map(i => columns[i]), rows: rows.map(row => indices.map(i => row[i]))};
}
export function revertDraftCell(document, rowId, column) {
  const draft = document?.edits?.[rowId];
  if (!draft || !Object.prototype.hasOwnProperty.call(draft,column)) return false;
  delete draft[column];
  if (!Object.keys(draft).length) delete document.edits[rowId];
  return true;
}

/** Read-only display retains original value and never changes the editor draft. */
export function describeGridValue(value, type = '') {
  if (value === null || value === undefined) return {type: type ? type+' / NULL' : 'NULL', text:'NULL', formatted:null};
  const text = typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);
  let formatted=null;
  if (typeof text === 'string' && text.length <= 65536 && /^\s*[\[{]/.test(text)) {
    try { JSON.parse(text); formatted=prettyJsonLexemes(text); } catch { /* Non-JSON remains verbatim. */ }
  }
  return {type:type?(type+(text===''?' / 空字符串':'')):(typeof value+(text===''?' / 空字符串':'')),text,formatted};
}
export function gridNeighbour(row, column, key, widths, ctrl = false) {
  if(!widths.length)return null;
  if(key==='Home'||key==='End'){
    const r=ctrl?(key==='Home'?0:widths.length-1):row;
    return widths[r]>0?[r,key==='Home'?0:widths[r]-1]:null;
  }
  const nextRow = key==='ArrowUp'?row-1:key==='ArrowDown'?row+1:row;
  const nextColumn = key==='ArrowLeft'?column-1:key==='ArrowRight'?column+1:column;
  if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(key) || nextRow<0 || nextRow>=widths.length || nextColumn<0 || nextColumn>=widths[nextRow]) return null;
  return [nextRow,nextColumn];
}
// Read at most the current and destination row. The former implementation
// enumerated every rendered cell for every arrow key, including wide pages.
export function gridCellDestination(body,row,cell,key,ctrl=false) {
  const rows=body.rows;
  const source=Array.from(row.cells).filter(item=>item.hasAttribute('data-db-cell'));
  const column=source.indexOf(cell);
  const index=row.sectionRowIndex;
  if(column<0||index<0||rows[index]!==row)return null;
  if(key==='ArrowLeft')return source[column-1]||null;
  if(key==='ArrowRight')return source[column+1]||null;
  if(!ctrl&&key==='Home')return source[0]||null;
  if(!ctrl&&key==='End')return source[source.length-1]||null;
  const direction=key==='Home'||key==='ArrowDown'?1:-1;
  const first=ctrl?(key==='Home'?0:rows.length-1):index+direction;
  for(let at=first;at>=0&&at<rows.length;at+=direction){
    const candidates=Array.from(rows[at].cells).filter(item=>item.hasAttribute('data-db-cell'));
    if(!candidates.length)continue;
    if(ctrl)return candidates[key==='Home'?0:candidates.length-1]||null;
    return candidates[column]||null;
  }
  return null;
}
export function moveGridFocus(event) {
  if (event.target!==event.currentTarget || event.altKey || event.metaKey || event.shiftKey ||
      !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(event.key) ||
      (event.ctrlKey&&!['Home','End'].includes(event.key))) return false;
  const cell=event.currentTarget;
  const row=cell.closest('tr'), body=row?.closest('tbody');
  if (!row||!body||!cell.hasAttribute('data-db-cell')) return false;
  event.preventDefault();event.stopPropagation();
  gridCellDestination(body,row,cell,event.key,event.ctrlKey)?.focus();
  return true;
}
// One Tab stop among data cells; row actions, selection and header controls
// remain separate native controls. Never move focus from an editor or toolbar.
const gridBindings=new WeakMap();
function syncRovingCells(root,state,preferred){
  const cells=Array.from(root.querySelectorAll('[data-db-cell]'));
  const focused=root.ownerDocument.activeElement;
  const target=cells.includes(preferred)?preferred:cells.includes(focused)?focused:
    cells.includes(state.active)?state.active:cells.find(cell=>cell.dataset.cellKey===state.key)||cells[0];
  for(const cell of cells){const index=cell===target?0:-1;if(cell.tabIndex!==index)cell.tabIndex=index;}
  state.active=target||null;
  state.key=target?.dataset.cellKey||'';
}
export const rovingCells={
  mounted(root){
    const state={active:null,key:'',listener:null};
    state.listener=event=>{
      const cell=event.target.closest?.('[data-db-cell]');
      if(!cell||!root.contains(cell))return;
      // The directive's mount/update already establishes a single Tab stop.
      // Focus changes only need to demote the old cell and promote the new one.
      if(state.active&&state.active!==cell)state.active.tabIndex=-1;
      cell.tabIndex=0;state.active=cell;state.key=cell.dataset.cellKey||'';
    };
    gridBindings.set(root,state);root.addEventListener('focusin',state.listener);
    syncRovingCells(root,state);
  },
  updated(root){const state=gridBindings.get(root);if(state)syncRovingCells(root,state);},
  beforeUnmount(root){const state=gridBindings.get(root);if(state)root.removeEventListener('focusin',state.listener);gridBindings.delete(root);}
};
// Only retain UI metadata for an exact result object. A replacement native
// result (even with the same SQL) cannot inherit selections from old rows.
const resultViews=new WeakMap();
export function rememberResultView(owner,result,state){
  if(typeof owner==='string'&&owner&&result&&typeof result==='object')resultViews.set(result,{owner,state});
}
export function readResultView(owner,result){
  const saved=result&&typeof result==='object'?resultViews.get(result):null;
  return saved?.owner===owner?saved.state:null;
}
export function restoreGridTabStop(root,key){
  const state=gridBindings.get(root);
  if(!state||!key)return false;
  const cell=Array.from(root.querySelectorAll('[data-db-cell]')).find(item=>item.dataset.cellKey===key);
  if(!cell)return false;
  syncRovingCells(root,state,cell);
  return true;
}
/** Keep a wide result page within a bounded rendered cell budget; no query or export changes. */
export function boundedGridPageSize(requested,columns,budget=4096) {
  const size=Number.isInteger(requested)&&requested>0?requested:50;
  return Math.max(1,Math.min(size,Math.floor(budget/Math.max(1,columns))));
}
/** Only map statements to returned rows when the bridge returns a complete ordered batch. */
export function resultSourceStatements(statements, count) {
  return Array.isArray(statements)&&Number.isInteger(count)&&count>0&&statements.length===count
    ? statements.slice() : [];
}

// Format only whitespace between tokens, never parse and reserialize numeric values.
export function prettyJsonLexemes(text) {
  let output='',depth=0,quoted=false,escaped=false;
  const indent=()=> '\n'+'  '.repeat(depth);
  for(let i=0;i<text.length;i++){
    if(output.length>262144||depth>64)throw new Error('DB_JSON_PRETTY_LIMIT');
    const c=text[i];
    if(quoted){output+=c;if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}
    if(/\s/.test(c))continue;
    if(c==='"'){quoted=true;output+=c;continue;}
    if(c==='{'||c==='['){output+=c;depth++;let j=i+1;while(j<text.length&&/\s/.test(text[j]))j++;const next=text[j];if(next!=='}'&&next!==']')output+=indent();}
    else if(c==='}'||c===']'){depth=Math.max(0,depth-1);if(!output.endsWith('{')&&!output.endsWith('['))output+=indent();output+=c;}
    else if(c===',')output+=c+indent();else if(c===':')output+=': ';else output+=c;
  }
  if(output.length>262144)throw new Error('DB_JSON_PRETTY_LIMIT');
  return output;
}

// Page the combined presentation, not the underlying native read/transaction.
// Original rows always precede new drafts. All originals remain exportable,
// and every inserted draft remains reachable without rendering all at once.
export function draftPage(rawRows,inserts,requestedPage,pageSize) {
  const size=Math.max(1,Math.floor(Number(pageSize)||1));
  const total=rawRows.length+inserts.length;
  const count=Math.max(1,Math.ceil(total/size));
  const page=Math.max(0,Math.min(count-1,Math.floor(Number(requestedPage)||0)));
  const start=page*size,end=Math.min(total,start+size);
  return {page,count,start,end,total,
    raw:rawRows.slice(Math.min(start,rawRows.length),Math.min(end,rawRows.length)),
    inserts:inserts.slice(Math.max(0,start-rawRows.length),Math.max(0,end-rawRows.length))};
}

/** Maintain lazy record-tree expansion without mutating the source row. */
export function nextExpandedRows(current,key,expanded){
  if(current.has(key)===expanded)return current;
  const next=new Set(current);if(expanded)next.add(key);else next.delete(key);return next;
}


// All page selection operations accept only the visible, supplied row IDs.
export function pageSelectionState(selected,keys){
  const ids=[...new Set(keys)];
  const count=ids.filter(key=>selected.has(key)).length;
  return {all:ids.length>0&&count===ids.length,partial:count>0&&count<ids.length,count};
}
export function updatePageSelection(selected,keys,checked){
  const next=new Set(selected);
  for(const key of keys){if(checked)next.add(key);else next.delete(key);}
  return next;
}
export function gridPageBounds(total,size,requested){
  total=Number.isSafeInteger(total)&&total>=0?total:0;
  size=Number.isSafeInteger(size)&&size>0?size:1;
  const count=Math.max(1,Math.ceil(total/size));
  const page=Math.min(count-1,Math.max(0,Number.isFinite(requested)?Math.floor(requested):0));
  return {page,count,start:total?page*size+1:0,end:Math.min(total,(page+1)*size)};
}
export function clampGridColumnWidth(value){
  return Number.isFinite(value)?Math.max(72,Math.min(480,Math.round(value))):144;
}
export function fitGridColumnWidth(name,values){
  const widthOf=value=>{
    let max=0,current=0;
    for(const ch of String(value??'NULL').slice(0,96)){
      if(ch==='\r'||ch==='\n'){max=Math.max(max,current);current=0;}
      else current+=ch.codePointAt(0)>255?14:7.5;
    }
    return Math.max(max,current);
  };
  return clampGridColumnWidth(Math.max(widthOf(name)+44,...values.slice(0,64).map(value=>widthOf(value)+26)));
}
