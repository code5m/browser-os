<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useFileStore } from "../state/useFileStore";
import ProjectDirectoryBadges from "./ProjectDirectoryBadges.vue";
import { sameDocumentPath, containsDocumentPath } from "../../../application/documentPaths.mjs";
import { TREE_PAGE_SIZE, treePageCount, treePageForIndex, treePageSlice } from "../model/treePaging.mjs";

// 递归树节点：文件夹点击展开/收起（懒加载子级），文件点击打开
const props = defineProps<{ entry: DirEntry; depth: number; ide: boolean; shallow?: boolean }>();
const ws = useFileStore();

const expanded = computed(() => ws.treeExpanded.has(props.entry.path));
const loading = computed(() => ws.treeLoading.has(props.entry.path));
const children = computed(() => props.shallow?[]:ws.treeChildren.get(props.entry.path) || []);
const error = computed(() => ws.treeErrors.get(props.entry.path) || "");
const childPage=ref(0);
const pageCount=computed(()=>treePageCount(children.value.length));
const locatedPage=computed(()=>{
  const target=ws.locateTarget;
  if(!target)return null;
  const index=children.value.findIndex(c=>sameDocumentPath(c.path,target)||(c.is_dir&&containsDocumentPath(c.path,target)));
  return treePageForIndex(index,children.value.length);
});
const shownChildren=computed(()=>treePageSlice(children.value,childPage.value));
watch([()=>props.entry.path,locatedPage,()=>children.value.length],([path,page],[previousPath])=>{
  if(page!==null)childPage.value=page;
  else if(path!==previousPath)childPage.value=0;
  else childPage.value=Math.min(childPage.value,pageCount.value-1);
});
watch(locatedPage,page=>{if(page!==null)childPage.value=page;},{immediate:true});
const isMd = computed(() => /\.(md|markdown)$/i.test(props.entry.name));
const indent = computed(() => 8 + props.depth * 14 + "px");

function onClick() {
  if(props.ide&&ws.selectingFiles){ws.toggleFileSelection(props.entry);return;}
  if (props.entry.is_dir) {
    ws.toggleTreeDir(props.entry.path);
    if (props.ide) ws.openDirPreview(props.entry);
  }
  else if (props.ide) ws.openFileInline(props.entry);
  else ws.openFile(props.entry); // Dock 窄栏：走 overlay 编辑器
}

// ===== 拖拽移动 =====
function onDragStart(ev: DragEvent) {
  ws.startDrag(props.entry.path, ev);
}
function onDragEnd() {
  ws.clearDragSource();
}
function onDragOver(ev: DragEvent) {
  if (!props.entry.is_dir) return; // 只有目录可作为放置目标
  ev.preventDefault();
  ev.stopPropagation(); // 避免冒泡到父目录误高亮
  ws.onDirDragOver(props.entry.path, ev);
}
function onDragLeave() {
  if (!props.entry.is_dir) return;
  ws.onDirDragLeave(props.entry.path);
}
function onDrop(ev: DragEvent) {
  if (!props.entry.is_dir) return;
  ev.preventDefault();
  ev.stopPropagation();
  ws.onDirDrop(props.entry.path, ev);
}
</script>

<template>
  <div
    class="tnode"
    :class="{ active: sameDocumentPath(ws.inlineFile, entry.path), locate: sameDocumentPath(ws.locateTarget, entry.path), drop: sameDocumentPath(ws.dropTarget, entry.path), 'batch-selected':props.ide&&ws.isFileSelected(entry) }"
    :style="{ paddingLeft: indent }"
    :title="entry.path"
    :data-path="entry.path"
    :draggable="!props.ide||!ws.selectingFiles"
    :aria-pressed="props.ide&&ws.selectingFiles?ws.isFileSelected(entry):undefined"
    tabindex="0"
    role="button"
    :aria-expanded="entry.is_dir?expanded:undefined"
    @keydown.enter.self.prevent="onClick"
    @keydown.space.self.prevent="onClick"
    @click="onClick"
    @contextmenu="ws.onFileContext($event, entry)"
    @dragstart="onDragStart"
    @dragend="onDragEnd"
    @dragover="onDragOver"
    @dragleave="onDragLeave"
    @drop="onDrop"
  >
    <span v-if="props.ide&&ws.selectingFiles" aria-hidden="true">{{ws.isFileSelected(entry)?'☑':'☐'}}</span>
    <span class="twisty">{{ entry.is_dir ? (expanded ? "▾" : "▸") : "" }}</span>
    <span class="icon">{{ entry.is_dir ? "📁" : isMd ? "📝" : "📄" }}</span>
    <span class="fname">{{ entry.name }}</span>
    <ProjectDirectoryBadges v-if="entry.is_dir" :path="entry.path" />
  </div>
  <template v-if="!props.shallow && entry.is_dir && expanded">
    <div v-if="loading" class="tnode" :style="{ paddingLeft: 8 + (depth + 1) * 14 + 'px' }">
      <span class="fname dim">加载中…</span>
    </div>
    <div v-else-if="error" class="tnode" :style="{ paddingLeft: 8 + (depth + 1) * 14 + 'px' }">
      <span class="fname warn">{{ error }}</span>
    </div>
    <FileTreeNode
      v-for="c in shownChildren"
      :key="c.path"
      :entry="c"
      :depth="depth + 1"
      :ide="ide"
    />
    <div v-if="!loading && !error && pageCount>1" class="tree-page" :style="{ paddingLeft: 8 + (depth + 1) * 14 + 'px' }">
      <button type="button" :disabled="childPage===0" @click.stop="childPage--">上一批</button>
      <span>{{childPage*TREE_PAGE_SIZE+1}}–{{Math.min(children.length,(childPage+1)*TREE_PAGE_SIZE)}} / {{children.length}}</span>
      <button type="button" :disabled="childPage>=pageCount-1" @click.stop="childPage++">下一批</button>
    </div>
    <div
      v-if="!loading && !error && !children.length"
      class="tnode"
      :style="{ paddingLeft: 8 + (depth + 1) * 14 + 'px' }"
    >
      <span class="fname dim">(空目录)</span>
    </div>
  </template>
</template>

<style scoped>
.tnode {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  padding: 3px 8px;
  margin: 1px 5px;
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
}
.tnode > .fname{min-width:0;overflow:hidden;text-overflow:ellipsis}
.tnode:focus-visible{outline:2px solid #3683cf;outline-offset:-2px}
.tnode:hover {
  background: #edf3fa;
}
.tnode.active {
  background: #dbeafe;
  color: #1d4ed8;
  font-weight: 600;
}
.tnode.locate {
  background: #fff3cd;
  box-shadow: inset 3px 0 0 #f0a500;
}
.tnode.drop {
  background: #d6f5d6;
  outline: 1px dashed #2e9e2e;
}
.tree-page{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding-top:4px;padding-bottom:4px;font-size:11px}
.tree-page button{font:inherit;padding:2px 5px}
.fname.warn {
  color: #b45309;
}
</style>
