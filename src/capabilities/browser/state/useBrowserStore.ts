import { defineStore } from "pinia";
import { ref, reactive, computed, nextTick, watch } from "vue";
import { bridge, isRendererDownloadObservation, type RendererRecoveryTarget, type RendererReopenTarget, type RendererParkTarget, type RendererState, type RendererDownloadObservation } from "../../../bridge";
import { WEBVIEW_FREEZE_JS, WEBVIEW_UNFREEZE_JS } from "../../../utils/webviewFreeze";
import { isBrowserResourceAllowed } from "../resource/guard";
import { projectDownloadCapability, validDomainRecoveryTarget, validRendererRecoveryTarget, sameRendererRecoveryTarget, type DownloadCapability } from "../../../application/browserRuntimeContract.mjs";
import { useLayoutStore } from "../../../stores/useLayoutStore";
import { classifyNativeTabLoadFailure, recentNativeTabLoadFailure, type NativeTabLoadFailureRecord } from "../model/nativeTabLoadFailure.mjs";
import { recordRecentUrl } from "../../../composables/recentsNav";
import { registerBrowserLifecycleBinding } from "../lifecycle";
import { nativeSurfaceBlocked, nativeSurfaceSettling, nativeSurfaceIssue, settleNativeLayouts } from "../../../utils/nativeSurfaceSync";
import type { RecentlyClosedEntry, TabRecoveryEvent } from "../../../types";

export interface AISite {
  name: string;
  url: string;
  region: "国内" | "海外";
}

