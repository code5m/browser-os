<script setup lang="ts">
import { EmptyState } from "../../../shared/ui";
// src/components/workspace/TaskPanel.vue
// M4-8 定时任务面板：列表 + 启用开关 + 下次/上次执行 + 立即执行 + 编辑 + 删除确认 + 历史。
//
// 边界：本组件**不做任何调度与计时决策**——所有时间由后端 `next_run_at` / `last_fired_at`
// 提供，前端只做相对时间展示；「立即执行」只是下发 `task_run_now` 命令，
// 真正跑起来的是后端既有的 script_runner（A6 F6：不另起执行路径）。
// 下文的 30s 定时器仅用于刷新相对时间文案，**从不触发任何执行**。
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { Plus, Clock, RefreshCw, Search } from "@lucide/vue";
import { useTaskStore } from "../state/useTaskStore";
import { bridge } from "../../../bridge";
import type { TaskDef } from "../../../types";
import {
  formatRelative,
  formatTrigger,
  kindLabel,
  lastRunLabel,
  nextRunState,
  skipReasonLabel,
  triggerLabelOf,
  statusLabel,
} from "../../../utils/taskUi";
import { runStatusClass } from "../../../utils/scriptUi";
import TaskEditDialog from "./TaskEditDialog.vue";

const tasks = useTaskStore();
const noticeOpen=ref(false),noticeBusy=ref(false),noticeError=ref("");
const noticeLocal=ref(false),noticeRemote=ref(false);
const noticeData=ref<Awaited<ReturnType<typeof bridge.taskNotificationConfig>>|null>(null);
async function loadNotifications(save=false){
  if(noticeBusy.value||!tasks.backendReady)return;
  noticeBusy.value=true;noticeError.value="";
  try{
    const data=save?await bridge.taskNotificationConfig(noticeLocal.value,noticeRemote.value,true):await bridge.taskNotificationConfig();
    if(!data||typeof data.local!=="boolean"||typeof data.cross_device!=="boolean"||!Array.isArray(data.receipts))throw Error("invalid notification view");
    noticeData.value=data;noticeLocal.value=data.local;noticeRemote.value=data.cross_device;
  }catch{noticeError.value="通知配置或回执不可读取，未确认变更。";}
  finally{noticeBusy.value=false;}
}
function toggleNotifications(){noticeOpen.value=!noticeOpen.value;if(noticeOpen.value)void loadNotifications();}
const deliveryLabel=(value:string)=>(({disabled:"未启用",pending:"结果未确认",dispatched:"系统已接收派发请求",accepted:"服务已接受",failed:"发送失败",dropped:"队列已满，未发送",revoked:"配置变更，未发送"} as Record<string,string>)[value]??"未知");
const query = ref("");
const filter = ref<"all"|"enabled"|"paused">("all");
const visibleTasks = computed(() => tasks.tasks.filter(def => {
  const matchesFilter = filter.value === "all" || (filter.value === "enabled" ? def.enabled : !def.enabled);
  const term = query.value.trim().toLocaleLowerCase();
  return matchesFilter && (!term || (def.name+" "+targetName(def)).toLocaleLowerCase().includes(term));
}));
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "本机时区";
function absoluteTime(value: string | null | undefined) {
  if (!value || !Number.isFinite(Date.parse(value))) return "—";
  return new Date(value).toLocaleString();
}

const now = ref(Date.now());
let timer: number | null = null;
onMounted(() => {
  if (!tasks.loading && tasks.backendReady) void tasks.loadAll();
  timer = window.setInterval(() => {
    now.value = Date.now();
    if (!document.hidden && tasks.backendReady && !tasks.editorOpen && !pendingRun.value && !pendingRemove.value && !pendingCancel.value && !pendingRecovery.value && (tasks.enabledCount > 0 || tasks.activeRuns.length > 0 || tasks.sortedRuns.some(r => !tasks.isPersistedRun(r.run_id) && r.status === "running"))) void tasks.refreshReceipts();
  }, 60_000);
});
onUnmounted(() => {
  if (timer !== null) window.clearInterval(timer);
});

