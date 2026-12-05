<script setup lang="ts">
import { CascadeContextMenu, ContextMenu, ContextMenuItem } from "../../../shared/ui";
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, ref, watch } from "vue";
const AiAssistant=defineAsyncComponent(()=>import("../../../components/system/AiAssistant.vue"));
import { contributionRegistry } from "../../../capability/contribution/registry";
import { CONTRIBUTION_SLOTS } from "../../../capability/contribution/types";
import { useFileStore } from "../state/useFileStore";
import { matchShortcut } from "../../../application/ideKeymap.mjs";
import { containsDocumentPath, documentPathName, documentPathParent, sameDocumentPath } from "../../../application/documentPaths.mjs";
import { useWorkbenchStore } from "../../../stores/useWorkbenchStore";
import { useLayoutStore } from "../../../stores/useLayoutStore";
import FileTreeNode from "./FileTreeNode.vue";
import VirtualFileTree from "./VirtualFileTree.vue";
import ProjectDirectoryBadges from "./ProjectDirectoryBadges.vue";
import { requestLocalGitIntent, type LocalGitMode } from "../../../composables/gitLocalNavigation";
import { requestIdeaProjectScan } from "../../../composables/ideaProjectNavigation";
import { requestVaultDirectory, finishVaultDirectory, observedVaultLinks } from "../../../composables/vaultNavigation";
import { requestCodingFileIntent, finishCodingFileIntent } from "../../../composables/codingFileNavigation.mjs";
import { isCapabilityActive } from "../../../capability/runtimeSingleton";
import { Crosshair, ChevronsDownUp, ChevronsUpDown, FilePlus, FolderPlus, RefreshCw, ChevronRight, ExternalLink, GitBranch, Database, Copy, Folder, Star, Pencil, Trash2, Terminal, Puzzle } from "@lucide/vue";

// ide=true：左树右编辑（文件主视图）；ide=false：纯树（浏览视图右侧 Dock 窄栏）
const props = withDefaults(defineProps<{ ide?: boolean }>(), { ide: false });
const ws = useFileStore();
function saveInlineOnKey(event: KeyboardEvent) {
  if (!ws.inlineFile || !(matchShortcut(event, "Ctrl+S") || matchShortcut(event, "Meta+S"))) return;
  event.preventDefault(); event.stopPropagation(); void ws.saveInline();
}
const workbench = useWorkbenchStore();
const layout = useLayoutStore();
// File menu is a projection of active capability contributions, not another stored source.
const fileContextActions = computed(() => contributionRegistry
  .getSurfaceContributions(CONTRIBUTION_SLOTS.MENUS)
  .filter(item => item.view === "file-context"));

// 文件夹树宽度拖拽调整（鼠标按住右边缘手柄左右拖）
function startResize(e: MouseEvent) {
  const startX = e.clientX;
  const startW = layout.fileTreeWidth;
  const move = (ev: MouseEvent) => layout.setFileTreeWidth(startW + ev.clientX - startX);
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

const fileArea = ref<HTMLElement | null>(null);
const ftreeBody = ref<HTMLElement | null>(null);
const gitContextActions = computed(() => fileContextActions.value.filter(item => item.capabilityId === "git"));
const otherContextActions = computed(() => fileContextActions.value.filter(item => item.capabilityId !== "git"));
const contextMarkers = computed(() => {
  const entry = ws.fileCtx.entry;
  if (!entry) return new Set<string>();
  const path = entry.is_dir ? entry.path : documentPathParent(entry.path);
  const labels = new Set<string>();
  for (const [root, markers] of ws.projectMarkers) {
    try {
      if (sameDocumentPath(root, path) || containsDocumentPath(root, path)) {
        for (const marker of markers ?? []) labels.add(marker);
      }
    } catch { /* Hints cannot grant or deny native access. */ }
  }
  return labels;
});
const virtualTree = ref(true);
const virtualTreeView = ref<InstanceType<typeof VirtualFileTree>|null>(null);
// Local presentation-only menu state; file operations remain owned by useFileStore.
const fileActionsOpen = ref(false);
const projectFinderOpen = ref(false);
function startRename(){if(ws.fileCtx.entry){ws.fileCtx.newName=ws.fileCtx.entry.name;ws.fileCtx.making="rename";}}
function confirmContextForm(){const entry=ws.fileCtx.entry;if(ws.fileCtx.making==="rename"&&entry)void ws.ctxRename(entry,ws.fileCtx.newName);else if(ws.fileCtx.making==="delete"&&entry)void ws.ctxDelete(entry,true);else if(ws.fileCtx.making==="file")void ws.ctxNewFile();else if(ws.fileCtx.making==="dir")void ws.ctxNewDir();}
onBeforeUnmount(()=>{if(props.ide){ws.closeFileAi();ws.closeFileProperties();ws.closeProjectBuild();ws.cancelFilePaste();ws.cancelBatchDelete();ws.setFileSelection(false);ws.closeFileCtx();}});
const projectQuery = ref("");
const projectKind = ref("all");
const matchedProjects = computed(() => {
  const query = projectQuery.value.trim().toLocaleLowerCase();
  return [...ws.projectCatalog.entries()].map(([path,labels])=>[path,observedVaultLinks(path)?["双链知识库",...labels.filter(label=>label!=="Markdown"&&label!=="双链知识库")]:labels] as [string,string[]])
    .filter(([path, labels]) => labels?.length && (projectKind.value === "all" || labels.includes(projectKind.value)) && (!query || path.toLocaleLowerCase().includes(query) || labels.some(label => label.toLocaleLowerCase().includes(query))))
    .sort(([a], [b]) => a.localeCompare(b));
});
const inlineConflictTarget = ref("");
watch(() => ws.activeInlineConflict?.path, () => { inlineConflictTarget.value = ""; });
function openKnowledgeVault(){
  const entry=ws.fileCtx.entry;
  if(!entry?.is_dir||!isCapabilityActive('vault'))return;
  try{
    const intent=requestVaultDirectory(entry.path);
    if(!intent){layout.showToast('已有待处理的知识库打开请求，请先确认或取消。');return;}
    if(layout.activateView('vault'))ws.closeFileCtx();else finishVaultDirectory(intent.id);
  }catch{layout.showToast('目录身份无法核对，未打开知识库。');}
}
function openIdeaProjectScan() {
  const entry=ws.fileCtx.entry;
  if(!entry)return;
  const path=entry.is_dir?entry.path:documentPathParent(entry.path);
  requestIdeaProjectScan(path);
  ws.closeFileCtx();
  layout.activateView("db");
}
function openCodingWorkspace(){
  const entry=ws.fileCtx.entry;
  if(!entry||!isCapabilityActive('agent'))return;
  try{
    const request=requestCodingFileIntent(entry,[...ws.projectCatalog.keys()]);
    if(!request){
      layout.showToast('已有尚未处理的编码工作区请求，请先处理或取消。');
      if(layout.activateView('agents'))ws.closeFileCtx();
      return;
    }
    ws.closeFileCtx();
    if(!layout.activateView('agents'))finishCodingFileIntent(request.serial);
  }catch{layout.showToast('无法核对项目路径，未发送编码工作区请求。');}
}
function openLocalGit(mode:LocalGitMode) {
  const entry=ws.fileCtx.entry;
  if(!entry)return;
  requestLocalGitIntent(entry.path,mode,entry.is_dir?'directory':'file');
  ws.closeFileCtx();
  layout.activateView("repo");
}

const vLazyThumb = {
  mounted(el: HTMLElement, binding: { value: () => void }) {
    if (!("IntersectionObserver" in window)) {
      binding.value();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        binding.value();
        observer.disconnect();
      },
      { rootMargin: "480px 0px" }
    );
    observer.observe(el);
    (el as HTMLElement & { __lazyThumbCleanup?: () => void }).__lazyThumbCleanup = () => observer.disconnect();
  },
  unmounted(el: HTMLElement) {
    (el as HTMLElement & { __lazyThumbCleanup?: () => void }).__lazyThumbCleanup?.();
  },
};

