<script setup lang="ts">
import { useAgentStore } from "../state/useAgentStore";
import { bridge } from "../../../bridge";
import BlueprintStudio from "../../../shared/ui/BlueprintStudio.vue";
import CodingWorkbench from './CodingWorkbench.vue';
import GeneralChatPanel from './GeneralChatPanel.vue';
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { currentCodingFileIntent, subscribeCodingFileIntent, finishCodingFileIntent, type CodingFileIntent } from '../../../composables/codingFileNavigation.mjs';
import { aiService } from '../../../settings/public';
const tab=ref<'chat'|'coding'|'definition'>('chat');
const fileIntent=ref<CodingFileIntent|null>(currentCodingFileIntent());
function syncFileIntent(intent:CodingFileIntent|null){fileIntent.value=intent;if(intent)tab.value='coding';}
let unsubscribe=()=>{};
onMounted(()=>{unsubscribe=subscribeCodingFileIntent(syncFileIntent);syncFileIntent(currentCodingFileIntent());});
onBeforeUnmount(()=>unsubscribe());
const store=useAgentStore();
const localChat = (model:string,message:string,system:string) => bridge.agentLocalChat(model,message,system);
const legacyChat = (definition:string,message:string,requestId:string) => aiService.legacyAgentChat(JSON.parse(definition),message,requestId);
const legacyAgentList = () => aiService.legacyAgentList();
const legacyAgentInstall = (definition:string) => aiService.legacyAgentInstall(JSON.parse(definition),true);
const legacyAgentUninstall = (id:string) => aiService.legacyAgentUninstall(id,true);
const legacyAgentRun = (id:string,message:string,requestId:string) => aiService.legacyAgentRun(id,message,requestId);
const cancelLegacyChat = (requestId:string) => aiService.cancelChat(requestId);
</script>
<template><section class="agent-manager"><nav aria-label="统一 AI 工作台"><strong>BrowserOS AI</strong><button :aria-pressed="tab==='chat'" :class="{active:tab==='chat'}" @click="tab='chat'">普通聊天</button><button :aria-pressed="tab==='coding'" :class="{active:tab==='coding'}" @click="tab='coding'">编码工作区</button><button :aria-pressed="tab==='definition'" :class="{active:tab==='definition'}" @click="tab='definition'">智能体定义 / 蓝图</button></nav><GeneralChatPanel v-show="tab==='chat'" :active="tab==='chat'"/><CodingWorkbench v-show="tab==='coding'" :file-intent="fileIntent" @resolve-file-intent="finishCodingFileIntent"/><BlueprintStudio v-if="tab==='definition'" kind="agent" :validate-definition="store.validateAgent" :validation="store.agentValidation" :preview="store.agentPreview" :backend-ready="store.backendReady" :busy="store.loading" :local-chat="localChat" :legacy-agent-chat="legacyChat" :cancel-legacy-chat="cancelLegacyChat" :legacy-agent-list="legacyAgentList" :legacy-agent-install="legacyAgentInstall" :legacy-agent-uninstall="legacyAgentUninstall" :legacy-agent-run="legacyAgentRun"/></section></template>
<style scoped>.agent-manager{height:100%;min-height:0;display:flex;flex-direction:column;overflow:hidden}.agent-manager>nav{display:flex;background:#111821;border-bottom:1px solid #2a3546;flex-shrink:0}.agent-manager>nav button{padding:8px 16px;color:#9cacbf;background:transparent;border:0;cursor:pointer}.agent-manager>nav button.active{color:#dceaff;border-bottom:2px solid #81adf8}.agent-manager>:not(nav){flex:1;min-height:0}.agent-manager>nav{align-items:center;flex-wrap:wrap;gap:4px}.agent-manager>nav strong{font-size:13px;color:#dceaff;padding:8px 14px}.agent-manager>nav button{font-size:12px}</style>
