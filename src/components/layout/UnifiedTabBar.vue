<script setup lang="ts">
import { useLayoutStore } from "../../stores/useLayoutStore";
import { useBrowserStore } from "../../capabilities/browser/public";
import { ref, computed, watch, nextTick, onUnmounted } from "vue";
import { useFileStore } from "../../capabilities/workspace/public";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Globe, Plus, X, Download, File, RefreshCw } from '@lucide/vue';
import { bridge, isDownloadOwnerObservation, type DownloadInventory, type DownloadOwnerObservation, type DownloadTaskTarget, type DownloadTaskView, type NativeDownloadTask, type DownloadHistoryView, type DownloadHistoryRow, type DownloadOperation } from '../../bridge';
import { useUnifiedTabs } from "../../composables/useUnifiedTabs";
import { documentPathName, relativeDocumentPath } from "../../application/documentPaths.mjs";
import { canQueryDownloads, validDownloadTarget, validDownloadTaskView, validDownloadHistory, matchLiveDownloadHistory } from "../../application/browserRuntimeContract.mjs";

// 统一页签条：浏览器网页页签 + 目录页签 + 模块页签（终端/文件等）混排在同一条，
// 不区分类型 —— 点击即切换对应视图，行为与浏览器标签一致。
const layout = useLayoutStore();
const browser = useBrowserStore();
const fs = useFileStore();
const context = ref<{ id: string; kind: 'web' | 'module' } | null>(null);
// Read-only projection and actions are shared with the global shortcuts.
const tabActions = useUnifiedTabs();
const projectedTabs = tabActions.projectedTabs;
const restartTarget = ref<Awaited<ReturnType<typeof browser.inspectNativeDomainRecovery>>>(null);
const recoveryNeeded = computed(() => browser.tabNativeState === "unknown" || browser.tabRecoveryRequired);
const recoveryPanelOpen = ref(false);
const restartInspecting = ref(false);
let recoveryPanelEpoch = 0;
function closeRecoveryPanel() {
  ++recoveryPanelEpoch;
  recoveryPanelOpen.value = false;
  restartTarget.value = null;
}
watch(recoveryNeeded, needed => { if (!needed) closeRecoveryPanel(); });
function toggleRecoveryPanel() {
  if (recoveryPanelOpen.value) closeRecoveryPanel();
  else if (recoveryNeeded.value) recoveryPanelOpen.value = true;
}
async function checkTabs(allowCancellation = false) {
  if (!recoveryNeeded.value || browser.tabRecoveryBusy || restartInspecting.value) return;
  restartTarget.value = null;
  await browser.recoverNativeTabs(allowCancellation);
}
const rendererTarget = ref<Awaited<ReturnType<typeof browser.inspectRendererRecovery>>>(null);
const reopenTarget = ref<{target: NonNullable<Awaited<ReturnType<typeof browser.prepareRendererReopen>>>; address: string} | null>(null);
const reopening = ref(false);
const parkTarget = ref<Awaited<ReturnType<typeof browser.prepareRendererPark>>>(null);
const parking = ref(false);
async function prepareRendererPark() {
  const selected = context.value;
  if (!selected || selected.kind !== "web" || parking.value) return;
  const target = await browser.prepareRendererPark(selected.id);
  if (context.value !== selected) return;
  context.value = null;
  parkTarget.value = target;
}
async function confirmRendererPark() {
  const target = parkTarget.value;
  if (!target || parking.value) return;
  parking.value = true;
  try {
    parkTarget.value = null;
    await browser.parkRenderer(target);
  } finally { parking.value = false; }
}
const downloadPanelOpen = ref(false);
const downloadButton = ref<HTMLButtonElement | null>(null);
const downloadSearch = ref("");
let downloadTimer: number | null = null;
const downloadAvailable = computed(() => canQueryDownloads(browser.downloadCapability));
const downloadEntryTitle = computed(() => browser.downloadCapability.mode === "unsupported"
  ? "当前平台没有下载跟踪适配器" : downloadAvailable.value
    ? "查看原生下载任务和本机记录（逐项核对能力）" : "原生下载能力尚未确认");
const downloadPanelBusy = ref(false);
const downloadInventory = ref<DownloadInventory | null>(null);
const downloadPanelError = ref("");
let downloadPanelEpoch = 0;
const downloadSampleLabel = ref("");
const taskTarget=ref<DownloadTaskTarget|null>(null);
const taskView=ref<DownloadTaskView|null>(null);
const taskBusy=ref(false),taskNotice=ref("");
const taskConfirm=ref<{target:DownloadTaskTarget;task:NativeDownloadTask;operation:DownloadOperation}|null>(null);
let taskEpoch=0;
const savedHistory=ref<DownloadHistoryView|null>(null);
const historySession=ref("");
const taskSession=ref("");
const locatedTransfer=ref("");
const historyOrigin=ref<DownloadHistoryRow|null>(null);
const historyBusy=ref(false),historyNotice=ref(""),confirmClearHistory=ref(false);
const historyConfirm=ref<{row:DownloadHistoryRow;operation:"open_file"|"open_folder"}|null>(null);
async function executeHistoryOpen(){
  const review=historyConfirm.value;
  if(!review||!review.row.receipt_id||historyBusy.value||taskBusy.value||!downloadPanelOpen.value)return;
  if(!savedHistory.value?.rows.some(row=>row.receipt_id===review.row.receipt_id)){historyConfirm.value=null;return;}
  const epoch=downloadPanelEpoch;historyConfirm.value=null;historyBusy.value=true;
  try{await bridge.openDownloadHistory(review.row.receipt_id,review.operation);
    if(epoch===downloadPanelEpoch)historyNotice.value="已派发系统打开请求，不代表文件已成功打开。";
  }catch{if(epoch===downloadPanelEpoch)historyNotice.value="未确认打开：凭据不可用、文件已移动或修改，或系统拒绝派发。";}
  finally{historyBusy.value=false;}
}
const filteredHistory=computed(()=>(savedHistory.value?.rows || []).filter(row=>
  (row.name || "").toLocaleLowerCase().includes(downloadSearch.value.trim().toLocaleLowerCase())));
const filteredTasks=computed(()=>(taskView.value?.observation.items || []).filter(row=>
  (row.name || "").toLocaleLowerCase().includes(downloadSearch.value.trim().toLocaleLowerCase())));
