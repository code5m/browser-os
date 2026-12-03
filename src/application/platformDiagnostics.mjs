// Pure projection shared by settings and workspace. Never expose raw native
// error details (paths, URLs, OS messages or credentials) in user diagnostics.
const messages = Object.freeze({
  NATIVE_LEGACY_UNREVIEWED_COMMAND: '客户端内部权限配置异常',
  NATIVE_LEGACY_SOURCE_DENIED: '当前操作来源不受信任',
  LIST_DIR_DENIED: '无法访问该目录',
  FILE_READ_DENIED: '无法读取该文件',
  FILE_SECURE_ADAPTER_UNSUPPORTED: '当前系统没有安全文件访问适配器',
  FILE_MOVE_PLATFORM_UNSUPPORTED: '当前系统不支持安全移动',
  FILE_POST_SAVE_CONFLICT: '文件已被其他程序修改',
  DEFAULT_BROWSER_PLATFORM_UNSUPPORTED: '当前系统暂不支持该功能',
  WINDOWS_DEFAULT_BROWSER_LOOKUP_FAILED: '无法查询系统默认浏览器',
  WINDOWS_DEFAULT_BROWSER_UNKNOWN: '系统默认浏览器尚未确认',
  WINDOWS_DEFAULT_APPS_OPEN_FAILED: '无法打开系统默认应用设置',
  NATIVE_USER_CONFIRMATION_REQUIRED: '需要用户确认',
  NATIVE_USER_CONFIRMATION_DENIED: '操作未获授权',
  CAPTURE_OUTCOME_UNKNOWN: '操作结果尚未确认',
  RESOURCE_STATS_WORKER_FAILED: '无法读取原生运行状态',
});
export function nativeErrorMessage(error, fallback = '操作失败，请检查权限或客户端状态') {
  const raw = typeof error === 'string' ? error : error && typeof error.message === 'string' ? error.message : '';
  // Accept exact known code tokens only, never display arbitrary raw error text.
  const match = raw.match(/^(?:Error: )?([A-Z][A-Z0-9_]*)(?=[:\s]|$)/);
  const code = match?.[1];
  return code && Object.hasOwn(messages,code) ? messages[code] + '（' + code + '）' : fallback;
}
const sha = x => typeof x === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(x);
const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
export function compareBuildIdentity(frontend, native) {
  if (!frontend || !native) return 'unknown';
  if ((sha(frontend.commit) && sha(native.commit) && frontend.commit !== native.commit) ||
      (digest(frontend.policy_sha256) && digest(native.policy_sha256) && frontend.policy_sha256 !== native.policy_sha256)) return 'mismatch';
  if (!sha(frontend.commit) || !sha(native.commit) || !digest(frontend.policy_sha256) ||
      !digest(native.policy_sha256) || frontend.tree !== 'clean' || native.tree !== 'clean' ||
      frontend.mode !== 'production' || native.mode !== 'release') return 'unverified';
  return 'matching-source';
}
export function defaultBrowserAction(native) {
  const action = native?.default_browser_action;
  return ['direct','system-settings','unsupported'].includes(action) ? action : 'unknown';
}

// Undefined fields from old native binaries are unknown, not supported.
export function projectCaptureCapabilities(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const flags = ['current_document','independent_address','interactive_address'];
  const limits = ['max_png_bytes','max_dimension_px','max_pixels','isolated_memory_bytes','isolated_deadline_seconds','interactive_wait_seconds'];
  if (!flags.every(key => typeof value[key] === 'boolean') ||
      !limits.every(key => Number.isSafeInteger(value[key]) && value[key] > 0)) return null;
  if ((value.independent_address || value.interactive_address) && !value.current_document) return null;
  return Object.fromEntries([...flags,...limits].map(key => [key,value[key]]));
}
export function captureModeAvailable(capabilities, mode) {
  return ['current_document','independent_address','interactive_address'].includes(mode)
    && capabilities?.[mode] === true;
}

// Older native binaries without the field remain unknown.
export function secureFileAdapter(native) {
  const adapter = native?.secure_file_adapter;
  if (adapter === null) return 'unsupported';
  return adapter === 'linux-dirfd' || adapter === 'windows-handle' ? adapter : 'unknown';
}
