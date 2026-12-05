import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
const names=JSON.parse(readFileSync(join(root,'docs/architecture/native-boundary/native-permission-debt-baseline.json'),'utf8')).pending_side_effect_reviews
const exceptions={report_title:'remote-collect telemetry + origin check',report_resources:'remote-collect telemetry + origin check'}
function rustPaths(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?rustPaths(join(dir,e.name)):e.name.endsWith('.rs')?[join(dir,e.name)]:[])}
const sourceFiles=rustPaths(join(root,'src-tauri/src')).map(p=>[relative(root,p).split(sep).join('/'),readFileSync(p,'utf8')])
let guarded=0,remote=0,internal=0
for(const name of names){
  const hits=[]
  for(const [path,text] of sourceFiles){
    const m=new RegExp(`#\\[tauri::command\\]\\s*pub\\s+(?:async\\s+)?fn\\s+${name}\\s*\\(`).exec(text)
    if(m)hits.push({path,text,offset:m.index})
  }
  assert.equal(hits.length,1,`${name}: expected exactly one native command`)
  const {path,text,offset}=hits[0],segment=text.slice(offset,offset+1900)
  if(name==='report_title'||name==='report_resources') {
    assert.match(segment,/check_invocation_source\(/,`${name}: must validate the untrusted remote origin`)
    remote++;continue
  }
  if(Object.hasOwn(exceptions,name)) {internal++;continue}
  assert.match(segment,new RegExp(`native_legacy_policy::require_main\\(&webview, "${name}"\\)`),`${name} missing Rust source guard at ${path}`)
  assert.match(segment,/webview:\s*(?:tauri::)?Webview/,`${name}: no Webview caller context`)
  guarded++
}
assert.deepEqual({guarded,remote,internal},{guarded:56,remote:2,internal:0})
const full=sourceFiles.filter(x=>x[0].endsWith('native_legacy_policy.rs'))[0][1]
assert.match(full,/bound_text\(/)
assert.match(full,/bound_dimension\(/)
// Check every literal runtime guard call, not only the frozen 58-command debt baseline.
// A command can be registered in Tauri but still fail at runtime if this list drifts.
const runtimeAllowlist=full.slice(full.indexOf('if !matches!('),full.indexOf('return Err("NATIVE_LEGACY_UNREVIEWED_COMMAND"'));
const reviewed=new Set([...runtimeAllowlist.matchAll(/"([a-z][a-z0-9_]*)"/g)].map(m=>m[1]));
const permissions=readFileSync(join(root,'src-tauri/permissions/default-commands.toml'),'utf8');
const defaultCommands=new Set([...(permissions.match(/commands\.allow\s*=\s*\[([\s\S]*?)\]/)?.[1]??'').matchAll(/"([a-z][a-z0-9_]*)"/g)].map(m=>m[1]));
const guardedNames=new Set();
for(const [path,source] of sourceFiles){
  for(const match of source.matchAll(/native_legacy_policy::require_main\s*\(\s*&webview\s*,\s*"([a-z][a-z0-9_]*)"\s*,?\s*\)/g)){
    const name=match[1];
    guardedNames.add(name);
    assert.ok(reviewed.has(name),`${path}: ${name} is guarded but absent from the runtime allowlist`);
    assert.ok(defaultCommands.has(name),`${path}: ${name} is guarded but absent from the main-window ACL`);
  }
}
for(const name of ['list_dir','read_file','read_image_data_url','write_file','create_file','copy_path','file_clipboard_read','file_clipboard_write','project_build','file_properties','create_dir','delete_path','rename_path','reveal_artifact','open_source','launch_app','fill_browser_credential']){
  assert.ok(reviewed.has(name)&&defaultCommands.has(name),`missing reviewed main-window command: ${name}`);
}
assert.ok(guardedNames.size>=56,'runtime caller audit must not regress to an empty scan');
// Reverse reconciliation: a reviewed name must have a real literal guard call,
// an explicit registry entry, main ACL and no remote ACL. Registration alone
// never grants access, and no new runtime review is inferred from an ACL.
const registryText=readFileSync(join(root,'docs/architecture/native-boundary/native-commands.yaml'),'utf8');
const registryGuarded=new Set();
let commandName=null;
for(const line of registryText.split(/\r?\n/)){
  const name=line.match(/^ {2}([a-z][a-z0-9_]*):\s*$/);
  if(name){commandName=name[1];continue;}
  if(/^\S/.test(line))commandName=null;
  if(/^ {4}runtime_guard:\s*/.test(line)){
    assert.ok(commandName,'runtime_guard outside command entry');
    assert.match(line,/^ {4}runtime_guard: "legacy-main"\s*$/);
    assert.ok(!registryGuarded.has(commandName),'duplicate runtime_guard '+commandName);
    registryGuarded.add(commandName);
  }
}
const sorted=set=>[...set].sort();
assert.deepEqual(sorted(reviewed),sorted(guardedNames),'runtime allowlist and literal callsites drift');
assert.deepEqual(sorted(reviewed),sorted(registryGuarded),'runtime allowlist and explicit registry review drift');
// Frozen remote telemetry and scoped evidence sets: newly registered
// commands (even ones outside the legacy guard) must never gain remote ACL
// access without an explicit review and policy change.
const approvedRemote = {
  'remote-collect.toml': ['report_grid_load_failed','report_resources','report_title'],
  'bfc-readback.toml': ['bfc_readback_submit'],
};
for(const permissionFile of Object.keys(approvedRemote)){
  const remoteText=readFileSync(join(root,'src-tauri/permissions',permissionFile),'utf8');
  const body=remoteText.match(/commands\.allow\s*=\s*\[([\s\S]*?)\]/)?.[1];
  assert.notEqual(body,undefined,'missing remote ACL '+permissionFile);
  const actual=[...body.matchAll(/"([a-z][a-z0-9_]*)"/g)].map(match=>match[1]).sort();
  assert.deepEqual(actual,approvedRemote[permissionFile],'remote ACL scope drift: '+permissionFile);
  for(const name of actual){
    assert.ok(!reviewed.has(name),'main-reviewed command exposed in remote ACL: '+name);
  }
}
const remoteCap=JSON.parse(readFileSync(join(root,'src-tauri/capabilities/browser-remote.json'),'utf8'));
assert.deepEqual(remoteCap.windows,['main','grid-child-*']);
assert.deepEqual(remoteCap.webviews,['tab-*','grid-*']);
assert.deepEqual(remoteCap.remote?.urls,['https://*','http://*','http://127.0.0.1:*']);
assert.deepEqual(remoteCap.permissions,['core:default','remote-collect']);
const bfcCap=JSON.parse(readFileSync(join(root,'src-tauri/capabilities/bfc-readback.json'),'utf8'));
assert.deepEqual(bfcCap.windows,['main']);
assert.deepEqual(bfcCap.webviews,['tab-*']);
assert.deepEqual(bfcCap.remote?.urls,['https://www.bilibili.com/*','https://space.bilibili.com/*']);
assert.deepEqual(bfcCap.permissions,['bfc-readback']);
const devMain=JSON.parse(readFileSync(join(root,'src-tauri/dev-capabilities/main.json'),'utf8'));
assert.deepEqual(devMain.windows,['main']);
assert.deepEqual(devMain.remote?.urls,['http://localhost:1421/*']);
assert.ok(devMain.permissions.includes('default-commands'));
assert.equal(devMain.local,false);
assert.equal(devMain.webviews,undefined,'dev main cannot add a remote WebView selector');
assert.match(readFileSync(join(root,'src/capabilities/script/state/useSnippetStore.ts'),'utf8'),/window\.confirm\(/)
assert.match(readFileSync(join(root,'src/capabilities/session/state/useSessionStore.ts'),'utf8'),/window\.confirm\(/)
const serverSession=sourceFiles.find(([path])=>path.endsWith('/capabilities/session/commands.rs'))[1]
const serverBridge=sourceFiles.find(([path])=>path==='src-tauri/src/bridge.rs')[1]
const serverAutomation=sourceFiles.find(([path])=>path.endsWith('/bridge/automation_commands.rs'))[1]
const serverSystem=sourceFiles.find(([path])=>path.endsWith('/bridge/system_commands.rs'))[1]
assert.ok(serverSession.includes('session_delete:{id}') && serverSession.includes('.consume('))
assert.ok(serverAutomation.includes('snippet_remove:{id}') && serverAutomation.includes('.consume('))
assert.match(serverBridge,/is_confirmed_effect/)
assert.ok(serverSystem.includes('.consume(') && serverSystem.includes('NATIVE_USER_CONFIRMATION_REQUIRED') && serverSystem.includes('set_default_browser', serverSystem.indexOf('pub fn set_default_browser(')))
const userSettings=readFileSync(join(root,'src/components/system/SettingsPanel.vue'),'utf8')
assert.ok(userSettings.includes("bridge.nativeIssueIntent('set_default_browser')"))
assert.ok(userSettings.includes('bridge.setDefaultBrowser(intent)'))
const uiBridge=readFileSync(join(root,'src/bridge.ts'),'utf8')
assert.match(uiBridge,/nativeIssueIntent/)
assert.match(uiBridge,/sessionDelete: \(id: string, intent: string\)/)
assert.match(uiBridge,/snippetRemove: \(id: string, intent: string\)/)
const acl=JSON.parse(readFileSync(join(root,'src-tauri/capabilities/default.json'),'utf8'))
assert.deepEqual(acl.windows,['main'])
assert.ok(!acl.remote)
assert.notEqual(acl.local,false)
assert.equal(acl.webviews,undefined,'main ACL cannot add a remote WebView selector')
assert.ok(acl.permissions.includes('default-commands'))
assert.deepEqual(devMain.permissions,acl.permissions,'dev/release main permissions must not drift')
console.log(`NATIVE_LEGACY_SECURITY=PASS registered=${names.length} rust_source_guard=${guarded} remote_origin_guard=${remote} internal_unguarded=${internal} irreversible_ui_confirms=2 os_default_browser_native_consent=1`)
