// Directory names are hints only; native Git/IDEA actions still validate the target.
export function detectProjectMarkers(entries) {
  const hasFile = name => entries.some(e => !e.is_dir && e.name === name);
  const hasDir = name => entries.some(e => e.is_dir && e.name === name);
  const result = [];
  if (hasDir(".idea") || entries.some(e => !e.is_dir && /\.ipr$/i.test(e.name))) result.push("IDEA");
  if (hasDir(".git") || hasFile(".git")) result.push("Git");
  if (hasFile("pom.xml")) result.push("Maven");
  if (hasFile("build.gradle") || hasFile("build.gradle.kts")) result.push("Gradle");
  if (hasFile("package.json")) result.push("Node.js");
  if (hasFile("Cargo.toml")) result.push("Rust");
  if (hasDir(".vscode")) result.push("VS Code");
  if (hasDir(".obsidian")) result.unshift("Obsidian");
  else if (entries.some(e=>!e.is_dir&&/\.md$/i.test(e.name))) result.push("Markdown");
  if (hasFile("pyproject.toml")) result.push("Python");
  if (hasFile("go.mod")) result.push("Go");
  return result;
}

// Visible subscriptions own their markers; inactive scan cache and discovered
// project catalog have separate budgets. No recursive traversal or native IO
// except the caller's existing authorized directory listing.
export function createProjectMarkerIndex(readDir, results, {concurrency=2, cacheLimit=512, queueLimit=128, catalog=undefined, catalogLimit=2048, onCatalogLimit=()=>{}, inspectLinked=undefined}={}) {
  let epoch=0, active=0;
  const visible=new Map(), jobs=new Map(), queue=[], sampled=new Set();
  const needsSample=path=>!!inspectLinked&&!sampled.has(path)&&!!results.get(path)?.includes('Markdown');
  function prune(){
    let excess=results.size-Math.max(1,cacheLimit);
    if(excess<=0)return;
    for(const path of results.keys()){
      if(excess<=0)break;
      if(!visible.has(path)){results.delete(path);sampled.delete(path);excess--;}
    }
  }
  function remember(path,entries,linked=false,fromJob=false){
    if(!fromJob){sampled.delete(path);const job=jobs.get(path);if(job?.started)job.stale=true;}
    const labels=entries===null?null:detectProjectMarkers(entries);
    if(linked&&labels){const i=labels.indexOf('Markdown');if(i>=0)labels.splice(i,1);labels.unshift('双链知识库');}
    results.delete(path);results.set(path,labels);
    if(catalog){
      catalog.delete(path);
      if(labels?.length)catalog.set(path,labels);
      while(catalog.size>Math.max(1,catalogLimit)){
        catalog.delete(catalog.keys().next().value);onCatalogLimit();
      }
    }
    prune();
    if(!fromJob)drain();
  }
  function fill(){
    // Overflow remains an owned visible subscription, not a discarded request.
    for(const [path,subscription] of visible){
      if(queue.length>=Math.max(1,queueLimit))break;
      if(jobs.has(path)||(results.has(path)&&!needsSample(path))||subscription.epoch!==epoch)continue;
      const job={path,epoch,subscription,started:false};
      jobs.set(path,job);queue.push(job);
    }
  }
  function drain(){
    fill();
    while(active<Math.max(1,concurrency)&&queue.length){
      const job=queue.shift();
      if(job.epoch!==epoch||visible.get(job.path)!==job.subscription||jobs.get(job.path)!==job||(results.has(job.path)&&!needsSample(job.path))){
        if(jobs.get(job.path)===job)jobs.delete(job.path);
        fill();continue;
      }
      job.started=true;active++;
      const current=()=>job.epoch===epoch&&visible.get(job.path)===job.subscription&&!job.stale;
      Promise.resolve().then(()=>readDir(job.path)).then(async entries=>{
        if(!current())return;
        let linked=false;
        if(inspectLinked&&detectProjectMarkers(entries).includes('Markdown')){
          try{linked=await inspectLinked(job.path,entries,current);}catch{/* A hint failure never prevents browsing. */}
        }
        if(current()){sampled.add(job.path);remember(job.path,entries,linked,true);}
      },()=>{if(current()){sampled.add(job.path);if(!results.has(job.path))remember(job.path,null,false,true);}}).finally(()=>{
        active--;
        if(jobs.get(job.path)===job)jobs.delete(job.path);
        drain();
      });
      fill();
    }
  }
  function request(path){
    if(!path)return ()=>{};
    let subscription=visible.get(path);
    if(!subscription){subscription={epoch,users:0};visible.set(path,subscription);}
    subscription.users++;
    // A catalog entry is a recent discovery hint, not a fresh directory read.
    drain();
    let released=false;
    return ()=>{
      if(released)return;released=true;
      if(visible.get(path)!==subscription)return;
      if(--subscription.users===0){
        visible.delete(path);
        const job=jobs.get(path);
        if(job&&!job.started){jobs.delete(path);const i=queue.indexOf(job);if(i>=0)queue.splice(i,1);}
        // Keep an in-flight job's slot until it returns; a new subscription
        // can request a fresh observation after that obsolete reply settles.
        prune();drain();
      }
    };
  }
  function invalidate(){
    epoch++;visible.clear();jobs.clear();queue.length=0;results.clear();sampled.clear();
    catalog?.clear();
    // Outstanding old native reads retain their concurrency slots.
  }
  return {request,remember,invalidate};
}
