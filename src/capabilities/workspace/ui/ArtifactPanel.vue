<script setup lang="ts">
import { computed } from "vue";
import { ContextMenu, ContextMenuItem, EmptyState } from "../../../shared/ui";
import { useArtifactStore } from "../state/useArtifactStore";
import { contributionRegistry } from "../../../capability/contribution/registry";
import { CONTRIBUTION_SLOTS } from "../../../capability/contribution/types";

const art = useArtifactStore();

// 图片画廊：经通用 Contribution Registry 由 browser 贡献，ArtifactPanel 不 import browser 内部 UI（C3 关键）。
const imageGalleryComp = computed(() => contributionRegistry.getSurfaceContributions(
  CONTRIBUTION_SLOTS.ARTIFACT_IMAGE_GALLERY,
)[0]?.component)
</script>

<template>
  <div class="tree">
    <div v-for="node in art.tree.nodes" :key="node.host" class="domain">
      <div class="domain-name">📁 {{ node.host }} <span class="count">{{ node.items.length }}</span></div>
      <div
        v-for="item in node.items"
        :key="item.id"
        class="item"
        :class="{ active: art.current && art.current.id === item.id, sel: art.selected.has(item.id) }"
      >
        <input type="checkbox" :aria-label="`选择成果：${item.title}`" :checked="art.selected.has(item.id)" @click.stop="art.toggle(item.id)" />
        <button
          type="button"
          class="item-body item-open"
          :aria-current="art.current?.id === item.id ? 'true' : undefined"
          @click="art.openArtifact(item)"
          @contextmenu="art.onArtifactContext($event, item as any)"
        >
          <span class="title">{{ item.title }}</span>
          <span class="meta">
            {{ item.created_at.slice(0, 10) }}
            <span v-for="t in item.tags" :key="t" class="tag">#{{ t }}</span>
          </span>
        </button>
        <button type="button" class="del" :aria-label="`删除成果：${item.title}`" @click.stop="art.removeArtifact(item)">✕</button>
      </div>
    </div>
    <EmptyState v-if="!art.flatArtifacts.length" text="暂无成果。打开浏览器 → 右键 → 保存选区/整页" />

    <!-- 成果右键菜单 -->
    <ContextMenu v-if="art.ctxMenu.show" :x="art.ctxMenu.x" :y="art.ctxMenu.y">
      <ContextMenuItem @click="art.ctxReveal">📂 打开所在目录</ContextMenuItem>
      <ContextMenuItem @click="art.ctxOpenSource">🔗 在浏览器打开来源</ContextMenuItem>
      <ContextMenuItem danger @click="art.ctxRemove">🗑 删除</ContextMenuItem>
    </ContextMenu>

    <!-- 编辑区 -->
    <div v-if="art.current" class="editor">
      <h3>编辑成果</h3>
      <input :value="art.editTitle" @input="art.setEditTitle(($event.target as HTMLInputElement).value)" placeholder="标题" />
      <input :value="art.editTags" @input="art.setEditTags(($event.target as HTMLInputElement).value)" placeholder="标签（逗号分隔）" />
      <textarea :value="art.editText" @input="art.setEditText(($event.target as HTMLTextAreaElement).value)" placeholder="正文"></textarea>
      <!-- M2-2.b 图片画廊挂点：只预览已落盘的图片附件（inline 图不在本卡范围） -->
      <component :is="imageGalleryComp" :images="art.current.images ?? []" />
      <div class="src">来源：<a :href="art.current.source_url" target="_blank">{{ art.current.source_url }}</a></div>
      <div class="src">溯源哈希：{{ art.current.hash.slice(0, 16) }}</div>
      <button class="primary" @click="art.saveEdit">保存编辑</button>
    </div>
  </div>
</template>

<style scoped>
.item-open {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
}

.item-open > .title,
.item-open > .meta {
  display: block;
}

.item-open:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>
