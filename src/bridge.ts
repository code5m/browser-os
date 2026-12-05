import { invoke as nativeInvoke, Channel } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { projectCaptureCapabilities, captureModeAvailable, type CaptureCapabilities } from "./application/platformDiagnostics.mjs";

// Uniform, metadata-only IPC diagnostics across all capability owners.
// No command arguments/results/errors are logged, so browsing URLs, document
// contents, SQL, model prompts, credentials and tokens stay in their owners.
// Normal fast calls have no log I/O. Slow/failed calls are rate-limited.
const ipcLogAt = new Map<string, number>();
function diagnosticIpc(command: string, started: number, status: "ok" | "error") {
  if (command === "debug_log" || !/^[a-z][a-z0-9_]{1,80}$/.test(command)) return;
  const duration = Math.max(0, Math.round(performance.now() - started));
  if (duration < 1_200 && status === "ok") return;
  const now = Date.now();
  const key = command + ":" + status;
  if (now - (ipcLogAt.get(key) ?? 0) < 10_000) return;
  if (ipcLogAt.size > 256) ipcLogAt.clear();
  ipcLogAt.set(key, now);
  void nativeInvoke("debug_log", {
    msg: `[ipc] command=${command} status=${status} elapsed_ms=${duration} unix_ms=${now}`,
  }).catch(() => {});
}
function invoke<T>(
  command: string,
  args?: Parameters<typeof nativeInvoke>[1],
  options?: Parameters<typeof nativeInvoke>[2],
): Promise<T> {
  const started = performance.now();
  return nativeInvoke<T>(command, args, options).then(
    (value) => { diagnosticIpc(command, started, "ok"); return value; },
    (error) => { diagnosticIpc(command, started, "error"); throw error; },
  );
}
// Control-plane deadlines do not cancel the native mutation. Each phase
// retains at most one unresolved transport request; lost promises cannot
// cause unbounded retry allocation. A separate inspect lane and native event
// deliver terminal receipts even if a mutation reply is lost.
type TabAction =
  | { kind: "new"; url: string }
  | { kind: "open"; id: string; url: string }
  | { kind: "close" | "activate" | "back" | "forward" | "reload"; id: string }
  | { kind: "retire_renderer"; id: string; pid: number; spawn_epoch: string; confirmed: true }
  | ({ kind: "reopen_renderer"; url: string; confirmed: true } & RendererReopenTarget)
  | ({ kind: "park_renderer"; url: string; confirmed: true } & RendererParkTarget);
export type RendererReopenTarget = { id: string; review_owner_epoch: string; review_owner_sequence: string; absence_epoch: string };
export type RendererRecoveryTarget = { id: string; pid: number; spawn_epoch: string };
export type RendererParkTarget = RendererRecoveryTarget & { renderer_generation: string; navigation_revision: string };
export type GridReplySource = { index: number; pid: number; spawn_epoch: string; generation: string; navigation_revision: string };
export type RendererState = "ready" | "loading" | "not_ready" | "cleanup_pending" | "absent" | "hibernated";
export type RendererDownloadObservation = {
  pid: number; spawn_epoch: string; renderer_generation: string;
  connection_current: boolean; requested: number; succeeded: number;
  failed: number; observed_unfinished: number | null;
};
export type RendererDownloadEvent =
  | (Omit<RendererDownloadObservation, "connection_current"> & {
      id: string; phase: "requested" | "succeeded" | "failed";
    })
  | (DownloadOwnerObservation & { phase: "owner_retired" });
// Native owner observations only. Null means the count was never observed;
 // an exited owner does not certify a transfer's terminal outcome.
export type DownloadOwnerObservation = {
  id: string; phase: "live" | "owner_retiring" | "owner_retired"; pid: number; spawn_epoch: string;
  renderer_generation: string | null; connection_current: boolean;
  requested: number | null; succeeded: number | null; failed: number | null;
  observed_unfinished: number | null; outcome: "unknown";
};
export type DownloadTaskTarget = {id:string;pid?:number|null;spawn_epoch?:string|null};
export type DownloadOperation = "pause"|"resume"|"cancel"|"open_file"|"open_folder"|"retain_destination";
export type NativeDownloadTask = {transfer_id:string;name:string|null;state:string;received_bytes:string|null;total_bytes:string|null;progress:number|null;controls:DownloadOperation[]};
export type DownloadTaskView = {id:string;pid:number|null;spawn_epoch:string|null;observation:{native_instance:string;coverage:"since_registration";platform:string;limited:boolean;limit:number;control_dispatched:boolean;items:NativeDownloadTask[]}};
export type DownloadHistoryRow = {session:string;id:string;pid:number|null;spawn_epoch:string|null;transfer_id:string;name:string|null;state:string;received_bytes:string|null;total_bytes:string|null;observed_at_ms:number;receipt_id?:string};
export type DownloadHistoryView = {coverage:"explicit_observations";limit:number;rows:DownloadHistoryRow[]};
export type DownloadInventory = { live: DownloadOwnerObservation[]; retiring: DownloadOwnerObservation[]; retired: DownloadOwnerObservation[]; retired_limit: number };

// IPC results are runtime data, not TypeScript guarantees. Share one
// non-mutating validator across notification, tab inspection and inventory.
const nativeCounter = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const nativeEpoch = (value: unknown): value is string =>
  typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value)
  && (value.length < 20 || value <= "18446744073709551615");
