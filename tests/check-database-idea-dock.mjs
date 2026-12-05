import assert from 'node:assert/strict';
import {normalizeColumnLayout,moveLayoutColumn,gridColumns,readColumnLayout,saveColumnLayout} from '../src/capabilities/database/model/columnLayout.mjs';
import {nextColumnOrder,sortResultRows,projectResultExport,revertDraftCell,describeGridValue,gridNeighbour,resultSourceStatements,boundedGridPageSize,draftPage,gridCellDestination,nextExpandedRows} from '../src/capabilities/database/model/resultGrid.mjs';
import {readFileSync} from 'node:fs';
import {objectNodeKey,visibleObjectNodes,nextObjectNode} from '../src/capabilities/database/model/objectTreeNavigation.mjs';
import {KEY, normalizeDock, readDock, writeDock, resizedWidth, resizedOutput, markdownResult} from '../src/capabilities/database/model/ideaDock.mjs';
import {exportRows, assertLosslessQueryExport} from '../src/capabilities/database/model/studioSql.mjs';
import {projectTableRows, tableTextPreview, tableChanges, restoreInsertDefault, insertValueLabel} from '../src/capabilities/database/model/studioTable.mjs';
import {decodeDbRows, projectTableRows as projectRawRows} from '../src/capabilities/database/model/resultProjection.mjs';
assert.equal(normalizeDock().side,'right');
assert.deepEqual(normalizeDock({side:'unsafe',navigator:Infinity,output:9000}),{side:'right',navigator:268,inspector:258,output:750,resultOpen:true,resultMaximized:false});
assert.equal(resizedWidth(300,100,'left',920,260),360);
assert.equal(resizedWidth(300,100,'right',920,260),200);
assert.equal(resizedOutput(260,-150,640),410);
assert.equal(resizedOutput(260,5000,640),130);
const cache = new Map();const storage={getItem:(key)=>cache.get(key),setItem:(key,value)=>cache.set(key,value)};
assert.equal(writeDock({side:'left',navigator:310,output:420,resultOpen:false},storage),true);
assert.equal(readDock(storage).navigator,310);assert.equal(readDock(storage).resultOpen,false);
cache.set(KEY,'{"navigator":1e100}');assert.equal(readDock(storage).navigator,560);
cache.set(KEY,'{bad');assert.equal(readDock(storage).side,'right');
assert.equal(readDock({getItem:()=>{throw new Error('private')}}).side,'right');
assert.equal(writeDock({}, {setItem:()=>{throw new Error('private')}}),false);
const decodedRows=decodeDbRows([[{i64:'9223372036854775807'},{text:'x'.repeat(250)},{bool:true},'null',{i64:'42'},42]]);
assert.equal(decodedRows[0][0],'9223372036854775807');assert.equal(decodedRows[0][1].length,250);
assert.equal(decodedRows[0][2],true);assert.equal(decodedRows[0][3],null);assert.equal(decodedRows[0][4],42);assert.equal(decodedRows[0][5],42);
const markdown=markdownResult(['bigint','long_text'],[[decodedRows[0][0],decodedRows[0][1]]]);assert.ok(markdown.includes('9223372036854775807'));assert.equal(markdown.includes('x'.repeat(250)),true);
const rawProjection=projectRawRows([{name:'id'},{name:'name'},{name:'note'}],
  [{row_id:'row-1',values:['1','old',null]},{row_id:'row-2',values:['2','second','x']}],
  {'row-1':{name:'draft'}},[{id:'insert-1',values:{name:'new',note:null}}],['row-2']);
assert.deepEqual(rawProjection[0].values,['1','draft',null]);assert.equal(rawProjection[1].removed,true);
assert.equal(rawProjection[2].inserted,true);assert.deepEqual(rawProjection[2].defaults,[true,false,false]);

assert.match(markdownResult(['name'],[['alpha|beta']]),/alpha\\\|beta/);
assert.doesNotThrow(()=>assertLosslessQueryExport([[{text:'<binary 3 bytes>'}, {i64:3}, 'null']]));
assert.throws(()=>assertLosslessQueryExport([[{binary:{bytes:3}}]]), /无法无损/);
assert.throws(()=>assertLosslessQueryExport([[{blob_len:3}]]), /无法无损/);

