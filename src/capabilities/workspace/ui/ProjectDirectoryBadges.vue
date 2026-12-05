<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue";
import { useFileStore } from "../state/useFileStore";
import { observedVaultLinks } from "../../../composables/vaultNavigation";
const props = defineProps<{ path: string }>();
const ws = useFileStore();
const host = ref<HTMLElement | null>(null);
const visible = ref(false);
let observer: IntersectionObserver | undefined;
const labels = computed(() => {const base=ws.projectMarkers.get(props.path)||[];return observedVaultLinks(props.path)?["双链知识库",...base.filter(label=>label!=="Markdown"&&label!=="双链知识库")]:base;});
watch([() => props.path, () => ws.projectScanRevision, visible], ([path, _revision, shown], _previous, onCleanup) => {
  if (shown) onCleanup(ws.requestProjectMarkers(path));
}, { immediate: true });
onMounted(() => {
  if (!host.value) return;
  if (typeof IntersectionObserver === "undefined") return;
  observer = new IntersectionObserver(entries => {
    visible.value = entries.some(entry => entry.isIntersecting);
  });
  observer.observe(host.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <span ref="host" class="project-markers" :title="labels.length ? '项目标记：'+labels.join(' · ')+'（Obsidian 基于 .obsidian 目录；双链知识库基于已读取笔记或可见目录的小样本已解析链接观察；Markdown 仅表示存在笔记文件）' : undefined">
    <span v-for="label in labels.slice(0, 3)" :key="label" class="project-tag" :class="{ idea: label==='IDEA', git: label==='Git', obsidian:label==='Obsidian', vault:label==='双链知识库', markdown:label==='Markdown' }">{{ label }}</span>
    <span v-if="labels.length>3" class="project-tag">+{{ labels.length-3 }}</span>
  </span>
</template>

<style scoped>
.project-markers{display:inline-flex;align-items:center;gap:3px;min-width:1px;min-height:16px;flex-shrink:0;white-space:nowrap}
.project-tag{font-size:10px;line-height:16px;padding:0 4px;border-radius:4px;background:#e9eef4;color:#344054;font-weight:600}
.project-tag.idea{background:#ede9fe;color:#5b21b6}
.project-tag.git{background:#ffedd5;color:#9a3412}
.project-tag.obsidian{background:#ede9fe;color:#6941c6}.project-tag.vault{background:#dcefe8;color:#176b52}.project-tag.markdown{background:#e5eaf0;color:#475467}
</style>
