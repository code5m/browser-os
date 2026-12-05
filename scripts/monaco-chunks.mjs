// Partition Monaco's *resolved* static dependency graph, not chunk names.
// Rollup still owns tree shaking, ordering, linking and content hashes.
const TARGET_SOURCE_BYTES = 480_000;
export const isMonacoModule = id => /\/node_modules\/monaco-editor\/.*\.js$/.test(id.replaceAll('\\','/'));
export function legacyVendorChunk(id) {
  id=id.replaceAll('\\','/');
  if(id.includes('/src/capabilities/browser/public.ts')||id.includes('/src/capabilities/browser/state/'))return 'browser-runtime';
  if(!id.includes('node_modules'))return undefined;
  if(id.includes('@xterm'))return 'xterm';
  if(id.includes('/vue/')||id.includes('@vue')||id.includes('pinia'))return 'vue-vendor';
  if(id.includes('@tauri-apps'))return 'tauri-vendor';
}

// Iterative Kosaraju: components in consumer-before-dependency order.
// Do not split a static import cycle, even if that exceeds the size target.
export function stronglyConnected(ids, edges) {
  const reverse=new Map(ids.map(id=>[id,[]]));
  for(const id of ids)for(const dep of edges.get(id)||[])reverse.get(dep).push(id);
  const seen=new Set(),finish=[];
  for(const start of ids){
    if(seen.has(start))continue;
    seen.add(start);
    const stack=[[start,0]];
    while(stack.length){
      const frame=stack[stack.length-1],deps=edges.get(frame[0])||[];
      if(frame[1]<deps.length){
        const dep=deps[frame[1]++];
        if(!seen.has(dep)){seen.add(dep);stack.push([dep,0]);}
      }else{finish.push(frame[0]);stack.pop();}
    }
  }
  seen.clear();
  const components=[];
  for(let i=finish.length-1;i>=0;i--){
    const start=finish[i];
    if(seen.has(start))continue;
    const members=[],stack=[start];seen.add(start);
    while(stack.length){
      const id=stack.pop();members.push(id);
      for(const parent of reverse.get(id)||[])if(!seen.has(parent)){seen.add(parent);stack.push(parent);}
    }
    components.push(members.sort());
  }
  return components;
}

export function planMonacoChunks(api, target=TARGET_SOURCE_BYTES) {
  if(!Number.isSafeInteger(target)||target<=0)throw Error('INVALID_MONACO_CHUNK_TARGET');
  const info=new Map();
  for(const id of api.getModuleIds()){
    const entry=api.getModuleInfo(id);
    if(entry&&!entry.isExternal)info.set(id,entry);
  }
  const ids=[...info.keys()].sort();
  const edges=new Map(ids.map(id=>[id,[...new Set(info.get(id).importedIds.filter(dep=>info.has(dep)))].sort()]));
  const components=stronglyConnected(ids,edges),owner=new Map();
  components.forEach((members,index)=>members.forEach(id=>owner.set(id,index)));
  const demand=components.map(()=>0n);
  const roots=new Set();
  for(const [id,entry] of info){
    if(entry.isEntry)demand[owner.get(id)]|=1n;
    for(const dep of entry.dynamicallyImportedIds||[])if(info.has(dep))roots.add(dep);
  }
  // A bit per lazy root preserves distinct loading boundaries; bit 0 is
  // reserved for every application entry and its static dependencies.
  let bit=2n;
  for(const id of [...roots].sort()){demand[owner.get(id)]|=bit;bit<<=1n;}
  const deps=components.map(members=>new Set(members.flatMap(id=>edges.get(id)).map(id=>owner.get(id))));
  for(let i=0;i<components.length;i++){
    for(const next of deps[i]){
      if(next===i)continue;
      if(next<i)throw Error('MONACO_COMPONENT_ORDER_INVALID');
      demand[next]|=demand[i];
    }
  }
  const result=new Map(),open=new Map();
  let serial=0;
  for(let i=0;i<components.length;i++){
    const members=components[i],mask=demand[i],key=mask.toString(16);
    if(mask===0n||(mask&1n)!==0n||!members.every(isMonacoModule)){
      // A non-Monaco component of the same demand is a partition barrier.
      open.delete(key);continue;
    }
    // Source length is only a partition heuristic, never emitted-byte proof.
    const bytes=members.reduce((sum,id)=>sum+(typeof info.get(id).code==='string'?Buffer.byteLength(info.get(id).code):64*1024),0);
    let group=open.get(key);
    if(!group||group.bytes+bytes>target){
      group={name:'monaco-split-'+String(++serial).padStart(3,'0'),bytes:0};open.set(key,group);
    }
    for(const id of members)result.set(id,group.name);
    group.bytes+=bytes;
  }
  return result;
}

export function createMonacoChunkPlanner(){
  let plan;
  return (id,api)=>{
    if(!isMonacoModule(id))return undefined;
    if(!plan)plan=planMonacoChunks(api);
    return plan.get(id);
  };
}

// Verify the actual emitted graph too: automatically assigned shared modules
// may otherwise introduce a cycle not present in the proposed partition.
export function assertMonacoChunkGraph(bundle){
  const chunks=Object.values(bundle).filter(item=>item.type==='chunk');
  const byFile=new Map(chunks.map(chunk=>[chunk.fileName,chunk]));
  const ids=[...byFile.keys()].sort();
  const edges=new Map(ids.map(id=>[id,byFile.get(id).imports.filter(dep=>byFile.has(dep))]));
  const initial=new Set(),pending=chunks.filter(chunk=>chunk.isEntry).map(chunk=>chunk.fileName);
  while(pending.length){
    const id=pending.pop();if(initial.has(id))continue;initial.add(id);
    if(Object.keys(byFile.get(id).modules).some(isMonacoModule))throw Error('MONACO_INITIAL_STATIC_DEPENDENCY: '+id);
    pending.push(...edges.get(id));
  }
  for(const members of stronglyConnected(ids,edges)){
    if(members.length>1&&members.some(id=>byFile.get(id).name.startsWith('monaco-split-')))throw Error('MONACO_STATIC_CHUNK_CYCLE: '+members.join(', '));
  }
}
export function validateMonacoChunks(){
  return {name:'browseros-validate-monaco-chunks',apply:'build',generateBundle(_options,bundle){assertMonacoChunkGraph(bundle);}};
}
