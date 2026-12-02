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
let approved = false;
globalThis.confirm = () => approved;
const { bridge } = await import('../src/bridge.ts');
const { createPinia, setActivePinia } = await import('pinia');
const { useArtifactStore } = await import('../src/capabilities/workspace/state/useArtifactStore.ts');
const { useLayoutStore } = await import('../src/stores/useLayoutStore.ts');
setActivePinia(createPinia());

const store = useArtifactStore();
const layout = useLayoutStore();
const artifact = { id: 'note', title: 'Title', tags: [], text: 'Before' };
bridge.readArtifact = async () => artifact;
await store.openArtifact(artifact);
store.setEditText('Latest draft');

let deletes = 0, refreshes = 0;
bridge.deleteArtifact = async () => {
  deletes += 1;
  throw Error('fixture delete failure');
};
bridge.browseWorkspace = async () => {
  refreshes += 1;
  throw Error('fixture refresh failure');
};

await store.removeArtifact(artifact);
assert.equal(deletes, 0);
assert.equal(refreshes, 0);

approved = true;
await store.removeArtifact(artifact);
assert.equal(layout.msg, '成果删除未确认，请重试');
assert.equal(store.current.id, artifact.id);
assert.equal(store.editText, 'Latest draft');
assert.equal(refreshes, 0);

bridge.deleteArtifact = async id => { assert.equal(id, artifact.id); };
await store.removeArtifact(artifact);
assert.equal(store.current, null);
assert.equal(refreshes, 1);
assert.equal(layout.msg, '成果已删除，但列表刷新失败');
console.log('ARTIFACT_DELETE_FEEDBACK=PASS');
