/** Pure table editing helpers. Values stay strings/null; never round database integers in JavaScript. */
import { parseDelimited, quoteIdentifier } from './studioSql.mjs';
import { exportRows } from './studioSql.mjs';
import { markdownResult } from './ideaDock.mjs';
const size = value => new TextEncoder().encode(value).length;
export function tableTextPreview(columns, rows, limit = 160000) {
  const text = JSON.stringify({columns, rows}, null, 2);
  return {text: text.slice(0, limit), truncated: text.length > limit};
}
export function makeTableDocument(name) {
  if (typeof name !== 'string' || !name || size(name) > 255) throw new Error('DB_TABLE_NAME_INVALID');
  return { name, offset: 0, filters: [], order: [], page: null, edits: {}, inserts: [], removed: [], ticket: null, cell: null, cellText: '', cellNull: false, notice: '', lastTransaction: '', awaitingCommit: false };
}

/**
 * One consistent, read-only projection for every table presentation mode.
 * Existing edits, pending deletes and inserted rows remain visible in Tree,
 * Text and Transpose. This helper never mutates data or authorizes a write.
 */
export function projectTableRows(document, rows = document?.page?.rows ?? [], includeInserts = true) {
  if (!document?.page || !Array.isArray(rows)) return [];
  const columns = document.page.table.columns;
  const removed = new Set(document.removed ?? []);
  const edits = document.edits ?? {};
  const projected = rows.map(row => {
    const draft = edits[row.row_id] ?? {};
    const values = columns.map((column, index) =>
      Object.prototype.hasOwnProperty.call(draft, column.name) ? draft[column.name] : row.values[index]
    );
    const changed = columns.some((column, index) =>
      Object.prototype.hasOwnProperty.call(draft, column.name) && draft[column.name] !== row.values[index]
    );
    return {
      id: String(row.row_id),
      key: 'row:' + String(row.row_id),
      status: removed.has(row.row_id) ? 'removed' : changed ? 'changed' : 'unchanged',
      values,
    };
  });
  for (const insert of includeInserts ? document.inserts ?? [] : []) {
    projected.push({
      id: String(insert.id),
      key: 'insert:' + String(insert.id),
      status: 'inserted',
      values: columns.map(column =>
        Object.prototype.hasOwnProperty.call(insert.values ?? {}, column.name) ? insert.values[column.name] : 'DEFAULT'
      ),
    });
  }
  return projected;
}

/** Restore an inserted field to database-default semantics without modifying adjacent fields. */
export function restoreInsertDefault(document, id, column) {
  const row = document?.inserts?.find(item => item.id === id);
  if (!row || !document?.page?.table?.columns?.some(item => item.name === column && !item.generated && !item.binary)) return false;
  delete row.values[column];
  return true;
}
export function insertValueLabel(values, column) {
  if (!Object.prototype.hasOwnProperty.call(values, column)) return 'DEFAULT（数据库默认值）';
  const value = values[column];
  if (value === null) return 'NULL';
  if (value === '') return '（空字符串）';
  if (value === 'DEFAULT') return '"DEFAULT"（文本）';
  return String(value).slice(0,240);
}

