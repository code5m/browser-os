<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue';
import PinnedResultComparePane from './PinnedResultComparePane.vue';
import { comparePinnedSides } from '../model/pinnedResults.mjs';
import { useDatabaseStore } from '../state/useDatabaseStore';
import { buildResultView, truncateText } from '../../../utils/dbUi';
import { decodeDbValue } from '../model/resultProjection.mjs';
import { boundedGridPageSize } from '../model/resultGrid.mjs';
const props=defineProps<{selectedId:string}>();
const emit=defineEmits<{(e:'select',id:string):void;(e:'origin',id:string):void}>();
const db=useDatabaseStore();
const pin=computed(()=>db.pinnedResults.find(item=>item.id===props.selectedId)||db.pinnedResults[0]);
const view=computed(()=>pin.value?buildResultView(pin.value.raw):null);
const host=ref<HTMLElement|null>(null), compareEntry=ref<HTMLButtonElement|null>(null);
const comparing=ref(false),leftId=ref(''),rightId=ref(''),mobileSide=ref<'left'|'right'>('left'),narrow=ref(false);
const comparePages=ref<Record<string,number>>({});
const sides=computed(()=>comparePinnedSides(db.pinnedResults,leftId.value,rightId.value));
let resize:ResizeObserver|undefined;
function measure(){narrow.value=(host.value?.clientWidth||0)<760;}
onMounted(()=>{measure();if(typeof ResizeObserver!=='undefined'&&host.value){resize=new ResizeObserver(measure);resize.observe(host.value);}});
onBeforeUnmount(()=>resize?.disconnect());
function startCompare(){
  if(db.pinnedResults.length<2)return;
  leftId.value=pin.value?.id||'';rightId.value=db.pinnedResults.find(item=>item.id!==leftId.value)?.id||'';
  mobileSide.value='left';comparing.value=true;
  void nextTick(()=>host.value?.querySelector<HTMLElement>('[data-left-picker]')?.focus());
}
function stopCompare(){comparing.value=false;void nextTick(()=>{if(compareEntry.value&&!compareEntry.value.disabled)compareEntry.value.focus();else host.value?.focus();});}
function handleEscape(event:KeyboardEvent){if(comparing.value){event.preventDefault();event.stopPropagation();stopCompare();}}
function swapSides(){const previous=leftId.value;leftId.value=rightId.value;rightId.value=previous;}
function setComparePage(id:string,p:number){comparePages.value={...comparePages.value,[id]:p};}
watch(()=>db.pinnedResults.map(item=>item.id),ids=>{
  comparePages.value=Object.fromEntries(Object.entries(comparePages.value).filter(([id])=>ids.includes(id)));
  if(!ids.length&&comparing.value)stopCompare();
});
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
<section ref="host" tabindex="-1" class="pinned-workspace" aria-label="固定的只读查询结果" @keydown.esc="handleEscape">
  <header><strong>固定结果 · {{db.pinnedResults.length}} / {{db.maxPinnedResults}}</strong><small>仅当前会话；最多 3 个、合计序列化 8 MiB。不是活数据。</small><button ref="compareEntry" v-if="!comparing" :disabled="db.pinnedResults.length<2" @click="startCompare">并排比较</button><button v-else @click="stopCompare">退出比较</button></header>
  <p v-if="!pin" role="status">暂无固定结果。在 Query 的 Output 中点击「固定结果」。</p>
  <nav v-if="pin&&!comparing" aria-label="固定结果列表"><button v-for="item in db.pinnedResults" :key="item.id" :aria-pressed="item.id===pin.id" @click="emit('select',item.id)">{{item.documentName}} · {{item.connection}} · {{new Date(item.capturedAt).toLocaleTimeString()}}</button></nav>
  <section v-if="comparing" class="compare-results" aria-label="固定结果并排对照">
    <p>只读对照，不执行 SQL，不自动按行号匹配业务记录，也不计算差异或容差。</p>
    <div class="compare-choices">
      <label>左侧 A <select v-model="leftId" data-left-picker><option value="">请选择快照</option><option v-if="leftId&&!sides.left" :value="leftId" disabled>原左侧快照已失效</option><option v-for="item in db.pinnedResults" :key="item.id" :value="item.id" :disabled="item.id===rightId">{{item.connection}} · {{item.documentName}} · {{new Date(item.capturedAt).toLocaleTimeString()}}</option></select></label>
      <label>右侧 B <select v-model="rightId"><option value="">请选择快照</option><option v-if="rightId&&!sides.right" :value="rightId" disabled>原右侧快照已失效</option><option v-for="item in db.pinnedResults" :key="item.id" :value="item.id" :disabled="item.id===leftId">{{item.connection}} · {{item.documentName}} · {{new Date(item.capturedAt).toLocaleTimeString()}}</option></select></label>
      <button :disabled="!sides.left||!sides.right" @click="swapSides">交换左右</button>
    </div>
    <nav v-if="narrow" aria-label="窄屏对照切换"><button :aria-pressed="mobileSide==='left'" @click="mobileSide='left'">A · 左侧</button><button :aria-pressed="mobileSide==='right'" @click="mobileSide='right'">B · 右侧</button></nav>
    <div class="compare-panes" :class="{narrow}">
      <div v-show="!narrow||mobileSide==='left'">
        <PinnedResultComparePane v-if="sides.left" :key="'A:'+sides.left.id" side="A · 左侧" :pin="sides.left" :page="comparePages[sides.left.id]||0" @page="setComparePage(sides.left.id,$event)" @origin="emit('origin',$event)"/>
        <p v-else role="status">左侧快照不可用，请明确选择；不会自动替换。</p>
        <button v-if="sides.left" @click="close(sides.left.id)">关闭左侧快照</button>
      </div>
      <div v-show="!narrow||mobileSide==='right'">
        <PinnedResultComparePane v-if="sides.right" :key="'B:'+sides.right.id" side="B · 右侧" :pin="sides.right" :page="comparePages[sides.right.id]||0" @page="setComparePage(sides.right.id,$event)" @origin="emit('origin',$event)"/>
        <p v-else role="status">右侧快照不可用，请明确选择；不会自动替换。</p>
        <button v-if="sides.right" @click="close(sides.right.id)">关闭右侧快照</button>
      </div>
    </div>
  </section>
  <template v-else-if="pin&&view">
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
.compare-results{display:flex;flex-direction:column;gap:10px;min-width:0}.compare-choices{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.compare-choices label{display:flex;gap:5px;align-items:center;flex:1 1 200px;min-width:0}.compare-choices select{flex:1;min-width:0;max-width:100%}.compare-panes{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}.compare-panes.narrow{grid-template-columns:minmax(0,1fr)}.compare-panes>div{min-width:0;display:flex;flex-direction:column;gap:6px}
</style>
