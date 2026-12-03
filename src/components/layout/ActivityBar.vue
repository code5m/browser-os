<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  useLayoutStore,
  TOP_NAV_ITEMS,
  nextNavIndex,
} from "../../stores/useLayoutStore";
import { useBrowserStore } from "../../capabilities/browser/public";
import { useAppsStore } from "../../capabilities/apps/public";
import { useTerminalStore } from "../../capabilities/terminal/public";
import { useWorkspaceStore } from "../../capabilities/workspace/public";
import { useArtifactStore } from "../../capabilities/workspace/public";
import { useFileStore } from "../../capabilities/workspace/public";
import { addHomeDirectoryShortcut } from "../../capabilities/home/public";
import { redactSecrets } from "../../utils/redact";
import { filterOmnibox, isLocalPath, safeRecentDirs, type OmniboxItem } from "../../utils/omniboxSuggestions";
import { bridge } from "../../bridge";
import { projectCaptureCapabilities, captureModeAvailable, nativeErrorMessage, type CaptureCapabilities } from "../../application/platformDiagnostics.mjs";
import { contributionRegistry } from "../../capability/contribution/registry";
import { CONTRIBUTION_SLOTS } from "../../capability/contribution/types";
import { ArrowLeft, ArrowRight, RotateCw, House, Ellipsis, SlidersHorizontal, ChevronDown, Camera } from '@lucide/vue';
import { createNativeMenu, menuAnchor, type NativeMenuEntry } from '../../composables/nativeMenu';