const longText='x'.repeat(600);
const typedJson=JSON.parse(exportRows(['number','boolean','nullValue','longText'],[[42,true,null,longText]],'json'));
assert.equal(typedJson.rows[0][0],42,'JSON export preserves numeric type');
assert.equal(typedJson.rows[0][1],true,'JSON export preserves boolean type');
assert.equal(typedJson.rows[0][2],null,'JSON export preserves NULL');
assert.equal(typedJson.rows[0][3],longText,'JSON export preserves long text without display truncation');
const fullPreview=tableTextPreview(['value'],[['hello']]);
assert.equal(fullPreview.truncated,false);
assert.deepEqual(JSON.parse(fullPreview.text),{columns:['value'],rows:[['hello']]});
const shortPreview=tableTextPreview(['value'],[['x'.repeat(200)]],50);
assert.equal(shortPreview.truncated,true);
assert.equal(shortPreview.text.length,50);
const projected=projectTableRows({
  page:{table:{columns:[{name:'id'},{name:'name'}]},rows:[
    {row_id:'1',values:['1','before']},{row_id:'2',values:['2','remove']}
  ]},
  edits:{'1':{name:'draft'}},removed:['2'],inserts:[{id:'new-row',values:{name:'new'}}]
});
assert.deepEqual(projected,[
  {id:'1',key:'row:1',status:'changed',values:['1','draft']},
  {id:'2',key:'row:2',status:'removed',values:['2','remove']},
  {id:'new-row',key:'insert:new-row',status:'inserted',values:['DEFAULT','new']}
],'all table views share pending edits, deletes and inserts');
assert.deepEqual(projectTableRows({page:{table:{columns:[{name:'id'}]}},edits:{},removed:[],inserts:[{id:'new',values:{id:'3'}}]},[{row_id:'2',values:['2']}],false),[
  {id:'2',key:'row:2',status:'unchanged',values:['2']}
],'second display page does not repeat inserted drafts');

