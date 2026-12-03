import { computed, ref } from "vue";
import { defineStore } from "pinia";
import {
  bridge,
  type BfcImportResult,
  type BfcReadbackStatus,
  type BfcServiceStatus,
} from "../../../bridge";
import { useLayoutStore } from "../../../stores/useLayoutStore";
import { useBrowserStore } from "../../browser/public";
import {
  buildFavoritesReadbackScript,
  buildLoginProbeScript,
} from "../model/readbackScripts.mjs";
import { isBilibiliPage, selectBfcReadbackTab, safeBfcTabSummary } from "../model/tabBinding.mjs";

const BILIBILI_HOME = "https://www.bilibili.com/";
const BFC_UPDATES = "http://127.0.0.1:4198/#updates";
const BFC_IMPORT = "http://127.0.0.1:4198/manage#sync";
const LOGIN_TIMEOUT_MS = 25_000;
const READBACK_TIMEOUT_MS = 25 * 60_000;
const POLL_INTERVAL_MS = 750;

type BfcPhase =
  | "idle"
  | "checking_service"
  | "checking_login"
  | "logged_out"
  | "access_limited"
  | "unknown"
  | "opening_favorites"
  | "reading_favorites"
  | "ready_to_import"
  | "partial"
  | "importing"
  | "imported"
  | "outcome_unknown"
  | "failed"
  | "cancelled";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isBilibiliUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:"
      && (url.hostname === "www.bilibili.com" || url.hostname === "space.bilibili.com");
  } catch {
    return false;
  }
}

function isFavoritesUrl(raw: string, mid: string): boolean {
  try {
    const url = new URL(raw);
    const segments = url.pathname.split("/").filter(Boolean);
    return url.protocol === "https:"
      && url.hostname === "space.bilibili.com"
      && segments[0] === mid
      && segments[1] === "favlist";
  } catch {
    return false;
  }
}

function messageForCode(code: string | null | undefined): string {
  const messages: Record<string, string> = {
    BFC_BILIBILI_ACCESS_LIMITED: "B站页面显示访问受限或安全验证。已停止翻页，不会重试、轮换代理或绕过验证。",
    BFC_BILIBILI_HTTP_412: "检测到 B站 HTTP 412 / 风控状态。已停止读取，请等待平台限制解除。",
    BFC_TOTAL_UNKNOWN: "页面没有提供可核实的收藏总数，无法证明分页完整；没有导入快照。",
    BFC_FAVORITES_NOT_READY: "收藏页尚未完整加载或出现暂时的 0 条占位内容；已停止，没有保存空快照。请确认当前 B站收藏夹标题、总数和视频卡片都已正常显示。",
    BFC_TITLES_NOT_READY: "已看到 BV 号，但视频名称尚未足够加载完成；为避免再次将整页保存为“标题未获取”，本轮已停止，不会把此页作为有效标题快照。",
    BFC_PAGINATION_UNKNOWN: "无法识别收藏分页信息，已停止读取。",
    BFC_FAVORITES_CONTAINER_UNRECOGNIZED: "无法识别当前收藏列表结构。可能是页面改版或尚未加载完成；没有导入快照。",
    BFC_READBACK_PAGE_COUNT_MISMATCH: "当前页实际读取数量与页面总数推算不一致；没有导入快照。",
    BFC_READBACK_TOTAL_MISMATCH: "分页合计与页面报告的收藏总数不一致；没有导入快照。",
    BFC_READBACK_CROSS_PAGE_DUPLICATE: "发现跨页重复条目，列表可能发生变化；已停止翻页，之前已读页面保留在本次会话中。",
    BFC_COLLECTION_CHANGED: "读取期间收藏夹或报告总数发生变化，已停止，避免混合不同列表；之前已读结果保留在本次会话中。",
    BFC_PAGINATION_TIMEOUT: "等待下一页加载超时；没有导入快照。",
    BFC_PAGINATION_NOT_ADVANCED: "点击翻页后，页码或列表内容未确认切换到目标页；已停止，没有导入快照。下方是最后成功读取的累计进度。",
    BFC_PAGINATION_ITEM_COUNT_MISMATCH: "翻页内容已变化，但等待 20 秒后，提取的去重 BV 数仍与预计条目数不符；可能存在失效条目、提取遗漏或页容量推算问题，尚不能确定。没有导入快照。",
    BFC_PAGINATION_UNSTABLE: "翻页后列表内容持续变化，等待 20 秒仍未稳定；已停止，没有导入快照。",
    BFC_PAGINATION_INCOMPLETE: "页面没有提供可用的下一页入口；没有导入快照。",
    BFC_START_FROM_FIRST_PAGE: "无法回到收藏列表第一页；没有导入快照。",
    BFC_FAVORITES_PAGE_REQUIRED: "当前不是已登录账号对应的收藏夹页面。",
    BFC_BROWSER_SCRIPT_ERROR: "页面读取脚本执行失败。请确认 B站页面正常显示后再试。",
    BFC_NATIVE_TAB_TLS_FAILED: "BrowserOS 原生 B站标签页 TLS 握手失败，不能据此判断为未登录。请先检查系统代理 / Clash Verge TUN Fake-IP 和 IPv6 配置，恢复 B站页面正常加载后再读取。不得关闭 TLS 校验或绕过风控。",
    BFC_NATIVE_TAB_LOAD_FAILED: "BrowserOS 原生 B站标签页没有完成网页加载，不能确认登录状态。请先恢复官方页面正常加载，再重新读取。",
    BFC_TAB_NOT_ACTIVE: "没有选中的 BrowserOS 网页标签。请先选择已登录的 B站收藏夹标签，再返回 BFC。",
    BFC_TAB_ID_MISMATCH: "选中标签与原生 B站 WebView 不一致；已停止读取，未修改登录状态。",
    BFC_LOGIN_PROBE_INJECTION_FAILED: "没有收到 B站原生 WebView 的登录脚本回执。不能判断为未登录，请检查标签页后重试。",
    BFC_LOGIN_IDENTITY_NOT_FOUND: "页面能打开，但未从可见头像或公开页面状态取得账号 MID；不能确认身份。",
  };
  return code ? (messages[code] || `读取未完成：${code}`) : "读取未完成。";
}

