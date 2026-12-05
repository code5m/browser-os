// Pure projection shared by settings and workspace. Never expose raw native
// error details (paths, URLs, OS messages or credentials) in user diagnostics.
const messages = Object.freeze({
  NATIVE_LEGACY_UNREVIEWED_COMMAND: '客户端内部权限配置异常',
  NATIVE_LEGACY_SOURCE_DENIED: '当前操作来源不受信任',
  LIST_DIR_DENIED: '无法访问该目录',
  FILE_READ_DENIED: '无法读取该文件',
  TERM_CWD_INVALID: '终端启动目录无效',
  TERM_CWD_DENIED: '终端启动目录不在授权范围或不可访问',
  TERM_CWD_NOT_DIRECTORY: '终端启动目标不是目录',
  TERM_CWD_UNCONFIRMED: '原生终端未确认启动目录，请核对客户端版本',
  FILE_OPERATION_UNSUPPORTED: '当前文件系统不支持此安全操作',
  FILE_PROPERTIES_DENIED: '无法读取授权路径的文件属性',
  FILE_STATS_UNAVAILABLE: '目录统计不可用：可能存在链接、特殊文件、权限限制或目录变化',
  FILE_STATS_DEPTH_LIMIT: '目录统计超过 64 层限制',
  FILE_STATS_ENTRY_LIMIT: '目录统计超过 10000 项限制',
  FILE_STATS_SIZE_LIMIT: '目录统计超出大小表示范围',
  FILE_STATS_DIRECTORY_CHANGED: '目录统计期间对象已变化，请刷新后重试',
  FILE_NOT_FOUND: '文件或目录不存在',
  FILE_NOT_DIRECTORY: '目标不是目录',
  FILE_ALREADY_EXISTS: '目标名称已存在，不会覆盖',
  FILE_PATH_UNRESOLVABLE: '路径不存在或无法访问',
  FILE_PATH_INVALID: '文件路径无效',
  FILE_PARENT_INVALID: '父目录不存在或无效',
  FILE_NAME_INVALID: '文件或目录名称无效',
  FILE_ROOT_DENIED: '路径不在授权范围内',
  FILE_DELETE_ROOT_DENIED: '禁止删除授权根目录',
  FILE_POLICY_DENIED: '文件安全策略拒绝操作',
  FILE_PAYLOAD_TOO_LARGE: '文件内容超过允许大小',
  FILE_TEXT_ENCODING_INVALID: '文件不是有效的 UTF-8 文本',
  FILE_IMAGE_FORMAT_UNSUPPORTED: '不支持该图片格式',
  FILE_IMAGE_READ_DENIED: '图片无法读取或超过大小限制',
  FILE_CREATE_DENIED: '无法安全创建文件或目录',
  FILE_DELETE_DENIED: '删除结果未确认，请重新检查目录',
  FILE_RENAME_DENIED: '重命名结果未确认，请重新检查目录',
  FILE_MOVE_DENIED: '移动结果未确认，请重新检查目录',
  FILE_CONFLICT: '磁盘文件已变化，保留原草稿',
  FILE_DESCRIPTOR_CAS_UNSUPPORTED: '当前系统不支持安全比较后保存',
  CAPTURE_CAPABILITY_UNKNOWN: '截图能力尚未确认',
  CAPTURE_PLATFORM_UNSUPPORTED: '当前系统不支持安全截图发布',
  CAPTURE_DIMENSION_LIMIT: '截图超出允许的像素或尺寸限制',
  CAPTURE_SIZE_LIMIT: '截图超出允许的文件大小',
  CAPTURE_STORAGE_UNAVAILABLE: '安全截图存储不可用',
  CAPTURE_SAVE_FAILED: '截图保存结果未确认',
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