async function readSavedHistory(clear=false){
  if(!downloadAvailable.value||!downloadPanelOpen.value||historyBusy.value||taskBusy.value)return;
  const epoch=downloadPanelEpoch;
  historyBusy.value=true;confirmClearHistory.value=false;historyConfirm.value=null;historyNotice.value="";
  try{
    const result=clear?await bridge.clearDownloadHistory():await bridge.inspectDownloadHistory();
    if(epoch!==downloadPanelEpoch||!downloadPanelOpen.value)return;
    const view=result.download_history;
    if(!validDownloadHistory(view))throw Error("DOWNLOAD_HISTORY_INVALID");
    savedHistory.value=view;
    historySession.value=result.epoch;
    if(clear)historyNotice.value="已清空本机保存的观察记录，不会删除文件或取消下载。";
  }catch{
    if(epoch===downloadPanelEpoch){savedHistory.value=null;historySession.value="";historyNotice.value=clear?"清空结果未确认，请重新查询。":"本机历史不可读取。";}
  }finally{historyBusy.value=false;}
}
async function readDownloadTasks(target:DownloadTaskTarget,control?:{transfer_id:string;operation:DownloadOperation},remember=false, polling=false){
  if(taskBusy.value||historyBusy.value||!downloadPanelOpen.value||!downloadAvailable.value
      ||!validDownloadTarget(target,browser.downloadCapability))return;
  const capability = browser.downloadCapability;
  const epoch=++taskEpoch;
  taskTarget.value={id:target.id,pid:target.pid,spawn_epoch:target.spawn_epoch};
  taskBusy.value=true;
  if (!polling) { taskView.value=null;taskSession.value="";taskConfirm.value=null;taskNotice.value="";locatedTransfer.value=""; }
  try{
    const result=await bridge.downloadTasks(target,control,remember);
    const view=result.download_tasks;
    if(epoch!==taskEpoch||!downloadPanelOpen.value)return;
    if(browser.downloadCapability !== capability ||
        !validDownloadTaskView(view,target,capability,!!control))throw Error("DOWNLOAD_RESULT_INVALID");
    taskView.value=view;
    taskSession.value=result.epoch;
    if(control)taskNotice.value=control.operation==="open_file"||control.operation==="open_folder"?"已向系统派发打开请求；不代表文件已成功打开。":"原生控制已派发，以下为当前观察状态；操作结果尚需核对。";
    if(remember||control?.operation==="retain_destination"){
      taskNotice.value=result.download_history_saved===true?"已将本次原生观察保存到本机历史。":"本次观察已返回，但历史保存未确认；请重新查询历史。";
      savedHistory.value=null;
    }
  }catch{
    if(epoch===taskEpoch){taskView.value=null;taskSession.value="";taskNotice.value=control?"下载操作结果未确认；不会自动重试，请先重新读取原任务。":"原生下载对象暂不可用，请重新查询。";}
  }finally{taskBusy.value=false;}
}
function historyTarget(row:DownloadHistoryRow):DownloadTaskTarget|null {
  if(!downloadAvailable.value||!historySession.value||row.session!==historySession.value||!validDownloadTarget(row,browser.downloadCapability))return null;
  if(browser.downloadCapability.mode==="embedded")return browser.tabs.some(tab=>tab.id===row.id)?{id:row.id}:null;
  const owner=downloadInventory.value?.live.find(item=>item.id===row.id&&item.pid===row.pid&&item.spawn_epoch===row.spawn_epoch&&item.connection_current);
  return owner?{id:owner.id,pid:owner.pid,spawn_epoch:owner.spawn_epoch}:null;
}
async function locateHistory(row:DownloadHistoryRow){
  if(taskBusy.value||downloadPanelBusy.value||historyBusy.value||taskConfirm.value)return;
  const target=historyTarget(row);
  if(!target){historyNotice.value="原下载宿主已退出或身份无法确认，不能从历史推断文件路径。";return;}
  const epoch=downloadPanelEpoch;
  historyOrigin.value=row;
  historyNotice.value="正在核对原生下载对象…";
  await readDownloadTasks(target);
  if(epoch!==downloadPanelEpoch||!downloadPanelOpen.value||historyOrigin.value!==row)return;
  const item=matchLiveDownloadHistory(row,taskView.value,taskSession.value,browser.downloadCapability);
  historyOrigin.value=null;
  if(!item){historyNotice.value="未找到完全相同的原生下载对象；未打开任何文件。";return;}
  locatedTransfer.value=item.transfer_id;
  historyNotice.value="已定位原生下载项；仅可使用该项当前返回的打开操作。";
  await nextTick();
  const itemEl=Array.from(document.querySelectorAll<HTMLElement>("#native-download-panel [data-download-transfer]")).find(node=>node.dataset.downloadTransfer===item.transfer_id);
  itemEl?.scrollIntoView({block:"nearest"});
  itemEl?.focus({preventScroll:true});
}
function confirmTask(row:NativeDownloadTask,operation:DownloadOperation){
  if(!downloadAvailable.value||!taskTarget.value||!taskView.value||taskBusy.value||downloadPanelBusy.value
      ||!validDownloadTaskView(taskView.value,taskTarget.value,browser.downloadCapability,taskView.value.observation.control_dispatched)
      ||!taskView.value.observation.items.some(item=>item.transfer_id===row.transfer_id&&item.controls.includes(operation)))return;
  taskConfirm.value={target:{...taskTarget.value},task:{...row},operation};
}
function executeTaskControl(){
  const reviewed=taskConfirm.value;
  taskConfirm.value=null;
  if(reviewed&&!taskBusy.value&&!downloadPanelBusy.value&&downloadAvailable.value
      &&taskTarget.value&&taskView.value
      &&validDownloadTaskView(taskView.value,reviewed.target,browser.downloadCapability,taskView.value.observation.control_dispatched)
      &&taskView.value.observation.items.some(item=>item.transfer_id===reviewed.task.transfer_id&&item.controls.includes(reviewed.operation))){
    void readDownloadTasks(reviewed.target,{transfer_id:reviewed.task.transfer_id,operation:reviewed.operation});
  }
}
const transferLabels:Record<string,string>={in_progress:"下载中",paused:"已暂停",interrupted:"已中断",completed:"已完成",cancelled:"已取消",failed:"失败",unknown:"未知"};
const controlLabels:Record<DownloadOperation,string>={pause:"暂停",resume:"继续",cancel:"取消",open_file:"打开文件",open_folder:"打开所在文件夹",retain_destination:"保存跨重启打开凭据"};
async function refreshDownloadInventory(sample?: DownloadOwnerObservation) {
  if (downloadPanelBusy.value || taskBusy.value || historyBusy.value || !downloadPanelOpen.value
      || browser.downloadCapability.mode !== "isolated") return;
  // A fresh owner inventory invalidates any task/control review obtained
  // against the previous inventory. The native operation is never replayed.
  ++taskEpoch;taskTarget.value=null;taskView.value=null;taskConfirm.value=null;taskNotice.value="";
  const epoch = ++downloadPanelEpoch;
  downloadPanelBusy.value = true;
  downloadInventory.value = null;
  downloadPanelError.value = "";
  downloadSampleLabel.value = "";
  try {
    const view = sample ? await bridge.sampleDownload(sample) : await bridge.inspectDownloadInventory();
    if (epoch !== downloadPanelEpoch || !downloadPanelOpen.value) return;
    const data = view.download_inventory;
    if (!data || !Array.isArray(data.live) || !Array.isArray(data.retiring) || !Array.isArray(data.retired)
        || data.retired_limit !== 128 || data.retired.length > 128
        || data.live.some(row => !isDownloadOwnerObservation(row) || row.phase !== "live")
        || data.retiring.some(row => !isDownloadOwnerObservation(row) || row.phase !== "owner_retiring")
        || data.retired.some(row => !isDownloadOwnerObservation(row) || row.phase !== "owner_retired")
        || new Set(data.live.map(row => row.id)).size !== data.live.length) {
      throw new Error("invalid download inventory");
    }
    const all = [...data.live, ...data.retiring, ...data.retired];
    if (new Set(all.map(row => row.id + ":" + row.pid + ":" + row.spawn_epoch)).size !== all.length) {
      throw new Error("duplicate download owner");
    }
    if (sample && !data.live.some(row => row.id === sample.id && row.pid === sample.pid
        && row.spawn_epoch === sample.spawn_epoch && row.connection_current && row.requested !== null)) {
      throw new Error("sample owner changed");
    }
    downloadInventory.value = data;
    if (sample) downloadSampleLabel.value = sample.id + "：已主动采样本次宿主的累计下载回调；不代表最终下载状态。";
  } catch {
    if (epoch === downloadPanelEpoch) downloadPanelError.value = sample
      ? "指定原生宿主采样未确认；可能已更换、忙碌或退出，请重新查询。"
      : "原生下载观察暂不可核实，请手动重新查询。";
  } finally {
    downloadPanelBusy.value = false;
    if (epoch !== downloadPanelEpoch && downloadPanelOpen.value) void refreshDownloadInventory();
    else if (!sample && epoch === downloadPanelEpoch && downloadPanelOpen.value && downloadInventory.value) {
      const active = downloadInventory.value.live.find(row => row.id === browser.activeTabId && row.connection_current);
      if (active && validDownloadTarget(active,browser.downloadCapability)) void readDownloadTasks(active);
    }
  }
}
function toggleDownloadInventory() {
  if (!downloadPanelOpen.value && !downloadAvailable.value) return;
  downloadPanelOpen.value = !downloadPanelOpen.value;
  if (downloadPanelOpen.value) {
    if (browser.downloadCapability.mode === "isolated") void refreshDownloadInventory();
    else if (browser.tabs.some(tab => tab.id === browser.activeTabId) && !taskBusy.value) {
      void readDownloadTasks({id: browser.activeTabId});
    }
  } else {
    ++taskEpoch;taskTarget.value=null;taskView.value=null;taskConfirm.value=null;taskNotice.value="";
    ++downloadPanelEpoch;
    savedHistory.value=null;historySession.value="";taskSession.value="";locatedTransfer.value="";historyOrigin.value=null;historyNotice.value="";confirmClearHistory.value=false;historyConfirm.value=null;
    downloadInventory.value = null;
    // Keep the unresolved native request's single-flight ownership until
    // it actually settles. A reopened panel can refresh after settlement.
    downloadPanelError.value = "";
    downloadSearch.value = "";
  }
}
function closeDownloads() {
  if (!downloadPanelOpen.value) return;
  toggleDownloadInventory();
  void nextTick(() => downloadButton.value?.focus());
}
function selectDownloadSource(id: string) {
  if (!id || taskBusy.value || downloadPanelBusy.value || historyBusy.value) return;
  if (browser.downloadCapability.mode === "embedded") {
    if (browser.tabs.some(tab => tab.id === id)) void readDownloadTasks({id});
  } else {
    const row = downloadInventory.value?.live.find(item => item.id === id && item.connection_current);
    if (row) void readDownloadTasks(row);
  }
}
function downloadSourceName(id: string) {
  const tab = browser.tabs.find(item => item.id === id);
  return tab?.title || tab?.url || "网页 " + id;
}
function downloadBytes(value: string | null): string {
  if (value === null) return "未知";
  let size = Number(value), unit = 0;
  if (!Number.isFinite(size) || size < 0) return "未知";
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++; }
  return (unit === 0 ? String(size) : size.toFixed(size >= 100 ? 0 : 1)) + " " + units[unit];
}
function stopDownloadPolling() {
  if (downloadTimer !== null) window.clearInterval(downloadTimer);
  downloadTimer = null;
}
watch(downloadPanelOpen, open => {
  stopDownloadPolling();
  if (open) downloadTimer = window.setInterval(() => {
    if (document.hidden || !downloadPanelOpen.value || taskBusy.value || downloadPanelBusy.value || historyBusy.value || taskConfirm.value || historyConfirm.value || confirmClearHistory.value || taskNotice.value) return;
    const target = taskTarget.value;
    if (target && taskView.value?.observation.items.some(row => row.state === "in_progress")) void readDownloadTasks(target,undefined,false,true);
  }, 2000);
});
onUnmounted(() => { stopDownloadPolling(); ++taskEpoch; ++downloadPanelEpoch; });
watch(() => browser.downloadCapability, () => {
  if (downloadPanelOpen.value) toggleDownloadInventory();
}, {flush:"sync"});
const downloadRows = computed(() => downloadInventory.value
  ? [...downloadInventory.value.live, ...downloadInventory.value.retiring, ...downloadInventory.value.retired] : []);