function nativeDownloadIdentity(row: Record<string, unknown>): boolean {
  return nativeCounter(row.pid) && row.pid > 0 && row.pid <= 0xffffffff && nativeEpoch(row.spawn_epoch);
}
function nativeDownloadCounts(row: Record<string, unknown>): boolean {
  const requested = row.requested, succeeded = row.succeeded, failed = row.failed;
  if (!nativeCounter(requested) || !nativeCounter(succeeded) || !nativeCounter(failed)) return false;
  // Avoid overflowing JS safe integers when combining completion counters.
  const remaining = requested - succeeded;
  const unfinished = remaining >= failed ? remaining - failed : null;
  return row.observed_unfinished === unfinished;
}
function downloadRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}
function nativeTabId(value: unknown): value is string {
  return typeof value === "string" && /^tab-[1-9][0-9]{0,9}$/.test(value);
}
export function isRendererDownloadObservation(value: unknown): value is RendererDownloadObservation {
  const row = downloadRecord(value);
  return !!row && nativeDownloadIdentity(row) && nativeEpoch(row.renderer_generation)
    && typeof row.connection_current === "boolean" && nativeDownloadCounts(row);
}
export function isDownloadOwnerObservation(value: unknown): value is DownloadOwnerObservation {
  const row = downloadRecord(value);
  if (!row || !nativeTabId(row.id) || !nativeDownloadIdentity(row)
      || (row.phase !== "live" && row.phase !== "owner_retiring" && row.phase !== "owner_retired")
      || typeof row.connection_current !== "boolean" || row.outcome !== "unknown"
      || (row.phase !== "live" && row.connection_current)) return false;
  if (row.renderer_generation === null) {
    return !row.connection_current && row.requested === null && row.succeeded === null
      && row.failed === null && row.observed_unfinished === null;
  }
  return nativeEpoch(row.renderer_generation) && nativeDownloadCounts(row);
}
export function isRendererDownloadEvent(value: unknown): value is RendererDownloadEvent {
  const row = downloadRecord(value);
  if (!row || !nativeTabId(row.id)) return false;
  if (row.phase === "owner_retired") return isDownloadOwnerObservation(row);
  if (!nativeDownloadIdentity(row) || !nativeEpoch(row.renderer_generation)
      || !nativeDownloadCounts(row)) return false;
  const counter = row.phase === "requested" ? row.requested
    : row.phase === "succeeded" ? row.succeeded : row.phase === "failed" ? row.failed : null;
  return nativeCounter(counter) && counter > 0;
}
type TabReceipt = {
  ticket: string; client_id: string; command: string;
  phase: "prepared" | "running" | "cancel_requested" | "succeeded" | "failed" | "cancelled" | "unknown";
  value?: unknown; error?: string;
};
type TabOwnerView = {
  epoch: string; next_sequence: string; receipt: TabReceipt | null; last_ack: string | null;
  internal_active: boolean; active_known: boolean; active_tab_id: string | null;
  domain_recovery_available: boolean;
  recovery_scope?: "renderer" | "application" | null;
  renderer_recovery_target?: RendererRecoveryTarget | null;
  renderer_park_target?: RendererParkTarget | null;
  renderer_reopen_target?: RendererReopenTarget | null;
  isolated_renderer_mode?: boolean;
  isolated_renderer_mode_reason?: string;
  download_tracking_adapter?: "webkitgtk" | "webview2" | null;
  renderer_state?: RendererState | null;
  /** Last native window-system receipt, not live pixel/occlusion proof. */
  renderer_last_visibility_receipt?: {
    visible: boolean;
    source: "x11_server" | "windows_dwm";
    rect: { x: number; y: number; w: number; h: number } | null;
    compositor_barrier: boolean;
  } | null;
  renderer_download?: RendererDownloadObservation | null;
  download_inventory?: DownloadInventory;
  download_tasks?: DownloadTaskView;
  download_history?: DownloadHistoryView;
  download_history_saved?: boolean;
};
const terminalTabReceipt = (r: TabReceipt) => ["succeeded", "failed", "cancelled"].includes(r.phase);
const receiptDelay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
type ControlResult = { ok: true; value: unknown } | { ok: false; error: unknown };
type ControlWaiter = (result: ControlResult) => void;
type ControlSlot = { key: string; waiters: Set<ControlWaiter> };
const tabControl = new Map<string, ControlSlot>();
function boundedTabControl<T>(lane: string, key: string, call: () => Promise<T>): Promise<T> {
  let slot = tabControl.get(lane);
  if (slot && slot.key !== key) return Promise.reject(new Error("TAB_CONTROL_LANE_UNRESOLVED"));
  if (!slot) {
    const created: ControlSlot = { key, waiters: new Set() };
    slot = created;
    tabControl.set(lane, created);
    const settle = (result: ControlResult) => {
      if (tabControl.get(lane) === created) tabControl.delete(lane);
      for (const waiter of created.waiters) waiter(result);
      created.waiters.clear();
    };
    // Exactly one subscription to the native Promise. Repeated timed-out
    // polls must not retain their resolver closures on a lost transport.
    void Promise.resolve().then(call).then(
      value => settle({ ok: true, value }),
      error => settle({ ok: false, error }),
    );
  }
  const owned = slot;
  if (owned.waiters.size >= 2) return Promise.reject(new Error("TAB_CONTROL_LANE_UNRESOLVED"));
  return new Promise<T>((resolve, reject) => {
    const waiter: ControlWaiter = result => {
      clearTimeout(timer);
      owned.waiters.delete(waiter);
      if (result.ok) resolve(result.value as T);
      else reject(result.error);
    };
    const timer = setTimeout(() => {
      owned.waiters.delete(waiter);
      reject(new Error("TAB_CONTROL_REPLY_TIMEOUT"));
    }, 1500);
    owned.waiters.add(waiter);
  });
}
// Two fixed transport lanes per phase, shared by the normal and recovery
// callers. Once the native owner has reconciled/fenced an old operation,
// its lost transport must not make a *different* ticket permanently
// unusable. Never allocate a third unresolved request or detach a native
// effect on this basis. A same-key mutating request keeps its old lane;
// only read-only observation may use an alternate transport after timeout.
function boundedReceiptControl<T>(
  phase: string, key: string, call: () => Promise<T>, recovery = false, readOnly = false,
): Promise<T> {
  const lanes = recovery ? ["recovery-" + phase, phase] : [phase, "recovery-" + phase];
  const preferred = tabControl.get(lanes[0]);
  const alternate = tabControl.get(lanes[1]);
  if (!preferred || (preferred.key === key && (!readOnly || preferred.waiters.size > 0))) {
    return boundedTabControl(lanes[0], key, call);
  }
  if (!alternate || alternate.key === key) {
    return boundedTabControl(lanes[1], key, call);
  }
  if (preferred.key === key) return boundedTabControl(lanes[0], key, call);
  return Promise.reject(new Error("TAB_CONTROL_LANE_UNRESOLVED"));
}
const tabReceiptCall = (request: Record<string, unknown>, recovery = false) => {
  const phase = String(request.phase);
  return boundedReceiptControl<TabOwnerView>("tab-" + phase, JSON.stringify(request),
    () => invoke<TabOwnerView>("tab_mutation", { request }), recovery, phase === "inspect" || phase === "inspect_renderer" || phase === "inspect_downloads" || phase === "sample_download" || phase === "poll");
};
let terminalEvent: TabReceipt | null = null;
let receiptListenerStarted = false;
function ensureTabReceiptListener() {
  if (receiptListenerStarted) return;
  receiptListenerStarted = true;
  void listen<TabReceipt>("browser-tab-mutation-receipt", (event) => {
    if (terminalTabReceipt(event.payload)) terminalEvent = event.payload;
  }).catch(() => { receiptListenerStarted = false; });
}
function receiptErrorIsAuthoritative(error: unknown) {
  return /TAB_MUTATION_OWNER_BUSY|TAB_MUTATION_INVALID_ID|TAB_MUTATION_STALE_EPOCH|TAB_MUTATION_STALE_SEQUENCE|TAB_MUTATION_INSTANCE_UNAVAILABLE|TAB_RENDERER_OBSERVATION_BUSY|TAB_RENDERER_DOCUMENT_UNAVAILABLE|TAB_RENDERER_RECOVERY_REQUIRED|TAB_RENDERER_HIBERNATED_ACTIVATE_FIRST|TAB_RENDERER_RECOVERY_INVALID_TARGET|TAB_RENDERER_RECOVERY_STALE|TAB_RENDERER_REOPEN_INVALID|TAB_RENDERER_REOPEN_STALE|TAB_RENDERER_PARK_INVALID|TAB_RENDERER_PARK_STALE|TAB_RENDERER_ROUTE_INVALID|TAB_NOT_FOUND|NATIVE_LEGACY_ARGUMENT_|NATIVE_SOURCE_DENIED/.test(String(error));
}
async function acknowledgeTabReceipt(ticket: string, epoch: string, deadline: number): Promise<void> {
  while (performance.now() < deadline) {
    try {
      const view = await tabReceiptCall({ phase: "ack", ticket });
      if (view.epoch === epoch && view.last_ack === ticket) return;
    } catch {}
    try {
      const view = await tabReceiptCall({ phase: "inspect" });
      if (view.epoch === epoch && view.last_ack === ticket) return;
      if (view.epoch !== epoch) throw new Error("TAB_MUTATION_NATIVE_EPOCH_CHANGED");
    } catch (error) {
      if (String(error).includes("TAB_MUTATION_NATIVE_EPOCH_CHANGED")) throw error;
    }
    await receiptDelay(500);
  }
  throw new Error("TAB_MUTATION_ACK_UNKNOWN");
}
async function ownedTabMutation<T>(action: TabAction): Promise<T> {
  ensureTabReceiptListener();
  // Inspect is read-only. Do not prepare anything if its admission epoch is unknown.
  const initial = await tabReceiptCall({ phase: "inspect" });
  if (initial.receipt || initial.internal_active) throw new Error("TAB_MUTATION_OWNER_BUSY");
  const clientId = crypto.randomUUID();
  const request = { phase: "prepare", client_id: clientId, epoch: initial.epoch,
    sequence: initial.next_sequence, action };
  const deadline = performance.now() + 15000;
  let prepared: TabReceipt | null = null;
  while (performance.now() < deadline) {
    try {
      const view = await tabReceiptCall(request);
      if (view.epoch === initial.epoch && view.receipt?.client_id === clientId) prepared = view.receipt;
    } catch (error) {
      if (receiptErrorIsAuthoritative(error)) throw error;
    }
    if (!prepared) {
      try {
        const view = await tabReceiptCall({ phase: "inspect" });
        if (view.epoch !== initial.epoch) throw new Error("TAB_MUTATION_NATIVE_EPOCH_CHANGED");
        if (view.receipt?.client_id === clientId) prepared = view.receipt;
        else if (view.receipt || view.next_sequence !== initial.next_sequence) throw new Error("TAB_MUTATION_OWNER_BUSY");
      } catch (error) {
        if (receiptErrorIsAuthoritative(error) || String(error).includes("TAB_MUTATION_NATIVE_EPOCH_CHANGED")) throw error;
      }
    }
    if (prepared) break;
    await receiptDelay(500);
  }
  if (!prepared) throw new Error("TAB_MUTATION_OUTCOME_UNKNOWN");
  const ticket = prepared.ticket;
  // At most one actual start request; late starts cannot cross expiry/cancel.
  if (prepared.phase === "prepared") void tabReceiptCall({ phase: "start", ticket }).catch(() => {});
  const began = performance.now();
  let receipt = prepared;
  while (performance.now() < deadline) {
    const event = terminalEvent as TabReceipt | null;
    if (event?.ticket === ticket && terminalTabReceipt(event)) receipt = event;
    if (terminalTabReceipt(receipt)) {
      await acknowledgeTabReceipt(ticket, initial.epoch, deadline);
      if (receipt.phase === "succeeded") return receipt.value as T;
      // A worker failure need not mean the host was left unchanged.
      throw new Error("TAB_MUTATION_TERMINAL_FAILURE:" + (receipt.error || "TAB_MUTATION_CANCELLED"));
    }
    try {
      const view = await tabReceiptCall({ phase: "poll", ticket });
      if (view.epoch === initial.epoch && view.receipt?.ticket === ticket) receipt = view.receipt;
    } catch {
      try {
        const view = await tabReceiptCall({ phase: "inspect" });
        if (view.epoch === initial.epoch && view.receipt?.ticket === ticket) receipt = view.receipt;
      } catch {}
    }
    if (receipt.phase === "prepared" && performance.now() - began > 5000) {
      try {
        const view = await tabReceiptCall({ phase: "cancel", ticket });
        if (view.receipt?.ticket === ticket) receipt = view.receipt;
      } catch {}
    }
    await receiptDelay(400);
  }
  // The frontend waiter ends, not the native operation. Only explicit
  // reconciliation may admit another mutation after this outcome.
  throw new Error("TAB_MUTATION_OUTCOME_UNKNOWN");
}

type CaptureMode = "current_document"|"independent_address"|"interactive_address";
type CaptureReceipt = {
  ticket: string; tab_id: string; mode?: CaptureMode;
  phase: "running"|"cancel_requested"|"succeeded"|"failed"|"cancelled"|"unknown";
  path: string|null; error: string|null;
};
type CaptureView = {capabilities?:CaptureCapabilities;epoch:string;next_sequence:string;receipt:CaptureReceipt|null;last_completed:CaptureReceipt|null;domain_recovery_available:boolean;recovery_scope?:"renderer"|"application"|null;publishing:boolean;interactive_stage:"opening"|"awaiting_user"|"capture_requested"|null};
const captureControl = (request: Record<string, unknown>, recovery = false) => {
  const phase = String(request.phase);
  return boundedReceiptControl<CaptureView>("capture-" + phase, JSON.stringify(request),
    () => invoke<CaptureView>("capture_full_page", {request}), recovery, phase === "inspect");
};
const captureTerminal = (receipt: CaptureReceipt) => ["succeeded","failed","cancelled"].includes(receipt.phase);
let captureEvent: CaptureReceipt|null = null, captureListenerStarted = false;
function ensureCaptureListener() {
  if(captureListenerStarted)return;
  captureListenerStarted=true;
  void listen<CaptureReceipt>("browser-capture-receipt", event=>{
    if(captureTerminal(event.payload))captureEvent=event.payload;
  }).catch(()=>{captureListenerStarted=false;});
}
async function ownedCapture(id: string, expectedUrl?: string, interactive = false): Promise<string> {
  ensureCaptureListener();
  const initial=await captureControl({phase:"inspect"});
  if(initial.receipt)throw Error("CAPTURE_RECOVERY_REQUIRED");
  const ticket=crypto.randomUUID();
  const mode: CaptureMode = expectedUrl === undefined ? "current_document" : interactive ? "interactive_address" : "independent_address";
  const capabilities = projectCaptureCapabilities(initial.capabilities);
  if (!capabilities) throw Error("CAPTURE_CAPABILITY_UNKNOWN");
  if (!captureModeAvailable(capabilities,mode)) throw Error("CAPTURE_PLATFORM_UNSUPPORTED");
  const request={phase:"start",id,ticket,epoch:initial.epoch,sequence:initial.next_sequence,mode,
    ...(expectedUrl === undefined ? {} : {expected_url:expectedUrl})};
  // Start only once. A lost start reply never causes a second screenshot.
  let startError: unknown = null;
  void captureControl(request).catch(error=>{startError=error;});
  // The independent renderer has a 60-second native deadline and a
  // separate retirement budget. Frontend waiting is not termination proof.
  // Interactive capture has a bounded startup, user-login and capture phase.
  // The frontend timeout cannot establish native process exit.
  const deadline=performance.now()+(mode==="interactive_address"?750000:mode==="independent_address"?85000:35000);
  while(performance.now()<deadline) {
    if(startError && /CAPTURE_(?:INVALID_TICKET|TAB_UNAVAILABLE|APPLICATION_SHUTTING_DOWN|STALE_EPOCH|STALE_SEQUENCE|BUSY|MODE_INVALID|ADDRESS_REQUIRED|ADDRESS_CHANGED|URL_INVALID|HTTPS_URL_REQUIRED|INDEPENDENT_UNSUPPORTED|DOMAIN_RECOVERY_CLAIMED)|CAPTURE_MAIN_ONLY/.test(String(startError))) throw startError;
    let receipt=(captureEvent as CaptureReceipt|null)?.ticket===ticket?captureEvent:null;
    try {
      const view=await captureControl({phase:"inspect"});
      if(view.epoch!==initial.epoch)throw Error("CAPTURE_NATIVE_EPOCH_CHANGED");
      if(view.receipt?.ticket===ticket)receipt=view.receipt;
      else if(view.last_completed?.ticket===ticket)receipt=view.last_completed;
      else if(view.receipt||view.next_sequence!==initial.next_sequence)throw Error("CAPTURE_RECOVERY_REQUIRED");
    }catch(error){
      if(/CAPTURE_NATIVE_EPOCH_CHANGED|CAPTURE_RECOVERY_REQUIRED/.test(String(error)))throw error;
    }
    if(receipt?.phase==="unknown")throw Error("CAPTURE_OUTCOME_UNKNOWN");
    if(receipt&&captureTerminal(receipt)){
      const ack=await captureControl({phase:"ack",ticket});
      if(ack.last_completed?.ticket!==ticket)throw Error("CAPTURE_OUTCOME_UNKNOWN");
      if(receipt.phase==="succeeded"&&receipt.path)return receipt.path;
      throw Error(receipt.error||"CAPTURE_FAILED");
    }
    await receiptDelay(mode==="interactive_address"?1000:400);
  }
  // Cancel is advisory. The original task remains queryable until its
  // callback/worker actually finishes; UI can recover it from the menu.
  void captureControl({phase:"cancel_pending",id,ticket,epoch:initial.epoch,sequence:initial.next_sequence,mode},true).catch(()=>{});
  throw Error("CAPTURE_OUTCOME_UNKNOWN");
}

