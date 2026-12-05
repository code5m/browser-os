<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { selectChatHistory, utf8Bytes, createChatRequestId } from '../model/chatHistory.mjs';
import { aiService, type AiProfile, type TextRunRecord, type TextRunSummary } from '../../../settings/public';
import ChatMessageContent from './ChatMessageContent.vue';
import ChatTextAttachment from './ChatTextAttachment.vue';
import {chatCommands,commandDraft,responseStyles,responseInstruction,matchesHistory,chatProfileIdentity,contextCandidate,plainComposerMessage} from '../model/chatComposer.mjs';

const props = defineProps<{ active?: boolean }>();
type ChatLine = { role: 'user' | 'assistant'; content: string };
const models = ref<AiProfile[]>([]);
const modelId = ref('');
const modelSelectionRequired = ref(false);
const modelNotice = ref('');
const prompt = ref('');
const attachments=ref<{name:string;text:string}[]>([]);
const composedMessage=computed(()=>plainComposerMessage(prompt.value,attachments.value));
const chatInput=ref<HTMLTextAreaElement|null>(null),commandOpen=ref(false),attachmentRevision=ref(0),responseStyle=ref('default'),historyFilter=ref('');
const lines = ref<ChatLine[]>([]);
const busy = ref(false);
const loading = ref(false);
const stopping = ref(false);
let currentRequestId: string | null = null;
type PendingTurn = { id: string; model: string; message: string; history: ChatLine[]; session: number; previous?:string };
const historyOpen = ref(false);
const historyLoading = ref(false);
const historyRuns = ref<TextRunSummary[]>([]);
const filteredHistory=computed(()=>historyRuns.value.filter(item=>matchesHistory(historyFilter.value,[item.id,item.session_id,item.kind,item.phase,item.updated_at_ms?new Date(item.updated_at_ms).toLocaleString():''])));
const historyCursor = ref<string|null>(null);
const historyUnavailable = ref(0);
const historyError = ref('');
const restored = ref<TextRunRecord|null>(null);
const lastRun = ref<string|null>(null);
let historyRevision = 0;
const pendingRetry = ref<PendingTurn | null>(null);
let sessionVersion = 0;
const error = ref('');
const plainCommands=chatCommands.filter(command=>['/ask','/explain','/summary','/plan','/review'].includes(command.name));
function addTextAttachment(item:{name:string;text:string}){
  if(busy.value||loading.value||historyLoading.value||props.active===false)return;
  const candidate=contextCandidate(attachments.value,item,8,24000);
  if(candidate.status==='duplicate')return;
  if(candidate.status!=='added'||plainComposerMessage(prompt.value,candidate.items).length>12000||utf8Bytes(plainComposerMessage(prompt.value,candidate.items))>24000){error.value='附件或消息超过限制，请精简后再添加。';return;}
  attachments.value=candidate.items;error.value='';
}
function choosePlainCommand(command:(typeof chatCommands)[number]){
  if(busy.value||loading.value||historyLoading.value)return;
  prompt.value=commandDraft(prompt.value,command);commandOpen.value=false;chatInput.value?.focus();
}
function applyResponsePreference(){
  const instruction=responseInstruction(responseStyle.value);
  if(!instruction||busy.value||loading.value||historyLoading.value)return;
  const next=prompt.value?instruction+'\n'+prompt.value:instruction;
  if(plainComposerMessage(next,attachments.value).length>12000||utf8Bytes(plainComposerMessage(next,attachments.value))>24000){error.value='草稿超过消息限制，请精简后再添加。';return;}
  prompt.value=next;chatInput.value?.focus();
}
const canSend = computed(() => !modelSelectionRequired.value && models.value.some(model => model.id === modelId.value) && !!prompt.value.trim() && composedMessage.value.length <= 12000 && utf8Bytes(composedMessage.value) <= 24000 && !busy.value && !loading.value && !historyLoading.value
  && (!restored.value || restored.value.can_continue && restored.value.kind === 'chat'
      && restored.value.profile_id === modelId.value
      && models.value.some(model => model.id === modelId.value && model.model === restored.value?.model)));

