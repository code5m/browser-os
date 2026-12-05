<script setup lang="ts">
import {ref} from 'vue';
import {clampGridColumnWidth} from '../model/resultGrid.mjs';
const props=defineProps<{name:string;width:number;disabled?:boolean}>();
const emit=defineEmits<{(e:'resize',width:number):void;(e:'fit'):void}>();
const pending=ref<number|null>(null);
let drag:{id:number;start:number;width:number}|null=null;
function down(event:PointerEvent){
  if(props.disabled||event.button!==0||!event.isPrimary)return;
  event.preventDefault();event.stopPropagation();
  const target=event.currentTarget as HTMLElement;
  try{target.setPointerCapture(event.pointerId);}catch{return;}
  drag={id:event.pointerId,start:event.clientX,width:props.width};pending.value=props.width;
}
function move(event:PointerEvent){if(drag?.id===event.pointerId)pending.value=clampGridColumnWidth(drag.width+event.clientX-drag.start);}
function cancel(){drag=null;pending.value=null;}
function finish(event:PointerEvent){
  if(drag?.id!==event.pointerId)return;
  const delta=event.clientX-drag.start;
  const next=clampGridColumnWidth(drag.width+delta);cancel();
  if(!props.disabled&&Math.abs(delta)>=2&&next!==props.width)emit('resize',next);
}
function key(event:KeyboardEvent){
  if(props.disabled||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  if(event.key==='Enter'){event.preventDefault();event.stopPropagation();emit('fit');}
  else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();event.stopPropagation();emit('resize',clampGridColumnWidth(props.width+(event.key==='ArrowLeft'?-16:16)));}
}
</script>
<template>
  <button type="button" class="grid-column-resize" role="separator" aria-orientation="vertical" :aria-label="'调整列宽 '+name" :aria-valuemin="72" :aria-valuemax="480" :aria-valuenow="pending??width" :disabled="disabled" title="拖动调整列宽；双击或 Enter 适应已读样本；左右键微调" @pointerdown="down" @pointermove="move" @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel" @click.stop @dblclick.stop.prevent="!disabled&&emit('fit')" @keydown="key"><span v-if="pending!==null" class="resize-value">{{pending}} px</span></button>
</template>
<style scoped>
.grid-column-resize{position:absolute;top:0;right:0;bottom:0;width:8px;min-width:8px;max-width:8px;border:0!important;padding:0!important;background:transparent!important;border-radius:0!important;cursor:col-resize;touch-action:none}.grid-column-resize:hover:not(:disabled),.grid-column-resize:focus-visible{background:var(--grid-accent,#72acff)!important;outline:1px solid var(--grid-accent,#72acff)}.grid-column-resize:disabled{cursor:default}.resize-value{position:absolute;right:8px;top:2px;white-space:nowrap;padding:2px 3px;font:10px system-ui;background:var(--grid-toolbar,#232c3a);color:var(--grid-text,#d6dfeb);pointer-events:none}
</style>
