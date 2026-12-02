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
globalThis.window = { setTimeout };
const { bridge } = await import('../src/bridge.ts');
const { createPinia, setActivePinia } = await import('pinia');
const { useArtifactStore } = await import('../src/capabilities/workspace/state/useArtifactStore.ts');
setActivePinia(createPinia());

const { useLayoutStore } = await import('../src/stores/useLayoutStore.ts');
const store = useArtifactStore();
const layout = useLayoutStore();
const artifact = { id: 'note', title: 'Title', tags: ['tag'], text: 'Before' };
bridge.readArtifact = async () => artifact;
await store.openArtifact({ id: artifact.id });
store.setEditText('Latest draft');

let refreshes = 0;
bridge.browseWorkspace = async () => {
  refreshes += 1;
  throw Error('fixture refresh failure');
};
bridge.updateArtifact = async () => { throw Error('fixture update failure'); };
await store.saveEdit();
assert.equal(layout.msg, '成果保存未确认，编辑内容仍在，请重试');
assert.equal(store.editText, 'Latest draft');
assert.equal(refreshes, 0);

bridge.updateArtifact = async input => {
  assert.equal(input.id, artifact.id);
  assert.equal(input.text, 'Latest draft');
  return { ...artifact, ...input };
};
await store.saveEdit();
assert.equal(layout.msg, '成果已保存，但列表刷新失败');
assert.equal(refreshes, 1);
console.log('ARTIFACT_SAVE_FEEDBACK=PASS');
