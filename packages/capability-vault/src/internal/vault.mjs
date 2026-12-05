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
const ASSET_EXT=/\.(?:png|jpe?g|gif|webp|bmp|svg|pdf|mp[34]|wav|ogg|m4a|webm|mov|zip|canvas|docx?|xlsx?|pptx?)$/i;
// Preserve byte-independent UTF-16 offsets for safe refactoring. Mask code
// and comments with spaces, never concatenate text across a hidden region.
function* visibleLines(text){
  let fence=null,comment=false,offset=0;
  for(const [i,raw] of text.split('\n').entries()){
    const line=raw.replace(/\r$/,''),marker=/^\s*(`{3,}|~{3,})/.exec(line);
    if(!comment&&marker){
      if(!fence)fence=marker[1];
      else if(fence[0]===marker[1][0]&&marker[1].length>=fence.length)fence=null;
      offset+=raw.length+1;continue;
    }
    if(fence){offset+=raw.length+1;continue;}
    let visible='',pos=0;
    while(pos<line.length){
      if(comment){const end=line.indexOf('-->',pos);if(end<0){visible+=' '.repeat(line.length-pos);pos=line.length;}else{visible+=' '.repeat(end+3-pos);pos=end+3;comment=false;}continue;}
      if(line.startsWith('<!--',pos)){comment=true;continue;}
      if(line[pos]==='`'){
        const run=/^`+/.exec(line.slice(pos))[0],end=line.indexOf(run,pos+run.length);
        if(end>=0){const len=end+run.length-pos;visible+=' '.repeat(len);pos+=len;continue;}
      }
      visible+=line[pos++];
    }
    yield {line:i+1,offset,raw:line,visible};offset+=raw.length+1;
  }
}
function* linkTokens(text){
  for(const row of visibleLines(text)){
    for(const m of row.visible.matchAll(/!?\[\[([^\]\n]+)\]\]|!?\[[^\]\n]*\]\((<[^>\n]+>|[^)\s]+)(?:\s+['"][^'"]*['"])?\)/g)){
      let backslashes=0;for(let i=m.index-1;i>=0&&row.raw[i]==='\\';i--)backslashes++;
      if(backslashes%2)continue;
      const wiki=m[1]!==undefined,rawTarget=wiki?m[1].split('|')[0]:m[2].replace(/^<|>$/g,'');
      const target=rawTarget.trim();if(!target||target.length>512)continue;
      const local=m[0].indexOf(wiki?'[[':'](')+2+(wiki?0:m[2].startsWith('<')?1:0);
      const start=row.offset+m.index+local+rawTarget.indexOf(target);
      if(text.slice(start,start+target.length)!==target)continue;
      yield {target,line:row.line,wiki,embedded:m[0].startsWith('!'),start,end:start+target.length};
    }
  }
}
function extractLinks(text){
  const links=new Map();let limited=false;
  for(const item of linkTokens(text)){
    if(links.has(item.target))continue;
    if(links.size>=LINK_LIMIT){limited=true;break;}
    links.set(item.target,item);
  }
  return {items:[...links.values()],limited};
}
export function noteLinks(text){return extractLinks(text).items.map(item=>item.target);}
function isNoteTarget(item,file){return file!==null&&!ASSET_EXT.test(file)&&(item.wiki||!!file&&/\.md$/i.test(file));}
export function noteMetadata(text,extracted=extractLinks(text)){
  const tags=new Set(),properties=[],aliases=new Set(),attachments=new Map(),headings=[];
  const lines=text.split(/\r?\n/);let frontEnd=-1;
  if(lines[0]?.trim()==='---'){
    frontEnd=lines.slice(1,201).findIndex(line=>line.trim()==='---');
    if(frontEnd>=0)frontEnd++;
  }
  const addValues=(key,value)=>{
    const values=value.replace(/^\[|\]$/g,'').split(',').map(s=>s.trim().replace(/^['"]|['"]$/g,'')).filter(Boolean);
    for(const v of values.slice(0,64)){
      if(key==='tags'&&tags.size<128)tags.add(v.replace(/^#/,''));
      if(key==='aliases'&&aliases.size<64)aliases.add(v.slice(0,128));
    }
  };
  if(frontEnd>0){
    let active='';
    for(const line of lines.slice(1,frontEnd)){
      const prop=/^([A-Za-z0-9_-]{1,64}):\s*(.{0,512})$/.exec(line);
      if(prop){active=prop[1];if(properties.length<64)properties.push({key:active,value:prop[2]});addValues(active,prop[2]);}
      else {const item=/^\s+-\s+(.{1,128})$/.exec(line);if(item)addValues(active,item[1]);}
    }
  }
  for(const row of visibleLines(text)){
    if(row.line<=frontEnd+1&&frontEnd>0)continue;
    for(const match of row.visible.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]{1,80})(?=\s|$|[.,;!?])/gu)){
      if(tags.size<128&&!/^\d+$/.test(match[1]))tags.add(match[1]);
    }
    const h=/^(#{1,6})\s+(.{1,200})$/.exec(row.visible);
    if(h&&headings.length<100)headings.push({level:h[1].length,title:h[2].trim(),line:row.line});
  }
  for(const item of extracted.items){
    const file=targetFile(item.target);
    if(file&&ASSET_EXT.test(file)&&attachments.size<128)attachments.set(item.target,{target:item.target,line:item.line,embedded:item.embedded});
  }
  return {tags:[...tags].filter(Boolean).sort(),aliases:[...aliases],properties,attachments:[...attachments.values()],headings};
}
export function planNoteRename(notes,source,newName){
  const old=notes.find(n=>n.path===source);
  if(!old||!/^.{1,120}\.md$/i.test(newName)||/[<>:"/\\|?*\u0000-\u001f#\[\]]/.test(newName)||newName.startsWith('.')||/[. ]$/.test(newName)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(newName))throw Error('VAULT_RENAME_NAME');
  const folder=source.includes('/')?source.slice(0,source.lastIndexOf('/')+1):'',destination=folder+newName;
  if(notes.some(n=>n.path.toLocaleLowerCase()===destination.toLocaleLowerCase()))throw Error('VAULT_RENAME_EXISTS');
  const index=pathIndex(notes.map(n=>n.path)),after=pathIndex(notes.map(n=>n.path===source?destination:n.path));
  const relative=(from,to)=>{
    const a=from.split('/').slice(0,-1),b=to.split('/');while(a.length&&b.length&&a[0]===b[0]){a.shift();b.shift();}
    return (a.length?'../'.repeat(a.length):'./')+b.map(encodeURIComponent).join('/');
  };
  const changes=[];let conflicts=0,total=0;
  for(const note of notes){
    let count=0;const edits=[];
    for(const item of linkTokens(note.text)){
      if(++count>2048||++total>40000)throw Error('VAULT_RENAME_LIMIT');
      const file=targetFile(item.target);if(!file||!isNoteTarget(item,file))continue;
      const before=resolveNote(item.target,note.path,index),newFrom=note.path===source?destination:note.path;
      if(before.length===1&&before[0]===source){
        const anchor=item.target.indexOf('#'),suffix=anchor<0?'':item.target.slice(anchor);
        edits.push({start:item.start,end:item.end,text:relative(newFrom,destination)+suffix});continue;
      }
      const later=resolveNote(item.target,newFrom,after);
      if(before.slice().sort().join('\0')!==later.slice().sort().join('\0'))conflicts++;
    }
    if(edits.length){
      let content=note.text;
      for(const edit of edits.reverse())content=content.slice(0,edit.start)+edit.text+content.slice(edit.end);
      changes.push({path:note.path===source?destination:note.path,originalPath:note.path,before:note.text,after:content,count:edits.length});
    }
  }
  return {source,destination,newName,sourceText:old.text,changes,conflicts};
}

// Cache by immutable note object; only the changed note is parsed again on a save.
const parsedNotes=new WeakMap();
function parsedNote(note){
  const cached=parsedNotes.get(note);if(cached?.text===note.text)return cached;
  const extracted=extractLinks(note.text),metadata=noteMetadata(note.text,extracted);
  const result={text:note.text,extracted,metadata};parsedNotes.set(note,result);return result;
}
// Derived, bounded relation index; Markdown remains the source of truth.
export function buildVaultProjection(notes,limit=5000){
  const index=pathIndex(notes.map(note=>note.path));
  const edges=[],outgoing=new Map(),incoming=new Map(),unresolved=new Map(),degree=new Map(),metadata=new Map();
  let truncated=false,hasLinks=false,unresolvedCount=0;
  for(const note of notes){
    const parsed=parsedNote(note),extracted=parsed.extracted;truncated ||= extracted.limited;
    metadata.set(note.path,parsed.metadata);
    const seen=new Set();
    for(const item of extracted.items){
      const file=targetFile(item.target);
      if(!isNoteTarget(item,file))continue;
      // Only a resolved relation confirms a linked-note directory.
      const matches=resolveNote(item.target,note.path,index);
      if(matches.length===1){
        const to=matches[0];if(to===note.path||seen.has(to))continue;
        seen.add(to);
        if(edges.length>=limit){truncated=true;continue;}
        const edge={from:note.path,to,line:item.line};edges.push(edge);hasLinks=true;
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
  return {edges,outgoing,incoming,unresolved,degree,metadata,truncated,hasLinks,unresolvedCount};
}
export function selectGraphSlice(paths,projection,{center='',depth=1,scope='local',query='',tag='',folder='',includeIsolated=true,cap=120,edgeCap=360}={}){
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
  const candidates=[...visited].filter(path=>(!q||path.toLocaleLowerCase().includes(q))&&(includeIsolated||projection.degree.has(path)||path===center)&&(!tag||projection.metadata.get(path)?.tags.includes(tag))&&(!folder||path.startsWith(folder+'/')));
  candidates.sort((a,b)=>(a===b?0:a===center?-1:b===center?1:0)||(scope==='local'?0:(projection.degree.get(b)||0)-(projection.degree.get(a)||0))||a.localeCompare(b));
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
