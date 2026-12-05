// packages/capability-vault/src/internal/vault.mjs
// Vault 能力**内部**领域逻辑（Frontend M2 —— 独立 capability package 的 PRIVATE INTERNAL）。
//
// 语义 owner = vault 能力：noteLinks / resolveNote / searchNotes 是笔记链接图、
// 链接解析与全文搜索的**唯一实现**，不存在第二份。
//
// PRIVATE INTERNAL（禁止外部直接 import）：
//   仅本包内的 state/useVaultStore.ts 可引用；
//   包外部（含 App.vue / shell / 其它 capability）必须经包 public 契约（index.ts），
//   不得越过 exports 直接引用本文件（PKG-04 / PKG-05）。
function pathIndex(paths) {
  if (!Array.isArray(paths)) return paths;
  const exact=new Set(paths),names=new Map();
  for(const path of exact){
    const name=path.split('/').pop(),bucket=names.get(name)||[];
    bucket.push(path);names.set(name,bucket);
  }
  return {exact,names};
}
function normalize(path){
  const parts=[];
  for(const part of path.split('/')){
    if(part==='..'){if(!parts.length)return null;parts.pop();}
    else if(part&&part!=='.')parts.push(part);
  }
  return parts.join('/');
}
function targetFile(target){
  try{
    const decoded=decodeURIComponent(target.split('|')[0].split('#')[0]).trim();
    return decoded.length>256||/[:\\\u0000-\u001f]/.test(decoded)||decoded.startsWith('/')?null:decoded;
  }catch{return null;}
}
export function resolveNote(target,current,paths){
  const index=pathIndex(paths),file=targetFile(target);
  if(file===null)return [];
  if(!file)return index.exact.has(current)?[current]:[];
  const suffix=/\.md$/i.test(file)?file:file+'.md';
  const relative=normalize(current.split('/').slice(0,-1).concat(suffix).join('/'));
  if(relative===null)return [];
  if(index.exact.has(relative))return [relative];
  if(file.startsWith('./')||file.startsWith('../'))return [];
  const rooted=normalize(suffix);
  if(rooted===null)return [];
  if(index.exact.has(rooted))return [rooted];
  return file.includes('/')?[]:(index.names.get(suffix)||[]).slice();
}
const LINK_LIMIT=128;
function extractLinks(text){
  const links=new Map();let fence=null,limited=false;
  for(const [i,line] of text.replace(/\r\n/g,'\n').split('\n').entries()){
    const marker=/^\s*(`{3,}|~{3,})/.exec(line);
    if(marker){
      if(!fence){fence=marker[1];continue;}
      if(fence[0]===marker[1][0]&&marker[1].length>=fence.length){fence=null;continue;}
    }
    if(fence)continue;
    const visible=line.replace(/(`+)[^`]*?\1/g,'');
    for(const match of visible.matchAll(/\[\[([^\]\n]+)\]\]|!?\[[^\]]*\]\((<[^>]+>|[^)\s]+)(?:\s+['"][^'"]*['"])?\)/g)){
      const wiki=match[1]!==undefined;
      const target=(wiki?match[1].split('|')[0]:match[2].replace(/^<|>$/g,'')).trim();
      if(!target||target.length>512||links.has(target))continue;
      if(links.size>=LINK_LIMIT){limited=true;continue;}
      links.set(target,{target,line:i+1,wiki});
    }
    if(limited)break;
  }
  return {items:[...links.values()],limited};
}
export function noteLinks(text){return extractLinks(text).items.map(item=>item.target);}

// Derived, bounded relation index; Markdown remains the source of truth.
export function buildVaultProjection(notes,limit=5000){
  const index=pathIndex(notes.map(note=>note.path));
  const edges=[],outgoing=new Map(),incoming=new Map(),unresolved=new Map(),degree=new Map();
  let truncated=false,hasLinks=false,unresolvedCount=0;
  for(const note of notes){
    const extracted=extractLinks(note.text);truncated ||= extracted.limited;
    const seen=new Set();
    for(const item of extracted.items){
      const file=targetFile(item.target);
      if(file===null||(!item.wiki&&(!file||!(/\.md$/i.test(file)))))continue;
      if(file)hasLinks=true;
      const matches=resolveNote(item.target,note.path,index);
      if(matches.length===1){
        const to=matches[0];if(to===note.path||seen.has(to))continue;
        seen.add(to);
        if(edges.length>=limit){truncated=true;continue;}
        const edge={from:note.path,to,line:item.line};edges.push(edge);
        if(!outgoing.has(edge.from))outgoing.set(edge.from,[]);
        if(!incoming.has(edge.to))incoming.set(edge.to,[]);
        outgoing.get(edge.from).push(edge);incoming.get(edge.to).push(edge);
        degree.set(edge.from,(degree.get(edge.from)||0)+1);
        degree.set(edge.to,(degree.get(edge.to)||0)+1);
      }else if(file){
        if(unresolvedCount>=limit){truncated=true;continue;}
        if(!unresolved.has(note.path))unresolved.set(note.path,[]);
        unresolved.get(note.path).push({...item,reason:matches.length?'ambiguous':'missing',matches:matches.slice(0,20),matchCount:matches.length});
        unresolvedCount++;
      }
    }
  }
  return {edges,outgoing,incoming,unresolved,degree,truncated,hasLinks,unresolvedCount};
}
export function selectGraphSlice(paths,projection,{center='',depth=1,scope='local',query='',includeIsolated=true,cap=120,edgeCap=360}={}){
  const available=new Set(paths),visited=new Set(),queue=[];
  if(scope==='local'&&available.has(center)){
    visited.add(center);queue.push([center,0]);
    for(let i=0;i<queue.length;i++){
      const [id,hops]=queue[i];if(hops>=Math.min(3,Math.max(1,depth)))continue;
      const neighbors=[...(projection.outgoing.get(id)||[]).map(e=>e.to),...(projection.incoming.get(id)||[]).map(e=>e.from)];
      for(const next of neighbors)if(available.has(next)&&!visited.has(next)){visited.add(next);queue.push([next,hops+1]);}
    }
  }else if(scope==='all'){for(const path of paths)visited.add(path);}
  const q=query.trim().toLocaleLowerCase();
  const candidates=[...visited].filter(path=>(!q||path.toLocaleLowerCase().includes(q))&&(includeIsolated||projection.degree.has(path)||path===center));
  candidates.sort((a,b)=>(a===center?-1:b===center?1:0)||(scope==='local'?0:(projection.degree.get(b)||0)-(projection.degree.get(a)||0))||a.localeCompare(b));
  const nodes=candidates.slice(0,cap).map(id=>({id,kind:'note',label:id.split('/').pop().replace(/\.md$/i,'')}));
  const ids=new Set(nodes.map(n=>n.id));
  const allEdges=projection.edges.filter(e=>ids.has(e.from)&&ids.has(e.to));
  return {nodes,edges:allEdges.slice(0,edgeCap).map(e=>({...e,kind:'link'})),totalNodes:candidates.length,totalEdges:allEdges.length,truncated:candidates.length>cap||allEdges.length>edgeCap||projection.truncated};
}

export function searchNotes(notes, query) {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return notes.map(n => ({ path: n.path, line: 1, snippet: '' }));
  const results = [];
  for (const note of notes) {
    const offset = note.text.toLocaleLowerCase().indexOf(q);
    if (offset >= 0 || note.path.toLocaleLowerCase().includes(q)) {
      const line = offset < 0 ? 1 : note.text.slice(0, offset).split('\n').length;
      results.push({ path: note.path, line, snippet: note.text.split('\n')[line - 1].slice(0, 180) });
    }
    if (results.length === 100) break;
  }
  return results;
}
