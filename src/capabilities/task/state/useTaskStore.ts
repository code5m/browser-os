// src/stores/useTaskStore.ts
// M4-8 定时任务面板状态机。
//
// 约束（board + A6 契约）：
//   - 组件不得直接 invoke，一切经 `bridge.ts`；
//   - 后端 5 条命令（task_list/add/update/remove/run_now）由 A7（M4-6.b）落地；
//     未落地前 `backendReady=false`，**所有动作 no-op 且零 invoke**（LIMITED START 口径）；
//   - 新建任务默认 `enabled=false`（A6 裁定 R-A6-1），store 不得偷偷置 true；
//   - 参数值里的 secret 一律不保存（A6 §3.3 R-3），凭据不进前端持久化。

import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { TASK_COMMANDS_AVAILABLE, bridge } from "../../../bridge";
import type {
  RunSnapshot,
  ScriptRunRecord,
  TaskDef,
  TaskRunRecord,
  ActiveTaskRun,
  ReconciledTaskAdmission,
} from "../../../types";
import {
  emptyTaskDraft,
  loadTaskDraft,
  runRecordFromSnapshot,
  runsByTask,
  serializeTaskAddArgs,
  serializeTaskDraft,
  sortRuns,
  validateTaskDraft,
  type TaskDraft,
  type TaskIssue,
  type TaskTargetOption,
} from "../../../utils/taskUi";
import { useScriptStore, commandWorkbench } from "../../script/public";
import { useSnippetStore } from "../../script/public";

