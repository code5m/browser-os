<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch} from 'vue';
import {useDatabaseStore} from '../state/useDatabaseStore';
import {buildResultView, truncateText} from '../../../utils/dbUi';
import {decodeDbRows} from '../model/resultProjection.mjs';
import {nextColumnOrder, sortResultRows, projectResultExport, describeGridValue, moveGridFocus, rovingCells, boundedGridPageSize, nextExpandedRows, rememberResultView, readResultView, restoreGridTabStop, pageSelectionState, updatePageSelection, fitGridColumnWidth} from '../model/resultGrid.mjs';
import {exportRows, assertLosslessQueryExport} from '../model/studioSql.mjs';
import {readDock, resizedOutput, writeDock, markdownResult} from '../model/ideaDock.mjs';
import ColumnLayoutControls from './ColumnLayoutControls.vue';
import GridPager from './GridPager.vue';
import GridColumnResize from './GridColumnResize.vue';
import GridCellMenu from './GridCellMenu.vue';
import GridSelectionTools from './GridSelectionTools.vue';
import {useGridSurface, type GridPoint, type GridMenuItem} from './useGridSurface';
import {GRID_CONTINUOUS_COLUMNS,encodeGridClipboard} from '../model/gridInteraction.mjs';
import {readColumnLayout,saveColumnLayout,gridColumns,gridColumnStyle} from '../model/columnLayout.mjs';

