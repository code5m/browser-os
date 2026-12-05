import assert from 'node:assert/strict';
import { readRecoveryFile, selectChatModel, codingModeFor } from '../src/capabilities/agent/model/codingWorkbench.mjs';
for (const preset of ['ask','plan','review','debug','unknown',undefined]) {
  assert.equal(codingModeFor(preset).mode,'plan');
  assert.match(codingModeFor(preset).instruction,/不要生成文件修改|不提出文件修改/);
}
assert.equal(codingModeFor('build').mode,'build');
assert.notEqual(codingModeFor('review').instruction,codingModeFor('debug').instruction);
const modelFixtures=[{id:'chat-a',kind:'chat'},{id:'chat-b',kind:'chat'},{id:'image',kind:'image'}];
assert.equal(selectChatModel(modelFixtures,{workbench:'image',default:'chat-b'}),'chat-b');
assert.equal(selectChatModel(modelFixtures,{workbench:'missing',default:'missing'}),'chat-a');
assert.equal(selectChatModel(modelFixtures,{workbench:'chat-a'},'chat-b'),'chat-b');
assert.equal(selectChatModel([{id:'image',kind:'image'}],{workbench:'image'}),'');
assert.equal(await readRecoveryFile(async()=>{throw Error('AGENT_PATH_NOT_FOUND');},'new.rs'),null);
for(const code of ['AGENT_PATH_UNAVAILABLE','AGENT_READ_FAILED','transport failure']) {
  await assert.rejects(readRecoveryFile(async()=>{throw Error(code);},'new.rs'),new RegExp(code));
}
assert.deepEqual(await readRecoveryFile(async request=>({content:request.path,hash:'checked'}),'new.rs'),{content:'new.rs',hash:'checked'});
import { newBuffer, dirtyBuffers, entryPath, sessionMessages, canApplyChanges, proposalFor, reconcileSavedBuffer, parseMcpJson, providerFailureHint, mcpFailureCode, mcpFailureHint, operationResultText, limitUtf8Text, clampPane, sessionNotice } from '../src/capabilities/agent/model/codingWorkbench.mjs';
assert.deepEqual(parseMcpJson('["safe"]','{"value":1}'),{args:['safe'],argumentsValue:{value:1}});
for(const [args,value] of [['["secret-value"','{}'],['[]','{"secret-value"'],['[1]','{}'],['[]','[]'],['[]','null']])assert.throws(()=>parseMcpJson(args,value),error=>!String(error).includes('secret-value'));
const buffer=newBuffer('src/main.rs','old','source-hash');
const newFile=newBuffer('new.rs','',null);
assert.equal(dirtyBuffers([newFile]).length,1,'a new empty file is not yet saved');
assert.equal(canApplyChanges([newFile],[{path:'new.rs',content:'agent'}]),false,'a new empty file must not be overwritten implicitly');
buffer.content='draft';
assert.equal(dirtyBuffers([buffer]).length,1);
assert.equal(canApplyChanges([buffer],[{path:'src/main.rs',content:'agent'}]),false,'agent apply must not overwrite an unsaved editor buffer');
assert.equal(canApplyChanges([buffer],[{path:'src/other.rs'}]),true);
assert.equal(canApplyChanges([buffer],[{path:'SRC/MAIN.RS'}],'C:\\Work'),false,'Windows path casing cannot bypass an unsaved buffer');
assert.equal(canApplyChanges([buffer],[{path:'src\\main.rs'}],'C:\\Work'),false,'Windows separators cannot bypass an unsaved buffer');
assert.equal(canApplyChanges([buffer],[{path:'SRC/MAIN.RS'}],'/project'),true,'POSIX remains case-sensitive');
assert.equal(canApplyChanges([buffer],[{path:'D:/Work/src/main.rs'}],'C:\\Work'),true,'different volumes do not share a buffer identity');
assert.deepEqual(proposalFor(buffer),{action:'propose',path:'src/main.rs',content:'draft',expected_hash:'source-hash'},'manual save must carry source hash');
assert.equal(reconcileSavedBuffer(buffer,'draft',{content:'external edit',hash:'external-hash'}),false);
assert.equal(buffer.hash,'source-hash','an external edit must not become the overwrite baseline');
assert.equal(buffer.content,'draft');
assert.equal(reconcileSavedBuffer(buffer,'draft',{content:'draft',hash:'draft-hash'}),true);
assert.equal(buffer.hash,'draft-hash');
buffer.content='newer draft';
assert.equal(reconcileSavedBuffer(buffer,'draft',{content:'draft',hash:'draft-hash'}),true);
assert.equal(buffer.content,'newer draft','save completion must not overwrite edits made while the save was running');
assert.equal(dirtyBuffers([buffer]).length,1,'edits made during save must remain dirty');
assert.equal(entryPath('',{name:'src'}),'src');
assert.equal(entryPath('src',{name:'main.rs'}),'src/main.rs');
assert.equal(entryPath('src',{name:'main.rs',path:'src/main.rs'}),'src/main.rs','native relative paths are preserved');
assert.deepEqual(sessionMessages({messages:[{role:'user',content:'request'},{role:'assistant',content:null,tool_calls:[]},{role:'tool',content:'private tool result'},{role:'assistant',content:'answer'}]}),[{role:'user',content:'request'},{role:'assistant',content:'answer'}]);
assert.equal(clampPane(-10,170,440),170);
assert.equal(clampPane(900,170,440),440);
assert.match(sessionNotice({status:'step_limit'}),/工具步数上限/);
assert.doesNotMatch(sessionNotice({status:'step_limit'}),/已完成/);
assert.doesNotMatch(sessionNotice({status:'unknown'}),/已完成/);
assert.match(sessionNotice({status:'approval_required'}),/审批/);
assert.match(providerFailureHint('AGENT_PROVIDER_FAILED: AI_PROVIDER_BUSY'),/正在处理中/);
assert.doesNotMatch(providerFailureHint('AGENT_PROVIDER_FAILED: AI_PROVIDER_BUSY token-value'),/token-value/);
assert.match(providerFailureHint('AGENT_PROVIDER_FAILED: AI_CREDENTIAL_UNAVAILABLE'),/密钥库/);
assert.match(providerFailureHint('AGENT_PROVIDER_FAILED: AI_PROVIDER_REQUEST_FAILED'),/网络/);
assert.match(providerFailureHint('AGENT_PROVIDER_FAILED: AI_PROVIDER_TIMEOUT'),/超时/);
assert.match(providerFailureHint('AGENT_PROVIDER_FAILED: AI_PROVIDER_RATE_LIMITED'),/限流或配额不足/);
assert.doesNotMatch(providerFailureHint('AGENT_PROVIDER_FAILED: AI_PROVIDER_RATE_LIMITED secret-value'),/secret-value/);
assert.doesNotMatch(providerFailureHint('AGENT_PROVIDER_FAILED: AI_UNKNOWN token-value'),/token-value/);
assert.doesNotMatch(providerFailureHint('unexpected provider error token-value'),/token-value/,'unknown errors must never be shown verbatim');
assert.match(mcpFailureHint('MCP_TIMEOUT_OR_CLOSED'),/超时|关闭/);
assert.match(mcpFailureHint('MCP_HTTP_NOT_IMPLEMENTED'),/HTTP/);
assert.match(mcpFailureHint('MCP_SERVER_NOT_FOUND'),/找不到/);
assert.doesNotMatch(mcpFailureHint('MCP_UNKNOWN private-token-value'),/private-token-value/);
assert.equal(mcpFailureCode('MCP_TIMEOUT_OR_CLOSED private-token-value'),'MCP_TIMEOUT_OR_CLOSED');
assert.equal(mcpFailureCode('MCP_UNKNOWN private-token-value'),'WORKSPACE_OPERATION_FAILED');
assert.equal(operationResultText({content:'你好'}),JSON.stringify({content:'你好'}));
const largeResult=operationResultText({content:'数据😀'.repeat(12000)});
assert.ok(new TextEncoder().encode(largeResult).length<=16000,'result must fit native UTF-8 byte limit');
assert.match(largeResult,/输出已截断/);
assert.ok(!largeResult.includes('\uFFFD'),'truncation must not split a Unicode character');
assert.throws(()=>operationResultText(undefined));
const tail=limitUtf8Text('前缀'+'数据😀'.repeat(12000)+'末尾',true,15000);
assert.ok(new TextEncoder().encode(tail).length<=15000);assert.ok(tail.startsWith('[输出已截断]'));assert.ok(tail.endsWith('末尾'));assert.ok(!tail.includes('\uFFFD'));
const mixed='A中😀é'.repeat(100),encoder=new TextEncoder();
for(let limit=32;limit<200;limit++)for(const keepTail of [false,true]){
  const bounded=limitUtf8Text(mixed,keepTail,limit);
  assert.ok(encoder.encode(bounded).length<=limit);
  assert.ok(!bounded.includes('\uFFFD'));
  assert.ok(keepTail?bounded.endsWith('😀é'):bounded.startsWith('A中😀'));
}
console.log('PASS coding workbench buffer protection, native relative paths, hash proposals, conversation and resize boundaries');

