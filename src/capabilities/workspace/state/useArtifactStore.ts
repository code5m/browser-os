import { defineStore } from "pinia";
import { ref, reactive, computed } from "vue";
import { bridge } from "../../../bridge";
import { useLayoutStore } from "../../../stores/useLayoutStore";
import { currentBrowserUrl, currentBrowserTitle } from "../../../composables/browserNav";

// ============================================================
// Phase 8C-0B — Artifact（Knowledge / 笔记 Vault）域 owner
//
// 从 useWorkspaceStore（God Store）抽出：成果树 + 当前编辑 + 多选 + 右键菜单 + 采集。
// 后端持久化（browseWorkspace / readArtifact / updateArtifact / deleteArtifact / collectSelection）。
// Workspace Core 不再持有 artifact 状态；跨域编排 refresh() 改调本 store.loadTree()。
//
// 边界：artifact 状态唯一真源 = 本 store。组件只渲染 + 调 action；禁止直写。
// ============================================================

export const useArtifactStore = defineStore("artifact", () => {
  const layout = useLayoutStore();

  const tree = ref<WorkspaceTree>({ nodes: [] });
  const current = ref<Artifact | null>(null);
  const editTitle = ref("");
  const editTags = ref("");
  const editText = ref("");
  const selected = reactive<Set<string>>(new Set());
  let pendingOpen: { id: string } | null = null;

  // 成果右键菜单状态
  const ctxMenu = reactive<{
    show: boolean;
    x: number;
    y: number;
    item: DomainItem | null;
  }>({ show: false, x: 0, y: 0, item: null });

  const flatArtifacts = computed(() => tree.value.nodes.flatMap((n) => n.items));

  async function loadTree() {
    tree.value = await bridge.browseWorkspace();
  }

  // ===== 成果 =====
  async function openArtifact(item: DomainItem) {
    const request = { id: item.id };
    pendingOpen = request;
    try {
      const art = await bridge.readArtifact(request.id);
      if (pendingOpen !== request) return;
      current.value = art;
      editTitle.value = art.title;
      editTags.value = art.tags.join(", ");
      editText.value = art.text;
    } catch {
      if (pendingOpen === request) layout.showToast("读取成果失败，请重试");
    } finally {
      if (pendingOpen === request) pendingOpen = null;
    }
  }
  async function saveEdit() {
    if (!current.value) return;
    const tags = editTags.value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await bridge.updateArtifact({
        id: current.value.id,
        title: editTitle.value,
        text: editText.value,
        tags,
      });
    } catch {
      layout.showToast("成果保存未确认，编辑内容仍在，请重试");
      return;
    }
    try {
      await loadTree();
    } catch {
      layout.showToast("成果已保存，但列表刷新失败");
      return;
    }
    layout.showToast("已保存编辑");
  }
  async function removeArtifact(item: DomainItem) {
    if (!confirm(`删除「${item.title}」？`)) return;
    try {
      await bridge.deleteArtifact(item.id);
    } catch {
      layout.showToast("成果删除未确认，请重试");
      return;
    }
    if (pendingOpen?.id === item.id) pendingOpen = null;
    if (current.value?.id === item.id) current.value = null;
    try {
      await loadTree();
    } catch {
      layout.showToast("成果已删除，但列表刷新失败");
    }
  }
  function onArtifactContext(e: MouseEvent, item: DomainItem) {
    e.preventDefault();
    ctxMenu.show = true;
    ctxMenu.x = e.clientX;
    ctxMenu.y = e.clientY;
    ctxMenu.item = item;
  }
  function closeCtx() {
    ctxMenu.show = false;
    ctxMenu.item = null;
  }
  async function ctxReveal() {
    const item = ctxMenu.item;
    if (!item) return;
    closeCtx();
    try {
      await bridge.revealArtifact(item.id);
      layout.showToast("已在文件管理器中定位");
    } catch (e: any) {
      layout.showToast("打开目录失败: " + (e?.message ?? e));
    }
  }
  async function ctxOpenSource() {
    const item = ctxMenu.item;
    if (!item) return;
    closeCtx();
    try {
      // Tree items carry only summaries. Resolve this item's saved URL by ID.
      const artifact = await bridge.readArtifact(item.id);
      await bridge.openSource(artifact.source_url);
    } catch {
      layout.showToast("打开成果来源失败，请重试");
    }
  }
  async function ctxRemove() {
    const item = ctxMenu.item;
    if (!item) return;
    closeCtx();
    await removeArtifact(item);
  }
  function toggle(id: string) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
  }

  // 采集当前网页选中内容（对应 prototype 的「＋ 采集选中内容」）
  async function collectSelection() {
    let savedLabel: string;
    try {
      const sel = (window.getSelection?.()?.toString?.() || "").trim();
      const url = currentBrowserUrl();
      const title = currentBrowserTitle();
      const text = sel || "";
      const art = await bridge.collectSelection({ url, title, html: "", text });
      savedLabel = art.title || text.slice(0, 18) || "选中内容";
    } catch (e: any) {
      layout.showToast("采集失败: " + (e?.message ?? e));
      return;
    }
    try {
      await loadTree();
    } catch {
      layout.showToast("已采集，但成果列表刷新失败");
      return;
    }
    layout.showToast("✅ 已保存: " + savedLabel);
  }

  // ===== canonical writers（组件经此写编辑缓冲，禁止直写；WS-OWNER-03 守护）=====
  // Typing into the visible editor supersedes an older, still-pending open.
  function setEditTitle(v: string) {
    if (editTitle.value === v) return;
    pendingOpen = null;
    editTitle.value = v;
  }
  function setEditTags(v: string) {
    if (editTags.value === v) return;
    pendingOpen = null;
    editTags.value = v;
  }
  function setEditText(v: string) {
    if (editText.value === v) return;
    pendingOpen = null;
    editText.value = v;
  }

  return {
    tree,
    current,
    editTitle,
    editTags,
    editText,
    selected,
    setEditTitle,
    setEditTags,
    setEditText,
    ctxMenu,
    flatArtifacts,
    loadTree,
    openArtifact,
    saveEdit,
    removeArtifact,
    onArtifactContext,
    closeCtx,
    ctxReveal,
    ctxOpenSource,
    ctxRemove,
    toggle,
    collectSelection,
  };
});
