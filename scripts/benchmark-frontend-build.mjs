#!/usr/bin/env node
// Same-checkout, isolated-output benchmark: compare only Vite settings.
// Never overwrite dist or install a package. A failed build is not a result.
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { cpus, platform, arch, tmpdir } from 'node:os';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { legacyVendorChunk, isMonacoModule } from './monaco-chunks.mjs';

const script=fileURLToPath(import.meta.url),root=resolve(script,'../..');
const profiles=['legacy-8','split-8','split-4'];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
function identity(){
  const commit=git('rev-parse','HEAD');
  if(git('status','--porcelain','--untracked-files=normal'))throw Error('BENCHMARK_REQUIRES_CLEAN_CHECKOUT');
  return {commit,lock_sha256:digest(readFileSync(join(root,'package-lock.json')))};
}
function inventory(directory){
  const files=[];
  function walk(folder){
    for(const entry of readdirSync(folder,{withFileTypes:true})){
      const path=join(folder,entry.name);
      if(entry.isDirectory())walk(path);
      else if(entry.isFile()){
        const name=relative(directory,path).replaceAll('\\','/');
        files.push({file:name,bytes:statSync(path).size,sha256:digest(readFileSync(path))});
      }else throw Error('UNEXPECTED_BUILD_OUTPUT: '+path);
    }
  }
  walk(directory);
  return files.sort((a,b)=>a.file<b.file?-1:a.file>b.file?1:0);
}
async function child(profile,folder){
  if(!profiles.includes(profile)||!folder)throw Error('INVALID_BENCHMARK_PROFILE');
  const started=performance.now();
  const {build,loadConfigFromFile}=await import('vite');
  const env={command:'build',mode:'production',isSsrBuild:false,isPreview:false};
  const loaded=await loadConfigFromFile(env,join(root,'vite.config.ts'),root);
  if(!loaded)throw Error('VITE_CONFIG_UNAVAILABLE');
  const config=loaded.config,base=config.build,output=base.rollupOptions?.output;
  if(!base||!output||Array.isArray(output)||base.terserOptions?.compress?.passes!==4||
     base.terserOptions.maxWorkers!==1||output.onlyExplicitManualChunks!==true){
    throw Error('BENCHMARK_CONFIG_DRIFT');
  }
  const legacy=profile==='legacy-8',outDir=join(folder,'dist');
  const result=await build({
    ...config,configFile:false,root,mode:'production',
    build:{...base,watch:null,write:true,minify:'terser',outDir,emptyOutDir:true,
      terserOptions:{...base.terserOptions,compress:{...base.terserOptions.compress,passes:profile==='split-4'?4:8}},
      rollupOptions:{...base.rollupOptions,output:{...output,
        onlyExplicitManualChunks:!legacy,manualChunks:legacy?legacyVendorChunk:output.manualChunks}}
    }
  });
  const elapsed=performance.now()-started;
  const files=inventory(outDir),byFile=new Map(files.map(file=>[file.file,file.bytes]));
  if(!files.length)throw Error('EMPTY_BUILD_OUTPUT');
  const chunks=(Array.isArray(result)?result:[result]).flatMap(item=>item.output||[]).filter(item=>item.type==='chunk');
  if(!chunks.length)throw Error('MISSING_ROLLUP_CHUNKS');
  const monaco=chunks.filter(chunk=>Object.keys(chunk.modules).some(isMonacoModule)).map(chunk=>{
    if(!byFile.has(chunk.fileName))throw Error('MISSING_EMITTED_CHUNK: '+chunk.fileName);
    return {file:chunk.fileName,bytes:byFile.get(chunk.fileName)};
  }).sort((a,b)=>b.bytes-a.bytes);
  const js=files.filter(file=>file.file.endsWith('.js'));
  const report={profile,vite_wall_ms:Math.round(elapsed),
    total_bytes:files.reduce((sum,file)=>sum+file.bytes,0),
    js_bytes:js.reduce((sum,file)=>sum+file.bytes,0),js_files:js.length,
    oversized_js:js.filter(file=>file.bytes>500000).sort((a,b)=>b.bytes-a.bytes),
    monaco_main_graph:monaco,
    max_monaco_chunk_bytes:monaco[0]?.bytes??null,
    inventory_sha256:digest(JSON.stringify(files)),file_count:files.length};
  writeFileSync(join(folder,'result.json'),JSON.stringify(report));
}
function median(numbers){
  const sorted=[...numbers].sort((a,b)=>a-b),i=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;
}
async function main(){
  if(process.argv[2]==='--child'){
    await child(process.argv[3],process.argv[4]);return;
  }
  const args=process.argv.slice(2);
  if(args.length>1||(args.length===1&&!/^--rounds=[1-5]$/.test(args[0])))throw Error('Usage: node scripts/benchmark-frontend-build.mjs [--rounds=1..5]');
  const rounds=args.length?Number(args[0].split('=')[1]):1;
  const source=identity(),sameSource=()=>JSON.stringify(identity())===JSON.stringify(source);
  const temp=mkdtempSync(join(tmpdir(),'browseros-build-bench-')),runs=[];
  try{
    for(let round=0;round<rounds;round++){
      // Rotate the order to reduce systematic warm-cache bias.
      const order=profiles.slice(round%profiles.length).concat(profiles.slice(0,round%profiles.length));
      for(const profile of order){
        if(!sameSource())throw Error('BENCHMARK_SOURCE_CHANGED');
        const folder=join(temp,round+'-'+profile);
        const {mkdirSync}=await import('node:fs');mkdirSync(folder);
        console.error('[benchmark] '+(round+1)+'/'+rounds+' '+profile);
        const start=performance.now();
        const run=spawnSync(process.execPath,[script,'--child',profile,folder],{cwd:root,stdio:['ignore',2,2]});
        if(run.error||run.status!==0)throw Error('BENCHMARK_BUILD_FAILED '+profile+' '+(run.error?.message??run.signal??run.status));
        const result=JSON.parse(readFileSync(join(folder,'result.json'),'utf8'));
        if(!sameSource())throw Error('BENCHMARK_SOURCE_CHANGED');
        runs.push({...result,round:round+1,process_wall_ms:Math.round(performance.now()-start)});
        rmSync(folder,{recursive:true,force:true});
      }
    }
    const summary=profiles.map(profile=>{
      const data=runs.filter(run=>run.profile===profile);
      return {profile,median_vite_ms:median(data.map(run=>run.vite_wall_ms)),
        median_total_bytes:median(data.map(run=>run.total_bytes)),
        median_oversized_js_count:median(data.map(run=>run.oversized_js.length)),
        max_monaco_chunk_bytes:Math.max(...data.map(run=>run.max_monaco_chunk_bytes??0))};
    });
    console.log(JSON.stringify({schema:'browseros-frontend-build-benchmark-v1',source,environment:{platform:platform(),arch:arch(),logical_cpus:cpus().length,node:process.version},rounds,scope:'Vite production frontend only, same clean checkout and installed lockfile dependencies; excludes npm prebuild, Rust, package, cold-start and RSS. Legacy profile changes only chunk assignment and Terser pass count; not a historical commit build.',runs,summary},null,2));
  }finally{rmSync(temp,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