// 行内二次确认：删除与「立即执行高风险任务」都必须显式确认，不用原生 confirm，
// 避免不可测的浏览器对话框（M2-6 观察项同口径）。
const pendingRemove = ref<string | null>(null);
const pendingRun = ref<string | null>(null);
const pendingCancel = ref<string | null>(null);
const pendingRecovery=ref<{taskId:string;runId:string}|null>(null);
const reviewedOutcome=ref<""|"applied"|"not_applied">("");
const confirmedEnded=ref(false);
function clearRecovery(){pendingRecovery.value=null;reviewedOutcome.value="";confirmedEnded.value=false;}
function reviewUnknown(taskId:string,runId:string){clearRecovery();pendingRecovery.value={taskId,runId};}
async function confirmRecovery(){
  const reviewed=pendingRecovery.value;
  if(!reviewed||!reviewedOutcome.value||!confirmedEnded.value||tasks.loading)return;
  if(await tasks.reconcileUnknown(reviewed.taskId,reviewed.runId,reviewedOutcome.value,true))clearRecovery();
}
watch([filter,query,() => tasks.editorOpen], () => { pendingRun.value=null; pendingRemove.value=null; pendingCancel.value=null; clearRecovery(); });
async function cancelActive(taskId: string, runId: string) {
  pendingCancel.value = null;
  await tasks.requestTaskCancel(taskId, runId);
}

function targetName(def: TaskDef): string {
  return tasks.targets.find((t) => t.id === def.target_id && t.kind === def.kind)?.name ?? def.target_id;
}

function nextLabel(def: TaskDef): string {
  const s = nextRunState(def, now.value);
  if (tasks.recoveryBlocked(def)) return "等待核对旧运行";
  if (s.kind === "disabled") return "未启用";
  if (s.kind === "stale") return "待重算（已过期）";
  if (s.kind === "none") return "—";
  return s.label;
}

function lastLabel(def: TaskDef): string {
  return lastRunLabel(def, now.value);
}

async function onToggle(def: TaskDef, checked: boolean) {
  pendingRemove.value = null; pendingRun.value = null;
  await tasks.setEnabled(def, checked);
}

async function onRemove(def: TaskDef) {
  if (tasks.loading) return;
  await tasks.removeTask(def.id);
  pendingRemove.value = null;
}

async function onRunNow(def: TaskDef) {
  if (tasks.loading) return;
  await tasks.runNow(def.id);
  pendingRun.value = null;
  // 若正查看该目标的执行历史，执行后顺带刷新（读 script_runs_list）。
  if (tasks.selectedTaskId === def.id) await tasks.loadTargetRuns(def.id);
}

async function onToggleHistory(def: TaskDef) {
  await tasks.selectTask(def.id);
}

const recentRuns = computed(() => (tasks.selectedTaskId ? tasks.runsFor(tasks.selectedTaskId) : tasks.sortedRuns).slice(0, 50));
const persistedCount = computed(() => recentRuns.value.filter(r => tasks.isPersistedRun(r.run_id)).length);
const recentResult = computed(() => tasks.sortedRuns.find(r => tasks.isPersistedRun(r.run_id) && r.status !== "running"));
function taskRunReason(code: string | null) {
  if (!code) return "";
  if (["reentrant","target_busy","global_limit"].includes(code)) return skipReasonLabel(code);
  const known = ["TASK_TARGET_NOT_FOUND","TASK_SECRET_PARAM_FORBIDDEN","TASK_PARAM_INVALID","TASK_ALREADY_RUNNING","TASK_PERSIST_FAILED","SCRIPT_ALREADY_RUNNING","SCRIPT_DISABLED","SNIPPET_DISABLED","SCRIPT_NOT_FOUND","SNIPPET_NOT_FOUND","SCRIPT_TIMEOUT","SCRIPT_CANCELLED","TIMEOUT","CANCELLED"];
  return known.includes(code) ? code : "任务执行异常";
}
function matchedOutput(runId: string) {
  return selectedTargetRuns.value.find(row => row.run_id === runId);
}
const dangerousHint = computed(() => (def: TaskDef) => tasks.isDangerous(def));

// 选中任务的执行历史（读 script-runs.json，按目标过滤）；倒序展示。
const selectedTaskName = computed(
  () => tasks.tasks.find((t) => t.id === tasks.selectedTaskId)?.name ?? "",
);
const selectedTargetRuns = computed(() =>
  [...tasks.targetRuns].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at)),
);
</script>

