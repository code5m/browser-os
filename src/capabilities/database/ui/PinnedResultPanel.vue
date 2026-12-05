<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useDatabaseStore } from '../state/useDatabaseStore';
import { buildResultView, truncateText } from '../../../utils/dbUi';
import { decodeDbValue } from '../model/resultProjection.mjs';
import { boundedGridPageSize } from '../model/resultGrid.mjs';
const props=defineProps<{selectedId:string}>();
const emit=defineEmits<{(e:'select',id:string):void;(e:'origin',id:string):void}>();
const db=useDatabaseStore();
const pin=computed(()=>db.pinnedResults.find(item=>item.id===props.selectedId)||db.pinnedResults[0]);
const view=computed(()=>pin.value?buildResultView(pin.value.raw):null);
const page=ref(0),cell=ref<{row:number;column:number;value:string}|null>(null);
const pageSize=computed(()=>boundedGridPageSize(50,pin.value?.raw.columns.length||1));
const pages=computed(()=>Math.max(1,Math.ceil((pin.value?.raw.rows.length||0)/pageSize.value)));
const shown=computed(()=>pin.value?.raw.rows.slice(page.value*pageSize.value,(page.value+1)*pageSize.value)||[]);
watch(()=>pin.value?.id,()=>{page.value=0;cell.value=null;});
watch(page,()=>{cell.value=null;});
function show(row:number,col:number,value:unknown){cell.value={row:page.value*pageSize.value+row+1,column:col+1,value:String(decodeDbValue(value)??'NULL')};}
function close(id:string){db.removePinnedResult(id);emit('select',db.pinnedResults[0]?.id||'');}
</script>
<template>
<section class="pinned-workspace" aria-label="固定的只读查询结果">
  <header><strong>固定结果 · {{db.pinnedResults.length}} / {{db.maxPinnedResults}}</strong><small>仅当前会话；最多 3 个、合计序列化 8 MiB。不是活数据。</small></header>
  <p v-if="!pin" role="status">暂无固定结果。在 Query 的 Output 中点击「固定结果」。</p>
  <nav v-if="pin" aria-label="固定结果列表"><button v-for="item in db.pinnedResults" :key="item.id" :aria-pressed="item.id===pin.id" @click="emit('select',item.id)">{{item.documentName}} · {{item.connection}} · {{new Date(item.capturedAt).toLocaleTimeString()}}</button></nav>
  <template v-if="pin&&view">
    <div class="pinned-summary"><b>{{pin.connection}} · {{pin.documentName}}</b><span>{{new Date(pin.capturedAt).toLocaleString()}} · {{view.stateLabel}} · 已读取 {{pin.raw.rows.length}} 行</span><button @click="emit('origin',pin.id)">返回来源查询页</button><button @click="close(pin.id)">关闭固定结果</button></div>
    <details><summary>SQL 来源（固定时的实际语句）</summary><pre>{{pin.sql||'未返回可验证来源'}}</pre></details>
    <p v-for="warning in view.warnings" :key="warning" class="warning" role="status">{{warning}}</p>
    <div class="pinned-grid"><table><thead><tr><th>#</th><th v-for="(column,index) in pin.raw.columns" :key="index">{{column}}</th></tr></thead><tbody><tr v-for="(row,index) in shown" :key="page*pageSize+index"><th>{{page*pageSize+index+1}}</th><td v-for="(value,col) in row" :key="col"><button @click="show(index,col,value)" :title="'查看已返回的字段 '+(col+1)">{{truncateText(String(decodeDbValue(value)??'NULL'),200)}}</button></td></tr></tbody></table></div>
    <footer><button :disabled="page===0" @click="page--">上一页</button><span>{{page+1}} / {{pages}} · 仅已取回数据</span><button :disabled="page+1>=pages" @click="page++">下一页</button></footer>
    <section v-if="cell" class="pinned-cell" aria-label="固定结果字段详情"><div>原始第 {{cell.row}} 行，第 {{cell.column}} 列 <button @click="cell=null">关闭详情</button></div><pre>{{cell.value}}</pre><small>若原生已截断，无法恢复原值。</small></section>
  </template>
  <p v-if="db.pinNotice" role="status">{{db.pinNotice}}</p>
</section>
</template>
<style scoped>
.pinned-workspace{flex:1;min-height:0;min-width:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:10px}.pinned-workspace header,.pinned-summary,.pinned-workspace nav,.pinned-workspace footer{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.pinned-workspace header small{opacity:.75}.pinned-workspace button[aria-pressed=true]{font-weight:700;outline:1px solid currentColor}.pinned-grid{min-height:80px;overflow:auto;flex:1 1 auto;max-height:55vh}.pinned-grid table{border-collapse:collapse;min-width:100%;width:max-content}.pinned-grid th,.pinned-grid td{border:1px solid #8794a855;max-width:260px;padding:4px 8px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.pinned-grid th{font-weight:600}.pinned-grid td button{width:100%;text-align:left;overflow:hidden;text-overflow:ellipsis;border:0;background:transparent;color:inherit;white-space:nowrap}.pinned-workspace pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto}.pinned-cell{border:1px solid #8794a855;padding:8px}.warning{color:var(--warning,#b37b25)}
</style>
