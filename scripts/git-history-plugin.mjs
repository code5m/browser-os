import { execFileSync } from 'node:child_process';
export function readGitHistory(cwd) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const fields = git('log', 'HEAD', '--date-order', '--format=%H%x00%aI%x00%an%x00%B%x00').split('\0');
  const entries = [];
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const message = fields[i + 3].trim();
    entries.push({ hash: fields[i].trim(), date: fields[i + 1], author: fields[i + 2], message, subject: message.split('\n')[0] });
  }
  return { shallow: git('rev-parse', '--is-shallow-repository').trim() === 'true', entries };
}
// Keep the complete history, but avoid duplicating each subject (already the
// first line of message) or serializing repeated field names per commit.
export function packGitHistory(history) {
  return { shallow: history.shallow, rows: history.entries.map(
    ({ hash, date, author, message }) => [hash, date, author, message]
  ) };
}
export function gitHistoryPlugin() {
  const id = '\0virtual:browseros-git-history';
  let root;
  let productionBuild = false;
  return {
    name: 'browseros-git-history',
    configResolved(config) {
      root = config.root;
      productionBuild = config.command === 'build';
    },
    resolveId(source) { if (source === 'virtual:browseros-git-history') return id; },
    load(source) {
      if (source !== id) return;
      const packed = JSON.stringify(packGitHistory(readGitHistory(root)));
      if (!productionBuild) return `export default async function loadHistory() { return ${packed}; }`;
      // Rollup owns the content-hashed local asset URL. No network service or
      // runtime Git access is required. Count this asset in the full dist budget.
      const asset = this.emitFile({ type: 'asset', name: 'browseros-git-history.json', source: packed });
      return `export default async function loadHistory() {
        const response = await fetch(import.meta.ROLLUP_FILE_URL_${asset});
        if (!response.ok) throw new Error('HISTORY_LOAD_FAILED');
        return response.json();
      }`;
    },
  };
}