const layout = useLayoutStore();
const browser = useBrowserStore();
const capturingPage = ref(false);
const captureCapabilities = ref<CaptureCapabilities | null>(null);
let capabilityRead: Promise<void> | null = null;
function refreshCaptureCapabilities() {
  if (capabilityRead) return capabilityRead;
  capabilityRead = bridge.inspectCapture().then(view => {
    captureCapabilities.value = projectCaptureCapabilities(view.capabilities);
  }).catch(() => { captureCapabilities.value = null; }).finally(() => { capabilityRead = null; });
  return capabilityRead;
}
const captureCurrentAvailable = computed(() => captureModeAvailable(captureCapabilities.value,"current_document"));
const captureIndependentAvailable = computed(() => captureModeAvailable(captureCapabilities.value,"independent_address"));
const captureInteractiveAvailable = computed(() => captureModeAvailable(captureCapabilities.value,"interactive_address"));
const captureTitle = computed(() => !captureCapabilities.value ? "截图能力未确认；打开更多菜单重新查询" : !captureCurrentAvailable.value ? "当前平台不支持安全截图" : `尽力截取完整网页；最大 ${captureCapabilities.value.max_dimension_px} 像素边长`);
async function captureCurrentPage(independent = false, interactive = false) {
  const id = browser.activeTabId;
  const address = browser.url;
  if (!id || capturingPage.value || layout.mainView !== 'browser') return;
  capturingPage.value = true;
  try {
    await refreshCaptureCapabilities();
    if (id !== browser.activeTabId || address !== browser.url || layout.mainView !== "browser") return;
    const mode = interactive ? "interactive_address" : independent ? "independent_address" : "current_document";
    if (!captureModeAvailable(captureCapabilities.value,mode)) {
      layout.showToast(captureCapabilities.value ? "当前平台不支持此截图方式" : "截图能力未确认，请重新查询");
      return;
    }
    if(interactive)layout.showToast('请在独立窗口登录并打开目标页面，加载完成后回到主窗口菜单，选择“已登录，截取独立窗口当前页”。临时会话最长等待10分钟。');
    const path = interactive
      ? await bridge.captureInteractiveAddress(id,address)
      : independent
        ? await bridge.captureIndependentAddress(id,address)
        : await bridge.captureFullPage(id);
    const directory = path.replace(/[\\/]webpage-[^\\/]+\.png$/, '');
    addHomeDirectoryShortcut(directory);
    layout.showToast((interactive?'独立登录截图':independent?'独立地址截图':'整页截图')+'已保存；主页已加入“截图目录”');
  } catch (error) {
    const code = String(error).match(/(?:CAPTURE|TAB_CONTROL)_[A-Z_]+/)?.[0] ?? 'CAPTURE_FAILED';
    if(code==='CAPTURE_INTERACTIVE_PROFILE_CLEANUP_FAILED'){
      layout.showToast('独立登录进程已退出，但临时登录资料清理失败；未发布截图。请查看应用日志中的保留目录。');
      return;
    }
    layout.showToast(code==='CAPTURE_RECOVERY_REQUIRED'||code==='CAPTURE_OUTCOME_UNKNOWN'||code==='TAB_CONTROL_REPLY_TIMEOUT'
      ? '截图状态未确认，请通过菜单查询或取消截图任务；不会自动重试。'
      : nativeErrorMessage(code, (interactive?'独立登录截图失败：':independent?'独立地址截图失败：':'整页截图失败：') + code));
  } finally { capturingPage.value = false; }
}
async function recoverCapture() {
  try {
    let view=await bridge.inspectCapture();
    if(!view.receipt) view=await bridge.fenceCapture(view.epoch,view.next_sequence);
    const receipt=view.receipt??view.last_completed;
    if(!receipt){layout.showToast('没有待恢复的截图任务');return;}
    if(!['succeeded','failed','cancelled'].includes(receipt.phase)){
      if(receipt.mode==='interactive_address'&&view.interactive_stage==='awaiting_user'){
        layout.showToast('独立窗口可操作。登录并加载目标页后，从主窗口菜单确认截图。');return;
      }
      if(receipt.mode==='interactive_address'&&view.interactive_stage==='opening'){
        layout.showToast('独立登录窗口正在启动，尚未确认就绪。');return;
      }
      layout.showToast('截图仍未获得终态：'+receipt.phase+'；原生容量保持占用');return;
    }
    if(receipt.phase==='succeeded'&&receipt.path){
      const directory=receipt.path.replace(/[\\/]webpage-[^\\/]+\.png$/, '');
      addHomeDirectoryShortcut(directory);
      layout.showToast((receipt.mode==='interactive_address'?'独立登录截图':receipt.mode==='independent_address'?'独立地址截图':'截图')+'已保存；主页已加入截图目录');
    }else if(receipt.error==='CAPTURE_RENDERER_RETIRED_REACTIVATE'){
      // Recovery is terminal for the old capture only. Re-inspect Browser
      // rather than marking a possibly already replaced logical tab absent.
      await browser.refreshRendererState(receipt.tab_id);
      layout.showToast('原截图宿主已回收；请核对页签状态后重新激活。不会重放截图。');
    }else if(receipt.error==='CAPTURE_INTERACTIVE_PROFILE_CLEANUP_FAILED'){
      layout.showToast('独立登录进程已退出，但临时登录资料清理失败；未发布截图。请查看应用日志中的保留目录。');
    }else{layout.showToast(nativeErrorMessage(receipt.error,'截图任务已结束，请核对结果'));}
    if(view.receipt)await bridge.acknowledgeCapture(receipt.ticket);
  }catch{layout.showToast('截图回执尚未确认，请重新查询');}
}
async function captureLoggedInDocument() {
  try {
    const view=await bridge.inspectCapture();
    if(view.receipt?.mode!=='interactive_address'||view.interactive_stage!=='awaiting_user'){
      layout.showToast('没有已就绪、等待确认的独立登录窗口；不会重复截图。');return;
    }
    await bridge.captureInteractiveNow(view.epoch,view.next_sequence,view.receipt.ticket);
    layout.showToast('已请求截取独立窗口当前文档。请勿继续操作该窗口；等待截图和进程退出回执。');
  }catch{layout.showToast('截图请求尚未确认，请查询原任务；不会自动重放。');}
}
const captureRestartTarget=ref<{epoch:string;sequence:string;ticket:string;scope:"renderer"|"application";tabId:string}|null>(null);
async function prepareCaptureDomainRestart() {
  captureRestartTarget.value=null;
  try {
    const view=await bridge.inspectCapture();
    if(!view.domain_recovery_available||!view.receipt){
      layout.showToast('原生截图尚未达到故障域重启条件，或监管器不可用；请先核对或取消任务。');return;
    }
    const scope=view.recovery_scope;
    if(scope!=="renderer"&&scope!=="application"){
      layout.showToast('截图恢复范围未确认，请重新核对。');return;
    }
    captureRestartTarget.value={epoch:view.epoch,sequence:view.next_sequence,ticket:view.receipt.ticket,scope,tabId:view.receipt.tab_id};
    layout.showToast(scope==="renderer"?'已核对卡死截图。再次打开菜单确认仅回收原独立页签；该页未保存状态可能丢失。':'已核对卡死任务。再次打开菜单确认重启整个应用；未保存状态可能丢失。');
  }catch{layout.showToast('无法核对原生截图故障域，未请求重启。');}
}
async function confirmCaptureDomainRestart() {
  const target=captureRestartTarget.value;
  captureRestartTarget.value=null;
  if(!target)return;
  try {
    await bridge.requestCaptureDomainRecovery(target.epoch,target.sequence,target.ticket,target.scope);
    if(target.scope==="renderer")void browser.refreshRendererState(target.tabId);
    layout.showToast(target.scope==="renderer"?'已请求仅回收原独立页签；请查询截图任务确认原进程退出，不会重放截图。':'已请求监管器核对原故障域并重启；不会重放截图。');
  }catch{layout.showToast('恢复请求未确认或原任务/范围已变化，请重新核对；不会自动重试。');}
}
async function cancelCaptureTask() {
  try{
    const view=await bridge.inspectCapture();
    if(view.receipt&&!['succeeded','failed','cancelled'].includes(view.receipt.phase)){
      await bridge.cancelCapture(view.receipt.ticket);
      layout.showToast('已请求取消；须等待原生回执，不会立即释放截图容量');
    }else{await recoverCapture();}
  }catch{layout.showToast('取消状态未知，原生截图容量仍受保护');}
}
const appsStore = useAppsStore();
const term = useTerminalStore();
const ws = useWorkspaceStore();
const art = useArtifactStore();
const fs = useFileStore();
const addressFocused=ref(false);
const contextualAddress=computed(()=>layout.mainView==='browser' ? browser.url
  : layout.modTabs.find(t=>t.id===layout.activeModTab)?.path || 'browseros://'+layout.mainView);
