import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { gitHistoryPlugin } from "./scripts/git-history-plugin.mjs";
import { compactXtermPrivateChunk } from "./scripts/compact-xterm-private-chunk.mjs";
import { compactVueScopeIds } from "./scripts/compact-vue-scope-ids.mjs";
import { frontendBuildIdentity } from "./scripts/browseros-build-identity.mjs";
import { createMonacoChunkPlanner, legacyVendorChunk, validateMonacoChunks } from "./scripts/monaco-chunks.mjs";

export default defineConfig(({ mode }) => {
  const monacoChunk = createMonacoChunkPlanner();
  return {
  plugins: [vue(), compactXtermPrivateChunk(), compactVueScopeIds(), gitHistoryPlugin(), validateMonacoChunks()],
  // All 71 in-repository Vue SFCs use <script setup>; omit unused Options API
  // support from the production runtime rather than raising bundle-size limits.
  define: { __VUE_OPTIONS_API__: false, __BROWSEROS_FRONTEND_BUILD__: JSON.stringify(frontendBuildIdentity(mode)) },
  clearScreen: false,
  server: {
    port: 1421,
    // 必须严格端口：tauri.conf.json 的 devUrl 固定指向 1421，
    // 若端口被占悄悄换端口，webview 会加载到旧 dist 且无任何报错（本次已踩坑）
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
    // H01 修复（FINAL_HUMAN_ACCEPTANCE_H01_BLOCKER_REPAIR）：
    // 根因 = WEBVIEW_CACHE。组件从 src/components/* 经 git mv 迁到 src/capabilities/*/ui/
    // 发生在同一 dev 生命周期内，WebKitGTK 磁盘缓存保留了迁移前的旧模块
    // （详见 docs/architecture/module-resolution/module-migrations.yaml：WebKitCache 旧路径记录 +
    // 运行 vite 返回 date=2026-09-23 22:59 的陈旧 main.ts）。
    // 重载时 webview 执行旧模块 → 旧相对 import → 命中已删除路径 → Vite ENOENT。
    // 原 Cache-Control: no-cache 仅要求 revalidate，WebKitGTK 仍会服务陈旧响应。改为 no-store：
    // dev 模块永不持久化，每次从 dev server 取最新，彻底消除「BUILD PASS ≠ DEV RUNTIME PASS」盲区。
    headers: { "Cache-Control": "no-store" },
  },
  build: {
    // WebView2 / WebKitGTK modern desktop baseline: avoid unnecessary ES2020
    // downlevel helpers for modern JS syntax. This reduces shipped bytes rather
    // than changing the frozen M0 growth threshold or metrics baseline.
    target: "es2022",
    // Keep styles attached to their lazy chunks. The production size audit then
    // attributes editor-only CSS only when every importing chunk is editor-owned;
    // shared/global CSS remains in Core + Shared. This is real delivery splitting,
    // not a budget reclassification.
    cssCodeSplit: true,
    // Build-only standards-aware CSS minification; source styles and selectors stay readable.
    cssMinify: "lightningcss",
    // Hoist constant-object properties during dead-code elimination. This
    // affects only shipped minified JavaScript, not source semantics, feature
    // availability, the frozen growth limit or the recorded baseline.
    // Run the complete packaged GUI + pre-merge gates after this change.
    terserOptions: {
      // Keep the existing single-worker memory protection. Four passes cap
      // repeated compression work; the existing strict byte accounting and
      // dependency checks still apply. Actual time/size delta requires the
      // same-checkout build benchmark; do not claim speedup from this setting.
      maxWorkers: 1,
      module: true,
      compress: { passes: 4, toplevel: true, unsafe: true, hoist_props: true },
      mangle: { toplevel: true },
    },
    // M0-4.b：原先全部打进单个 503 kB 的入口 chunk（触发 Vite 500 kB 告警）。
    // 按依赖来源拆分：xterm 体积最大且只在终端视图用到，单独成 chunk 后
    // 入口 chunk 显著下降，且便于后续按视图懒加载。
    rollupOptions: {
      output: {
        // Explicit membership prevents Rollup from pulling a shared dependency
        // (or a different lazy language root) into an unrelated manual chunk.
        onlyExplicitManualChunks: true,
        manualChunks(id, api) {
          return legacyVendorChunk(id) ?? monacoChunk(id, api);
        },
      },
    },
  },
  };
});