import {appendCodingPreview} from '../src/capabilities/agent/model/codingWorkbench.mjs';
const initialPreview={text:'',bytes:0,truncated:false};
const firstPreview=appendCodingPreview(initialPreview,'abc中',10);assert.deepEqual(firstPreview,{text:'abc中',bytes:6,truncated:false});
const cappedPreview=appendCodingPreview(firstPreview,'😀字more',10);assert.deepEqual(cappedPreview,{text:'abc中😀',bytes:10,truncated:true});
assert.equal(appendCodingPreview(cappedPreview,'ignored',10),cappedPreview);assert.equal(initialPreview.bytes,0);
assert.deepEqual(appendCodingPreview(initialPreview,'a😀',3),{text:'a',bytes:1,truncated:true});

const {createLanguageDefinitionLoader}=await import('../src/capabilities/agent/model/codingEditorServices.mjs');
const loadedDefinitions=[];let definitionAttempts=0;
const loadDefinition=createLanguageDefinitionLoader(new Map([
  ['rust',()=>{loadedDefinitions.push('rust');}],['sql',()=>{loadedDefinitions.push('sql');}],
  ['typescript',()=>{if(++definitionAttempts===1)throw Error('fixture import failure');loadedDefinitions.push('typescript');}],
]));
await Promise.all([loadDefinition('rust'),loadDefinition('rust')]);
assert.deepEqual(loadedDefinitions,['rust']);
await loadDefinition('plaintext');assert.deepEqual(loadedDefinitions,['rust']);
await assert.rejects(loadDefinition('typescript'),/fixture import failure/);
await Promise.all([loadDefinition('typescript'),loadDefinition('typescript')]);
assert.equal(definitionAttempts,2);assert.deepEqual(loadedDefinitions,['rust','typescript']);
await loadDefinition('sql');assert.deepEqual(loadedDefinitions,['rust','typescript','sql']);


