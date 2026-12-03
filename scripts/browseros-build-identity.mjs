// Build-time source provenance only; never read runtime environment or user files.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
export const POLICY_FILES = [
  "docs/architecture/native-boundary/native-commands.yaml",
  "src-tauri/src/shared/native_legacy_policy.rs",
  "src-tauri/permissions/default-commands.toml",
  "src-tauri/permissions/remote-collect.toml",
  "src-tauri/permissions/bfc-readback.toml",
  "src-tauri/capabilities/default.json",
  "src-tauri/capabilities/browser-remote.json",
  "src-tauri/capabilities/bfc-readback.json",
  "src-tauri/dev-capabilities/main.json"
];
function git(args) {
  try {
    return execFileSync('git', args, {cwd:root, encoding:'utf8', stdio:['ignore','pipe','ignore']}).trim();
  } catch { return null; }
}
export function frontendBuildIdentity(mode) {
  const sha=git(['rev-parse','HEAD']);
  const branch=git(['symbolic-ref','--quiet','--short','HEAD']);
  const status=git(['status','--porcelain','--untracked-files=normal']);
  const digest=createHash('sha256');
  for(const file of POLICY_FILES){
    digest.update(file+'\0');
    digest.update(readFileSync(join(root,file),'utf8').replace(/\r\n/g,'\n'));
    digest.update('\0');
  }
  return {
    commit: sha && /^[0-9a-f]{40,64}$/.test(sha) ? sha : null,
    branch: branch || null,
    tree: status === null ? 'unknown' : status === '' ? 'clean' : 'dirty',
    policy_sha256: digest.digest('hex'),
    mode,
  };
}
