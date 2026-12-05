<script setup lang="ts">
import {ref,onBeforeUnmount,watch} from 'vue';
import {readTextAttachment} from '../model/chatComposer.mjs';
const props=defineProps<{disabled?:boolean;scope:string}>();
const emit=defineEmits<{(e:'add',item:{name:string;text:string}):void}>();
const fileInput=ref<HTMLInputElement|null>(null),busy=ref(false),error=ref('');
let revision=0;
watch([()=>props.scope,()=>props.disabled],([scope,disabled],[oldScope])=>{if(scope!==oldScope||disabled){revision++;busy.value=false;error.value='';}},{flush:'sync'});
onBeforeUnmount(()=>{revision++;});
async function pick(event:Event){
  const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';
  if(!file||props.disabled||busy.value)return;
  const token=++revision;busy.value=true;error.value='';
  try{
    const item=await readTextAttachment(file);
    if(token===revision&&!props.disabled)emit('add',item);
  }catch(reason){if(token===revision)error.value=reason instanceof Error?reason.message:'无法读取附件。';}
  finally{if(token===revision)busy.value=false;}
}
</script>
<template><div class="text-attachment">
  <input ref="fileInput" type="file" hidden accept=".docx,.txt,.md,.markdown,.csv,.tsv,.json,.yaml,.yml,.xml,.log,.js,.jsx,.ts,.tsx,.vue,.css,.scss,.html,.htm,.py,.rs,.java,.kt,.go,.sql,.sh,.toml,.ini,.c,.cpp,.h,.hpp" @change="pick"/>
  <button type="button" :disabled="disabled||busy" title="UTF-8 文本或 DOCX 正文，提取内容最多 8 KiB；加入草稿，不自动发送" @click="fileInput?.click()">{{busy?'读取中…':'+ 文档 / 文本'}}</button>
  <span v-if="error" role="status">{{error}}</span>
</div></template>
<style scoped>.text-attachment{display:flex;gap:5px;align-items:center;flex-wrap:wrap}.text-attachment span{font-size:11px;color:#e8ad83;overflow-wrap:anywhere}.text-attachment button{font:inherit;color:inherit;background:#1d2431;border:1px solid #394b62;border-radius:6px;padding:5px 8px;cursor:pointer}</style>