function downloadLabel(row: DownloadOwnerObservation) {
  if (row.requested === null) return "尚无可信计数；结果待核对";
  const counts = `请求 ${row.requested} / 成功回调 ${row.succeeded} / 失败回调 ${row.failed}`;
  const pending = row.observed_unfinished === null ? "计数无法对账" : `未完成观察 ${row.observed_unfinished}`;
  return counts + "；" + pending + (row.phase !== "live" || !row.connection_current ? "；最终结果未知" : "；非逐项完成回执");
}
async function prepareRendererReopen() {
  const selected = context.value;
  if (!selected || selected.kind !== 'web') return;
  const reviewed = await browser.prepareRendererReopen(selected.id);
  if (context.value !== selected) return;
  context.value = null;
  if (reviewed) reopenTarget.value = { target: reviewed, address: "about:blank" };
}
async function confirmRendererReopen() {
  const target = reopenTarget.value;
  if (!target || reopening.value) return;
  reopening.value = true;
  try {
    // Consume one confirmation. A failed or stale review must be reopened,
    // not silently rebound to a newly absent native incarnation.
    reopenTarget.value = null;
    await browser.reopenRenderer(target.target, target.address);
  } finally {
    reopening.value = false;
  }
}
async function prepareRendererRetire() {
  const selected = context.value;
  if (!selected || selected.kind !== 'web') return;
  const target = await browser.inspectRendererRecovery(selected.id);
  // The menu may have been switched while the native read was outstanding.
  if (context.value === selected) {
    rendererTarget.value = target;
    context.value = null;
  }
}
async function confirmRendererRetire() {
  const target = rendererTarget.value;
  rendererTarget.value = null;
  if (target) await browser.retireRenderer(target);
}
async function prepareDomainRestart() {
  if (!recoveryPanelOpen.value || !recoveryNeeded.value || restartInspecting.value || browser.tabRecoveryBusy) return;
  const epoch = recoveryPanelEpoch;
  restartInspecting.value = true;
  restartTarget.value = null;
  try {
    const target = await browser.inspectNativeDomainRecovery();
    if (epoch === recoveryPanelEpoch && recoveryPanelOpen.value && recoveryNeeded.value) {
      restartTarget.value = target;
    }
  } finally {
    restartInspecting.value = false;
  }
}
async function confirmDomainRestart() {
  const target = restartTarget.value;
  restartTarget.value = null;
  if (target && recoveryPanelOpen.value && recoveryNeeded.value && !restartInspecting.value) {
    await browser.requestNativeDomainRecovery(target);
  }
}

