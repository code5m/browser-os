import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    for (const ext of ['.ts', '.mjs', '.js']) {
      try { return next(specifier + ext, context); } catch {}
    }
    throw error;
  }
} });
globalThis.window = { setTimeout, getSelection: () => '  selected text  ' };
const { bridge } = await import('../src/bridge.ts');
const { createPinia, setActivePinia } = await import('pinia');
const { useArtifactStore } = await import('../src/capabilities/workspace/state/useArtifactStore.ts');
setActivePinia(createPinia());

const { useLayoutStore } = await import('../src/stores/useLayoutStore.ts');
const store = useArtifactStore();
const layout = useLayoutStore();
let captures = 0, refreshes = 0, captureFails = true, refreshFails = true;
bridge.collectSelection = async input => {
  captures += 1;
  assert.equal(input.text, 'selected text');
  if (captureFails) throw Error('fixture capture failure');
  return { id: 'note', title: 'Captured title' };
};
bridge.browseWorkspace = async () => {
  refreshes += 1;
  if (refreshFails) throw Error('fixture refresh failure');
  return { nodes: [] };
};

await store.collectSelection();
assert.equal(layout.msg, '采集失败: fixture capture failure');
assert.equal(captures, 1);
assert.equal(refreshes, 0);

captureFails = false;
await store.collectSelection();
assert.equal(layout.msg, '已采集，但成果列表刷新失败');
assert.equal(captures, 2);
assert.equal(refreshes, 1);

refreshFails = false;
await store.collectSelection();
assert.equal(layout.msg, '✅ 已保存: Captured title');
assert.equal(captures, 3);
assert.equal(refreshes, 2);
console.log('ARTIFACT_CAPTURE_FEEDBACK=PASS');
