<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useDatabaseStore } from '../state/useDatabaseStore';
import { tableChanges, dirtyTable, importTableRows, exportTableData, projectTableRows, tableTextPreview, restoreInsertDefault, insertValueLabel, selectedDeleteDraft } from '../model/studioTable.mjs';
import { nextColumnOrder, revertDraftCell, describeGridValue, moveGridFocus, projectResultExport, rovingCells, boundedGridPageSize, draftPage, nextExpandedRows, pageSelectionState, updatePageSelection, fitGridColumnWidth } from '../model/resultGrid.mjs';
import ColumnLayoutControls from './ColumnLayoutControls.vue';
import GridPager from './GridPager.vue';
import GridColumnResize from './GridColumnResize.vue';
import {readColumnLayout,saveColumnLayout,gridColumns,gridColumnStyle} from '../model/columnLayout.mjs';
const db = useDatabaseStore();
const vRovingCells=rovingCells;
const table = computed(() => db.document.tableData);
const config = computed(() => db.configs.find(c => c.id === db.document.connId));
const changes = computed(() => { try { return table.value ? tableChanges(table.value) : []; } catch { return []; } });
const canEdit = computed(() => !!table.value?.page?.editable && db.document.transaction === 'idle' && !db.busy && !db.document.closing && !db.document.closeFailed && !table.value?.awaitingCommit && !table.value?.ticket);
const blocked = computed(() => db.busy || !!table.value?.ticket || db.document.closing || db.document.closeFailed);
const filterColumn = ref(''), filterOperator = ref('eq'), filterValue = ref(''), exportFormat = ref('csv'), acknowledged = ref(false);
const fileInput = ref<HTMLInputElement|null>(null);
const dataViewMode=ref<'table'|'tree'|'text'>('table');
const transposed=ref(false);
const exportScope=ref<'batch'|'page'|'selected'>('batch');
const includeHidden=ref(false),selectedRawRows=ref<Set<string>>(new Set());
const gridHost=ref<HTMLElement|null>(null);
const tableLayout=ref(readColumnLayout(null,0));
const pageSize=ref(50);
const filterOptions=ref(false),extractOptions=ref(false);
const readOnlyCell=ref<{name:string;type:string;text:string;formatted:string|null}|null>(null);
const recordKey=ref('');
const expandedTableRows=ref<Set<string>>(new Set());
function toggleTableTree(key:string,event:Event){
  const element=event.currentTarget as HTMLDetailsElement;
  if(element.isConnected&&displayRows.value.some(row=>row.key===key))
    expandedTableRows.value=nextExpandedRows(expandedTableRows.value,key,element.open);
}
const prettyCell=ref(false);
const editHost=ref<HTMLElement|null>(null),readOnlyText=ref<HTMLTextAreaElement|null>(null);
let cellOrigin:HTMLElement|null=null;
const exportRowsInScope=computed(()=>exportScope.value==='page'?shownRows.value:exportScope.value==='selected'?(table.value?.page?.rows||[]).filter((row:any)=>selectedRawRows.value.has(String(row.row_id))):table.value?.page?.rows||[]);
const dataColumns=computed(()=>table.value?.page?.table.columns||[]);
const columnNames=computed(()=>dataColumns.value.map((column:any)=>column.name));
const layoutScope=computed(()=>db.document.connId&&table.value?.page?JSON.stringify(['table',db.document.connId,table.value.name,columnNames.value]):null);
const layoutColumns=computed(()=>gridColumns(columnNames.value,tableLayout.value).map((entry:any)=>({...entry,column:dataColumns.value[entry.index],style:gridColumnStyle(entry),headStyle:gridColumnStyle(entry,true)})));
const tableExportIndices=computed(()=>columnNames.value.map((_:string,index:number)=>index).filter((index:number)=>includeHidden.value||!tableLayout.value.hidden.includes(index)));
watch(layoutScope,()=>{tableLayout.value=readColumnLayout(layoutScope.value,columnNames.value.length);includeHidden.value=false;},{immediate:true});
watch(()=>table.value?.page,()=>{selectedRawRows.value=new Set();readOnlyCell.value=null;});
function applyTableLayout(next:any){if(!table.value?.cell)tableLayout.value=saveColumnLayout(layoutScope.value,next,columnNames.value.length);}
async function locateTableColumn(index:number){if(table.value?.cell)return;dataViewMode.value='table';transposed.value=false;await nextTick();const header=gridHost.value?.querySelector<HTMLElement>('th[data-column-index="'+index+'"]');header?.scrollIntoView({block:'nearest',inline:'nearest'});(header?.querySelector<HTMLElement>('button:not(:disabled)')||header)?.focus();}
function toggleRawRow(row:any){const id=String(row.row_id),next=new Set(selectedRawRows.value);if(next.has(id))next.delete(id);else next.add(id);selectedRawRows.value=next;}
const effectivePageSize=computed(()=>boundedGridPageSize(pageSize.value,layoutColumns.value.length||1));
const localPage=computed(()=>draftPage(table.value?.page?.rows||[],table.value?.inserts||[],table.value?.displayPage||0,effectivePageSize.value));
const shownRows=computed(()=>localPage.value.raw);
const shownInserts=computed(()=>localPage.value.inserts);
const pageKeys=computed(()=>shownRows.value.map((row:any)=>String(row.row_id)));
const pageSelection=computed(()=>pageSelectionState(selectedRawRows.value,pageKeys.value));
const selectedBatchRows=computed(()=>(table.value?.page?.rows||[]).filter((row:any)=>selectedRawRows.value.has(String(row.row_id))));
const selectedForDelete=computed(()=>selectedBatchRows.value.filter((row:any)=>!table.value?.removed.includes(row.row_id)));
const selectedForRestore=computed(()=>selectedBatchRows.value.filter((row:any)=>table.value?.removed.includes(row.row_id)));
function selectPage(checked:boolean){selectedRawRows.value=updatePageSelection(selectedRawRows.value,pageKeys.value,checked);}
function changeDeleteMarks(keys:string[],remove:boolean){
  const current=table.value;
  if(!current||!canEdit.value||current.cell||!keys.length)return;
  try{current.removed=selectedDeleteDraft(current,keys,remove);current.notice=(remove?'已标记待删除 ':'已恢复 ')+keys.length+' 个原始行，仅本地草稿；未写入数据库。';}
  catch{current.notice='所选行或草稿超出允许范围，未改变删除标记。';}
}
function resizeTableColumn(index:number,width:number){if(table.value?.cell||index<0||index>=columnNames.value.length)return;const widths=[...tableLayout.value.widths];widths[index]=width;applyTableLayout({...tableLayout.value,widths});}
function fitTableColumn(index:number){if(table.value?.page&&!table.value.cell)resizeTableColumn(index,fitGridColumnWidth(columnNames.value[index],table.value.page.rows.slice(0,64).map((row:any)=>value(row,index))));}
function focusGridCell(event:MouseEvent){if(!table.value?.cell&&event.target===event.currentTarget)(event.currentTarget as HTMLElement).focus();}

