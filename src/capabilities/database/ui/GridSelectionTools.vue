<script setup lang="ts">
const props=defineProps<{size:{rows:number;columns:number};busy?:boolean;canPaste?:boolean;disabled?:boolean}>();
const emit=defineEmits<{(e:'copy',format:'tsv'|'json'):void;(e:'paste'):void;(e:'clear'):void}>();
</script>
<template>
  <div class="grid-selection-tools" role="group" aria-label="矩形单元格选区">
    <span v-if="!size.rows" class="hint">拖选 / Shift+方向键 · 右键操作</span>
    <template v-else>
      <strong>{{size.rows}} × {{size.columns}} 格</strong>
      <button type="button" :disabled="busy||disabled" title="复制选区 TSV（NULL 请用 JSON）" @click="emit('copy','tsv')">复制 TSV</button>
      <button type="button" :disabled="busy||disabled" title="复制选区 JSON，保留 NULL" @click="emit('copy','json')">JSON</button>
      <button v-if="canPaste" type="button" :disabled="disabled" @click="emit('paste')">粘贴…</button>
      <button type="button" :disabled="disabled" @click="emit('clear')">清空矩形</button>
    </template>
  </div>
</template>
<style scoped>
.grid-selection-tools{display:flex;flex-wrap:wrap;align-items:center;gap:4px;font:11px/1.35 system-ui,sans-serif;color:var(--db-grid-muted,#a3afc0)}.grid-selection-tools strong{color:var(--db-grid-text,#dce3ed);white-space:nowrap}.grid-selection-tools button{padding:2px 5px;min-height:22px;border:1px solid var(--db-grid-line,#373f4d);border-radius:3px;background:var(--db-grid-toolbar,#292f39);color:var(--db-grid-text,#dce3ed);font:inherit}.grid-selection-tools button:disabled{opacity:.4}.grid-selection-tools button:focus-visible{outline:2px solid var(--db-grid-accent,#74aaf2)}
</style>