<template>
  <div class="task-panel">
    <div class="task-workspace">
    <header class="head">
      <div><h1>任务</h1><p class="subtitle">让重复工作按计划自动运行</p></div>
      <div class="ops">
        <button class="icon-btn" aria-label="刷新任务" title="刷新任务" :disabled="tasks.loading" @click="tasks.loadAll()"><RefreshCw :size="17" aria-hidden="true"/></button>
        <button :disabled="!tasks.backendReady" @click="toggleNotifications">任务通知</button>
        <button class="primary create" :disabled="tasks.loading || !tasks.backendReady || tasks.editorOpen" @click="tasks.openCreate()"><Plus :size="17" aria-hidden="true"/> 创建任务</button>
      </div>
    </header>
    <section v-if="noticeOpen" class="history" aria-label="任务通知配置">
      <div class="hist-head"><strong>任务通知</strong><button :disabled="noticeBusy" @click="loadNotifications()">刷新回执</button><button @click="noticeOpen=false">关闭</button></div>
      <p class="muted">默认关闭。仅在客户端进程运行、任务终态已持久保存后发送简短状态，不传任务名称、指令、输出、路径或账号信息；不重发历史。系统接收或服务接受不等于设备已显示。</p>
      <p v-if="noticeError" class="banner err-banner" role="status">{{noticeError}}</p>
      <template v-if="noticeData">
        <div class="ops"><label><input v-model="noticeLocal" type="checkbox" :disabled="noticeBusy"/> 系统通知</label><label><input v-model="noticeRemote" type="checkbox" :disabled="noticeBusy"/> 跨设备通知</label></div>
        <p class="muted">跨设备使用 ntfy.sh 公共服务；主题是订阅凭据，请勿分享。启用后由服务接收状态和网络连接信息；可随时关闭并废弃主题。</p>
        <div class="ops"><button :disabled="noticeBusy" @click="loadNotifications(true)">确认保存并应用</button></div>
        <div v-if="noticeData.topic" class="muted">在其他设备的 ntfy 客户端订阅此主题：<code style="overflow-wrap:anywhere;user-select:text">{{noticeData.topic}}</code>（服务器 https://ntfy.sh）</div>
        <ul v-if="noticeData.receipts.length" class="run-list"><li v-for="r in [...noticeData.receipts].reverse()" :key="r.run_id" class="run-row"><span>{{absoluteTime(r.at)}} · {{statusLabel(r.status as any)}}</span><span>本机：{{deliveryLabel(r.local)}}</span><span>跨设备：{{deliveryLabel(r.cross_device)}}</span></li></ul>
      </template>
    </section>
    <TaskEditDialog v-if="tasks.editorOpen"/>
    <template v-else>
    <div class="task-toolbar">
      <div class="filters" role="group" aria-label="筛选任务状态">
        <button :aria-pressed="filter==='all'" @click="filter='all'">全部 {{tasks.tasks.length}}</button>
        <button :aria-pressed="filter==='enabled'" @click="filter='enabled'">已启用 {{tasks.enabledCount}}</button>
        <button :aria-pressed="filter==='paused'" @click="filter='paused'">已暂停 {{tasks.tasks.length-tasks.enabledCount}}</button>
      </div>
      <label class="search"><Search :size="16" aria-hidden="true"/><input v-model="query" type="search" aria-label="搜索任务" placeholder="搜索任务"/></label>
    </div>
    <p class="muted timezone">本机时区：{{localZone}} · 支持脚本、命令片段及已安装的只读文本 Agent；客户端关闭后不执行。</p>
    <div v-if="!tasks.backendReady" class="banner">
      当前客户端未确认定时任务能力。任务只读，不能创建或执行。
    </div>
    <div v-if="tasks.error" class="banner err-banner">{{ tasks.error }}</div>

    <EmptyState v-if="!visibleTasks.length">
      <Clock :size="32" aria-hidden="true"/><p>{{tasks.loading ? "正在读取任务…" : tasks.tasks.length ? "没有匹配的任务" : "还没有任务"}}</p><p v-if="!tasks.tasks.length&&!tasks.loading">创建任务并设置重复计划。</p>
    </EmptyState>

    <ul v-else class="task-list">
      <li v-for="def in visibleTasks" :key="def.id" class="task-row" :class="{enabled:def.enabled}">
        <div class="task-symbol"><Clock :size="22" aria-hidden="true"/></div>
        <div class="main">
          <div class="title">
            <span class="name">{{ def.name }}</span>
            <span class="tag kind-tag" :class="def.kind">{{ kindLabel(def.kind) }}</span>
            <span v-if="dangerousHint(def)" class="tag danger">高风险</span>
            <span v-if="tasks.recoveryBlocked(def)" class="tag danger">旧运行待核对 · 已阻止派发</span>
          </div>
          <div class="muted line">
            {{ targetName(def) }} · {{ formatTrigger(def.trigger) }}
          </div>
          <div class="muted line">
            下次：{{ nextLabel(def) }}<template v-if="def.enabled && def.next_run_at && !tasks.recoveryBlocked(def)"> · {{absoluteTime(def.next_run_at)}}</template>
          </div>
          <div class="muted line">计划处理至：{{ lastLabel(def) }} · {{def.retry?.max_attempts ?? 1}} 次尝试 · {{def.timeout_secs || 60}}s 超时
          </div>
        </div>

        <div class="side">
          <button class="switch" type="button" role="switch" :aria-checked="def.enabled" :aria-label="def.name+'：'+(def.enabled?'已启用':'已暂停')" :disabled="tasks.loading||!tasks.backendReady" @click="onToggle(def,!def.enabled)">
            <span class="switch-track" aria-hidden="true"><i/></span><span>{{def.enabled ? "已启用" : "已暂停"}}</span>
          </button>
          <div class="ops">
            <template v-if="pendingRun === def.id && dangerousHint(def)">
              <button class="danger" :disabled="tasks.loading||tasks.recoveryBlocked(def)" @click="onRunNow(def)">确认立即执行</button>
              <button @click="pendingRun = null">取消</button>
            </template>
            <button v-else :disabled="tasks.loading||!tasks.backendReady||tasks.recoveryBlocked(def)" @click="pendingRun = def.id; if (!dangerousHint(def)) onRunNow(def)">
              立即执行
            </button>

            <button :disabled="tasks.loading||!tasks.backendReady" @click="tasks.openEdit(def)">编辑</button>

            <button
              :disabled="tasks.loading||!tasks.backendReady"
              :class="{ active: tasks.selectedTaskId === def.id }"
              @click="onToggleHistory(def)"
            >
              历史
            </button>

            <template v-if="pendingRemove === def.id">
              <button class="danger" :disabled="tasks.loading" @click="onRemove(def)">确认删除</button>
              <button @click="pendingRemove = null">取消</button>
            </template>
            <button v-else :disabled="tasks.loading||!tasks.backendReady" @click="pendingRemove = def.id">删除</button>
          </div>
        </div>
      </li>
    </ul>

    <section class="history" aria-label="当前运行">
      <div class="hist-head"><strong>当前运行</strong><button type="button" :disabled="tasks.loading" @click="tasks.refreshReceipts()">刷新状态</button></div>
      <p v-if="!tasks.activeRunsAvailable" class="muted" role="status">当前原生运行列表不可用，无法确认正在执行的任务。</p>
      <p v-else-if="!tasks.activeRuns.length" class="muted">原生未返回在飞任务。</p>
      <ul v-else class="run-list">
        <li v-for="r in tasks.activeRuns" :key="r.run_id" class="run-row">
          <strong>{{tasks.tasks.find(t=>t.id===r.task_id)?.name || "已删除或未知任务"}}</strong>
          <span class="tag">{{r.state === "awaiting_history" ? "等待持久回执" : r.state === "unknown" ? "旧运行结果待核对" : tasks.cancelRequested.includes(r.run_id) ? "取消请求已返回，等待终态" : "正在执行"}}</span>
          <span class="muted">{{triggerLabelOf(r.trigger)}} · 第 {{r.attempt}} 次 · {{absoluteTime(r.started_at || r.scheduled_at)}}</span>
          <p v-if="r.state==='unknown'" class="muted">Run ID：{{r.run_id}}<br/>未取得准确原生终态。重启、删除任务或修改计划均不证明旧执行已停止；相关目标的调度与立即执行仍受原生门禁保护。请核对外部系统，不要重复运行。</p>
          <div v-if="r.state==='unknown'&&r.reconcile_available===true" class="ops">
            <template v-if="pendingRecovery?.runId===r.run_id">
              <label>外部核对结果 <select v-model="reviewedOutcome"><option value="">请选择</option><option value="applied">已核实生效</option><option value="not_applied">已核实未生效</option></select></label>
              <label><input type="checkbox" v-model="confirmedEnded"/>已核实原执行者及外部任务全部结束，无迟到副作用</label>
              <p class="muted">确认后只记录人工对账，暂停关联任务并跳过旧计划，不伪造原生终态或立即执行。之后须主动启用或运行。</p>
              <button :disabled="tasks.loading||!reviewedOutcome||!confirmedEnded" @click="confirmRecovery">确认对账并暂停相关任务</button><button :disabled="tasks.loading" @click="clearRecovery">返回</button>
            </template>
            <button v-else :disabled="tasks.loading" @click="reviewUnknown(r.task_id,r.run_id)">核对旧运行结果…</button>
          </div>
          <div class="ops" v-if="r.cancel_available && !tasks.cancelRequested.includes(r.run_id)">
            <template v-if="pendingCancel === r.run_id">
              <button class="danger" :disabled="tasks.loading" @click="cancelActive(r.task_id,r.run_id)">确认停止此次运行</button>
              <button @click="pendingCancel = null">返回</button>
            </template>
            <button v-else :disabled="tasks.loading" @click="pendingCancel = r.run_id">停止运行</button>
          </div>
        </li>
      </ul>
      <p v-if="tasks.cancelNotice" class="muted" role="status">{{tasks.cancelNotice}}</p>
      <details v-if="tasks.activeRunsAvailable&&tasks.reconciledRuns.length"><summary>人工核对记录（不代表原生运行回执）</summary>
        <ul class="run-list"><li v-for="row in tasks.reconciledRuns" :key="row.run_id" class="run-row"><strong>{{tasks.tasks.find(t=>t.id===row.task_id)?.name||row.task_id}}</strong>
          <span class="tag">人工核对：{{row.review.outcome==='applied'?'已核实生效':'已核实未生效'}}</span><span class="muted">{{absoluteTime(row.review.reviewed_at)}} · {{row.run_id}}</span></li></ul>
      </details>
      <p class="muted">停止仅针对本次 Run，不修改未来计划；最终状态以原生记录为准。关闭应用后的调度与外部通知尚未接入。</p>
    </section>

    <div v-if="recentResult && tasks.taskHistoryAvailable" class="result-notice" role="status" aria-live="polite">
      <strong>最近任务结果</strong><span>{{tasks.tasks.find(t=>t.id===recentResult?.task_id)?.name || "已删除或未知任务"}} · {{statusLabel(recentResult.status)}} · {{absoluteTime(recentResult.finished_at || recentResult.started_at)}}</span>
    </div>
    <div v-if="tasks.selectedTaskId && !tasks.taskHistoryAvailable" class="history target-history">
      <div class="hist-head">
        <strong>目标执行记录 · {{ selectedTaskName }}</strong><button type="button" @click="tasks.selectedTaskId && tasks.selectTask(tasks.selectedTaskId)">关闭</button>
        <span class="muted">按执行目标读取，包含其他任务和手工触发，不代表这个任务的完整记录。</span>
      </div>
      <div v-if="tasks.historyLoading" class="muted" role="status">正在读取目标执行记录…</div>
      <div v-else-if="tasks.historyError" class="banner err-banner" role="status">{{tasks.historyError}}</div>
      <div v-else-if="selectedTargetRuns.length === 0" class="muted">暂无该目标的已返回执行记录。</div>
      <ul v-else class="run-list">
        <li v-for="r in selectedTargetRuns" :key="r.run_id" class="run-row">
          <span class="tag" :class="runStatusClass(r.status)">{{ statusLabel(r.status) }}</span>
          <span class="muted">退出码 {{ r.exit_code ?? '—' }} ｜ {{ formatRelative(r.started_at, now) }}</span>
        </li>
      </ul>
    </div>

    <div class="history">
      <div class="hist-head">
        <strong>{{tasks.selectedTaskId ? "任务执行结果 · "+selectedTaskName : "最近任务执行结果"}}</strong>
        <button v-if="tasks.selectedTaskId" type="button" @click="tasks.selectedTaskId && tasks.selectTask(tasks.selectedTaskId)">显示全部</button>
        <button type="button" :disabled="tasks.loading" @click="tasks.refreshReceipts()">刷新结果</button>
      </div>
      <p class="muted">已显示 {{recentRuns.length}} 条，其中 {{persistedCount}} 条为原生持久回执（原生最多保留 500 条）。未持久化的快照不代表最终成功或失败。</p>
      <p v-if="tasks.taskHistoryError" role="status" class="banner err-banner">{{tasks.taskHistoryError}}</p>
      <div v-if="recentRuns.length === 0" class="muted">{{tasks.taskHistoryAvailable ? "暂无已保存的匹配结果。" : "没有已确认的任务结果；历史可能不可用。"}}</div>
      <ul v-else class="run-list">
        <li v-for="r in recentRuns" :key="`${r.task_id}:${r.run_id}:${r.attempt}`" class="run-row result-row">
          <span class="tag" :class="runStatusClass(r.status)">{{ tasks.isPersistedRun(r.run_id) ? statusLabel(r.status) : "未确认持久回执 · "+statusLabel(r.status) }}</span>
          <span class="tag trigger">{{ triggerLabelOf(r.trigger) }}</span>
          <span class="muted">{{tasks.tasks.find(t=>t.id===r.task_id)?.name || "已删除或未知任务"}} · 第 {{ r.attempt }} 次 · {{ formatRelative(r.started_at, now) }} · 退出码 {{r.exit_code ?? "—"}}</span>
          <span class="muted">开始 {{absoluteTime(r.started_at)}}<template v-if="r.finished_at"> · 结束 {{absoluteTime(r.finished_at)}}</template></span>
          <span v-if="r.error_code" class="muted">｜ {{ ["reentrant","target_busy","global_limit"].includes(r.error_code) ? skipReasonLabel(r.error_code) : taskRunReason(r.error_code) }}</span>
          <button v-if="tasks.isPersistedRun(r.run_id)&&tasks.tasks.some(t=>t.id===r.task_id&&t.kind==='agent')" :disabled="tasks.loading" @click="tasks.readAgentResult(r.run_id)">查看 Agent 回执</button>
          <section v-if="tasks.agentResult?.runId===r.run_id" class="result-output"><button @click="tasks.closeAgentResult()">关闭结果</button><p role="status">{{tasks.agentResult.message}}</p><pre v-if="tasks.agentResult.content" style="max-height:240px;overflow:auto;white-space:pre-wrap">{{tasks.agentResult.content}}</pre></section>
          <details v-if="tasks.selectedTaskId && tasks.isPersistedRun(r.run_id) && matchedOutput(r.run_id)?.output_tail" class="result-output">
            <summary>查看关联执行输出</summary><pre>{{matchedOutput(r.run_id)?.output_tail.slice(-4096)}}</pre><p class="muted">仅显示关联记录的最后 4096 个字符；可能已截断。</p>
          </details>
        </li>
      </ul>
    </div>

    </template>
    </div>
  </div>