const defaultDraft={page:{table:{columns:[{name:'id'},{name:'note'}]},rows:[]},edits:{},removed:[],inserts:[{id:'new',values:{id:'7',note:'DEFAULT'}}]};
assert.equal(insertValueLabel(defaultDraft.inserts[0].values,'note'),'"DEFAULT"（文本）');
assert.equal(restoreInsertDefault(defaultDraft,'new','note'),true);
assert.deepEqual(tableChanges(defaultDraft),[{action:'insert',row_id:null,values:{id:'7'}}]);
assert.equal(insertValueLabel(defaultDraft.inserts[0].values,'note'),'DEFAULT（数据库默认值）');
assert.equal(insertValueLabel({note:null},'note'),'NULL');
assert.equal(insertValueLabel({note:''},'note'),'（空字符串）');
assert.equal(restoreInsertDefault(defaultDraft,'missing','note'),false);
const panel=readFileSync('src/capabilities/database/ui/DatabasePanel.vue','utf8');
const workspace=readFileSync('src/capabilities/database/ui/DatabaseWorkspace.vue','utf8');
const output=readFileSync('src/capabilities/database/ui/DatabaseOutput.vue','utf8');
for(const token of ['db-nav-divider','db-inspector-divider','onPanelPointerDown','openConnectionSettings','database-navigator','db-dock-side']) assert.ok(panel.includes(token),'missing DB dock: '+token);
for(const token of ['db-output-splitter','onOutputPointerDown','ide-result-pane','resultViewMode','db-result-extractors']) assert.ok(output.includes(token),'missing result dock: '+token);
assert.match(workspace,/DatabaseOutput/);
assert.doesNotMatch(workspace,/!raw|selectResult\(index\)/,'workspace must not reference undefined result bindings');
assert.match(workspace,/db\.document\.raw/,'clear-result state must use the active document');
assert.match(output,/rawRows=computed/,'result export must start from raw typed rows');
assert.ok(output.includes('decodeDbRows(raw.value?.rows ?? [])'),'raw IPC rows must be decoded without display truncation');
assert.match(output,/projectResultExport\(v\.columns,exportSourceRows\.value,exportIndices\.value\)/,'export must use explicit raw result scope and column projection');
assert.match(output,/exportRows\(scope\.columns,scope\.rows/,'export must use the projected raw scope');
assert.match(panel,/v-model="objectFilter"/,'object search must be present in the active source tree');
assert.doesNotMatch(panel,/class="schema-row"/,'legacy duplicate schema tree must be removed');
assert.match(panel,/database-object-details/,'selected object details remain available');
assert.match(panel,/@container \(max-width: 780px\)/,'narrow layout must use a navigator drawer');
const sfc=await import('@vue/compiler-sfc');
for(const name of ['DatabasePanel','DatabaseWorkspace','DatabaseOutput','TableDataEditor']){
  const filename='src/capabilities/database/ui/'+name+'.vue';
  const parsed=sfc.parse(readFileSync(filename,'utf8'),{filename});
  assert.deepEqual(parsed.errors,[],name+' must parse');
  const script=sfc.compileScript(parsed.descriptor,{id:'db-'+name});
  const compiled=sfc.compileTemplate({source:parsed.descriptor.template.content,filename,id:'db-'+name,compilerOptions:{bindingMetadata:script.bindings}});
  assert.deepEqual(compiled.errors,[],name+' template must compile');
}
assert.match(output,/aria-orientation="horizontal"/);
assert.match(readFileSync('src/capabilities/database/ui/TableDataEditor.vue','utf8'),/exportTableData/);
assert.ok(readFileSync('src/capabilities/database/ui/TableDataEditor.vue','utf8').includes(':disabled="!canEdit||!!table.cell||!!pasteReview"'),'cannot remove a row while a cell editor or paste review is open');
assert.match(panel,/aria-orientation="vertical"/);
assert.match(panel,/db-dialog-sources/);
assert.match(panel,/source-children/);
assert.match(readFileSync('src/capabilities/database/ui/TableDataEditor.vue','utf8'),/table-transposed/);
console.log('DATABASE_IDEA_DOCK=PASS persisted drag bounds, source tree, result modes, safe export and Vue contracts');

const order=nextColumnOrder(nextColumnOrder([],0),1,true);
assert.deepEqual(order,[{column:0,descending:false},{column:1,descending:false}]);
assert.deepEqual(sortResultRows([[2,3],[1,8],[1,2]],order,(a,b)=>a-b),[[1,2],[1,8],[2,3]]);
assert.deepEqual(nextColumnOrder(order,0,true),[{column:0,descending:true},{column:1,descending:false}]);
assert.deepEqual(projectResultExport(['id','hidden','note'],[[1,'secret',null],[2,'other','']], [0,2]),{columns:['id','note'],rows:[[1,null],[2,'']]});
assert.throws(()=>projectResultExport(['a'],[[1]],[0,0]),/DB_EXPORT_COLUMN_SCOPE_INVALID/);
const edits={edits:{r:{a:'x',b:'y'}}};assert.equal(revertDraftCell(edits,'r','a'),true);assert.deepEqual(edits.edits,{r:{b:'y'}});assert.equal(revertDraftCell(edits,'r','b'),true);assert.deepEqual(edits.edits,{});

assert.deepEqual(gridNeighbour(1,1,'ArrowUp',[3,3]),[0,1]);
assert.equal(gridNeighbour(0,0,'ArrowLeft',[3]),null);
assert.equal(gridNeighbour(1,2,'ArrowUp',[1,3]),null);
assert.equal(describeGridValue(null).text,'NULL');
assert.equal(describeGridValue('').text,'');
assert.equal(describeGridValue('{"a":1}').formatted,'{\n  "a": 1\n}');
assert.equal(describeGridValue('not json').formatted,null);
assert.deepEqual(resultSourceStatements(['SELECT 1','SELECT 2'],2),['SELECT 1','SELECT 2']);
assert.deepEqual(resultSourceStatements(['SELECT 1','SELECT 2'],1),[]);
assert.match(output,/db\.resultSqlSource/);assert.match(panel,/objectTreeKey/);

const columnLayoutFixture=normalizeColumnLayout({order:[2,2,0],pinned:[2],hidden:[1],widths:[90,100,120]},3);
assert.deepEqual(gridColumns(['a','b','c'],columnLayoutFixture).map(c=>[c.index,c.left]),[[2,78],[0,null]]);
assert.deepEqual(moveLayoutColumn(columnLayoutFixture,0,2,3).order,[0,2,1]);
saveColumnLayout('table:A',columnLayoutFixture,3);assert.deepEqual(readColumnLayout('table:A',3).hidden,[1]);assert.deepEqual(readColumnLayout('table:B',3).hidden,[]);
assert.match(describeGridValue('{"amount":9223372036854775807}').formatted,/9223372036854775807/);
assert.match(output,/ColumnLayoutControls/);

const objects=visibleObjectNodes([{name:'same'},{name:'second'}],[{name:'same'}],true,true);
assert.notEqual(objectNodeKey('tables','same'),objectNodeKey('views','same'));
assert.equal(nextObjectNode(objects,'tables','ArrowRight'),objectNodeKey('tables','same'));
assert.equal(nextObjectNode(objects,objectNodeKey('views','same'),'ArrowLeft'),'views');
assert.equal(nextObjectNode(objects,'tables','End'),objectNodeKey('views','same'));
assert.deepEqual(gridNeighbour(1,1,'Home',[3,3]),[1,0]);
assert.deepEqual(gridNeighbour(0,1,'End',[3,4],true),[1,3]);
assert.equal(boundedGridPageSize(100,128),32);
assert.equal(boundedGridPageSize(50,5),50);
assert.match(panel,/role="tree" aria-label="当前连接的表和视图"/);
assert.match(output,/v-roving-cells/);
assert.match(output,/effectivePageSize/);

const originalRows=Array.from({length:100},(_,i)=>({row_id:String(i)}));
const insertedRows=Array.from({length:100},(_,i)=>({id:'draft-'+i}));
const wideSize=boundedGridPageSize(100,128);assert.equal(wideSize,32);
const local=Array.from({length:Math.ceil(200/wideSize)},(_,i)=>draftPage(originalRows,insertedRows,i,wideSize));
assert.deepEqual(local.flatMap(page=>page.raw),originalRows);
assert.deepEqual(local.flatMap(page=>page.inserts),insertedRows);
assert.ok(local.every(page=>page.raw.length+page.inserts.length<=wideSize));
assert.equal(draftPage(originalRows,insertedRows,999,32).page,6);
assert.equal(draftPage([],[],0,32).count,1);

// Wide-grid navigation reads only source/destination cells, not all page cells.
let reads=0;const fakeCell=(id,data=true)=>({id,hasAttribute:name=>name==='data-db-cell'&&data});
const fakeRows=Array.from({length:50},(_,r)=>{
  const cells=[fakeCell('action',false),...Array.from({length:128},(_,c)=>fakeCell(r+':'+c))];
  return {sectionRowIndex:r,get cells(){reads++;return cells;}};
});
const origin=fakeRows[25].cells[64];reads=0;
assert.equal(gridCellDestination({rows:fakeRows},fakeRows[25],origin,'ArrowDown').id,'26:63');assert.equal(reads,2);
reads=0;assert.equal(gridCellDestination({rows:fakeRows},fakeRows[25],origin,'Home',true).id,'0:0');assert.equal(reads,2);
reads=0;assert.equal(gridCellDestination({rows:fakeRows},fakeRows[25],origin,'ArrowLeft').id,'25:62');assert.equal(reads,1);
const emptyExpanded=new Set();const expanded=nextExpandedRows(emptyExpanded,'a',true);assert.equal(emptyExpanded.size,0);assert.ok(expanded.has('a'));assert.equal(nextExpandedRows(expanded,'a',true),expanded);assert.equal(nextExpandedRows(expanded,'a',false).size,0);
const hugeLayout=normalizeColumnLayout({order:[4095,4095,0],hidden:[1,2,3],pinned:[4095]},4096);
assert.equal(hugeLayout.order.length,4096);assert.equal(new Set(hugeLayout.order).size,4096);assert.equal(gridColumns(Array.from({length:4096},(_,i)=>String(i)),hugeLayout)[0].index,4095);


// DBUX-16: only the same native result object can recover local view metadata.
const {rememberResultView,readResultView}=await import('../src/capabilities/database/model/resultGrid.mjs');
const resultA={query_id:'same-sql'},resultB={query_id:'same-sql'};
const savedResultState={filter:'value',page:3,selected:[8],cellKey:'[8,0]'};
rememberResultView('doc-A',resultA,savedResultState);
assert.deepEqual(readResultView('doc-A',resultA),savedResultState);
assert.equal(readResultView('doc-B',resultA),null,'another document cannot inherit the prior selection');
assert.equal(readResultView('doc-A',resultB),null,'a fresh native result with the same query ID cannot inherit selection');
assert.equal(readResultView('doc-A',null),null);
assert.match(output,/assertLosslessQueryExport\(projected\)/,'binary refusal covers the actual raw selected projection');
assert.match(output,/实际文件是否保存尚未确认/,'a download request is not a native save receipt');
assert.match(output,/toggleSqlSource/,'SQL provenance can open a collapsed result panel');

// DBUX-17: the fixed view keeps its own snapshot, bounded in count and bytes.
const {capturePinnedResult,MAX_PINNED_RESULTS}=await import('../src/capabilities/database/model/pinnedResults.mjs');
const pinFixture={id:'a',origin:'run-a',docId:'doc-a',connId:'db-a',sql:'SELECT 1',raw:{columns:['x'],rows:[[{text:'first'}]],truncated:true}};
const pinned=capturePinnedResult([],pinFixture);
pinFixture.raw.rows[0][0].text='second';
assert.equal(pinned.raw.rows[0][0].text,'first');
assert.equal(pinned.raw.truncated,true);
assert.throws(()=>capturePinnedResult(Array(MAX_PINNED_RESULTS).fill(pinned),pinFixture));
assert.throws(()=>capturePinnedResult([],pinFixture,8));

const {comparePinnedSides}=await import('../src/capabilities/database/model/pinnedResults.mjs');
const sideA={id:'a',raw:{rows:[[1]]}},sideB={id:'b',raw:{rows:[[2]]}};
assert.equal(comparePinnedSides([sideA,sideB],'a','b').left,sideA);
assert.equal(comparePinnedSides([sideA,sideB],'a','b').right,sideB);
assert.equal(comparePinnedSides([sideA],'a','b').right,null,'removed side stays missing');
assert.equal(comparePinnedSides([sideA,sideB],'a','a').right,null,'same snapshot cannot fill both sides');

const objectReturnSource=readFileSync(new URL('../src/capabilities/database/ui/DatabasePanel.vue',import.meta.url),'utf8');
assert.match(objectReturnSource,/db\.activeId!==context\.connId\|\|db\.activeDocument!==context\.documentId/);
assert.match(objectReturnSource,/const candidates=\[context\.origin,selectedTab,documentTab,host\]/,'object return has exact workspace fallbacks');

const {parseBoundParameters}=await import('../src/capabilities/database/model/boundParameters.mjs');
const rawBound="x'); DROP TABLE fixture; --";
assert.deepEqual(parseBoundParameters([{kind:'text',value:rawBound},{kind:'i64',value:'9223372036854775807'},{kind:'bool',value:'false'},{kind:'null',value:'unused'},{kind:'f64',value:'2.5'}]),[{kind:'text',value:rawBound},{kind:'i64',value:'9223372036854775807'},{kind:'bool',value:false},{kind:'null'},{kind:'f64',value:2.5}]);
for(const invalid of [[{kind:'i64',value:'9223372036854775808'}],[{kind:'f64',value:'Infinity'}],[{kind:'bool',value:'1'}],[],[{kind:'text',value:'x'.repeat(16385)}],Array(65).fill({kind:'null',value:''})])assert.throws(()=>parseBoundParameters(invalid));


// Shared DataGrid: selections remain scoped to supplied page/row IDs and
// a rejected prospective deletion must leave all existing draft data intact.
const {pageSelectionState,updatePageSelection,gridPageBounds,fitGridColumnWidth,clampGridColumnWidth}=await import('../src/capabilities/database/model/resultGrid.mjs');
const {selectedDeleteDraft}=await import('../src/capabilities/database/model/studioTable.mjs');
const gridPicked=new Set([99,1]);
assert.deepEqual(pageSelectionState(gridPicked,[1,2]),{all:false,partial:true,count:1});
const gridFull=updatePageSelection(gridPicked,[1,2],true);
assert.deepEqual([...gridFull],[99,1,2]);assert.deepEqual([...gridPicked],[99,1]);
assert.deepEqual(pageSelectionState(gridFull,[1,2]),{all:true,partial:false,count:2});
assert.deepEqual([...updatePageSelection(gridFull,[1,2],false)],[99]);
assert.deepEqual(gridPageBounds(0,25,9),{page:0,count:1,start:0,end:0});
assert.deepEqual(gridPageBounds(51,25,9),{page:2,count:3,start:51,end:51});
assert.equal(clampGridColumnWidth(900),480);assert.equal(clampGridColumnWidth(10),72);
assert.equal(fitGridColumnWidth('name',['x'.repeat(300)]),480);assert.equal(fitGridColumnWidth('a',[]),72);
const gridDeletionFixture={page:{table:{columns:[{name:'id'}]},rows:[{row_id:'a',values:['1']},{row_id:'b',values:['2']}]},edits:{},removed:[],inserts:[]};
assert.deepEqual(selectedDeleteDraft(gridDeletionFixture,['a','a','b'],true),['a','b']);
assert.deepEqual(gridDeletionFixture.removed,[]);
assert.deepEqual(selectedDeleteDraft({...gridDeletionFixture,removed:['a','b']},['a'],false),['b']);
assert.throws(()=>selectedDeleteDraft(gridDeletionFixture,['unloaded'],true),/DB_TABLE_SELECTION_INVALID/);
assert.throws(()=>selectedDeleteDraft({...gridDeletionFixture,inserts:Array.from({length:100},()=>({values:{id:'3'}}))},['a'],true),/DB_TABLE_CHANGE_LIMIT/);


// DBUX-04/07/08/16: rectangular selection uses logical row and field identity,
// and virtual window geometry never manufactures rows beyond the read result.
const {gridRectangle,gridRangeSize,gridRangeSlice,gridRangeTarget,gridVirtualWindow,encodeGridClipboard,parseGridPaste,buildGridDraft}=await import('../src/capabilities/database/model/gridInteraction.mjs');
const logicalRows=['row:9','row:3','insert:new'],logicalCols=[2,0,1];
const rectFixture=gridRectangle(logicalRows,logicalCols,{row:'insert:new',column:1},{row:'row:3',column:2});
assert.deepEqual(rectFixture,{top:1,bottom:2,left:0,right:2});
assert.deepEqual(gridRangeSize(rectFixture),{rows:2,columns:3});
assert.deepEqual(gridRangeSlice(logicalRows,logicalCols,rectFixture),{rowKeys:['row:3','insert:new'],columns:[2,0,1]});
assert.equal(gridRectangle(logicalRows,logicalCols,{row:'missing',column:1},{row:'row:3',column:2}),null);
assert.throws(()=>gridRangeSlice(Array.from({length:1000},(_,i)=>String(i)),Array.from({length:10},(_,i)=>i),{top:0,bottom:999,left:0,right:9}),/DB_GRID_SELECTION_LIMIT/);
assert.deepEqual(gridRangeTarget(logicalRows,logicalCols,{row:'row:3',column:0},'End',true),{row:'insert:new',column:1});
const windowFixture=gridVirtualWindow(1000,14000,640,28);
assert.ok(windowFixture.start>0&&windowFixture.end-windowFixture.start<=29);
assert.equal(windowFixture.before+(windowFixture.end-windowFixture.start)*28+windowFixture.after,28000);
assert.ok(gridVirtualWindow(1000,999999,640,28).end===1000);
assert.deepEqual(gridVirtualWindow(0,0,0),{start:0,end:0,before:0,after:0});
assert.equal(encodeGridClipboard(['a','b'],[['=1','x\ty']],'tsv'),"'=1\t\"x\ty\"");
assert.throws(()=>encodeGridClipboard(['a'],[[null]],'tsv'),/DB_GRID_NULL_USE_JSON/);
assert.deepEqual(JSON.parse(encodeGridClipboard(['a','b'],[[null,'']],'json')).rows,[[null,'']]);
assert.deepEqual(parseGridPaste('a\tb\r\nc\td','tsv',2,2),[['a','b'],['c','d']]);
assert.deepEqual(parseGridPaste('','tsv',1,1),[['']]);
assert.deepEqual(parseGridPaste('[[null,"NULL"]]','json',1,2),[[null,'NULL']]);
assert.throws(()=>parseGridPaste('[[9007199254740993]]','json',1,1),/DB_GRID_PASTE_VALUE/);
assert.throws(()=>parseGridPaste('a\tb','tsv',1,1));
const rangeDraftFixture={page:{editable:true,table:{columns:[{name:'id'},{name:'text'}]},rows:[{row_id:'a',values:['1','old']},{row_id:'b',values:['2','old']}]},edits:{},inserts:[{id:'n',values:{id:'3'}}],removed:[],cell:null,ticket:null,awaitingCommit:false};
const rangeDraft=buildGridDraft(rangeDraftFixture,['row:a','insert:n'],[1],[['new'],[null]]);
assert.deepEqual(rangeDraft.edits,{a:{text:'new'}});assert.equal(rangeDraft.inserts[0].values.text,null);
assert.deepEqual(rangeDraftFixture.edits,{});assert.equal(Object.hasOwn(rangeDraftFixture.inserts[0].values,'text'),false);
assert.throws(()=>buildGridDraft({...rangeDraftFixture,removed:['a']},['row:a'],[1],[['new']]),/DB_GRID_ROW_READ_ONLY/);
assert.throws(()=>buildGridDraft({...rangeDraftFixture,page:{...rangeDraftFixture.page,table:{columns:[{name:'id'},{name:'text',binary:true}]}}},['row:a'],[1],[['new']]),/DB_GRID_COLUMN_READ_ONLY/);

assert.throws(()=>gridRangeSlice(['same','same'],[0],{top:0,bottom:1,left:0,right:0}),/DB_GRID_SELECTION_INVALID/);
const queryGridSource=readFileSync('src/capabilities/database/ui/DatabaseOutput.vue','utf8');
const tableGridSource=readFileSync('src/capabilities/database/ui/TableDataEditor.vue','utf8');
for(const gridSource of [queryGridSource,tableGridSource]){
  assert.match(gridSource,/useGridSurface\(/);
  assert.match(gridSource,/virtualWindow\.before/);
  assert.match(gridSource,/virtualWindow\.after/);
  assert.match(gridSource,/@contextmenu="grid\.onContext"/);
  assert.match(gridSource,/GridSelectionTools/);
  assert.match(gridSource,/连续滚动/);
}
assert.match(tableGridSource,/draftFingerprint\(current\)!==review\.baseline/);
assert.match(tableGridSource,/buildGridDraft\(current,review\.rowKeys,review\.columns,pasteMatrix\.value\)/);
assert.match(tableGridSource,/实际文件是否保存尚未确认/);
assert.match(readFileSync('src/capabilities/database/ui/useGridSurface.ts','utf8'),/scrollDragEdge/);
