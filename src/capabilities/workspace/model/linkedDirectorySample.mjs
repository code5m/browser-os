// Only already visible Markdown directories are eligible. No recursion, no
// background whole-disk search, no text retained in the project catalogue.
export async function sampleLinkedDirectory(entries,readFile,inspect,current=()=>true){
  const candidates=entries.filter(e=>!e.is_dir&&!e.name.startsWith('.')&&/\.md$/i.test(e.name)&&typeof e.path==='string'&&Number.isSafeInteger(e.size)&&e.size>=0&&e.size<=32768);
  if(candidates.length<2)return false;
  const sample=[];
  for(const entry of candidates.slice(0,4)){
    if(!current())return false;
    try{
      const text=await readFile(entry.path);
      if(!current())return false;
      if(typeof text==='string'&&new TextEncoder().encode(text).length<=32768)sample.push({path:entry.name,text});
    }catch{/* Failed samples provide no evidence. */}
  }
  return current()&&sample.length>1&&inspect(sample);
}
