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
  if (value === null || value === undefined) return {type: type || 'NULL', text:'NULL', formatted:null};
  const text = typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);
  let formatted=null;
  if (typeof text === 'string' && text.length <= 65536 && /^\s*[\[{]/.test(text)) {
    try { const parsed=JSON.parse(text); if(parsed && typeof parsed==='object') formatted=JSON.stringify(parsed,null,2); } catch { /* Non-JSON remains verbatim. */ }
  }
  return {type:type||typeof value,text,formatted};
}
export function gridNeighbour(row, column, key, widths) {
  const nextRow = key==='ArrowUp'?row-1:key==='ArrowDown'?row+1:row;
  const nextColumn = key==='ArrowLeft'?column-1:key==='ArrowRight'?column+1:column;
  if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(key) || nextRow<0 || nextRow>=widths.length || nextColumn<0 || nextColumn>=widths[nextRow]) return null;
  return [nextRow,nextColumn];
}
export function moveGridFocus(event) {
  if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return false;
  const cell=event.currentTarget;
  const row=cell.closest('tr'), body=row?.closest('tbody');
  if (!row||!body) return false;
  const gridRows=Array.from(body.rows).map(item=>Array.from(item.cells).filter(c=>c.hasAttribute('data-db-cell')));
  const r=Array.from(body.rows).indexOf(row), c=gridRows[r]?.indexOf(cell)??-1;
  if (r<0||c<0) return false;
  event.preventDefault();event.stopPropagation();
  const next=gridNeighbour(r,c,event.key,gridRows.map(cells=>cells.length));
  if(next) gridRows[next[0]][next[1]].focus();
  return true;
}
/** Only map statements to returned rows when the bridge returns a complete ordered batch. */
export function resultSourceStatements(statements, count) {
  return Array.isArray(statements)&&Number.isInteger(count)&&count>0&&statements.length===count
    ? statements.slice() : [];
}