import type {
  Artifact,
  ImageRef,
  ScriptMeta,
  ScriptParam,
  ScriptInterpreter,
  CommandSnippet,
  RunSnapshot,
  ScriptRunRecord,
  ScriptOutputEvent,
  ScriptFinishedEvent,
  RepoConfig,
  SyncPreview,
  SyncJob,
  AuditEntry,
  WorkspaceTree,
  Bookmark,
  BrowserCredentialItem,
  AutofillResult,
  DirEntry,
  BrowserResources,
  TabInfo,
  TabRecoveryEvent,
  AppEntry,
  ResourceStats,
  GitFileStatus,
  GitDiffResult,
  GitBranch,
  GitWriteOp,
  GitWriteJob,
  GitWritePreview,
  ResourceReceived,
  ResourceCaptureSettings,
  TabResourceList,
  BrowserSession,
  SessionSummary,
  SessionPolicy,
  SessionFlushReport,
  ToolMeta,
  TermMessage,
  TaskAddArgs,
  TaskDef,
  TaskRunRecord,
  ActiveTaskRun,
  DbConnectionConfig,
  DbConnectResult,
  DbQueryResult,
  // M5-6 Agent/Skill 类型（仅方法返回类型用到）
  AgentDef,
  AgentRunRecord,
  SkillDef,
  SkillRunRecord,
  GraphEdge,
  GraphNode,
  ValidationReport,
  // M5-W12 图谱 live-query View DTO（与 A7 §7.5 镜像对齐；删 props，K7 双闸）
  GraphNodeView,
  GraphEdgeView,
  GraphStats,
  GraphQueryRequest,
  GraphQueryResult,
  // M5-W13 插件 manifest 生命周期 Stage-I DTO（与后端 domain.rs 镜像对齐）
  PluginManifest,
  PluginState,
  PluginSummary,
  PluginDetail,
  TrustedKeyRecord,
} from "./types";

/// M5-W12 图谱 live-query 守卫常量：与 useGraphStore 复用。
/// 当 `false` 时 `bridge.graphQuery / graphNodeGet / graphStats` 三个方法直接 reject 一个
/// 稳定码错误（code=`GRAPH_UNKNOWN_ERROR` + 本地 message），**绝不 invoke**；
/// 当 A0 集成完成 A7 §3 命令落地后翻 `true` 即可解锁命令面。集中可回滚。
/// （**注**：本常量集中定义在下方 L100 区域，本文件内仅此一处。`makeGraphCommandDisabledError` 共享使用。）

/** 生成"图谱命令未就绪"的稳定错误对象，供三个 W12 封装共享。 */
function makeGraphCommandDisabledError(cmd: string): Error {
  // 错误信息仅含"图谱命令面尚未落地"语义文案，**绝不**回显 cmd 之外的任何状态/请求体/URL。
  // 这是 A4 W10 §4-C "错误稳定码 + 零 secret echo" 的前端镜像（A8 W12 §3.4 1:1 表）。
  const err = new Error(`图谱命令 ${cmd} 尚未落地，请稍候刷新或联系维护者`) as Error & {
    code?: string;
  };
  err.code = "GRAPH_UNKNOWN_ERROR";
  return err;
}

// 为上方注释提供 re-export 占位（实际常量声明在下方，import 时按名解析）。
// 这里**不**做重复 export —— TS 仅一处定义（下方 L100），所有消费方统一引用。
export { };

/// M4-8 可用性开关：A7（M4-6 / M4-7）已落地后端 `task_list / task_add / task_update /
/// `task_remove / task_run_now` 五条命令（tasks.rs / scheduler.rs / bridge.rs / main.rs / ACL），
/// 故置 `true` → 面板为**实时面板**；置 `false` 时 `useTaskStore` 不发出任何 invoke（只读壳）。
/// 这是 board「LIMITED START」的落地方式：命令未就绪时**不假借未实现的命令名假装可用**。
export const TASK_COMMANDS_AVAILABLE = true;

// M5-6 可用性开关：A5（M5-4/5）已落地 Agent/Skill domain + policy（domain.rs / skills.rs /
// agent.rs / check-agent-skill-policy.py），但 **skill_*/agent_* 后端命令尚未落地**；故置
// `false` → useAgentStore 不发出任何 invoke（只读壳）。命令落地后置 true 即可解锁面板动作。
// 这是 board「LIMITED START」的落地方式：命令未就绪时**不假借未实现的命令名假装可用**。
export const AGENT_SKILL_COMMANDS_AVAILABLE = false;

// M5-W7（A5）只读桥命令（agent_parse / agent_validate / agent_permission_preview + skill_* 同款）已落地，故置 true。
// 注意：这是「只读解析/校验/预览」，不是上述 M5-5 运行时命令。
export const AGENT_SKILL_READONLY_COMMANDS_AVAILABLE = true;

// M5-W12 图谱 live-query 守卫常量（W12 A7 已落地 graph_query/graph_node_get/graph_stats 三只读命令，置 true 解锁；回滚路径见 makeGraphCommandDisabledError）。
export const GRAPH_COMMANDS_AVAILABLE = true;


// M0-0.b 测量配置（契约 logs/m0-baseline-contract-v1.md；非测量运行后端返回 null）
export interface M0Config {
  run_id: string;
  driver: string;
  ready_file: string | null;
  report_dir: string | null;
}

export interface BfcReadbackTicket {
  ticket: string;
  scan_id: string;
  expires_in_seconds: number;
}

export interface BfcImportResult {
  scan_id: string;
  pages: number;
  cards: number;
  unique: number;
  gap: number | null;
}

export interface BfcReadbackStatus {
  state: "awaiting_login_probe" | "logged_in" | "logged_out" | "access_limited" | "unknown" | "ready" | "importing" | "imported" | "failed" | "outcome_unknown";
  login_status: "logged_in" | "logged_out" | "access_limited" | "unknown" | null;
  mid: string | null;
  folder_id: string | null;
  folder_name: string | null;
  pages_captured: number;
  expected_pages: number | null;
  reported_total: number | null;
  items_captured: number;
  message_code: string | null;
  imported: BfcImportResult | null;
}

export interface BfcServiceLaunch {
  started: boolean;
  managed: boolean;
}

export interface BfcServiceStatus {
  online: boolean;
  local_only: boolean | null;
  bilibili_network_requests: number | null;
  read_snapshot_only: boolean | null;
  complete_snapshot: boolean | null;
  message_code: string | null;
}

export interface WechatWorkingDraft {
  version: number;
  title: string;
  author: string;
  digest: string;
  content_html: string;
  cover_path: string;
  body_image_path: string;
  cover_media_id: string;
  body_image_url: string;
  draft_media_id: string;
  verified: boolean;
  outcome_unknown: boolean;
  updated_at_ms: number;
}

export type AgentRuntimeMode = "native" | "rig" | "canary";
export interface AgentRuntimeExperimentConfig {
  revision: number;
  enabled: boolean;
  mode: AgentRuntimeMode;
  canary_percent: number;
  emergency_fallback_to_native: boolean;
  benchmark_enabled: boolean;
  production_text_enabled?: boolean;
  production_coding_enabled?: boolean;
  max_turns: number;
}
export interface AgentRuntimeBenchmarkSample {
  task_id: string;
  engine: "native_turn" | "rig_agent_run";
  total_duration_ms: number;
  model_duration_ms: number;
  total_duration_us: number;
  model_duration_us: number;
  first_token_ms: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  tool_approval_wait_ms: number | null;
  tool_calls: number;
  completed: boolean;
  error_code: string | null;
}
export interface AgentRuntimeBenchmarkReport {
  kind: string;
  repeat_count: number;
  suite_id: string;
  samples: AgentRuntimeBenchmarkSample[];
  disclaimer: string;
}