const displayRows=computed(()=>table.value?projectTableRows({...table.value,inserts:shownInserts.value},shownRows.value,true):[]);
function changeLocalPage(next:number){
  if(!table.value||table.value.cell)return;
  table.value.displayPage=Math.max(0,Math.min(localPage.value.count-1,next));
}
function revealLastDraft(){
  if(table.value?.cell)return;
  changeLocalPage(localPage.value.count-1);
}
watch(()=>localPage.value.count,()=>{if(table.value&&!table.value.cell&&table.value.displayPage>=localPage.value.count)table.value.displayPage=localPage.value.count-1;});
const recordRow=computed(()=>displayRows.value.find(row=>row.key===recordKey.value)||null);
function projectedValue(row:any,index:number){
  if(row.status==='inserted'){
    const insert=table.value?.inserts.find((item:any)=>String(item.id)===row.id);
    const column=dataColumns.value[index];
    if(insert&&column&&!Object.prototype.hasOwnProperty.call(insert.values,column.name))return 'DEFAULT（数据库默认值）';
  }
  return row.values[index];
}
function openProjectedCell(row:any,index:number,event:Event){
  if(table.value?.cell)return;
  const column=dataColumns.value[index];if(!column)return;
  cellOrigin=event.currentTarget as HTMLElement;
  readOnlyCell.value={name:column.name,...describeGridValue(projectedValue(row,index),column.datatype)};
  prettyCell.value=false;
  void nextTick(()=>readOnlyText.value?.focus());
}
watch([()=>db.activeDocument,()=>table.value?.page,()=>localPage.value.page,pageSize,effectivePageSize,dataViewMode,transposed],()=>{recordKey.value='';readOnlyCell.value=null;cellOrigin=null;expandedTableRows.value=new Set();});
const readText=computed(()=>{
  if(!table.value?.page)return {text:'',truncated:false};
  try {
    return tableTextPreview(layoutColumns.value.map(item=>item.column.name),
      displayRows.value.map(row=>({row_id:row.id,status:row.status,values:layoutColumns.value.map(item=>projectedValue(row,item.index))})));
  } catch { return {text:'当前批次不能安全地转成文本预览',truncated:false}; }
});
function rowStatus(status:string) {
  return status==='inserted'?'新增草稿':status==='removed'?'待删除':status==='changed'?'已修改':'未修改';
}
function request(current:any, extra:Record<string,unknown>={}) { return { name:current.name, offset:current.offset, filters:current.filters, order:current.order, ...extra }; }
const readVersions = new WeakMap<object, number>();
function ownsTable(documentId:string, current:any) {
  const owner = db.documents.find(doc => doc.id === documentId);
  return !!owner && !owner.closing && owner.tableData === current;
}
async function load(offset = table.value?.offset || 0, documentId = db.activeDocument, current = table.value,
  proposed: { filters?: any[]; order?: any[] } = {}) {
  const owner = db.documents.find(doc => doc.id === documentId);
  if (!current || !ownsTable(documentId, current) || owner!.busy || current.ticket || dirtyTable(current) || current.cell) return;
  const version = (readVersions.get(current) || 0) + 1;
  readVersions.set(current, version);
  const reply = await db.tableOperation('table_read', request(current, { offset, ...proposed }), false, documentId);
  if (!reply || !ownsTable(documentId, current) || readVersions.get(current) !== version || dirtyTable(current) || current.cell) return;
  if (proposed.filters !== undefined) current.filters = proposed.filters;
  if (proposed.order !== undefined) current.order = proposed.order;
  current.page = reply; current.offset = offset; current.displayPage = 0;
  // Loading never discards drafts. Only explicit Revert or a confirmed Apply
  // can consume them; a response for A must never refresh the active B tab.
  if (db.activeDocument === documentId && !filterColumn.value) filterColumn.value = reply.table.columns[0]?.name || '';
}
function value(row:any, index:number) {
  const name = table.value.page.table.columns[index].name;
  const draft = table.value.edits[row.row_id];
  return draft && Object.prototype.hasOwnProperty.call(draft,name) ? draft[name] : row.values[index];
}
function edit(row:any, index:number, insert = false) {
  if (!canEdit.value) return;
  const current = table.value, column = current.page.table.columns[index];
  if (column.generated || column.binary) return;
  const original = insert ? row.values[column.name] : value(row,index);
  current.cell = { id:insert ? row.id : row.row_id, column:column.name, insert };
  current.cellNull = original === null; current.cellText = original == null ? '' : original;
}
function openGridCell(row:any,index:number,insert:boolean,event:Event){
  const current=table.value,column=current?.page?.table.columns[index];
  if(!current||!column||current.cell)return;
  cellOrigin=(event.currentTarget as HTMLElement).closest<HTMLElement>('td[data-db-cell]')||event.currentTarget as HTMLElement;
  if(canEdit.value&&!column.generated&&!column.binary&&(insert||!current.removed.includes(row.row_id))){
    readOnlyCell.value=null;edit(row,index,insert);
    void nextTick(()=>editHost.value?.querySelector<HTMLElement>('textarea:not(:disabled),input:not(:disabled)')?.focus());
  }else{
    const original=insert?(Object.prototype.hasOwnProperty.call(row.values,column.name)?row.values[column.name]:'DEFAULT（未赋值）'):value(row,index);
    readOnlyCell.value={name:column.name,...describeGridValue(original,column.datatype)};prettyCell.value=false;
    void nextTick(()=>readOnlyText.value?.focus());
  }
}
function onTableCellKey(event:KeyboardEvent,row:any,index:number,insert=false){
  if(moveGridFocus(event))return;
  if(event.target!==event.currentTarget||event.isComposing)return;
  if(['Enter','F2'].includes(event.key)&&!event.altKey&&!event.ctrlKey&&!event.metaKey){event.preventDefault();event.stopPropagation();openGridCell(row,index,insert,event);}
  if(event.ctrlKey&&event.altKey&&!event.metaKey&&!event.shiftKey&&event.key.toLowerCase()==='z'){
    const current=table.value,column=current?.page?.table.columns[index];
    if(!insert&&current&&column&&canEdit.value&&!current.cell&&!column.generated&&!column.binary&&!current.removed.includes(row.row_id)&&revertDraftCell(current,row.row_id,column.name)){
      event.preventDefault();event.stopPropagation();current.notice='已撤销当前单元格草稿；未修改数据库。';
    }
  }
}
function closeReadOnly(){readOnlyCell.value=null;restoreCellFocus();}
function restoreCellFocus(){const target=cellOrigin;cellOrigin=null;void nextTick(()=>{if(target?.isConnected)target.focus();});}
watch(()=>table.value?.cell,(next,old)=>{if(old&&!next)restoreCellFocus();});
function saveCell() {
  const current=table.value, cell=current?.cell;
  if (!cell || !canEdit.value) return;
  const text=current.cellNull ? null : current.cellText;
  if (text !== null && (new TextEncoder().encode(text).length > 65536 || text.includes('\0'))) { current.notice='单元格超过 64 KiB 或含二进制内容，未修改草稿。'; return; }
  if (cell.insert) {
    const row=current.inserts.find((row:any)=>row.id===cell.id);if(row)row.values[cell.column]=text;
  } else {
    current.edits[cell.id] ||= {};current.edits[cell.id][cell.column]=text;
  }
  current.cell=null;current.notice='修改只在本页草稿中，尚未写入数据库。';
}
function restoreDefault() {
  const current=table.value, cell=current?.cell;
  if(!cell?.insert||!canEdit.value)return;
  if(restoreInsertDefault(current,cell.id,cell.column)){
    current.cell=null;current.notice='已恢复此新行字段的数据库默认值；其他草稿未改变。';
  }
}
function addRow() {
  if (!canEdit.value || table.value?.cell || changes.value.length>=100) return;
  table.value.inserts.push({id:crypto.randomUUID(),values:{}});
  revealLastDraft();
  table.value.notice='新行未填写的字段使用数据库默认值；空字符串与 NULL 分别处理。';
}
function removeRow(row:any) {
  if(!table.value)return;
  changeDeleteMarks([String(row.row_id)],!table.value.removed.includes(row.row_id));
}
function revert() {
  if(blocked.value)return;
  const current=table.value;current.edits={};current.inserts=[];current.removed=[];current.cell=null;current.notice='已撤销本页未应用的草稿；没有修改数据库。';
}
async function preview() {
  const current=table.value, doc=db.document;
  if(!canEdit.value||current.cell)return;
  try {
    const edits=tableChanges(current);if(!edits.length)return;
    const reply=await db.tableOperation('table_preview',request(current,{changes:edits}),false,doc.id);
    if(reply && ownsTable(doc.id,current)){current.ticket=reply;if(db.activeDocument===doc.id)acknowledged.value=false;}
  } catch(e) {current.notice=String(e);}
}
async function cancelPreview() {
  const current=table.value, doc=db.document;
  if(!current?.ticket||db.busy)return;
  const reply=await db.tableOperation('table_cancel',request(current,{ticket:current.ticket.ticket}),false,doc.id);
  if(reply && ownsTable(doc.id,current)){current.ticket=null;if(db.activeDocument===doc.id)acknowledged.value=false;}
}
async function apply() {
  const current=table.value, doc=db.document;
  if(!current?.ticket||!acknowledged.value||db.busy)return;
  const ticket=current.ticket.ticket;
  current.ticket=null;acknowledged.value=false;
  const result=await db.tableOperation('table_apply',request(current,{ticket}),true,doc.id);
  if (!ownsTable(doc.id, current)) return;
  if(!result){current.notice='本次应用没有得到成功回执。请查看错误和事务状态，不要盲目重试。';return;}
  current.edits={};current.inserts=[];current.removed=[];current.cell=null;
  current.awaitingCommit=true;current.lastTransaction='pending';current.notice=`已在当前事务中应用 ${result.applied} 项改动。还未提交；请使用上方“提交事务”或“回滚事务”。`;
  await load(current.offset,doc.id,current);
}
async function addFilter() {
  if(!table.value||blocked.value||dirtyTable(table.value)||table.value.filters.length>=16||!filterColumn.value)return;
  const current = table.value;
  const filter = {column:filterColumn.value,operator:filterOperator.value,value:['is_null','not_null'].includes(filterOperator.value)?null:filterValue.value};
  await load(0, db.activeDocument, current, { filters: [...current.filters, filter] });
}
async function removeFilter(index:number) {
  const current = table.value;
  if(!current||blocked.value||dirtyTable(current)||index<0||index>=current.filters.length)return;
  await load(0, db.activeDocument, current, { filters: current.filters.filter((_: unknown, i: number) => i !== index) });
}
async function sort(name:string,append=false) {
  const current=table.value;
  if(!current||blocked.value||dirtyTable(current)||current.cell)return;
  const next=nextColumnOrder(current.order,name,append);
  if(next===current.order){current.notice='最多 8 个显式排序字段，主键仍由原生层兜底。';return;}
  await load(0, db.activeDocument, current, { order: next });
}
async function removeSort(name:string) {
  const current=table.value;
  if(!current||blocked.value||dirtyTable(current)||current.cell)return;
  await load(0,db.activeDocument,current,{order:current.order.filter((item:any)=>item.column!==name)});
}
function sortLabel(name:string){
  const index=table.value?.order.findIndex((item:any)=>item.column===name)??-1;
  return index<0?'':(table.value.order[index].descending?' ↓':' ↑')+(index+1);
}
function revertCell(){
  const current=table.value,cell=current?.cell;
  if(!cell||cell.insert||!canEdit.value)return;
  if(revertDraftCell(current,cell.id,cell.column)){current.cell=null;current.notice='仅撤销此单元格草稿，其他草稿保留；未写入数据库。';}
}
watch([pageSize,effectivePageSize],()=>{if(table.value&&!table.value.cell)table.value.displayPage=0;});
async function imported(event:Event) {
  const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';
  const current=table.value,docId=db.activeDocument;
  if(!file||!canEdit.value||!current||current.cell)return;
  try {
    if(file.size>5*1024*1024)throw new Error('文件超过 5 MiB');
    const format=file.name.toLowerCase().endsWith('.json')?'json':file.name.toLowerCase().endsWith('.tsv')?'tsv':'csv';
    const rows=importTableRows(await file.text(),format,current.page.table.columns);
    if(db.activeDocument!==docId||table.value!==current||!canEdit.value||current.cell)throw new Error('页签或编辑状态已变化，请在原页重新选择文件');
    if(rows.length+changes.value.length>100)throw new Error('每批最多 100 项改动，请减少导入行数');
    current.inserts.push(...rows);revealLastDraft();current.notice=`已载入 ${rows.length} 行导入草稿。没有执行 SQL，请预览并核对。`;
  }catch(e){current.notice='导入未执行：'+String(e);}
}
function exportData() {
  const current=table.value;if(!current?.page)return;
  try {
    const allColumns=current.page.table.columns;
    if(exportScope.value==='selected'&&!exportRowsInScope.value.length)throw new Error('请先勾选需要导出的原始行');
    if(exportFormat.value==='sql'&&tableExportIndices.value.length!==allColumns.length)throw new Error('SQL INSERT 必须包含所有原始字段；请显式包含隐藏列或选择 JSON');
    const projected=projectResultExport(columnNames.value,exportRowsInScope.value.map((r:any)=>r.values),tableExportIndices.value);
    const columns=tableExportIndices.value.map((index:number)=>allColumns[index]),rows=projected.rows;
    if(['csv','tsv'].includes(exportFormat.value)&&rows.some((row:any[])=>row.some(value=>value===null)))throw new Error('CSV/TSV 无法无歧义区分 NULL 与空字符串，请选择 JSON 或 SQL INSERT');
    const text=exportTableData(current.name,columns,rows,exportFormat.value,config.value?.kind);
    const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=`browseros-table-${new Date().toISOString().slice(0,10)}.${exportFormat.value}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    current.notice='已导出所选已读取原始行，不包含未应用的草稿。';
  }catch(e){current.notice='导出失败：'+String(e);}
}
watch(()=>db.activeDocument,()=>{filterColumn.value='';acknowledged.value=false;exportScope.value='batch';pageSize.value=50;selectedRawRows.value=new Set();includeHidden.value=false;readOnlyCell.value=null;cellOrigin=null;if(table.value&&!table.value.page)void load();},{immediate:true});
watch(()=>[db.document.transaction,db.document.busy],()=>{const current=table.value;if(current?.awaitingCommit&&db.document.transaction==='idle'&&!db.busy){current.awaitingCommit=false;if(current.lastTransaction==='pending')current.lastTransaction='unknown';current.notice=current.lastTransaction==='committed'?'已收到提交成功回执，正在重新读取数据库结果。':current.lastTransaction==='rolled_back'?'已收到回滚成功回执，正在重新读取数据库结果。':'事务已结束但未取得明确提交/回滚回执，重新读取以核对实际结果。';void load(current.offset,db.document.id,current);}});
</script>
<template>
<section v-if="table" class="table-data-editor" aria-label="表数据编辑器">
  <header class="tools"><strong>{{table.name}} · 表数据</strong><span>改动 {{changes.length}} 项 · {{table.awaitingCommit?'已应用，等待事务结束':table.ticket?'等待确认 DML':changes.length?'未应用草稿':'无未应用草稿'}} · 事务 {{db.document.transaction}} · {{table.lastTransaction==='committed'?'上次提交已确认':table.lastTransaction==='rolled_back'?'上次回滚已确认':table.lastTransaction==='unknown'?'上次结果未知，需核对':''}}</span><button :disabled="blocked||dirtyTable(table)" @click="load()">重新读取</button><button :disabled="!canEdit||!!table.cell||changes.length>=100" @click="addRow">新增行</button><button :disabled="blocked||!dirtyTable(table)" @click="revert">撤销本页草稿</button><button :disabled="!canEdit||!changes.length||table.cell" @click="preview">预览参数化 DML…</button></header>
  <p v-if="!table.page">{{db.busy?'正在读取表结构与数据…':'尚未读取数据；请检查数据源及下方错误。'}}</p>
  <template v-else>
    <p class="hint">所有筛选与排序均重新请求数据库；主键自动追加为稳定排序条件。每批最多 100 行，未读取的数据不会冒充已导出。</p>
    <p v-if="table.inserts.length" class="hint">本批有 {{table.inserts.length}} 条新增草稿，按原始行之后的页展示。<button type="button" :disabled="!!table.cell" @click="changeLocalPage(Math.floor(table.page.rows.length/effectivePageSize))">跳转首条新增草稿</button></p>
    <p v-if="!table.page.stable_order" class="warning">此对象没有可验证的主键，翻页顺序可能随并发修改变化；只能查看，不能编辑。</p>
    <p v-if="!table.page.editable" class="warning">当前只读：写入要求明确的非生产权限、主键、事务表以及可安全比较的文本数据。视图、二进制列或非事务表不会被强行编辑。</p>
    <div class="tools grid-section-bar"><button type="button" :aria-expanded="filterOptions" @click="filterOptions=!filterOptions">数据库端筛选 ({{table.filters.length}})</button><small>WHERE / ORDER BY · 每批最多 100 行</small></div>
    <div v-show="filterOptions" class="tools"><strong>添加筛选</strong><select v-model="filterColumn" :disabled="blocked||dirtyTable(table)" aria-label="筛选字段"><option v-for="column in table.page.table.columns" :key="column.name" :value="column.name">{{column.name}}</option></select><select v-model="filterOperator" :disabled="blocked||dirtyTable(table)" aria-label="筛选条件"><option value="eq">等于</option><option value="ne">不等于</option><option value="contains">包含</option><option value="gt">大于</option><option value="ge">大于等于</option><option value="lt">小于</option><option value="le">小于等于</option><option value="is_null">是 NULL</option><option value="not_null">不是 NULL</option></select><input v-if="!['is_null','not_null'].includes(filterOperator)" v-model="filterValue" :disabled="blocked||dirtyTable(table)" placeholder="参数值，不拼接到 SQL" aria-label="筛选值"/><button :disabled="blocked||dirtyTable(table)||table.filters.length>=16" @click="addFilter">应用筛选</button></div>
    <div v-if="table.filters.length" class="tools grid-active-filters"><strong>已生效 WHERE</strong><span v-for="(filter,index) in table.filters" :key="index">{{filter.column}} {{filter.operator}} {{filter.value}}<button :disabled="blocked||dirtyTable(table)" :aria-label="'移除筛选 '+filter.column" @click="removeFilter(index)">×</button></span></div>
    <div class="tools"><small>点击列头替换排序；Shift+点击追加（最多 8 列）；主键由原生层兜底。</small><button v-for="(item,index) in table.order" :key="item.column" :disabled="blocked||dirtyTable(table)||!!table.cell" @click="removeSort(item.column)" :aria-label="'移除排序 '+item.column">{{index+1}} {{item.column}} {{item.descending?'DESC':'ASC'}} ×</button></div>
    <ColumnLayoutControls :names="columnNames" :model-value="tableLayout" :disabled="!!table.cell" @update:model-value="applyTableLayout" @locate="locateTableColumn"/>
    <nav class="table-data-views" role="toolbar" aria-label="表数据视图">
      <span>View As</span>
      <button v-for="mode in (['table','tree','text'] as const)" :key="mode" type="button" :disabled="!!table.cell" :aria-pressed="dataViewMode===mode" @click="dataViewMode=mode">{{mode==='table'?'Table':mode==='tree'?'Tree':'Text'}}</button>
      <button type="button" :disabled="!!table.cell||dataViewMode!=='table'" :aria-pressed="transposed" @click="transposed=!transposed">⇄ 转置</button>
      <button type="button" :aria-expanded="extractOptions" @click="extractOptions=!extractOptions">导入 / 导出</button>
      <span class="view-hint">{{table.cell?'请先保存或取消当前单元格编辑再切换视图':'双击或 F2 查看 / 编辑；Ctrl+Alt+Z 撤销当前单元格草稿；树形、文本、转置只读'}}</span>
    </nav>
    <div v-if="selectedBatchRows.length" class="tools grid-selection-bar"><strong>已选 {{selectedBatchRows.length}} 个原始行</strong><button type="button" :disabled="!canEdit||!!table.cell||!selectedForDelete.length" @click="changeDeleteMarks(selectedForDelete.map((row:any)=>String(row.row_id)),true)">标记删除 {{selectedForDelete.length}} 行</button><button type="button" :disabled="!canEdit||!!table.cell||!selectedForRestore.length" @click="changeDeleteMarks(selectedForRestore.map((row:any)=>String(row.row_id)),false)">恢复待删除 {{selectedForRestore.length}} 行</button><button type="button" @click="selectedRawRows=new Set()">清除选区</button><small>仅修改本地草稿，仍需预览 DML 和确认事务。</small></div>
    <div v-if="dataViewMode==='table' && !transposed" ref="gridHost" v-roving-cells class="grid"><table class="table-layout-grid"><thead><tr><th class="table-action-column"><input type="checkbox" :checked="pageSelection.all" :indeterminate.prop="pageSelection.partial" :disabled="!pageKeys.length" title="仅选择当前显示页原始行" aria-label="选择当前显示页全部原始行" @change="selectPage(($event.target as HTMLInputElement).checked)"/> #</th><th v-for="{column,index,headStyle,pinned,width} in layoutColumns" :key="column.name" tabindex="-1" :data-column-index="index" :style="headStyle" :class="{'table-pinned':pinned}"><div class="grid-column-heading"><button :disabled="blocked||dirtyTable(table)||column.binary" :title="column.name+' · '+column.datatype" @click="sort(column.name,$event.shiftKey)">{{column.primary?'🔑 ':''}}{{column.name}}{{sortLabel(column.name)}}</button><GridColumnResize :key="index" :name="column.name" :width="width" :disabled="!!table.cell" @resize="resizeTableColumn(index,$event)" @fit="fitTableColumn(index)"/></div></th></tr></thead><tbody>
      <tr v-for="row in shownRows" :key="row.row_id" :class="{removed:table.removed.includes(row.row_id),'grid-row-selected':selectedRawRows.has(String(row.row_id))}"><td class="table-action-column"><input type="checkbox" :checked="selectedRawRows.has(String(row.row_id))" :aria-label="'勾选原始行 '+row.row_id" @change="toggleRawRow(row)"/><button type="button" @click="recordKey='row:'+String(row.row_id)" :disabled="!!table.cell">详情</button><button :disabled="!canEdit||!!table.cell" @click="removeRow(row)">{{table.removed.includes(row.row_id)?'恢复':'删除'}}</button></td><td v-for="{column,index,style,pinned} in layoutColumns" :key="column.name" :style="style" data-db-cell tabindex="-1" :data-cell-key="JSON.stringify(['row',row.row_id,index])" @keydown="onTableCellKey($event,row,index)" @click="focusGridCell" @dblclick="openGridCell(row,index,false,$event)" :class="{'table-pinned':pinned,changed:table.edits[row.row_id]&&Object.prototype.hasOwnProperty.call(table.edits[row.row_id],column.name),'grid-null':value(row,index)===null}" :title="String(value(row,index)??'NULL').slice(0,1000)"><span class="cell">{{value(row,index)===null?'NULL':String(value(row,index)).slice(0,240)}}</span></td></tr>
      <tr v-for="row in shownInserts" :key="row.id" class="inserted"><td class="table-action-column"><button type="button" @click="recordKey='insert:'+String(row.id)" :disabled="!!table.cell">详情</button><button :disabled="!canEdit||!!table.cell" @click="table.inserts=table.inserts.filter((item:any)=>item.id!==row.id)">移除新行</button></td><td v-for="{column,index,style,pinned} in layoutColumns" :key="column.name" :style="style" :class="{'table-pinned':pinned}" data-db-cell tabindex="-1" :data-cell-key="JSON.stringify(['insert',row.id,index])" @keydown="onTableCellKey($event,row,index,true)" @click="focusGridCell" @dblclick="openGridCell(row,index,true,$event)"><span class="cell">{{insertValueLabel(row.values,column.name)}}</span></td></tr>
    </tbody></table></div>
    <div v-else-if="dataViewMode==='table' && transposed" v-roving-cells class="grid table-transposed" aria-label="转置表数据，只读">
      <table><thead><tr><th>字段 / 行</th><th v-for="row in displayRows" :key="row.key"><button type="button" @click="recordKey=row.key">{{row.id}} · {{rowStatus(row.status)}}</button></th></tr></thead>
      <tbody><tr v-for="{column,index} in layoutColumns" :key="column.name"><th>{{column.name}}</th><td v-for="row in displayRows" :key="row.key" data-db-cell tabindex="-1" :data-cell-key="JSON.stringify([row.key,index])" @keydown="moveGridFocus($event)" @keydown.enter.prevent="openProjectedCell(row,index,$event)" @dblclick="openProjectedCell(row,index,$event)">{{projectedValue(row,index)===null?'NULL':String(projectedValue(row,index)).slice(0,240)}}</td></tr></tbody></table>
    </div>
    <div v-else-if="dataViewMode==='tree'" class="table-tree" aria-label="表数据树形视图，只读">
      <details v-for="row in displayRows" :key="row.key" :open="expandedTableRows.has(row.key)" @toggle="toggleTableTree(row.key,$event)"><summary>▤ {{row.id}} · {{rowStatus(row.status)}}</summary>
        <dl v-if="expandedTableRows.has(row.key)"><div v-for="{column,index} in layoutColumns" :key="column.name"><dt>{{column.name}}</dt><dd><button type="button" @click="openProjectedCell(row,index,$event)">{{projectedValue(row,index)===null?'NULL':String(projectedValue(row,index)).slice(0,240)}}</button></dd></div></dl>
      </details>
    </div>
    <div v-else><p v-if="readText.truncated" class="warning" role="status">预览已截断，不是完整 JSON。导出仅包含当前批次原始数据，不含未提交草稿；含二进制字段时无法导出。</p><pre class="table-text" aria-label="表数据 JSON 文本预览，只读">{{readText.text}}</pre></div>
    <section v-if="recordRow" class="cell-editor" aria-label="表数据记录详情">
      <strong>记录 {{recordRow.id}} · {{rowStatus(recordRow.status)}} · 只读投影</strong><button type="button" @click="recordKey=''">关闭记录详情</button>
      <div class="record-field" v-for="{column,index} in layoutColumns" :key="column.name"><span>{{column.name}} · {{column.datatype}}</span><button type="button" :disabled="!!table.cell" @click="openProjectedCell(recordRow,index,$event)">{{projectedValue(recordRow,index)===null?'NULL':String(projectedValue(recordRow,index)).slice(0,240)}}</button></div>
      <small>可见列、当前已读取批次及草稿投影。查看不产生写入；选择字段查看完整值。</small>
    </section>
    <section v-if="readOnlyCell" class="cell-editor" aria-label="只读值详情" @keydown.esc.stop.prevent="closeReadOnly"><strong>{{readOnlyCell.name}} · {{readOnlyCell.type}} · 只读</strong><label v-if="readOnlyCell.formatted!==null"><input v-model="prettyCell" type="checkbox"/>JSON 格式化（仅显示）</label><textarea ref="readOnlyText" :value="prettyCell&&readOnlyCell.formatted!==null?readOnlyCell.formatted:readOnlyCell.text" readonly rows="4" aria-label="只读单元格内容"/><button @click="closeReadOnly">关闭详情</button></section>
    <section v-if="table.cell" ref="editHost" class="cell-editor" @keydown.esc.stop.prevent="table.cell=null"><strong>编辑 {{table.cell.column}} · 只修改草稿</strong><label><input v-model="table.cellNull" type="checkbox"/>设为 NULL（不同于空字符串）</label><textarea v-model="table.cellText" :disabled="table.cellNull" rows="4" aria-label="单元格值"/><button :disabled="!canEdit" @click="saveCell">保存到草稿（文本或 NULL）</button><button v-if="table.cell.insert" :disabled="!canEdit" @click="restoreDefault">恢复数据库默认值 DEFAULT</button><button v-if="!table.cell.insert&&table.edits[table.cell.id]&&Object.prototype.hasOwnProperty.call(table.edits[table.cell.id],table.cell.column)" :disabled="!canEdit" @click="revertCell">仅撤销此格草稿</button><button @click="table.cell=null">不修改</button></section>
    <section v-if="table.ticket" class="confirmation" aria-label="DML 执行预览"><strong>请核对数据源、SQL 和绑定参数</strong><p>每行会重新锁定并比对原值。任一冲突导致整批回滚；应用成功后仍需单独提交事务。</p><div v-for="(statement,index) in table.ticket.statements" :key="index"><code>{{statement.sql}}</code><details><summary>{{statement.parameters.length}} 个绑定参数</summary><pre>{{JSON.stringify(statement.parameters,null,2)}}</pre></details></div><label><input v-model="acknowledged" type="checkbox"/>我已核对 {{config?.name}} / {{table.name}} 的 {{table.ticket.statements.length}} 项操作</label><button :disabled="!acknowledged||db.busy" @click="apply">应用到事务（不自动提交）</button><button :disabled="db.busy" @click="cancelPreview">取消预览</button></section>
    <div class="tools grid-section-bar"><strong>数据库批次</strong><button :disabled="blocked||dirtyTable(table)||table.offset===0" @click="load(0)">首批</button><button :disabled="blocked||dirtyTable(table)||table.offset===0" @click="load(table.offset-100)">上一批</button><span>服务端第 {{table.offset/100+1}} 批 · 已读取 {{table.page.rows.length}} 行</span><button :disabled="blocked||dirtyTable(table)||!table.page.has_more||table.offset>=50000" @click="load(table.offset+100)">下一批</button><small>不推断全表总量。</small></div>
    <GridPager :page="localPage.page" :total="localPage.total" :size="pageSize" :effective-size="effectivePageSize" :disabled="!!table.cell" scope="本批显示" @page="changeLocalPage" @size="pageSize=$event"><span>原始 {{shownRows.length}} 行 + 草稿 {{shownInserts.length}} 行</span></GridPager>
    <div v-show="extractOptions" class="tools grid-extract-options"><input ref="fileInput" type="file" accept=".csv,.tsv,.json" class="file-input" @change="imported"/><button :disabled="!canEdit||!!table.cell" @click="fileInput?.click()">导入为新增草稿…</button><select v-model="exportFormat" aria-label="表数据导出格式"><option value="csv">CSV</option><option value="tsv">TSV</option><option value="json">JSON</option><option value="sql">SQL INSERT</option><option value="markdown">Markdown</option></select><label>导出范围 <select v-model="exportScope" aria-label="表数据导出范围"><option value="batch">已读取批次</option><option value="page">当前显示页</option><option value="selected">勾选原始行</option></select></label><label><input v-model="includeHidden" type="checkbox"/>包含隐藏列（显式选择）</label><button :disabled="!selectedRawRows.size" @click="selectedRawRows=new Set()">清除选区</button><button :disabled="db.busy||(exportScope==='selected'&&!exportRowsInScope.length)||!tableExportIndices.length" @click="exportData">导出所选范围</button><small>导出范围：{{exportRowsInScope.length}} 行 × {{tableExportIndices.length}} 列（{{includeHidden?'含隐藏列':'仅可见列'}}，原字段顺序，原始数据，不包含草稿；不是全表）。JSON 保留 NULL；SQL INSERT 要求全部字段。</small><small>导入最多 100 行；CSV 空字段保持空字符串，JSON null 保持 NULL。</small></div>
  </template>
  <p v-if="table.notice" role="status">{{table.notice}}</p>
</section>
</template>
<style scoped>
.table-data-editor{display:flex;flex-direction:column;min-width:0;gap:8px;color:inherit}.tools{display:flex;align-items:center;flex-wrap:wrap;gap:6px}.tools strong{margin-right:auto}.grid{overflow:auto;max-height:460px;border:1px solid #d6e0eb}table{border-collapse:collapse;min-width:100%;font:12px/1.5 ui-monospace,monospace}th,td{border:1px solid #e0e7ef;padding:3px;max-width:360px;white-space:pre}th{position:sticky;top:0;background:#f1f5fa;text-align:left;z-index:1}.cell{min-width:50px;max-width:350px;overflow:hidden;text-overflow:ellipsis;text-align:left;width:100%;background:transparent;border:0}.cell:disabled{opacity:1;color:inherit;cursor:default}.changed,.inserted{background:#f1faed}.removed{background:#fff0ef;text-decoration:line-through}.hint,small{font-size:11px;color:#627689}.warning{padding:7px;background:#fff7e3;color:#78591e}.confirmation,.cell-editor{border:1px solid #cbd8e6;border-radius:5px;padding:10px;background:#f6f9fc}.confirmation pre{max-height:160px;overflow:auto}.confirmation code{white-space:pre-wrap;overflow-wrap:anywhere}.cell-editor textarea{box-sizing:border-box;width:100%;font:12px/1.6 ui-monospace,monospace}.cell-editor label,.confirmation label{display:block;margin:7px 0}button,input,select,textarea{font:inherit;border:1px solid #c5d3e2;border-radius:4px;padding:5px 7px;color:inherit;background:#fff}button{cursor:pointer}button:disabled{opacity:.45;cursor:not-allowed}.file-input{display:none}p{margin:3px 0;overflow-wrap:anywhere}
.grid td[data-db-cell]:focus-visible{outline:2px solid #3488dd;outline-offset:-2px;background:#e1eeff;color:#15263c}
.table-layout-grid{table-layout:fixed;width:max-content;min-width:0}.table-layout-grid th,.table-layout-grid td{box-sizing:border-box}
.table-layout-grid .table-action-column{position:sticky;left:0;min-width:78px;width:78px;max-width:78px;z-index:4;background:#f1f5fa}
.table-layout-grid td.table-pinned{background:#f1f5fa;color:#26374b}.table-layout-grid td.table-pinned.changed,.table-layout-grid .inserted td.table-pinned{background:#f1faed}
.table-layout-grid .removed td.table-pinned{background:#fff0ef}
</style>

<style scoped>
.table-data-editor{height:100%;min-height:0;overflow:auto}
.table-data-views{display:flex;gap:5px;align-items:center;flex-wrap:wrap;padding:4px 7px;border:1px solid #344257;background:#1d2635;font-size:11px;color:#a5b6cc}
.table-data-views button{padding:4px 9px;color:#bfcede;border:1px solid #39485e;background:#222e40;border-radius:3px}
.table-data-views button[aria-pressed=true]{border-color:#5c84b3;background:#324f74;color:#fff}
.table-data-views button:disabled{opacity:.35}.view-hint{margin-left:auto;font-size:10px;color:#899bb0}
.table-data-editor .grid{resize:vertical;min-height:190px;max-height:66vh;overflow:auto;scrollbar-width:thin}
.table-transposed th{background:#263448;color:#bbd1ef;white-space:nowrap}
.table-tree{min-height:180px;max-height:56vh;overflow:auto;background:#161e29;border:1px solid #344155}
.table-tree details{padding:8px 12px;border-bottom:1px solid #2a374a}
.table-tree summary{cursor:pointer;color:#b8cce7}
.table-tree dl{padding:0 13px}.table-tree dl div{display:flex;gap:13px;padding:5px;border-bottom:1px solid #2c394d}
.table-tree dt{flex:0 0 35%;color:#91a9c7}.table-tree dd{margin:0;overflow-wrap:anywhere}
.table-text{padding:13px;min-height:160px;max-height:56vh;overflow:auto;white-space:pre;background:#121a25;color:#c9d7e9;font:12px/1.5 ui-monospace,monospace;border:1px solid #303f52}
</style>

<style scoped>
.record-field{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:3px 0}.record-field span{min-width:100px}.record-field button{max-width:100%;overflow-wrap:anywhere;white-space:normal;text-align:left}
</style>

<style scoped>
.table-data-editor{--grid-line:#364256;--grid-toolbar:#232c3a;--grid-text:#d6dfeb;--grid-muted:#a5b5ca;--grid-accent:#72acff;gap:4px}
.table-data-editor .tools{padding:4px 7px;gap:4px 6px;font-size:11px}.table-data-editor .tools button,.table-data-views button{padding:4px 7px;min-height:26px;border-radius:4px}.grid-section-bar,.grid-active-filters,.grid-extract-options{border:1px solid var(--grid-line);border-radius:3px}.grid-selection-bar{background:#e5eefb;color:#254365;border:1px solid #99b6d8}.grid-selection-bar small{color:inherit}.grid-column-heading{position:relative;min-height:22px;padding-right:10px;display:flex;align-items:center}.grid-column-heading>button:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;text-align:left}.table-data-editor .grid th,.table-data-editor .grid td{height:25px;padding:3px 7px;box-sizing:border-box;line-height:1.45;overflow:hidden;text-overflow:ellipsis}.table-data-editor .grid .cell{display:block;pointer-events:none;min-width:0;max-width:none;white-space:pre;overflow:hidden;text-overflow:ellipsis}.table-layout-grid .table-action-column{padding:2px 3px;text-align:center}.table-action-column input{vertical-align:middle;margin:0 2px 0 0}.table-action-column button{font-size:10px;padding:1px 3px}
.table-layout-grid tbody tr:nth-child(even):not(.removed):not(.inserted) td:not(.changed):not(.table-pinned):not(.table-action-column){background:#f1f5fa}.table-layout-grid tbody .grid-row-selected:not(.removed) td:not(.changed){background:#dbe9fc;color:#203d63}.table-layout-grid td.grid-null{font-style:italic;opacity:.82}.table-data-editor .grid td[data-db-cell]:focus-visible{outline:2px solid #3488dd;outline-offset:-2px;background:#e1eeff;color:#15263c}
</style>
