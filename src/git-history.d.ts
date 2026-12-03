declare module 'virtual:browseros-git-history' {
  const history: { shallow: boolean; entries: { hash: string; date: string; author: string; subject: string; message: string }[] };
  export default history;
}