const addressText=ref(contextualAddress.value);
watch(contextualAddress,value=>{if(!addressFocused.value)addressText.value=value;});

// 收藏夹等贡献：经通用 Contribution Registry 按 slot 遍历渲染。
// Shell 不持有 Bookmark 专属知识（不 import 其 store / ui），C3 关键（8B.1）。
const addressBarActions = computed(() => contributionRegistry.getNavigationContributions(
  CONTRIBUTION_SLOTS.ADDRESS_BAR_ACTIONS,
));
const omniContributions = computed(() => contributionRegistry.getSurfaceContributions(
  CONTRIBUTION_SLOTS.OMNIBOX_SUGGESTIONS,
));
const activityNavContributions = computed(() => contributionRegistry.getSurfaceContributions(
  CONTRIBUTION_SLOTS.ACTIVITY_BAR_NAV,
));
const activityRowContributions = computed(() => contributionRegistry.getSurfaceContributions(
  CONTRIBUTION_SLOTS.ACTIVITY_BAR_ROWS,
));

// 一级入口与 ☰ 菜单分节统一来自 useLayoutStore（W17 导航真源），
// 窄窗口按 navTopViews 从尾部裁剪，被裁掉的入口在 ☰ 菜单中仍可达。
const topItems = computed(() => TOP_NAV_ITEMS.filter((i) => layout.navTopViews.includes(i.view)));