function scrollToLocate() {
  if(virtualTree.value&&virtualTreeView.value){virtualTreeView.value.locate();return;}
  const el = ftreeBody.value?.querySelector(".tnode.locate") as HTMLElement | null;
  el?.scrollIntoView({ block: "center" });
}

// 定位目标变化后滚动到可视区域
watch(
  [() => ws.locateTarget,virtualTree],
  () => setTimeout(scrollToLocate, 80)
);

onMounted(async () => {
  if (!ws.treeRoots.length) await ws.loadTree();
  // 打开软件 / 进入目录后自动定位到当前打开位置
  ws.locateCurrent();
  setTimeout(scrollToLocate, 140);
});
</script>

<template>
  <div ref="fileArea" class="file-ide" :class="{ 'with-edit': props.ide }">
    <!-- 左：文件夹树（VSCode 资源管理器式） -->
    <div v-show="!workbench.collapsed" class="ftree" :style="{ width: layout.fileTreeWidth + 'px' }">
      <div class="ftree-head">
        <span class="ftree-title">文件</span>
        <button title="新建文件" aria-label="新建文件" @click="ws.quickNew('file')"><FilePlus :size="15" /></button>
        <button title="刷新目录" aria-label="刷新目录" @click="ws.refreshTree"><RefreshCw :size="15" /></button>
        <button title="查找已识别项目" aria-label="查找已识别项目" :aria-expanded="projectFinderOpen" @click="projectFinderOpen=!projectFinderOpen"><Crosshair :size="15" /></button>
        <button title="更多文件操作" aria-label="更多文件操作" :aria-expanded="fileActionsOpen" aria-controls="file-actions" @click="fileActionsOpen=!fileActionsOpen">···</button>
      </div>
      <div v-if="props.ide" class="file-selection-tools"><button :aria-pressed="ws.selectingFiles" :disabled="ws.pasteBusy" @click="ws.setFileSelection(!ws.selectingFiles)">{{ws.selectingFiles?`取消多选 (${ws.selectedFiles.length})`:"多选"}}</button><template v-if="ws.selectingFiles&&ws.selectedFiles.length"><button :disabled="ws.pasteBusy" @click="ws.stageFileClipboard('cut')">剪切所选</button><button :disabled="ws.pasteBusy" @click="ws.stageFileClipboard('copy')">复制所选</button><button :disabled="ws.pasteBusy" @click="ws.exportSystemFileClipboard()">复制到系统剪贴板</button><button :disabled="ws.pasteBusy" @click="ws.prepareBatchDelete()">删除所选…</button></template><button :disabled="ws.pasteBusy" @click="ws.importSystemFileClipboard()">导入系统文件剪贴板</button><template v-if="ws.fileClipboard"><button :disabled="ws.pasteBusy" @click="ws.prepareFilePaste()">粘贴到当前目录 ({{ws.fileClipboard.entries.length}})</button><button :disabled="ws.pasteBusy" @click="ws.clearFileClipboard()">清空</button></template></div>
      <p v-if="props.ide&&ws.fileOperationStatus" class="file-operation-status" role="status">{{ws.fileOperationStatus}}</p>
      <section v-if="props.ide&&ws.deletePlan" class="file-operation-panel" aria-label="确认批量删除">
        <strong>永久删除 {{ws.deletePlan.length}} 项</strong><ul><li v-for="entry in ws.deletePlan" :key="entry.path">{{entry.path}}</li></ul>
        <small>目录及其中内容将被永久删除。失败即停止，不自动重试或撤销。</small>
        <div><button @click="ws.cancelBatchDelete()">取消</button><button :disabled="ws.pasteBusy" @click="ws.confirmBatchDelete()">确认永久删除</button></div>
      </section>
      <section v-if="props.ide&&ws.pastePlan" class="file-operation-panel" aria-label="确认文件操作"><strong>{{ws.pastePlan.mode==='cut'?'移动':'复制'}} {{ws.pastePlan.items.length}} 项</strong><small>目标目录：{{ws.pastePlan.destination}}</small><ul><li v-for="item in ws.pastePlan.items" :key="item.entry.path">{{item.entry.path}} → {{item.target}}</li></ul><small>不覆盖同名项；失败即停止，已完成项不自动撤销。复制仅复制内容；原生流式复制单文件最多 4 GiB、单目录最多 16 GiB / 10000 项；不保留 ACL/时间戳。大文件需等待原生确认，拒绝特殊文件，失败可能保留暂存目录。</small><div><button :disabled="ws.pasteBusy" @click="ws.confirmFilePaste()">确认执行</button><button @click="ws.cancelFilePaste()">取消</button></div></section>
      <div v-if="fileActionsOpen" id="file-actions" class="file-actions" role="group" aria-label="文件操作">
        <button @click="ws.quickNew('dir');fileActionsOpen=false"><FolderPlus :size="14" /> 新建文件夹</button>
        <button @click="ws.locateCurrent();fileActionsOpen=false"><Crosshair :size="14" /> 定位当前目录</button>
        <button @click="ws.expandAllTree();fileActionsOpen=false"><ChevronsUpDown :size="14" /> 全部展开</button>
        <button @click="ws.collapseAllTree();fileActionsOpen=false"><ChevronsDownUp :size="14" /> 全部折叠</button>
        <button type="button" :disabled="!!ws.dragSource" :aria-pressed="virtualTree" @click="virtualTree=!virtualTree;fileActionsOpen=false">{{virtualTree?'切换到分批文件树':'切换到虚拟滚动文件树'}}</button>
        <button @click="ws.toggleRecoveryPanel();fileActionsOpen=false">恢复加密草稿</button>
      </div>
      <section v-if="projectFinderOpen" class="project-finder" aria-label="查找已识别项目">
        <div class="project-finder-head"><strong>项目定位</strong><button type="button" aria-label="关闭项目定位" @click="projectFinderOpen=false">×</button></div>
        <input v-model="projectQuery" placeholder="搜索名称或路径" aria-label="搜索已识别项目" />
        <div class="project-filters" role="group" aria-label="项目类型">
          <button v-for="kind in ['all','IDEA','Git','Obsidian','双链知识库','Markdown']" :key="kind" type="button" :aria-pressed="projectKind===kind" @click="projectKind=kind">{{kind==='all'?'全部':kind}}</button>
        </div>
        <small>仅搜索本次浏览已识别的项目，最多保留 2048 项；展开更多目录可发现项目。不扫描全盘。</small>
        <p v-if="ws.projectCatalogLimited" role="status">已达到项目索引上限，部分较早发现已移出。重新浏览相应目录可再次识别。</p>
        <div class="project-results">
          <button v-for="[path,labels] in matchedProjects.slice(0,100)" :key="path" type="button" :title="path" @click="ws.locateTo(path)">
            <strong>{{documentPathName(path)}}</strong><span>{{labels?.join(' · ')}}</span><small>{{path}}</small>
          </button>
          <p v-if="!matchedProjects.length">暂无匹配的已识别项目</p>
          <p v-else-if="matchedProjects.length>100">仅显示前 100 项，请缩小搜索范围。</p>
        </div>
      </section>
      <section v-if="ws.recoveryPanelOpen" class="draft-recovery" aria-label="加密草稿恢复">
        <div class="draft-recovery-heading">
          <strong>加密草稿</strong>
          <button :disabled="ws.recoveryLoading" @click="ws.loadRecoverableDrafts()">刷新</button>
          <button aria-label="关闭草稿列表" @click="ws.toggleRecoveryPanel()">✕</button>
        </div>
        <p>原文件被移动或删除后也可恢复。打开后编辑独立副本，再另存为新文件。</p>
        <p v-if="ws.recoveryError" role="status">{{ ws.recoveryError }}</p>
        <p v-if="ws.recoveryLoading" role="status">正在读取…</p>
        <p v-else-if="!ws.recoverableDrafts.length">没有可恢复的草稿</p>
        <ul>
          <li v-for="draft in ws.recoverableDrafts" :key="draft.recovery_id">
            <span class="draft-recovery-path" :title="draft.path">{{ draft.path || draft.recovery_id }}</span>
            <small v-if="draft.updated_at_ms">{{ new Date(draft.updated_at_ms).toLocaleString() }}</small>
            <small v-if="draft.error">{{ draft.error }}</small>
            <div>
              <button :disabled="ws.recoveryActionBusy || !!draft.error" @click="ws.openRecoveredDraft(draft.recovery_id)">打开恢复副本</button>
              <button :disabled="ws.recoveryActionBusy || !draft.revision || ws.editorRecoveryId === draft.recovery_id" @click="ws.discardRecoverableDraft(draft.recovery_id)">删除记录</button>
            </div>
          </li>
        </ul>
        <button v-if="ws.recoveryNextCursor" :disabled="ws.recoveryLoading" @click="ws.loadRecoverableDrafts(true)">加载更多</button>
      </section>
      <div class="ftree-body" ref="ftreeBody">
        <VirtualFileTree v-if="virtualTree" ref="virtualTreeView" :ide="props.ide" />
        <template v-else>
          <FileTreeNode v-for="r in ws.treeRoots" :key="r.path" :entry="r" :depth="0" :ide="props.ide"/>
        </template>
        <div v-if="!ws.treeRoots.length" class="ftree-empty">加载中…</div>
      </div>
      <div class="ftree-resizer" @mousedown.prevent="startResize" title="拖拽调整宽度"></div>
    </div>

    <!-- 右：预览 / 编辑（IDE 模式） -->
    <div v-if="props.ide" class="fedit">
      <section v-if="ws.fileProperties" class="file-operation-panel" aria-label="文件属性">
        <header><strong>文件属性</strong><button @click="ws.closeFileProperties()">关闭</button></header>
        <p role="status">{{ws.fileProperties.message}}</p>
        <dl>
          <dt>名称</dt><dd>{{ws.fileProperties.entry.name}}</dd>
          <dt>路径</dt><dd>{{ws.fileProperties.entry.path}}</dd>
          <template v-if="ws.fileProperties.state==='ready'&&ws.fileProperties.metadata">
            <dt>类型</dt><dd>{{ws.fileProperties.metadata.is_dir?'目录':'文件'}}</dd>
            <dt>大小</dt><dd>{{ws.fileProperties.metadata.size===null?'按需计算目录大小':ws.fileProperties.metadata.size.toLocaleString()+' 字节'}}</dd>
            <dt>修改时间</dt><dd>{{ws.fileProperties.metadata.modified_ms===null?'不可用':new Date(ws.fileProperties.metadata.modified_ms).toLocaleString()}}</dd>
            <dt>创建时间</dt><dd>{{ws.fileProperties.metadata.created_ms===null?'文件系统未提供':new Date(ws.fileProperties.metadata.created_ms).toLocaleString()}}</dd>
            <dt>只读标志</dt><dd>{{ws.fileProperties.metadata.readonly?'是':'否'}}</dd>
            <template v-if="ws.fileProperties.metadata.unix_mode!==null"><dt>Unix 权限位</dt><dd>{{ws.fileProperties.metadata.unix_mode.toString(8).padStart(4,'0')}}</dd></template>
            <template v-if="ws.fileProperties.metadata.windows_attributes!==null"><dt>Windows 属性位</dt><dd>0x{{ws.fileProperties.metadata.windows_attributes.toString(16)}}</dd></template>
            <template v-if="ws.fileProperties.metadata.directory_stats">
              <dt>包含文件</dt><dd>{{ws.fileProperties.metadata.directory_stats.files.toLocaleString()}}</dd>
              <dt>包含子目录</dt><dd>{{ws.fileProperties.metadata.directory_stats.directories.toLocaleString()}}</dd>
              <dt>逻辑大小</dt><dd>{{ws.fileProperties.metadata.directory_stats.bytes.toLocaleString()}} 字节</dd>
            </template>
          </template>
        </dl>
        <button v-if="ws.fileProperties.state==='ready'&&ws.fileProperties.metadata?.is_dir" @click="ws.inspectFileProperties(ws.fileProperties.entry,true)">计算目录大小与数量</button>
        <small v-if="ws.fileProperties.entry.is_dir">最多统计 10000 项、64 层；遇到链接、无权限项或超限不返回不完整总数。统计不是文件系统快照。</small>
      </section>
      <section v-if="ws.fileAi" class="file-operation-panel" aria-label="文件 AI 助手"><header><strong>文件 AI 助手 · {{ws.fileAi.path}}</strong><button @click="ws.closeFileAi()">关闭</button></header><p role="status">{{ws.fileAi.message}}</p><AiAssistant v-if="ws.fileAi.state==='ready'" :key="ws.fileAi.path" scope="workbench" :context="ws.fileAi.context"/></section>
      <section v-if="ws.fileBuild" class="file-operation-panel" aria-label="项目构建工具">
        <header><strong>项目构建工具</strong><button @click="ws.closeProjectBuild()">关闭</button></header>
        <small>{{ws.fileBuild.path}}</small><p role="status">{{ws.fileBuild.message}}</p>
        <template v-if="ws.fileBuild.state==='ready'">
          <div v-for="command in ws.fileBuild.commands" :key="command.command">
            <strong>{{command.tool}}</strong> <code>{{command.command}}</code>
            <button @click="ws.copyProjectBuildCommand(command.command)">复制命令</button>
            <button v-if="ws.canRunProjectBuild(command.command)" :disabled="ws.buildBusy||ws.buildRun?.status==='running'" @click="ws.reviewProjectBuild(command.command)">独立运行…</button>
            <small v-else>当前原生平台仅支持终端手工运行该工具。</small>
            <small>{{command.detail}}</small>
          </div>
          <div v-if="ws.buildReview" role="group" aria-label="确认项目构建">
            <strong>确认执行 {{ws.buildReview}}？</strong><small>项目：{{ws.fileBuild.path}}。构建脚本可执行项目代码、联网及写入文件；不是沙箱。仅在信任此项目时执行，最长 600 秒。</small>
            <button :disabled="ws.buildBusy" @click="ws.startProjectBuild()">确认运行</button><button @click="ws.buildReview=null">取消</button>
          </div>
          <button @click="ws.openProjectBuildTerminal()">打开项目终端</button>
          <button :disabled="ws.buildBusy" @click="ws.refreshProjectBuild()">刷新运行及历史</button>
          <p role="status">{{ws.buildStatus}}</p>
          <div v-if="ws.buildRun">
            <strong>运行 {{ws.buildRun.run_id}}</strong><small>{{ws.buildRun.status}} · exit {{ws.buildRun.exit_code??'—'}}</small>
            <button v-if="ws.buildRun.status==='running'" :disabled="ws.buildBusy" @click="ws.cancelProjectBuild()">请求取消</button>
            <small v-if="ws.buildRun.truncated">输出已截断</small>
            <pre style="max-height:220px;overflow:auto;white-space:pre-wrap">{{ws.buildRun.output_tail}}</pre>
          </div>
          <details v-for="run in ws.buildHistory" :key="run.run_id"><summary>{{run.finished_at}} · {{run.status}} · {{run.run_id}}</summary><small>exit {{run.exit_code??'—'}}<template v-if="run.truncated"> · 输出已截断</template></small><pre style="max-height:220px;overflow:auto;white-space:pre-wrap">{{run.output_tail}}</pre></details>
          <small>运行与历史复用现有原生进程监管；关闭面板不会取消执行。</small>
        </template>
      </section>
      <template v-if="ws.inlineFile">
        <div class="fedit-head">
          <span class="fedit-name" :title="ws.inlineFile">{{ documentPathName(ws.inlineFile) }}</span>
          <div class="fedit-actions">
            <button v-if="ws.inlineIsMd" @click="ws.inlineToggleEdit">
              {{ ws.inlineEdit ? "👁 预览" : "✎ 编辑" }}
            </button>
            <button class="primary" @click="ws.saveInline">💾 保存</button>
            <button @click="ws.closeInline" title="关闭">✕</button>
          </div>
        </div>
        <section v-if="ws.activeInlineConflict" class="inline-conflict" aria-label="行内保存冲突恢复">
          <p role="status">保存结果未确认，本地编辑仍保留。请查看磁盘版本或另存新文件，不会自动覆盖。</p>
          <details v-if="ws.activeInlineConflict.disk !== null"><summary>查看磁盘版本（最多 12000 字符）</summary><pre>{{ ws.activeInlineConflict.disk.slice(0, 12000) }}</pre></details>
          <p v-else-if="ws.activeInlineConflict.diskError">原路径当前无法读取。</p>
          <form @submit.prevent="ws.saveConflictCopy('inline', inlineConflictTarget)">
            <label>新文件绝对路径 <input v-model="inlineConflictTarget" :disabled="ws.conflictCopyBusy" autocomplete="off" spellcheck="false"></label>
            <button type="submit" :disabled="ws.conflictCopyBusy || !inlineConflictTarget.trim()">保留冲突副本（不覆盖）</button>
          </form>
          <p v-if="ws.activeInlineConflict.savedCopy">副本已保存：{{ ws.activeInlineConflict.savedCopy }}</p>
        </section>
        <div
          v-if="ws.inlineIsMd && !ws.inlineEdit"
          class="md-preview fedit-body"
          v-html="ws.inlineHtml"
        ></div>
        <textarea
          v-else
          :value="ws.inlineText" @input="ws.setInlineText(($event.target as HTMLTextAreaElement).value)"
          class="file-editor fedit-body" @keydown="saveInlineOnKey"
          spellcheck="false"
          placeholder="文件内容..."
        ></textarea>
      </template>
      <template v-else-if="ws.previewDir">
        <div class="fedit-head">
          <span class="fedit-name" :title="ws.previewDir">{{ documentPathName(ws.previewDir) }}</span>
          <div class="fedit-actions">
            <label class="thumb-size">
              缩略图
              <input
                type="range"
                min="72"
                max="260"
                :value="ws.previewTileSize"
                @input="ws.setPreviewTileSize(Number(($event.target as HTMLInputElement).value))"
              />
            </label>
            <button v-if="ws.compareImages.length" @click="ws.clearCompareImages">清空对比</button>
          </div>
        </div>
        <div class="dir-preview fedit-body">
          <div v-if="ws.previewLoading" class="dir-preview-empty">加载中…</div>
          <div v-else-if="ws.previewError" class="dir-preview-empty warn">{{ ws.previewError }}</div>
          <template v-else>
            <div v-if="ws.compareImages.length" class="compare-strip">
              <div
                v-for="img in ws.compareImages"
                :key="img.path"
                class="compare-card"
                :style="{ width: ws.previewTileSize * 1.4 + 'px' }"
              >
                <img v-if="ws.previewImages[img.path]" :src="ws.previewImages[img.path]" :alt="img.name" />
                <div v-else v-lazy-thumb="() => ws.loadPreviewImage(img)" class="compare-loading">加载中</div>
                <div class="compare-actions">
                  <button title="左移" @click="ws.moveCompareImage(img.path, -1)">←</button>
                  <span :title="img.path">{{ img.name }}</span>
                  <button title="右移" @click="ws.moveCompareImage(img.path, 1)">→</button>
                  <button title="移出对比" @click="ws.toggleCompareImage(img)">×</button>
                </div>
              </div>
            </div>
            <div
              v-if="ws.previewEntries.some(ws.isImageEntry)"
              class="thumb-grid"
              :style="{ gridTemplateColumns: `repeat(auto-fill, minmax(${ws.previewTileSize}px, 1fr))` }"
            >
              <button
                v-for="img in ws.previewEntries.filter(ws.isImageEntry)"
                :key="img.path"
                class="thumb-card"
                :class="{ selected: ws.compareImages.some((it) => it.path === img.path) }"
                :title="img.path"
                v-lazy-thumb="() => ws.loadPreviewImage(img)"
                :aria-pressed="ws.selectingFiles?ws.isFileSelected(img):undefined"
                @contextmenu="ws.onFileContext($event,img)"
                @click="ws.selectingFiles?ws.toggleFileSelection(img):ws.toggleCompareImage(img)"
              >
                <img v-if="ws.previewImages[img.path]" :src="ws.previewImages[img.path]" :alt="img.name" />
                <span v-else-if="ws.previewImageErrors[img.path]" class="thumb-missing" :title="ws.previewImageErrors[img.path]">无法预览</span>
                <span v-else class="thumb-missing">加载中</span>
                <small>{{ img.name }}</small>
              </button>
            </div>
            <div class="dir-list">
              <button
                v-for="entry in ws.previewEntries.filter((it) => !ws.isImageEntry(it))"
                :key="entry.path"
                class="dir-row"
                :title="entry.path"
                :aria-pressed="ws.selectingFiles?ws.isFileSelected(entry):undefined"
                :class="{'batch-selected':ws.selectingFiles&&ws.isFileSelected(entry)}"
                @contextmenu="ws.onFileContext($event,entry)"
                @click="ws.selectingFiles?ws.toggleFileSelection(entry):entry.is_dir ? ws.openDirPreview(entry) : ws.openFileInline(entry)"
              >
                <span>{{ entry.is_dir ? "📁" : "📄" }}</span>
                <span class="dir-entry-name">{{ entry.name }}</span>
                <ProjectDirectoryBadges v-if="entry.is_dir" :path="entry.path" />
              </button>
            </div>
            <div v-if="!ws.previewEntries.length" class="dir-preview-empty">空目录</div>
          </template>
        </div>
      </template>
      <div v-else class="fedit-empty">
        <p>👈 点击左侧文件查看 / 编辑</p>
        <p class="dim">文件夹点击展开，右键可新建 / 重命名 / 删除</p>
      </div>
    </div>

    <!-- Full file workbench: sibling cascading panes stay inside the file/editor area.
         Keep the existing browser Dock menu: native browser WebViews cannot be covered by DOM. -->
    <CascadeContextMenu
      v-if="props.ide && ws.fileCtx.show"
      :key="ws.fileCtx.serial"
      :x="ws.fileCtx.x" :y="ws.fileCtx.y" :boundary="fileArea"
      :form-mode="!!ws.fileCtx.making"
      @dismiss="ws.closeFileCtx()"
    >
      <template #default="{ active, openGroup }">
        <template v-if="ws.fileCtx.making">
          <div class="ctx-title">{{ws.fileCtx.making==='rename'?'重命名':ws.fileCtx.making==='delete'?'确认删除':ws.fileCtx.making==='file'?'新建文件':'新建目录'}}</div>
          <p v-if="ws.fileCtx.making==='delete'" class="file-operation-status">永久删除 {{ws.fileCtx.entry?.path}}？此操作不可恢复。</p>
          <input v-else v-model="ws.fileCtx.newName" class="ctx-input" aria-label="新名称" @keydown.enter.prevent="confirmContextForm"/>
          <div class="cascade-form-actions">
            <button v-if="ws.fileCtx.making==='delete'" type="button" @click="ws.fileCtx.making=''">返回菜单</button>
            <button type="button" :disabled="ws.fileCtx.making!=='delete'&&!ws.fileCtx.newName.trim()" @click="confirmContextForm">{{ws.fileCtx.making==='delete'?'永久删除':'确认'}}</button>
            <button v-if="ws.fileCtx.making!=='delete'" type="button" @click="ws.fileCtx.making=''">返回菜单</button>
          </div>
        </template>
        <template v-else>
          <ContextMenuItem data-menu-group="new" aria-haspopup="menu" :aria-expanded="active === 'new'" @click="openGroup('new', true)">
            <FilePlus :size="15" /> 新建 <ChevronRight class="menu-arrow" :size="14" />
          </ContextMenuItem>
          <template v-if="ws.fileCtx.entry">
            <ContextMenuItem data-menu-group="open" aria-haspopup="menu" :aria-expanded="active === 'open'" @click="openGroup('open', true)">
              <ExternalLink :size="15" /> 打开方式 <ChevronRight class="menu-arrow" :size="14" />
            </ContextMenuItem>
            <div class="ctx-sep" role="separator"></div>
            <ContextMenuItem data-menu-group="path" aria-haspopup="menu" :aria-expanded="active === 'path'" @click="openGroup('path', true)">
              <Copy :size="15" /> 复制路径 <ChevronRight class="menu-arrow" :size="14" />
            </ContextMenuItem>
            <div class="ctx-sep" role="separator"></div>
            <ContextMenuItem data-menu-group="git" aria-haspopup="menu" :aria-expanded="active === 'git'" @click="openGroup('git', true)">
              <GitBranch :size="15" /> {{ contextMarkers.has("Git") ? "Git" : "Git · 查找仓库" }} <ChevronRight class="menu-arrow" :size="14" />
            </ContextMenuItem>
            <ContextMenuItem data-menu-group="project" aria-haspopup="menu" :aria-expanded="active === 'project'" @click="openGroup('project', true)">
              <Database :size="15" /> {{ contextMarkers.has("IDEA") ? "IDEA 项目" : "项目工具" }} <ChevronRight class="menu-arrow" :size="14" />
            </ContextMenuItem>
            <ContextMenuItem v-if="ws.fileCtx.entry.is_dir" data-menu-group="directory" aria-haspopup="menu" :aria-expanded="active === 'directory'" @click="openGroup('directory', true)">
              <Folder :size="15" /> 目录管理 <ChevronRight class="menu-arrow" :size="14" />
            </ContextMenuItem>
            <ContextMenuItem v-if="otherContextActions.length" data-menu-group="extensions" aria-haspopup="menu" :aria-expanded="active === 'extensions'" @click="openGroup('extensions', true)">
              <Puzzle :size="15" /> 扩展操作 <ChevronRight class="menu-arrow" :size="14" />
            </ContextMenuItem>
            <div class="ctx-sep" role="separator"></div>
            <ContextMenuItem @click="startRename"><Pencil :size="15" /> 重命名</ContextMenuItem>
            <ContextMenuItem @click="ws.stageFileClipboard('cut',ws.fileCtx.entry)">剪切</ContextMenuItem>
            <ContextMenuItem @click="ws.stageFileClipboard('copy',ws.fileCtx.entry)">复制文件 / 目录</ContextMenuItem>
            <ContextMenuItem @click="ws.exportSystemFileClipboard(ws.fileCtx.entry)">复制文件到系统剪贴板</ContextMenuItem>
            <ContextMenuItem v-if="ws.fileClipboard&&ws.fileCtx.entry.is_dir" @click="ws.prepareFilePaste(ws.fileCtx.entry.path)">粘贴到此目录…</ContextMenuItem>
            <ContextMenuItem @click="ws.inspectFileProperties(ws.fileCtx.entry)">文件属性</ContextMenuItem>
            <ContextMenuItem @click="ws.openFileAi(ws.fileCtx.entry)">AI 助手 · {{ws.fileCtx.entry.is_dir?'分析目录':'分析文件'}}…</ContextMenuItem>
            <ContextMenuItem v-if="isCapabilityActive('agent')" @click="openCodingWorkspace">在此处打开 AI 对话…</ContextMenuItem>
            <ContextMenuItem danger @click="ws.fileCtx.making='delete'"><Trash2 :size="15" /> 删除</ContextMenuItem>
          </template>
        </template>
      </template>
      <template #submenu="{ active }">
        <template v-if="active === 'new'">
          <ContextMenuItem @click="ws.fileCtx.making = 'file'"><FilePlus :size="15" /> 新建文件</ContextMenuItem>
          <ContextMenuItem @click="ws.fileCtx.making = 'dir'"><FolderPlus :size="15" /> 新建目录</ContextMenuItem>
        </template>
        <template v-else-if="ws.fileCtx.entry">
          <template v-if="active === 'open'">
            <ContextMenuItem @click="ws.ctxOpenInNewTab(ws.fileCtx.entry)"><ExternalLink :size="15" /> {{ ws.fileCtx.entry.is_dir ? "新标签打开目录" : "打开文件 / 编辑" }}</ContextMenuItem>
            <ContextMenuItem v-if="ws.fileCtx.entry.is_dir&&isCapabilityActive('vault')" @click="openKnowledgeVault">打开为双链知识库 / Obsidian</ContextMenuItem>
            <ContextMenuItem @click="ws.ctxOpenInExplorer(ws.fileCtx.entry)"><Folder :size="15" /> 系统文件管理器</ContextMenuItem>
            <ContextMenuItem @click="ws.ctxOpenInTerminal(ws.fileCtx.entry)"><Terminal :size="15" /> 在终端打开</ContextMenuItem>
          </template>
          <template v-else-if="active === 'path'">
            <ContextMenuItem @click="ws.copyPath(ws.fileCtx.entry, false)"><Copy :size="15" /> 绝对路径</ContextMenuItem>
            <ContextMenuItem @click="ws.copyPath(ws.fileCtx.entry, true)"><Copy :size="15" /> 文件树相对路径</ContextMenuItem>
          </template>
          <template v-else-if="active === 'git'">
            <ContextMenuItem @click="openLocalGit('diff')">Git 工作台 · 改动 / 暂存 / 提交</ContextMenuItem>
            <ContextMenuItem @click="openLocalGit('history')">Git 工作台 · 提交历史 / Diff</ContextMenuItem>
            <ContextMenuItem @click="openLocalGit('branches')">Git 工作台 · 分支与远端</ContextMenuItem>
            <div v-if="gitContextActions.length" class="ctx-sep" role="separator"></div>
            <component v-for="item in gitContextActions" :key="item.id" :is="item.component" :entry="ws.fileCtx.entry" />
          </template>
          <template v-else-if="active === 'project'">
            <ContextMenuItem @click="openIdeaProjectScan()"><Database :size="15" /> 查找 IDEA 数据库连接</ContextMenuItem>
            <ContextMenuItem @click="ws.inspectProjectBuild(ws.fileCtx.entry)"><Terminal :size="15"/> 项目构建工具…</ContextMenuItem>
          </template>
          <template v-else-if="active === 'directory' && ws.fileCtx.entry.is_dir">
            <ContextMenuItem @click="ws.ctxFavorite(ws.fileCtx.entry)"><Star :size="15" /> 收藏到主页</ContextMenuItem>
            <ContextMenuItem @click="ws.closeFileCtx(); ws.refreshTree()"><RefreshCw :size="15" /> 刷新文件树</ContextMenuItem>
          </template>
          <template v-else-if="active === 'extensions'">
            <component v-for="item in otherContextActions" :key="item.id" :is="item.component" :entry="ws.fileCtx.entry" />
          </template>
        </template>
      </template>
    </CascadeContextMenu>

    <!-- Browser Dock keeps its existing flat menu. -->
    <ContextMenu
      v-else-if="ws.fileCtx.show"
      :x="ws.fileCtx.x"
      :y="ws.fileCtx.y"
      @contextmenu.prevent
    >
      <template v-if="ws.fileCtx.making">
        <div class="ctx-title">{{ ws.fileCtx.making === "file" ? "新建文件" : "新建目录" }}</div>
        <input
          v-model="ws.fileCtx.newName"
          class="ctx-input"
          :placeholder="ws.fileCtx.making === 'file' ? '文件名' : '目录名'"
          @keyup.enter="ws.fileCtx.making === 'file' ? ws.ctxNewFile() : ws.ctxNewDir()"
        />
        <ContextMenuItem
          @click="ws.fileCtx.making === 'file' ? ws.ctxNewFile() : ws.ctxNewDir()"
        >✅ 确认    </ContextMenuItem>
      </template>
      <template v-else>
        <ContextMenuItem @click="ws.fileCtx.making = 'file'">📄 新建文件</ContextMenuItem>
        <ContextMenuItem @click="ws.fileCtx.making = 'dir'">📁 新建目录</ContextMenuItem>
        <template v-if="ws.fileCtx.entry">
          <div class="ctx-sep"></div>
          <ContextMenuItem @click="ws.ctxOpenInNewTab(ws.fileCtx.entry)">📑 新标签打开</ContextMenuItem>
          <ContextMenuItem v-if="ws.fileCtx.entry.is_dir&&isCapabilityActive('vault')" @click="openKnowledgeVault">打开为双链知识库 / Obsidian</ContextMenuItem>
          <ContextMenuItem @click="ws.ctxOpenInExplorer(ws.fileCtx.entry)">🗂 资源管理器打开</ContextMenuItem>
          <ContextMenuItem @click="ws.ctxOpenInTerminal(ws.fileCtx.entry)">💻 命令行终端打开</ContextMenuItem>
          <div class="ctx-sep"></div>
          <!-- Git uses the native repository discovery/authorization in GitStudio.
               Never hide its entry just because optional menu contributions have not loaded. -->
          <ContextMenuItem @click="openLocalGit('diff')">🔀 Git · 改动、暂存与提交</ContextMenuItem>
          <ContextMenuItem @click="openLocalGit('history')">🔀 Git · 提交历史 / Diff</ContextMenuItem>
          <ContextMenuItem @click="openLocalGit('branches')">🔀 Git · 分支与远端</ContextMenuItem>
          <ContextMenuItem @click="openIdeaProjectScan()">数据库 · 查找 IDEA 项目连接</ContextMenuItem>
          <ContextMenuItem v-if="ws.fileCtx.entry.is_dir" @click="ws.ctxFavorite(ws.fileCtx.entry)">☆ 收藏到主页</ContextMenuItem>
          <ContextMenuItem @click="ws.copyPath(ws.fileCtx.entry, true)">复制相对路径</ContextMenuItem>
          <ContextMenuItem @click="ws.copyPath(ws.fileCtx.entry, false)">复制绝对路径</ContextMenuItem>
          <component v-for="item in fileContextActions" :key="item.id" :is="item.component"
            :entry="ws.fileCtx.entry" />
          <div class="ctx-sep"></div>
          <ContextMenuItem @click="ws.ctxRename(ws.fileCtx.entry)">✏ 重命名</ContextMenuItem>
          <ContextMenuItem danger @click="ws.ctxDelete(ws.fileCtx.entry)">🗑 删除</ContextMenuItem>
        </template>
      </template>
    </ContextMenu>

    <!-- 移动确认 -->
    <div
      v-if="ws.moveConfirm.show"
      class="modal-mask"
      @click="ws.cancelMove"
      @contextmenu.prevent
    >
      <div class="move-confirm-box" @click.stop>
        <div class="mc-title">确认移动</div>
        <div class="mc-body">
          将 <b>{{ ws.moveConfirm.name }}</b> 移动到<br />
          <span class="dim">{{ ws.moveConfirm.dst }}</span> ？
        </div>
        <div class="mc-actions">
          <button class="primary" @click="ws.confirmMove">移动</button>
          <button @click="ws.cancelMove">取消</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.file-selection-tools{display:flex;gap:4px;flex-wrap:wrap;padding:6px}.file-operation-status,.file-operation-panel{padding:8px;font-size:12px;overflow-wrap:anywhere}.file-operation-panel{display:flex;flex-direction:column;gap:6px;border:1px solid var(--ui-border,#94a3b8);max-height:45vh;overflow:auto;flex-shrink:0}.file-operation-panel header{display:flex;justify-content:space-between;gap:6px}.file-operation-panel ul{padding-left:20px;max-height:120px;overflow:auto}.file-operation-panel dd{margin:0 0 6px;overflow-wrap:anywhere}.file-ide :deep(.batch-selected){outline:1px solid var(--home-accent,#1d70c9);background:var(--ui-hover-bg)}
.cascade-form-actions { display:flex; gap:6px; padding:6px; flex-wrap:wrap; }
.cascade-form-actions button { flex:1; min-width:0; padding:4px 8px; }

.project-finder{padding:8px;border-bottom:1px solid #e4eaf2;display:flex;flex-direction:column;gap:6px;min-width:0}
.project-finder-head{display:flex;align-items:center;justify-content:space-between;font-size:12px}
.project-finder input{width:100%;min-width:0;box-sizing:border-box;padding:5px 7px;font:inherit;border:1px solid #d2dbe7;border-radius:5px}
.project-filters{display:flex;gap:4px}
.project-filters button,.project-finder-head button{font:inherit;border:1px solid #d2dbe7;background:transparent;border-radius:4px;padding:3px 6px}
.project-filters button[aria-pressed=true]{background:#dbeafe;color:#1d4ed8}
.project-finder small{font-size:10px;color:#64748b;overflow-wrap:anywhere}
.project-results{max-height:200px;overflow:auto;min-height:0}
.project-results button{display:flex;flex-wrap:wrap;align-items:center;gap:4px;width:100%;text-align:left;border:0;background:transparent;padding:5px;min-width:0;font-size:11px;border-radius:4px}
.project-results button:hover{background:#edf3fc}
.project-results button strong{overflow-wrap:anywhere;min-width:0}
.project-results button small{flex-basis:100%}
.project-results p{font-size:11px;color:#64748b}
.dir-entry-name{min-width:0;overflow:hidden;text-overflow:ellipsis}
.ftree { position:relative; background:#fafcff; }
.ftree-head { background:#f7f9fc; gap:5px; padding:7px; }
.ftree-head button { border:0; background:transparent; padding:5px; border-radius:7px; }
.file-actions { display:flex; flex-direction:column; padding:5px; border-bottom:1px solid #e4eaf2; }
.file-actions button { display:flex; align-items:center; gap:8px; padding:7px 11px; text-align:left; border:0; background:transparent; color:#344054; border-radius:6px; font-size:12px; }
.file-actions button:hover { background:#edf3fc; }
.ftree-resizer {
  position: absolute;
  top: 0;
  right: -3px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  z-index: 5;
}
.ftree-resizer:hover {
  background: rgba(91, 157, 255, 0.45);
}
/* 移动确认：复用全局 .modal-mask（已批准固定浮层模式），本组件内不再使用 position: fixed */
.move-confirm-box {
  background: #fff;
  border-radius: 8px;
  padding: 16px 18px;
  min-width: 280px;
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.25);
}
.mc-title {
  font-weight: 600;
  margin-bottom: 8px;
}
.mc-body {
  font-size: 13px;
  color: #4e5969;
  margin-bottom: 14px;
  line-height: 1.6;
}
.mc-body .dim {
  color: #9096a1;
  word-break: break-all;
}
.mc-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.mc-actions button {
  border: 1px solid #d5dbe7;
  background: #fff;
  color: #4e5969;
  padding: 5px 14px;
  border-radius: 5px;
  cursor: pointer;
}
.mc-actions button.primary {
  background: #2b6cb0;
  border-color: #2b6cb0;
  color: #fff;
}
.thumb-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #4e5969;
}
.thumb-size input {
  width: 110px;
}
.dir-preview {
  overflow: auto;
  padding: 10px;
  background: #f7f9fb;
}
.dir-preview-empty {
  color: #86909c;
  padding: 24px;
  text-align: center;
}
.dir-preview-empty.warn {
  color: #b45309;
}
.compare-strip {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding: 0 0 10px;
  margin-bottom: 10px;
  border-bottom: 1px solid #dfe5ec;
}
.compare-card {
  flex: none;
  background: #fff;
  border: 1px solid #dfe5ec;
  border-radius: 6px;
  overflow: hidden;
}
.compare-card img {
  width: 100%;
  height: 180px;
  display: block;
  object-fit: contain;
  background: #111827;
}
.compare-loading {
  height: 180px;
  display: grid;
  place-items: center;
  background: #111827;
  color: #cbd5e1;
  font-size: 12px;
}
.compare-actions {
  display: grid;
  grid-template-columns: 26px 1fr 26px 26px;
  gap: 3px;
  align-items: center;
  padding: 5px;
}
.compare-actions span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
}
.compare-actions button {
  width: 24px;
  height: 24px;
  padding: 0;
}
.thumb-grid {
  display: grid;
  gap: 10px;
  align-items: start;
}
.thumb-card {
  min-width: 0;
  border: 1px solid #dfe5ec;
  background: #fff;
  border-radius: 6px;
  padding: 6px;
  cursor: pointer;
}
.thumb-card.selected {
  border-color: #2b6cb0;
  box-shadow: inset 0 0 0 2px rgba(43, 108, 176, .18);
}
.thumb-card img,
.thumb-missing {
  width: 100%;
  aspect-ratio: 1 / 1;
  display: grid;
  place-items: center;
  object-fit: cover;
  background: #eef1f6;
  border-radius: 4px;
  color: #86909c;
  font-size: 12px;
}
.thumb-card small {
  display: block;
  margin-top: 5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: #4e5969;
}
.dir-list {
  display: grid;
  gap: 4px;
  margin-top: 10px;
}
.dir-row {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: flex-start;
  border: 1px solid #e5e6eb;
  background: #fff;
  border-radius: 5px;
  padding: 6px 8px;
  font-size: 12px;
}
.draft-recovery {
  flex: 0 1 auto;
  max-height: 340px;
  overflow: auto;
  padding: 10px;
  border-bottom: 1px solid #e5e6eb;
  font-size: 12px;
}
.draft-recovery-heading { display: flex; align-items: center; gap: 6px; }
.draft-recovery-heading strong { flex: 1; }
.draft-recovery ul { list-style: none; padding: 0; margin: 8px 0; }
.draft-recovery li { padding: 8px 0; border-top: 1px solid #e5e6eb; }
.draft-recovery-path { display: block; overflow-wrap: anywhere; }
.draft-recovery small { display: block; margin: 4px 0; color: #4e5969; }
.draft-recovery li div { display: flex; flex-wrap: wrap; gap: 4px; }
.inline-conflict { flex: 0 0 auto; padding: 8px; border-bottom: 1px solid var(--border, #ccc); }
.inline-conflict pre { max-height: 160px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.inline-conflict form { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
</style>
