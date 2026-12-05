// Read-only JSON Canvas projection. No HTML, network fetch or plugin code.
export function resolveVaultResource(target,current,paths){
  let file;try{file=decodeURIComponent(target.split('|')[0].split('#')[0]).trim();}catch{return [];}
  if(!file||file.startsWith('/')||/[:\\\u0000-\u001f]/.test(file))return [];
  const norm=value=>{const parts=[];for(const part of value.split('/')){if(part==='..'){if(!parts.length)return null;parts.pop();}else if(part&&part!=='.'){if(part.startsWith('.'))return null;parts.push(part);}}return parts.join('/');};
  const relative=norm(current.split('/').slice(0,-1).concat(file).join('/'));
  if(relative===null)return [];
  if(paths.includes(relative))return [relative];
  if(file.startsWith('./')||file.startsWith('../'))return [];
  const rooted=norm(file);if(rooted&&paths.includes(rooted))return [rooted];
  return file.includes('/')?[]:paths.filter(path=>path.split('/').pop()===file);
}
export function parseVaultCanvas(text){
  if(typeof text!=='string'||text.length>1024*1024)throw Error('VAULT_CANVAS_LIMIT');
  const value=JSON.parse(text);if(!value||!Array.isArray(value.nodes)||!Array.isArray(value.edges))throw Error('VAULT_CANVAS_INVALID');
  const nodes=[],edges=[],ids=new Set(),edgeIds=new Set();let truncated=value.nodes.length>200||value.edges.length>400;
  const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)?Math.min(max,Math.max(min,v)):null;
  const clean=(v,len)=>typeof v==='string'?v.slice(0,len):'';
  for(const n of value.nodes.slice(0,200)){
    if(!n||typeof n.id!=='string'||!n.id||n.id.length>128||ids.has(n.id)||!['text','file','link','group'].includes(n.type)){truncated=true;continue;}
    const x=number(n.x,-100000,100000),y=number(n.y,-100000,100000),width=number(n.width,40,4000),height=number(n.height,30,4000);
    if(x===null||y===null||width===null||height===null){truncated=true;continue;}
    ids.add(n.id);nodes.push({id:n.id,type:n.type,x,y,width,height,label:clean(n.type==='text'?n.text:n.type==='file'?n.file:n.type==='link'?n.url:n.label,500),file:n.type==='file'?clean(n.file,512):''});
  }
  for(const e of value.edges.slice(0,400)){
    if(!e||typeof e.id!=='string'||!e.id||e.id.length>128||edgeIds.has(e.id)||!ids.has(e.fromNode)||!ids.has(e.toNode)){truncated=true;continue;}
    edgeIds.add(e.id);edges.push({id:e.id,from:e.fromNode,to:e.toNode,label:clean(e.label,120)});
  }
  return {nodes,edges,truncated};
}