// ===== W17：窗口宽度上报（窄窗口密度）+ resize 监听清理 =====
const navEl = ref<HTMLElement | null>(null);
const omniAnchor = ref<HTMLElement | null>(null);
// Native Linux browser/grid WebViews sit ABOVE the HTML shell. Only workbench
// surfaces without visible native children may use a CSS anchored overlay.
// Browser/grid use native menus instead; typing must not move their viewport.
const omniOverlayAllowed = computed(() =>
  layout.mainView !== "browser" && layout.mainView !== "grid",
);
const suggestionsGeometry = ref<Record<string, string>>({});
let suggestionsObserver: ResizeObserver | null = null;
function syncSuggestionsGeometry() {
  const anchor = omniAnchor.value;
  if (!anchor || !anchor.offsetWidth) return;
  // .tbar is the positioned ancestor of .omni-wrap: offsetLeft is already
  // relative to the popover container in CSS pixels, including responsive nav.
  suggestionsGeometry.value = {
    "--omni-left": anchor.offsetLeft + "px", width: anchor.offsetWidth + "px",
  };
}
const nativeMenu=createNativeMenu(()=>layout.showToast('无法打开原生菜单，请在桌面客户端重试'));
async function toggleMoreActions(event:MouseEvent) {
  const anchor = menuAnchor(event.currentTarget as Element);
  layout.navSection = '';
  await refreshCaptureCapabilities();
  const items:NativeMenuEntry[]=[
    {text:'工作区',children:topItems.value.map(it=>({text:it.label,action:()=>onItem(it.view)}))},
    {text:'文件侧栏',enabled:layout.mainView==='browser',action:()=>layout.toggleBrowserDock('files')},
    {text:'终端侧栏',enabled:layout.mainView==='browser',action:()=>layout.toggleBrowserDock('term')},
    {text:'紧凑模式',checked:layout.shellMode==='compact',action:()=>changeShellMode(layout.shellMode === 'compact' ? 'standard' : 'compact')},
    {text:'沉浸全屏 · F11',action:toggleImmersive},
    {text:'AI 导航',enabled:layout.mainView==='browser',action:()=>browser.toggleAiNav()},
    {text:'采集选中内容',action:()=>art.collectSelection()},
    {text:'当前页整页截图（保留登录，尽力而为）',enabled:captureCurrentAvailable.value && layout.mainView==='browser' && !!browser.activeTabId && !capturingPage.value,action:()=>void captureCurrentPage()},
    {text:'独立地址截图（隔离内存，不继承登录）',enabled:captureIndependentAvailable.value && layout.mainView==='browser' && !!browser.activeTabId
      && browser.url.startsWith('https://') && !capturingPage.value,
      children:[{text:'确认：以全新配置重新打开当前 HTTPS 地址',action:()=>void captureCurrentPage(true)}]},
    {text:'独立登录截图（临时会话、隔离内存）',enabled:captureInteractiveAvailable.value && layout.mainView==='browser' && !!browser.activeTabId
      && browser.url.startsWith('https://') && !capturingPage.value,
      children:[{text:'确认：打开独立窗口并重新登录，不复制现有会话',action:()=>void captureCurrentPage(false,true)}]},
    {text:'已登录，截取独立窗口当前页',action:()=>void captureLoggedInDocument()},
    {text:'查询/恢复截图任务',action:()=>void recoverCapture()},
    {text:'请求取消截图任务',action:()=>void cancelCaptureTask()},
    {text:'核对卡死截图并准备故障域重启',action:()=>void prepareCaptureDomainRestart()},
    ...(captureRestartTarget.value?[
      {text:captureRestartTarget.value.scope==="renderer"?'确认仅回收 '+captureRestartTarget.value.tabId+'（该页未保存状态可能丢失）':'确认重启整个应用（未保存状态可能丢失）',action:()=>void confirmCaptureDomainRestart()},
      {text:'取消故障域重启',action:()=>{captureRestartTarget.value=null;}}
    ]:[]),
    {text:'设置',action:()=>onItem('settings')},
  ];
  await nativeMenu.open(items,anchor);
}
function syncWidth() {
  layout.setWindowWidth(window.innerWidth || 0);
  // ResizeObserver tracks the resized address field after responsive nav layout.
}
onMounted(() => {
  void refreshCaptureCapabilities();
  syncWidth();
  window.addEventListener("resize", syncWidth);
  // Observe the input width independently of window resize: nav density and
  // contributions can change the address field without resizing the window.
  if (typeof ResizeObserver !== "undefined" && omniAnchor.value) {
    suggestionsObserver = new ResizeObserver(syncSuggestionsGeometry);
    suggestionsObserver.observe(omniAnchor.value);
  }
});
onBeforeUnmount(() => {
  window.removeEventListener("resize", syncWidth);
  suggestionsObserver?.disconnect();
  nativeMenu.dispose();
});
// Omnibox in file/database/tool pages is anchored and floats over HTML.
// On browser/grid, explicit recent-address actions use a native menu.
// layout.navSection remains the sole owner of the open/closed state.
function changeShellMode(mode: "standard" | "compact" | "immersive") {
  window.dispatchEvent(new CustomEvent("browseros:set-shell-mode", { detail: mode }));
}
function toggleImmersive() {
  changeShellMode("immersive");
}

