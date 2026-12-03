import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGitHistory } from '../scripts/git-history-plugin.mjs';

const cwd = mkdtempSync(join(tmpdir(), 'home-history-test-'));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
try {
  git('init', '-q');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('commit', '--allow-empty', '-qm', '初始版本\n\n完整说明：包含换行与 <tag>。');
  git('commit', '--allow-empty', '-qm', 'fix: second version');
  const history = readGitHistory(cwd);
  assert.equal(history.entries.length, 2);
  assert.equal(history.entries[0].hash, git('rev-parse', 'HEAD').trim());
  assert.equal(history.entries[1].subject, '初始版本');
  assert.match(history.entries[1].message, /完整说明：包含换行与 <tag>。/);
  assert.equal(history.shallow, false);
  console.log('HOME_COMMIT_HISTORY=PASS');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
