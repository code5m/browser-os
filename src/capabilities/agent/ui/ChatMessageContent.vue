<script setup lang="ts">
import {computed,ref,watch} from 'vue';
import {parseMessage,messageInline} from '../model/chatComposer.mjs';
const props=defineProps<{content:string}>();
const blocks=computed(()=>parseMessage(props.content));
const copied=ref(-1),copyError=ref(false);
let copyRevision=0;
watch(()=>props.content,()=>{copyRevision++;copied.value=-1;copyError.value=false;},{flush:'sync'});
async function copyCode(text:string,index:number){
  const revision=++copyRevision;
  try{await navigator.clipboard.writeText(text);if(revision===copyRevision){copied.value=index;copyError.value=false;}}
  catch{if(revision===copyRevision){copyError.value=true;copied.value=-1;}}
}
</script>
<template>
  <div class="ai-message-content">
    <template v-for="(block,index) in blocks" :key="index">
      <section v-if="block.kind==='code'" class="ai-code">
        <header><span>{{block.language||'text'}}</span><button type="button" @click="copyCode(block.text,index)">{{copied===index?'已复制':'复制代码'}}</button></header>
        <pre><code>{{block.text}}</code></pre>
      </section>
      <p v-else-if="block.kind==='notice'" class="ai-message-note">{{block.text}}</p>
      <div v-else :class="['ai-message-block','ai-'+block.kind]">
        <span v-if="block.kind==='bullet'" class="ai-bullet-marker">{{block.marker}}</span>
        <template v-for="(part,i) in messageInline(block.text)" :key="i"><code v-if="part.kind==='code'">{{part.text}}</code><strong v-else-if="part.kind==='bold'">{{part.text}}</strong><span v-else>{{part.text}}</span></template>
      </div>
    </template>
    <p v-if="copyError" role="status">剪贴板不可用，请选中代码手动复制。</p>
  </div>
</template>
<style scoped>
.ai-message-content{min-width:0;overflow-wrap:anywhere;line-height:1.65;user-select:text}
.ai-message-block{white-space:pre-wrap;margin:6px 0}.ai-heading{font-size:1.08em;font-weight:650;color:inherit}.ai-bullet{padding-left:12px}.ai-bullet-marker{margin-right:6px}
.ai-message-block code{background:#101722;color:#cadfff;border-radius:4px;padding:1px 4px;font-family:monospace}
.ai-code{border:1px solid #354156;border-radius:8px;overflow:hidden;margin:8px 0;background:#101722;color:#dce7f9}
.ai-code header{display:flex;justify-content:space-between;align-items:center;padding:5px 9px;background:#222d3d;font-size:12px}
.ai-code button{background:#29384d;color:#dce7f9;border:1px solid #46566d;border-radius:5px;padding:3px 7px;cursor:pointer}
.ai-code pre{margin:0;padding:9px;overflow:auto;white-space:pre;overflow-wrap:normal;font-family:monospace}.ai-message-note{font-size:12px;color:#aab9d0}
</style>
