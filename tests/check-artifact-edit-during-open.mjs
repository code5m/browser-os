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

const store = useArtifactStore();
const artifact = id => ({ id, title: 'Title ' + id, tags: ['tag'], text: 'Text ' + id });
for (const [setter, field] of [
  ['setEditTitle', 'editTitle'],
  ['setEditTags', 'editTags'],
  ['setEditText', 'editText'],
]) {
  bridge.readArtifact = async id => artifact(id);
  await store.openArtifact({ id: 'first' });
  let finish;
  bridge.readArtifact = () => new Promise(resolve => { finish = resolve; });
  const opening = store.openArtifact({ id: 'second' });
  store[setter]('new edit');
  finish(artifact('second'));
  await opening;
  assert.equal(store.current.id, 'first');
  assert.equal(store[field], 'new edit');
}
bridge.readArtifact = async id => artifact(id);
await store.openArtifact({ id: 'second' });
assert.equal(store.current.id, 'second');
console.log('ARTIFACT_EDIT_DURING_OPEN=PASS');
