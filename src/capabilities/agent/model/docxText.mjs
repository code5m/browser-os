// Bounded, in-memory DOCX main-part extraction. No external resource resolution,
// filesystem unpacking, executable content, XML DTDs or general-purpose ZIP extraction.
const ARCHIVE_LIMIT=2*1024*1024, XML_LIMIT=256*1024, TEXT_LIMIT=8192;
const invalid=()=>Error('DOCX 文件结构无效或不受支持。');
const decoder=new TextDecoder('utf-8',{fatal:true});
const encoder=new TextEncoder();
const MAIN='word/document.xml';
function crc32(bytes){
  let crc=0xffffffff;
  for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  return (crc^0xffffffff)>>>0;
}
export function findDocxMainPart(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<22||bytes.length>ARCHIVE_LIMIT)throw invalid();
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=o=>v.getUint16(o,true),u32=o=>v.getUint32(o,true);
  let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--){
    if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){end=i;break;}
  }
  if(end<0||u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==u16(end+10))throw invalid();
  const count=u16(end+10),size=u32(end+12),offset=u32(end+16);
  if(!count||count>512||offset+size!==end)throw invalid();
  let pos=offset,main=null;
  for(let i=0;i<count;i++){
    if(pos+46>end||u32(pos)!==0x02014b50)throw invalid();
    const flags=u16(pos+8),method=u16(pos+10),checksum=u32(pos+16),packed=u32(pos+20),plain=u32(pos+24);
    const nameLen=u16(pos+28),extraLen=u16(pos+30),commentLen=u16(pos+32),disk=u16(pos+34),local=u32(pos+42);
    const next=pos+46+nameLen+extraLen+commentLen;
    if(next>end||!nameLen||disk!==0)throw invalid();
    const name=bytes.subarray(pos+46,pos+46+nameLen);
    const isMain=name.length===MAIN.length&&name.every((byte,j)=>byte===MAIN.charCodeAt(j));
    if(isMain){
      // Reject encrypted entries, uncommon methods and ZIP64. Only the exact
      // main document part may be decompressed, with a strict output ceiling.
      if(main||flags&~0x080e||![0,8].includes(method)||!plain||plain>XML_LIMIT||packed>ARCHIVE_LIMIT||local+30>offset||u32(local)!==0x04034b50)throw invalid();
      const localFlags=u16(local+6),localMethod=u16(local+8),localNameLen=u16(local+26),localExtraLen=u16(local+28);
      const start=local+30+localNameLen+localExtraLen;
      if(localFlags!==flags||localMethod!==method||localNameLen!==nameLen||start+packed>offset||!name.every((byte,j)=>byte===bytes[local+30+j]))throw invalid();
      if(!(flags&8)&&(u32(local+14)!==checksum||u32(local+18)!==packed||u32(local+22)!==plain))throw invalid();
      if(method===0&&packed!==plain)throw invalid();
      main={method,checksum,plain,bytes:bytes.subarray(start,start+packed)};
    }
    pos=next;
  }
  if(pos!==end||!main)throw invalid();
  return main;
}
export async function decodeDocxMainPart(part){
  let bytes;
  if(part.method===0)bytes=part.bytes;
  else{
    let transform;
    try{transform=new DecompressionStream('deflate-raw');}
    catch{throw Error('当前客户端不支持 DOCX 的本地解压，请先另存为 UTF-8 文本。');}
    const reader=new Blob([part.bytes]).stream().pipeThrough(transform).getReader(),chunks=[];
    let total=0;
    try{
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        total+=value.byteLength;
        if(total>part.plain||total>XML_LIMIT){await reader.cancel();throw invalid();}
        chunks.push(value);
      }
    }finally{reader.releaseLock();}
    bytes=new Uint8Array(total);let pos=0;
    for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength;}
  }
  if(bytes.byteLength!==part.plain||crc32(bytes)!==part.checksum)throw invalid();
  try{return decoder.decode(bytes);}catch{throw invalid();}
}
export function extractDocxParagraphs(xml,Parser=globalThis.DOMParser){
  if(typeof Parser!=='function')throw Error('当前客户端无法解析 DOCX XML，请先另存为 UTF-8 文本。');
  if(typeof xml!=='string'||encoder.encode(xml).length>XML_LIMIT||/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml))throw invalid();
  const document=new Parser().parseFromString(xml,'application/xml'),root=document.documentElement;
  const ns=root?.namespaceURI;
  if(root?.localName!=='document'||!['http://schemas.openxmlformats.org/wordprocessingml/2006/main','http://purl.oclc.org/ooxml/wordprocessingml/main'].includes(ns)||document.getElementsByTagName('parsererror').length)throw invalid();
  const body=root.getElementsByTagNameNS(ns,'body')[0];if(!body)throw invalid();
  const paragraphs=body.getElementsByTagNameNS(ns,'p'),lines=[];
  let size=0;
  for(const paragraph of paragraphs){
    const parts=[];
    // Do not duplicate nested paragraphs (e.g. text boxes). No HTML is rendered.
    for(const node of paragraph.getElementsByTagNameNS(ns,'*')){
      if(!['t','tab','br','cr'].includes(node.localName))continue;
      let parent=node.parentElement;
      while(parent&&!(parent.namespaceURI===ns&&parent.localName==='p'))parent=parent.parentElement;
      if(parent!==paragraph)continue;
      parts.push(node.localName==='t'?node.textContent??'':node.localName==='tab'?'\t':'\n');
    }
    const line=parts.join('');
    size+=encoder.encode(line).length+(lines.length?1:0);
    if(size>TEXT_LIMIT)throw Error('DOCX 正文超过 8 KiB，请拆分文档或选择文本摘录。');
    lines.push(line);
  }
  const text=lines.join('\n').trim();
  if(!text||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))throw Error('DOCX 未包含可读取的正文文本。');
  return text;
}
export async function readDocxText(file){
  if(!file||!/\.docx$/i.test(file.name)||file.size>ARCHIVE_LIMIT)throw Error('仅支持不超过 2 MiB 的 DOCX 文件。');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const xml=await decodeDocxMainPart(findDocxMainPart(bytes));
  return {name:'DOCX 正文 '+file.name,text:extractDocxParagraphs(xml)};
}
