<script setup lang="ts">
import {nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue';
import type {GridMenuAnchor,GridMenuItem} from './useGridSurface';
const props=defineProps<{anchor:GridMenuAnchor;items:GridMenuItem[];title:string}>();
const emit=defineEmits<{(e:'choose',id:string):void;(e:'close',restore:boolean):void}>();
const host=ref<HTMLElement|null>(null),left=ref(0),top=ref(0);
let observer:ResizeObserver|null=null;
function place(){
  const menu=host.value,parent=menu?.parentElement;
  if(!menu||!parent)return;
  left.value=Math.max(0,Math.min(props.anchor.x,parent.clientWidth-menu.offsetWidth));
  top.value=Math.max(0,Math.min(props.anchor.y,parent.clientHeight-menu.offsetHeight));
}
function buttons(){return Array.from(host.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')||[]);}
function key(event:KeyboardEvent){
  const items=buttons();if(!items.length)return;
  if(event.key==='Escape'||event.key==='Tab'){event.preventDefault();event.stopPropagation();emit('close',true);return;}
  if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();
  const at=items.indexOf(document.activeElement as HTMLButtonElement);
  const next=event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;
  items[next]?.focus();
}
async function initialize(){await nextTick();place();buttons()[0]?.focus({preventScroll:true});}
onMounted(()=>{void initialize();if(typeof ResizeObserver!=='undefined'&&host.value?.parentElement){observer=new ResizeObserver(place);observer.observe(host.value.parentElement);observer.observe(host.value);}});
onBeforeUnmount(()=>observer?.disconnect());
watch(()=>props.anchor,()=>void initialize());
</script>
<template>
  <section ref="host" class="db-cell-menu" role="menu" :aria-label="title" :style="{left:left+'px',top:top+'px'}" @keydown="key" @contextmenu.prevent>
    <header>{{title}}</header>
    <template v-for="item in items" :key="item.id"><div v-if="item.separator" role="separator" class="menu-line"/><button type="button" role="menuitem" :disabled="item.disabled" @click="emit('choose',item.id)"><span>{{item.label}}</span><small v-if="item.shortcut">{{item.shortcut}}</small></button></template>
  </section>
</template>
<style scoped>
.db-cell-menu{position:absolute;z-index:6;width:min(242px,100%);max-height:100%;overflow:auto;box-sizing:border-box;padding:4px;display:flex;flex-direction:column;gap:1px;border:1px solid var(--db-grid-line,#445164);border-radius:5px;background:var(--db-grid-menu,#292f3a);color:var(--db-grid-text,#dce4f0);box-shadow:0 4px 12px #0005;font:12px/1.4 system-ui,sans-serif}
.db-cell-menu header{padding:5px 7px;font-size:11px;color:var(--db-grid-muted,#a6b5c8);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.db-cell-menu button{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:26px;padding:4px 7px;border:0!important;border-radius:3px;background:transparent!important;color:inherit!important;text-align:left;cursor:pointer;flex:none;font:inherit}
.db-cell-menu button:disabled{opacity:.4;cursor:default}.db-cell-menu button:not(:disabled):hover,.db-cell-menu button:focus-visible{background:var(--db-grid-range,#344e75)!important;outline:1px solid var(--db-grid-accent,#72acff)}
.db-cell-menu small{font:10px system-ui;color:var(--db-grid-muted,#a6b5c8);white-space:nowrap}.menu-line{height:1px;background:var(--db-grid-line,#445164);margin:3px 4px}
</style>