const db = useDatabaseStore();
const vRovingCells=rovingCells;
const emit = defineEmits<{(e:'maximize', value:boolean):void;(e:'pin',id:string):void}>();
function pinResult(){const id=db.pinCurrentResult();if(id)emit('pin',id);}
type ViewMode = 'table'|'tree'|'text';
const saved=readDock();
const resultOpen=ref(saved.resultOpen);
const resultMaximized=ref(saved.resultMaximized);
const resultHeight=ref(saved.output);
const resultViewMode=ref<ViewMode>('table');
const transposed=ref(false);
const exportFormat=ref('csv');
const filter=ref('');
const filterColumn=ref(-1);
const page=ref(0);
const sortOrder=ref<{column:number;descending:boolean}[]>([]);
const pageSize=ref(50);
const exportScope=ref<'matched'|'page'|'selected'>('matched');
const includeHidden=ref(false);
const exportOptions=ref(false);
const selectedRows=ref<Set<number>>(new Set());
const expandedResultRows=ref<Set<number>>(new Set());
function toggleResultTree(row:unknown[],event:Event){
  const element=event.currentTarget as HTMLDetailsElement;
  const index=rowIndices.value.get(row as any);
  if(index!==undefined&&element.isConnected&&displayed.value.includes(row as any))
    expandedResultRows.value=nextExpandedRows(expandedResultRows.value,index,element.open);
}
const columnLayout=ref(readColumnLayout(null,0));
const hiddenColumns=computed(()=>new Set<number>(columnLayout.value.hidden));
const valueEditor=ref<{name:string;type:string;text:string;formatted:string|null}|null>(null);
const recordIndex=ref<number|null>(null);
const prettyValue=ref(false);
const valueText=ref<HTMLTextAreaElement|null>(null);
let valueOrigin:HTMLElement|null=null;
const sourceOpen=ref(false);
const notice=ref('');
let copyGeneration=0;
let copyFlight=0;
let restoringView=false;
let outputGeneration=0;
let outputDisposed=false;
const copyBusy=ref(false);
const outputHost=ref<HTMLElement|null>(null);
const gridHost=ref<HTMLElement|null>(null),continuous=ref(false);
const raw=computed(()=>db.document.raw);
const view=computed(()=>raw.value?buildResultView(raw.value):null);
const nativeIncomplete=computed(()=>!!view.value&&(view.value.truncated||view.value.fieldTruncated||['cancelled','timeout','failed'].includes(view.value.state)));
const optimizerEstimate=computed(()=>/^\s*EXPLAIN\s+SELECT\b/i.test(db.resultSqlSource||'')&&db.configs.find(c=>c.id===db.document.connId)?.kind==='mysql');
// Preserve decoded scalar types for sorting, filtering, copying and export.
// The display projection may truncate text, but it never feeds an exporter.
const rawRows=computed(()=>decodeDbRows(raw.value?.rows ?? []));
const sourceLabel=computed(()=>{
  const conn=db.connections.find(c=>c.id===db.document.connId);
  return conn?.name||'未绑定数据源';
});
function compareCells(a:unknown,b:unknown):number {
  if(a===b)return 0;
  if(a===null||a===undefined)return -1;
  if(b===null||b===undefined)return 1;
  if(typeof a==='number'&&typeof b==='number')return a-b;
  if(typeof a==='boolean'&&typeof b==='boolean')return Number(a)-Number(b);
  return String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'});
}
function displayCell(value:unknown):string {
  if(value===null||value===undefined)return 'NULL';
  if(typeof value==='boolean')return value?'true':'false';
  if(typeof value==='number')return String(value);
  return truncateText(String(value),200);
}
const rows=computed(()=>{
  const needle=filter.value.toLocaleLowerCase();
  const matches=(cell:unknown)=>String(cell??'NULL').toLocaleLowerCase().includes(needle);
  const filtered=rawRows.value.filter(row=>filterColumn.value<0?row.some(matches):matches(row[filterColumn.value]));
  return sortResultRows(filtered,sortOrder.value,compareCells) as typeof filtered;
});
const effectivePageSize=computed(()=>boundedGridPageSize(pageSize.value,view.value?.columns.length||1));
const displayed=computed(()=>rows.value.slice(page.value*effectivePageSize.value,(page.value+1)*effectivePageSize.value));
const rowIndices=computed(()=>new Map(rawRows.value.map((row,index)=>[row,index])));
const pageKeys=computed(()=>gridRows.value.map(row=>rowIndices.value.get(row)).filter((key):key is number=>key!==undefined));
const pageSelection=computed(()=>pageSelectionState(selectedRows.value,pageKeys.value));
function selectPage(checked:boolean){selectedRows.value=updatePageSelection(selectedRows.value,pageKeys.value,checked);}
function resizeColumn(index:number,width:number){if(!view.value||index<0||index>=view.value.columns.length)return;const widths=[...columnLayout.value.widths];widths[index]=width;applyLayout({...columnLayout.value,widths});}
function fitColumn(index:number){if(view.value)resizeColumn(index,fitGridColumnWidth(view.value.columns[index],rawRows.value.slice(0,64).map(row=>row[index])));}
function focusGridCell(event:MouseEvent){if(event.target===event.currentTarget)(event.currentTarget as HTMLElement).focus();}
const recordRow=computed(()=>recordIndex.value===null?null:rawRows.value[recordIndex.value]??null);
function showRecord(row:unknown[]){recordIndex.value=rowIndices.value.get(row as any)??null;valueEditor.value=null;}
function rowSelected(row:unknown[]){const index=rowIndices.value.get(row as any);return index!==undefined&&selectedRows.value.has(index);}
function toggleRow(row:unknown[]){const index=rowIndices.value.get(row as any);if(index===undefined)return;const next=new Set(selectedRows.value);if(next.has(index))next.delete(index);else next.add(index);selectedRows.value=next;}
const exportSourceRows=computed(()=>exportScope.value==='page'?gridRows.value:exportScope.value==='selected'?rows.value.filter(row=>rowSelected(row)):rows.value);
const layoutScope=computed(()=>db.document.connId&&db.resultSqlSource&&view.value?JSON.stringify(['query',db.document.connId,db.resultSqlSource,view.value.columns]):null);
const visibleColumns=computed(()=>gridColumns(view.value?.columns||[],columnLayout.value));
const normalGrid=computed(()=>resultOpen.value&&resultViewMode.value==='table'&&!transposed.value&&!!view.value?.columns.length);
const continuousAvailable=computed(()=>normalGrid.value&&visibleColumns.value.length<=GRID_CONTINUOUS_COLUMNS);
const continuousActive=computed(()=>continuous.value&&continuousAvailable.value);
const gridRows=computed(()=>continuousActive.value?rows.value:displayed.value);
const gridBase=computed(()=>continuousActive.value?0:page.value*effectivePageSize.value);
const gridRowKeys=computed(()=>gridRows.value.map(row=>String(rowIndices.value.get(row))));
const gridColumnIds=computed(()=>visibleColumns.value.map((column:any)=>column.index));
const grid=useGridSurface({host:gridHost,rows:gridRowKeys,columns:gridColumnIds,enabled:normalGrid,scope:()=>raw.value,owner:()=>db.activeDocument,copy:format=>void copyGridData(format)});
const {menu:cellMenu,size:rangeSize,windowRange:virtualWindow}=grid;
const virtualRows=computed(()=>gridRows.value.slice(virtualWindow.value.start,virtualWindow.value.end));
const gridMenuTitle=computed(()=>cellMenu.value?(view.value?.columns[cellMenu.value.point.column]||'字段')+' · 原始第 '+(Number(cellMenu.value.point.row)+1)+' 行':'单元格');
const gridMenuItems=computed<GridMenuItem[]>(()=>[
  {id:'value',label:'查看完整值',shortcut:'F2'},
  {id:'record',label:'查看记录 (Record View)'},
  {id:'copy-cell',label:'复制单元格 TSV',disabled:copyBusy.value,separator:true},
  {id:'copy-column',label:'复制字段名',disabled:copyBusy.value},
  {id:'copy-range',label:'复制矩形选区 TSV',shortcut:'Ctrl+C',disabled:copyBusy.value},
  {id:'copy-json',label:'复制选区 JSON（含 NULL）',disabled:copyBusy.value},
  {id:'row',label:'选择整行单元格',separator:true},
  {id:'column',label:'选择整列单元格'},
  {id:'all',label:'选择当前视图所有单元格',shortcut:'Ctrl+A'},
  {id:'check-row',label:'切换当前原始行勾选'},
  {id:'clear',label:'清空矩形选区',shortcut:'Esc'}
]);
function chooseGridAction(id:string){
  const point=cellMenu.value?.point;if(!point||!normalGrid.value)return;
  const row=rawRows.value[Number(point.row)],name=view.value?.columns[point.column],origin=grid.elementFor(point);
  grid.closeMenu(true);if(!row||name===undefined)return;
  switch(id){
    case 'value':openCell(name,row[point.column],origin);break;
    case 'record':showRecord(row);break;
    case 'copy-cell':void copyGridData('tsv',point);break;
    case 'copy-column':void copyGridData('tsv',point,true);break;
    case 'copy-range':void copyGridData('tsv');break;
    case 'copy-json':void copyGridData('json');break;
    case 'row':grid.selectRow(point);break;
    case 'column':grid.selectColumn(point);break;
    case 'all':grid.selectAll();break;
    case 'check-row':toggleRow(row);break;
    case 'clear':grid.clear();break;
  }
}
const exportIndices=computed(()=>view.value?.columns.map((_,index)=>index).filter(index=>includeHidden.value||!hiddenColumns.value.has(index))||[]);
const textPreview=computed(()=>{
  try{
    const text=exportText();
    return text.length>160000?text.slice(0,160000)+'…仅文本预览被截断；导出仍仅包含已读取的结果，不能恢复数据库未返回的数据。':text;
  }catch(error){return '无法生成文本预览：'+String(error);}
});
function captureResultView(owner:string,result:object|null){
  if(!result)return;
  const scroller=outputHost.value?.querySelector<HTMLElement>('.db-result-scroller,.db-result-text');
  rememberResultView(owner,toRaw(result),{
    filter:filter.value,filterColumn:filterColumn.value,sortOrder:sortOrder.value.map(item=>({...item})),
    page:page.value,pageSize:pageSize.value,resultViewMode:resultViewMode.value,transposed:transposed.value,continuous:continuous.value,
    exportFormat:exportFormat.value,exportScope:exportScope.value,includeHidden:includeHidden.value,
    selected:[...selectedRows.value],expanded:[...expandedResultRows.value],sourceOpen:sourceOpen.value,
    top:scroller?.scrollTop||0,left:scroller?.scrollLeft||0,
    cellKey:scroller?.querySelector<HTMLElement>('[data-db-cell][tabindex="0"]')?.dataset.cellKey||''
  });
}
watch(()=>[db.activeDocument,raw.value] as const,([owner,result],previous)=>{
  if(previous?.[1])captureResultView(previous[0],previous[1]);
  ++outputGeneration;++copyGeneration;
  const token=outputGeneration,savedView=result?readResultView(owner,toRaw(result)):null;
  restoringView=true;
  try{
    filter.value=savedView?.filter||'';filterColumn.value=savedView?.filterColumn??-1;
    sortOrder.value=savedView?.sortOrder||[];pageSize.value=savedView?.pageSize??50;
    resultViewMode.value=savedView?.resultViewMode||'table';transposed.value=savedView?.transposed??false;continuous.value=savedView?.continuous===true;
    exportFormat.value=savedView?.exportFormat||'csv';exportScope.value=savedView?.exportScope||'matched';
    includeHidden.value=savedView?.includeHidden??false;
    selectedRows.value=new Set<number>(savedView?.selected||[]);expandedResultRows.value=new Set<number>(savedView?.expanded||[]);
    columnLayout.value=readColumnLayout(layoutScope.value,view.value?.columns.length||0);
    page.value=Math.min(savedView?.page??0,Math.max(0,Math.ceil(rows.value.length/effectivePageSize.value)-1));
    valueEditor.value=null;valueOrigin=null;recordIndex.value=null;sourceOpen.value=!!savedView?.sourceOpen&&resultOpen.value;notice.value='';
  }finally{restoringView=false;}
  if(result&&!savedView){resultOpen.value=true;saveResultDock();}
  if(savedView)void nextTick(()=>{
    if(outputDisposed||token!==outputGeneration||db.activeDocument!==owner||raw.value!==result)return;
    const scroller=outputHost.value?.querySelector<HTMLElement>('.db-result-scroller,.db-result-text');
    if(scroller){scroller.scrollTop=savedView.top;scroller.scrollLeft=savedView.left;grid.refresh();void nextTick(()=>{if(!outputDisposed&&token===outputGeneration&&db.activeDocument===owner&&raw.value===result)restoreGridTabStop(scroller,savedView.cellKey);});}
  });
},{immediate:true});
watch([filter,filterColumn],()=>{if(restoringView)return;page.value=0;valueEditor.value=null;valueOrigin=null;selectedRows.value=new Set();recordIndex.value=null;},{flush:'sync'});
watch([page,pageSize,resultViewMode,transposed,filter,filterColumn],()=>{if(restoringView)return;valueEditor.value=null;valueOrigin=null;recordIndex.value=null;expandedResultRows.value=new Set();},{flush:'sync'});
watch(pageSize,()=>{if(!restoringView)page.value=0;},{flush:'sync'});
function saveResultDock(){
  writeDock({...readDock(),output:resultHeight.value,resultOpen:resultOpen.value,resultMaximized:resultMaximized.value});
}
function toggleSqlSource(){
  if(!resultOpen.value){resultOpen.value=true;sourceOpen.value=true;saveResultDock();return;}
  sourceOpen.value=!sourceOpen.value;
}
function toggleResults(){
  resultOpen.value=!resultOpen.value;
  if(!resultOpen.value)sourceOpen.value=false;
  if(!resultOpen.value && resultMaximized.value){resultMaximized.value=false;emit('maximize',false);}
  saveResultDock();
}
function toggleMaximized(){
  if(!resultOpen.value)resultOpen.value=true;
  resultMaximized.value=!resultMaximized.value;
  emit('maximize',resultMaximized.value);
  saveResultDock();
}
let clearOutputDrag=()=>{};
function onOutputPointerDown(event:PointerEvent){
  if(event.button!==0 || !outputHost.value || !resultOpen.value || resultMaximized.value)return;
  event.preventDefault();
  clearOutputDrag();
  const initial=resultHeight.value;
  const start=event.clientY;
  const available=outputHost.value.parentElement?.getBoundingClientRect().height||700;
  const move=(next:PointerEvent)=>{resultHeight.value=resizedOutput(initial,next.clientY-start,available);};
  const finish=()=>{clearOutputDrag();saveResultDock();};
  const clear=()=>{
    window.removeEventListener('pointermove',move);
    window.removeEventListener('pointerup',finish);
    window.removeEventListener('pointercancel',finish);
    window.removeEventListener('blur',finish);
  };
  clearOutputDrag=()=>{clearOutputDrag=()=>{};clear();};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',finish);
  window.addEventListener('pointercancel',finish);window.addEventListener('blur',finish);
}
function onOutputKeyDown(event:KeyboardEvent){
  if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
  event.preventDefault();
  resultHeight.value=resizedOutput(resultHeight.value,event.key==='ArrowUp'?-16:16,outputHost.value?.parentElement?.clientHeight||700);
  saveResultDock();
}
function sort(index:number,append=false){sortOrder.value=nextColumnOrder(sortOrder.value,index,append);page.value=0;}
function removeSort(index:number){sortOrder.value=sortOrder.value.filter(item=>item.column!==index);page.value=0;}
function sortLabel(index:number){const position=sortOrder.value.findIndex(item=>item.column===index);return position<0?'':(sortOrder.value[position].descending?' ↓':' ↑')+(position+1);}
function applyLayout(next:any){columnLayout.value=saveColumnLayout(layoutScope.value,next,view.value?.columns.length||0);}
async function locateColumn(index:number){
  resultViewMode.value='table';transposed.value=false;
  await nextTick();
  const header=outputHost.value?.querySelector<HTMLElement>('th[data-column-index="'+index+'"]');
  header?.scrollIntoView({block:'nearest',inline:'nearest'});header?.querySelector<HTMLElement>('button')?.focus();
}
function exportText(){
  const v=view.value;
  if(!v)return '';
  // Validate the exact raw row/column projection before decoding binary placeholders.
  const nativeRows=raw.value?.rows??[];
  const projected=exportSourceRows.value.map(row=>{
    const index=rowIndices.value.get(row);
    if(index===undefined||!Array.isArray(nativeRows[index]))throw new Error('结果范围已变化，请重新选择');
    return exportIndices.value.map(column=>nativeRows[index][column]);
  });
  assertLosslessQueryExport(projected);
  const scope=projectResultExport(v.columns,exportSourceRows.value,exportIndices.value);
  if(exportScope.value==='selected'&&!scope.rows.length)throw new Error('请先勾选要导出的行');
  if(exportFormat.value==='markdown')return markdownResult(scope.columns,scope.rows);
  if(exportFormat.value!=='json'&&scope.rows.some(row=>row.some(value=>value===null||value===undefined)))throw new Error('CSV/TSV 无法无歧义区分 NULL 与空字符串，请选择 JSON');
  return exportRows(scope.columns,scope.rows,exportFormat.value);
}
async function copyData(){
  if(copyBusy.value)return;
  const generation=outputGeneration,request=++copyGeneration,flight=++copyFlight,owner=db.activeDocument,result=raw.value;
  const owns=()=>!outputDisposed&&generation===outputGeneration&&request===copyGeneration&&owner===db.activeDocument&&result===raw.value;
  const summary=exportSourceRows.value.length+' 行 × '+exportIndices.value.length+' 列 · '+exportFormat.value.toUpperCase();
  copyBusy.value=true;
  try{const text=exportText();await navigator.clipboard.writeText(text);if(owns())notice.value='已复制本次请求的范围：'+summary+'（仅已读取数据）';}
  catch(error){if(owns())notice.value='复制失败：'+String(error);}
  finally{if(flight===copyFlight)copyBusy.value=false;}
}
async function copyGridData(format:'tsv'|'json',point?:GridPoint,columnOnly=false){
  if(copyBusy.value||!raw.value||!view.value||!normalGrid.value)return;
  const generation=outputGeneration,request=++copyGeneration,flight=++copyFlight,owner=db.activeDocument,result=raw.value;
  const owns=()=>!outputDisposed&&generation===outputGeneration&&request===copyGeneration&&owner===db.activeDocument&&result===raw.value;
  copyBusy.value=true;
  try{
    const scope=point?{rowKeys:[point.row],columns:[point.column]}:grid.selection();
    const names=scope.columns.map((column:number)=>view.value!.columns[column]);
    if(names.some((name:unknown)=>typeof name!=='string'))throw Error('字段已变化');
    let text:string;
    if(columnOnly)text=names[0];
    else{
      const nativeRows=result.rows??[];
      const projected=scope.rowKeys.map((key:string)=>{
        const row=nativeRows[Number(key)];
        if(!Number.isInteger(Number(key))||!Array.isArray(row)||scope.columns.some((column:number)=>column<0||column>=row.length))throw Error('结果范围已变化');
        return scope.columns.map((column:number)=>row[column]);
      });
      assertLosslessQueryExport(projected);
      text=encodeGridClipboard(names,decodeDbRows(projected),format);
    }
    await navigator.clipboard.writeText(text);
    if(owns())notice.value=columnOnly?'已复制本次字段名。':'已复制本次矩形：'+scope.rowKeys.length+' 行 × '+scope.columns.length+' 列 · '+format.toUpperCase()+'（仅已返回值'+(nativeIncomplete.value?'；原生结果可能已截断':'')+'）。';
  }catch(error){if(owns())notice.value='复制矩形失败：'+(String(error).includes('DB_GRID_NULL_USE_JSON')?'含 NULL，请选择 JSON。':String(error));}
  finally{if(flight===copyFlight)copyBusy.value=false;}
}
function downloadData(){
  try{
    const contents=exportText();
    const ext=exportFormat.value==='markdown'?'md':exportFormat.value;
    const blob=new Blob([ext==='csv'||ext==='tsv'?'\uFEFF'+contents:contents],{type:'text/plain;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;link.download='browseros-result-'+new Date().toISOString().slice(0,10)+'.'+ext;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    ++copyGeneration;
    notice.value='已向 WebView 发起 '+link.download+' 的下载请求；实际文件是否保存尚未确认，不会查询更多数据。';
  }catch(error){notice.value='导出失败：'+String(error);}
}
function openCell(name:string,value:unknown,origin?:Event|HTMLElement|null){
  valueOrigin=origin instanceof HTMLElement?origin:(origin?.currentTarget as HTMLElement|null)||null;
  valueEditor.value={name,...describeGridValue(value)};prettyValue.value=false;
  void nextTick(()=>valueText.value?.focus());
}
function closeCell(){
  const target=valueOrigin;valueEditor.value=null;valueOrigin=null;
  const owner=db.activeDocument,result=raw.value;
  void nextTick(()=>{
    if(owner!==db.activeDocument||result!==raw.value)return;
    if(target?.isConnected){target.focus();return;}
    if(target?.dataset.gridRow!==undefined&&target.dataset.gridCol!==undefined&&normalGrid.value)void grid.focusPoint({row:target.dataset.gridRow,column:Number(target.dataset.gridCol)});
    else gridHost.value?.focus({preventScroll:true});
  });
}
function resultCellKey(event:KeyboardEvent,name:string,value:unknown){if(moveGridFocus(event))return;if(event.target===event.currentTarget&&['Enter','F2'].includes(event.key)&&!event.isComposing&&!event.ctrlKey&&!event.altKey&&!event.metaKey){event.preventDefault();event.stopPropagation();openCell(name,value,event);}}
onMounted(()=>emit('maximize',resultMaximized.value));
onBeforeUnmount(()=>{captureResultView(db.activeDocument,raw.value);outputDisposed=true;++outputGeneration;++copyGeneration;clearOutputDrag();emit('maximize',false);});
</script>

<template>
<div ref="outputHost" class="db-result-dock" :class="{'is-collapsed':!resultOpen,'is-maximized':resultMaximized}" :style="{'--db-result-height':resultHeight+'px'}">
  <div v-if="resultOpen&&!resultMaximized" class="db-output-splitter" role="separator" tabindex="0" aria-label="拖动调整 Output 高度" aria-orientation="horizontal" aria-valuemin="130" aria-valuemax="750" :aria-valuenow="resultHeight" :aria-valuetext="resultHeight+' 像素'" @pointerdown="onOutputPointerDown" @keydown="onOutputKeyDown"></div>
  <section class="ide-result-pane" aria-label="SQL Output 结果面板">
    <header class="ide-output-head">
      <strong>▤ Output</strong>
      <span class="output-source" :title="sourceLabel">{{sourceLabel}}</span>
      <span v-if="view" class="output-status">{{view.rowLabel}} · {{view.elapsedLabel}}</span>
      <button v-if="view" type="button"  :aria-expanded="resultOpen&&sourceOpen" @click="toggleSqlSource">SQL 来源</button>
      <span v-if="db.document.queryId" class="output-status" role="status">{{db.document.cancelNotice||'当前查询进行中；已有结果不代表本轮成功'}}</span>
      <button v-if="db.document.queryId" type="button" :disabled="db.document.cancelState==='requesting'||db.document.cancelState==='requested'" @click="db.cancelQuery()">{{db.document.cancelState==='requested'?'已请求取消':db.document.cancelState==='requesting'?'请求中…':db.document.cancelState==='unknown'?'重新请求取消':'取消当前查询'}}</button>
      <button v-if="view&&view.columns.length" type="button" @click="pinResult">固定结果</button>
      <span class="output-spacer"></span>
      <button type="button" :aria-pressed="resultMaximized" :title="resultMaximized?'退出最大化':'最大化 Output'" @click="toggleMaximized">{{resultMaximized?'▣ 还原':'□ 最大化'}}</button>
      <button type="button" :aria-expanded="resultOpen" @click="toggleResults">{{resultOpen?'⌄ 收起':'⌃ 展开'}}</button>
    </header>
    <p v-if="db.pinNotice" class="output-note" role="status">{{db.pinNotice}}</p>
    <p v-if="!db.document.queryId&&db.document.cancelNotice" class="output-note" role="status">{{db.document.cancelNotice}}</p>
    <p v-if="resultMaximized&&db.document.error" class="output-warning" role="alert">{{db.document.error}}</p>
    <div v-if="resultOpen" class="ide-output-body">
      <section v-if="sourceOpen&&view" class="db-result-source" aria-label="本次结果的 SQL 来源"><strong>本次会话 · 实际执行语句</strong><pre v-if="db.resultSqlSource">{{db.resultSqlSource}}</pre><p v-else>此结果没有可验证的语句来源，不猜测或使用当前编辑器草稿。</p><small>只读查看，不自动执行、复制或持久化 SQL。</small></section>
      <nav class="db-result-toolbar" aria-label="数据结果操作">
        <button type="button" :aria-expanded="exportOptions" @click="exportOptions=!exportOptions" title="选择数据导出格式与范围">{{exportFormat.toUpperCase()}} · 导出设置</button>
        <span v-if="view" class="output-status">{{exportSourceRows.length}} 行 × {{exportIndices.length}} 列 · {{includeHidden?'含隐藏列':'可见列'}} · {{exportScope==='page'?(continuousActive?'当前连续视图':'当前页'):exportScope==='selected'?'勾选行':'已读匹配结果'}}</span>
        <button type="button" :disabled="copyBusy||!view||!exportIndices.length||(exportScope==='selected'&&!exportSourceRows.length)" @click="copyData">{{copyBusy?'复制中…':'复制'}}</button>
        <button type="button" :disabled="!view||!exportIndices.length||(exportScope==='selected'&&!exportSourceRows.length)" @click="downloadData">导出</button>
        <span class="output-divider"></span>
        <button v-for="mode in (['table','tree','text'] as const)" :key="mode" type="button" :aria-pressed="resultViewMode===mode" @click="resultViewMode=mode">{{mode==='table'?'Table':mode==='tree'?'Tree':'Text'}}</button>
        <button type="button" :disabled="resultViewMode!=='table'||!view" :aria-pressed="transposed" title="交换字段和记录的方向" @click="transposed=!transposed">⇄ 转置</button>
        <ColumnLayoutControls v-if="view" :names="view.columns" :model-value="columnLayout" @update:model-value="applyLayout" @locate="locateColumn"/>
        <button v-if="normalGrid" type="button" :disabled="!continuousAvailable" :aria-pressed="continuousActive" :title="continuousAvailable?'仅滚动已读取的匹配结果；不会再次查询':'宽表保护：超过 128 个可见列时保留有界分页'" @click="continuous=!continuous">连续滚动</button>
        <div v-show="exportOptions" class="grid-extract-options" aria-label="数据导出设置">
        <label>Data Extractors
          <select v-model="exportFormat" class="db-result-extractors" aria-label="数据导出器">
            <option value="csv">CSV</option><option value="tsv">TSV</option><option value="json">JSON</option>
            <option value="markdown">Markdown</option>
          </select>
        </label>
        <label v-if="view">导出范围 <select v-model="exportScope" aria-label="导出行范围"><option value="matched">已加载匹配结果</option><option value="page">{{continuousActive?'当前连续视图':'当前页'}}</option><option value="selected">勾选行</option></select></label>
        <label v-if="view"><input v-model="includeHidden" type="checkbox"/>包含隐藏列（显式选择）</label>
        <span v-if="view" class="output-status">复制／导出：{{exportSourceRows.length}} 行 × {{exportIndices.length}} 列；{{includeHidden?'含隐藏列':'仅可见列'}}；不是全库。列按原字段顺序导出；JSON 保留 NULL；Markdown 为展示格式。</span>

        </div>
        <div class="grid-filter-bar">
        <strong v-if="view" class="output-status">本地筛选／排序：仅已读取 {{rawRows.length}} 行</strong>
        <select v-if="view" v-model.number="filterColumn" aria-label="本地筛选字段"><option :value="-1">所有列</option><option v-for="(column,index) in view.columns" :key="index" :value="index">{{column}}（第 {{index+1}} 列）</option></select>
        <input v-model="filter" type="search" class="db-output-filter" aria-label="本地筛选已读取结果" placeholder="仅筛选已读取行…" />
        <span v-if="view" class="output-status">普通点击单列排序；Shift+点击追加，最多 8 列</span>
        <button v-for="(item,index) in sortOrder" :key="item.column" type="button" @click="removeSort(item.column)" :aria-label="'移除排序 '+view?.columns[item.column]">{{index+1}} {{view?.columns[item.column]}} {{item.descending?'DESC':'ASC'}} ×</button>
        <button v-if="filter||filterColumn!==-1" type="button" @click="filter='';filterColumn=-1">清除筛选</button>
        </div>
      </nav>
      <p v-if="view&&filter&&rows.length===0" class="output-note" role="status">当前已读取 {{rawRows.length}} 行无匹配；这不代表整个数据库无匹配。</p>
      <p v-if="notice" class="output-note" role="status">{{notice}}</p>
      <nav v-if="db.document.batchResults?.length>1" class="db-batch-tabs" aria-label="多语句执行结果"><button v-for="(batch,index) in db.document.batchResults" :key="index" :aria-pressed="batch===raw" @click="db.selectBatchResult(index)">结果 {{index+1}}</button></nav>
      <div v-if="view" class="ide-result-content">
        <p v-if="optimizerEstimate" class="output-note" role="status">MySQL 优化器估算计划 · EXPLAIN SELECT · 非实际运行耗时或实测行数。</p>
        <p v-for="warning in view.warnings" :key="warning" class="output-warning">{{warning}}</p>
        <p v-if="view.truncated" class="output-warning" role="status">数据库返回的行数已受限；筛选、统计和导出仅基于已读取行。</p>
        <p v-if="view.fieldTruncated" class="output-warning" role="status">部分字段的返回值已被原生层截断；详情和导出不能恢复原值。</p>
        <p v-if="nativeIncomplete" class="output-note">当前结果可能不完整。需要更多数据时，请缩小只读查询范围并手动重新执行；本面板不会自动发起查询。</p>
        <div v-if="resultViewMode==='table'&&!transposed" class="db-grid-shell">
          <div ref="gridHost" v-roving-cells class="db-result-scroller db-grid-viewport" tabindex="-1" data-keyboard-shortcuts-owner="editor" aria-label="查询结果表格" @scroll.passive="grid.onScroll" @pointerdown="grid.onPointerDown" @pointermove="grid.onPointerMove" @contextmenu="grid.onContext" @keydown.capture="grid.onKey">
          <table class="db-result-table db-layout-grid db-grid-native" :aria-rowcount="gridRows.length+1">
            <thead><tr><th class="db-row-number"><input type="checkbox" :checked="pageSelection.all" :indeterminate.prop="pageSelection.partial" :disabled="!pageKeys.length" aria-label="选择当前视图全部已读行" :title="continuousActive?'选择全部已读取匹配行':'仅选择当前页'" @change="selectPage(($event.target as HTMLInputElement).checked)"/> #</th><th v-for="column in visibleColumns" :key="column.index" :data-column-index="column.index" :class="{'db-pinned':column.pinned}" :style="gridColumnStyle(column,true)"><div class="grid-column-heading"><button type="button" :title="column.name+' · 第 '+(column.index+1)+' 列'" @click="sort(column.index,$event.shiftKey)">{{column.name}}{{sortLabel(column.index)}}</button><GridColumnResize :key="column.index" :name="column.name+'（第 '+(column.index+1)+' 列）'" :width="column.width" @resize="resizeColumn(column.index,$event)" @fit="fitColumn(column.index)"/></div></th></tr></thead>
            <tbody>
            <tr v-if="virtualWindow.before" class="db-grid-spacer" aria-hidden="true"><td :colspan="visibleColumns.length+1" :style="{height:virtualWindow.before+'px'}"></td></tr>
            <tr v-for="(row,index) in virtualRows" :key="rowIndices.get(row)" :data-grid-index="virtualWindow.start+index" :aria-rowindex="virtualWindow.start+index+2" :class="{'grid-row-selected':rowSelected(row),'db-grid-alternate':(gridBase+virtualWindow.start+index)%2===1}"><th class="db-row-number"><input type="checkbox" :checked="rowSelected(row)" :aria-label="'选择第 '+(gridBase+virtualWindow.start+index+1)+' 行'" @change="toggleRow(row)"/> <button type="button" :aria-label="'查看记录 '+(gridBase+virtualWindow.start+index+1)" @click="showRecord(row)">{{gridBase+virtualWindow.start+index+1}}</button></th><td v-for="column in visibleColumns" :key="column.index" data-db-cell tabindex="-1" :data-cell-key="JSON.stringify([rowIndices.get(row),column.index])" :data-grid-row="String(rowIndices.get(row))" :data-grid-col="column.index" :class="{'db-pinned':column.pinned,'grid-null':row[column.index]==null,'db-grid-selected':grid.selected(String(rowIndices.get(row)),column.index)}" :style="gridColumnStyle(column)" :title="row[column.index]==null?'NULL':row[column.index]===''?'空字符串':String(row[column.index]).slice(0,1000)" @click="focusGridCell" @keydown="resultCellKey($event,column.name,row[column.index])" @dblclick="openCell(column.name,row[column.index],$event)">{{displayCell(row[column.index])}}</td></tr>
            <tr v-if="virtualWindow.after" class="db-grid-spacer" aria-hidden="true"><td :colspan="visibleColumns.length+1" :style="{height:virtualWindow.after+'px'}"></td></tr>
            </tbody>
          </table>
          </div>
          <GridCellMenu v-if="cellMenu" :anchor="cellMenu" :title="gridMenuTitle" :items="gridMenuItems" @choose="chooseGridAction" @close="grid.closeMenu"/>
        </div>
        <div v-else-if="resultViewMode==='table'" v-roving-cells class="db-result-scroller">
          <table class="db-result-table db-transposed">
            <thead><tr><th>字段 / 行</th><th v-for="(row,index) in displayed" :key="index"><button type="button" @click="showRecord(row)" :aria-label="'查看记录 '+(page*effectivePageSize+index+1)">{{page*effectivePageSize+index+1}}</button></th></tr></thead>
            <tbody><tr v-for="column in visibleColumns" :key="column.index"><th>{{column.name}}</th><td v-for="(row,index) in displayed" :key="index" data-db-cell tabindex="-1" :data-cell-key="JSON.stringify([rowIndices.get(row),column.index])" @keydown="resultCellKey($event,column.name,row[column.index])" @dblclick="openCell(column.name,row[column.index],$event)">{{displayCell(row[column.index])}}</td></tr></tbody>
          </table>
        </div>
        <div v-else-if="resultViewMode==='tree'" class="db-result-tree">
          <details v-for="(row,index) in displayed" :key="rowIndices.get(row)" :open="expandedResultRows.has(rowIndices.get(row)??-1)" @toggle="toggleResultTree(row,$event)"><summary>▦ Row {{page*effectivePageSize+index+1}}</summary><dl v-if="expandedResultRows.has(rowIndices.get(row)??-1)"><div v-for="column in visibleColumns" :key="column.index"><dt>{{column.name}}</dt><dd tabindex="0" @keydown.enter.prevent="openCell(column.name,row[column.index],$event)" @dblclick="openCell(column.name,row[column.index],$event)">{{displayCell(row[column.index])}}</dd></div></dl></details>
        </div>
        <pre v-else class="db-result-text">{{textPreview}}</pre>
        <div v-if="continuousActive" class="db-grid-status">
          <strong>连续滚动 · 已读匹配 {{gridRows.length}} 行</strong><span>当前渲染 {{virtualRows.length}} 行 · {{selectedRows.size}} 个勾选行</span>
          <GridSelectionTools :size="rangeSize" :busy="copyBusy" @copy="copyGridData($event)" @clear="grid.clear"/>
          <button type="button" :disabled="!selectedRows.size" @click="selectedRows=new Set()">清除行勾选</button>
          <button type="button" @click="continuous=false">返回分页</button>
        </div>
        <GridPager v-else :page="page" :total="rows.length" :size="pageSize" :effective-size="effectivePageSize" scope="已读匹配结果" @page="page=$event" @size="pageSize=$event">
          <span>已读取 {{rawRows.length}} 行 · 已选 {{selectedRows.size}} 行</span><button type="button" class="grid-clear-selection" :disabled="!selectedRows.size" @click="selectedRows=new Set()">清除行勾选</button>
          <GridSelectionTools v-if="normalGrid" :size="rangeSize" :busy="copyBusy" @copy="copyGridData($event)" @clear="grid.clear"/>
        </GridPager>
      </div>
      <p v-else class="db-no-result">尚无查询结果。执行只读 SQL 后，这里显示真实结果；不会创建演示记录。</p>
      <details class="db-output-sessions"><summary>任务 / 会话信息</summary>
        <span>原生桥接：{{db.backendReady?'已连接':'未就绪'}}</span>
        <span>当前事务：{{db.document.transaction||'idle'}}</span>
        <span>会话：{{db.document.sessionId?'独立会话':'按需连接'}}</span>
      </details>
      <aside v-if="recordRow" class="db-value-panel" aria-label="只读记录详情">
        <div><strong>Record View · 原始返回第 {{(recordIndex??0)+1}} 行 · 可见列</strong><button @click="recordIndex=null" aria-label="关闭记录查看器">×</button></div>
        <dl><div v-for="column in visibleColumns" :key="column.index" class="record-field"><dt>{{column.name}}</dt><dd><button type="button" @click="openCell(column.name,recordRow[column.index],$event)">{{displayCell(recordRow[column.index])}}</button></dd></div></dl>
        <p>选择字段查看已返回的值。原生截断的内容不可恢复；不额外查询、不修改数据库。</p>
      </aside>
      <aside v-if="valueEditor" class="db-value-panel" aria-label="只读单元格值" @keydown.esc.stop.prevent="closeCell">
        <div><strong>Value Editor · {{valueEditor.name}} · 返回值类型 {{valueEditor.type}}</strong><button @click="closeCell" aria-label="关闭值查看器">×</button></div>
        <label v-if="valueEditor.formatted!==null"><input v-model="prettyValue" type="checkbox"/>JSON 格式化（仅显示）</label>
        <textarea ref="valueText" :value="prettyValue&&valueEditor.formatted!==null?valueEditor.formatted:valueEditor.text" rows="4" readonly spellcheck="false" aria-label="只读单元格内容"/>
        <p>仅查看当前读取值；原生截断的字段不保证完整。不修改草稿，未返回的 SQL 类型不推断。</p>
      </aside>
    </div>
  </section>
</div>
</template>

<style scoped>
.db-result-dock{position:relative;display:flex;flex-direction:column;flex:0 0 var(--db-result-height,270px);min-height:0;min-width:0;background:#151a23;border-top:1px solid #334054}
.db-result-dock.is-collapsed{flex:0 0 35px}
.db-result-dock.is-maximized{flex:1 1 100%;min-height:0}
.db-output-splitter{flex:0 0 6px;background:#283142;cursor:row-resize;touch-action:none;position:relative;z-index:2}
.db-output-splitter:hover,.db-output-splitter:focus-visible{background:#559ffc;outline:0}
.db-output-splitter:before{content:"";position:absolute;left:46%;right:46%;top:2px;bottom:2px;border-radius:2px;background:#708198}
.ide-result-pane{display:flex;flex-direction:column;min-height:0;min-width:0;flex:1;overflow:hidden}
.ide-output-head{display:flex;align-items:center;min-height:30px;gap:8px;padding:2px 9px;border-bottom:1px solid #303a49;background:#202631;color:#b8c8dc;font-size:11px}
.ide-output-head strong{color:#f1f5fb}
.output-source{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:34%}.output-status{color:#8fa6be}.output-spacer{flex:1}
.ide-output-head button{border:0;background:transparent;color:#b9c7d8;padding:3px 7px}
.ide-output-head button:hover{background:#32435a}
.ide-output-body{display:flex;flex-direction:column;position:relative;flex:1;min-height:0;overflow:hidden}
.db-result-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding:4px 8px;border-bottom:1px solid #30394a;background:#191f29;font-size:11px}
.db-result-toolbar label{display:inline-flex;gap:5px;align-items:center}
.db-result-toolbar button,.db-result-toolbar select,.db-result-toolbar input{background:transparent;border:1px solid #354258;border-radius:3px;color:#bdcadd;font-size:11px;padding:4px 6px}
.db-result-toolbar button[aria-pressed=true]{background:#334e74;color:#fff;border-color:#577bac}
.db-result-toolbar button:disabled{opacity:.4}.db-result-toolbar button:hover:not(:disabled){background:#2a3c55}
.output-divider{width:1px;height:19px;background:#425169;margin:0 5px}
.db-result-toolbar .db-output-filter{min-width:110px;flex:1;max-width:280px;margin-left:auto}
.db-column-menu{position:relative}.db-column-menu summary{list-style:none;cursor:pointer;border:1px solid #354258;border-radius:3px;padding:4px 8px}
.db-column-menu[open]>label{display:flex;gap:6px;padding:4px 8px;background:#212b3b}
.db-column-menu[open]{position:relative;z-index:4;min-width:130px}
.db-column-menu[open] summary{background:#344762}
.db-column-menu label input{width:auto}
.db-result-content,.ide-result-content{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}
.db-result-scroller,.db-result-tree,.db-result-text{flex:1;min-height:0;overflow:auto;scrollbar-width:thin}
.db-result-table{border-collapse:collapse;width:max-content;min-width:100%;font:12px/1.55 ui-monospace,monospace;color:#cfd9e8}
.db-result-table th,.db-result-table td{padding:4px 10px;border:1px solid #2c3544;white-space:pre;max-width:400px;overflow:hidden;text-overflow:ellipsis}
.db-result-table thead th{position:sticky;top:0;z-index:1;background:#252e3b;color:#b8cbe4;text-align:left}
.db-result-table th button{background:transparent;border:0;color:inherit;padding:0;cursor:pointer}
.db-result-table tbody tr:hover td{background:#273750}.db-result-table td:focus,.db-result-table td:active{background:#304f78}
.db-row-number{position:sticky;left:0;min-width:35px;width:40px;background:#202836;color:#8394aa!important;font-weight:400;text-align:right!important}
.db-transposed tbody th{position:sticky;left:0;background:#252e3b;color:#bdcbe0}
.db-result-tree details{border-bottom:1px solid #2b3545;padding:6px 11px;color:#d9e2ed}
.db-result-tree summary{cursor:pointer;font-weight:600}.db-result-tree dl{padding:2px 8px;margin:5px 0}.db-result-tree dl>div{display:flex;gap:12px;padding:5px;border-bottom:1px solid #293242}
.db-result-tree dt{width:34%;color:#8da9cb}.db-result-tree dd{margin:0;word-break:break-all}
.db-result-text{margin:0;white-space:pre;overflow:auto;padding:12px;background:#111823;color:#cbd7e6;font:12px/1.55 ui-monospace,monospace}
.db-result-footer{display:flex;align-items:center;gap:7px;min-height:30px;padding:3px 8px;background:#1b2331;color:#8ea0b6;font-size:10px}
.db-result-footer>span:first-child{flex:1}
.db-result-footer button{border:1px solid #354258;border-radius:3px;padding:2px 7px;background:#273247;color:#cbd5e1}
.db-result-footer button:disabled{opacity:.4}
.db-no-result{flex:1;padding:26px;color:#899eb8}
.output-note,.output-warning{font-size:11px;margin:0;padding:4px 10px;color:#a6caff;max-height:50px;overflow:auto}
.output-warning{color:#f0bd6a}
.db-output-sessions{font-size:10px;flex:none;border-top:1px solid #30394a;padding:3px 8px;color:#8ea0b6}
.db-output-sessions[open] span{display:inline-block;margin-right:14px;padding:5px}
.db-batch-tabs{display:flex;flex-wrap:wrap;gap:4px;padding:3px 9px}
.db-batch-tabs button{background:#273247;border:0;border-radius:3px;color:#b8c8dd;padding:3px 8px}
.db-value-overlay{position:absolute;z-index:5;left:12%;right:12%;top:16%;padding:12px;border:1px solid #5b7898;border-radius:8px;background:#1c293a;box-shadow:0 14px 36px #0009}
.db-value-overlay>div{display:flex;align-items:center;justify-content:space-between;gap:7px}
.db-value-overlay button{border:0;background:transparent;color:#fff;cursor:pointer;font-size:17px}
.db-value-overlay textarea{display:block;width:100%;box-sizing:border-box;resize:vertical;padding:9px;color:#d9e4f4;background:#111823;border:1px solid #3b4d65;font:12px ui-monospace,monospace}
.db-value-overlay p{margin:7px 0 0;color:#a7bacf;font-size:10px}
@media(max-width:850px){.db-result-toolbar .db-output-filter{flex-basis:100%;max-width:none}.db-result-toolbar label{font-size:10px}}
.db-result-source,.db-value-panel{flex:none;max-height:45%;overflow:auto;padding:7px 10px;border-top:1px solid #44566e;background:#1c293a;color:#d6e5f5;font-size:12px}
.db-result-source pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:5px 0}
.db-value-panel>div{display:flex;align-items:center;justify-content:space-between;gap:8px}
.db-value-panel textarea{display:block;box-sizing:border-box;width:100%;resize:vertical;color:inherit;background:#101923;border:1px solid #44566e;font-family:monospace}
.db-result-table td:focus-visible,.db-result-tree dd:focus-visible{outline:2px solid #72acff;outline-offset:-2px}
.db-layout-grid{width:max-content;min-width:0;table-layout:fixed}
.db-layout-grid th,.db-layout-grid td{box-sizing:border-box}
.db-layout-grid .db-row-number{width:78px;min-width:78px;max-width:78px;z-index:4}
.db-layout-grid td.db-pinned{background:#202b3a}
.db-layout-grid tr:hover td.db-pinned,.db-layout-grid td.db-pinned:focus{background:#304f78}
</style>

<style scoped>
.record-field{display:grid;grid-template-columns:minmax(80px,1fr) minmax(0,2fr);gap:8px;align-items:start;padding:3px 0}.record-field dd{margin:0;min-width:0}.record-field button{max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:left}.db-value-panel dl{max-height:180px;overflow:auto}
</style>

<style scoped>
.db-result-dock{--grid-line:#364256;--grid-toolbar:#232c3a;--grid-text:#d6dfeb;--grid-muted:#a5b5ca;--grid-hover:#34475e;--grid-accent:#72acff}
.grid-filter-bar,.grid-extract-options{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:4px 0;flex-basis:100%;border-top:1px solid var(--grid-line)}
.grid-filter-bar .db-output-filter{flex:1 1 150px;max-width:none;min-width:80px;margin-left:0}.grid-column-heading{position:relative;min-height:22px;padding-right:10px;display:flex;align-items:center}.grid-column-heading>button:first-child{overflow:hidden;text-overflow:ellipsis;min-width:0;text-align:left}
.db-result-table th,.db-result-table td{height:25px;padding:3px 7px;box-sizing:border-box;line-height:1.45}.db-result-table tbody tr:nth-child(even):not(.grid-row-selected) td:not(.db-pinned){background:#1c2533}.db-result-table tbody .grid-row-selected td,.db-result-table tbody .grid-row-selected th{background:#293e5c;color:#e4edfa}.db-result-table td.grid-null{color:#9baabf;font-style:italic}.db-result-table td:focus-visible{background:#36577f!important;outline:2px solid var(--grid-accent);outline-offset:-2px}.db-row-number input{margin:0 3px 0 0;vertical-align:middle}.grid-clear-selection{background:transparent;border:1px solid var(--grid-line);border-radius:3px;color:inherit;font:inherit;padding:2px 5px}.grid-clear-selection:disabled{opacity:.35}
</style>

<style scoped>
.ide-result-content{overflow:auto}.db-grid-shell>.db-result-scroller.db-grid-viewport{flex:1 1 0;min-height:0;max-height:640px;overflow:auto}.db-grid-native .db-row-number button{padding:1px 2px;min-height:0;line-height:16px;font-size:10px;border:0;background:transparent}.db-grid-native .db-row-number input{width:13px;height:13px}.db-grid-native .db-row-number{white-space:nowrap}
</style>