// W17：活动条键盘漫游 —— ←/→ 在入口间环绕移动焦点，Home/End 直达首尾
function onNavKeydown(e: KeyboardEvent) {
  const origin = e.target as HTMLElement;
  if (origin.tagName === "INPUT" || origin.tagName === "TEXTAREA" || origin.isContentEditable) return;
  const nav = navEl.value;
  if (!nav) return;
  const items = Array.from(nav.querySelectorAll<HTMLElement>("[data-nav-item]"));
  if (!items.length) return;
  const cur = items.indexOf(document.activeElement as HTMLElement);
  let next = -1;
  if (e.key === "ArrowRight") next = nextNavIndex(cur < 0 ? -1 : cur, 1, items.length);
  else if (e.key === "ArrowLeft") next = nextNavIndex(cur < 0 ? 0 : cur, -1, items.length);
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = items.length - 1;
  else return;
  e.preventDefault();
  items[next]?.focus();
}

// W17：Esc 收起扩展行并把焦点还给触发它的按钮（键盘用户不会丢失焦点位置）
function onEscape() {
  const open = layout.navSection;
  if (!open) return;
  layout.closeNavSection();
  nextTick(() => {
    document.querySelector<HTMLElement>(`[data-nav-toggle="${open}"]`)?.focus();
  });
}

async function onItem(v: string) {
  if (term.m0Cfg?.driver) {
    bridge.debugLog(`[M0] ignore activity item ${v} while driver=${term.m0Cfg.driver}`);
    return;
  }
  layout.navSection = "";
  // 离开宫格视图**不再**自动关闭宫格（新语义 HIDE ≠ CLOSE）：资源存活但隐藏。
  // 历史曾因 gridOpen 悬挂为 true 导致浏览视图定位走错分支（tab 不复位、宫格被拉回
  // 可视区、非浏览器视图空转重试），现已由 syncViewVisibility 的 Visibility Controller
  // 按 desiredGridVisibility 统一收敛，不再依赖"离开即销毁"。
  if (v === "apps") appsStore.loadApps();
  // 浏览器主视图不是模块页签，直接切视图即可
  if (v === "browser") {
    layout.activateBrowser();
    return;
  }
  // 菜单功能与浏览器一致：点一个就新建/复用一个标签
  layout.openModule(v as any);
}