async function refreshModels() {
  if (loading.value || busy.value || historyLoading.value) return;
  loading.value = true;
  try {
    const config = await aiService.list();
    const previous = models.value.find(profile => profile.id === modelId.value);
    models.value = config.profiles.filter(profile => profile.kind === 'chat');
    const selected = models.value.find(profile => profile.id === modelId.value);
    if (modelId.value && (!selected || (previous && chatProfileIdentity(previous)!==chatProfileIdentity(selected)))) {
      modelId.value = '';
      modelSelectionRequired.value = true;
      modelNotice.value = '原聊天模型已不可用或发生变化。已保留会话和草稿，请明确重新选择；不会自动改投其他模型。';
    } else if (!modelId.value && !modelSelectionRequired.value) {
      modelId.value = models.value.find(profile => profile.id === config.bindings.default)?.id ?? models.value[0]?.id ?? '';
    }
    error.value = models.value.length ? '' : '没有聊天模型，请先前往设置添加模型。';
  } catch {
    error.value = '模型列表刷新失败，请检查 AI 配置后重试。';
  } finally {
    loading.value = false;
  }
}
function chooseModel(event: Event) {
  if (busy.value || loading.value || historyLoading.value) return;
  const next = (event.target as HTMLSelectElement).value;
  if (!next || next === modelId.value || !models.value.some(model => model.id === next)) return;
  const draft = prompt.value;
  newConversation();
  modelId.value = next;
  modelSelectionRequired.value = false;
  prompt.value = draft;
  modelNotice.value = '已切换模型并新建会话；未发送草稿保留，旧会话上下文不会发送给新模型。';
}

