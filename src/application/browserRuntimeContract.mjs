// Read-only projections of the existing Rust Browser Owner. These are
// admission/display checks, not proof of GUI behavior or native completion.
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const u64 = (v, zero=false) => typeof v === 'string' &&
  ((zero && v === '0') || (/^[1-9][0-9]{0,19}$/.test(v) &&
    (v.length < 20 || v <= '18446744073709551615')));
const uuid = v => typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const tabId = v => typeof v === 'string' && /^tab-[1-9][0-9]{0,9}$/.test(v) &&
  Number(v.slice(4)) <= 0xffffffff;
const pid = v => Number.isInteger(v) && v > 0 && v <= 0xffffffff;
const bytes = v => v === null || u64(v, true);
const transfer = v => typeof v === 'string' && v.split(':').length === 2 &&
  v.split(':').every(part => u64(part));
const name = v => v === null || (typeof v === 'string' && v !== '' &&
  v !== '.' && v !== '..' && [...v].length <= 180 &&
  !/[\p{Cc}\u202a-\u202e\u2066-\u2069/\\]/u.test(v));
const states = ['in_progress','paused','interrupted','completed','cancelled','failed','unknown'];
export function projectDownloadCapability(view) {
  if (!record(view) || typeof view.isolated_renderer_mode !== 'boolean') return {mode:'unknown',adapter:null};
  if (view.download_tracking_adapter === null) return {mode:'unsupported',adapter:null};
  const adapter = view.download_tracking_adapter;
  if (adapter !== 'webkitgtk' && adapter !== 'webview2') return {mode:'unknown',adapter:null};
  return {mode:view.isolated_renderer_mode ? 'isolated' : 'embedded',adapter};
}
export function canQueryDownloads(capability) {
  return capability?.mode === 'embedded' || capability?.mode === 'isolated';
}
export function validDownloadTarget(target, capability) {
  if (!record(target) || !tabId(target.id)) return false;
  return capability?.mode === 'embedded'
    ? target.pid == null && target.spawn_epoch == null
    : capability?.mode === 'isolated' && pid(target.pid) && u64(target.spawn_epoch);
}
function allowedControls(adapter, state, filename) {
  if (state === 'completed' && filename && (adapter === 'webkitgtk' || adapter === 'webview2')) {
    return /\.(txt|md|pdf|png|jpe?g|gif|webp|bmp|mp3|wav|flac|ogg|mp4|mkv|webm)$/i.test(filename) ? ['open_file','open_folder','retain_destination'] : ['open_folder','retain_destination'];
  }
  if (adapter === 'webkitgtk') return state === 'in_progress' ? ['cancel'] : [];
  if (adapter === 'webview2') {
    if (state === 'in_progress') return ['pause','cancel'];
    if (state === 'paused' || state === 'interrupted') return ['resume','cancel'];
  }
  return [];
}
export function validDownloadTaskView(view, target, capability, dispatched=false) {
  if (!validDownloadTarget(target,capability) || !record(view) ||
      view.id !== target.id || view.pid !== (target.pid ?? null) ||
      view.spawn_epoch !== (target.spawn_epoch ?? null)) return false;
  const data = view.observation;
  const expectedPlatform = capability.adapter === 'webkitgtk' ? 'linux' : 'windows';
  if (!record(data) || data.platform !== expectedPlatform ||
      data.coverage !== 'since_registration' || !u64(data.native_instance) ||
      data.limit !== 64 || typeof data.limited !== 'boolean' ||
      data.control_dispatched !== dispatched || !Array.isArray(data.items) ||
      data.items.length > 64) return false;
  const ids = new Set();
  for (const row of data.items) {
    if (!record(row) || !transfer(row.transfer_id) ||
        !row.transfer_id.startsWith(data.native_instance + ':') || ids.has(row.transfer_id) ||
        !name(row.name) || !states.includes(row.state) || !bytes(row.received_bytes) ||
        !bytes(row.total_bytes) || !(row.progress === null ||
          (typeof row.progress === 'number' && Number.isFinite(row.progress) &&
           row.progress >= 0 && row.progress <= 1)) || !Array.isArray(row.controls) ||
        new Set(row.controls).size !== row.controls.length ||
        !row.controls.every(op => allowedControls(capability.adapter,row.state,row.name).includes(op))) return false;
    ids.add(row.transfer_id);
  }
  return true;
}
export function validDownloadHistory(view) {
  if (!record(view) || view.coverage !== 'explicit_observations' ||
      view.limit !== 256 || !Array.isArray(view.rows) || view.rows.length > 256) return false;
  const seen = new Set();
  for (const row of view.rows) {
    if (!record(row) || !uuid(row.session) || !tabId(row.id) ||
        !((row.pid === null && row.spawn_epoch === null) || (pid(row.pid) && u64(row.spawn_epoch))) ||
        !transfer(row.transfer_id) || !name(row.name) || !states.includes(row.state) ||
        (row.receipt_id!==undefined&&(!uuid(row.receipt_id)||row.state!=='completed'||!row.name)) ||
        !bytes(row.received_bytes) || !bytes(row.total_bytes) ||
        !Number.isSafeInteger(row.observed_at_ms) || row.observed_at_ms < 0 ||
        row.observed_at_ms > 8640000000000000) return false;
    const key = [row.session,row.id,row.pid,row.spawn_epoch,row.transfer_id].join(':');
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}
// A historical observation is not opening authority. It may locate only
// the exact still-live transfer in the same native owner epoch.
export function matchLiveDownloadHistory(row, view, epoch, capability) {
  if (!validDownloadHistory({coverage:'explicit_observations',limit:256,rows:[row]}) ||
      !uuid(epoch) || row.session!==epoch ||
      !validDownloadTaskView(view,row,capability,false)) return null;
  return view.observation.items.find(item=>item.transfer_id===row.transfer_id) || null;
}
export function validRendererRecoveryTarget(target, id) {
  return record(target) && tabId(id) && target.id === id &&
    pid(target.pid) && u64(target.spawn_epoch);
}
export function sameRendererRecoveryTarget(current, reviewed) {
  return record(reviewed) && validRendererRecoveryTarget(reviewed,reviewed.id) &&
    validRendererRecoveryTarget(current,reviewed.id) &&
    current.pid === reviewed.pid && current.spawn_epoch === reviewed.spawn_epoch;
}
export function validDomainRecoveryTarget(target) {
  return record(target) && uuid(target.epoch) && u64(target.sequence) &&
    (target.scope === 'renderer' || target.scope === 'application') &&
    (uuid(target.ticket) || (target.scope === 'application' && target.ticket === null));
}
