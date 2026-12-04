import assert from 'node:assert/strict';
import {treePageCount,treePageForIndex,treePageSlice,flattenVisibleTree,treeViewportRange,treeRenderIndices} from '../src/capabilities/workspace/model/treePaging.mjs';
const entries=Array.from({length:10001},(_,i)=>({path:String(i)}));
assert.equal(treePageCount(entries.length),51);
assert.equal(treePageForIndex(10000,entries.length),50);
assert.equal(treePageForIndex(-1,entries.length),null);
assert.equal(treePageSlice(entries,0).length,200);
assert.equal(treePageSlice(entries,50)[0].path,'10000');
assert.deepEqual(treePageSlice([],100),[]);
console.log('workspace tree paging regression PASS');

const root={path:'/root',is_dir:true};
const children=new Map([['/root',entries.map(e=>({path:'/root/'+e.path,is_dir:false}))]]);
const flattened=flattenVisibleTree([root],children,new Set(['/root']),new Set(),new Map());
assert.equal(flattened.rows.length,10002);assert.equal(flattened.rows[10001].entry.path,'/root/10000');
const range=treeViewportRange(flattened.rows.length,34000,680);assert.ok(range.end-range.start<40);
assert.ok(treeRenderIndices(range,2,flattened.rows.length).includes(2));
assert.equal(flattenVisibleTree([root],children,new Set(),new Set(),new Map()).rows.length,1);
assert.equal(flattenVisibleTree([root],children,new Set(['/root']),new Set(),new Map(),10).limited,true);
assert.equal(flattenVisibleTree([root],new Map(),new Set(['/root']),new Set(['/root']),new Map()).rows[1].kind,'loading');

assert.deepEqual(treeRenderIndices({start:10,end:12},[3,14,10,-1],20),[3,10,11,14]);
