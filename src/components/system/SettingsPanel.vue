<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from "vue";
import type { NativeBuildIdentity } from "../../types";
import { compareBuildIdentity, defaultBrowserAction, nativeErrorMessage, secureFileAdapter, type FrontendBuildIdentity } from "../../application/platformDiagnostics.mjs";
const EngineeringHealthPanel = defineAsyncComponent(() => import("./EngineeringHealthPanel.vue"));
const AgentRuntimeExperimentPanel = defineAsyncComponent(() => import("./AgentRuntimeExperimentPanel.vue"));
const AiConfiguration = defineAsyncComponent(() => import("./AiConfiguration.vue"));
const WechatDraftPanel = defineAsyncComponent(() => import("./WechatDraftPanel.vue"));
import { bridge } from "../../bridge";
import { useSettingsStore, type KeymapScheme } from "../../settings/public";
import { useLayoutStore } from "../../stores/useLayoutStore";

const settings = useSettingsStore();
const healthOpen = ref(false);
const layout = useLayoutStore();
declare const __BROWSEROS_FRONTEND_BUILD__: FrontendBuildIdentity;
const frontendIdentity = typeof __BROWSEROS_FRONTEND_BUILD__ === "undefined" ? null : __BROWSEROS_FRONTEND_BUILD__;
const nativeIdentity = ref<NativeBuildIdentity | null>(null);
const diagnosticBusy = ref(false);
const buildStatus = computed(() => compareBuildIdentity(frontendIdentity, nativeIdentity.value));
const browserAction = computed(() => defaultBrowserAction(nativeIdentity.value));
const fileAdapter = computed(() => secureFileAdapter(nativeIdentity.value));
const buildStatusText = computed(() => ({
  unknown: "原生或前端构建信息不可用（旧客户端或读取失败）",
  mismatch: "前端与原生构建指纹不匹配，请核对安装包及旧进程",
  unverified: "来源或构建模式未能确认；不作为正式发布验收",
  "matching-source": "源码提交与权限指纹一致（不代表已安装产物或 GUI 验收）",
})[buildStatus.value]);
async function refreshBuildIdentity() {
  if (diagnosticBusy.value) return;
  diagnosticBusy.value = true;
  try { nativeIdentity.value = (await bridge.resourceStats()).build_identity ?? null; }
  catch { nativeIdentity.value = null; }
  finally { diagnosticBusy.value = false; }
}

// M1-4：默认浏览器设置。硬约束：只有在用户点击按钮并二次确认后才调用
// set_default_browser；应用安装/启动路径绝不触碰系统默认浏览器。
const defaultBrowser = ref<string>("");
const confirming = ref(false);
const setting = ref(false);

async function refreshDefaultBrowser() {
  try {
    defaultBrowser.value = await bridge.getDefaultBrowser();
  } catch (e) {
    defaultBrowser.value = nativeErrorMessage(e, "无法查询系统默认浏览器");
  }
}

async function onSetDefault() {
  if (browserAction.value === 'unknown' || browserAction.value === 'unsupported') return;
  if (!confirming.value) {
    confirming.value = true;
    return;
  }
  confirming.value = false;
  setting.value = true;
  try {
    const intent = await bridge.nativeIssueIntent('set_default_browser');
    const desktop = await bridge.setDefaultBrowser(intent);
    if (desktop === "WINDOWS_DEFAULT_APPS_SETTINGS_OPENED") {
      layout.showToast("已打开系统默认应用设置；请手动选择 BrowserOS 后重新查询");
    } else {
      layout.showToast("系统默认浏览器设置已提交，请核对查询结果");
    }
    await refreshDefaultBrowser();
  } catch (e) {
    layout.showToast(nativeErrorMessage(e, "设为默认浏览器失败"));
  } finally {
    setting.value = false;
  }
}

onMounted(async () => {
  await refreshBuildIdentity();
  if (browserAction.value === 'unsupported') defaultBrowser.value = '当前平台尚未实现';
  else await refreshDefaultBrowser();
});
</script>