// 类型化 IPC 封装：前端永远只传“意图”，不直接碰 OS / 凭据
export const bridge = {
  agentRuntimeGetConfig: () =>
    invoke<AgentRuntimeExperimentConfig>("agent_runtime_get_config"),
  agentRuntimeSetConfig: (config: AgentRuntimeExperimentConfig, expectedRevision: number) =>
    invoke<AgentRuntimeExperimentConfig>("agent_runtime_set_config", {
      config, expectedRevision, confirmed: true
    }),
  agentRuntimeReadTool: (command: string, args: Record<string, unknown>) =>
    invoke<unknown>("agent_runtime_read_tool", { command, args, confirmed: true }),
  agentRuntimeBenchmark: (repeats: number) =>
    invoke<AgentRuntimeBenchmarkReport>("agent_runtime_benchmark", { repeats }),
  agentRuntimeRunFixture: (fixtureId: string) =>
    invoke<{fixture_id:string;sample:AgentRuntimeBenchmarkSample;output:string}>(
      "agent_runtime_run_fixture", {fixtureId}
    ),

  dbStudioCancel: (sessionId: string) => invoke<any>("db_studio_cancel", { sessionId }),
  dbStudioClose: (sessionId: string) => invoke<any>("db_studio_close", { sessionId }),
  dbStudioCall: (sessionId: string, request: Record<string, unknown>) => invoke<any>("db_studio_call", { sessionId, request }),
  dbStudioOpen: (connId: string) => invoke<any>("db_studio_open", { connId }),
  gitStudioCancel: (jobId: string) => invoke<any>("git_studio_cancel", { jobId }),
  gitStudioConfirm: (jobId: string, confirmed: boolean) => invoke<any>("git_studio_confirm", { jobId, confirmed }),
  gitStudioPreview: (source: Record<string, unknown>, input: Record<string, unknown>) => invoke<any>("git_studio_preview", { source, input }),
  gitStudioRead: (source: Record<string, unknown>, input: Record<string, unknown>) => invoke<any>("git_studio_read", { source, input }),
  openBrowser: (url: string) => invoke("open_browser", { url }),

  closeBrowser: () => invoke("close_browser"),

  positionBrowser: (p: { x: number; y: number; width: number; height: number }) =>
    invoke("position_browser", p),

  collectSelection: (p: {
    url: string;
    title: string;
    html: string;
    text: string;
  }) => invoke<Artifact>("collect_selection", p),

  // 网页右键"选区存为 Markdown 笔记"：默认笔记目录，文件名=时间戳+选中内容
  saveNote: (p: { url: string; title: string; text: string }) =>
    invoke<string>("save_note", p),

  // 网页右键"打开终端"：发意图给后端，后端广播事件，主窗前端切到终端视图
  requestOpenTerminal: () => invoke("request_open_terminal"),

  // 订阅"打开终端"请求（来自子 webview 右键菜单）
  onOpenTerminal: (cb: () => void) => listen("open-terminal", () => cb()),

  // 订阅笔记保存成功事件（payload 为完整文件路径）
  onNoteSaved: (cb: (path: string) => void) =>
    listen<string>("note-saved", (e) => cb(e.payload)),

  listArtifacts: () => invoke<Artifact[]>("list_artifacts"),
  // M2-7/M2-8 工具：list_tools 只读枚举；open_tool 在独立子 webview 打开
  // （协议加载 + 零能力隔离在后端 tools.rs / main.rs）
  listTools: () => invoke<ToolMeta[]>("list_tools"),
  openTool: (id: string) => invoke<void>("open_tool", { id }),
  closeTools: () => invoke<void>("close_tools"),

  // token 仅在此调用中传给后端，存入系统密钥库；不会被前端持久化/回显
  configureRepo: (p: { config: RepoConfig; token: string }) =>
    invoke("configure_repo", p),

  listRepos: () => invoke<RepoConfig[]>("list_repos"),

  // ====== M1-5 Git 只读能力（status / diff / branch_list） ======
  // 只读取仓库状态：不可写、不联网、不回传凭据；diff 超限时由后端截断。
  gitStatus: (p: { repoId: string }) =>
    invoke<GitFileStatus[]>("git_status", p),

  gitDiff: (p: { repoId: string; path?: string; maxBytes?: number }) =>
    invoke<GitDiffResult>("git_diff", p),

  gitBranchList: (p: { repoId: string }) =>
    invoke<GitBranch[]>("git_branch_list", p),

  // ====== M1-6.b Git 写能力（双阶段确认闸门；本期无 UI，UI 归 M1-7） ======
  // 所有写操作都必须先 request（生成预览 + 待确认任务，不执行任何写），
  // 再 confirm 才真正执行；discard 等 dangerous 操作 confirm 时必须带
  // confirmedDangerous=true 二次确认。任务一次性、5 分钟过期。

  // 阶段一：生成待确认 GitWriteJob 与预览
  requestGitWrite: (p: {
    repoId: string;
    op: GitWriteOp;
    paths?: string[];
    message?: string;
    branch?: string;
    checkout?: boolean;
  }) => invoke<GitWritePreview>("request_git_write", p),

  // 阶段二：确认执行（后台线程执行，立即返回 Running 任务）
  confirmGitWrite: (p: { jobId: string; confirmedDangerous?: boolean }) =>
    invoke<GitWriteJob>("confirm_git_write", p),

  // 订阅后台写任务完成事件（成功/失败都会触发，payload 为最终 GitWriteJob）
  onGitWriteCompleted: (cb: (job: GitWriteJob) => void) =>
    listen<GitWriteJob>("git-write-completed", (e) => cb(e.payload)),

  // 六个白名单操作的便捷封装（只生成待确认任务，仍需 confirmGitWrite 才执行）
  gitStage: (repoId: string, paths: string[]) =>
    invoke<GitWritePreview>("request_git_write", { repoId, op: "stage", paths }),

  gitUnstage: (repoId: string, paths: string[]) =>
    invoke<GitWritePreview>("request_git_write", { repoId, op: "unstage", paths }),

  gitDiscard: (repoId: string, paths: string[]) =>
    invoke<GitWritePreview>("request_git_write", { repoId, op: "discard", paths }),

  gitCommit: (repoId: string, message: string, paths?: string[]) =>
    invoke<GitWritePreview>("request_git_write", {
      repoId,
      op: "commit",
      message,
      paths,
    }),

  gitCreateBranch: (repoId: string, name: string, checkout?: boolean) =>
    invoke<GitWritePreview>("request_git_write", {
      repoId,
      op: "create_branch",
      branch: name,
      checkout,
    }),

  gitCheckoutBranch: (repoId: string, name: string) =>
    invoke<GitWritePreview>("request_git_write", {
      repoId,
      op: "checkout_branch",
      branch: name,
    }),

  // push 是 dangerous 操作（影响远端）：confirm 时必须带
  // confirmedDangerous=true 二次确认；仅非 force 推当前分支到 origin 同名分支
  gitPush: (repoId: string) =>
    invoke<GitWritePreview>("request_git_write", { repoId, op: "push" }),

  // 第一步：生成“待确认”SyncJob（不真正推送）
  requestSync: (p: { artifactIds: string[]; repoId: string }) =>
    invoke<SyncPreview>("request_sync", p),

  // 第二步：用户确认后才真正推送（闸门）。后台线程执行，立即返回 Running 任务
  confirmSync: (p: { jobId: string }) => invoke<SyncJob>("confirm_sync", p),

  // 订阅后台推送完成事件（成功/失败都会触发，payload 为最终 SyncJob）
  onSyncCompleted: (cb: (job: SyncJob) => void) =>
    listen<SyncJob>("sync-completed", (e) => cb(e.payload)),

  // 订阅网页资源上报事件（浏览器面板展示 js/css/svg 等）
  onBrowserResources: (cb: (r: BrowserResources) => void) =>
    listen<BrowserResources>("browser-resources", (e) => cb(e.payload)),

  // Trusted browser-tabs plugin GTK shortcut; no remote page invokes Tauri IPC.
  onChildShellShortcut: (cb: (event: { id: string; action: string }) => void) =>
    listen<{ id: string; action: string }>("browser-tabs://shell-shortcut", (e) => cb(e.payload)),

  // 订阅成果保存成功事件（浏览器子 webview 中保存后自动刷新列表）
  onArtifactCollected: (cb: () => void) =>
    listen("artifact-collected", () => cb()),

  auditLog: () => invoke<AuditEntry[]>("audit_log"),

  // 产出端：读取/编辑/删除/目录树
  readArtifact: (id: string) => invoke<Artifact>("read_artifact", { id }),

  updateArtifact: (p: { id: string; title: string; text: string; tags: string[] }) =>
    invoke<Artifact>("update_artifact", p),

  deleteArtifact: (id: string) => invoke("delete_artifact", { id }),

  browseWorkspace: () => invoke<WorkspaceTree>("browse_workspace"),

  // M2-1 图片领域与持久化（画廊/灯箱/缩放属 M2-2，本卡不实现）
  saveImage: (p: {
    artifactId: string;
    data: number[];
    mime: string;
    sourceUrl?: string | null;
    caption?: string | null;
  }) => invoke<ImageRef>("save_image", p),

  listArtifactImages: (artifactId: string) =>
    invoke<ImageRef[]>("list_artifact_images", { artifactId }),

  // M2-2.b 预览通道：只回目录基准（不含任何图片相对路径），
  // 前端用它 + ImageRef.rel_path 拼绝对路径后交给 convertFileSrc 转 asset://。
  workspaceImagesDir: () => invoke<string>("workspace_images_dir"),

  // M2-3 脚本领域与持久化（**无执行能力**，run_script 归 M2-4）
  scriptList: () => invoke<ScriptMeta[]>("script_list"),

  scriptAdd: (p: {
    name: string;
    category: string;
    interpreter: ScriptInterpreter;
    body: string;
    params: ScriptParam[];
    description?: string | null;
    timeoutSecs?: number | null;
  }) => invoke<ScriptMeta>("script_add", p),

  scriptUpdate: (p: {
    id: string;
    name: string;
    category: string;
    description?: string | null;
    params: ScriptParam[];
    timeoutSecs?: number | null;
    enabled?: boolean | null;
    body?: string | null;
  }) => invoke<ScriptMeta>("script_update", p),

  scriptRemove: (id: string) => invoke("script_remove", { id }),

  // M2-4.c 脚本执行命令层：输出流/运行记录落盘归 M2-4.d
  runScript: (id: string, values: Record<string, string>) =>
    invoke<RunSnapshot>("run_script", { id, values }),

  cancelScript: (runId: string) => invoke("cancel_script", { runId }),

  scriptStatus: (runId: string) =>
    invoke<RunSnapshot>("script_status", { runId }),

  // M2-5.c 运行历史：读 script-runs.json 全量或按 script_id 过滤
  scriptRunsList: (scriptId?: string) =>
    invoke<ScriptRunRecord[]>("script_runs_list", { scriptId: scriptId ?? null }),

  // M2-6.b 命令片段持久化与 CRUD（不接执行；run_command 归 M2-6.c）
  snippetList: () => invoke<CommandSnippet[]>("snippet_list"),

  snippetAdd: (p: {
    name: string;
    category: string;
    interpreter: ScriptInterpreter;
    argv: string[];
    params: ScriptParam[];
    description?: string | null;
    dangerous?: boolean | null;
    // M2-6-fix1（复核 F-1）：新建态同样传 enabled，否则用户在新建表单取消
    // 「启用」勾选会被后端硬编码的 true 静默覆盖。
    enabled?: boolean | null;
    timeoutSecs?: number | null;
  }) => invoke<CommandSnippet>("snippet_add", p),

  snippetUpdate: (p: {
    id: string;
    name: string;
    category: string;
    interpreter: ScriptInterpreter;
    argv: string[];
    params: ScriptParam[];
    description?: string | null;
    dangerous?: boolean | null;
    enabled?: boolean | null;
    timeoutSecs?: number | null;
  }) => invoke<CommandSnippet>("snippet_update", p),

  nativeIssueIntent: (scope: string) => invoke<string>("issue_intent", { scope }),

  // BFC readback is a short-lived, user-started DOM capture. The remote tab
  // can submit only the ticket-bound rendered evidence; final local import is
  // main-window-only and targets the fixed loopback BFC service.
  bfcReadbackBegin: (tabId: string) =>
    invoke<BfcReadbackTicket>("bfc_readback_begin", { tabId }),
  bfcReadbackStatus: (ticket: string) =>
    invoke<BfcReadbackStatus>("bfc_readback_status", { ticket }),
  bfcReadbackCancel: (ticket: string) =>
    invoke<void>("bfc_readback_cancel", { ticket }),
  bfcReadbackFinish: (ticket: string) =>
    invoke<BfcImportResult>("bfc_readback_finish", { ticket }),
  bfcServiceStatus: () => invoke<BfcServiceStatus>("bfc_service_status"),
  bfcServiceStart: () => invoke<BfcServiceLaunch>("bfc_service_start"),
  bfcServiceStop: () => invoke<boolean>("bfc_service_stop"),
  snippetRemove: (id: string, intent: string) => invoke("snippet_remove", { id, intent }),

  // M2-6.c 命令片段执行：复用脚本执行态事件和运行历史。
  runCommand: (id: string, values: Record<string, string>, expectedRevision: string) =>
    invoke<RunSnapshot>("run_command", { id, values, expectedRevision }),

  // ====== M4-8 定时任务（命令名沿用 A1 冻结的 5 条，A6 契约 §6 定义 DTO）======
  // 后端实现归 A7（M4-6.b）；前端只在 TASK_COMMANDS_AVAILABLE 为 true 时调用。
  taskList: () => invoke<TaskDef[] | { tasks: TaskDef[]; runs: TaskRunRecord[] | null; history_error?: string | null; active_runs?: ActiveTaskRun[] }>("task_list"),

  // M4-8 `task_add`：后端是**平铺命名参数**（非 TaskDef 结构体），且 Tauri 默认把参数名
  // 从 snake_case 转成 camelCase，故多词键必须是 camelCase（targetId / catchUpLimit …）。
  // 载荷由 `utils/taskUi.ts::serializeTaskAddArgs` 生成，整包传出、不做字段解构。
  taskAdd: (p: TaskAddArgs) => invoke<TaskDef>("task_add", p),

  // M4-8 `task_update`：后端参数为单个 `task: TaskDef` 结构体（serde snake_case），
  // 必须包成 `{ task: p }`；多词键随 TaskDef 的 snake_case 落在此结构体内。
  taskUpdate: (p: TaskDef) => invoke<TaskDef>("task_update", { task: p }),

  taskRemove: (id: string) => invoke<boolean>("task_remove", { id }),

  taskRunNow: (id: string) => invoke<RunSnapshot>("task_run_now", { id }),
  taskNotificationConfig: (local?:boolean,crossDevice?:boolean,confirmed=false) =>
    invoke<{local:boolean;cross_device:boolean;topic:string|null;receipts:Array<{run_id:string;status:string;at:string;local:string;cross_device:string}>}>("task_notification_config",{local:local??null,crossDevice:crossDevice??null,confirmed}),
  taskReconcileUnknown: (taskId:string,runId:string,outcome:"applied"|"not_applied",confirmedEnded:boolean) =>
    invoke<boolean>("task_reconcile_unknown",{taskId,runId,outcome,confirmedEnded}),

  // ====== M4-4 数据库面板（命令名沿用 A1 冻结的 3 条：db_connect / db_query / db_disconnect）======
  // 后端实现归 A4（M4-2.s / M4-3）；前端封装归 A5（M4-4）。A4 检查点 A4-M4-2s-database-safety
  // 已明确「前端 wiring 归 A5」，故本文件新增 db_* 封装属 A5 授权范围。
  // 嵌套结构（DbConnectionConfig / DbQueryResult）一律 snake_case（Tauri 仅转换顶层 camelCase）。
  dbConnect: (cfg: DbConnectionConfig, password: string) =>
    invoke<DbConnectResult>("db_connect", { cfg, password: password || null }),

  dbQuery: (p: { conn_id: string; sql: string; timeout_secs?: number | null; confirm_write: boolean; query_id?: string }) =>
    invoke<DbQueryResult>("db_query", { connId: p.conn_id, sql: p.sql, timeoutSecs: p.timeout_secs ?? null, confirmWrite: p.confirm_write, queryId: p.query_id ?? null }),

  // 后端 db_disconnect 返回 Result<(), String>，Tauri 序列化为 null。
  dbDisconnect: (conn_id: string) => invoke<null>("db_disconnect", { connId: conn_id }),
  dbListConnections: () => invoke<DbConnectionConfig[]>("db_list_connections"),
  dbImportProfiles: (candidates: {name:string;kind:"mysql"|"sqlite";host:string|null;port:number|null;database:string;username:string|null}[]) =>
    invoke<{imported:number;duplicates:number}>("db_import_profiles", { candidates }),
  dbCancel: (queryId: string) => invoke<boolean>("db_cancel", { queryId }),
  vaultOpen: (path: string) => invoke<{ root: string; notes: { path: string; text: string }[]; skipped: number; truncated: boolean; resources?: {path:string;kind:'image'|'canvas'|'attachment';size:number}[];resources_truncated?:boolean;revision?:string|null }>("vault_open", { path }),
  vaultSaveNote: (root: string, relativePath: string, expectedText: string, content: string) =>
    invoke<void>("vault_save_note", { root, relativePath, expectedText, content }),
  vaultReadResource:(root:string,relativePath:string)=>invoke<{kind:"image"|"canvas";content:string}>("vault_read_resource",{root,relativePath}),
  vaultRenameNote:(root:string,source:string,newName:string,expectedRevision:string,edits:{path:string;expected_text:string;content:string}[])=>invoke<{renamed:boolean;applied:string[];failed_path:string|null;error:string|null}>("vault_rename_note",{root,source,newName,expectedRevision,edits}),
  gridReplySources: (count: number) => invoke<{ sources: (GridReplySource | null)[] }>("grid_read_replies", { index: 0, captureCount: count }),
  gridReadReplies: (index: number, expectedSource?: GridReplySource) => invoke<{ provider?: string; replies: string[]; error?: string; truncated?: boolean }>("grid_read_replies", { index, expectedSource }),
  archiveReplies: (path: string, items: { label: string; markdown: string }[], tags: string[]) => invoke<{ label: string; path?: string; error?: string }[]>("archive_replies", { path, items, tags }),
  gitLog: (repoId: string) => invoke<{ oid: string; parents: string[]; summary: string; author: string; time: number }[]>("git_log", { repoId }),
  gitCommitDiff: (repoId: string, oid: string) => invoke<string>("git_commit_diff", { repoId, oid }),
  // Read-only file-manager Git inspection, on the ORIGINAL local repository.
  // Never uses a managed clone nor exposes local write operations.
  gitLocalContext: (path: string) =>
    invoke<{root:string; relative_path:string; is_dir:boolean; branch:string}>("git_local_context", {path}),
  gitLocalLog: (path: string, offset = 0, limit = 40) =>
    invoke<{commits:{oid:string;parents:string[];summary:string;author:string;time:number}[];has_more:boolean;scan_limited:boolean}>("git_local_log",{path,offset,limit}),
  gitLocalDiff: (path: string) =>
    invoke<{patch:string;truncated:boolean}>("git_local_diff",{path}),
  gitLocalCommitDiff: (path: string, oid: string) =>
    invoke<{patch:string;truncated:boolean}>("git_local_commit_diff",{path,oid}),

  // Authorized, read-only access to the user's actual local .git (no clone).
  gitLocalHistory: (path: string, page: number) =>
    invoke<{
      repository_root: string; relative_path: string; branch: string;
      entries: { oid: string; parents: string[]; summary: string; author: string; time: number }[];
      has_more: boolean; scan_limited: boolean;
    }>("git_local_history", { path, page }),
  gitLocalHistoryDiff: (path: string, oid: string) =>
    invoke<string>("git_local_history_diff", { path, oid }),

  // Explicitly user-authorized local Git worktrees (never a managed clone).
  // Mutations ALWAYS need a server-side preview ticket followed by confirm.
  gitLocalInspect: (path: string) => invoke<{
    root: string; scope: string; branch: string; head: string | null;
    files: {path: string;status: string;staged: boolean;conflicted: boolean}[];
    local_branches: string[]; has_conflicts: boolean; truncated: boolean;
  }>("git_local_inspect", {path}),
  gitLocalWriteRequest: (path: string, action: string, opts: {
    message?: string; branch?: string; resolved?: string; pr?: number;
  } = {}) => invoke<{
    job_id: string; action: string; scope: string; summary: string;
    dangerous: boolean; expires_in_seconds: number;
  }>("git_local_write_request", {path, action, ...opts}),
  gitLocalWriteConfirm: (jobId: string, confirmedDangerous: boolean) =>
    invoke<string>("git_local_write_confirm", {jobId, confirmedDangerous}),
  gitLocalConflict: (path: string) => invoke<{
    path: string; ancestor: string; ours: string; theirs: string;
  }>("git_local_conflict", {path}),
  gitLocalBlame: (path: string) => invoke<{
    path: string; hunks: {start: number;lines: number;commit: string;author: string}[];
    truncated: boolean;
  }>("git_local_blame", {path}),
  gitLocalFollow: (path: string) => invoke<{
    entries: {oid: string;summary: string;author: string;time: number;
      file_at_commit: string;renamed_from: string | null}[];
    scan_limited: boolean;
  }>("git_local_follow", {path}),
  gitLocalGithub: (path: string) => invoke<{
    repository: string;
    prs: {number: number;title: string;url: string;headRefName: string;
      baseRefName: string;reviewDecision: string;mergeStateStatus: string;
      statusCheckRollup: {status?: string;conclusion?: string}[]}[];
    runs: {databaseId: number;displayTitle: string;workflowName: string;
      status: string;conclusion: string;url: string;headSha: string}[];
  }>("git_local_github", {path}),

  // 说明：A6 §6 / F-A6-7 明确**没有** task_history / task_cancel 两条命令——
  // 历史由 task_list 附带返回，取消复用既有 cancel_script(run_id)。
  // 因此本文件不登记任何 A1/A6 之外的命令名。

  // ====== M5-6 Agent/Skill 面板（命令名沿用 A5 M5-4/5 冻结的 skill_*/agent_*；A6 前端封装）======
  // 后端实现归 A5（M5-4/5）；前端只在 AGENT_SKILL_COMMANDS_AVAILABLE 为 true 时调用。
  // W5 当前后端命令尚未落地（A5 W4 仅 domain + policy），故该标志为 false，
  // useAgentStore 在调用前一律拦截（零 invoke）。以下封装是「契约占位」，命令落地后组件无需改动。
  skillList: () => invoke<SkillDef[]>("skill_list"),

  agentList: () => invoke<AgentDef[]>("agent_list"),

  // ====== M5-W7（A5）Agent/Skill 只读桥：parse/validate/permission_preview ======
  // 与 W7 后端命令一一对应；仅解析/校验/预览，无执行/安装/联网/写持久化。
  agentParse: (text: string) => invoke<AgentDef>("agent_parse", { text }),
  aiService: (request: Record<string, unknown>) => invoke<any>("ai_service", { request }),
  codingService: (request: Record<string, unknown>, onEvent?: Channel<any>) => {
    // Tauri Channels implement CommandArg directly, not serde-optional command arguments.
    // Existing non-streaming callers get a discard-only channel.
    const channel = onEvent ?? new Channel<any>();
    if (!onEvent) channel.onmessage = () => {};
    return invoke<any>("coding_service", { request, onEvent: channel });
  },
  agentLocalChat: (model: string, message: string, system = "") =>
    invoke<{provider:string; model:string;content:string}>("agent_local_chat", {request:{model,message,system}}),
  agentValidate: (text: string) => invoke<ValidationReport>("agent_validate", { text }),
  agentPermissionPreview: (text: string) =>
    invoke<PermissionPreview>("agent_permission_preview", { text }),
  skillParse: (text: string) => invoke<SkillDef>("skill_parse", { text }),
  skillValidate: (text: string) => invoke<ValidationReport>("skill_validate", { text }),
  skillPermissionPreview: (text: string) =>
    invoke<PermissionPreview>("skill_permission_preview", { text }),

  // 安装：返回 { request_id } 时进入二段式闸门（UI 弹 PermissionPreviewModal）。
  skillInstall: (id: string) =>
    invoke<{ request_id?: string }>("skill_install", { id }),

  agentInstall: (id: string) =>
    invoke<{ request_id?: string }>("agent_install", { id }),

  // 二段式闸门确认（install_skill / install_agent 共用 confirm 语义）。
  confirmSkill: (requestId: string, decision: "approve" | "deny") =>
    invoke("confirm_skill_install", { requestId, decision }),

  confirmAgent: (requestId: string, decision: "approve" | "deny") =>
    invoke("confirm_agent_install", { requestId, decision }),

  // 运行 Skill（经后端 script_runner，不另起执行路径）。
  skillRun: (id: string, inputs: Record<string, unknown>) =>
    invoke<{ run_id: string }>("skill_run", { id, inputs }),

  // 对话（流式经 agent://<id>/stream + done/error/canceled 事件）。
  agentChat: (agentId: string, prompt: string, sessionId: string) =>
    invoke("agent_chat", { agentId, prompt, sessionId }),

  agentRunCancel: (runId: string) => invoke("agent_chat_cancel", { runId }),

  // ====== M5-W12 图谱 live-query（A7 后端只读命令 + A8 前端消费）======
  // graphQuery：现在接受入参 + AbortSignal（与 A7 §5 cancellation 对齐）。
  //   - 旧占位 `(req: GraphQueryRequest, signal?: AbortSignal) => invoke<GraphQueryResult>(...)`。
  //   - 守卫：GRAPH_COMMANDS_AVAILABLE=false 时 reject 一个稳定码错误（不 invoke）。
  //   - 返回 GraphQueryResult（删 props，K7 双闸），含 truncated/applied 信号。
  // graphNodeGet：单节点查询（按 id）；id 校验在 A7 后端走 validate_id_public（Skill/Agent 64-hex）。
  // graphStats：容量概览（计数 + 容量 + 90% 黄牌 approaching_*_capacity）。
  //   - 三者共享 makeGraphCommandDisabledError（稳定码 GRAPH_UNKNOWN_ERROR + 静态文案，零 secret）。
  graphQuery: (req: GraphQueryRequest, signal?: AbortSignal) =>
    GRAPH_COMMANDS_AVAILABLE
      ? invoke<GraphQueryResult>("graph_query", { ...req }, signal ? { signal } : {})
      : Promise.reject<GraphQueryResult>(makeGraphCommandDisabledError("graph_query")),
  graphNodeGet: (id: string) =>
    GRAPH_COMMANDS_AVAILABLE
      ? invoke<GraphNodeView | null>("graph_node_get", { id })
      : Promise.reject<GraphNodeView | null>(makeGraphCommandDisabledError("graph_node_get")),
  graphImportJson: (text: string) => invoke<{ node_count: number; edge_count: number; first_id: string | null }>("graph_import_json", { text }),
  graphRebuildDocuments: () => invoke<{ node_count: number; edge_count: number; first_id: string | null }>("graph_rebuild_documents"),
  graphSyncVault: (root: string) => invoke<{node_count:number;edge_count:number;first_id:string|null}>("graph_sync_vault", {root}),
  graphStats: () =>
    GRAPH_COMMANDS_AVAILABLE
      ? invoke<GraphStats>("graph_stats")
      : Promise.reject<GraphStats>(makeGraphCommandDisabledError("graph_stats")),

  // 运行历史（读 skill-runs.json / agent-runs.json，各自 500 上限 FIFO）。
  skillRunsList: (id: string) => invoke<SkillRunRecord[]>("skill_runs_list", { id }),
  agentRunsList: (id: string) => invoke<AgentRunRecord[]>("agent_runs_list", { id }),

  // 订阅脚本输出流（payload 为 ScriptOutputEvent；前端用 rAF 合并，避免高频打满渲染）
  onScriptOutput: (cb: (e: ScriptOutputEvent) => void) =>
    listen<ScriptOutputEvent>("script-output", (e) => cb(e.payload)),

  // 订阅脚本运行结束事件（payload 为 ScriptFinishedEvent，含最终 RunSnapshot）
  onScriptFinished: (cb: (e: ScriptFinishedEvent) => void) =>
    listen<ScriptFinishedEvent>("script-finished", (e) => cb(e.payload)),

  // M1-2 收藏领域
  bookmarkAdd: (p: { url: string; title: string; category: string }) =>
    invoke<Bookmark>("add_bookmark", p),
  bookmarkList: () => invoke<Bookmark[]>("list_bookmarks"),
  bookmarkRemove: (id: string) => invoke("remove_bookmark", { id }),
  importBrowserCredentials: (rows: { url: string; username: string; password: string }[]) =>
    invoke<number>("import_browser_credentials", { rows }),
  // 已导入账号列表（只读）：只返回 url / username / has_password，后端绝不返回密码
  listBrowserCredentials: () => invoke<BrowserCredentialItem[]>("list_browser_credentials"),
  // 用户主动触发的一次性填充：只传不透明句柄 + 页签 id，密码不出 Rust，
  // 返回值只是非敏感状态码（AutofillResult）
  fillBrowserCredential: (credentialId: string, tabId: string) =>
    invoke<AutofillResult>("fill_browser_credential", {
      credentialId,
      tabId,
    }),

  // 本地文件浏览器
  listDir: (path: string) => invoke<DirEntry[]>("list_dir", { path }),

  readFile: (path: string) => invoke<string>("read_file", { path }),

  readImageDataUrl: (path: string) => invoke<string>("read_image_data_url", { path }),

  writeFile: (path: string, content: string) => invoke("write_file", { path, content }),

  writeFileCas: (path: string, expectedContent: string, content: string) =>
    invoke<void>("write_file_cas", { path, expectedContent, content }),
  editorDraftSave: (path: string, sessionId: string, baseline: string, content: string) =>
    invoke<void>("editor_draft_save", { path, sessionId, baseline, content }),
  editorDraftList: (path: string) => invoke<Array<{session_id: string; path: string; baseline: string; content: string; updated_at_ms: number}>>("editor_draft_list", { path }),
  editorDraftClear: (path: string, sessionId: string) => invoke<void>("editor_draft_clear", { path, sessionId }),
  editorDraftCatalog: (cursor?: string) => invoke<{
    items: Array<{recovery_id: string; revision?: string; path: string; session_id: string; updated_at_ms: number; error?: string}>;
    next_cursor: string | null;
  }>("editor_draft_catalog", { cursor: cursor ?? null }),
  editorDraftRead: (recoveryId: string, fork = false) => invoke<{
    recovery_id: string; revision: string; path: string; session_id: string;
    baseline: string; content: string; updated_at_ms: number;
  }>("editor_draft_read", { recoveryId, fork }),
  editorDraftUpdateRecovered: (recoveryId: string, revision: string, content: string) =>
    invoke<{revision: string}>("editor_draft_update_recovered", { recoveryId, revision, content }),
  editorDraftRemove: (recoveryId: string, revision: string) =>
    invoke<void>("editor_draft_remove", { recoveryId, revision }),
  editorDraftSaveAs: (recoveryId: string, targetPath: string, content: string) =>
    invoke<{path: string; content: string}>("editor_draft_save_as", { recoveryId, targetPath, content }),

  wechatAccountSave: (appId: string, appSecret: string) =>
    invoke<string>("wechat_account_save", { appId, appSecret }),
  wechatAccountStatus: () => invoke<string>("wechat_account_status"),
  wechatDraftPermissionCheck: () => invoke<{ draft_count: number | null; draft_read_access: boolean }>("wechat_draft_permission_check"),
  wechatUploadBodyImage: (path: string) => invoke<{ url: string }>("wechat_upload_body_image", { path }),
  wechatUploadCover: (path: string) => invoke<{ media_id: string }>("wechat_upload_cover", { path }),
  wechatCreateDraft: (title: string, author: string, digest: string, contentHtml: string, coverMediaId: string) =>
    invoke<{ media_id: string; verified: boolean; status: string }>("wechat_create_draft", { title, author, digest, contentHtml, coverMediaId }),
  wechatGetDraftStatus: (mediaId: string) => invoke<{ media_id: string; verified: boolean }>("wechat_get_draft_status", { mediaId }),
  wechatWorkingDraftLoad: () => invoke<WechatWorkingDraft | null>("wechat_working_draft_load"),
  wechatWorkingDraftSave: (draft: WechatWorkingDraft) => invoke<number>("wechat_working_draft_save", { draft }),
  wechatWorkingDraftClear: () => invoke<void>("wechat_working_draft_clear"),

  getStartDirs: () => invoke<DirEntry[]>("get_start_dirs"),

  // 用系统文件管理器定位到成果所在目录
  revealArtifact: (id: string) => invoke("reveal_artifact", { id }),

  // 用系统文件管理器打开指定路径（文件树右键"资源管理器打开"）
  revealPath: (path: string) => invoke("reveal_path", { path }),

  // 跨目录移动文件/目录（文件树拖拽移动）
  movePath: (src: string, dstDir: string) =>
    invoke("move_path", { src, dstDir }),
  copyFilePath: (src: string, dstDir: string) =>
    invoke<void>("copy_path", { src, dstDir }),
  fileClipboardRead: () => invoke<DirEntry[]>("file_clipboard_read"),
  fileClipboardWrite: (paths: string[]) => invoke<void>("file_clipboard_write", { paths }),
  projectBuild: (path: string, action: "history" | "start", command: string | null = null, confirmed = false) =>
    invoke<{project_id:string;active:RunSnapshot|null;history:ScriptRunRecord[];started:RunSnapshot|null}>("project_build", { path, action, command, confirmed }),
  fileProperties: (path: string, includeDirectoryStats = false) =>
    invoke<{
      is_dir: boolean; size: number | null; modified_ms: number | null; created_ms: number | null;
      readonly: boolean; unix_mode: number | null; windows_attributes: number | null;
      directory_stats: {files:number; directories:number; bytes:number} | null;
      directory_stats_error: string | null;
    }>("file_properties", { path, includeDirectoryStats }),

  // 用系统默认浏览器打开成果来源 URL
  openSource: (url: string) => invoke("open_source", { url }),

  // ====== 文件管理：新建 / 删除 / 重命名 ======
  createFile: (path: string, content?: string) =>
    invoke("create_file", { path, content: content ?? null }),

  createDir: (path: string) => invoke("create_dir", { path }),

  deletePath: (path: string) => invoke("delete_path", { path }),

  renamePath: (path: string, newName: string) =>
    invoke("rename_path", { path, newName }),

  // ====== 剪贴板 ======
  clipboardRead: () => invoke<string>("clipboard_read"),

  clipboardWrite: (text: string) => invoke("clipboard_write", { text }),

  // ====== 宫格浏览器 ======
  // 返回实际创建的格数：内存预算守卫在可用内存不足时会自动降级（保底 2）
  // urls：每格首导航 URL（长度 ≥ n），由后端 create_grid 直接用于创建子 webview，
  // 避免"先占位再二次导航"的双导航；未配置的格子传 "about:blank"。
  createGrid: (n: number, urls: string[]) =>
    invoke<number>("create_grid", { n, urls }),

  closeGrid: () => invoke("close_grid"),

  gridOpen: (index: number, url: string) =>
    invoke("grid_open", { index, url }),

  gridPosition: (
    index: number,
    p: { x: number; y: number; width: number; height: number }
  ) => invoke("grid_position", { index, ...p }),

  // 宫格缩放单独管理（与定位解耦，避免每次定位都重复 zoom 卡顿）
  gridSetZoom: (index: number, zoom: number) =>
    invoke("grid_set_zoom", { index, zoom }),

  gridCloseOne: (index: number) => invoke("grid_close_one", { index }),

  // 强制隐藏所有子 webview（页签+宫格），切到非浏览器视图时调用。
  // 后端用无去重的 hide_bounds，避免 grid_position 的 50ms 去重把隐藏请求丢弃。
  hideAllWebviews: () => invoke("hide_all_webviews"),

  // 隐藏单个子 webview（无去重），宫格显示时移出激活页签用
  hideWebview: (id: string) => invoke("hide_webview", { id }),

  // 前端链路追踪：把关键步骤打到后端终端，定位"请求在哪一步丢失"（fire-and-forget）
  debugLog: (msg: string) => {
    invoke("debug_log", { msg }).catch(() => {});
  },

  // ====== 系统应用 ======
  listApps: () => invoke<AppEntry[]>("list_apps"),

  launchApp: (exec: string) => invoke("launch_app", { exec }),

  // ====== 浏览器页签 ======
  tabNew: (url: string) => ownedTabMutation<TabInfo>({ kind: "new", url }),

  tabClose: (id: string) => ownedTabMutation<void>({ kind: "close", id }),

  inspectRendererRecovery: (id: string) => tabReceiptCall({phase:"inspect_renderer",id}, true),
  inspectDownloadInventory: () => tabReceiptCall({phase:"inspect_downloads"}, true),
  sampleDownload: (row: DownloadOwnerObservation) =>
    tabReceiptCall({phase:"sample_download",id:row.id,pid:row.pid,spawn_epoch:row.spawn_epoch}, true),
  downloadTasks: (target:DownloadTaskTarget, control?:{transfer_id:string;operation:DownloadOperation}, remember=false) =>
    tabReceiptCall({phase:"download_tasks",id:target.id,pid:target.pid??null,spawn_epoch:target.spawn_epoch??null,
      remember,...(control?{...control,confirmed:true}:{})},true),
  inspectDownloadHistory: () => tabReceiptCall({phase:"inspect_download_history"},true),
  clearDownloadHistory: () => tabReceiptCall({phase:"clear_download_history",confirmed:true},true),
  openDownloadHistory: (receipt_id:string,operation:"open_file"|"open_folder") => tabReceiptCall({phase:"open_download_history",receipt_id,operation,confirmed:true},true),
  retireRenderer: (target: RendererRecoveryTarget) =>
    ownedTabMutation<void>({kind:"retire_renderer",...target,confirmed:true}),
  parkRenderer: (target: RendererParkTarget, url: string) =>
    ownedTabMutation<void>({kind:"park_renderer",...target,url,confirmed:true}),
  reopenRenderer: (target: RendererReopenTarget, url: string) =>
    ownedTabMutation<TabInfo>({kind:"reopen_renderer",...target,url,confirmed:true}),

  // 激活页签：后端隐藏其它页签的子 webview 并恢复目标页签显示
  tabActivate: (id: string) => ownedTabMutation<void>({ kind: "activate", id }),

  tabOpen: (id: string, url: string) => ownedTabMutation<void>({ kind: "open", id, url }),

  tabPosition: (
    id: string,
    p: { x: number; y: number; width: number; height: number }
  ) => invoke("tab_position", { id, ...p }),

  tabList: () => invoke<TabInfo[]>("tab_list"),

  inspectTabMutation: () => { ensureTabReceiptListener(); return tabReceiptCall({ phase: "inspect" }, true); },
  fenceTabMutation: (epoch: string, sequence: string) => tabReceiptCall({ phase: "fence", epoch, sequence }, true),
  cancelTabMutation: (ticket: string) => tabReceiptCall({ phase: "cancel", ticket }, true),
  acknowledgeTabMutation: (ticket: string) => tabReceiptCall({ phase: "ack", ticket }, true),
  requestTabDomainRecovery: (epoch: string, sequence: string, ticket: string | null, scope: "renderer" | "application" = "application") =>
    tabReceiptCall({ phase: "recover_domain", epoch, sequence, ticket, scope, confirmed: true }, true),
  // Read-only recovery lane with independent bounded transport.
  reconcileTabList: () => boundedReceiptControl<TabInfo[]>("reconcile-list", "tab-list", () => invoke<TabInfo[]>("tab_list"), true, true),

  tabSetTitle: (id: string, title: string) =>
    invoke("tab_set_title", { id, title }),

  tabGoBack: (id: string) => ownedTabMutation<void>({ kind: "back", id }),

  tabGoForward: (id: string) => ownedTabMutation<void>({ kind: "forward", id }),

  tabReload: (id: string) => ownedTabMutation<void>({ kind: "reload", id }),

  // 在指定子 webview 中执行 JavaScript（用于 AI 模式向宫格注入问题）
  evalInTab: (id: string, js: string) => invoke<string>("eval_in_tab", { id, js }),

  // Native full-document PNG capture, returns the saved local path (not image bytes).
  captureFullPage: (id: string) => ownedCapture(id),
  captureIndependentAddress: (id: string, expectedUrl: string) => ownedCapture(id,expectedUrl),
  captureInteractiveAddress: (id: string, expectedUrl: string) => ownedCapture(id,expectedUrl,true),
  captureInteractiveNow: (epoch:string,sequence:string,ticket:string) =>
    captureControl({phase:"capture_now",epoch,sequence,ticket,confirmed:true},true),
  inspectCapture: () => captureControl({phase:"inspect"},true),
  fenceCapture: (epoch: string, sequence: string) => captureControl({phase:"fence",epoch,sequence},true),
  cancelCapture: (ticket: string) => captureControl({phase:"cancel",ticket},true),
  acknowledgeCapture: (ticket: string) => captureControl({phase:"ack",ticket},true),
  requestCaptureDomainRecovery: (epoch:string,sequence:string,ticket:string,scope:"renderer"|"application") =>
    captureControl({phase:"recover_domain",epoch,sequence,ticket,scope,confirmed:true},true),

  // 页签休眠开关（默认关；开启后非激活超 10 分钟的页签销毁 webview 仅留 URL，激活时重建）
  setTabHibernation: (enabled: boolean) =>
    invoke("set_tab_hibernation", { enabled }),

  // 资源占用统计（主进程树 + 每宫格子进程树 RSS）
  resourceStats: () => invoke<ResourceStats>("resource_stats"),

  // 订阅页签标题更新事件（后端在页面加载完成后回传真实标题）
  onTabTitle: (cb: (t: TabInfo) => void) =>
    listen<TabInfo>("tab-title", (e) => cb(e.payload)),

  // 子 webview 里的 target="_blank" / window.open 被 Rust 拦截后，
  // 通过此事件通知前端代开新页签（避免在事件回调里直接创建窗口死锁）。
  onNewTabRequest: (cb: (u: { url: string }) => void) =>
    listen<{ url: string }>("new-tab-request", (e) => cb(e.payload)),

  // 子 webview 内导航完成（点链接/前进/后退/刷新后）同步地址栏与页签 URL。
  onTabNavigated: (cb: (d: { id: string; url: string; seq?: number }) => void) =>
    listen<{ id: string; url: string; seq?: number }>("tab-navigated", (e) => cb(e.payload)),

  // tab-N 主进程 WebView 恢复状态（有限预算；失败/耗尽可被前端提示和日志观测）。
  onTabRecovery: (cb: (d: TabRecoveryEvent) => void) =>
    listen<TabRecoveryEvent>("tab-recovery", (e) => cb(e.payload)),
  onTabViewportUnconfirmed: (cb: (d: {id:string}) => void) =>
    listen<{id:string}>("tab-viewport-restore-unconfirmed", (e) => cb(e.payload)),
  // Only the native supervisor produces this advisory process-exit event.
  onIsolatedRendererExited: (cb: (event: { id: string; exit_code: number }) => void) =>
    listen<{ id: string; exit_code: number }>("isolated-tab-renderer-exited", (e) => cb(e.payload)),
  // Advisory recovery invalidation shared by screenshot and tab mutation owners.
  onIsolatedRendererRecoveryChanged: (cb: (event: { id: string }) => void) =>
    listen<{ id: string }>("isolated-tab-renderer-recovery-changed", (e) => cb(e.payload)),
  onIsolatedDownload: (cb: (event: RendererDownloadEvent) => void) =>
    listen<unknown>("isolated-renderer-download", (e) => {
      if (isRendererDownloadEvent(e.payload)) cb(e.payload);
    }),

  // ====== M1-4 默认浏览器接入（外部打开 URL 路由） ======
  // 拉取并清空后端 pending 队列（冷启动 argv / 单实例转发 / RunEvent::Opened
  // 统一进队；拉取即清空，天然去重）。
  takePendingOpenUrls: () => invoke<string[]>("take_pending_open_urls"),
  // 后端在就绪后收到新外部 URL 时发的轻提示（URL 本体须用 takePendingOpenUrls 拉取）
  onOpenUrlPending: (cb: () => void) =>
    listen("app://open-url-pending", () => cb()),
  // 非 http/https 的外部打开请求被后端拒绝（安全策略）——前端据此 toast
  onOpenUrlRejected: (cb: (u: { url: string }) => void) =>
    listen<{ url: string }>("app://open-url-rejected", (e) => cb(e.payload)),
  // 查询当前系统默认浏览器（xdg-settings get）
  getDefaultBrowser: () => invoke<string>("get_default_browser"),
  // 把本应用设为系统默认浏览器。硬约束：只能由设置页按钮经用户显式确认后调用
  setDefaultBrowser: (intent: string) => invoke<string>("set_default_browser", {intent}),

  // ====== 真实 PTY 终端（M3.a：输出走每终端独立 Channel 单播）======
  // Tauri v2 的 Channel 只能从 `@tauri-apps/api/core` 子路径导入（非顶层）。
  createTermChannel: (
    cb: (msg: TermMessage) => void
  ): Channel<TermMessage> => {
    const ch = new Channel<TermMessage>();
    ch.onmessage = (msg) => cb(msg);
    return ch;
  },

  // 注意：invoke 的 key 必须与 Rust 命令参数名一致（snake_case = "channel"），
  // 否则 Tauri 反射不到参数。Channel 由 Tauri 序列化为 IPC 句柄自动传参。
  // probe 字段：后端按 MVP_TERMINAL_PROBE=1 注入，前端据此启用终端对账打点
  termSpawnChannel: (channel: Channel<TermMessage>, cwd?: string) =>
    invoke<{ id: string; probe?: boolean; cwd_applied?: boolean }>("term_spawn_channel", { channel, cwd }),

  termWrite: (id: string, data: string) => invoke("term_write", { id, data }),

  termResize: (id: string, cols: number, rows: number) =>
    invoke("term_resize", { id, cols, rows }),

  termKill: (id: string) => invoke("term_kill", { id }),

  // 订阅终端输出流
  onTermData: (cb: (d: { id: string; data: string }) => void) =>
    listen<{ id: string; data: string }>("term-data", (e) => cb(e.payload)),

  // ====== M1-8 资源瀑布（请求拦截与瀑布） ======
  // 所有数据均已由后端脱敏（敏感查询参数值为 ***），不含任何 headers/body。
  // 查询某 tab 的资源瀑布记录（含容量驱逐计数）
  listTabResources: (tabId: string) =>
    invoke<TabResourceList>("list_tab_resources", { tabId }),

  // 清空某 tab 的资源瀑布记录（后端写审计，仅 tab_id + 计数，不含 URL）
  clearTabResources: (tabId: string) =>
    invoke("clear_tab_resources", { tabId }),

  // 查询资源采集设置（开关 + 容量上限）
  getResourceCaptureSettings: () =>
    invoke<ResourceCaptureSettings>("get_resource_capture_settings"),

  // 设置采集开关与每 tab 容量（会话内生效，不持久化）
  setResourceCaptureSettings: (enabled: boolean, maxPerTab?: number) =>
    invoke<ResourceCaptureSettings>("set_resource_capture_settings", {
      enabled,
      maxPerTab: maxPerTab ?? null,
    }),

  // 订阅资源事件（payload 为脱敏后的 ResourceReceived DTO）
  onResourceReceived: (cb: (r: ResourceReceived) => void) =>
    listen<ResourceReceived>("resource-received", (e) => cb(e.payload)),

  // ====== M1-9 会话存档与关闭协议 ======
  // 落盘数据全部为后端脱敏形态（URL 敏感参数值为 ***，无 headers/body）；
  // 未显式保存的草稿不落盘（auto_save_on_exit 默认关）。

  // 保存当前页签为会话（立即落盘）。preview 为最小文本预览（可空，后端截断 512B）
  sessionSave: (tabId: string, preview?: string) =>
    invoke<SessionSummary>("session_save", { tabId, preview: preview ?? null }),

  // 明确丢弃草稿（关闭弹窗选「删除」）：不落盘
  sessionDiscard: (tabId: string) => invoke("session_discard", { tabId }),

  // 列出本地会话存档（按 updated_at 倒序）
  sessionList: () => invoke<SessionSummary[]>("session_list"),

  // 读取会话详情（含已脱敏资源列表）
  sessionGet: (id: string) => invoke<BrowserSession>("session_get", { id }),

  // 删除会话存档（幂等；删除存档不影响仍打开的同名页签）
  sessionDelete: (id: string, intent: string) => invoke<boolean>("session_delete", { id, intent }),

  // 导出会话为脱敏 JSON 文本（不写磁盘，由前端决定保存位置）
  sessionExport: (id: string) => invoke<string>("session_export", { id }),

  // 用会话中已脱敏的 URL 新建页签（登录态/一次性 token 不会恢复）
  sessionRestore: (id: string) => invoke<TabInfo>("session_restore", { id }),

  // 关闭路径 flush：按策略落盘/释放草稿 + 清理 tmp + 容量裁剪
  flushSessions: () => invoke<SessionFlushReport>("flush_sessions"),

  // Native exit owns saving and teardown. Only a status event crosses to UI.
  onExitStatus: (cb: (event: { phase: "saving" | "blocked" | "closing"; code: string }) => void) =>
    listen<{ phase: "saving" | "blocked" | "closing"; code: string }>(
      "app://exit-status", (event) => cb(event.payload),
    ),

  // 会话策略：关闭弹窗 / 退出自动保存
  getSessionPolicy: () => invoke<SessionPolicy>("get_session_policy"),

  setSessionPolicy: (closePrompt?: boolean, autoSaveOnExit?: boolean) =>
    invoke<SessionPolicy>("set_session_policy", {
      closePrompt: closePrompt ?? null,
      autoSaveOnExit: autoSaveOnExit ?? null,
    }),

  // ====== M0-0.b 测量钩子（契约 logs/m0-baseline-contract-v1.md §6.1/§6.3） ======
  // ready 信号：前端 mount + 2×rAF 后调用；后端写带 run_id 的 ready 信号（轻量 IPC 往返）
  m0Ready: () => invoke<string>("m0_ready"),
  // 查询当前 M0 测量配置（非测量运行返回 null）
  m0Config: () => invoke<M0Config | null>("m0_config"),
  // 终端吞吐报告：前端检测 __M0_TERM_END__ 并完成下一次 animation frame 后上报
  m0TermReport: (report: {
    begin_seen: number;
    end_seen: number;
    consumed_bytes: number;
    start_ts_ms: number;
    end_ts_ms: number;
    frame_gaps_ms: number[];
  }) => invoke("m0_term_report", { report }),

  // ====== M5-2 MCP 只读注册表/策略桥（W7）======
  // 仅暴露只读 introspection：策略快照 / 注册表 / 能力裁决预览。
  // 后端来源校验确保只有受信任的 main 主窗口可调用（tab-*/grid-* 无令牌被拒）。
  mcpPolicyGet: () => invoke<McpPolicySnapshot>("mcp_policy_get"),
  mcpRegistryList: () => invoke<McpRegistryEntry[]>("mcp_registry_list"),
  mcpCapabilityPreview: (p: { capability: string; rawPath?: string | null }) =>
    invoke<McpDecision>("mcp_capability_preview", p),

  // ====== M5-W13 插件 manifest 生命周期 Stage-I（仅本地状态，无执行）======
  // 后端来源校验确保只有受信任的 main 主窗口可调用（tab-*/grid-* 无令牌被拒）。
  // 本 wave **不**提供 invoke / 执行 / 动态加载 / 下载相关封装；公钥只回 16-hex 指纹。
  pluginInstall: (p: { manifest: PluginManifest; resourcePath?: string | null }) =>
    invoke<PluginSummary>("plugin_install", {
      manifest: p.manifest,
      resourcePath: p.resourcePath ?? null,
    }),
  pluginEnable: (id: string) => invoke<PluginSummary>("plugin_enable", { id }),
  pluginDisable: (id: string) => invoke<PluginSummary>("plugin_disable", { id }),
  pluginList: (state?: PluginState | null) =>
    invoke<PluginSummary[]>("plugin_list", { state: state ?? null }),
  pluginGet: (id: string) => invoke<PluginDetail>("plugin_get", { id }),
  pluginKeysAdd: (p: { keyId: string; pubkey: string; note?: string | null }) =>
    invoke<TrustedKeyRecord[]>("plugin_keys_add", {
      keyId: p.keyId,
      pubkey: p.pubkey,
      note: p.note ?? null,
    }),
  pluginKeysList: () => invoke<TrustedKeyRecord[]>("plugin_keys_list"),
  pluginKeysRemove: (keyId: string) =>
    invoke<TrustedKeyRecord[]>("plugin_keys_remove", { keyId }),
};