// ===== 智能地址栏（omnibox）：网址/目录自动识别，目录与网页都在中央主区展示 =====
const RECENT_DIRS_KEY = "browser-os-recent-dirs";
const recentDirs = ref<string[]>(loadRecentDirs());
const omniIndex = ref(-1);
// Only keystrokes trigger filtering: merely focusing an already-open URL must
// show all recent web/file/folder targets (and contributed bookmarks).
const omniTyped = ref(false);
const omniCandidates = computed(() => {
  const items: OmniboxItem[] = [
    ...ws.recents.filter(r => r.type === "url").map(r => ({ value: r.path, label: safeLabel(r.title || r.path), type: isLocalPath(r.path) ? "最近目录" : "最近网页", kind: isLocalPath(r.path) ? "dir" as const : "web" as const })),
    ...ws.recents.filter(r => r.type === "file").map(r => ({ value: r.path, label: safeLabel(r.title || r.path), type: "最近文件", kind: "file" as const })),
    ...recentDirs.value.map(value => ({ value, label: safeLabel(value), type: "最近目录", kind: "dir" as const })),
    ...fs.startDirs.map(d => ({ value: d.path, label: safeLabel(d.name || d.path), type: "常用目录", kind: "dir" as const })),
  ];
  return filterOmnibox(items, addressText.value, omniTyped.value, layout.addrMode);
});
function safeLabel(s: string): string { return redactSecrets(s || ""); }
function loadRecentDirs(): string[] {
  try { return safeRecentDirs(JSON.parse(localStorage.getItem(RECENT_DIRS_KEY) || "[]")); }
  catch { return []; }
}
function recordRecentDir(path: string) {
  recentDirs.value = safeRecentDirs([path, ...recentDirs.value.filter(p => p !== path)]);
  try { localStorage.setItem(RECENT_DIRS_KEY, JSON.stringify(recentDirs.value)); } catch {}
}
function showOmnibox(event:FocusEvent) {
  addressFocused.value=true;
  (event.target as HTMLInputElement).select();
  omniTyped.value = false;
  omniIndex.value = -1;
  layout.navSection = omniOverlayAllowed.value ? 'omni' : '';
  nextTick(syncSuggestionsGeometry);
}
function blurAddress(){
  addressFocused.value=false;
  // The URL can change while the user focuses the omnibox. The watcher
  // intentionally preserves typed text during editing; release that snapshot
  // on blur so a missed focused-time update never sticks indefinitely.
  addressText.value=contextualAddress.value;
  layout.closeNavSection();
}
async function showRecentAddresses() {
  layout.closeNavSection();
  const entries=omniCandidates.value.map(s=>({text:s.label,action:()=>chooseSuggestion(s)}));
  await nativeMenu.open(entries,menuAnchor(omniAnchor.value!));
}
function chooseSuggestion(s: OmniboxItem) {
  // Older releases could mistakenly record an absolute directory as a web URL.
  // It must never be sent to a search engine when replayed from recents.
  if (isLocalPath(s.value) || s.kind === "dir") pickDir(s.value);
  else if (s.kind === "file") {
    layout.closeNavSection();
    const record = ws.recents.find(r => r.type === "file" && r.path === s.value);
    if (record) ws.openRecent(record);
  } else pickUrl(s.value);
}
function onOmniKeydown(e: KeyboardEvent) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if(!omniOverlayAllowed.value){void showRecentAddresses();return;}
    omniIndex.value = (omniIndex.value + (e.key === "ArrowDown" ? 1 : -1) + omniCandidates.value.length) % (omniCandidates.value.length || 1);
  } else if (e.key === "Escape") {
    e.stopPropagation(); layout.closeNavSection(); omniIndex.value = -1; addressText.value=contextualAddress.value;
  } else if (e.key === "Enter") {
    e.preventDefault();
    const match = omniCandidates.value[omniIndex.value];
    omniIndex.value = -1;
    if (match) chooseSuggestion(match); else onAddrGo();
  }
}
async function navigateAddress() {
  try {
    if (!await browser.navigateCurrent()) {
      layout.showToast("网页未打开：浏览器尚未就绪，或导航已被其他操作取代。");
    }
  } catch {
    layout.showToast(browser.tabRecoveryRequired
      ? "浏览器状态未确认，请先检查页签状态。"
      : "网页导航失败，请检查网址、网络或浏览器状态。");
  }
}
function onAddrGo() {
  layout.closeNavSection();
  if(addressText.value===contextualAddress.value && layout.mainView!=='browser')return;
  browser.url=addressText.value;
  addressFocused.value=false;
  // Absolute local paths take precedence over the page/search mode.
  // Even an explicitly selected webpage mode must not upload a local path.
  if (isLocalPath(browser.url) || layout.addrMode === "dir")
    void openDirCenter().catch(() => layout.showToast("无法打开目录，请检查路径"));
  else void navigateAddress();
}
function pickDir(p: string) {
  layout.closeNavSection();
  addressFocused.value=false;addressText.value=p;
  browser.url = p;
  void openDirCenter().catch(() => layout.showToast("无法打开目录，请检查路径"));
}
function pickUrl(u: string) {
  if (isLocalPath(u)) { pickDir(u); return; }
  layout.closeNavSection();
  addressFocused.value=false;addressText.value=u;
  browser.url = u;
  void navigateAddress();
}
// 目录在中央主区展示（与网页同一套展示区域）
async function openDirCenter() {
  const p = browser.url.trim();
  if (!p) {
    layout.showToast("请输入目录路径");
    return;
  }
  const blankId = layout.mainView === "browser" && browser.activeTab?.url === "about:blank"
    ? browser.activeTabId : undefined;
  let publish;
  try { publish = layout.prepareDirTab(p, true); }
  catch { layout.showToast("目录路径无效或不受支持"); return; }
  if (!publish || !await fs.enterDir(p, publish)) return;
  browser.url = p;
  layout.setBrowserDockOpen(false);
  layout.leftTab = "files";
  recordRecentDir(p);
  if (blankId) {
    try { await browser.consumeActiveBlankTab(blankId); }
    catch { layout.showToast("目录已打开，但空白页尚未关闭，可稍后重试"); }
  }
}
</script>

