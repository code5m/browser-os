<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {normalizeColumnLayout,moveLayoutColumn} from '../model/columnLayout.mjs';
const props=defineProps<{names:string[];modelValue:any;disabled?:boolean}>();
const emit=defineEmits<{(e:'update:modelValue',value:any):void;(e:'locate',index:number):void}>();
const needle=ref(''),dragIndex=ref<number|null>(null);
const state=computed(()=>normalizeColumnLayout(props.modelValue,props.names.length));
const listed=computed(()=>state.value.order.filter((i:number)=>props.names[i].toLowerCase().includes(needle.value.toLowerCase())));
watch(()=>props.names.join('\u001f'),()=>{needle.value='';dragIndex.value=null;});
function change(next:any){if(!props.disabled)emit('update:modelValue',normalizeColumnLayout(next,props.names.length));}
function visibility(index:number){const hidden=state.value.hidden;change({...state.value,hidden:hidden.includes(index)?hidden.filter((i:number)=>i!==index):[...hidden,index]});}
function pin(index:number){const pinned=state.value.pinned;change({...state.value,pinned:pinned.includes(index)?pinned.filter((i:number)=>i!==index):[...pinned,index]});}
function width(index:number,event:Event){const widths=[...state.value.widths];widths[index]=Number((event.target as HTMLInputElement).value);change({...state.value,widths});}
function move(index:number,delta:number){const at=state.value.order.indexOf(index)+delta;const target=state.value.order[at];if(target!==undefined)change(moveLayoutColumn(state.value,index,target,props.names.length));}
function dragStart(index:number,event:DragEvent){if(props.disabled){event.preventDefault();return;}dragIndex.value=index;event.dataTransfer?.setData('text/plain',String(index));if(event.dataTransfer)event.dataTransfer.effectAllowed='move';}
function drop(index:number){const from=dragIndex.value;dragIndex.value=null;if(from!==null)change(moveLayoutColumn(state.value,from,index,props.names.length));}
</script>
<template>
  <details class="column-layout-controls"><summary>列管理（{{names.length}}）</summary>
    <div class="column-layout-bar"><input v-model="needle" type="search" placeholder="搜索列…" aria-label="搜索列"/><button type="button" :disabled="disabled" @click="change(null)">恢复默认</button><small>支持拖动或前移/后移；最多固定 2 列。仅本会话保留布局。</small></div>
    <div class="column-layout-list">
      <div v-for="index in listed" :key="index" class="column-layout-row" @dragover.prevent @drop.prevent="drop(index)">
        <span :draggable="!disabled" @dragstart="dragStart(index,$event)" @dragend="dragIndex=null" :title="names[index]">⠿ {{names[index]}}</span>
        <label><input type="checkbox" :checked="!state.hidden.includes(index)" :disabled="disabled||(!state.hidden.includes(index)&&state.hidden.length>=names.length-1)" @change="visibility(index)"/>显示</label>
        <label><input type="checkbox" :checked="state.pinned.includes(index)" :disabled="disabled||state.hidden.includes(index)||(!state.pinned.includes(index)&&state.pinned.length>=2)" @change="pin(index)"/>固定</label>
        <label>宽 <input type="number" min="72" max="480" :value="state.widths[index]" :disabled="disabled" :aria-label="'列宽 '+names[index]" @change="width(index,$event)"/></label>
        <button type="button" :disabled="disabled||state.order[0]===index" :aria-label="'前移 '+names[index]" @click="move(index,-1)">↑</button><button type="button" :disabled="disabled||state.order.at(-1)===index" :aria-label="'后移 '+names[index]" @click="move(index,1)">↓</button>
        <button type="button" :disabled="disabled||state.hidden.includes(index)" @click="emit('locate',index)">定位</button>
      </div>
    </div>
  </details>
</template>
<style scoped>
.column-layout-controls{min-width:0;border:1px solid currentColor;border-radius:4px;padding:4px;max-width:100%;font-size:11px}
.column-layout-controls summary{cursor:pointer}.column-layout-bar,.column-layout-row{display:flex;align-items:center;flex-wrap:wrap;gap:5px;padding:4px}
.column-layout-list{max-height:150px;overflow:auto;min-width:0}.column-layout-row>span{width:120px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:grab}
.column-layout-row label{display:inline-flex;align-items:center;gap:3px}.column-layout-row input[type=number]{width:56px}.column-layout-row button,.column-layout-bar button,.column-layout-row input,.column-layout-bar input{font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:3px;padding:3px}
.column-layout-row button:disabled{opacity:.4}
</style>