<template>
  <div class="settings-panel">
    <div class="settings-section"><AiConfiguration /></div>
    <div class="settings-section"><WechatDraftPanel /></div>
    <div class="settings-section">
      <div class="section-title">外观</div>
      <div class="setting-item">
        <label>主题</label>
        <select v-model="settings.theme">
          <option value="light">浅色</option>
          <option value="dark">深色</option>
        </select>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">快捷键方案</div>
      <div class="setting-item">
        <label>键盘映射</label>
        <select :value="settings.keymapScheme" @change="settings.setKeymapScheme(($event.target as HTMLSelectElement).value as KeymapScheme)" aria-label="键盘映射">
          <option value="vscode">VS Code</option>
          <option value="idea">IntelliJ IDEA</option>
          <option value="eclipse">Eclipse</option>
        </select>
      </div>
      <p class="setting-desc">切换立即生效并保存。以下 IDE 键位以 Windows/Linux 为准；macOS 保留 Command+S，其他平台原生默认键位及系统拦截需另行验收。原生网页、终端与普通输入框不接管为代码编辑器。</p>
      <div class="section-title">代码工作区</div>
      <div class="keymap-preview">
        <template v-for="(keys, action) in settings.currentEditorKeymap" :key="action">
          <div v-if="settings.keymapScheme !== 'eclipse' || action !== 'find'" class="keymap-row"><span class="keymap-action">{{ settings.editorActionLabels[action] || action }}</span><kbd class="keymap-keys">{{ keys }}</kbd></div>
        </template>
      </div>
      <div class="section-title" style="margin-top:12px">浏览器 / 外壳</div>
      <div class="keymap-preview">
        <div v-for="(keys, action) in settings.currentKeymap" :key="action" class="keymap-row">
          <span class="keymap-action">{{ settings.actionLabels[action] || action }}</span>
          <span class="keymap-keys">{{ keys }}</span>
        </div>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">性能</div>
      <div class="setting-item">
        <label>自适应资源休眠</label>
        <input
          type="checkbox"
          :checked="settings.tabHibernation"
          :disabled="settings.tabHibernationBusy"
          @click.prevent="settings.setTabHibernation(!settings.tabHibernation)"
        />
        <span class="setting-desc">
          默认关闭。开启后根据可用内存自动采用 10 分钟 / 2 分钟 / 30 秒闲置阈值。嵌入式页签尝试保留网址与滚动位置；独立进程页签及宫格自动回收仅限通过安全检查的空白页，不保存表单内容。
        </span>
        <span v-if="settings.tabHibernationBusy" role="status">等待原生设置回执…</span>
        <template v-else-if="!settings.tabHibernationKnown">
          <span role="status">{{settings.tabHibernationError || '原生开关状态未确认'}}</span>
          <button type="button" @click="settings.setTabHibernation(settings.tabHibernation)">重新应用保存设置</button>
        </template>
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">Agent Runtime · 双引擎实验室</div>
      <AgentRuntimeExperimentPanel />
    </div>

    <div class="settings-section">
      <div class="section-title">默认浏览器</div>
      <div class="setting-item">
        <label>当前默认</label>
        <span class="mono-text">{{ defaultBrowser || "查询中…" }}</span>
      </div>
      <div class="setting-item">
        <label>设为默认</label>
        <button v-if="browserAction === 'direct' || browserAction === 'system-settings'" class="default-btn" :disabled="setting || diagnosticBusy" @click="onSetDefault">
          {{
            setting
              ? "设置中…"
              : confirming
                ? "确认修改系统默认浏览器？再次点击确认"
                : browserAction === "system-settings" ? "打开系统默认应用设置" : "将本应用设为系统默认浏览器"
          }}
        </button>
        <span v-if="browserAction === 'unsupported' || browserAction === 'unknown'" role="status">{{ browserAction === "unsupported" ? "当前平台尚未实现" : "原生能力未确认" }}</span>
        <button v-if="confirming" class="cancel-btn" @click="confirming = false">
          取消
        </button>
      </div>
      <div class="setting-desc">
        <span v-if="browserAction === 'system-settings'">经二次确认后打开系统设置，由用户手动选择默认浏览器；打开设置并不代表已完成。</span>
        <span v-else-if="browserAction === 'direct'">经二次确认后由原生系统适配器提交默认浏览器设置（仅 http/https）。</span>
        <span v-else>当前能力不可用或尚未确认。</span>
        应用安装与启动过程不会自动更改默认浏览器。
      </div>
    </div>

    <div class="settings-section">
      <div class="section-title">模块管理</div>
      <div class="setting-item">
        <span class="setting-desc">查看能力依赖、运行状态并停用可选模块。</span>
        <button class="default-btn" @click="layout.setView('capability-manager')">打开 Capability Manager</button>
      </div>
    </div>


    <div class="settings-section">
      <div class="section-title">工程健康 · 验证与证据</div>
      <div class="setting-item">
        <span class="setting-desc">查看当前 GitHub master 门禁、Rust 语义、供应链安全和证据资产。网络不可用时显示“未知”，不会假报通过。</span>
        <button type="button" class="default-btn" aria-controls="engineering-health-region" :aria-expanded="healthOpen" @click="healthOpen = !healthOpen">
          {{ healthOpen ? "收起工程健康" : "打开工程健康中心" }}
        </button>
      </div>
      <div id="engineering-health-region" v-if="healthOpen"><EngineeringHealthPanel /></div>
    </div>

    <div class="settings-section">
      <div class="section-title">关于</div>
      <div class="setting-item">
        <label>原生版本</label>
        <span>{{ nativeIdentity?.version || "未知" }}</span>
      </div>
      <div class="setting-item"><label>操作系统</label><span>{{ nativeIdentity ? nativeIdentity.platform + " / " + nativeIdentity.arch : "未知" }}</span></div>
      <div class="setting-item"><label>引擎类型</label><span>{{ nativeIdentity?.engine_family || "未知" }}</span></div>
      <div class="setting-item"><label>安全文件适配器</label><span>{{ ({"linux-dirfd":"Linux 授权目录描述符","windows-handle":"Windows 授权句柄","unsupported":"当前平台未实现","unknown":"原生能力未确认"})[fileAdapter] }}</span></div>
      <div class="setting-desc">适配器已编入不代表目录已授权；每次文件操作仍需原生检查。</div>
      <div class="setting-item"><label>渲染 IPC</label><span>{{ nativeIdentity?.renderer_protocol || "未知" }}</span></div>
      <div class="setting-item"><label>构建模式</label><span>{{ frontendIdentity?.mode || "未知" }} / {{ nativeIdentity?.mode || "未知" }}</span></div>
      <div class="setting-item"><label>源码分支</label><span class="build-value">{{ nativeIdentity?.branch || "未知或 detached" }}</span></div>
      <div class="setting-item"><label>前端提交</label><span class="build-value">{{ frontendIdentity?.commit || "未知" }} · {{ frontendIdentity?.tree || "unknown" }}</span></div>
      <div class="setting-item"><label>原生提交</label><span class="build-value">{{ nativeIdentity?.commit || "未知" }} · {{ nativeIdentity?.tree || "unknown" }}</span></div>
      <div class="setting-item"><label>前端策略</label><span class="build-value">{{ frontendIdentity?.policy_sha256 || "未知" }}</span></div>
      <div class="setting-item"><label>原生策略</label><span class="build-value">{{ nativeIdentity?.policy_sha256 || "未知" }}</span></div>
      <div class="setting-item">
        <span role="status" class="setting-desc">{{ buildStatusText }}</span>
        <button type="button" class="default-btn" :disabled="diagnosticBusy" @click="refreshBuildIdentity">{{ diagnosticBusy ? "查询中…" : "刷新诊断" }}</button>
        <button type="button" class="default-btn" :disabled="diagnosticBusy" @click="refreshDefaultBrowser">重新查询默认浏览器</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-panel {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
  background: #fff;
}
.settings-section {
  margin-bottom: 24px;
}
.section-title {
  font-size: 14px;
  font-weight: 600;
  color: #2b3a55;
  margin-bottom: 12px;
  padding-bottom: 6px;
  border-bottom: 1px solid #e5e6eb;
}
.setting-item {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 10px;
  font-size: 13px;
}
.setting-item label {
  width: 80px;
  color: #4e5969;
  flex-shrink: 0;
}
.setting-desc {
  font-size: 12px;
  color: #86909c;
  line-height: 1.5;
}
.setting-item select {
  height: 28px;
  border: 1px solid #e5e6eb;
  border-radius: 5px;
  padding: 0 8px;
  font-size: 13px;
  outline: none;
}
.keymap-preview {
  margin-top: 12px;
  border: 1px solid #e5e6eb;
  border-radius: 6px;
  overflow: hidden;
}
.keymap-row {
  display: flex;
  justify-content: space-between;
  padding: 8px 12px;
  font-size: 12px;
  border-bottom: 1px solid #f0f0f0;
}
.keymap-row:last-child {
  border-bottom: none;
}
.keymap-row:nth-child(even) {
  background: #fafbfc;
}
.keymap-action {
  color: #4e5969;
}
.keymap-keys {
  color: #2b6cb0;
  font-family: monospace;
  font-weight: 600;
}
.build-value {
  font-family: monospace;
  overflow-wrap: anywhere;
  min-width: 0;
}
.mono-text {
  font-family: monospace;
  font-size: 12px;
  color: #2b3a55;
}
.default-btn {
  height: 30px;
  padding: 0 14px;
  border: 1px solid #2b6cb0;
  border-radius: 6px;
  background: #fff;
  color: #2b6cb0;
  font-size: 13px;
  cursor: pointer;
}
.default-btn:hover:not(:disabled) {
  background: #2b6cb0;
  color: #fff;
}
.default-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.cancel-btn {
  height: 30px;
  padding: 0 12px;
  border: 1px solid #e5e6eb;
  border-radius: 6px;
  background: #fff;
  color: #4e5969;
  font-size: 13px;
  cursor: pointer;
}
</style>
