<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from "vue";
import { useFileStore } from "../state/useFileStore";
const props = defineProps<{ path: string }>();
const ws = useFileStore();
const host = ref<HTMLElement | null>(null);
const visible = ref(false);
let observer: IntersectionObserver | undefined;
const labels = computed(() => ws.projectMarkers.get(props.path) || []);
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
  <span ref="host" class="project-markers" :title="labels.length ? '项目标记：'+labels.join(' · ')+'（基于目录标记，非仓库验证）' : undefined">
    <span v-for="label in labels.slice(0, 3)" :key="label" class="project-tag" :class="{ idea: label==='IDEA', git: label==='Git' }">{{ label }}</span>
    <span v-if="labels.length>3" class="project-tag">+{{ labels.length-3 }}</span>
  </span>
</template>

<style scoped>
.project-markers{display:inline-flex;align-items:center;gap:3px;min-width:1px;min-height:16px;flex-shrink:0;white-space:nowrap}
.project-tag{font-size:10px;line-height:16px;padding:0 4px;border-radius:4px;background:#e9eef4;color:#344054;font-weight:600}
.project-tag.idea{background:#ede9fe;color:#5b21b6}
.project-tag.git{background:#ffedd5;color:#9a3412}
</style>