function serviceFailureMessage(code: string, detail?: string | null): string {
  const messages: Record<string, string> = {
    BFC_SERVICE_PORT_OCCUPIED_UNTRUSTED: "4198 端口已被独立服务占用，但未通过 BrowserOS 身份校验。请核对占用进程及 BFC 固定版本；BrowserOS 不会终止外部进程。",
    BFC_LOCAL_IDENTITY_UNAVAILABLE: "本地 BFC 身份文件不可读、尚未生成或路径不可信。请核对固定版本服务及双方数据目录，不要手动复制或公开令牌。",
    BFC_LOCAL_IDENTITY_INVALID: "本地 BFC 身份文件格式或协议版本不匹配，请核对固定版本服务及数据目录。",
    BFC_LOCAL_PROTOCOL_MISMATCH: "本地服务协议版本不兼容，请安装 BrowserOS 文档指定的 bfc-workbench 固定版本。",
    BFC_SERVICE_PATH_UNTRUSTED: "本地 BFC 安装或数据路径不安全，请检查绝对路径及符号链接。",
    BFC_SERVICE_DATA_SOURCE_OVERLAP: "BFC 程序目录与收藏数据目录必须分离，当前配置存在重叠。",
    BFC_SERVICE_NODE_UNAVAILABLE: "无法定位有效的 Node.js 运行时，请检查 Linux 用户本地 Node.js 或 BROWSEROS_BFC_NODE。",
    BFC_LOCAL_CONNECTION_NOT_PERSISTENT: "本地服务的 HTTP 响应不符合持续连接认证协议。请升级到文档指定的 bfc-workbench 版本。",
    BFC_LOCAL_SERVICE_UNTRUSTED: "本地服务未通过身份或只读能力校验。请核对 BFC 版本和数据目录；不会向其传送收藏。",
    BFC_SERVICE_NOT_INSTALLED: "本机尚未安装 BFC 服务源码，请按本地服务文档安装固定版本的 bfc-workbench。",
    BFC_SERVICE_SPAWN_FAILED: "无法启动本地 BFC，请检查 Node.js、桌面应用运行环境及服务安装目录。",
    BFC_LOCAL_SERVICE_UNAVAILABLE: "无法连接本地 BFC，请检查服务是否已启动及 4198 端口。",
    BFC_WORKBENCH_OPEN_FAILED: "本地工作台未能打开，请重新检查服务后再试。",
    BFC_SERVICE_STATUS_FAILED: "未能获取本地服务状态，请重新检查；先前的在线状态已失效。",
    BFC_SERVICE_NOT_READY: "本地 BFC 尚未通过就绪检查，请核对本机安装。",
  };
  const reason = detail && detail !== code ? `；核验结果：${messages[detail] || detail}（${detail}）` : "";
  return `${messages[code] || "本地 BFC 操作未完成。"}（${code}）${reason}`;
}