</template>

<style scoped>
.task-panel{height:100%;overflow:auto;background:var(--ui-surface);color:var(--ui-text)}
.task-workspace{max-width:960px;margin:0 auto;padding:28px 28px 36px}
.head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:24px}
.head h1{font-size:28px;font-weight:600;letter-spacing:-.03em;margin:0}.subtitle{font-size:13px;color:var(--ui-text-muted);margin:6px 0 0}
.ops{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.ops button,.hist-head button{background:transparent;color:var(--ui-text);border:1px solid var(--chrome-border);border-radius:18px;font-size:12px;padding:7px 10px}.ops button:hover:not(:disabled){background:var(--ui-hover-bg)}
.ops .create{display:flex;gap:7px;align-items:center;background:var(--chrome-text);color:var(--chrome-toolbar);border-color:var(--chrome-text);padding:9px 15px;font-weight:600}
.ops .create:hover:not(:disabled){background:var(--chrome-text);opacity:.9}.ops .icon-btn{padding:0;width:34px;height:34px;display:grid;place-items:center;border:0}
.task-toolbar{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap}.filters{display:flex;gap:4px;padding:3px;background:var(--chrome-address);border-radius:20px}
.filters button{border:0;background:transparent;border-radius:16px;color:var(--ui-text-muted);font-size:13px;padding:7px 12px}.filters button[aria-pressed="true"]{background:var(--ui-surface);color:var(--ui-text);box-shadow:0 1px 4px #00000018;font-weight:600}
.search{display:flex;align-items:center;gap:6px;padding:6px 9px;border:1px solid var(--chrome-border);border-radius:20px;color:var(--ui-text-muted);min-width:0}.search input{min-width:0;max-width:200px;border:0;background:transparent;color:var(--ui-text);outline:none}
.timezone{margin:12px 0 6px;line-height:1.5}.banner{padding:12px;border:1px solid var(--chrome-border);border-radius:12px;margin:12px 0;font-size:13px;overflow-wrap:anywhere}.err-banner{color:var(--ui-danger)}
.task-list{padding:0;margin:0;list-style:none}.task-row{display:flex;gap:14px;align-items:flex-start;padding:18px 0;border-bottom:1px solid var(--chrome-border)}
.task-symbol{width:44px;height:44px;border-radius:13px;background:var(--chrome-address);color:var(--ui-text-muted);display:grid;place-items:center;flex:none}.task-row.enabled .task-symbol{color:var(--ui-success-text)}
.main{flex:1;min-width:0}.title{display:flex;gap:7px;align-items:center;flex-wrap:wrap}.name{font-size:15px;font-weight:600;overflow-wrap:anywhere}.tag{font-size:11px;padding:3px 6px;border:1px solid var(--chrome-border);border-radius:6px;color:var(--ui-text-muted)}.tag.danger,.danger{color:var(--ui-danger)!important}
.muted{font-size:12px;color:var(--ui-text-muted);overflow-wrap:anywhere}.line{margin-top:6px;line-height:1.5}.side{display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex:none;max-width:48%}
.switch{border:0;background:transparent;color:var(--ui-text);display:flex;align-items:center;gap:7px;font-size:12px;padding:0}.switch-track{display:block;width:32px;height:19px;background:var(--chrome-border);border-radius:20px;padding:3px;transition:background .15s}.switch-track i{display:block;width:13px;height:13px;background:#fff;border-radius:50%;transition:transform .15s;box-shadow:0 1px 2px #0003}.switch[aria-checked="true"] .switch-track{background:#26865b}.switch[aria-checked="true"] i{transform:translateX(13px)}
.history{border:1px solid var(--chrome-border);border-radius:14px;padding:14px 16px;margin-top:22px}.hist-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:10px}.hist-head strong{font-size:15px}.run-list{padding:0;list-style:none;margin:0}.run-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--chrome-border)}
.result-notice{display:flex;gap:8px;flex-wrap:wrap;align-items:baseline;margin-top:18px;border:1px solid var(--chrome-border);border-radius:12px;padding:12px;color:var(--ui-text);font-size:13px}.result-notice span{color:var(--ui-text-muted)}.result-row{align-items:baseline}.result-output{flex-basis:100%;min-width:0;font-size:12px}.result-output summary{cursor:pointer}.result-output pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto;background:var(--chrome-address);border-radius:8px;padding:10px}.task-workspace button:disabled{opacity:.45;cursor:not-allowed}.task-workspace button:focus-visible,.search:focus-within{outline:2px solid var(--home-accent);outline-offset:2px}
@media(max-width:660px){.task-workspace{padding:18px 14px}.task-row{flex-wrap:wrap;gap:9px}.main{flex-basis:calc(100% - 60px)}.side{max-width:100%;width:100%;align-items:flex-start;padding-left:52px}.head h1{font-size:24px}.search{flex:1}.search input{max-width:100%;width:100%}}
</style>
