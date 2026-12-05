<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { VaultCanvas } from '../internal/resources.mjs';
const props=defineProps<{preview:{path:string;kind:'image'|'canvas';content?:string;canvas?:VaultCanvas}}>();
const emit=defineEmits<{(e:'close'):void;(e:'file',path:string):void}>();
const nodes=computed(()=>props.preview.canvas?.nodes||[]);
const edges=computed(()=>props.preview.canvas?.edges||[]);
const index=computed(()=>new Map(nodes.value.map(n=>[n.id,n])));
const zoom=ref(1);
watch(()=>props.preview.path,()=>zoom.value=1);
const view=computed(()=>{if(!nodes.value.length)return '0 0 600 400';const minX=Math.min(...nodes.value.map(n=>n.x))-30,minY=Math.min(...nodes.value.map(n=>n.y))-30,maxX=Math.max(...nodes.value.map(n=>n.x+n.width))+30,maxY=Math.max(...nodes.value.map(n=>n.y+n.height))+30,w=(maxX-minX)/zoom.value,h=(maxY-minY)/zoom.value;return [minX+(maxX-minX-w)/2,minY+(maxY-minY-h)/2,w,h].join(' ');});
</script>
<template>
<section class="resource-preview" aria-label="附件预览">
  <header><strong>{{preview.path}}</strong><template v-if="preview.kind==='canvas'"><button @click="zoom=Math.max(.5,zoom-.25)">−</button><button @click="zoom=Math.min(4,zoom+.25)">+</button><button @click="zoom=1">适应</button></template><button @click="emit('close')">关闭预览</button></header>
  <div v-if="preview.kind==='image'" class="image-view"><img :src="preview.content" :alt="preview.path"/></div>
  <template v-else>
    <p>Canvas 只读投影 · {{nodes.length}} 节点 / {{edges.length}} 连线<span v-if="preview.canvas?.truncated"> · 已截断或跳过非法元素</span></p>
    <svg :viewBox="view" class="canvas-preview" role="img" aria-label="Canvas 节点关系图">
      <g v-for="n in nodes.filter(n=>n.type==='group')" :key="n.id"><rect :x="n.x" :y="n.y" :width="n.width" :height="n.height" rx="8" class="group"/><text :x="n.x+8" :y="n.y+20">{{n.label.slice(0,48)}}</text></g>
      <line v-for="e in edges" :key="e.id" :x1="(index.get(e.from)?.x||0)+(index.get(e.from)?.width||0)/2" :y1="(index.get(e.from)?.y||0)+(index.get(e.from)?.height||0)/2" :x2="(index.get(e.to)?.x||0)+(index.get(e.to)?.width||0)/2" :y2="(index.get(e.to)?.y||0)+(index.get(e.to)?.height||0)/2"/>
      <g v-for="n in nodes.filter(n=>n.type!=='group')" :key="n.id"><rect :x="n.x" :y="n.y" :width="n.width" :height="n.height" rx="8"/><text :x="n.x+8" :y="n.y+20">{{n.label.slice(0,48)}}</text><title>{{n.label}}</title></g>
    </svg>
    <div class="canvas-list"><div v-for="n in nodes" :key="n.id"><small>{{n.type}}</small><button v-if="n.type==='file'&&n.file" @click="emit('file',n.file)">{{n.file}}</button><span v-else>{{n.label}}</span></div></div>
    <small>链接节点仅显示文本，不自动访问网页。Canvas 编辑暂未启用。</small>
  </template>
</section>
</template>
<style scoped>
.resource-preview{display:flex;flex:1;flex-direction:column;min-height:0;min-width:0;overflow:auto;padding:8px;gap:6px}.resource-preview header{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.resource-preview header strong{flex:1;overflow-wrap:anywhere}.resource-preview p{margin:0}.image-view{flex:1;min-height:0;display:grid;place-items:center;overflow:auto}.image-view img{max-width:100%;max-height:100%;object-fit:contain}.canvas-preview{width:100%;height:clamp(180px,38vh,360px);flex:none;background:var(--ui-surface,#fff);border:1px solid var(--chrome-border,#dce2e5)}.canvas-preview rect{fill:#3f597c;stroke:#8199b7;stroke-width:2}.canvas-preview rect.group{fill:#7c8ea62a;stroke:#8199b7;stroke-dasharray:5 4}.canvas-preview text{font-size:14px;fill:var(--ui-text,#26343e);paint-order:stroke;stroke:var(--ui-surface,#fff);stroke-width:2px}.canvas-preview line{stroke:#8298b8;stroke-width:2}.canvas-list{overflow:auto;min-height:70px;max-height:160px}.canvas-list>div{display:flex;gap:8px;padding:4px;border-bottom:1px solid var(--chrome-border,#dce2e5);overflow-wrap:anywhere}.canvas-list small{color:var(--ui-text-muted,#64748b)}
</style>
