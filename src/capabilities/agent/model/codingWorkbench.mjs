import { documentPathKey } from '../../../application/documentPaths.mjs';

export function languageForPath(path) {
  const extension = path.split('.').pop()?.toLowerCase();
  return ({ts:'typescript',tsx:'typescript',js:'javascript',jsx:'javascript',rs:'rust',py:'python',java:'java',vue:'html',html:'html',css:'css',scss:'scss',json:'json',md:'markdown',sql:'sql',sh:'shell',yaml:'yaml',yml:'yaml',toml:'ini',xml:'xml'})[extension] || 'plaintext';
}
export function selectChatModel(profiles, bindings, current = '') {
  const available = profiles.filter(profile => profile.kind === 'chat');
  const preferred = [current, bindings?.workbench, bindings?.default];
  return preferred.find(id => id && available.some(profile => profile.id === id)) || available[0]?.id || '';
}
// UI presets map to existing native modes; never expand execution permissions.
export function codingModeFor(value) {
  switch (value) {
    case 'build': return {mode:'build',instruction:'请检查项目后生成可审核的代码变更。'};
    case 'ask': return {mode:'plan',instruction:'请阅读相关项目代码并回答问题，解释依据；不要生成文件修改。'};
    case 'review': return {mode:'plan',instruction:'请审查相关代码，按严重程度报告问题、位置与证据；不要生成文件修改。'};
    case 'debug': return {mode:'plan',instruction:'请分析错误、复现线索与可能根因，给出验证步骤；不要生成文件修改。'};
    default: return {mode:'plan',instruction:'请只分析规划，不提出文件修改。'};
  }
}
export function newBuffer(path, content, hash = null) { return {path, content, saved:content, original:content, hash}; }
export function isDirtyBuffer(buffer) { return buffer.hash === null || buffer.content !== buffer.saved; }
export function dirtyBuffers(buffers) { return buffers.filter(isDirtyBuffer); }
export function clampPane(value, min, max) { return Math.max(min, Math.min(max, value)); }
export function entryPath(parent, entry) { return entry.path || `${parent ? parent.replace(/\/$/,'')+'/' : ''}${entry.name}`; }
export function sessionMessages(session) { return (session.messages || []).filter(message => ['user','assistant'].includes(message.role) && typeof message.content === 'string').map(({role,content}) => ({role,content})); }
export function canApplyChanges(buffers, changes, root = '') {
  const identity = path => root ? documentPathKey(root, path) : path;
  const targets = new Set(changes.map(change => identity(change.path)));
  return !buffers.some(buffer => isDirtyBuffer(buffer) && targets.has(identity(buffer.path)));
}
export function proposalFor(buffer) { return {action:'propose',path:buffer.path,content:buffer.content,expected_hash:buffer.hash}; }
export function parseMcpJson(argsText,argumentsText) {
  let args,argumentsValue;
  try{args=JSON.parse(argsText);argumentsValue=JSON.parse(argumentsText);}catch{throw Error('MCP 参数不是有效 JSON');}
  if(!Array.isArray(args)||args.some(item=>typeof item!=='string'))throw Error('MCP 启动参数必须是字符串数组');
  if(argumentsValue===null||typeof argumentsValue!=='object'||Array.isArray(argumentsValue))throw Error('MCP 工具参数必须是 JSON 对象');
  return {args,argumentsValue};
}
export function reconcileSavedBuffer(buffer, attempted, file) {
  if (file.content !== attempted) return false;
  buffer.saved=file.content;buffer.hash=file.hash;return true;
}
export async function readRecoveryFile(call, path) {
  try { return await call({action:'read',path}); }
  catch (error) {
    if (String(error).replace(/^Error: /, '') === 'AGENT_PATH_NOT_FOUND') return null;
    throw error;
  }
}
export function limitUtf8Text(text,tail=false,limit=16000) {
  const encoder=new TextEncoder(),bytes=encoder.encode(text);
  if(bytes.length<=limit)return text;
  const marker=tail?'[输出已截断]\n':'\n[输出已截断]',available=limit-encoder.encode(marker).length;
  if(available<0)throw Error('WORKSPACE_OPERATION_LIMIT_INVALID');
  if(tail){
    let start=bytes.length-available;
    while(start<bytes.length&&(bytes[start]&0xc0)===0x80)start++;
    return marker+new TextDecoder().decode(bytes.subarray(start));
  }
  let end=available;
  while(end>0&&(bytes[end]&0xc0)===0x80)end--;
  return new TextDecoder().decode(bytes.subarray(0,end))+marker;
}
export function operationResultText(value) {
  const serialized=JSON.stringify(value);
  if(typeof serialized!=='string')throw Error('WORKSPACE_OPERATION_RESULT_INVALID');
  return limitUtf8Text(serialized);
}
const mcpFailureHints={
    MCP_RESOURCE_CAPACITY:'沙箱资源已达到上限或仍在回收，请稍后重新审核并重试',
    MCP_ADMISSION_CLOSED:'沙箱恢复尚未完成，请先处理恢复面板中的阻塞项',
    MCP_CREDENTIAL_INVALID:'MCP 凭据格式无效，请在模型配置中重新保存',
    MCP_REVIEW_CHANGED:'MCP 配置或调用参数已变化，本次未执行；请重新读取并审核执行范围',
    MCP_CREDENTIAL_PROFILE_UNAVAILABLE:'凭据所属模型配置已不可用，请重新选择凭据',
    MCP_CREDENTIAL_REVISION_CHANGED:'凭据已更新，本次未执行；请重新审核凭据范围',
    MCP_CREDENTIAL_SCOPE_REQUIRED:'请明确批准本次 MCP 请求可使用的凭据',
    MCP_CREDENTIAL_SCOPE_CHANGED:'本次凭据范围与审核不一致，请重新审核',
    MCP_ENV_SCOPE_REQUIRED:'请明确批准本次 MCP 请求可使用的环境项',
    MCP_ENV_SCOPE_CHANGED:'本次环境范围与审核不一致，请重新审核',
    MCP_STDIN_THREAD_START:'无法启动 MCP 输入处理，请稍后重新审核并重试',
    MCP_STDOUT_THREAD_START:'无法启动 MCP 输出处理，请稍后重新审核并重试',
    MCP_SERVER_NOT_FOUND:'找不到该 MCP 服务，请刷新服务列表并检查配置',
    MCP_HTTP_NOT_IMPLEMENTED:'当前尚不支持 HTTP MCP 服务',
    MCP_EXECUTABLE_NOT_FOUND:'找不到 MCP 服务程序，请检查配置',
    MCP_ABSOLUTE_EXECUTABLE_REQUIRED:'MCP 程序路径无效，请检查配置',
    MCP_CREDENTIAL_MISSING:'无法读取 MCP 凭据，请检查系统密钥库',
    MCP_CREDENTIAL_REF_INVALID:'MCP 凭据引用无效，请检查配置',
    MCP_TIMEOUT_OR_CLOSED:'MCP 服务超时或已关闭，请检查服务状态',
    MCP_WRITE_TIMEOUT:'MCP 服务请求写入超时，请检查服务状态',
    MCP_REMOTE_ERROR:'MCP 服务返回错误，请检查服务状态',
    MCP_EXPLICIT_APPROVAL_REQUIRED:'本次 MCP 操作需要明确批准',
    MCP_PROJECT_ENV_REQUIRES_KEYRING_REFS:'项目 MCP 配置不能直接包含环境凭据，请改用密钥库引用',
    MCP_PLAINTEXT_ENV_REJECTED:'MCP 配置不能直接包含明文环境凭据',
    MCP_SHELL_COMMAND_REJECTED:'不允许使用 Shell 启动 MCP 服务',
    MCP_START_FAILED:'无法启动 MCP 服务，请检查程序和权限',
};
export function mcpFailureCode(error) {
  const code=String(error).match(/\bMCP_[A-Z_]+\b/)?.[0];
  return code&&Object.hasOwn(mcpFailureHints,code)?code:'WORKSPACE_OPERATION_FAILED';
}
export function mcpFailureHint(error) {
  const code=mcpFailureCode(error);
  return Object.hasOwn(mcpFailureHints,code)?mcpFailureHints[code]+'（'+code+'）':'操作失败；请检查 MCP 服务配置和状态';
}
export function providerFailureHint(error) {
  const match=String(error).match(/AGENT_PROVIDER_FAILED: (AI_[A-Z_]+)/);
  if(!match)return '模型调用失败，请检查配置';
  const hints={
    AI_NOT_CONFIGURED:'请先选择并配置模型',
    AI_CONFIG_BUSY:'模型配置正在使用，请稍后重试',
    AI_CONFIG_READ_FAILED:'模型配置无法读取，请检查配置',
    AI_CONFIG_UNSAFE:'模型配置文件不安全，请检查文件权限',
    AI_CONFIG_INVALID:'模型配置格式无效，请重新检查',
    AI_ENDPOINT_INVALID:'模型服务地址无效，请检查配置',
    AI_PROFILE_INVALID:'模型配置无效，请重新检查',
    AI_MODEL_NOT_CHAT:'所选模型不支持对话，请切换模型',
    AI_PROVIDER_BUSY:'模型请求正在处理中，请稍后重试',
    AI_PROVIDER_TIMEOUT:'模型请求超时，请检查服务状态后重试',
    AI_PROVIDER_DNS_FAILED:'模型服务域名解析失败，请检查 DNS 和网络',
    AI_PROVIDER_CONNECT_FAILED:'无法连接模型服务，请检查网络和服务地址',
    AI_PROVIDER_HTTP_ERROR:'模型服务返回 HTTP 错误，请检查模型名称、账号权限及服务状态',
    AI_PROVIDER_AUTH_FAILED:'模型服务拒绝认证或访问，请检查密钥和账号权限',
    AI_PROVIDER_ENDPOINT_NOT_FOUND:'模型服务接口不存在，请检查服务地址和接口路径',
    AI_PROVIDER_RATE_LIMITED:'模型服务限流或配额不足，请稍后重试或检查服务商配额',
    AI_PROVIDER_SERVER_ERROR:'模型服务暂时异常，请稍后重试',
    AI_PROVIDER_TLS_FAILED:'模型服务 TLS 连接失败，请检查证书和网络代理',
    AI_CREDENTIAL_UNAVAILABLE:'无法读取模型凭据，请检查系统密钥库',
    AI_CREDENTIAL_INVALID:'模型凭据无效，请重新配置',
    AI_CONTEXT_LIMIT:'上下文过长，请减少本轮附加内容',
    AI_CONTEXT_CREDENTIAL_DENIED:'上下文包含凭据信息，请移除后重试',
    AI_HTTP_CLIENT_UNAVAILABLE:'本机网络请求工具不可用',
    AI_HTTP_IO:'无法与本机网络请求工具通信',
    AI_PROVIDER_REQUEST_FAILED:'模型请求失败，请检查网络、服务地址和账号权限',
    AI_RESPONSE_LIMIT:'模型响应过大，请缩小本轮任务范围',
    AI_RESPONSE_INVALID:'模型返回格式无法解析',
    AI_RESPONSE_EMPTY:'模型没有返回有效内容',
  };
  return hints[match[1]]?hints[match[1]]+'（'+match[1]+'）':'模型调用失败，请检查配置';
}
export function sessionNotice(session) {
  if(session.status==='operation_review')return '原生执行结果已保存，等待审核后继续';
  if(session.status==='operation_unknown')return '外部操作结果未知，必须先对账，不会自动重试';
  if(session.status==='interrupted')return '上次运行中断；已保留检查点，请核对后明确继续';
  if(session.foundation_task?.status==='paused'&&session.continuation?.resume_pending&&session.status==='ready')return '本轮审核已处理，原 Task 尚未结束，可从检查点续跑';
  if(session.status==='step_limit')return '已达到本轮工具步数上限；会话保留，可继续本轮任务';
  if(session.status==='approval_required')return '等待你审批工作区操作';
  if(session.status==='cancelled')return '本轮已停止';
  if(session.changes?.length)return '变更已生成，请查看差异后应用';
  return session.status==='complete'?'本轮已完成':'本轮状态已同步，请核对会话结果';
}