<template>
  <div class="tbar" :class="'nav-' + layout.navDensity" @keydown.esc="onEscape">
    <nav ref="navEl" class="activity" aria-label="主导航" @keydown="onNavKeydown">

      <!-- 中：智能地址栏 -->
      <div class="addr-mid">
        <button class="tbtn" aria-label="后退" :disabled="!layout.isBrowserView()" @click="browser.goBack" title="后退"><ArrowLeft :size="18"/></button>
        <button class="tbtn" aria-label="前进" :disabled="!layout.isBrowserView()" @click="browser.goForward" title="前进"><ArrowRight :size="18"/></button>
        <button class="tbtn" aria-label="刷新" :disabled="!layout.isBrowserView()" @click="browser.reloadActive" title="刷新"><RotateCw :size="17"/></button>
        <button class="tbtn" type="button" data-nav-item aria-label="整页截图" :title="captureTitle" :disabled="!captureCurrentAvailable || layout.mainView !== 'browser' || !browser.activeTabId || capturingPage" @click="captureCurrentPage()"><Camera :size="18"/></button>
        <button class="tbtn" data-nav-item aria-label="主页" title="主页" :aria-current="layout.mainView === 'home' ? 'page' : undefined" @click="onItem('home')"><House :size="18"/></button>
        <div ref="omniAnchor" class="omni-wrap">
          <button type="button" class="omni-mode" aria-label="切换地址栏模式" :title="'地址栏模式：' + (layout.addrMode === 'auto' ? '自动' : layout.addrMode === 'url' ? '网页' : '文件')"
            @mousedown.prevent @click="layout.toggleAddrMode()"><SlidersHorizontal :size="15"/></button>
          <!-- 聚焦即自动展开最近/常用（无小三角）；选中或回车后自动收起 -->
          <input
            v-model="addressText"
            aria-label="地址栏"
            data-nav-toggle="omni"
            role="combobox" aria-autocomplete="list" :aria-expanded="omniOverlayAllowed && layout.navSection === 'omni'"
            :aria-activedescendant="omniIndex >= 0 ? 'omni-suggestion-' + omniIndex : undefined"
            aria-controls="nav-omni-row"
            placeholder="输入网址或目录路径，回车打开"
            @keydown="onOmniKeydown"
            @input="omniIndex = -1; omniTyped = true; layout.navSection=omniOverlayAllowed ? 'omni' : ''"
            @blur="blurAddress"
            @focus="showOmnibox"
          />
          <button type="button" class="omni-mode" aria-label="最近地址" title="最近地址（方向键也可打开）" aria-haspopup="menu" @mousedown.prevent @click="showRecentAddresses"><ChevronDown :size="15"/></button>
          <!-- Bookmark capability owns the favorite action; Shell only mounts contributions. -->
          <template v-for="c in addressBarActions" :key="c.id">
            <component :is="c.component" />
          </template>
        </div>

      </div>

      <template v-for="c in activityNavContributions" :key="c.id"><component :is="c.component" /></template>
      <button class="tbtn action-overflow" data-nav-item data-nav-toggle="more-actions" aria-label="更多操作" title="更多操作"
        aria-haspopup="menu" @click="toggleMoreActions"><Ellipsis :size="21"/></button>
    </nav>

    <!-- HTML suggestions exist only over HTML workbenches. Native views use the menu adapter. -->
    <div v-if="omniOverlayAllowed && layout.navSection === 'omni'" id="nav-omni-row" class="suggestion-list"
      :class="{ 'suggestion-floating': omniOverlayAllowed }" :style="suggestionsGeometry"
      role="listbox" aria-label="地址建议">
      <button v-for="(suggestion, i) in omniCandidates" :key="suggestion.value" :id="'omni-suggestion-' + i" role="option" :aria-selected="omniIndex === i"
        class="suggestion-item" :class="{ selected: omniIndex === i }" @mousedown.prevent @click="chooseSuggestion(suggestion)">
        <span class="suggestion-type">{{ suggestion.kind === 'web' ? '🌐' : suggestion.kind === 'file' ? '📄' : '📁' }}</span>
        <span class="suggestion-main">{{ suggestion.label }}</span><span class="suggestion-sub">{{ suggestion.type }}</span>
      </button>
      <p v-if="!omniCandidates.length && !omniContributions.length" class="suggestion-empty">输入网址、文件或目录，按 Enter 打开</p>
      <component v-for="c in omniContributions" :key="c.id" :is="c.component"
        :query="omniTyped ? addressText : ''" :mode="layout.addrMode"
        @choose-url="pickUrl" @choose-dir="pickDir" />
    </div>
    <template v-for="c in activityRowContributions" :key="c.id">
      <component :is="c.component" />
    </template>


  </div>
