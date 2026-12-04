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