/** Bound provisional UI output by UTF-8 bytes; the persisted native result is untouched. */
export function appendCodingPreview(current,delta,limit=65536){
  if(current.truncated||typeof delta!=='string'||!delta)return current;
  const encoder=new TextEncoder(),bytes=encoder.encode(delta),remaining=Math.max(0,limit-current.bytes);
  if(bytes.length<=remaining)return {text:current.text+delta,bytes:current.bytes+bytes.length,truncated:false};
  let end=Math.min(remaining,bytes.length);
  while(end>0&&(bytes[end]&0xc0)===0x80)end--;
  return {text:current.text+new TextDecoder().decode(bytes.subarray(0,end)),bytes:current.bytes+end,truncated:true};
}


// A UI review is tied to the exact proposal object, not just the filename.
// Native application still verifies the actual path, source hash and conflicts.
export function reviewedProposalCount(changes, reviewed) {
  return changes.filter(change => reviewed.has(change)).length;
}

export function previewMatchesBaseline(change, file) {
  return change.expected_hash === null ? file === null :
    typeof change.expected_hash === 'string' && !!file &&
    file.hash === change.expected_hash && typeof file.content === 'string';
}

export function workbenchPhase({recovery,status,pending,changes,running,busy,cancel,checkpoint,connected}) {
  if(recovery || status==='provider_conflict')return '需要核对会话';
  if(pending.some(item=>item.status==='unknown'))return '外部结果待核对';
  if(running && cancel==='unknown')return '停止回执未知';
  if(running && cancel!=='idle')return '停止请求中 / 等待终态';
  if(running)return '模型执行中';
  if(pending.some(item=>item.status==='executing'))return '外部操作执行中';
  if(pending.some(item=>item.status==='result_ready'))return '待确认原生回执';
  if(pending.length)return '等待人工审批';
  if(changes)return '待审核文件变更';
  if(busy)return '处理当前请求';
  if(checkpoint)return '等待显式续跑';
  if(status==='cancelled')return '本轮已停止';
  if(status==='step_limit')return '达到步数上限';
  if(status==='complete')return '本轮已完成';
  if(['error','failed','provider_error','response_denied','interrupted'].includes(status))return '本轮未正常结束';
  return connected?'等待指令':'未打开项目';
}

export function approvalStatusLabel(status, consumed = false) {
  if(status==='unknown')return '结果待核对';
  if(status==='result_ready')return '待确认原生回执';
  if(status==='executing')return '执行已受理 / 待核对';
  if(status==='pending')return consumed?'请求已提交 / 待核对':'等待审批';
  return '状态待核对';
}