// Resolve the native window only after an explicit user action so a browser/dev
// preview can render the shell even when Tauri APIs are unavailable.
async function minimizeWindow() {
  try { await getCurrentWindow().minimize(); } catch { /* browser preview */ }
}

async function toggleWindowMaximize() {
  try { await getCurrentWindow().toggleMaximize(); } catch { /* browser preview */ }
}

async function closeWindow() {
  try { await getCurrentWindow().close(); } catch { /* browser preview */ }
}

async function startWindowDrag(event: MouseEvent) {
  if (event.button !== 0) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest("button, .tab, input, select, textarea, a")) return;
  // One native request per press. Do not also register pointerdown or Tauri's
  // document-level data-tauri-drag-region handler on this titlebar.
  event.preventDefault();
  event.stopPropagation();
  try {
    if (event.detail === 2) await getCurrentWindow().toggleMaximize();
    else await getCurrentWindow().startDragging();
  } catch {
    layout.showToast("窗口拖动失败，请完全退出旧客户端后重新启动");
  }
}
async function closeContext(others = false) {
  const target = context.value;
  context.value = null;
  if (!target) return;
  const key = `${target.kind}:${target.id}`;
  if (others) await tabActions.closeOthers(key);
  else await tabActions.close(key);
}

// 当前右键页签若是本地目录/文件（module 类且带 path），返回其绝对路径，否则 null
const contextPath = computed(() => {
  const c = context.value;
  if (!c || c.kind !== 'module') return null;
  const t = layout.modTabs.find((x) => x.id === c.id);
  return t?.path ?? null;
});

// 相对路径：相对到命中的最长“起始目录”前缀；无匹配时退化为文件名
function relativeOf(abs: string): string {
  let best: string | null = null;
  for (const dir of fs.startDirs || []) {
    try {
      const relative = relativeDocumentPath(dir.path, abs);
      if (relative !== null && (best === null || relative.length < best.length)) best = relative;
    } catch {
      // An unsupported historical start-directory entry cannot match this file.
    }
  }
  return best === null ? documentPathName(abs) : best || ".";
}

async function revealHere() {
  const p = contextPath.value;
  context.value = null;
  if (!p) return;
  try {
    await bridge.revealPath(p);
  } catch (e: any) {
    layout.showToast("打开目录失败：" + (e?.message ?? e));
  }
}

async function copyContextPath(kind: "absolute" | "relative") {
  const p = contextPath.value;
  context.value = null;
  if (!p) return;
  const relative = kind === "relative";
  let value = p;
  if (relative) {
    try {
      value = relativeOf(p);
    } catch {
      layout.showToast("无法生成相对路径，请尝试复制绝对路径");
      return;
    }
  }
  try {
    await bridge.clipboardWrite(value);
  } catch {
    layout.showToast("无法写入系统剪贴板，请重试");
    return;
  }
  layout.showToast(relative ? "已复制相对路径" : "已复制绝对路径");
}

function copyAbsPath() {
  return copyContextPath("absolute");
}

function copyRelPath() {
  return copyContextPath("relative");
}

function activateProjectedTab(tab: { key: string }) {
  void tabActions.activate(tab.key);
}
function closeProjectedTab(tab: { key: string }) {
  void tabActions.close(tab.key);
}
async function newTab() {
  try {
    if (!await browser.tabNew()) layout.showToast("未打开新页签：浏览器尚未就绪，或操作已被其他视图取代。");
  } catch {
    layout.showToast(browser.tabRecoveryRequired ? "浏览器状态未确认，请先检查页签状态。" : "新建页签失败，请检查浏览器状态后重试。");
  }
}
</script>

