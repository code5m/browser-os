// Safe, single-pass inline rendering: generated markup is never re-parsed.
// Raw HTML is escaped; attachments are explicit links, never auto-loaded.
const html=value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const attr=value=>html(value).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const asset=/\.(?:png|jpe?g|gif|webp|bmp|svg|pdf|canvas|mp[34]|wav|ogg|m4a|webm|mov|zip|docx?|xlsx?|pptx?)$/i;
function localTarget(raw){
  const target=raw.trim();let decoded;
  try{decoded=decodeURIComponent(target.split('#')[0]);}catch{return '';}
  if(!target||decoded.startsWith('/')||/[:\\\u0000-\u001f]/.test(decoded))return '';
  try{return attr(encodeURI(target).replace(/%25([a-f0-9]{2})/gi,'%$1'));}catch{return '';}
}
function inline(value){
  let result='',end=0;
  for(const m of value.matchAll(/(`+)([^`]*?)\1|(!?)\[\[([^\]\n]+)\]\]|(!?)\[([^\]\n]*)\]\((<[^>\n]+>|[^)\s]+)(?:\s+['"][^'"]*['"])?\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|~~([^~\n]+)~~/g)){
    result+=html(value.slice(end,m.index));end=m.index+m[0].length;
    if(m[1]){result+='<code>'+html(m[2])+'</code>';continue;}
    if(m[8]!==undefined){result+='<b>'+html(m[8])+'</b>';continue;}
    if(m[9]!==undefined){result+='<i>'+html(m[9])+'</i>';continue;}
    if(m[10]!==undefined){result+='<del>'+html(m[10])+'</del>';continue;}
    const wiki=m[4]!==undefined,[raw,label]=wiki?m[4].split('|'):[m[7].replace(/^<|>$/g,''),m[6]];
    const caption=html(label||raw),embed=wiki?m[3]:m[5];
    if(/^https?:\/\//i.test(raw)&&!wiki){result+='<a href="'+attr(raw)+'" target="_blank" rel="noopener noreferrer">'+caption+'</a>';continue;}
    const target=localTarget(raw),isAsset=asset.test(raw.split('#')[0]);
    result+=target?'<a href="'+target+'"'+(isAsset?' data-vault-resource="true"':'')+'>'+(embed&&isAsset?'附件 · ':'')+caption+'</a>':caption;
  }
  return result+html(value.slice(end));
}
export function renderVaultMarkdown(source){
  const lines=source.replace(/\r\n/g,'\n').split('\n');
  let result='',fence=null,list='',comment=false;
  const closeList=()=>{if(list)result+='</'+list+'>';list='';};
  let start=0;
  if(lines[0]?.trim()==='---'){const end=lines.slice(1,201).findIndex(s=>s.trim()==='---');if(end>=0)start=end+2;}
  for(const raw of lines.slice(start)){
    const marker=/^\s*(`{3,}|~{3,})/.exec(raw);
    if(marker&&!comment){
      if(!fence){closeList();fence=marker[1];result+='<pre><code>';continue;}
      if(fence[0]===marker[1][0]&&marker[1].length>=fence.length){fence=null;result+='</code></pre>';continue;}
    }
    if(fence){result+=html(raw)+'\n';continue;}
    let line='',pos=0;
    while(pos<raw.length){
      if(comment){const end=raw.indexOf('-->',pos);if(end<0)break;comment=false;pos=end+3;continue;}
      const next=raw.indexOf('<!--',pos);if(next<0){line+=raw.slice(pos);break;}
      line+=raw.slice(pos,next);comment=true;pos=next+4;
    }
    if(!line&&comment)continue;
    const heading=/^(#{1,6})\s+(.*)$/.exec(line);
    if(heading){closeList();const level=heading[1].length;result+='<h'+level+'>'+inline(heading[2])+'</h'+level+'>';continue;}
    const unordered=/^[-*]\s+(.*)$/.exec(line),ordered=/^\d+[.)]\s+(.*)$/.exec(line);
    if(unordered||ordered){
      const next=ordered?'ol':'ul';if(list!==next){closeList();list=next;result+='<'+list+'>';}
      result+='<li>'+inline((unordered||ordered)[1])+'</li>';continue;
    }
    closeList();
    const quote=/^>\s?(.*)$/.exec(line);
    if(quote){result+='<blockquote>'+inline(quote[1])+'</blockquote>';continue;}
    result+=line.trim()?'<p>'+inline(line)+'</p>':'<br/>';
  }
  closeList();if(fence)result+='</code></pre>';return result;
}
