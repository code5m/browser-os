<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useDatabaseStore } from '../state/useDatabaseStore';
import { buildResultView, truncateText } from '../../../utils/dbUi';
import { decodeDbValue } from '../model/resultProjection.mjs';
import { boundedGridPageSize } from '../model/resultGrid.mjs';
type Snapshot=ReturnType<typeof useDatabaseStore>['pinnedResults'][number];
const props=defineProps<{side:string;pin:Snapshot;page:number}>();
const emit=defineEmits<{(e:'page',page:number):void;(e:'origin',id:string):void}>();
const view=computed(()=>buildResultView(props.pin.raw));
const pageSize=computed(()=>boundedGridPageSize(50,props.pin.raw.columns.length||1,2048));
const pages=computed(()=>Math.max(1,Math.ceil(props.pin.raw.rows.length/pageSize.value)));
const page=computed(()=>Math.max(0,Math.min(pages.value-1,props.page)));
const rows=computed(()=>props.pin.raw.rows.slice(page.value*pageSize.value,(page.value+1)*pageSize.value));
const cell=ref<{row:number;column:number;value:string}|null>(null);
watch([()=>props.pin.id,page],()=>{cell.value=null;});
function display(value:unknown){return String(decodeDbValue(value)??'NULL');}
function inspect(row:number,column:number,value:unknown){cell.value={row:page.value*pageSize.value+row+1,column:column+1,value:display(value)};}
</script>
<template>
  <section class="compare-pane" :aria-label="side+' · '+pin.documentName">
    <header><strong>{{side}} · {{pin.connection}} · {{pin.documentName}}</strong><button @click="emit('origin',pin.id)">返回来源</button></header>
    <small>{{new Date(pin.capturedAt).toLocaleString()}} · {{view.stateLabel}} · 已返回 {{pin.raw.columns.length}} 列 / {{pin.raw.rows.length}} 行</small>
    <details><summary>SQL 来源</summary><pre>{{pin.sql||'未返回可验证来源'}}</pre></details>
    <p v-for="warning in view.warnings" :key="warning" class="warning" role="status">{{warning}}</p>
    <div class="compare-grid"><table :aria-label="side+' 已返回数据'"><thead><tr><th scope="col">#</th><th v-for="(column,index) in pin.raw.columns" :key="index" scope="col">{{column}}</th></tr></thead><tbody><tr v-for="(row,index) in rows" :key="page*pageSize+index"><th scope="row">{{page*pageSize+index+1}}</th><td v-for="(value,col) in row" :key="col"><button :aria-label="'查看第 '+(page*pageSize+index+1)+' 行，第 '+(col+1)+' 列'" @click="inspect(index,col,value)">{{truncateText(display(value),200)}}</button></td></tr></tbody></table></div>
    <footer><button :disabled="page===0" @click="emit('page',page-1)">上一页</button><span>{{page+1}} / {{pages}}</span><button :disabled="page+1>=pages" @click="emit('page',page+1)">下一页</button></footer>
    <section v-if="cell" class="cell" :aria-label="side+' 字段详情'"><div>第 {{cell.row}} 行 · 第 {{cell.column}} 列 <button @click="cell=null">关闭详情</button></div><pre>{{cell.value}}</pre><small>仅显示原生已返回的内容，无法恢复截断值。</small></section>
  </section>
</template>
<style scoped>
.compare-pane{display:flex;flex-direction:column;gap:8px;min-width:0;border:1px solid var(--chrome-border,#94a3b8);border-radius:8px;padding:10px}.compare-pane header,.compare-pane footer{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.compare-pane header strong{overflow-wrap:anywhere}.compare-grid{max-height:50vh;min-height:80px;overflow:auto}.compare-grid table{border-collapse:collapse;width:max-content;min-width:100%}.compare-grid th,.compare-grid td{border:1px solid #8794a855;padding:4px 8px;max-width:220px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.compare-grid td button{border:0;background:transparent;color:inherit;text-align:left;width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.compare-pane pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto}.warning{color:var(--warning,#b37b25)}.cell{padding:8px;border:1px solid #8794a855}
</style>