<template>
  <div class="tabbar unified" @mousedown="startWindowDrag">
    <div class="tab-strip">
    <!-- Unified logical tabs, not a native WebView lifecycle replacement. -->
    <div
      v-for="tab in projectedTabs"
      :key="tab.key"
      :class="['tab', {active:tab.active}]"
      @click="activateProjectedTab(tab)"
      @contextmenu.prevent="context = { id: tab.id, kind: tab.kind === 'web' ? 'web' : 'module' }"
      :title="tab.kind === 'web' ? [tab.title, browser.rendererStateLabel(tab.id), browser.rendererVisibilityLabel(tab.id), browser.rendererDownloadLabel(tab.id)].filter(Boolean).join(' · ') : (tab.path || tab.title)"
    >
      <Globe v-if="tab.kind === 'web'" class="tab-ic" :size="15"/>
      <span v-else class="tab-ic">{{ tab.icon }}</span>
      <span class="tab-title">{{ tab.title }}</span>
      <span v-if="tab.kind === 'web' && browser.rendererStateLabel(tab.id)" class="renderer-state" role="status">{{ browser.rendererStateLabel(tab.id) }}</span>
      <span v-else-if="tab.kind === 'web' && browser.rendererDownloadLabel(tab.id)" class="renderer-state" role="status">{{ browser.rendererDownloadLabel(tab.id) }}</span>
      <button class="tab-close" @click.stop="closeProjectedTab(tab)" title="关闭"><X :size="14"/></button>
    </div>
    <button class="tab-new" @click="newTab" title="新建页签"><Plus :size="18"/></button>
    </div>
    <button v-if="recoveryNeeded" class="native-recovery"
      :aria-expanded="recoveryPanelOpen" aria-controls="browser-recovery-panel"
      @click.stop="toggleRecoveryPanel" :title="browser.tabRecoveryMessage || '查看浏览器异常与恢复选项'">浏览器异常</button>
    <div class="titlebar-drag" aria-hidden="true"></div>
    <button ref="downloadButton" class="download-entry" type="button" aria-label="下载"
      :aria-expanded="downloadPanelOpen" aria-controls="native-download-panel"
      :disabled="!downloadAvailable" @click.stop="toggleDownloadInventory" :title="downloadEntryTitle"><Download :size="19" :stroke-width="1.9" aria-hidden="true"/></button>
    <div class="window-controls" aria-label="窗口控制">
      <button title="最小化" @click.stop="minimizeWindow">−</button>
      <button title="最大化或还原" @click.stop="toggleWindowMaximize">□</button>
      <button class="window-close" title="关闭窗口" @click.stop="closeWindow">×</button>
    </div>
  </div>
  <div v-if="recoveryNeeded && recoveryPanelOpen" id="browser-recovery-panel" class="tab-actions" role="group" aria-label="浏览器异常恢复">
    <strong>浏览器状态需要核对</strong>
    <span role="status">{{browser.tabRecoveryMessage || '请先检查页签状态。不会自动重放操作。'}}</span>
    <button :disabled="browser.tabRecoveryBusy || restartInspecting" @click="checkTabs(false)">检查页签状态</button>
    <button v-if="browser.tabRecoveryRequired" :disabled="browser.tabRecoveryBusy || restartInspecting"
      @click="checkTabs(true)" title="明确请求取消尚未结束的原生操作；仍需等待原生终态">请求取消未完成操作</button>
    <button v-if="browser.tabRecoveryRequired && !restartTarget" :disabled="browser.tabRecoveryBusy || restartInspecting"
      @click="prepareDomainRestart">检查可用的重启选项</button>
    <template v-if="browser.tabRecoveryRequired && restartTarget">
      <span>{{restartTarget.scope === 'renderer' ? '只回收故障页签，未保存的页内状态可能丢失。' : '将重启整个应用，未保存的会话与编辑内容可能丢失。'}}</span>
      <button :disabled="browser.tabRecoveryBusy || restartInspecting" @click="confirmDomainRestart">{{restartTarget.scope === 'renderer' ? '确认回收故障页签' : '确认重启应用'}}</button>
      <button @click="restartTarget = null">取消重启</button>
    </template>
    <button @click="closeRecoveryPanel">收起</button>
  </div>
  <!-- In-flow card, never a DOM overlay above native webviews. -->
  <section v-if="downloadPanelOpen" id="native-download-panel" class="downloads-surface" aria-label="下载管理" @keydown.esc.stop.prevent="closeDownloads">
    <div class="downloads-card">
      <header class="downloads-head">
        <div><h2>下载内容</h2><p>当前网页的下载任务与本机记录</p></div>
        <button type="button" class="download-icon" aria-label="刷新下载" title="刷新下载" :disabled="downloadPanelBusy||taskBusy||historyBusy" @click="taskTarget ? readDownloadTasks(taskTarget) : browser.downloadCapability.mode === 'isolated' ? refreshDownloadInventory() : selectDownloadSource(browser.activeTabId)"><RefreshCw :size="17" aria-hidden="true"/></button>
        <button type="button" class="download-icon" aria-label="收起下载" title="收起下载" @click="closeDownloads"><X :size="18" aria-hidden="true"/></button>
      </header>
      <div class="downloads-source">
        <label for="download-source">下载来源</label>
        <select id="download-source" :value="taskTarget?.id || ''" :disabled="downloadPanelBusy||taskBusy||historyBusy" @change="selectDownloadSource(($event.target as HTMLSelectElement).value)">
          <option value="" disabled>选择网页</option>
          <template v-if="browser.downloadCapability.mode === 'embedded'"><option v-for="tab in browser.tabs" :key="tab.id" :value="tab.id">{{tab.title || tab.url || '未命名网页'}}</option></template>
          <template v-else><option v-for="row in downloadInventory?.live || []" :key="row.id" :value="row.id" :disabled="!row.connection_current">{{downloadSourceName(row.id)}}</option></template>
        </select>
      </div>
      <input v-model="downloadSearch" class="download-search" type="search" aria-label="搜索下载文件名" placeholder="搜索文件名"/>
      <p v-if="downloadPanelBusy||taskBusy" class="downloads-state" role="status">正在读取下载内容…</p>
      <p v-else-if="downloadPanelError" class="downloads-state" role="status">{{downloadPanelError}}</p>
      <p v-if="taskNotice" class="downloads-state" role="status">{{taskNotice}}</p>
      <template v-if="taskView">
        <p v-if="taskView.observation.limited" class="downloads-state">部分较早记录已超出观察容量。</p>
        <p v-if="!filteredTasks.length" class="downloads-empty">{{downloadSearch ? '没有匹配的下载' : '当前网页暂无已观察到的下载内容'}}</p>
        <article v-for="task in filteredTasks" :key="task.transfer_id" class="download-item" :data-download-transfer="task.transfer_id" :class="{'download-located':locatedTransfer===task.transfer_id}" tabindex="-1">
          <span class="download-file-icon"><File :size="23" :stroke-width="1.5" aria-hidden="true"/></span>
          <div class="download-content">
            <strong class="download-name" :title="task.name || '未命名下载'">{{task.name || '未命名下载'}}</strong>
            <div class="download-meta">{{transferLabels[task.state] || '未知'}} · {{downloadBytes(task.received_bytes)}}<template v-if="task.total_bytes!==null"> / {{downloadBytes(task.total_bytes)}}</template><template v-if="task.progress!==null"> · {{Math.round(task.progress*100)}}%</template></div>
            <progress v-if="task.progress!==null && (task.state==='in_progress' || task.state==='paused')" class="download-progress" :value="task.progress" max="1" :aria-label="(task.name || '下载')+'的已观察进度'"/>
            <div v-if="task.state==='completed'&&!task.controls.includes('open_file')" class="download-meta">未提供可安全直接打开的文件类型；如原生路径可用，可打开所在文件夹。</div>
            <div v-if="task.controls.length" class="download-controls"><button v-for="operation in task.controls" :key="operation" type="button" :disabled="taskBusy||downloadPanelBusy||historyBusy" @click="confirmTask(task,operation)">{{controlLabels[operation]}}</button></div>
          </div>
        </article>
      </template>
      <p v-else-if="!downloadPanelBusy&&!taskBusy&&!downloadPanelError&&!taskNotice" class="downloads-empty">选择网页查看下载，或展开本机记录。</p>
      <div v-if="taskConfirm" class="download-confirm" role="group" aria-label="确认下载操作">
        <span>确认{{controlLabels[taskConfirm.operation]}} {{taskConfirm.task.name||taskConfirm.task.transfer_id}}？</span>
        <p v-if="taskConfirm.operation==='open_file'||taskConfirm.operation==='open_folder'" class="download-meta">只使用仍存活的原生下载对象；文件可能已移动。打开文件将交给系统默认应用，请确认信任该下载来源。可执行文件和快捷方式不支持直接打开。</p>
        <p v-if="taskConfirm.operation==='retain_destination'" class="download-meta">保存原生路径和文件身份摘要到系统密钥库，限 64 MiB；文件变化后拒绝打开。</p>
        <button type="button" :disabled="taskBusy||downloadPanelBusy||historyBusy" @click="executeTaskControl">确认执行</button><button type="button" @click="taskConfirm=null">返回</button>
      </div>
      <div v-if="taskTarget" class="download-controls download-save"><button type="button" :disabled="taskBusy||historyBusy||downloadPanelBusy" @click="readDownloadTasks(taskTarget,undefined,true)">保存当前观察到本机</button></div>
      <details class="download-section">
        <summary>本机下载记录</summary>
        <p class="download-meta">手动保存的观察可定位原会话下载项；明确保存打开凭据后，重启仍可核对原文件并打开。清空不会删除文件。</p>
        <div class="download-controls">
          <button :disabled="historyBusy||taskBusy||downloadPanelBusy" @click="readSavedHistory()">查看记录</button>
          <button :disabled="historyBusy||taskBusy||downloadPanelBusy" @click="confirmClearHistory=true">清空记录</button>
          <template v-if="confirmClearHistory"><span>确定清空本机观察？</span><button :disabled="historyBusy||taskBusy||downloadPanelBusy" @click="readSavedHistory(true)">确认清空</button><button @click="confirmClearHistory=false">返回</button></template>
        </div>
        <div v-if="historyConfirm" class="download-confirm" role="group" aria-label="确认历史文件操作"><span>确认{{controlLabels[historyConfirm.operation]}} {{historyConfirm.row.name}}？请确认信任该文件。</span><button :disabled="historyBusy||taskBusy" @click="executeHistoryOpen">确认执行</button><button @click="historyConfirm=null">返回</button></div>
        <span v-if="historyBusy" role="status">正在读取本机记录…</span><span v-if="historyNotice" role="status">{{historyNotice}}</span>
        <template v-if="savedHistory">
          <p v-if="!filteredHistory.length" class="downloads-empty">{{downloadSearch ? '没有匹配的历史' : '暂无已保存记录'}}</p>
          <article v-for="row in filteredHistory" :key="row.session+':'+row.id+':'+row.pid+':'+row.spawn_epoch+':'+row.transfer_id" class="download-item">
            <span class="download-file-icon"><File :size="21" aria-hidden="true"/></span><div class="download-content"><strong class="download-name">{{row.name||'未命名下载'}}</strong><div class="download-meta">{{transferLabels[row.state]||'未知'}} · {{downloadBytes(row.received_bytes)}} · {{new Date(row.observed_at_ms).toLocaleString()}}</div>
              <div v-if="historyTarget(row)" class="download-controls"><button :disabled="taskBusy||downloadPanelBusy||historyBusy||!!taskConfirm" @click="locateHistory(row)">定位下载项</button></div>
              <div v-if="row.receipt_id" class="download-controls">
                <button v-if="/\.(txt|md|pdf|png|jpe?g|gif|webp|bmp|mp3|wav|flac|ogg|mp4|mkv|webm)$/i.test(row.name||'')" :disabled="taskBusy||historyBusy||downloadPanelBusy" @click="historyConfirm={row,operation:'open_file'}">打开已保存文件</button>
                <button :disabled="taskBusy||historyBusy||downloadPanelBusy" @click="historyConfirm={row,operation:'open_folder'}">打开所在文件夹</button>
              </div>
              <div v-else-if="!historyTarget(row)" class="download-meta">原宿主未确认；仅保留观察记录。</div></div>
          </article>
        </template>
      </details>
      <details class="download-section">
        <summary>高级 · 下载诊断</summary>
        <p class="download-meta">仅来自原生观察，不自动保存 URL 或路径；宿主退出后无法控制原任务。{{taskView?.observation.platform==='linux'?' WebKitGTK 仅提供原生取消，不提供暂停/继续。':''}}</p>
        <button v-if="browser.downloadCapability.mode === 'isolated'" :disabled="downloadPanelBusy||taskBusy||historyBusy" @click="refreshDownloadInventory()">重新查询宿主</button>
        <p v-if="downloadInventory" class="download-meta">当前宿主 {{downloadInventory.live.length}} / 回收中 {{downloadInventory.retiring.length}} / 最近回收 {{downloadInventory.retired.length}}（最多 128）</p>
        <p v-if="downloadSampleLabel" role="status">{{downloadSampleLabel}}</p>
        <div v-if="downloadInventory" class="download-owner-list">
        <div v-if="!downloadRows.length">暂无宿主观察</div>
        <div v-for="row in downloadRows" :key="row.phase + ':' + row.id + ':' + row.pid + ':' + row.spawn_epoch">
          <strong>{{row.id}} · {{row.phase === 'live' ? '当前宿主' : row.phase === 'owner_retiring' ? '回收中' : '已回收'}}</strong>
          <span>{{downloadLabel(row)}}</span>
          <button v-if="row.phase === 'live'" :disabled="downloadPanelBusy||taskBusy" @click="refreshDownloadInventory(row)">主动采样</button>
          <button v-if="row.phase === 'live'" :disabled="taskBusy||downloadPanelBusy" @click="readDownloadTasks(row)">逐项任务</button>
        </div>
      </div>
      </details>
    </div>
  </section>
  <div v-if="context" class="tab-actions" role="menu" @keydown.esc="context = null">
    <button role="menuitem" @click="closeContext()">关闭</button>
    <button role="menuitem" @click="closeContext(true)">关闭其他</button>
    <button v-if="context.kind === 'web' && browser.isolatedRendererMode" role="menuitem" @click="prepareRendererRetire">核对并恢复独立页签</button>
    <button v-if="context.kind === 'web' && browser.isolatedRendererMode" role="menuitem" :disabled="parking" @click="prepareRendererPark">休眠后台页签（网址及滚动位置）</button>
    <button v-if="context.kind === 'web' && browser.isolatedRendererMode" role="menuitem" @click="prepareRendererReopen">更换故障页签恢复地址</button>
    <template v-if="contextPath">
      <span class="tab-actions-sep" aria-hidden="true"></span>
      <button role="menuitem" @click="revealHere">在文件管理器中显示</button>
      <button role="menuitem" @click="copyAbsPath">复制绝对路径</button>
      <button role="menuitem" @click="copyRelPath">复制相对路径</button>
    </template>
    <button role="menuitem" @click="context = null">取消</button>
  </div>
  <div v-if="parkTarget" class="tab-actions" role="group" aria-label="独立页签休眠确认">
    <span>休眠 {{parkTarget.target.id}}：保留当前网址及有限滚动位置；检测到编辑、媒体、复杂嵌入或未完成下载时拒绝。表单、历史、脚本及未保存内容不保证恢复。</span>
    <span class="park-address">{{parkTarget.address}}</span>
    <button :disabled="parking || browser.tabRecoveryBusy || browser.tabRecoveryRequired" @click="confirmRendererPark">确认休眠</button>
    <button :disabled="parking" @click="parkTarget = null">取消</button>
  </div>
  <form v-if="reopenTarget" class="tab-actions" aria-label="独立页签新地址恢复" @submit.prevent="confirmRendererReopen">
    <span>在原逻辑页签 {{ reopenTarget.target.id }} 打开新地址，不恢复原页面内容。</span>
    <input v-model="reopenTarget.address" aria-label="完整恢复地址" :disabled="reopening" maxlength="8192" required />
    <button type="submit" :disabled="reopening || browser.tabRecoveryBusy || browser.tabRecoveryRequired || !reopenTarget.address.trim()">确认重开</button>
    <button type="button" :disabled="reopening" @click="reopenTarget = null">取消</button>
  </form>
  <div v-if="rendererTarget" class="tab-actions" role="group" aria-label="独立页签恢复确认">
    <span>回收 {{ rendererTarget.id }} 的原生进程？页内未保存状态可能丢失，不会自动重放原操作。</span>
    <button :disabled="browser.tabRecoveryBusy || browser.tabRecoveryRequired" @click="confirmRendererRetire">确认回收</button>
    <button @click="rendererTarget = null">取消</button>
  </div>
