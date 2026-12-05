import assert from 'node:assert/strict';
import {planMonacoChunks,assertMonacoChunkGraph,legacyVendorChunk} from '../scripts/monaco-chunks.mjs';
const m=name=>'/project/node_modules/monaco-editor/'+name+'.js';
const entry='/project/src/main.ts',app='/project/src/App.vue';
const a=m('editor.api'),b=m('tsMode'),common=m('common'),cycle1=m('cycle1'),cycle2=m('cycle2'),a2=m('editorPart'),b2=m('tsPart'),early=m('eager');
const graph=new Map();
function add(id,importedIds=[],dynamicallyImportedIds=[],isEntry=false,size=65){graph.set(id,{importedIds,dynamicallyImportedIds,isEntry,code:'x'.repeat(size)});}
add(entry,[app,early],[a,b],true);add(app);add(early);
add(a,[a2,common,cycle1]);add(b,[b2,common]);add(a2);add(b2);add(common);
add(cycle1,[cycle2]);add(cycle2,[cycle1]);
const plan=planMonacoChunks({getModuleIds:()=>graph.keys(),getModuleInfo:id=>graph.get(id)},100);
assert.equal(plan.has(entry),false);assert.equal(plan.has(early),false);
assert.equal(plan.get(cycle1),plan.get(cycle2),'static cycle remains atomic even above the heuristic target');
assert.notEqual(plan.get(a),plan.get(a2),'large same-demand components split');
assert.notEqual(plan.get(a),plan.get(b),'distinct lazy roots remain distinct');
assert.notEqual(plan.get(common),plan.get(a),'shared lazy dependency not pulled into one root');
assert.notEqual(plan.get(common),plan.get(b));
assert.deepEqual([...plan],[...planMonacoChunks({getModuleIds:()=>[...graph.keys()].reverse(),getModuleInfo:id=>graph.get(id)},100)]);
assert.equal(legacyVendorChunk('C:\\project\\node_modules\\@xterm\\xterm\\lib\\xterm.js'),'xterm');
assert.equal(legacyVendorChunk('/project/src/capabilities/browser/state/store.ts'),'browser-runtime');
function chunk(name,imports=[],modules={},isEntry=false){return {type:'chunk',name,fileName:name+'.js',imports,modules,isEntry};}
const entryChunk=chunk('entry',[],{[entry]:{}},true);
const ca=chunk('monaco-split-001',['shared.js'],{[a]:{}}),shared=chunk('shared',[],{[common]:{}});
assert.doesNotThrow(()=>assertMonacoChunkGraph({entryChunk,ca,shared}));
assert.throws(()=>assertMonacoChunkGraph({entryChunk,ca,shared:{...shared,imports:['monaco-split-001.js']}}),/MONACO_STATIC_CHUNK_CYCLE/);
assert.throws(()=>assertMonacoChunkGraph({entryChunk:{...entryChunk,imports:['monaco-split-001.js']},ca,shared}),/MONACO_INITIAL_STATIC_DEPENDENCY/);
console.log('MONACO_CHUNK_GRAPH_FIXTURES=PASS');