function serviceErrorCode(error: unknown, fallback: string): string {
  return String(error).match(/BFC_[A-Z0-9_]+/)?.[0] || fallback;
}

function isServiceReady(status: BfcServiceStatus | null): boolean {
  return status?.online === true && status.local_only === true
    && status.read_snapshot_only === true && status.bilibili_network_requests === 0;
}

export const useBfcStore = defineStore("bfc", () => {
  const layout = useLayoutStore();
  const browser = useBrowserStore();

  const phase = ref<BfcPhase>("idle");
  const busy = ref(false);
  const message = ref("尚未读取 B站收藏。只有用户主动开始后，才会检查当前已打开的 B站页面。");
  const serviceStatus = ref<BfcServiceStatus | null>(null);
  const serviceBusy = ref(false);
  const serviceManaged = ref(false);
  const serviceMessage = ref("");
  let launchServicePromise: Promise<void> | null = null;
  const readbackStatus = ref<BfcReadbackStatus | null>(null);
  const importResult = ref<BfcImportResult | null>(null);
  const activeTabId = ref("");
  const ticket = ref("");
  const cancelRequested = ref(false);
  const lastErrorCode = ref("");
  const partialSnapshotWarning = computed(() => serviceStatus.value?.complete_snapshot === false);
  const serviceReady = computed(() => isServiceReady(serviceStatus.value));

  async function refreshService(): Promise<BfcServiceStatus> {
    serviceStatus.value = null;
    try {
      const result = await bridge.bfcServiceStatus();
      serviceStatus.value = result;
      return result;
    } catch (error) {
      // A failed native query cannot preserve an earlier trusted-online result.
      serviceStatus.value = null;
      throw error;
    }
  }

  async function checkService(): Promise<void> {
    if (serviceBusy.value || busy.value) return;
    serviceBusy.value = true;
    serviceMessage.value = "";
    try {
      const status = await refreshService();
      serviceMessage.value = isServiceReady(status)
        ? "本地 BFC 身份与只读能力已核验。"
        : serviceFailureMessage(status.message_code || "BFC_SERVICE_NOT_READY");
    } catch (error) {
      serviceMessage.value = serviceFailureMessage(serviceErrorCode(error, "BFC_SERVICE_STATUS_FAILED"));
    } finally {
      serviceBusy.value = false;
    }
  }

  // Mounted only after the user enters the BFC view; never part of app boot.
  async function startService(): Promise<void> {
    if (launchServicePromise) return launchServicePromise;
    if (serviceBusy.value || busy.value) return;
    const attempt = async () => {
      serviceBusy.value = true;
      serviceMessage.value = "";
      try {
        const result = await bridge.bfcServiceStart();
        serviceManaged.value = result.managed;
        // The Windows launcher must finish ACL validation before Node binds.
        // Only the existing authenticated health API proves readiness.
        const deadline = performance.now() + 30_000;
        for (let i = 0; i < (result.managed ? 60 : 1); i++) {
          const status = await refreshService();
          if (isServiceReady(status)) {
            serviceMessage.value = result.managed
              ? "BFC 已按需启动，由 BrowserOS 管理；退出 BrowserOS 时会停止服务。"
              : "已连接独立运行的可信 BFC；该服务不归 BrowserOS 管理，也不会被关闭。";
            return;
          }
          if (!result.managed || i >= 59 || performance.now() >= deadline) break;
          await wait(500);
        }
        const code = serviceStatus.value?.message_code || "BFC_SERVICE_NOT_READY";
        serviceMessage.value = serviceFailureMessage(code);
      } catch (error) {
        const code = serviceErrorCode(error, "BFC_SERVICE_START_FAILED");
        const status = await refreshService().catch(() => null);
        serviceMessage.value = isServiceReady(status)
          ? "重新检查已核验本地 BFC 在线；启动回执异常，服务归属未重新确认。"
          : serviceFailureMessage(code, status?.message_code);
        // Only a successful native launch or stop can update the last known ownership.
      } finally {
        serviceBusy.value = false;
      }
    };
    const pending = attempt();
    launchServicePromise = pending;
    try {
      await pending;
    } finally {
      if (launchServicePromise === pending) launchServicePromise = null;
    }
  }

  async function stopService(): Promise<void> {
    if (serviceBusy.value || busy.value) return;
    serviceBusy.value = true;
    serviceMessage.value = "";
    try {
      const stopped = await bridge.bfcServiceStop();
      serviceManaged.value = false;
      await refreshService();
      serviceMessage.value = stopped
        ? "BrowserOS 启动的 BFC 服务已停止；本机收藏数据仍保留。"
        : "没有 BrowserOS 拥有的 BFC 进程；独立启动的服务不受影响。";
    } catch (error) {
      const code = String(error).match(/BFC_[A-Z0-9_]+/)?.[0] || "BFC_SERVICE_STOP_FAILED";
      serviceMessage.value = "停止 BFC 失败：" + code;
      await refreshService().catch(() => {});
    } finally {
      serviceBusy.value = false;
    }
  }

  async function ensureBilibiliTab(): Promise<string> {
    const active = browser.tabs.find((tab) => tab.id === browser.activeTabId);
    const existing = active && isBilibiliPage(active.url)
      ? active
      : browser.tabs.find((tab) => isBilibiliPage(tab.url));

    layout.activateView("browser");
    if (existing) {
      if (browser.activeTabId !== existing.id) await browser.tabSwitch(existing.id);
      activeTabId.value = existing.id;
      return existing.id;
    }

    await browser.tabNew(BILIBILI_HOME);
    const id = browser.activeTabId;
    if (!id || !browser.tabs.some((tab) => tab.id === id)) {
      throw new Error("BFC_BILIBILI_TAB_CREATE_FAILED");
    }
    activeTabId.value = id;
    return id;
  }

  async function bindSelectedReadbackTab(): Promise<string> {
    const selected = selectBfcReadbackTab(browser.tabs, browser.activeTabId);
    const id = selected.id;
    // UnifiedTabBar uses browser.activeTabId; force the matching native
    // WebView active (not a BFC module tab or a random Bilibili tab).
    layout.activateView("browser");
    await browser.tabSwitch(id);
    selectBfcReadbackTab(browser.tabs, browser.activeTabId, id);
    const safe = safeBfcTabSummary(selected);
    bridge.debugLog(`BFC_TAB_BIND tabId=${safe.tabId} title=${safe.title} url=${safe.url} favorites=${safe.isFavorites}`);
    activeTabId.value = id;
    return id;
  }

  function throwIfNativePageFailed(tabId: string): void {
    const failure = browser.getRecentNativeTabFailure(tabId);
    if (failure === "tls") throw new Error("BFC_NATIVE_TAB_TLS_FAILED");
    if (failure === "platform-limited") throw new Error("BFC_BILIBILI_HTTP_412");
    if (failure === "load") throw new Error("BFC_NATIVE_TAB_LOAD_FAILED");
  }

  function safeBfcError(error: unknown, fallback = "BFC_BROWSER_SCRIPT_ERROR"): string {
    const raw = String(error instanceof Error ? error.message : error);
    return raw.match(/BFC_[A-Z0-9_]+/)?.[0] || fallback;
  }

  async function navigateTab(tabId: string, target: string): Promise<void> {
    const tab = browser.tabs.find((item) => item.id === tabId);
    if (!tab) throw new Error("BFC_BILIBILI_TAB_NOT_FOUND");
    tab.url = target;
    tab.title = target;
    await browser.tabNavigate(tabId);
  }

  async function waitForStatus(
    readbackTicket: string,
    terminalStates: string[],
    timeoutMs: number,
    timeoutCode = "BFC_READBACK_TIMEOUT",
  ): Promise<BfcReadbackStatus> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (cancelRequested.value) throw new Error("BFC_READBACK_CANCELLED");
      if (activeTabId.value) throwIfNativePageFailed(activeTabId.value);
      const next = await bridge.bfcReadbackStatus(readbackTicket);
      readbackStatus.value = next;
      if (phase.value === "reading_favorites" && next.reported_total != null) {
        message.value = `已读取 ${next.items_captured}/${next.reported_total} 条，${next.pages_captured}/${next.expected_pages ?? "?"} 页；只读取可见页面。`;
      }
      if (terminalStates.includes(next.state)) return next;
      await wait(POLL_INTERVAL_MS);
    }
    throw new Error(timeoutCode);
  }

  async function stopAndShow(phaseValue: BfcPhase, text: string): Promise<void> {
    phase.value = phaseValue;
    message.value = text;
    layout.activateView("bfc");
  }

  async function openBiliPage(): Promise<void> {
    try {
      const tabId = await ensureBilibiliTab();
      const tab = browser.tabs.find((item) => item.id === tabId);
      if (!tab || !isBilibiliUrl(tab.url)) await navigateTab(tabId, BILIBILI_HOME);
      layout.activateView("browser");
      message.value = "已打开 B站官方页面。请正常登录并确认收藏夹可以在页面中显示，然后回到 BFC 点击「开始读取」。";
    } catch (error) {
      phase.value = "failed";
      message.value = String(error);
      layout.activateView("bfc");
    }
  }

  async function openLocalBfc(url: string): Promise<void> {
    if (busy.value || serviceBusy.value) return;
    // Opening a local workbench is a user action, but a previously successful
    // probe cannot establish the identity of the current listener.
    if (!serviceReady.value) {
      await startService();
      if (!serviceReady.value) return;
    }
    if (busy.value || serviceBusy.value) return;
    serviceBusy.value = true;
    let navigating = false;
    try {
      const status = await refreshService();
      if (!isServiceReady(status)) {
        serviceMessage.value = serviceFailureMessage(status.message_code || "BFC_SERVICE_NOT_READY");
        return;
      }
      serviceMessage.value = "本地 BFC 身份与只读能力已核验。";
      navigating = true;
      layout.activateView("browser");
      if (!(await browser.tabNew(url))) throw new Error("BFC_WORKBENCH_OPEN_FAILED");
    } catch (error) {
      layout.activateView("bfc");
      serviceMessage.value = serviceFailureMessage(serviceErrorCode(error, navigating
        ? "BFC_WORKBENCH_OPEN_FAILED" : "BFC_SERVICE_STATUS_FAILED"));
    } finally {
      serviceBusy.value = false;
    }
  }

  async function openLocalUpdates(): Promise<void> {
    await openLocalBfc(BFC_UPDATES);
  }

  async function openManualImport(): Promise<void> {
    await openLocalBfc(BFC_IMPORT);
  }

  async function startReadback(): Promise<void> {
    if (busy.value || serviceBusy.value) return;
    busy.value = true;
    cancelRequested.value = false;
    phase.value = "checking_service";
    message.value = "正在检查本地 BFC 服务。尚未向 B站读取任何内容。";
    readbackStatus.value = null;
    importResult.value = null;
    lastErrorCode.value = "";
    let activeTicket = "";

    try {
      const service = await refreshService();
      if (!service.online || service.local_only !== true || service.read_snapshot_only !== true
          || service.bilibili_network_requests !== 0) {
        throw new Error(service.message_code || "BFC_LOCAL_SERVICE_UNSAFE_OR_UNAVAILABLE");
      }

      const tabId = await bindSelectedReadbackTab();
      throwIfNativePageFailed(tabId);
      const created = await bridge.bfcReadbackBegin(tabId);
      activeTicket = created.ticket;
      ticket.value = activeTicket;

      phase.value = "checking_login";
      message.value = "正在检查当前 B站官方页面的可见登录状态；不会读取 Cookie 或账号凭据。";
      try {
        selectBfcReadbackTab(browser.tabs, browser.activeTabId, tabId);
        await bridge.evalInTab(tabId, "delete window.__browserosBfcCancelScan;");
        await bridge.evalInTab(tabId, buildLoginProbeScript(activeTicket));
      } catch (error) {
        if (safeBfcError(error) === "BFC_TAB_ID_MISMATCH") throw error;
        throwIfNativePageFailed(tabId);
        throw new Error("BFC_LOGIN_PROBE_INJECTION_FAILED");
      }

      const login = await waitForStatus(
        activeTicket,
        ["logged_in", "logged_out", "access_limited", "unknown", "failed"],
        LOGIN_TIMEOUT_MS,
        "BFC_LOGIN_PROBE_INJECTION_FAILED",
      );
      if (login.state === "logged_out") {
        await stopAndShow("logged_out", "当前页面没有检测到已登录账号。请打开 B站正常登录，再回到这里重新开始；不会读取或导出 Cookie。");
        return;
      }
      if (login.state === "access_limited") {
        await stopAndShow("access_limited", messageForCode(login.message_code));
        return;
      }
      if (login.state !== "logged_in" || !login.mid) {
        await stopAndShow(login.state === "failed" ? "failed" : "unknown",
          messageForCode(login.message_code || "BFC_LOGIN_IDENTITY_NOT_FOUND"));
        return;
      }

      const mid = login.mid;
      const current = browser.tabs.find((tab) => tab.id === tabId);
      if (!current) throw new Error("BFC_BILIBILI_TAB_NOT_FOUND");
      if (!isFavoritesUrl(current.url, mid)) {
        phase.value = "opening_favorites";
        message.value = "已确认页面存在登录态，正在打开该账号的官方收藏夹页面。";
        await navigateTab(tabId, `https://space.bilibili.com/${encodeURIComponent(mid)}/favlist`);
        await wait(2200);
      }

      phase.value = "reading_favorites";
      message.value = "正在读取收藏夹，单轮最多 3 页。遇数量缺口保留部分结果，遇安全验证或列表变化立即停止。";
      try {
        selectBfcReadbackTab(browser.tabs, browser.activeTabId, tabId);
        await bridge.evalInTab(tabId, buildFavoritesReadbackScript(activeTicket, mid));
      } catch (error) {
        if (safeBfcError(error) === "BFC_TAB_ID_MISMATCH") throw error;
        throwIfNativePageFailed(tabId);
        throw new Error("BFC_BROWSER_SCRIPT_ERROR");
      }
      const started = await waitForStatus(
        activeTicket, ["reading_favorites", "ready", "partial", "access_limited", "failed"],
        25_000, "BFC_BROWSER_SCRIPT_ERROR",
      );
      if (!["reading_favorites", "ready", "partial"].includes(started.state)) {
        await stopAndShow(started.state === "access_limited" ? "access_limited" : "failed",
          messageForCode(started.message_code || "BFC_BROWSER_SCRIPT_ERROR"));
        return;
      }

      const captured = await waitForStatus(
        activeTicket,
        ["ready", "partial", "access_limited", "failed", "outcome_unknown"],
        READBACK_TIMEOUT_MS,
      );
      if (captured.state === "partial") {
        await stopAndShow("partial", `已保留部分结果：${captured.items_captured} 条，${captured.pages_captured}/${captured.expected_pages} 页。发现数量缺口或达到单轮 3 页上限，已停止翻页。尚未完整核对；可手动保存到本地 BFC。本次结果仅在客户端会话内保留，重启后不保留。`);
        return;
      }
      if (captured.state === "access_limited") {
        await stopAndShow("access_limited", messageForCode(captured.message_code));
        return;
      }
      if (captured.state !== "ready") {
        await stopAndShow(
          captured.state === "outcome_unknown" ? "outcome_unknown" : "failed",
          messageForCode(captured.message_code || "BFC_BROWSER_SCRIPT_ERROR"),
        );
        return;
      }

      if (cancelRequested.value) return;
      phase.value = "ready_to_import";
      message.value = `页面读取完成：${captured.items_captured} 条，${captured.pages_captured}/${captured.expected_pages} 页。正在提交到本机 BFC 服务。`;
      busy.value = false;
      await finishReadback();
    } catch (error) {
      if (cancelRequested.value) {
        phase.value = "cancelled";
        message.value = "已取消本次读取。不会继续翻页或导入快照。";
        layout.activateView("bfc");
        return;
      }
      const code = safeBfcError(error);
      lastErrorCode.value = code;
      if (activeTicket) {
        try {
          const current = await bridge.bfcReadbackStatus(activeTicket);
          readbackStatus.value = current;
          if (current.state === "outcome_unknown") {
            await stopAndShow("outcome_unknown", "本地 BFC 服务的写入结果不确定。为避免重复导入，系统没有自动重试；请先到 BFC 工作台检查本次扫描记录。");
            return;
          }
          if (current.state === "ready") {
            await stopAndShow("ready_to_import", `快照已在内存中完整读取，但尚未确认写入本地 BFC：${code}。检查本地服务后，可手动重试一次保存。`);
            return;
          }
          await bridge.bfcReadbackCancel(activeTicket).catch(() => {});
        } catch {
          // The session may have expired or already been removed.
        }
      }
      await stopAndShow("failed", messageForCode(code));
    } finally {
      busy.value = false;
    }
  }

  async function finishReadback(): Promise<void> {
    if (busy.value || !ticket.value) return;
    const partial = readbackStatus.value?.state !== "ready";
    busy.value = true;
    phase.value = "importing";
    message.value = "正在使用本机 BFC 的 CSRF 会话保存快照。不会执行账号收藏写入。";
    try {
      const result = await bridge.bfcReadbackFinish(ticket.value);
      importResult.value = result;
      readbackStatus.value = await bridge.bfcReadbackStatus(ticket.value);
      phase.value = "imported";
      message.value = partial
        ? `BFC 已接收部分结果 ${result.cards} 条；未完成遍历和总数核对，不能视为完整同步。`
        : serviceStatus.value?.complete_snapshot === false
        ? `BFC 已接收 ${result.cards} 条收藏（${result.pages} 页，${result.unique} 个唯一 BV）。注意：当前 BFC 服务声明 completeSnapshot=false，因此该快照在工作台中仍应视为待核实/不完整，不代表完整同步。`
        : `BFC 已接收 ${result.cards} 条收藏（${result.pages} 页，${result.unique} 个唯一 BV）。`;
      layout.activateView("bfc");
    } catch (error) {
      const code = String(error instanceof Error ? error.message : error);
      lastErrorCode.value = code;
      const current = await bridge.bfcReadbackStatus(ticket.value).catch(() => null);
      if (current) readbackStatus.value = current;
      if (current?.state === "ready" || current?.state === "partial") {
        phase.value = current.state === "partial" ? "partial" : "ready_to_import";
        message.value = `本地 BFC 未确认收到本次快照（${code}）。读取结果仍保留在内存中；检查本地服务后可手动重试保存。`;
      } else if (current?.state === "outcome_unknown") {
        phase.value = "outcome_unknown";
        message.value = "本地 BFC 写入结果不确定。为避免重复导入，系统没有自动重试；请先检查本次扫描记录。";
      } else {
        phase.value = "failed";
        message.value = `保存到本地 BFC 失败：${code}`;
      }
      layout.activateView("bfc");
    } finally {
      busy.value = false;
    }
  }

  async function cancelReadback(): Promise<void> {
    const currentTicket = ticket.value;
    if (!currentTicket) return;
    if (["importing", "imported", "outcome_unknown"].includes(phase.value)) {
      message.value = "快照已开始提交到本机 BFC，不能撤销可能已经成功的写入；请先核对本次扫描记录。";
      return;
    }
    cancelRequested.value = true;
    const tabId = activeTabId.value || browser.activeTabId;
    if (tabId) {
      await bridge.evalInTab(
        tabId,
        `window.__browserosBfcCancelScan = ${JSON.stringify(currentTicket)};`,
      ).catch(() => {});
    }
    try {
      await bridge.bfcReadbackCancel(currentTicket);
      phase.value = "cancelled";
      message.value = "已取消本次读取。不会继续翻页或导入快照。";
      layout.activateView("bfc");
    } catch {
      cancelRequested.value = false;
      const current = await bridge.bfcReadbackStatus(currentTicket).catch(() => null);
      if (current) readbackStatus.value = current;
      phase.value = current?.state === "outcome_unknown" ? "outcome_unknown"
        : current?.state === "importing" ? "importing" : "failed";
      message.value = "无法确认读取已取消，可能已经开始本机导入。请先检查本次扫描记录，不要重复导入。";
      layout.activateView("bfc");
    }
  }

  return {
    phase,
    busy,
    message,
    serviceStatus,
    serviceReady,
    serviceBusy,
    serviceManaged,
    serviceMessage,
    readbackStatus,
    importResult,
    activeTabId,
    ticket,
    lastErrorCode,
    partialSnapshotWarning,
    refreshService,
    checkService,
    startService,
    stopService,
    openBiliPage,
    openLocalUpdates,
    openManualImport,
    startReadback,
    finishReadback,
    cancelReadback,
  };
});