</template>

<style scoped>
.download-located{outline:2px solid var(--accent,#4285f4);outline-offset:-2px}

.park-address {max-width:100%;overflow-wrap:anywhere;font-size:12px;color:#667085}
.download-owner-list {flex-basis:100%;max-height:200px;overflow:auto;font-size:12px;display:grid;gap:4px}
.download-owner-list>div {display:flex;flex-wrap:wrap;gap:8px;padding:3px 0;border-bottom:1px solid #e5e6eb}
.tab-actions { display:flex; flex-wrap:wrap; align-items:center; flex:none; gap:6px; padding:4px 8px; background:#f2f4f6; border-bottom:1px solid #e5e6eb; }
.tab-actions button { border:1px solid #d5dbe7; background:#fff; color:#4e5969; font-size:12px; padding:3px 8px; border-radius:5px; cursor:pointer; }
.tab-actions button:hover { background:#eef1f6; color:#2b6cb0; }
.tab-actions button:disabled { color:#bbb; cursor:not-allowed; }
.tab-actions-sep { width:1px; align-self:stretch; background:#d5dbe7; margin:0 2px; }
.unified {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  padding: 3px 6px 0;
  background:var(--chrome-frame,#e8eaed);
  border-bottom: 0;
  flex-shrink: 0;
  overflow-x: hidden;
  overflow-y: hidden;
  /* 页签超出时仍支持滚轮/触控板横向滚动，但不显示系统横向轨道。 */
  scrollbar-width: none;
  -ms-overflow-style: none;
  min-height: 42px;
  cursor: default;
}
.unified::-webkit-scrollbar { display: none; }
.tab-strip{display:flex;align-items:flex-end;gap:3px;flex:0 1 auto;min-width:0;overflow-x:auto;overflow-y:hidden;scrollbar-width:none}
.tab-strip::-webkit-scrollbar{display:none}
.native-recovery{flex:none;margin:4px;padding:4px 8px;border:1px solid #a97927;border-radius:4px;background:transparent;color:var(--chrome-text,#3c4043);cursor:pointer}
.renderer-state{flex:none;font-size:10px;color:#a97927;white-space:nowrap}
.download-entry{flex:none;align-self:center;margin:0 5px;width:30px;height:30px;padding:0;display:grid;place-items:center;border:0;border-radius:50%;background:transparent;color:var(--chrome-text,#3c4043);cursor:pointer}
.download-entry:hover:not(:disabled),.download-entry[aria-expanded="true"]{background:var(--chrome-hover,#dfe3e8)}
.download-entry:disabled{opacity:.38;cursor:default}
.download-entry:focus-visible,.downloads-card :is(button,select,summary,input):focus-visible{outline:2px solid var(--home-accent,#2b6cb0);outline-offset:2px}
:global(.shell-compact) .download-entry{width:25px;height:25px;margin:0 4px}
.downloads-surface{flex:none;display:flex;justify-content:flex-end;max-height:min(380px,46vh);padding:7px 12px;background:var(--chrome-frame,#e8eaed);border-bottom:1px solid var(--chrome-border,#dadce0);overflow:hidden}
.downloads-card{width:min(100%,440px);min-height:0;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px;border:1px solid var(--chrome-border,#dadce0);border-radius:16px;background:var(--chrome-toolbar,#fff);color:var(--chrome-text,#202124);box-shadow:0 2px 8px #00000012;font-size:13px}
.downloads-card>*{flex-shrink:0}
.downloads-head{display:flex;align-items:flex-start;gap:4px}
.downloads-head>div{flex:1;min-width:0}
.downloads-head h2{font-size:17px;font-weight:600;margin:0}
.downloads-head p,.download-meta,.downloads-state,.downloads-empty{font-size:12px;color:var(--chrome-muted,#70757a);margin:4px 0;overflow-wrap:anywhere}
.download-icon{width:30px;height:30px;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:transparent;color:inherit}
.download-icon:hover:not(:disabled){background:var(--chrome-hover,#e8eaed)}
.downloads-source{display:flex;align-items:center;gap:10px;color:var(--chrome-muted,#70757a)}
.downloads-source label{flex:none;font-size:12px}
.downloads-source select,.download-search{min-width:0;max-width:100%;padding:7px 9px;border:1px solid var(--chrome-border,#dadce0);border-radius:8px;background:var(--chrome-address,#f1f3f4);color:var(--chrome-text,#202124)}
.downloads-source select{flex:1}
.download-search{width:100%}
.download-item{display:flex;align-items:flex-start;gap:12px;padding:10px 2px;border-bottom:1px solid var(--chrome-border,#dadce0)}
.download-file-icon{flex:none;width:34px;height:34px;display:grid;place-items:center;border-radius:8px;background:var(--chrome-address,#f1f3f4);color:var(--chrome-muted,#70757a)}
.download-content{flex:1;min-width:0}
.download-name{display:block;font-weight:550;overflow-wrap:anywhere}
.download-progress{display:block;width:100%;height:6px;accent-color:var(--home-accent,#1a73e8);margin:9px 0 4px}
.download-controls,.download-confirm{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.download-controls button,.download-confirm button,.download-owner-list button{padding:5px 9px;font:inherit;font-size:12px;border:1px solid var(--chrome-border,#dadce0);border-radius:16px;background:transparent;color:var(--chrome-text,#3c4043)}
.download-controls button:hover:not(:disabled),.download-confirm button:hover:not(:disabled),.download-owner-list button:hover:not(:disabled){background:var(--chrome-hover,#e8eaed)}
.downloads-card button:disabled{opacity:.45;cursor:not-allowed}
.download-confirm{padding:9px;border:1px solid var(--chrome-border,#dadce0);border-radius:9px}
.download-confirm span{flex-basis:100%;overflow-wrap:anywhere}
.download-save{justify-content:flex-end}
.download-section{padding-top:9px;border-top:1px solid var(--chrome-border,#dadce0)}
.download-section summary{cursor:pointer;font-weight:550}
.download-owner-list>div{border-color:var(--chrome-border,#dadce0)}
.titlebar-drag { flex: 1; min-width: 24px; align-self: stretch; cursor: default; }
.window-controls { display: flex; flex: none; align-items: stretch; align-self:stretch; margin: -3px -6px 0 0; }
.window-controls button { width: 42px; border: 0; border-radius: 0; background: transparent; display: grid; place-items: center; color:var(--chrome-text,#3c4043); cursor: pointer; }
.window-controls button:hover { background: #dfe5ed; color: #1d2939; }
.window-controls .window-close:hover { background: #d64545; color: #fff; }
.tab {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  width:210px;
  max-width:240px;
  min-width:96px;
  height:35px;
  box-sizing:border-box;
  border:0;
  background:transparent;
  color:var(--chrome-text,#3c4043);
  border-radius:10px 10px 0 0;
  padding:0 10px 0 14px;
  font:13px system-ui,sans-serif;
  cursor: pointer;
  white-space: nowrap;
}
.tab.active {
  background:var(--chrome-toolbar,#fff);
  color:var(--chrome-text,#202124);
  font-weight:400;
}
.tab:not(.active):hover{background:var(--chrome-hover,#dfe3e8)}
.tab-ic {
  font-size: 11px;
  flex-shrink: 0;
}
.tab-title {
  flex:1;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.tab-close {
  border: none;
  background: transparent;
  color:var(--chrome-text,#5f6368);
  font-size: 10px;
  padding: 0;
  width:20px;height:20px;display:grid;place-items:center;
  border-radius:50%;
  cursor: pointer;
  flex-shrink: 0;
}
.tab-close:hover {
  color: #c33;
  background: #f0f0f0;
}
.tab-new {
  border: none;
  background: transparent;
  color: #4e5969;
  font-size: 14px;
  padding: 2px 8px;
  border-radius: 5px;
  cursor: pointer;
  flex-shrink: 0;
}
.tab-new:hover {
  background: #e3e8f0;
}
</style>