</template>

<style scoped>
.tbar {
  flex-shrink: 0;
  position: relative;
  z-index: 4;
}
.activity{height:46px;box-sizing:border-box;background:var(--chrome-toolbar,#fff);color:var(--chrome-text,#3c4043);border-bottom:0;gap:4px;padding:5px 9px;font-family:system-ui,sans-serif}
.activity button{color:var(--chrome-text,#3c4043);border-radius:50%;flex:none}

.more-actions { display:flex; gap:6px; flex-wrap:wrap; align-items:center; padding:7px 12px; background:#f8fafc; border-bottom:1px solid #e2e8f0; }
.more-actions button { border:1px solid #d8e1eb; background:#fff; color:#344054; border-radius:7px; padding:5px 10px; font-size:12px; cursor:pointer; }
.more-actions button:hover { background:#eaf2fb; }
.more-heading { color:#667085; font-size:11px; font-weight:600; }
.more-divider { width:1px; height:18px; background:#dce4ee; margin:0 3px; }
.action-overflow { font-weight:700; font-size:17px; }
.activity button:hover { background:var(--chrome-hover,#e8eaed); color:var(--chrome-text,#3c4043); }
.activity button.active { background:#e3eefb; color:#17548f; }
.suggestion-list { display:flex; flex-direction:column; box-sizing:border-box; margin-left:var(--omni-left,0px); max-height:min(220px,50vh); overflow-y:auto; background:#fff; border:1px solid #dce3eb; box-shadow:0 8px 20px #13233b12; border-radius:0 0 12px 12px; padding:5px; }
.suggestion-list.suggestion-floating { position: absolute; top:100%; left:var(--omni-left,0px); margin-left:0; }
.suggestion-item { display:flex; align-items:center; gap:12px; width:100%; padding:8px 12px; border:0; background:transparent; text-align:left; color:#243449; cursor:pointer; border-radius:7px; }
.suggestion-item:hover,.suggestion-item.selected { background:#eef4fb; }
.suggestion-type { width:20px; text-align:center; }
.suggestion-main { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-size:12px; }
.suggestion-sub { flex:none; font-size:11px; color:#667085; }
.suggestion-empty { padding:5px 12px; color:#667085; font-size:12px; margin:0; }
/* 中部智能地址栏 */
.addr-mid {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  margin: 0;
}
.omni-wrap {
  position: relative;
  flex: 1;
  display: flex;
  min-width: 0;
  align-items:center;
  border:1px solid transparent;
  border-radius:22px;
  height:34px;
  background:var(--chrome-address,#f1f3f4);
  margin:0 6px;
  padding:0 5px;
}
.omni-wrap:focus-within{border-color:#1a73e8;background:var(--chrome-toolbar,#fff);box-shadow:0 0 0 1px #1a73e8}
.omni-leading{display:flex;align-items:center;justify-content:center;width:28px;flex:none;color:var(--chrome-muted,#70757a)}
.omni-wrap input {
  flex: 1;
  height: 32px;
  border: 0;
  border-radius: 0;
  padding: 0 4px;
  font: 13px system-ui,sans-serif;
  min-width: 0;
  background: transparent;
  color: var(--chrome-text,#3c4043);
}
.omni-mode { display:flex;align-items:center;justify-content:center;flex:none;border:0;background:transparent;width:28px;height:28px;padding:0;cursor:pointer; }
.omni-wrap input:focus {
  border:0;
  background:transparent;
  outline:none;
  box-shadow:none;
}
:global(:root[data-theme="dark"]) .omni-wrap input{background:transparent;color:var(--chrome-text)}
.tbtn {
  min-width: 32px;
  width:32px;
  height: 32px;
  border: none;
  cursor: pointer;
  font-size: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
}

/* W17 窄窗口密度：compact 先收文字标签，icon 再收次要按钮。
   裁剪掉的入口不会消失——它们仍在 ☰ 菜单里（由 store 的 navTopViews 保证）。 */
.nav-compact .lab,
.nav-icon .lab {
  display: none;
}
.nav-compact .activity button,
.nav-icon .activity button {
  padding: 2px 6px;
}

</style>

<style scoped>
.activity :focus-visible { outline: 2px solid #3983c9; outline-offset: -2px; }
</style>