export function tableChanges(document) {
  const page = document.page;
  if (!page) return [];
  const result = [];
  const removed = new Set(document.removed);
  for (const row of page.rows) {
    if (removed.has(row.row_id)) { result.push({ action: 'delete', row_id: row.row_id, values: {} }); continue; }
    const values = {};
    for (const [column, value] of Object.entries(document.edits[row.row_id] || {})) {
      const index = page.table.columns.findIndex(c => c.name === column);
      if (index < 0 || page.table.columns[index].generated || page.table.columns[index].binary) throw new Error('DB_TABLE_COLUMN_NOT_EDITABLE');
      if (value !== null && (typeof value !== 'string' || size(value) > 65536 || value.includes('\0'))) throw new Error('DB_TABLE_VALUE_INVALID');
      if (row.values[index] !== value) values[column] = value;
    }
    if (Object.keys(values).length) result.push({ action: 'update', row_id: row.row_id, values });
  }
  for (const insert of document.inserts) result.push({ action: 'insert', row_id: null, values: { ...insert.values } });
  if (result.length > 100 || size(JSON.stringify(result)) > 4 * 1024 * 1024) throw new Error('DB_TABLE_CHANGE_LIMIT');
  return result;
}
// Validate the complete prospective draft before changing deletion marks.
// The selected keys refer only to originals from the current native batch.
export function selectedDeleteDraft(document,keys,remove){
  if(!document?.page||!Array.isArray(document.page.rows)||!keys.length)throw new Error('DB_TABLE_SELECTION_INVALID');
  const known=new Map(document.page.rows.map(row=>[String(row.row_id),row.row_id]));
  const requested=[...new Set(keys.map(String))];
  if(requested.some(key=>!known.has(key)))throw new Error('DB_TABLE_SELECTION_INVALID');
  const removed=new Set(document.removed);
  for(const key of requested){const id=known.get(key);if(remove)removed.add(id);else removed.delete(id);}
  const next=[...removed];
  tableChanges({...document,removed:next});
  return next;
}
export function dirtyTable(document) {
  return !!document && (document.cell !== null || document.ticket !== null || tableChanges(document).length !== 0);
}
export function importTableRows(text, format, columns) {
  if (size(text) > 5 * 1024 * 1024) throw new Error('DB_IMPORT_LIMIT');
  let input;
  if (format === 'json') {
    input = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (!input || !Array.isArray(input.columns) || !Array.isArray(input.rows)) throw new Error('DB_IMPORT_JSON_SHAPE');
  } else input = parseDelimited(text, format === 'tsv' ? '\t' : ',');
  if (!input.columns.length || input.columns.length > 128 || new Set(input.columns).size !== input.columns.length || input.rows.length > 100) throw new Error('DB_IMPORT_LIMIT');
  for (const name of input.columns) {
    const column = columns.find(c => c.name === name);
    if (!column || column.generated || column.binary) throw new Error('DB_IMPORT_COLUMN_NOT_EDITABLE: ' + name);
  }
  return input.rows.map(row => {
    if (!Array.isArray(row) || row.length !== input.columns.length) throw new Error('DB_IMPORT_WIDTH');
    const values = {};
    row.forEach((value, index) => {
      if (value !== null && !['string', 'boolean', 'number'].includes(typeof value)) throw new Error('DB_IMPORT_SCALAR_REQUIRED');
      if (typeof value === 'number' && (!Number.isFinite(value) || Number.isInteger(value) && !Number.isSafeInteger(value))) throw new Error('DB_IMPORT_USE_STRING_FOR_PRECISE_NUMBER');
      const text = value === null ? null : String(value);
      if (text !== null && (size(text) > 65536 || text.includes('\0'))) throw new Error('DB_IMPORT_CELL_LIMIT');
      values[input.columns[index]] = text;
    });
    return { id: crypto.randomUUID(), values };
  });
}
export function exportTableSql(name, columns, rows, kind) {
  if (!['mysql', 'sqlite', 'postgres'].includes(kind) || rows.length > 1000 || columns.length > 128) throw new Error('DB_EXPORT_LIMIT');
  const table = quoteIdentifier(name, kind);
  const names = columns.map(column => quoteIdentifier(column, kind)).join(', ');
  const literal = value => {
    if (value === null) return 'NULL';
    if (typeof value !== 'string' || size(value) > 65536 || value.includes('\0')) throw new Error('DB_EXPORT_VALUE_INVALID');
    if (kind === 'mysql' && value !== '') {
      const hex = Array.from(new TextEncoder().encode(value), b => b.toString(16).padStart(2, '0')).join('');
      return `CONVERT(0x${hex} USING utf8mb4)`;
    }
    if (kind === 'postgres') return "E'" + value.replaceAll('\\', '\\\\').replaceAll("'", "''") + "'";
    return "'" + value.replaceAll("'", "''") + "'";
  };
  const result = '-- Export of the loaded rows only. Review before executing.\n' + rows.map(row => {
    if (row.length !== columns.length) throw new Error('DB_EXPORT_WIDTH');
    return `INSERT INTO ${table} (${names}) VALUES (${row.map(literal).join(', ')});`;
  }).join('\n');
  if (size(result) > 5 * 1024 * 1024) throw new Error('DB_EXPORT_LIMIT');
  return result;
}

/** Export only real values: the native table API returns placeholders for binary columns. */
export function exportTableData(name, columns, rows, format, kind) {
  if (columns.some(column => column.binary)) throw new Error('含二进制字段，当前无法无损导出');
  const names = columns.map(column => column.name);
  if (format === 'sql') return exportTableSql(name, names, rows, kind);
  if (format === 'markdown') return markdownResult(names, rows);
  return exportRows(names, rows, format);
}
