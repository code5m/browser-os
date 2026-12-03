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
export function gitHistoryPlugin() {
  const id = '\0virtual:browseros-git-history';
  let root;
  return {
    name: 'browseros-git-history',
    configResolved(config) { root = config.root; },
    resolveId(source) { if (source === 'virtual:browseros-git-history') return id; },
    load(source) { if (source === id) return `export default ${JSON.stringify(readGitHistory(root))};`; },
  };
}