// This route is intentionally read-only and independent from CodingWorkbench roots.
// A bounded transcript is supplied as untrusted context; no tools or workspace permissions are granted.
async function send() {
  const message = composedMessage.value;
  if (message.length > 12000 || utf8Bytes(message) > 24000) { error.value = '消息不能超过 12000 字符或 24000 UTF-8 字节'; return; }
  if (!canSend.value) return;
  pendingRetry.value = null;
  await submitTurn({
    id: createChatRequestId(), model: modelId.value, message,
    history: selectChatHistory(lines.value).map(line => ({ ...line })), session: sessionVersion,
    previous: lastRun.value ?? undefined,
  });
}
async function retryOriginal() {
  const turn = pendingRetry.value;
  if (!turn || busy.value || loading.value || historyLoading.value || modelSelectionRequired.value || turn.session !== sessionVersion || turn.model !== modelId.value) return;
  await submitTurn(turn);
}
async function submitTurn(turn: PendingTurn) {
  if (busy.value || loading.value || historyLoading.value || modelSelectionRequired.value || turn.session !== sessionVersion || turn.model !== modelId.value || !models.value.some(model=>model.id===turn.model)) return;
  const requestId = turn.id;
  currentRequestId = requestId;
  busy.value = true;
  stopping.value = false;
  error.value = '';
  pendingRetry.value = null;
  try {
    const answer = turn.previous
      ? await aiService.continueTextRun(turn.previous, requestId, turn.message)
      : await aiService.chat('default', turn.message, turn.model, turn.history, requestId);
    if (sessionVersion !== turn.session || modelId.value !== turn.model) return;
    if (turn.message) lines.value.push({role:'user',content:turn.message});
    lines.value.push({role:'assistant',content:answer.content});
    lastRun.value = requestId;
    restored.value = null;
    if (lines.value.length > 100) lines.value.splice(0, lines.value.length - 100);
    if (turn.message && composedMessage.value === turn.message) {prompt.value='';attachments.value=[];attachmentRevision.value++;}
  } catch (reason) {
    if (sessionVersion === turn.session && modelId.value === turn.model) {
      const detail = String(reason);
      error.value = /AGENT_RUN_RECOVERY_REQUIRED|AGENT_RUN_RESULT_UNAVAILABLE|AGENT_RUN_SUCCESSOR_EXISTS/.test(detail)
        ? '原请求已有记录或缺少可恢复结果。请从运行记录恢复，不会自动再次调用模型。'
        : detail;
      // Only retry the immutable original turn, never a modified prompt
      // with a reused request ID. No plaintext conversation in web storage.
      if (!/AGENT_RUN_RECOVERY_REQUIRED|AGENT_RUN_RESULT_UNAVAILABLE|AGENT_RUN_SUCCESSOR_EXISTS|AGENT_RUN_INPUT_MISMATCH|AI_PROVIDER_CANCELLED/.test(detail)) {
        pendingRetry.value = turn;
      }
    }
  } finally {
    if (currentRequestId === requestId) {
      currentRequestId = null;
      busy.value = false;
      stopping.value = false;
    }
  }
}
async function stopReply() {
  if (!currentRequestId || stopping.value) return;
  const requestId = currentRequestId;
  stopping.value = true;
  sessionVersion++;
  try { await aiService.cancelChat(requestId); }
  catch (reason) { error.value = `取消请求失败：${String(reason)}`; }
  // Keep busy until the worker has actually exited; no overlapping native requests.
}
function newConversation() {
  if (busy.value) return;
  sessionVersion++;attachmentRevision.value++;commandOpen.value=false;
  pendingRetry.value = null;
  lastRun.value = null;
  restored.value = null;
  lines.value = [];
  prompt.value = '';
  error.value = '';
}
// A failed/cancelled chain or a result intentionally excluded from
// persistence must not permanently disable ordinary text chat. Detach
// only after an explicit user choice, preserving visible in-memory lines.
function newConversationKeepingDraft(){
  if(busy.value||historyLoading.value)return;
  const draft=prompt.value;
  newConversation();prompt.value=draft;modelNotice.value='已新建会话；未发送草稿保留。';
}
function restoreFromHistory(id:string){
  if(prompt.value.trim()||attachments.value.length){historyError.value='当前有未发送草稿或附件，请先处理，再恢复历史会话。';return;}
  void restoreRun(id);
}
function startNewChainWithContext() {
  if (busy.value || historyLoading.value) return;
  sessionVersion++;attachmentRevision.value++;commandOpen.value=false;
  lastRun.value = null;
  restored.value = null;
  pendingRetry.value = null;
  error.value = '';
}
async function loadRunHistory(reset=true) {
  if (historyLoading.value || busy.value) return;
  historyOpen.value = true;
  const revision = ++historyRevision;
  historyLoading.value = true;
  historyError.value = '';
  try {
    const page = await aiService.textRuns(reset ? '' : (historyCursor.value ?? ''));
    if (revision !== historyRevision) return;
    historyRuns.value = reset ? page.runs : [...historyRuns.value, ...page.runs.filter(row => !historyRuns.value.some(old => old.id === row.id))];
    historyCursor.value = page.next_cursor;
    historyUnavailable.value = reset ? page.unavailable : historyUnavailable.value + page.unavailable;
  } catch (reason) { if (revision === historyRevision) historyError.value = String(reason); }
  finally { if (revision === historyRevision) historyLoading.value = false; }
}
async function restoreRun(id:string) {
  if (historyLoading.value || busy.value) return;
  const revision = ++historyRevision;
  historyLoading.value = true;
  historyError.value = '';
  try {
    const record = await aiService.restoreTextRun(id);
    if (revision !== historyRevision) return;
    if(record.id!==id){historyError.value='运行记录身份不匹配，未替换当前会话。';return;}
    const original = models.value.find(model => model.id === record.profile_id && (!record.model || model.model === record.model));
    modelId.value = original?.id ?? '';
    modelSelectionRequired.value = !original;
    modelNotice.value = original ? '' : '历史记录的原模型不可用；可查看记录，但不会切换模型续跑。';
    sessionVersion++;attachmentRevision.value++;commandOpen.value=false;
    pendingRetry.value = null;
    lastRun.value = record.id;
    lines.value = record.messages;
    // Internal restore/forget must not discard a draft or explicitly selected attachments.
    restored.value = record;
    error.value = '';
  } catch (reason) { if (revision === historyRevision) historyError.value = String(reason); }
  finally { if (revision === historyRevision) historyLoading.value = false; }
}
async function resumeRestoredRun() {
  const record = restored.value;
  if (!record || busy.value || historyLoading.value) return;
  if (record.successor) {
    // Read a published successor before attempting an explicitly reserved
    // but unpublished one. An unavailable/corrupt receipt is not absence.
    historyLoading.value = true;
    const revision = ++historyRevision;
    try {
      const child = await aiService.restoreTextRun(record.successor);
      if (revision !== historyRevision) return;
      historyLoading.value = false;
      await restoreRun(child.id);
      return;
    } catch (reason) {
      if (revision !== historyRevision) return;
      historyLoading.value = false;
      if (!record.reserved_input_available || !String(reason).includes('AGENT_RUN_NOT_FOUND')) {
        historyError.value = String(reason); return;
      }
    }
  } else if (!record.can_resume) return;
  if (!modelId.value || modelSelectionRequired.value || !models.value.some(model => model.id === record.profile_id && model.id === modelId.value && (!record.model || model.model === record.model))) {
    historyError.value = '原模型配置不可用，无法安全续跑；请恢复原配置并重新查看原记录。';
    return;
  }
  const id = record.successor || createChatRequestId();
  const turn: PendingTurn = {id,model:modelId.value,message:'',history:[],session:sessionVersion,previous:record.id};
  await submitTurn(turn);
  if (lastRun.value === id && sessionVersion === turn.session) await restoreRun(id);
}
function canForget(record:TextRunRecord) {
  return record.can_forget ?? ['completed','failed','cancelled'].includes(record.phase);
}
async function forgetRestoredRun() {
  const record = restored.value;
  if (!record || busy.value || historyLoading.value || !canForget(record) || record.archived) return;
  const revision = ++historyRevision;
  historyLoading.value = true;
  let archived = false;
  try { archived = (await aiService.forgetTextRun(record.id)).archived; }
  catch (reason) { if (revision === historyRevision) historyError.value = String(reason); return; }
  finally { if (revision === historyRevision) historyLoading.value = false; }
  if (revision !== historyRevision) return;
  await restoreRun(record.id);
  await loadRunHistory();
  if (!archived && revision + 2 === historyRevision) {
    historyError.value = '本条内容已清理，归档尚未确认；可再次归档，原运行 ID 保留。';
  }
}
watch(() => props.active, active => {
  if(active===false){attachmentRevision.value++;commandOpen.value=false;if(currentRequestId)void stopReply();}
});
onBeforeUnmount(() => {
  historyRevision++;
  sessionVersion++;
  if (currentRequestId) void aiService.cancelChat(currentRequestId).catch(() => {});
});
onMounted(refreshModels);
</script>
<template>
  <section class="plain-chat" aria-label="普通聊天，不需要项目路径">
    <header><strong>普通聊天</strong><span>无需打开项目 · 不会访问文件或执行工具</span></header>
    <div class="toolbar"><button :disabled="busy || historyLoading" title="新建聊天，保留未发送草稿" @click="newConversationKeepingDraft">新建会话</button><button v-if="lastRun&&(!restored||restored.kind==='chat')" :disabled="busy||historyLoading" @click="startNewChainWithContext">保留当前消息并新建会话链</button><button v-if="pendingRetry" :disabled="busy || loading || historyLoading" @click="retryOriginal">重试原请求 / 恢复已保存结果</button><button :disabled="busy || historyLoading" @click="historyOpen ? historyOpen=false : loadRunHistory()">运行记录</button></div>
    <section v-if="historyOpen" class="run-history" aria-label="加密运行记录">
      <p class="hint">按记录 ID 分页读取，每次只解密有界记录。正在执行或无法认证的记录不显示为已结束。</p>
      <button :disabled="busy||historyLoading" @click="loadRunHistory()">刷新</button><input v-model="historyFilter" aria-label="搜索聊天记录" placeholder="筛选已加载记录 ID、状态、日期"/><p class="hint">仅筛选已加载摘要；不搜索未解密的消息内容。</p>
      <p v-if="historyUnavailable">本次未能读取 {{historyUnavailable}} 条记录（运行中或存储不可读）。</p>
      <article v-for="item in filteredHistory" :key="item.id">
        <span>{{item.kind}} · {{item.phase}} · {{item.id.slice(0,8)}} · {{item.updated_at_ms ? new Date(item.updated_at_ms).toLocaleString() : '旧记录'}}</span>
        <button :disabled="busy||historyLoading" @click="restoreFromHistory(item.id)">恢复查看</button>
      </article>
      <button v-if="historyCursor" :disabled="busy||historyLoading" @click="loadRunHistory(false)">下一页</button>
      <p v-if="historyError" role="status">{{historyError}}</p>
    </section>
    <section v-if="restored" class="restored-run" aria-label="恢复运行">
      <p>会话 {{restored.session_id.slice(0,8)}} · 运行 {{restored.id.slice(0,8)}} · {{restored.phase}} · {{restored.model || restored.kind}}</p>
      <button v-if="restored.can_resume||restored.successor" :disabled="busy||historyLoading" @click="resumeRestoredRun">{{restored.successor?(restored.reserved_input_available?'恢复已登记的后续运行（未发布的请求可能重新计费）':'查看已登记的后续运行（不会重新执行）'):'明确重新执行此未完成的模型请求（可能再次计费）'}}</button>
      <p v-if="!restored.can_continue&&!restored.can_resume&&!restored.successor" class="hint">此记录仅供查看；如需新任务请新建会话。</p>
      <p v-if="restored.can_continue&&restored.profile_id!==modelId" class="hint">原模型未配置，不能通过其他模型接续此记录。</p>
      <p v-if="restored.archived" class="hint">历史运行回执已归档，活跃记录容量已释放；运行 ID 仍保留。</p>
      <details v-if="canForget(restored)&&!restored.archived&&(restored.has_payload||restored.forgotten)"><summary>{{restored.forgotten?'重试归档':'清理本条历史运行的内容并归档'}}</summary><p>已被接替的运行只有在后续检查点确实持久化后才能归档，不会结束仍在进行的任务。清理后此条内容不可恢复，保留运行 ID；其他记录可能仍保存上下文副本。归档发布确认前不会移除活跃记录。</p><button :disabled="busy||historyLoading" @click="forgetRestoredRun">{{restored.forgotten?'确认重试归档':'确认清理并归档'}}</button></details>
    </section>
    <main class="history" aria-live="polite"><p v-if="!lines.length" class="hint">选择一个已配置模型即可开始聊天，无需输入项目地址。编码和文件操作请切换到「编码工作区」。</p><article v-for="(line,index) in lines" :key="index" :class="line.role"><strong>{{line.role==='user'?'你':'智能体'}}</strong><ChatMessageContent v-if="line.role==='assistant'" :content="line.content"/><p v-else>{{line.content}}</p></article></main>
    <p v-if="error" class="error" role="alert">{{error}}</p><p v-if="utf8Bytes(composedMessage)>24000||composedMessage.length>12000" class="error">消息和附件超过 12000 字符或 24000 字节限制</p>
    <form class="composer" aria-label="普通 AI 对话输入框" @submit.prevent="send">
      <div v-if="attachments.length" class="plain-attachments" aria-label="待发送附件"><div v-for="(item,index) in attachments" :key="index"><details><summary>{{item.name}} · {{utf8Bytes(item.text)}} 字节</summary><pre>{{item.text}}</pre></details><button type="button" :disabled="busy||historyLoading||loading" :aria-label="'移除 '+item.name" @click="attachments.splice(index,1)">×</button></div></div>
      <textarea ref="chatInput" v-model="prompt" :disabled="busy||historyLoading||loading" maxlength="12000" rows="3" placeholder="输入想讨论的问题…（无需项目路径）" aria-label="聊天消息" @input="commandOpen=/^\/[a-z]*$/i.test(prompt)" @keydown.esc="commandOpen=false" @keydown.ctrl.enter.prevent="send" @keydown.meta.enter.prevent="send"></textarea>
      <div class="composer-options">
        <ChatTextAttachment :scope="String(attachmentRevision)" :disabled="busy||loading||historyLoading||props.active===false" @add="addTextAttachment"/>
        <button type="button" :disabled="busy" :aria-expanded="commandOpen" @click="commandOpen=!commandOpen">/ 指令</button>
        <select v-model="responseStyle" :disabled="busy" aria-label="回答详略"><option v-for="style in responseStyles" :key="style.id" :value="style.id">{{style.label}}</option></select>
        <button type="button" :disabled="busy||responseStyle==='default'" @click="applyResponsePreference">加入回答要求</button>
      </div>
      <section v-if="commandOpen" class="plain-commands" aria-label="快捷指令"><button v-for="command in plainCommands" :key="command.name" type="button" :disabled="busy" @click="choosePlainCommand(command)">{{command.name}} · {{command.text}}</button></section>
      <div class="composer-options">
        <span class="mode-label">Chat · 普通聊天</span>
        <select :value="modelId" :disabled="busy || loading || historyLoading" aria-label="聊天模型" title="切换模型新建会话，保留未发送草稿" @change="chooseModel"><option value="" disabled>选择聊天模型</option><option v-for="model in models" :key="model.id" :value="model.id">{{ model.name }} · {{ model.model }}</option></select>
        <button type="button" :disabled="busy || loading || historyLoading" @click="refreshModels">刷新模型</button>
        <button v-if="busy" type="button" :disabled="stopping" @click="stopReply">{{stopping?'停止中…':'停止生成'}}</button><button v-else type="submit" :disabled="!canSend">发送</button>
      </div>
      <p class="hint composer-note">{{utf8Bytes(composedMessage)}} / 24000 字节 · 切换模型新建会话，保留未发送草稿及附件；不带入旧会话历史。附件内容随发送请求传给所选模型。</p>
      <p v-if="modelNotice" class="hint composer-note" role="status">{{modelNotice}}</p>
    </form>
  </section>
