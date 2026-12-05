<script setup lang="ts">
import {computed} from 'vue';
import {gridPageBounds} from '../model/resultGrid.mjs';
const props=defineProps<{page:number;total:number;size:number;effectiveSize:number;scope:string;disabled?:boolean;choices?:number[]}>();
const emit=defineEmits<{(e:'page',value:number):void;(e:'size',value:number):void}>();
const bounds=computed(()=>gridPageBounds(props.total,props.effectiveSize,props.page));
function go(value:number){if(!props.disabled)emit('page',Math.max(0,Math.min(bounds.value.count-1,value)));}
function sizeChanged(event:Event){const n=Number((event.target as HTMLSelectElement).value);if(!props.disabled&&(props.choices||[25,50,100]).includes(n))emit('size',n);}
</script>
<template>
  <nav class="grid-pager" :aria-label="scope+'分页'">
    <span class="page-scope">{{scope}}</span><span class="page-range">{{bounds.start}}–{{bounds.end}} / {{total}}</span>
    <slot/>
    <div class="page-controls">
      <button type="button" :disabled="disabled||bounds.page===0" title="首页" aria-label="首页" @click="go(0)">«</button>
      <button type="button" :disabled="disabled||bounds.page===0" title="上一页" aria-label="上一页" @click="go(bounds.page-1)">‹</button>
      <span class="page-count" aria-live="polite">{{bounds.page+1}} / {{bounds.count}}</span>
      <button type="button" :disabled="disabled||bounds.page>=bounds.count-1" title="下一页" aria-label="下一页" @click="go(bounds.page+1)">›</button>
      <button type="button" :disabled="disabled||bounds.page>=bounds.count-1" title="末页（仅当前已读范围）" aria-label="末页" @click="go(bounds.count-1)">»</button>
      <label>每页 <select :value="size" :disabled="disabled" :aria-label="scope+'每页行数'" @change="sizeChanged"><option v-for="choice in choices||[25,50,100]" :key="choice" :value="choice">{{choice}}</option></select></label>
    </div>
    <small v-if="effectiveSize<size">宽表保护：实际每页 {{effectiveSize}} 行</small>
  </nav>
</template>
<style scoped>
.grid-pager{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding:4px 8px;min-height:30px;flex:none;border-top:1px solid var(--grid-line,#364256);background:var(--grid-toolbar,#232c3a);color:var(--grid-muted,#a5b5ca);font:11px/1.5 system-ui,sans-serif}
.page-scope{font-weight:600;color:var(--grid-text,#d6dfeb)}.page-count,.page-range{white-space:nowrap;font-variant-numeric:tabular-nums}.page-controls{margin-left:auto;display:flex;align-items:center;gap:3px;flex-wrap:wrap}.page-controls button{width:25px;height:25px;border:1px solid var(--grid-line,#364256);border-radius:3px;background:transparent;color:inherit;font:18px/1 system-ui;cursor:pointer}.page-controls button:disabled{opacity:.35;cursor:default}.page-controls button:not(:disabled):hover{background:var(--grid-hover,#34475e)}.page-controls label{display:flex;gap:4px;align-items:center}.page-controls select{font:inherit;color:inherit;background:var(--grid-toolbar,#232c3a);border:1px solid var(--grid-line,#364256);border-radius:3px;padding:3px}.grid-pager button:focus-visible,.grid-pager select:focus-visible{outline:2px solid var(--grid-accent,#72acff);outline-offset:1px}
</style>
