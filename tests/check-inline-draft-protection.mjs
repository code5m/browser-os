import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    for (const ext of ['.ts', '.mjs', '.js']) {
      try { return next(specifier + ext, context); } catch {}
    }
    throw error;
  }
}});
globalThis.window = {setTimeout};
let approved = false;
globalThis.confirm = () => approved;
const {bridge} = await import('../src/bridge.ts');
const {createPinia, setActivePinia} = await import('pinia');
const {useLayoutStore} = await import('../src/stores/useLayoutStore.ts');
const {useFileStore} = await import('../src/capabilities/workspace/state/useFileStore.ts');
bridge.getStartDirs = async () => [];
bridge.editorDraftList = async () => [];
bridge.editorDraftSave = async () => {};
bridge.editorDraftClear = async () => {};
bridge.listDir = async () => [];
bridge.writeFileCas = async () => {};
let deletedPath = null;
bridge.deletePath = async path => {deletedPath = path;};
const pending = new Map();
bridge.readFile = path => new Promise(resolve => pending.set(path, resolve));
setActivePinia(createPinia());
const store = useFileStore();
const entry = name => ({name, path:'/tmp/'+name, is_dir:false, size:0});
const first = store.openFileInline(entry('first.txt'));
pending.get('/tmp/first.txt')('original');
await first;
store.setInlineText('unsaved');
await store.openFileInline(entry('second.txt'));
assert.equal(store.inlineFile, '/tmp/first.txt');
assert.equal(store.inlineText, 'unsaved');
store.closeInline();
assert.equal(store.inlineFile, '/tmp/first.txt');
await store.openDirPreview({name:'dir',path:'/tmp/dir',is_dir:true,size:0});
assert.equal(store.inlineFile, '/tmp/first.txt');
await store.ctxDelete({name:'tmp',path:'/tmp',is_dir:true,size:0});
assert.equal(deletedPath, null, 'declining to discard a nested dirty file must prevent deleting its directory');
assert.equal(store.inlineText, 'unsaved');
approved = true;
const second = store.openFileInline(entry('second.txt'));
store.setInlineText('newer typing');
pending.get('/tmp/second.txt')('second');
await second;
assert.equal(store.inlineFile, '/tmp/first.txt');
assert.equal(store.inlineText, 'newer typing');
const older = store.openFileInline(entry('older.txt'));
const newer = store.openFileInline(entry('newer.txt'));
pending.get('/tmp/newer.txt')('newer');
await newer;
pending.get('/tmp/older.txt')('older');
await older;
assert.equal(store.inlineFile, '/tmp/newer.txt');
assert.equal(store.inlineText, 'newer');
await store.saveInline();
approved = false;
store.closeInline();
assert.equal(store.inlineFile, '');
// A confirmed save must not announce the next file as saved when the
// previous file's journal cleanup finishes after navigation.
const layout = useLayoutStore();
const saving = store.openFileInline(entry('saving.txt'));
pending.get('/tmp/saving.txt')('before');
await saving;
store.setInlineText('saved bytes');
const delayedRead = bridge.readFile;
bridge.readFile = path => path === '/tmp/saving.txt'
  ? Promise.resolve('saved bytes')
  : delayedRead(path);
let signalClearing;
const clearing = new Promise(resolve => { signalClearing = resolve; });
let finishClearing;
const finish = new Promise(resolve => { finishClearing = resolve; });
bridge.editorDraftClear = async path => {
  assert.equal(path, '/tmp/saving.txt');
  signalClearing();
  await finish;
};
const save = store.saveInline();
await clearing;
const next = store.openFileInline(entry('next.txt'));
pending.get('/tmp/next.txt')('not saved');
await next;
layout.showToast('next file status');
finishClearing();
await save;
assert.equal(store.inlineFile, '/tmp/next.txt');
assert.equal(store.inlineText, 'not saved');
assert.equal(layout.msg, 'next file status');
console.log('INLINE_DRAFT_PROTECTION=PASS');