</template>
<style scoped>
.plain-chat{display:flex;flex-direction:column;min-height:0;background:#141820;color:#d5def0}.plain-chat header{padding:18px 22px;border-bottom:1px solid #30394b;display:flex;gap:18px;align-items:center}.plain-chat header span,.hint{color:#9dacc3;font-size:12px}.toolbar{display:flex;gap:8px;padding:12px 22px}.toolbar select{min-width:220px;max-width:450px;flex:1}.toolbar select,.toolbar button,.composer button,.composer textarea{background:#1d2431;color:#e1e9f6;border:1px solid #394b62;border-radius:8px;padding:10px}.history{flex:1;min-height:0;overflow:auto;padding:18px 22px}.history article{max-width:850px;margin:0 auto 18px;padding:14px;border-radius:10px;background:#202a3a}.history article.user{background:#25334b}.history article p{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65}.history article strong{font-size:12px;color:#9ac1fa}.composer{display:flex;gap:12px;padding:15px 22px;border-top:1px solid #30394b}.composer textarea{flex:1;resize:vertical}.composer button{min-width:90px;cursor:pointer}.composer button:disabled{opacity:.45;cursor:default}.error{padding:0 22px;color:#ff9b9b}
.run-history,.restored-run{flex:0 0 auto;padding:8px 22px;border-bottom:1px solid #30394b;max-height:220px;overflow:auto}.run-history article{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:5px 0}.run-history button,.restored-run button{background:#1d2431;color:#e1e9f6;border:1px solid #394b62;border-radius:6px;padding:6px}
.toolbar{flex-wrap:wrap}
.composer{display:flex;flex-direction:column;gap:8px;flex-shrink:0}
.composer textarea{box-sizing:border-box;width:100%;min-height:72px;max-height:220px}
.composer-options{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.composer-options select{flex:1 1 170px;min-width:0;max-width:100%;background:#1d2431;color:#e1e9f6;border:1px solid #394b62;border-radius:8px;padding:8px}
.composer-options button{min-width:0;padding:8px}
.mode-label{font-size:12px;color:#9dacc3}
.composer-note{margin:0;overflow-wrap:anywhere}
.plain-commands{display:flex;gap:5px;flex-wrap:wrap;max-height:140px;overflow:auto}.plain-commands button{text-align:left;font-size:12px}
.plain-chat .composer{max-height:48%;overflow:auto}
.run-history input{box-sizing:border-box;width:100%;padding:7px;border:1px solid #394b62;border-radius:6px;background:#1d2431;color:#e1e9f6}
.plain-attachments{display:flex;flex-direction:column;gap:5px;max-height:140px;overflow:auto}.plain-attachments>div{display:flex;align-items:flex-start;gap:6px}.plain-attachments details{min-width:0;flex:1;font-size:12px;overflow-wrap:anywhere}.plain-attachments pre{white-space:pre-wrap;max-height:90px;overflow:auto;margin:4px 0}.plain-attachments button{min-width:26px;padding:2px 6px}</style>
