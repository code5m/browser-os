declare module 'virtual:browseros-git-history' {
  type Commit = { hash: string; date: string; author: string; subject: string; message: string };
  type PackedHistory = { shallow: boolean; rows: [hash: string, date: string, author: string, message: string][] };
  type LegacyHistory = { shallow: boolean; entries: Commit[] };
  const history: LegacyHistory | (() => Promise<PackedHistory>);
  export default history;
}
