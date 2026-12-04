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
export function moveGridFocus(event) {
  if (event.target!==event.currentTarget || event.altKey || event.metaKey || event.shiftKey ||
      !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(event.key) ||
      (event.ctrlKey&&!['Home','End'].includes(event.key))) return false;
  const cell=event.currentTarget;
  const row=cell.closest('tr'), body=row?.closest('tbody');
  if (!row||!body) return false;
  const gridRows=Array.from(body.rows).map(item=>Array.from(item.cells).filter(c=>c.hasAttribute('data-db-cell'))).filter(cells=>cells.length);
  const r=gridRows.findIndex(cells=>cells.includes(cell)), c=gridRows[r]?.indexOf(cell)??-1;
  if (r<0||c<0) return false;
  event.preventDefault();event.stopPropagation();
  const next=gridNeighbour(r,c,event.key,gridRows.map(cells=>cells.length),event.ctrlKey);
  if(next) gridRows[next[0]][next[1]].focus();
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
    state.listener=event=>{const cell=event.target.closest?.('[data-db-cell]');if(cell&&root.contains(cell))syncRovingCells(root,state,cell);};
    gridBindings.set(root,state);root.addEventListener('focusin',state.listener);
    syncRovingCells(root,state);
  },
  updated(root){const state=gridBindings.get(root);if(state)syncRovingCells(root,state);},
  beforeUnmount(root){const state=gridBindings.get(root);if(state)root.removeEventListener('focusin',state.listener);gridBindings.delete(root);}
};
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
