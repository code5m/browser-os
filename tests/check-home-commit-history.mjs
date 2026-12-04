import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGitHistory, packGitHistory, gitHistoryPlugin } from '../scripts/git-history-plugin.mjs';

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
  const packed = packGitHistory(history);
  const unpacked = packed.rows.map(([hash, date, author, message]) => ({
    hash, date, author, message, subject: message.split('\n', 1)[0],
  }));
  assert.deepEqual(unpacked, history.entries);
  assert.equal(packed.shallow, history.shallow);
  assert.ok(Buffer.byteLength(JSON.stringify(packed)) < Buffer.byteLength(JSON.stringify(history)));
  const plugin = gitHistoryPlugin();
  plugin.configResolved({ root: cwd, command: 'build' });
  const id = plugin.resolveId('virtual:browseros-git-history');
  let asset;
  const moduleSource = plugin.load.call({ emitFile(value) { asset = value; return 'fixtureRef'; } }, id);
  assert.equal(asset.type, 'asset');
  assert.equal(asset.name, 'browseros-git-history.json');
  assert.deepEqual(JSON.parse(asset.source), packed);
  assert.match(moduleSource, /import\.meta\.ROLLUP_FILE_URL_fixtureRef/);
  assert.ok(!moduleSource.includes('完整说明'));
  plugin.configResolved({ root: cwd, command: 'serve' });
  const devSource = plugin.load.call({}, id);
  const devLoader = (await import('data:text/javascript,' + encodeURIComponent(devSource))).default;
  assert.deepEqual(await devLoader(), packed);
  console.log('HOME_COMMIT_HISTORY=PASS');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
