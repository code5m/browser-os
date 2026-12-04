<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useFileStore } from '../state/useFileStore';
import { sameDocumentPath } from '../../../application/documentPaths.mjs';
import FileTreeNode from './FileTreeNode.vue';
import { flattenVisibleTree, treeViewportRange, treeRenderIndices, VIRTUAL_TREE_ROW_HEIGHT as rowHeight } from '../model/treePaging.mjs';
const props=defineProps<{ide:boolean}>();
const ws=useFileStore();
const host=ref<HTMLElement|null>(null);
let scroller:HTMLElement|null=null,observer:ResizeObserver|null=null,frame=0;
const top=ref(0),height=ref(400);
const projection=computed(()=>flattenVisibleTree(ws.treeRoots,ws.treeChildren,ws.treeExpanded,ws.treeLoading,ws.treeErrors));
const rows=computed(()=>projection.value.rows);
const range=computed(()=>treeViewportRange(rows.value.length,top.value,height.value));
const dragIndex=computed(()=>ws.dragSource?rows.value.findIndex((row:any)=>row.kind==='entry'&&sameDocumentPath(row.entry.path,ws.dragSource)):-1);
const focusedPath=ref('');
const focusIndex=computed(()=>focusedPath.value?rows.value.findIndex((row:any)=>row.kind==='entry'&&sameDocumentPath(row.entry.path,focusedPath.value)):-1);
let focusGeneration=0;
// Keep the original source node mounted when dragging across virtual windows.
const rendered=computed(()=>treeRenderIndices(range.value,[dragIndex.value,focusIndex.value],rows.value.length).map(index=>({index,row:rows.value[index]})));
function measure(){if(scroller){top.value=scroller.scrollTop;height.value=scroller.clientHeight;}}
function onScroll(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;measure();});}
function locate(){
  if(!scroller||!ws.locateTarget)return;
  const index=rows.value.findIndex((row:any)=>row.kind==='entry'&&sameDocumentPath(row.entry.path,ws.locateTarget));
  if(index<0)return;
  scroller.scrollTop=Math.max(0,index*rowHeight-(scroller.clientHeight-rowHeight)/2);
  measure();
}
function clearDrag(){if(ws.dragSource)ws.clearDragSource();}
function onFocusIn(event:FocusEvent){
  const node=(event.target as HTMLElement)?.closest<HTMLElement>('[data-path]');
  if(node)focusedPath.value=node.dataset.path||'';
}
function onFocusOut(event:FocusEvent){
  const target=event.relatedTarget as Node|null;
  if(!target||!host.value?.contains(target)){focusedPath.value='';++focusGeneration;}
}
async function navigateTree(event:KeyboardEvent){
  if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!['ArrowUp','ArrowDown','Home','End'].includes(event.key)||!scroller)return;
  const sourceNode=(event.target as HTMLElement)?.closest<HTMLElement>('[data-path]');
  if(!sourceNode||!host.value?.contains(sourceNode))return;
  const index=rows.value.findIndex((row:any)=>row.kind==='entry'&&sameDocumentPath(row.entry.path,sourceNode.dataset.path||''));
  if(index<0)return;
  event.preventDefault();event.stopPropagation();
  const forward=event.key==='ArrowDown'||event.key==='Home';
  let next=event.key==='Home'?0:event.key==='End'?rows.value.length-1:index+(forward?1:-1);
  while(next>=0&&next<rows.value.length&&rows.value[next].kind!=='entry')next+=forward?1:-1;
  if(next<0||next>=rows.value.length)return;
  const row=rows.value[next],gen=++focusGeneration;
  const y=next*rowHeight;
  if(y<scroller.scrollTop)scroller.scrollTop=y;
  else if(y+rowHeight>scroller.scrollTop+scroller.clientHeight)scroller.scrollTop=y+rowHeight-scroller.clientHeight;
  measure();
  await nextTick();
  if(gen!==focusGeneration)return;
  const node=Array.from(host.value?.querySelectorAll<HTMLElement>('[data-path]')||[]).find(item=>item.dataset.path===row.entry.path);
  node?.focus({preventScroll:true});
}
onMounted(()=>{
  scroller=host.value?.parentElement||null;
  if(!scroller)return;
  scroller.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('dragend',clearDrag,true);
  if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(onScroll);observer.observe(scroller);}
  else window.addEventListener('resize',onScroll);
  measure();locate();
});
onBeforeUnmount(()=>{
  scroller?.removeEventListener('scroll',onScroll);
  window.removeEventListener('dragend',clearDrag,true);
  window.removeEventListener('resize',onScroll);observer?.disconnect();
  if(frame)cancelAnimationFrame(frame);
  clearDrag();
});
watch(()=>ws.locateTarget,()=>{void nextTick(locate);});
watch(()=>rows.value.length,()=>{void nextTick(()=>{measure();});});
defineExpose({locate});
</script>
<template>
  <div ref="host" class="virtual-file-tree" aria-label="虚拟滚动文件树" @focusin="onFocusIn" @focusout="onFocusOut" @keydown="navigateTree">
    <div class="virtual-tree-canvas" :style="{height:rows.length*rowHeight+'px'}">
      <div v-for="{row,index} in rendered" :key="row.key" class="virtual-tree-row" :style="{top:index*rowHeight+'px',height:rowHeight+'px'}">
        <FileTreeNode v-if="row.kind==='entry'" :entry="row.entry" :depth="row.depth" :ide="props.ide" shallow/>
        <div v-else class="virtual-tree-status" :class="{warning:row.kind==='error'}" :style="{paddingLeft:8+row.depth*14+'px'}" :title="row.text">{{row.text}}</div>
      </div>
    </div>
    <p v-if="projection.limited" class="virtual-limit" role="status">已达到 150000 个展开节点的显示上限。请折叠部分目录，或通过更多文件操作切换分批模式。</p>
  </div>
</template>
<style scoped>
.virtual-file-tree{min-width:0;position:relative}
.virtual-tree-canvas{position:relative;width:100%;min-width:0}
.virtual-tree-row{position:absolute;left:0;right:0;overflow:hidden}
.virtual-tree-row :deep(.tnode){box-sizing:border-box;height:32px;min-height:32px;margin:1px 5px;overflow:hidden}
.virtual-tree-row :deep(.fname){min-width:0;overflow:hidden;text-overflow:ellipsis}
.virtual-tree-status{box-sizing:border-box;height:32px;padding-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px;opacity:.8}
.virtual-tree-status.warning{color:#b45309}
.virtual-limit{padding:5px;font-size:11px;overflow-wrap:anywhere}
</style>