export const useTaskStore = defineStore("tasks", () => {
  const tasks = ref<TaskDef[]>([]);
  const persistedRuns = ref<TaskRunRecord[]>([]);
  const manualRuns = ref<TaskRunRecord[]>([]);
  const activeRuns = ref<ActiveTaskRun[]>([]);
  const reconciledRuns = ref<ReconciledTaskAdmission[]>([]);
  const activeRunsAvailable = ref(false);
  const cancelRequested = ref<string[]>([]);
  const cancelNotice = ref<string | null>(null);
  const taskHistoryAvailable = ref(false);
  const taskHistoryError = ref<string | null>(null);
  const runs = computed(() => {
    const recorded = new Set(persistedRuns.value.map(r => r.run_id));
    const active = new Set(activeRunsAvailable.value ? activeRuns.value.map(r => r.run_id) : []);
    return sortRuns([...persistedRuns.value, ...manualRuns.value.filter(r => !recorded.has(r.run_id) && !active.has(r.run_id))]).slice(0,550);
  });
  const targets = ref<TaskTargetOption[]>([]);
  const agentTargets=ref<TaskTargetOption[]>([]);
  const agentResult=ref<{runId:string;content:string|null;message:string}|null>(null);
  let agentResultEpoch=0;
  async function readAgentResult(runId:string){
    if(!/^run-[0-9a-f-]{36}$/.test(runId)||!persistedRuns.value.some(row=>row.run_id===runId))return;
    const epoch=++agentResultEpoch;
    agentResult.value={runId,content:null,message:"正在读取加密 Agent 回执…"};
    try{
      const result=await bridge.aiService({action:"run_restore",id:runId.slice(4)});
      if(epoch!==agentResultEpoch)return;
      if(result?.id!==runId.slice(4)||result?.kind!=="legacy_agent")throw Error("receipt mismatch");
      const answer=Array.isArray(result.messages)?result.messages.filter((turn:any)=>turn?.role==="assistant"&&typeof turn.content==="string").at(-1)?.content:null;
      agentResult.value={runId,content:typeof answer==="string"?answer:null,message:typeof answer==="string"?"已读取原生 Agent 回执":"没有已保留的文本结果。"};
    }catch{if(epoch===agentResultEpoch)agentResult.value={runId,content:null,message:"Agent 回执不可读取，不能推断结果。"};}
  }
  function closeAgentResult(){++agentResultEpoch;agentResult.value=null;}
  /// 选中任务（用于「执行历史」抽屉）；为空表示未选中。
  const selectedTaskId = ref<string | null>(null);
  /// 选中目标的执行历史：读 `script_runs_list`（按 target_id 过滤），含手工触发。
  /// 这是补充的目标历史；精确任务历史由 task_list 的原生回执提供。
  const targetRuns = ref<ScriptRunRecord[]>([]);
  const historyLoading = ref(false);
  const historyError = ref<string | null>(null);
  let historyEpoch = 0;
  const loading = ref(false);
  const error = ref<string | null>(null);
  /// 后端命令可用性。A7 落地后置 true（见 `bridge.TASK_COMMANDS_AVAILABLE`）。
  const backendReady = ref<boolean>(TASK_COMMANDS_AVAILABLE);

  const draft = ref<TaskDraft>(emptyTaskDraft());
  const issues = ref<TaskIssue[]>([]);
  const editorOpen = ref(false);

  const sortedRuns = computed(() => sortRuns(runs.value));
  const enabledCount = computed(() => tasks.value.filter((t) => t.enabled).length);
  const groupedRuns = computed(() => runsByTask(runs.value));
  const runsFor = (taskId: string) => groupedRuns.value[taskId] ?? [];
  const isPersistedRun = (runId: string) => persistedRuns.value.some(r => r.run_id === runId);
  const recoveryBlocked = (task: TaskDef) => activeRunsAvailable.value && activeRuns.value.some(run=>
    run.state==="unknown"&&(run.task_id===task.id||run.target_id===task.target_id));
  const issueFor = (field: string) => issues.value.find((i) => i.field === field)?.message ?? null;

  /// 后端未就绪时统一拦截：**一条 invoke 都不发**，避免对不存在的命令反复报错。
  function guard(): boolean {
    if (backendReady.value) return true;
    error.value = "当前客户端定时任务能力不可用，面板为只读状态。";
    return false;
  }

  function fail(e: unknown): void {
    error.value = e instanceof Error ? e.message : String(e ?? "未知错误");
  }

  /// 目标候选：脚本库（script）+ 命令片段库（command）。
  /// 二者都来自既有 store，不新增读取通道。
  async function loadTargets(): Promise<void> {
    const ss = useScriptStore();
    const sn = useSnippetStore();
    if (ss.scripts.length === 0) await ss.loadScripts();
    if (sn.snippets.length === 0) await sn.loadSnippets();
    targets.value = [
      ...agentTargets.value,
      ...ss.scripts.map((s) => ({
        id: s.id,
        name: s.name,
        kind: "script" as const,
        params: s.params ?? [],
        dangerous: false,
      })),
      ...sn.snippets.map((s) => ({
        id: s.id,
        name: s.name,
        kind: "command" as const,
        params: s.params ?? [],
        dangerous: Boolean(s.dangerous),
      })),
    ];
  }

  /// A6 §6：支持旧客户端数组与新客户端附带的原生历史。
  function applyTaskList(payload: unknown): void {
    if (Array.isArray(payload)) {
      agentTargets.value=[];
      targets.value=targets.value.filter(t=>t.kind!=="agent");
      tasks.value = payload as TaskDef[];
      activeRuns.value = [];
      reconciledRuns.value = [];
      activeRunsAvailable.value = false;
      persistedRuns.value = [];
      taskHistoryAvailable.value = false;
      taskHistoryError.value = "当前原生版本未返回精确任务历史。";
      return;
    }
    const composite = payload as { tasks?: TaskDef[]; runs?: TaskRunRecord[] | null; history_error?: string | null; active_runs?: unknown;reconciled_runs?:unknown } | null;
    if (!Array.isArray(composite?.tasks)) throw new Error("任务列表回执格式不正确");
    tasks.value = composite.tasks;
    const catalog=(payload as {agent_targets?:unknown}).agent_targets;
    agentTargets.value=Array.isArray(catalog)&&catalog.length<=64?catalog.filter((row:any)=>row&&/^agent-[0-9a-f]{56}$/.test(row.id)&&typeof row.name==="string").map((row:any)=>({
      id:row.id,name:row.name,kind:"agent" as const,dangerous:true,params:[{name:"prompt",label:"任务指令",param_type:"string" as const,required:true,default:null,options:[],raw:false,secret:false}]
    })):[];
    targets.value=[...targets.value.filter(t=>t.kind!=="agent"),...agentTargets.value];
    const rows = composite.active_runs;
    // An old native client or malformed response must not enable a cancel action.
    const valid = Array.isArray(rows) && rows.every((r: any) =>
      r && typeof r.task_id === "string" && r.task_id.length > 0 &&
      (r.target_id===undefined||(typeof r.target_id==="string"&&r.target_id.length>0&&r.target_id.length<=128)) &&
      typeof r.run_id === "string" && r.run_id.length > 0 &&
      ["scheduled","manual","catch_up","retry"].includes(r.trigger) &&
      typeof r.scheduled_at === "string" && Number.isInteger(r.attempt) && r.attempt > 0 &&
      (r.started_at === null || typeof r.started_at === "string") &&
      ["running","awaiting_history","unknown"].includes(r.state) &&
      r.cancel_available === (r.state === "running") &&
      (r.reconcile_available===undefined||(typeof r.reconcile_available==="boolean"&&(!r.reconcile_available||r.state==="unknown")))
    ) && new Set(rows.map((r: any) => r.run_id)).size === rows.length;
    activeRunsAvailable.value = valid;
    activeRuns.value = valid ? rows as ActiveTaskRun[] : [];
    const reviewed=composite.reconciled_runs;
    reconciledRuns.value=Array.isArray(reviewed)&&reviewed.length<=50&&reviewed.every((r:any)=>
      r&&typeof r.task_id==="string"&&typeof r.run_id==="string"&&typeof r.target_id==="string"&&
      typeof r.review?.reviewed_at==="string"&&["applied","not_applied"].includes(r.review?.outcome))
        ? reviewed as ReconciledTaskAdmission[] : [];
    if (valid) cancelRequested.value = cancelRequested.value.filter(id => activeRuns.value.some(r => r.run_id === id));
    if (Array.isArray(composite.runs) && !composite.history_error) {
      persistedRuns.value = composite.runs.slice(-500);
      const recorded = new Set(persistedRuns.value.map(row => row.run_id));
      manualRuns.value = manualRuns.value.filter(row => !recorded.has(row.run_id));
      taskHistoryAvailable.value = true;
      taskHistoryError.value = null;
    } else {
      persistedRuns.value = [];
      taskHistoryAvailable.value = false;
      taskHistoryError.value = "原生任务历史不可用，不能将缺失记录视为没有执行。";
    }
  }

  async function refreshList(includeTargets: boolean): Promise<void> {
    if (!guard()) return;
    activeRunsAvailable.value = false;
    applyTaskList(await bridge.taskList());
    if (selectedTaskId.value && !tasks.value.some(task => task.id === selectedTaskId.value)) {
      ++historyEpoch; selectedTaskId.value = null; targetRuns.value = [];
      historyLoading.value = false; historyError.value = null;
    }
    if (includeTargets) await loadTargets();
  }

  async function loadAll(): Promise<void> {
    if (!guard() || loading.value) return;
    loading.value = true;
    error.value = null;
    try { await refreshList(true); }
    catch (e) { fail(e); taskHistoryAvailable.value = false; taskHistoryError.value = "任务刷新失败，已显示的记录可能过期。"; }
    finally { loading.value = false; }
  }

  // Read-only, single-flight. The panel owns when to request a fresh receipt.
  async function refreshReceipts(): Promise<void> {
    if (!guard() || loading.value || editorOpen.value) return;
    loading.value = true;
    try { await refreshList(false); }
    catch { taskHistoryAvailable.value = false; taskHistoryError.value = "任务记录刷新失败，已显示的记录可能过期。"; }
    finally { loading.value = false; }
  }

  /** Never cancel by target or task name. Re-read exact native ownership before
   * using the existing script capability cancellation path. An acknowledged
   * signal is not a terminal result. */
  async function requestTaskCancel(taskId: string, runId: string): Promise<void> {
    if (!guard() || loading.value || !activeRunsAvailable.value || cancelRequested.value.includes(runId)) return;
    loading.value = true;
    cancelNotice.value = null;
    try {
      await refreshList(false);
      if (!activeRunsAvailable.value || !activeRuns.value.some(r =>
        r.task_id === taskId && r.run_id === runId && r.state === "running" && r.cancel_available)) {
        cancelNotice.value = "运行状态已变化或不可核对，未发送取消请求。";
        return;
      }
      await commandWorkbench.cancel(runId);
      cancelRequested.value = [...cancelRequested.value, runId];
      cancelNotice.value = "已返回取消请求回执；等待原生终态，可能已先完成。";
      try { await refreshList(false); } catch {
        cancelNotice.value = "取消请求已返回，但最新状态读取失败；请刷新核对最终结果。";
      }
    } catch {
      cancelNotice.value = "未确认取消请求或运行状态，请刷新后核对；不能视为已取消。";
    } finally {
      loading.value = false;
    }
  }

  function openCreate(): void {
    draft.value = emptyTaskDraft();
    issues.value = [];
    editorOpen.value = true;
  }

  function openEdit(def: TaskDef): void {
    draft.value = loadTaskDraft(def);
    issues.value = [];
    editorOpen.value = true;
  }

  function closeEditor(): void {
    editorOpen.value = false;
    issues.value = [];
  }

  /// 前端前置校验（后端仍会再判一次，此处只为即时反馈与减少无效往返）。
  function validate(): boolean {
    issues.value = validateTaskDraft(draft.value, {
      targets: targets.value,
      taskCount: tasks.value.length,
    });
    return issues.value.length === 0;
  }

  async function saveDraft(): Promise<boolean> {
    if (!guard()) return false;
    if (!validate()) return false;
    if (loading.value) return false;
    loading.value = true;
    error.value = null;
    try {
      if (draft.value.id) {
        // 编辑：保留服务端侧的 created_at / last_fired_at / next_run_at（序列化载荷不含），
        // 仅在既有 TaskDef 上覆盖本次变更字段，避免回写时把它们清零。
        const existing = tasks.value.find((t) => t.id === draft.value.id);
        if (!existing) { error.value = "任务已不存在，请刷新后重新编辑。"; return false; }
        await bridge.taskUpdate({
          ...existing,
          ...serializeTaskDraft(draft.value),
          id: draft.value.id,
        } as TaskDef);
      } else {
        // 新建：task_add 是平铺 camelCase 入参（Tauri 默认转换），整包传出。
        await bridge.taskAdd(serializeTaskAddArgs(draft.value));
      }
      editorOpen.value = false;
      try { await refreshList(true); } catch { error.value = "操作已返回，但刷新失败，请手动刷新核对。"; taskHistoryAvailable.value = false; taskHistoryError.value = "任务记录可能过期。"; }
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      loading.value = false;
    }
  }

  async function setEnabled(def: TaskDef, enabled: boolean): Promise<void> {
    if (!guard() || loading.value) return;
    loading.value = true;
    error.value = null;
    try {
      await bridge.taskUpdate({ ...def, enabled });
      try { await refreshList(true); } catch { error.value = "操作已返回，但刷新失败，请手动刷新核对。"; taskHistoryAvailable.value = false; taskHistoryError.value = "任务记录可能过期。"; }
    } catch (e) {
      fail(e);
    } finally {
      loading.value = false;
    }
  }

  async function reconcileUnknown(taskId:string,runId:string,outcome:"applied"|"not_applied",confirmedEnded:boolean){
    if(!guard()||loading.value||!confirmedEnded)return false;
    loading.value=true;error.value=null;
    try{
      await refreshList(false);
      if(!activeRunsAvailable.value||!activeRuns.value.some(row=>row.task_id===taskId&&row.run_id===runId&&row.state==="unknown"&&row.reconcile_available===true)){
        error.value="旧运行状态已变化，未记录人工对账。";return false;
      }
      const accepted=await bridge.taskReconcileUnknown(taskId,runId,outcome,true);
      if(accepted!==true){error.value="人工对账回执未确认，请刷新核对。";return false;}
      try{await refreshList(false);}catch{error.value="对账回执已返回，最新列表读取失败；请刷新核对。";}
      return true;
    }catch{error.value="人工对账未确认；不会自动重跑。请刷新并检查旧运行。";return false;}
    finally{loading.value=false;}
  }

  async function removeTask(id: string): Promise<void> {
    if (!guard() || loading.value) return;
    loading.value = true;
    error.value = null;
    try {
      if (!await bridge.taskRemove(id)) { error.value = "删除结果未确认，请刷新任务列表后核对。"; return; }
      tasks.value = tasks.value.filter((t) => t.id !== id);
      if (selectedTaskId.value === id) {
        selectedTaskId.value = null;
        ++historyEpoch; historyLoading.value = false; historyError.value = null;
        targetRuns.value = [];
      }
    } catch (e) {
      fail(e);
    } finally {
      loading.value = false;
    }
  }

  async function runNow(id: string): Promise<RunSnapshot | null> {
    if (!guard() || loading.value) return null;
    const def=tasks.value.find(task=>task.id===id);
    if(def&&recoveryBlocked(def)){error.value="存在未确认的原生执行结果，不能重新运行。";return null;}
    loading.value = true;
    error.value = null;
    try {
      const snap = await bridge.taskRunNow(id);
      // 把本次会话的手工触发快照并入 runs，供面板即时展示（持久历史仍由后端落盘）。
      if (snap) {
        manualRuns.value = [runRecordFromSnapshot(id, snap), ...manualRuns.value.filter(r => r.run_id !== snap.run_id)].slice(0, 50);
      }
      return snap;
    } catch (e) {
      fail(e);
      return null;
    } finally { loading.value = false; }
  }

  // 选中任务并加载其目标执行历史（读既有 script_runs_list，按 target_id 过滤）。
  // 目标执行记录与 task_id 绑定的原生历史分开呈现。
  async function loadTargetRuns(id: string): Promise<void> {
    const def = tasks.value.find((t) => t.id === id);
    if (selectedTaskId.value !== id) return;
    closeAgentResult();
    const epoch = ++historyEpoch;
    targetRuns.value = [];
    historyError.value = null;
    historyLoading.value = false;
    if (!def || !backendReady.value || def.kind==="agent") return;
    historyLoading.value = true;
    try {
      const rows = await bridge.scriptRunsList(def.target_id);
      if (historyEpoch === epoch && selectedTaskId.value === id) targetRuns.value = rows;
    } catch {
      if (historyEpoch === epoch && selectedTaskId.value === id) historyError.value = "读取目标执行记录失败，请重新打开记录后核对。";
    } finally {
      if (historyEpoch === epoch) historyLoading.value = false;
    }
  }

  async function selectTask(id: string): Promise<void> {
    ++historyEpoch;
    targetRuns.value = []; historyError.value = null; historyLoading.value = false;
    if (selectedTaskId.value === id) {
      selectedTaskId.value = null;
      return;
    }
    selectedTaskId.value = id;
    await loadTargetRuns(id);
  }

  function isDangerous(def: TaskDef): boolean {
    return def.kind==="agent"||targets.value.some((t) => t.id === def.target_id && t.kind === def.kind && t.dangerous);
  }

  return {
    tasks,
    runs,
    taskHistoryAvailable,
    taskHistoryError,
    activeRuns,
    activeRunsAvailable,
    cancelRequested,
    cancelNotice,
    requestTaskCancel,
    isPersistedRun,
    recoveryBlocked,
    reconciledRuns,
    reconcileUnknown,
    targets,
    selectedTaskId,
    targetRuns,
    agentResult,readAgentResult,closeAgentResult,
    historyLoading,
    historyError,
    loading,
    error,
    backendReady,
    draft,
    issues,
    editorOpen,
    sortedRuns,
    enabledCount,
    runsFor,
    issueFor,
    loadAll,
    refreshReceipts,
    loadTargets,
    openCreate,
    openEdit,
    closeEditor,
    validate,
    saveDraft,
    setEnabled,
    removeTask,
    runNow,
    selectTask,
    loadTargetRuns,
    isDangerous,
  };
});