// AGUX: UI state is only a projection of exact proposal objects and receipts.
const {reviewedProposalCount,previewMatchesBaseline,workbenchPhase,approvalStatusLabel}=await import('../src/capabilities/agent/model/codingWorkbench.mjs');
const reviewA={path:'a.ts',content:'next',expected_hash:'hash-a'},reviewB={path:'b.ts',content:'new',expected_hash:null};
assert.equal(reviewedProposalCount([reviewA,reviewB],new Set([reviewA])),1);
assert.equal(reviewedProposalCount([{...reviewA,content:'changed'},reviewB],new Set([reviewA])),0);
assert.equal(previewMatchesBaseline(reviewA,{hash:'hash-a',content:'old'}),true);
assert.equal(previewMatchesBaseline(reviewA,{hash:'hash-other',content:'old'}),false);
assert.equal(previewMatchesBaseline(reviewB,null),true);
assert.equal(previewMatchesBaseline(reviewB,{hash:'created',content:''}),false);
assert.equal(previewMatchesBaseline({path:'legacy'},null),false);
const phase={recovery:false,status:'ready',pending:[],changes:0,running:false,busy:false,cancel:'idle',checkpoint:false,connected:true};
assert.equal(workbenchPhase({...phase,pending:[{status:'unknown'}],status:'complete'}),'外部结果待核对');
assert.equal(workbenchPhase({...phase,running:true,cancel:'requested'}),'停止请求中 / 等待终态');
assert.equal(workbenchPhase({...phase,pending:[{status:'result_ready'}]}),'待确认原生回执');
assert.equal(workbenchPhase({...phase,changes:2}),'待审核文件变更');
assert.equal(workbenchPhase({...phase,recovery:true,status:'complete'}),'需要核对会话');
assert.equal(approvalStatusLabel('pending'),'等待审批');
assert.equal(approvalStatusLabel('unknown'),'结果待核对');
assert.equal(approvalStatusLabel('result_ready'),'待确认原生回执');
