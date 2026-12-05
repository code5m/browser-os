import { parseDelimited } from './studioSql.mjs';
import { tableChanges } from './studioTable.mjs';

export const GRID_ROW_HEIGHT = 28;
export const GRID_CELL_BUDGET = 4096;
export const GRID_CONTINUOUS_COLUMNS = 128;
export const GRID_VIEWPORT_LIMIT = 640;
const bytes = text => new TextEncoder().encode(text).byteLength;

// Row and column identities are independent of mounted DOM rows and sort order.
export function gridRectangle(rows, columns, anchor, end) {
  if (!anchor || !end) return null;
  const a=rows.indexOf(anchor.row), b=rows.indexOf(end.row);
  const c=columns.indexOf(anchor.column), d=columns.indexOf(end.column);
  if ([a,b,c,d].some(index=>index<0)) return null;
  return {top:Math.min(a,b),bottom:Math.max(a,b),left:Math.min(c,d),right:Math.max(c,d)};
}
export function gridRangeSize(rect) {
  return rect ? {rows:rect.bottom-rect.top+1,columns:rect.right-rect.left+1} : {rows:0,columns:0};
}
export function gridRangeContains(rect,row,column) {
  return !!rect && row>=rect.top && row<=rect.bottom && column>=rect.left && column<=rect.right;
}
export function gridRangeTarget(rows,columns,point,key,ctrl=false) {
  if (!rows.length||!columns.length) return null;
  const r=rows.indexOf(point.row), c=columns.indexOf(point.column);
  if(r<0||c<0)return null;
  let nextRow=r,nextCol=c;
  switch(key){
    case 'ArrowUp':nextRow--;break;
    case 'ArrowDown':nextRow++;break;
    case 'ArrowLeft':nextCol--;break;
    case 'ArrowRight':nextCol++;break;
    case 'Home':nextCol=0;if(ctrl)nextRow=0;break;
    case 'End':nextCol=columns.length-1;if(ctrl)nextRow=rows.length-1;break;
    case 'PageUp':nextRow-=10;break;
    case 'PageDown':nextRow+=10;break;
    default:return null;
  }
  return {row:rows[Math.max(0,Math.min(rows.length-1,nextRow))],column:columns[Math.max(0,Math.min(columns.length-1,nextCol))]};
}
// Spacer heights equal the omitted logical rows, not an invented server total.
// With a 640px viewport and 3 overscan rows per edge, <=128 columns stay
// within the 4096-cell budget. Wider tables keep their existing bounded pages.
export function gridVirtualWindow(total,scrollTop,viewport,header=0,overscan=3) {
  total=Number.isSafeInteger(total)&&total>=0?total:0;
  if(!total)return {start:0,end:0,before:0,after:0};
  const usable=Math.max(GRID_ROW_HEIGHT,(Number.isFinite(viewport)?viewport:280)-(Number.isFinite(header)?header:0));
  const top=Math.max(0,Math.min(Math.max(0,total*GRID_ROW_HEIGHT-usable),Number.isFinite(scrollTop)?scrollTop:0));
  const start=Math.max(0,Math.floor(top/GRID_ROW_HEIGHT)-overscan);
  const end=Math.min(total,Math.max(start+1,Math.ceil((top+usable)/GRID_ROW_HEIGHT)+overscan));
  return {start,end,before:start*GRID_ROW_HEIGHT,after:(total-end)*GRID_ROW_HEIGHT};
}
export function gridRangeSlice(rows,columns,rect) {
  if(!rect||![rect.top,rect.bottom,rect.left,rect.right].every(Number.isInteger)
     ||rect.top<0||rect.left<0||rect.bottom<rect.top||rect.right<rect.left
     ||rect.bottom>=rows.length||rect.right>=columns.length)throw Error('DB_GRID_SELECTION_INVALID');
  const size=gridRangeSize(rect);
  if(size.rows>1000||size.columns>512||size.rows*size.columns>GRID_CELL_BUDGET)throw Error('DB_GRID_SELECTION_LIMIT');
  const rowKeys=rows.slice(rect.top,rect.bottom+1),indices=columns.slice(rect.left,rect.right+1);
  if(new Set(rowKeys).size!==rowKeys.length||new Set(indices).size!==indices.length)throw Error('DB_GRID_SELECTION_INVALID');
  return {rowKeys,columns:indices};
}
export function encodeGridClipboard(names,rows,format) {
  if(!Array.isArray(names)||!names.length||names.length>512||!Array.isArray(rows)||!rows.length||rows.length>1000||rows.length*names.length>GRID_CELL_BUDGET)throw Error('DB_GRID_SELECTION_LIMIT');
  for(const row of rows)if(!Array.isArray(row)||row.length!==names.length||row.some(value=>value===undefined||value!==null&&!['string','number','boolean'].includes(typeof value)||typeof value==='number'&&!Number.isFinite(value)))throw Error('DB_GRID_VALUE_UNAVAILABLE');
  if(format!=='json'&&format!=='tsv')throw Error('DB_GRID_CLIPBOARD_FORMAT');
  // JSON is exact for the returned scalar representation. TSV is intended for
  // spreadsheets: reject NULL rather than conflate it with the empty string,
  // and neutralize formula-looking text as in the existing export path.
  const escape=value=>{
    if(value===null)throw Error('DB_GRID_NULL_USE_JSON');
    let text=String(value);
    if(/^[\s]*[=+@-]/.test(text)&&!/^[-]?\d+(?:\.\d+)?$/.test(text))text="'"+text;
    return /[\t"\r\n]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
  };
  const text=format==='json'?JSON.stringify({columns:names,rows}):rows.map(row=>row.map(escape).join('\t')).join('\r\n');
  if(bytes(text)>5*1024*1024)throw Error('DB_GRID_CLIPBOARD_LIMIT');
  return text;
}
export function parseGridPaste(text,format,rows,columns) {
  if(!Number.isInteger(rows)||!Number.isInteger(columns)||rows<1||columns<1||rows>100||columns>512||rows*columns>GRID_CELL_BUDGET||typeof text!=='string'||bytes(text)>5*1024*1024)throw Error('DB_GRID_PASTE_LIMIT');
  let matrix;
  if(format==='json'){
    const parsed=JSON.parse(text);
    matrix=Array.isArray(parsed)?parsed:parsed?.rows;
  }else if(format==='tsv'){
    // Reuse the existing CSV/TSV parser, with synthetic unique headers.
    matrix=text===''&&rows===1&&columns===1?[['']]:parseDelimited(Array.from({length:columns},(_,i)=>'col'+i).join('\t')+'\n'+text,'\t').rows;
  }else throw Error('DB_GRID_CLIPBOARD_FORMAT');
  if(!Array.isArray(matrix)||matrix.length!==rows||matrix.some(row=>!Array.isArray(row)||row.length!==columns))throw Error('DB_GRID_PASTE_SHAPE');
  for(const row of matrix)for(const value of row){
    // No lossy JS number coercion, and never treat the literal text NULL as null.
    if(value!==null&&(typeof value!=='string'||bytes(value)>65536||value.includes('\0')))throw Error('DB_GRID_PASTE_VALUE');
  }
  return matrix;
}
// All-or-nothing local draft. No IPC, SQL construction, writes or commits.
export function buildGridDraft(document,rowKeys,columnIndices,matrix) {
  if(!document?.page?.editable||document.cell||document.ticket||document.awaitingCommit||!Array.isArray(rowKeys)||!Array.isArray(columnIndices)||!Array.isArray(matrix)||!rowKeys.length||!columnIndices.length||rowKeys.length>100||rowKeys.length*columnIndices.length>GRID_CELL_BUDGET||new Set(rowKeys).size!==rowKeys.length||new Set(columnIndices).size!==columnIndices.length||matrix.length!==rowKeys.length)throw Error('DB_GRID_DRAFT_INVALID');
  const cols=columnIndices.map(index=>document.page.table.columns[index]);
  if(cols.some(column=>!column||column.generated||column.binary||['__proto__','constructor','prototype'].includes(column.name)))throw Error('DB_GRID_COLUMN_READ_ONLY');
  const original=new Map(document.page.rows.map(row=>['row:'+String(row.row_id),row]));
  const inserts=document.inserts.map(row=>({...row,values:{...row.values}}));
  const drafts=new Map(inserts.map(row=>['insert:'+String(row.id),row]));
  const edits=Object.fromEntries(Object.entries(document.edits).map(([id,values])=>[id,{...values}]));
  const removed=new Set(document.removed);
  for(let r=0;r<rowKeys.length;r++){
    const key=rowKeys[r],source=original.get(key),insert=drafts.get(key);
    if(!source&&!insert||source&&removed.has(source.row_id))throw Error('DB_GRID_ROW_READ_ONLY');
    if(!Array.isArray(matrix[r])||matrix[r].length!==cols.length)throw Error('DB_GRID_PASTE_SHAPE');
    const target=insert?insert.values:(Object.prototype.hasOwnProperty.call(edits,source.row_id)?edits[source.row_id]:Object.defineProperty(edits,source.row_id,{value:{},writable:true,enumerable:true,configurable:true})[source.row_id]);
    for(let c=0;c<cols.length;c++){
      const value=matrix[r][c];
      if(value!==null&&(typeof value!=='string'||bytes(value)>65536||value.includes('\0')))throw Error('DB_GRID_PASTE_VALUE');
      target[cols[c].name]=value;
    }
  }
  tableChanges({...document,edits,inserts});
  return {edits,inserts};
}