export const useBrowserStore = defineStore("browser", () => {
  const layout = useLayoutStore();

  const url = ref("");
  const tabs = reactive<TabInfo[]>([]);
  // Native notifications only invalidate metadata. They never publish a
  // delayed payload directly onto a logical tab or its replacement.
  type MetadataApplied = (address: string) => void;
  const metadataDirty = new Map<string, MetadataApplied | undefined>();
  let metadataEpoch = 0;
  let metadataInFlight = false;
  let metadataScheduled = false;
  const activeTabId = ref("");
  const nativeTabFailures = new Map<string, NativeTabLoadFailureRecord>();
  const isolatedRendererMode = ref(false);
  const nativeDownloadCapability = ref<DownloadCapability>({mode:"unknown",adapter:null});
  // A missing reply is unknown, not embedded mode. Keep one read-only
  // projection of the reconciled native owner; no second download manager.
  const downloadCapability = computed(() => nativeDownloadCapability.value);
  const rendererStates = reactive(new Map<string, RendererState | "unknown">());
  const rendererDownloads = reactive(new Map<string, RendererDownloadObservation>());
  // Advisory last native receipt only, never a visibility controller input.
  const rendererVisibilityLabels = reactive(new Map<string, string>());
  const rendererObservations = new Map<string, symbol>();
  function clearRendererState(id: string) {
    rendererObservations.delete(id);
    rendererStates.delete(id);
    rendererDownloads.delete(id);
    rendererVisibilityLabels.delete(id);
  }
  function rendererVisibilityLabel(id: string): string {
    return rendererVisibilityLabels.get(id) ?? "";
  }
  function rendererUnavailable(id: string): boolean {
    const state = rendererStates.get(id);
    return isolatedRendererMode.value && state !== undefined && state !== "ready";
  }
  function rendererWindowUnavailable(id: string): boolean {
    const state = rendererStates.get(id);
    return isolatedRendererMode.value && state !== undefined && state !== "ready" && state !== "loading";
  }
  function rendererStateLabel(id: string): string {
    switch (rendererStates.get(id)) {
      case "cleanup_pending": return "原进程域回收中";
      case "absent": return "待重新激活";
      case "loading": return "网页文档加载中";
      case "not_ready": return "原生宿主未就绪";
      case "unknown": return "原生状态待核对";
      case "hibernated": return "已休眠";
      default: return "";
    }
  }
  function rendererDownloadLabel(id: string): string {
    const download = rendererDownloads.get(id);
    if (!download?.connection_current || rendererWindowUnavailable(id)) return "";
    if (download.observed_unfinished === null) return "下载结果待核对";
    if (download.observed_unfinished > 0) return "下载未完观察 " + download.observed_unfinished;
    return "下载回调 " + download.succeeded + " 成功 / " + download.failed + " 失败";
  }
  async function refreshRendererState(id: string) {
    const tab = tabs.find(item => item.id === id);
    if (!isolatedRendererMode.value || !tab) return null;
    const observation = Symbol(id);
    rendererObservations.set(id, observation);
    try {
      const view = await bridge.inspectRendererRecovery(id);
      if (rendererObservations.get(id) !== observation || !tabs.some(item => item === tab)) return null;
      if (!view.renderer_state || !["ready","loading","not_ready","cleanup_pending","absent","hibernated"].includes(view.renderer_state)) {
        rendererStates.set(id, "unknown");
        rendererDownloads.delete(id);
        rendererVisibilityLabels.delete(id);
        return null;
      }
      rendererStates.set(id, view.renderer_state);
      rendererVisibilityLabels.delete(id);
      const visibility = view.renderer_last_visibility_receipt;
      if (visibility && validRendererRecoveryTarget(view.renderer_recovery_target,id)
          && typeof visibility.visible === "boolean"
          && (view.renderer_state === "ready" || view.renderer_state === "loading")
          && ((visibility.source === "windows_dwm" && visibility.compositor_barrier === true)
              || (visibility.source === "x11_server" && visibility.compositor_barrier === false))) {
        const source = visibility.source === "windows_dwm" ? "DWM 同步" : "X11 映射";
        rendererVisibilityLabels.set(id, "上次原生回执：" + source
          + (visibility.visible ? "显示" : "隐藏") + "（非实时像素证据）");
      }
      const download = view.renderer_download;
      if (isRendererDownloadObservation(download) && validRendererRecoveryTarget(view.renderer_recovery_target,id)
          && view.renderer_recovery_target?.pid === download.pid
          && view.renderer_recovery_target?.spawn_epoch === download.spawn_epoch) {
        rendererDownloads.set(id, download);
      } else {
        rendererDownloads.delete(id);
      }
      return view;
    } catch {
      // A failed current query cannot certify old download counts. Do not
      // let a superseded query clear a later successful observation.
      if (rendererObservations.get(id) === observation && tabs.some(item => item === tab)) {
        rendererStates.set(id, "unknown");
        rendererDownloads.delete(id);
        rendererVisibilityLabels.delete(id);
      }
      return null;
    }
  }
  async function refreshRendererStates() {
    // The native control plane has bounded per-phase lanes; do not flood them
    // with parallel read requests for every restored logical tab.
    for (const id of tabs.map(tab => tab.id)) await refreshRendererState(id);
  }
  function rendererActivated(id: string) {
    if (!isolatedRendererMode.value) return;
    clearRendererState(id);
    void refreshRendererState(id);
  }
  function getRecentNativeTabFailure(id: string) {
    return recentNativeTabLoadFailure(nativeTabFailures.get(id));
  }

  const resources = ref<BrowserResources | null>(null);
  const aiNavOpen = ref(false);
  const aiFilter = ref<"全部" | "国内" | "海外">("全部");
  // Phase 04：最近关闭页签内存栈（封顶 20，不落盘；恢复时按 URL 重开）
  const RECENTLY_CLOSED_CAP = 20;
  const recentlyClosed = ref<RecentlyClosedEntry[]>([]);

  const aiSites: AISite[] = [
    { name: "豆包", url: "https://www.doubao.com", region: "国内" },
    { name: "Kimi", url: "https://kimi.moonshot.cn", region: "国内" },
    { name: "DeepSeek", url: "https://chat.deepseek.com", region: "国内" },
    { name: "通义千问", url: "https://tongyi.aliyun.com/qianwen/", region: "国内" },
    { name: "文心一言", url: "https://yiyan.baidu.com", region: "国内" },
    { name: "智谱清言", url: "https://chatglm.cn", region: "国内" },
    { name: "讯飞星火", url: "https://xinghuo.xfyun.cn", region: "国内" },
    { name: "GPT (ChatGPT)", url: "https://chatgpt.com", region: "海外" },
    { name: "Claude", url: "https://claude.ai", region: "海外" },
    { name: "Gemini", url: "https://gemini.google.com", region: "海外" },
    { name: "Copilot", url: "https://copilot.microsoft.com", region: "海外" },
    { name: "Perplexity", url: "https://www.perplexity.ai", region: "海外" },
    { name: "Grok", url: "https://grok.x.com", region: "海外" },
    { name: "Poe", url: "https://poe.com", region: "海外" },
  ];

  const activeTab = computed(() => tabs.find((t) => t.id === activeTabId.value));
  const isBrowserVisible = computed(
    () => layout.mainView === "browser"
  );
  const aiFiltered = computed(() =>
    aiFilter.value === "全部"
      ? aiSites
      : aiSites.filter((s) => s.region === aiFilter.value)
  );

  // A bounded, removable waiting queue. An expired entry is physically
  // removed; a hung native operation cannot retain a growing Promise chain.
  // A caller deadline is an UNKNOWN outcome, NOT a native cancellation receipt.
  const MUTATION_LIMIT = 32;
  const MUTATION_DEADLINE_MS = 20_000;
  type WaitingMutation = { timer: number; run: () => Promise<void>; reject: (reason: Error) => void };
  const waitingMutations: WaitingMutation[] = [];
  const tabNativeState = ref<"ready" | "running" | "unknown">("ready");
  let runningMutation: { startedAt: number; unknown: boolean } | null = null;
  let drainScheduled = false;
  const tabRecoveryRequired = ref(false);
  const tabRecoveryMessage = ref("");
  const tabRecoveryBusy = ref(false);
  type DomainRecoveryTarget = { epoch: string; sequence: string; ticket: string | null; scope: "renderer" | "application" };

  // Capture the exact current target before showing confirmation. Never
  // refresh the target silently between the warning and the user's decision.
  async function inspectNativeDomainRecovery(): Promise<DomainRecoveryTarget | null> {
    if (!tabRecoveryRequired.value || tabRecoveryBusy.value) return null;
    try {
      const view = await bridge.inspectTabMutation();
      if (!tabRecoveryRequired.value || tabRecoveryBusy.value) return null;
      if (!view.domain_recovery_available ||
          (view.recovery_scope !== "renderer" && view.recovery_scope !== "application")) {
        tabRecoveryMessage.value = "当前没有已确认的重启选项，请先核对页签状态。";
        return null;
      }
      const target = { epoch: view.epoch, sequence: view.next_sequence, ticket: view.receipt?.ticket ?? null,
        scope: view.recovery_scope };
      if (!validDomainRecoveryTarget(target)) {
        tabRecoveryMessage.value = "原生故障域身份无效，未开放恢复操作。";
        return null;
      }
      return target;
    } catch {
      tabRecoveryMessage.value = "无法核对原生故障域，未请求重启。";
      return null;
    }
  }

  async function requestNativeDomainRecovery(target: DomainRecoveryTarget) {
    if (!tabRecoveryRequired.value || tabRecoveryBusy.value || !validDomainRecoveryTarget(target)) return;
    tabRecoveryBusy.value = true;
    try {
      const current = await bridge.inspectTabMutation();
      if (current.domain_recovery_available !== true || current.epoch !== target.epoch
          || current.next_sequence !== target.sequence || (current.receipt?.ticket ?? null) !== target.ticket
          || current.recovery_scope !== target.scope) {
        tabRecoveryMessage.value = "原恢复确认已失效，请重新核对故障域。";
        return;
      }
      await bridge.requestTabDomainRecovery(target.epoch, target.sequence, target.ticket, target.scope);
      tabRecoveryMessage.value = target.scope === "renderer"
        ? "已请求回收原故障页签进程；核对回执后可重新激活，不会重放原操作。"
        : "已请求监管器核对并重启应用故障域；旧进程退出前不会启动替代进程。";
    } catch {
      tabRecoveryMessage.value = "重启请求未确认或原生状态已变化；请重新核对，禁止自动重试。";
    } finally {
      tabRecoveryBusy.value = false;
    }
  }

  // Owner sequences are u64 serialized as decimal strings. Do not round
  // through a JS Number (which loses identity beyond 2^53).
  function incrementAdmissionSequence(sequence: string): string {
    if (!/^\d+$/.test(sequence)) throw new Error("TAB_MUTATION_INVALID_SEQUENCE");
    const digits = sequence.split("");
    let carry = 1;
    for (let i = digits.length - 1; i >= 0 && carry; i--) {
      const next = Number(digits[i]) + carry;
      digits[i] = String(next % 10);
      carry = Math.floor(next / 10);
    }
    return (carry ? "1" : "") + digits.join("");
  }

  // A remounted frontend has no authority to cancel a previous native
  // operation. Initial attachment can observe or acknowledge terminal
  // receipts, but cancellation remains an explicit recovery action.
  async function initializeNativeTabs() {
    await recoverNativeTabs(false);
  }

  async function recoverNativeTabs(allowCancellation = true) {
    if (tabRecoveryBusy.value) return;
    tabRecoveryBusy.value = true;
    nativeDownloadCapability.value = {mode:"unknown",adapter:null};
    ++metadataEpoch;
    // Recovery supersedes all queued user intents. Do not dispatch one while
    // the native snapshot is being reconciled.
    for (const queued of waitingMutations.splice(0)) rejectWaiting(queued);
    try {
      let view = await bridge.inspectTabMutation();
      const receipt = view.receipt;
      if (runningMutation) {
        if (allowCancellation && (receipt?.phase === "prepared" || receipt?.phase === "running")) {
          view = await bridge.cancelTabMutation(receipt.ticket);
        }
        tabRecoveryMessage.value = "本地操作仍持有执行权；等待原生终态。";
        return;
      }
      tabRecoveryRequired.value = true;
      tabNativeState.value = "unknown";
      if (allowCancellation && (receipt?.phase === "prepared" || receipt?.phase === "running")) {
        view = await bridge.cancelTabMutation(receipt.ticket);
      }
      const current = view.receipt;
      if (view.internal_active || (current && !["succeeded", "failed", "cancelled"].includes(current.phase))) {
        tabRecoveryMessage.value = "原生操作尚无权威终态；不会清除执行权或重试。";
        return;
      }
      if (!current) {
        const epoch = view.epoch;
        const sequence = incrementAdmissionSequence(view.next_sequence);
        view = await bridge.fenceTabMutation(epoch, view.next_sequence);
        // Require exactly our own fence, not an intervening native admission.
        if (view.epoch !== epoch || view.next_sequence !== sequence ||
            view.receipt || view.internal_active) throw new Error("TAB_MUTATION_RECOVERY_CHANGED");
      }
      if (!view.active_known) throw new Error("TAB_NATIVE_ACTIVE_UNKNOWN");
      const actual = await bridge.reconcileTabList();
      const confirmed = await bridge.inspectTabMutation();
      if (confirmed.epoch !== view.epoch || confirmed.next_sequence !== view.next_sequence
          || confirmed.internal_active || !confirmed.active_known
          || confirmed.active_tab_id !== view.active_tab_id
          || confirmed.receipt?.ticket !== current?.ticket
          || confirmed.receipt?.phase !== current?.phase) {
        throw new Error("TAB_MUTATION_RECOVERY_CHANGED");
      }
      // Reject an inconsistent logical list before retiring its receipt.
      const ids = new Set(actual.map(tab => tab.id));
      if (ids.size !== actual.length || (view.active_tab_id && !ids.has(view.active_tab_id))) {
        throw new Error("TAB_MUTATION_RECOVERY_LIST_INCONSISTENT");
      }
      if (current) {
        // ACK retires the old sequence. Before adopting the list, require
        // an empty owner and exactly one advancement: any intervening
        // background/legacy admission invalidates this snapshot.
        const ack = await bridge.acknowledgeTabMutation(current.ticket);
        if (ack.epoch !== view.epoch || ack.last_ack !== current.ticket
            || ack.receipt || ack.internal_active || !ack.active_known
            || ack.active_tab_id !== view.active_tab_id
            || ack.next_sequence !== incrementAdmissionSequence(view.next_sequence)) {
          throw new Error("TAB_MUTATION_ACK_UNKNOWN");
        }
      }
      // Preserve the logical ordering of surviving tabs; append new native
      // records. A reload cannot invent recently-closed entries.
      const byId = new Map(actual.map(tab => [tab.id, tab]));
      const ordered = tabs.flatMap(tab => byId.has(tab.id) ? [byId.get(tab.id)!] : []);
      const seen = new Set(ordered.map(tab => tab.id));
      ordered.push(...actual.filter(tab => !seen.has(tab.id)));
      // All previous renderer observations predate the reconciled list,
      // including those belonging to surviving logical tabs.
      rendererObservations.clear();
      rendererStates.clear();
      rendererDownloads.clear();
      rendererVisibilityLabels.clear();
      for (const id of nativeTabFailures.keys()) {
        if (!byId.has(id)) nativeTabFailures.delete(id);
      }
      isolatedRendererMode.value = view.isolated_renderer_mode === true;
      nativeDownloadCapability.value = projectDownloadCapability(view);
      if (isolatedRendererMode.value) {
        for (const id of byId.keys()) rendererStates.set(id, "unknown");
      }
      tabs.splice(0, tabs.length, ...ordered);
      activeTabId.value = view.active_tab_id && byId.has(view.active_tab_id) ? view.active_tab_id : "";
      url.value = byId.get(activeTabId.value)?.url ?? "";
      tabRecoveryRequired.value = false;
      tabRecoveryMessage.value = "已核对逻辑页签记录；未重放旧操作。";
      tabNativeState.value = "ready";
      if (isolatedRendererMode.value) void refreshRendererStates();
      nextTick(syncViewVisibility);
    } catch {
      tabRecoveryRequired.value = true;
      tabNativeState.value = "unknown";
      tabRecoveryMessage.value = "控制面未确认，原生执行权仍受保护；可再次查询，必要时正常退出应用后重新打开。";
    } finally {
      tabRecoveryBusy.value = false;
      queueAllTabMetadata();
    }
  }

  function clearMutationTimer(timer: number) {
    if (window.clearTimeout) window.clearTimeout(timer);
    else clearTimeout(timer);
  }

  function rejectWaiting(entry: WaitingMutation) {
    clearMutationTimer(entry.timer);
    entry.reject(new Error("TAB_NATIVE_OPERATION_STALLED"));
  }

  function scheduleMutationDrain() {
    if (drainScheduled || runningMutation || tabRecoveryBusy.value || tabRecoveryRequired.value || !waitingMutations.length) return;
    drainScheduled = true;
    // Preserve the existing microtask admission boundary: a newer view intent
    // can invalidate a request before any native dispatch has begun.
    void Promise.resolve().then(() => {
      drainScheduled = false;
      if (runningMutation || tabRecoveryBusy.value || tabRecoveryRequired.value) return;
      const entry = waitingMutations.shift();
      if (!entry) return;
      clearMutationTimer(entry.timer);
      void entry.run();
    });
  }

  function mutateTabs<T>(operation: () => Promise<T>): Promise<T> {
    if (tabRecoveryRequired.value || tabRecoveryBusy.value || waitingMutations.length + Number(runningMutation !== null) >= MUTATION_LIMIT ||
        (runningMutation && (runningMutation.unknown ||
          Date.now() - runningMutation.startedAt >= MUTATION_DEADLINE_MS))) {
      return Promise.reject(new Error("TAB_NATIVE_OPERATION_STALLED"));
    }
    return new Promise<T>((resolve, reject) => {
      const entry: WaitingMutation = {
        timer: 0,
        reject,
        run: async () => {
          const owner = { startedAt: Date.now(), unknown: false };
          ++metadataEpoch;
          runningMutation = owner;
          tabNativeState.value = "running";
          const watchdog = window.setTimeout(() => {
            if (runningMutation !== owner || owner.unknown) return;
            owner.unknown = true;
            tabNativeState.value = "unknown";
            tabRecoveryRequired.value = true;
            tabRecoveryMessage.value = "等待原生回执超时；需要核对，禁止自动重试。";
            // Do not tell the caller that the native mutation was cancelled.
            // Its closure still owns reconciliation and the execution slot.
            reject(new Error("TAB_NATIVE_OUTCOME_UNKNOWN"));
            for (const queued of waitingMutations.splice(0)) rejectWaiting(queued);
          }, MUTATION_DEADLINE_MS);
          try {
            const value = await operation();
            if (!owner.unknown) resolve(value);
          } catch (error) {
            if (/TAB_MUTATION_OWNER_BUSY|TAB_MUTATION_OWNER_UNKNOWN|TAB_MUTATION_WORKER_UNKNOWN|TAB_MUTATION_CANCELLED_BEFORE_EXECUTION|GRID_REQUEST_OUTCOME_UNKNOWN|TAB_MUTATION_STALE_|TAB_CONTROL_|TAB_MUTATION_NATIVE_EPOCH_CHANGED|TAB_MUTATION_ACK_UNKNOWN|TAB_MUTATION_OUTCOME_UNKNOWN|TAB_MUTATION_TERMINAL_FAILURE|TAB_CREATED_ACTIVATION_PARTIAL|TAB_RENDERER_ACTIVATION_PARTIAL|TAB_RENDERER_CLEANUP_PENDING|BROWSER_CLEANUP_FAILED/.test(String(error))) {
              tabRecoveryRequired.value = true;
              tabRecoveryMessage.value = "原生执行记录需核对；请使用页签恢复。";
              for (const queued of waitingMutations.splice(0)) rejectWaiting(queued);
            }
            if (!owner.unknown) reject(error);
          } finally {
            clearMutationTimer(watchdog);
            // Only actual operation settlement (including owner reconciliation)
            // can release the slot. No timer or UI reset admits a replacement.
            runningMutation = null;
            tabNativeState.value = tabRecoveryRequired.value ? "unknown" : "ready";
            scheduleMutationDrain();
            queueAllTabMetadata();
          }
        },
      };
      entry.timer = window.setTimeout(() => {
        const index = waitingMutations.indexOf(entry);
        if (index < 0) return;
        waitingMutations.splice(index, 1);
        rejectWaiting(entry);
      }, MUTATION_DEADLINE_MS);
      waitingMutations.push(entry);
      scheduleMutationDrain();
    });
  }

  async function closeNativeTab(id: string) {
    for (let attempt = 0; ; attempt++) {
      try { return await bridge.tabClose(id); }
      catch (error) {
        // BUSY means admission was refused before native destruction. Other
        // errors have no safe retry guarantee and must retain the Owner.
        if (attempt >= 2 || !/\bTAB_(?:LIFECYCLE|LAYOUT)_BUSY\b/.test(String(error))) throw error;
        await new Promise(resolve => window.setTimeout(resolve, 60 * (attempt + 1)));
      }
    }
  }

  async function tabNew(target?: string): Promise<boolean> {
    if (!isBrowserResourceAllowed()) {
      bridge.debugLog("tabNew refused: browser capability not ACTIVE");
      return false;
    }
    const publish = layout.prepareViewChange("browser");
    if (!publish) return false;
    const u = target === undefined ? "about:blank" : target.trim() || "about:blank";
    return mutateTabs(async () => {
      if (!isBrowserResourceAllowed() || !publish.isCurrent()) return false;
      let t: TabInfo;
      try {
        t = await bridge.tabNew(u);
      } catch (error) {
        void syncViewVisibility();
        throw error;
      }
      if (!isBrowserResourceAllowed()) {
        try { await closeNativeTab(t.id); }
        catch {
          // A native creation that loses activation still has an Owner until
          // cleanup succeeds. Deactivation/retry must be able to find its id.
          tabs.push(t);
          throw new Error(`BROWSER_CLEANUP_FAILED:${t.id}`);
        }
        return false;
      }
      tabs.push(t);
      // Module navigation may have won while native creation was pending.
      // Retain the new tab without taking that module's view or address away.
      if (publish()) {
        activeTabId.value = t.id;
        url.value = t.url;
        await nextTick();
        relocate();
        syncFreeze();
      } else {
        if (activeTabId.value && tabs.some((tab) => tab.id === activeTabId.value)) {
          await bridge.tabActivate(activeTabId.value);
        }
        void syncViewVisibility();
      }
      return true;
    });
  }
  // A fresh about:blank tab is a disposable placeholder when the user chooses
  // a different surface (directory/Grid). Never discard an occupied web page.
  const blankTabReplacements = new Map<string, Promise<boolean>>();
  async function consumeActiveBlankTab(expectedId?: string): Promise<boolean> {
    const id = expectedId ?? (layout.mainView === "browser" ? activeTabId.value : "");
    if (!id || tabs.find(tab => tab.id === id)?.url !== "about:blank") return false;
    const existing = blankTabReplacements.get(id);
    if (existing) return existing;
    // Directory navigation captures its disposable placeholder before awaiting
    // I/O, but consumes it only after committing the successful new view.
    const pending = closeTabNow(id, true);
    blankTabReplacements.set(id, pending);
    try { return await pending; }
    finally { if (blankTabReplacements.get(id) === pending) blankTabReplacements.delete(id); }
  }

  async function tabSwitch(id: string): Promise<boolean> {
    if (!tabs.some(tab => tab.id === id) || !isBrowserResourceAllowed()) return false;
    const publish = layout.prepareViewChange("browser");
    if (!publish) return false;
    return mutateTabs(async () => {
      const t = tabs.find((x) => x.id === id);
      if (!t || !isBrowserResourceAllowed() || !publish.isCurrent()) return false;
      rendererObservations.delete(id);
      try {
        await bridge.tabActivate(id);
        rendererActivated(id);
      } catch (error) {
        // Native failure never publishes a new visible view or activeTabId.
        if (isolatedRendererMode.value) void refreshRendererState(id);
        void syncViewVisibility();
        if (String(error).includes("TAB_RESTORE_URL_UNSUPPORTED")) {
          layout.showToast("原地址无法安全恢复；请保留或关闭该页签，并手动打开新地址");
          return false;
        }
        throw error;
      }
      if (!isBrowserResourceAllowed() || !tabs.some((tab) => tab.id === id) || !publish()) {
        // Another owner changed the visible surface while IPC was in flight.
        if (activeTabId.value && tabs.some((tab) => tab.id === activeTabId.value)) {
          await bridge.tabActivate(activeTabId.value);
        }
        void syncViewVisibility();
        return false;
      }
      activeTabId.value = id;
      url.value = t.url;
      await nextTick();
      relocate();
      syncFreeze();
      return true;
    });
  }
  // Explicit user recovery may discard one native page's volatile state
  // without closing its logical tab or restarting the application.
  async function inspectRendererRecovery(id: string): Promise<RendererRecoveryTarget | null> {
    if (!tabs.some(tab => tab.id === id) || !isBrowserResourceAllowed()) return null;
    const view = await refreshRendererState(id);
    if (!view) {
      layout.showToast("无法核实独立页签原生身份，未请求回收。");
      return null;
    }
    if (validRendererRecoveryTarget(view.renderer_recovery_target,id)) return view.renderer_recovery_target;
    layout.showToast(view.renderer_state === "cleanup_pending"
      ? "原进程域尚在回收中，请等待并重新核对。"
      : "该页签当前没有独立宿主，可尝试重新激活。");
    return null;
  }
  async function prepareRendererPark(id: string): Promise<{target: RendererParkTarget; address: string} | null> {
    const tab = tabs.find(item => item.id === id);
    if (!tab || !isolatedRendererMode.value || !isBrowserResourceAllowed()
        || activeTabId.value === id || !reopenableAddress(tab.url)
        || tabRecoveryBusy.value || tabRecoveryRequired.value) {
      layout.showToast("仅支持休眠非当前、地址可恢复的独立页签。");
      return null;
    }
    const address = tab.url;
    const view = await refreshRendererState(id);
    if (!view || view.renderer_state !== "ready" || view.renderer_park_target?.id !== id
        || !tabs.some(item => item === tab) || tab.url !== address || activeTabId.value === id) {
      layout.showToast("页签原生身份尚不可核对。");
      return null;
    }
    return {target:view.renderer_park_target,address};
  }
  async function parkRenderer(selection: {target: RendererParkTarget; address: string}): Promise<boolean> {
    const {target,address} = selection;
    try {
      return await mutateTabs(async () => {
        const tab = tabs.find(item => item.id === target.id);
        if (!tab || tab.url !== address || activeTabId.value === target.id
            || !isolatedRendererMode.value || !isBrowserResourceAllowed()) return false;
        const view = await refreshRendererState(target.id);
        const current = view?.renderer_park_target;
        if (view?.renderer_state !== "ready" || !current || current.id !== target.id
            || current.pid !== target.pid || current.spawn_epoch !== target.spawn_epoch
            || current.renderer_generation !== target.renderer_generation
            || current.navigation_revision !== target.navigation_revision
            || tab.url !== address || activeTabId.value === target.id) {
          layout.showToast("页签身份或地址已变化，未执行休眠。");
          return false;
        }
        clearRendererState(target.id);
        rendererStates.set(target.id, "unknown");
        await bridge.parkRenderer(target,address);
        nativeTabFailures.delete(target.id);
        void refreshRendererState(target.id);
        layout.showToast("原生宿主已回收；下次点击页签时重新打开记录的地址。");
        return true;
      });
    } catch {
      void refreshRendererState(target.id);
      layout.showToast("休眠未确认，可能存在未完成下载或原生状态变化；请核对，不自动重试。");
      return false;
    }
  }
  async function prepareRendererReopen(id: string): Promise<RendererReopenTarget | null> {
    if (!isolatedRendererMode.value || !isBrowserResourceAllowed()
        || !tabs.some(tab => tab.id === id) || tabRecoveryRequired.value || tabRecoveryBusy.value) return null;
    const view = await refreshRendererState(id);
    if (view?.renderer_state !== "absent" || view.renderer_recovery_target
        || view.renderer_reopen_target?.id !== id) {
      layout.showToast("仅已确认无原生宿主的页签支持更换恢复地址；休眠页签请直接激活。");
      return null;
    }
    return view.renderer_reopen_target;
  }
  async function reopenRenderer(review: RendererReopenTarget, address: string): Promise<boolean> {
    const id = review.id;
    const tab = tabs.find(item => item.id === id);
    const target = address.trim();
    if (!tab || !target || !reopenableAddress(target)) {
      layout.showToast("请输入可安全打开的完整地址。");
      return false;
    }
    try {
      return await mutateTabs(async () => {
        if (!isolatedRendererMode.value || !isBrowserResourceAllowed()
            || !tabs.some(item => item === tab)) return false;
        const view = await refreshRendererState(id);
        const current = view?.renderer_reopen_target;
        if (view?.renderer_state !== "absent" || view.renderer_recovery_target || !current
            || current.id !== review.id || current.review_owner_epoch !== review.review_owner_epoch
            || current.review_owner_sequence !== review.review_owner_sequence
            || current.absence_epoch !== review.absence_epoch) {
          layout.showToast("原恢复确认已失效，请重新核对页签后确认。");
          return false;
        }
        const previousUrl = tab.url;
        clearRendererState(id);
        rendererStates.set(id, "unknown");
        const restored = await bridge.reopenRenderer(review, target);
        if (!restored || restored.id !== id || typeof restored.url !== "string"
            || typeof restored.title !== "string" || !tabs.some(item => item === tab)) {
          throw new Error("TAB_MUTATION_TERMINAL_FAILURE: reopen receipt inconsistent");
        }
        // A native navigation event may have arrived after the receipt.
        // Do not overwrite it with the earlier restoration snapshot.
        if (tab.url === previousUrl || tab.url === restored.url) {
          tab.url = restored.url;
          tab.title = restored.title;
        }
        nativeTabFailures.delete(id);
        rendererActivated(id);
        if (activeTabId.value === id && layout.mainView === "browser") {
          url.value = tab.url;
          await nextTick();
          relocate();
        }
        layout.showToast("已在原逻辑页签重开新地址，旧页面状态未重放。");
        return true;
      });
    } catch {
      void refreshRendererState(id);
      layout.showToast("重开结果未确认，请核对页签状态；不会自动重试。");
      return false;
    }
  }
  async function retireRenderer(target: RendererRecoveryTarget) {
    try {
      await mutateTabs(async () => {
        if (!isBrowserResourceAllowed() || !isolatedRendererMode.value
            || !validRendererRecoveryTarget(target,target.id)) return;
        const tab = tabs.find(item => item.id === target.id);
        if (!tab) return;
        const view = await refreshRendererState(target.id);
        if (!sameRendererRecoveryTarget(view?.renderer_recovery_target,target)
            || !tabs.some(item => item === tab)) {
          layout.showToast("原页签进程身份已变化，未执行回收，请重新核对。");
          return;
        }
        clearRendererState(target.id);
        rendererStates.set(target.id, "unknown");
        await bridge.retireRenderer(target);
        clearRendererState(target.id);
        rendererStates.set(target.id, "unknown");
        void refreshRendererState(target.id);
        const address = tabs.find(tab => tab.id === target.id)?.url;
        layout.showToast(address && reopenableAddress(address)
          ? "原生页签已回收；可重新打开记录的网址，页内未保存状态可能丢失。"
          : "原生页签已回收；原地址无法安全恢复，请手动打开新地址。");
      });
    } catch {
      void refreshRendererState(target.id);
      layout.showToast("页签回收未确认或身份已变化，请核对状态，不要重复执行。");
    }
  }
  // ===== 普通 Tab 关闭 =====
  // Owner 最终裁决（2026-09-12）：普通 Tab 关闭 = 不弹确认框 + 不持久化 + 直接关闭。
  // 直接走 closeTabNow，原生关闭成功后提交内存历史；不挂接关闭确认或持久化。
  async function tabClose(id: string): Promise<boolean> {
    return closeTabNow(id);
  }
  // 原生关闭失败时保留 Owner，且不生成虚假的最近关闭记录。
  // 普通 Tab 关闭（tabClose）与手动恢复入口均复用此路径，无可绕过。
  async function closeTabNow(id: string, onlyBlank = false): Promise<boolean> {
    return mutateTabs(async () => {
      const target = tabs.find((t) => t.id === id);
      if (!target || (onlyBlank && target.url !== "about:blank")) return false;
      const download = rendererDownloads.get(id);
      // A disconnected owner cannot certify its last cumulative count.
      // Do not suppress warnings solely because the observation is stale.
      const downloadUncertain = isolatedRendererMode.value && !!download
        && (!download.connection_current || download.observed_unfinished === null || download.observed_unfinished > 0);
      await closeNativeTab(id);
      if (downloadUncertain) {
        layout.showToast("页签已关闭；此前观察到未完成或结果不明的下载，最终状态待核对。");
      }
      recordClose(id);
      nativeTabFailures.delete(id);
      clearRendererState(id);
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx < 0) return true;
      tabs.splice(idx, 1);
      let activateNext = "";
      if (activeTabId.value === id) {
        const next = tabs[idx] || tabs[idx - 1];
        // The independent close receipt clears native active identity. Do
        // not invent a selected replacement before its activation succeeds.
        activeTabId.value = isolatedRendererMode.value ? "" : (next?.id ?? "");
        if (layout.mainView === "browser") {
          url.value = isolatedRendererMode.value ? "" : (next?.url ?? "");
          activateNext = next?.id ?? "";
        }
      }
      // Closing a background web tab (including the last one) never changes
      // the visible module. Ordinary close remains direct, with no save/prompt.
      try {
        if (activateNext) {
          rendererObservations.delete(activateNext);
          try {
            await bridge.tabActivate(activateNext);
            rendererActivated(activateNext);
            if (isolatedRendererMode.value) {
              const next = tabs.find(tab => tab.id === activateNext);
              if (next) {
                activeTabId.value = next.id;
                if (layout.mainView === "browser") url.value = next.url;
              }
            }
          } catch (error) {
            if (isolatedRendererMode.value) void refreshRendererState(activateNext);
            // The close already has its native success receipt. The next
            // activation is a separate effect; do not report close failure.
            tabRecoveryRequired.value = true;
            tabRecoveryMessage.value = "页签已关闭；下一页签激活未确认，请核对原生状态。";
            for (const queued of waitingMutations.splice(0)) rejectWaiting(queued);
            layout.showToast("页签已关闭，但下一页签激活失败，请核对状态。");
          }
        }
      } finally {
        await nextTick();
        relocate();
        syncFreeze();
      }
      return true;
    });
  }
  // Only an address that Browser can reopen independently belongs in
  // this memory-only history. Transient documents have no recoverable
  // URL; never reinterpret their address as a search query.
  function reopenableAddress(value: string): boolean {
    if (!value || value.length > 8192 || value.trim() !== value || /[\u0000-\u001f\u007f-\u009f]/.test(value)) return false;
    try {
      const parsed = new URL(value);
      if (parsed.username || parsed.password) return false;
      return ((parsed.protocol === "http:" || parsed.protocol === "https:") && !!parsed.hostname)
        || (parsed.protocol === "file:" && (!parsed.hostname || parsed.hostname === "localhost")
          && !parsed.pathname.startsWith("//") && !/%2f|%5c/i.test(parsed.pathname))
        || value === "about:blank";
    } catch { return false; }
  }
  // Commit only after the native close acknowledgement.
  function recordClose(id: string) {
    const t = tabs.find((x) => x.id === id);
    if (!t || !reopenableAddress(t.url)) return;
    recentlyClosed.value.unshift({ url: t.url, title: t.title || t.url });
    if (recentlyClosed.value.length > RECENTLY_CLOSED_CAP) {
      recentlyClosed.value = recentlyClosed.value.slice(0, RECENTLY_CLOSED_CAP);
    }
  }
  // Phase 04：恢复最近关闭的页签（Ctrl+Shift+T）；栈空则提示
  let restoringRecent = false;
  async function restoreRecent() {
    if (restoringRecent) return;
    const item = recentlyClosed.value[0];
    if (!item) {
      layout.showToast("没有可恢复的页签");
      return;
    }
    if (!reopenableAddress(item.url)) {
      layout.showToast("该页签地址无法安全恢复");
      return;
    }
    restoringRecent = true;
    try {
      if (await tabNew(item.url)) {
        // A newly closed tab may now be at the top of the stack.
        const index = recentlyClosed.value.indexOf(item);
        if (index >= 0) recentlyClosed.value.splice(index, 1);
      }
    } catch {
      layout.showToast("最近页签恢复未确认；请先核对原生页签，不要直接重复恢复");
    } finally {
      restoringRecent = false;
    }
  }
  async function tabReload(id: string) {
    const t = tabs.find((x) => x.id === id);
    if (!t) return;
    const requestedUrl = t.url;
    await mutateTabs(async () => {
      if (!isBrowserResourceAllowed() || !tabs.some(tab => tab === t) || t.url !== requestedUrl) return;
      await bridge.tabOpen(id, requestedUrl);
      if (!tabs.some(tab => tab === t) || t.url !== requestedUrl) return;
      nativeTabFailures.delete(id);
      t.title = t.url;
      if (activeTabId.value === id && layout.mainView === "browser") url.value = t.url;
      await nextTick();
      relocate();
    });
  }
  async function tabNavigate(id: string) {
    const t = tabs.find((x) => x.id === id);
    if (!t) return;
    const originalUrl = t.url;
    const u = originalUrl.trim() || "about:blank";
    await mutateTabs(async () => {
      if (!isBrowserResourceAllowed() || !tabs.some(tab => tab === t) || t.url !== originalUrl) return;
      await bridge.tabOpen(id, u);
      if (!tabs.some(tab => tab === t) || (t.url !== originalUrl && t.url !== u)) return;
      nativeTabFailures.delete(id);
      t.title = u;
      if (activeTabId.value === id && layout.mainView === "browser") url.value = u;
      await nextTick();
      relocate();
    });
  }
  // A history/reload intent belongs to the active tab at submission time.
  // Never retarget it to a replacement selected while waiting in the queue.
  async function mutateActiveTab(operation: (id: string) => Promise<unknown>) {
    const id = activeTabId.value;
    const target = tabs.find(tab => tab.id === id);
    if (!target) return;
    await mutateTabs(async () => {
      if (!isBrowserResourceAllowed() || activeTabId.value !== id ||
          !tabs.some(tab => tab === target)) return;
      if (rendererUnavailable(id)) await refreshRendererState(id);
      if (!isBrowserResourceAllowed() || activeTabId.value !== id ||
          !tabs.some(tab => tab === target)) return;
      if (rendererUnavailable(id)) {
        layout.showToast("当前页签文档尚未就绪，请先重新核对；不会重放历史操作");
        return;
      }
      await operation(id);
      if (tabs.some(tab => tab === target)) nativeTabFailures.delete(id);
    });
  }
  async function goBack() {
    await mutateActiveTab(id => bridge.tabGoBack(id));
  }
  async function goForward() {
    await mutateActiveTab(id => bridge.tabGoForward(id));
  }
  async function reloadActive() {
    await mutateActiveTab(async id => {
      const target = tabs.find(tab => tab.id === id);
      const requestedUrl = target?.url;
      await bridge.tabReload(id);
      if (target && tabs.some(tab => tab === target) && target.url === requestedUrl) {
        target.title = target.url;
      }
      await nextTick();
      relocate();
    });
  }
  function queueNativeTabMetadata(id: string, applied?: MetadataApplied) {
    if (typeof id !== "string" || !tabs.some(tab => tab.id === id)) return;
    if (applied || !metadataDirty.has(id)) metadataDirty.set(id, applied);
    scheduleMetadataDrain();
  }
  function queueAllTabMetadata() {
    const live = new Set(tabs.map(tab => tab.id));
    for (const id of metadataDirty.keys()) if (!live.has(id)) metadataDirty.delete(id);
    for (const id of live) if (!metadataDirty.has(id)) metadataDirty.set(id, undefined);
    scheduleMetadataDrain();
  }
  function scheduleMetadataDrain() {
    if (metadataScheduled || metadataInFlight || !metadataDirty.size || runningMutation
        || tabRecoveryBusy.value || tabRecoveryRequired.value) return;
    metadataScheduled = true;
    void Promise.resolve().then(async () => {
      metadataScheduled = false;
      if (metadataInFlight || !metadataDirty.size || runningMutation
          || tabRecoveryBusy.value || tabRecoveryRequired.value) return;
      metadataInFlight = true;
      const epoch = metadataEpoch;
      const requested = [...metadataDirty].map(([id, applied]) => ({
        id, applied, tab: tabs.find(tab => tab.id === id),
      }));
      metadataDirty.clear();
      try {
        const snapshot = await bridge.tabList();
        if (epoch !== metadataEpoch || runningMutation || tabRecoveryBusy.value || tabRecoveryRequired.value) {
          // A mutation/reattach crossed the query. Reobserve the live
          // objects later; do not publish this older metadata snapshot.
          for (const row of requested) if (tabs.some(tab => tab === row.tab) && !metadataDirty.has(row.id)) {
            metadataDirty.set(row.id, row.applied);
          }
          return;
        }
        if (!Array.isArray(snapshot) || new Set(snapshot.map(row => row.id)).size !== snapshot.length) return;
        const actual = new Map(snapshot.map(row => [row.id, row]));
        for (const row of requested) {
          const tab = row.tab;
          const native = actual.get(row.id);
          if (!tab || !tabs.some(item => item === tab) || metadataDirty.has(row.id)
              || !native || typeof native.url !== "string" || !native.url.trim()
              || typeof native.title !== "string") continue;
          const changed = tab.url !== native.url;
          tab.url = native.url;
          tab.title = native.title || native.url;
          if (changed && tab.id === activeTabId.value && layout.mainView === "browser") url.value = tab.url;
          if (changed) row.applied?.(tab.url);
          if (tab.id === activeTabId.value) {
            if (isolatedRendererMode.value && rendererUnavailable(tab.id)) void refreshRendererState(tab.id);
            nextTick(relocate);
          }
        }
      } catch {
        // A failed advisory read cannot manufacture current metadata.
        // Later native hints or explicit tab operations can reobserve it.
      } finally {
        metadataInFlight = false;
        scheduleMetadataDrain();
      }
    });
  }
  // Browser owns renderer-specific subscriptions and their lifetime.
  async function subscribeRendererEvents(): Promise<() => void> {
    const disposers: (() => void)[] = [];
    const dispose = () => { for (const unlisten of disposers.splice(0)) unlisten(); };
    try {
      disposers.push(await bridge.onTabViewportUnconfirmed((d) => {
        if (d && typeof d.id === "string" && tabs.some(tab => tab.id === d.id)) {
          layout.showToast("页签已重建，但滚动位置恢复未确认；不会自动重复恢复。");
        }
      }));
      disposers.push(await bridge.onIsolatedRendererExited((event) => { void handleIsolatedRendererExited(event); }));
      disposers.push(await bridge.onIsolatedRendererRecoveryChanged((event) => {
        if (typeof event?.id === "string") void refreshRendererState(event.id);
      }));
      const notifiedRetirements = new Set<string>();
      disposers.push(await bridge.onIsolatedDownload(async (event) => {
        // The bridge already validated the runtime payload and count arithmetic.
        if (event.phase === "owner_retired") {
          // This is the original owner's confirmed retirement notification,
          // not an update to the replacement tab. A new live host or failed
          // inspection must not suppress the old owner's download warning.
          const key = event.id + ":" + event.pid + ":" + event.spawn_epoch;
          if (event.outcome === "unknown" && !notifiedRetirements.has(key)
              && (event.observed_unfinished === null || event.observed_unfinished > 0)) {
            if (notifiedRetirements.size >= 128) {
              const oldest = notifiedRetirements.values().next().value;
              if (oldest !== undefined) notifiedRetirements.delete(oldest);
            }
            notifiedRetirements.add(key);
            layout.showToast(event.id + " 原下载宿主已回收；曾观察到未完成或无法对账的下载，最终结果待核对。");
          }
          return;
        }
        if (!tabs.some(tab => tab.id === event.id)) return;
        const view = await refreshRendererState(event.id);
        const target = view?.renderer_recovery_target;
        if (!view) return;
        const observed = view.renderer_download;
        // Only the latest authenticated owner/connection observation can notify.
        // Cumulative counts are advisory; never infer a per-transfer identity.
        if (!target || !observed?.connection_current || target.pid !== event.pid
            || target.spawn_epoch !== event.spawn_epoch
            || observed.renderer_generation !== event.renderer_generation
            || observed.requested !== event.requested || observed.succeeded !== event.succeeded
            || observed.failed !== event.failed) return;
        layout.showToast(event.phase === "requested"
          ? "独立页签收到下载请求；关闭宿主可能中断下载"
          : event.phase === "succeeded" ? "原生引擎报告下载成功" : "原生引擎报告下载未成功");
      }));
      return dispose;
    } catch (error) {
      dispose();
      throw error;
    }
  }
  function setTitle(t: TabInfo) {
    if (t && typeof t.id === "string") queueNativeTabMetadata(t.id);
  }
  function setNavigated(id: string, _navUrl: string, applied?: MetadataApplied) {
    queueNativeTabMetadata(id, applied);
  }
  async function handleIsolatedRendererExited(event: { id: string; exit_code: number }) {
    const tab = tabs.find(item => item.id === event.id);
    if (!tab || !Number.isInteger(event.exit_code)) return;
    const view = await refreshRendererState(event.id);
    // An exit event is a prompt to inspect, never an automatic replay.
    if (!view || !tabs.some(item => item === tab)) return;
    if (view.renderer_state === "cleanup_pending") {
      layout.showToast("独立页签进程已退出，原进程域尚在回收中：" + event.id);
    } else if (view.renderer_state === "absent") {
      layout.showToast("独立页签进程已回收：" + event.id + "。点击该页签可重新打开记录的网址，页内未保存状态可能丢失。");
    }
  }
  function handleTabRecovery(event: TabRecoveryEvent) {
    const failureKind = classifyNativeTabLoadFailure(event.status, event.message);
    if (failureKind && (event.status === "load-failed" || !getRecentNativeTabFailure(event.id))) {
      nativeTabFailures.set(event.id, { kind: failureKind, at: Date.now() });
    } else if (event.status === "recovered") {
      nativeTabFailures.delete(event.id);
    }
    bridge.debugLog(
      `tabRecovery id=${event.id} status=${event.status} attempt=${event.attempt}/${event.max_attempts} reason=${event.reason}`
    );
    if (event.status === "recovered") {
      if (event.id === activeTabId.value) nextTick(relocate);
      layout.showToast(`页签已自动恢复: ${event.id}`);
    } else if (event.status === "budget-exhausted") {
      layout.showToast(`页签恢复次数已用尽: ${event.id}`);
    } else if (event.status === "failed") {
      layout.showToast(`页签恢复失败: ${event.id}`);
    } else if (event.status === "load-failed" && event.id === activeTabId.value) {
      layout.showToast(`页面加载失败: ${event.url || event.id}`);
    }
  }

  // Browser owns only ordinary tab WebViews. Grid lifecycle moved to capabilities/grid.
  async function closeBrowser() {
    // Legacy public entry must not close a native tab behind its Store owner.
    const id = activeTabId.value;
    if (id) await closeTabNow(id);
  }

  // ===== 资源扫描（按 id 更新，不覆盖其他页签） =====
  function setResources(r: BrowserResources) {
    resources.value = r;
  }
  function clearResources() {
    resources.value = null;
  }

  async function gotoAI(site: AISite) {
    setAiNavOpen(false);
    url.value = site.url;
    await openBrowser();
  }
  // Phase 6A：AI 导航面板开关唯一写入点（owner: useBrowserStore；见 ADR-SEM-P6A-1）。
  // 此前 useLayoutStore 曾重复声明 aiNavOpen（死代码），已删除，唯一真源在此。
  function setAiNavOpen(open: boolean) {
    aiNavOpen.value = open;
  }
  function toggleAiNav() {
    setAiNavOpen(!aiNavOpen.value);
  }
  // Omnibox navigation is intentionally different from explicitly opening a
  // NEW tab (tabNew/openBrowser). A current tab must retain its ID and WebView.
  async function navigateCurrent(): Promise<boolean> {
    const target = url.value.trim() || "https://www.baidu.com";
    const current = tabs.find((t) => t.id === activeTabId.value);
    if (!current) {
      const created = await tabNew(target);
      if (created) recordRecentUrl(target);
      return created;
    }
    // Reserve this intent and its tab before waiting behind native mutations.
    // A queued address submission must not retarget another tab or supersede
    // a later Home, directory, or module navigation.
    const publish = layout.prepareViewChange("browser");
    if (!publish) return false;
    return mutateTabs(async () => {
      if (!tabs.some((t) => t.id === current.id) ||
          !isBrowserResourceAllowed() || !publish.isCurrent()) return false;
      await bridge.tabOpen(current.id, target);
      if (!isBrowserResourceAllowed() || !tabs.some((t) => t.id === current.id)) {
        void syncViewVisibility();
        return false;
      }
      current.title = target;
      current.url = target;
      nativeTabFailures.delete(current.id);
      recordRecentUrl(target);
      if (!publish()) return false;
      url.value = target;
      await nextTick();
      relocate();
      return true;
    });
  }

  async function openBrowserAt(requestedUrl: string): Promise<boolean> {
    const target = requestedUrl.trim() || "https://www.baidu.com";
    const opened = await tabNew(target);
    if (opened) recordRecentUrl(target);
    return opened;
  }
  async function openBrowser(): Promise<boolean> { return openBrowserAt(url.value); }

  // 定位调度器从 composable 注入（避免 store 直接依赖 DOM）
  let schedulePosition: () => void = () => {};
  function bindPositionScheduler(fn: () => void) {
    schedulePosition = fn;
    return () => { if (schedulePosition === fn) schedulePosition = () => {}; };
  }
  // 供编辑器/侧栏切换后强制重新定位
  function relocate() {
    schedulePosition();
  }


  // ===== 隐藏/非激活 webview 冻结（防后台网页吃 CPU 拖垮终端等主界面） =====
  // 子 webview 是独立进程，不会直接让主 webview 的终端崩溃，但隐藏中的网页
  // 仍在跑 JS 定时器/动画/视频，持续消耗 CPU/GPU。冻结=暂停媒体 + 暂停 CSS 动画
  // + requestAnimationFrame 节流至 1fps（页面脚本误以为仍在正常渲染，恢复时无缝续跑）
  // Browser only freezes ordinary tab WebViews; Grid owns grid-* processes.
  let freezeRevision = 0;
  let freezeRunning = false;
  // Advisory throttling is coalesced, not one competing generic Eval per tab.
  // Keep only the newest requested visibility plan and one in-flight call.
  async function drainFreeze() {
    if (freezeRunning) return;
    freezeRunning = true;
    try {
      for (;;) {
        const revision = freezeRevision;
        const entries = tabs.map(tab => ({
          tab, address: tab.url,
          visible: layout.mainView === "browser" && tab.id === activeTabId.value,
        }));
        for (const entry of entries) {
          if (revision !== freezeRevision || tabRecoveryRequired.value) break;
          if (!tabs.some(tab => tab === entry.tab) || entry.tab.url !== entry.address ||
              entry.address === "about:blank" || rendererUnavailable(entry.tab.id)) continue;
          // A rejection/unknown result is not automatically retried. A newer
          // visibility plan is a distinct advisory observation.
          await bridge.evalInTab(entry.tab.id,
            entry.visible ? WEBVIEW_UNFREEZE_JS : WEBVIEW_FREEZE_JS).catch(() => {});
        }
        if (revision === freezeRevision || tabRecoveryRequired.value) break;
      }
    } finally {
      freezeRunning = false;
    }
  }
  function syncFreeze() {
    freezeRevision++;
    void drainFreeze();
  }

  // ===== 子 webview 显隐同步 =====
  // 子 webview 是独立置顶 GTK 窗口，不受前端 v-if / visibility 控制。
  // 切到非浏览器视图（编辑器/文件/终端等）时，主 UI 的 addrbar/TabBar 会因
  // v-if 不渲染，但子 webview 仍盖在屏幕上（遮住主区、看似"没有地址栏"）。
  // 因此必须在视图切换时显式把子 webview 移出屏幕 / 移回。
  let visibilityRevision = 0;
  let visibilityWork: Promise<boolean> | null = null;
  function syncViewVisibility(): Promise<boolean> {
    ++visibilityRevision;
    nativeSurfaceBlocked.value = true;
    if (visibilityWork) return visibilityWork;
    nativeSurfaceIssue.value = "";
    nativeSurfaceSettling.value = true;
    const notice=window.setTimeout(()=>{
      if(nativeSurfaceSettling.value) nativeSurfaceIssue.value="原生窗口显隐仍在结算，禁止重新定位；尚未收到实际回执。";
    },15000);
    visibilityWork = Promise.resolve().then(async () => {
      for (;;) {
        const revision = visibilityRevision;
        try {
          await settleNativeLayouts();
          if (revision !== visibilityRevision) continue;
          // Both Browser and Grid observe the same closed layout gate.
          // Hide every old native surface, including when switching to Grid;
          // only the latest view may reposition after this call settles.
          await bridge.hideAllWebviews();
          if (revision !== visibilityRevision) continue;
          visibilityWork = null;
          nativeSurfaceSettling.value = false;
          nativeSurfaceIssue.value = "";
          window.clearTimeout(notice);
          nativeSurfaceBlocked.value = false;
          syncFreeze();
          nextTick(relocate);
          return true;
        } catch {
          if (revision !== visibilityRevision) continue;
          visibilityWork = null;
          nativeSurfaceSettling.value = false;
          window.clearTimeout(notice);
          nativeSurfaceIssue.value = "原生窗口显隐未确认；请重新同步显示或切换视图，旧操作不会自动重放。";
          layout.showToast(nativeSurfaceIssue.value);
          return false;
        }
      }
    });
    return visibilityWork;
  }
  async function requireVisibilitySettlement() {
    // A capability transition may fail, but must not release or duplicate
    // a still-running native hide operation.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const ok = await Promise.race([
        syncViewVisibility(),
        new Promise<boolean>(resolve => {timer=setTimeout(()=>resolve(false),15000);}),
      ]);
      if (!ok) throw new Error("NATIVE_VISIBILITY_UNCONFIRMED");
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }

  // Close layout admission in the same synchronous view transition, before
  // a queued animation frame or a second Grid IPC can enter.
  watch(() => layout.mainView, () => { void syncViewVisibility(); }, {flush:"sync"});

  registerBrowserLifecycleBinding({
    resume: async () => { await nextTick(); await requireVisibilitySettlement(); },
    suspend: async () => {
      if (layout.mainView === "browser") layout.setView("home");
      await requireVisibilitySettlement();
      syncFreeze();
    },
    deactivate: async () => {
      if (layout.mainView === "browser") layout.setView("home");
      // Keep native close independent of a failed geometry receipt, but
      // report unresolved visibility if close itself cannot settle.
      void syncViewVisibility();
      await mutateTabs(async () => {
        const closing = tabs.map(({ id }) => id);
        const failed: string[] = [];
        for (const id of closing) {
          try { await closeNativeTab(id); }
          catch { failed.push(...closing.slice(closing.indexOf(id))); break; }
          // A successful close receipt is authoritative even when another
          // close never returns. Keep only unconfirmed/failed owner records.
          const row = tabs.findIndex(tab => tab.id === id);
          if (row >= 0) tabs.splice(row, 1);
          nativeTabFailures.delete(id);
          clearRendererState(id);
          if (!tabs.some(tab => tab.id === activeTabId.value)) {
            activeTabId.value = tabs[0]?.id ?? "";
          }
        }
        if (!tabs.some(tab => tab.id === activeTabId.value)) activeTabId.value = tabs[0]?.id ?? "";
        if (failed.length) {
          throw new Error(`BROWSER_CLEANUP_FAILED:${failed.join(",")}`);
        }
        nativeTabFailures.clear();
        rendererStates.clear();
        rendererDownloads.clear();
      rendererVisibilityLabels.clear();
        rendererObservations.clear();
        activeTabId.value = "";
        resources.value = null;
        url.value = "";
      });
    },
  });

  return {
    url,
    tabs,
    activeTabId,
    resources,
    aiNavOpen,
    aiFilter,
    aiSites,
    activeTab,
    isBrowserVisible,
    tabNativeState,
    isolatedRendererMode,
    downloadCapability,
    rendererUnavailable,
    rendererWindowUnavailable,
    rendererStateLabel,
    rendererVisibilityLabel,
    rendererDownloadLabel,
    refreshRendererState,
    tabRecoveryRequired,
    tabRecoveryBusy,
    tabRecoveryMessage,
    recoverNativeTabs,
    initializeNativeTabs,
    inspectNativeDomainRecovery,
    requestNativeDomainRecovery,
    inspectRendererRecovery,
    prepareRendererReopen,
    prepareRendererPark,
    parkRenderer,
    reopenRenderer,
    retireRenderer,
    aiFiltered,
    tabNew,
    consumeActiveBlankTab,
    tabSwitch,
    tabClose,
    closeTabNow,
    recentlyClosed,
    recordClose,
    restoreRecent,
    tabReload,
    tabNavigate,
    goBack,
    goForward,
    reloadActive,
    setTitle,
    setNavigated,
    subscribeRendererEvents,
    handleTabRecovery,
    handleIsolatedRendererExited,
    getRecentNativeTabFailure,
    closeBrowser,
    setResources,
    clearResources,
    gotoAI,
    setAiNavOpen,
    toggleAiNav,
    openBrowser,
    openBrowserAt,
    navigateCurrent,
    bindPositionScheduler,
    syncViewVisibility,
    relocate,
  };
});
