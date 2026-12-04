// Only browser workers and already-open Monaco models. No filesystem, tsconfig,
// package scripts, plugins, automatic type downloads or external language process.
// A single shared registration promise per language; failed imports can retry.
export function createLanguageDefinitionLoader(loaders){
  const pending=new Map();
  return language=>{
    const load=loaders.get(language);
    if(!load)return Promise.resolve();
    if(!pending.has(language))pending.set(language,Promise.resolve().then(load).catch(error=>{pending.delete(language);throw error;}));
    return pending.get(language);
  };
}
const definitionLoaders=new Map([
  ['typescript',()=>import('monaco-editor/languages/definitions/typescript/register.js')],
  ['javascript',()=>import('monaco-editor/languages/definitions/javascript/register.js')],
  ['rust',()=>import('monaco-editor/languages/definitions/rust/register.js')],
  ['python',()=>import('monaco-editor/languages/definitions/python/register.js')],
  ['sql',()=>import('monaco-editor/languages/definitions/sql/register.js')],
  ['markdown',()=>import('monaco-editor/languages/definitions/markdown/register.js')],
  ['html',()=>import('monaco-editor/languages/definitions/html/register.js')],
  ['css',()=>import('monaco-editor/languages/definitions/css/register.js')],
  ['java',()=>import('monaco-editor/languages/definitions/java/register.js')],
  ['shell',()=>import('monaco-editor/languages/definitions/shell/register.js')],
]);
const loadDefinition=createLanguageDefinitionLoader(definitionLoaders);
export function ensureEditorLanguageDefinitions(language){
  // Preserve embedded languages: Markdown fences may use any registered
  // definition, HTML/Vue includes styles and script, TS/JS share workers.
  const group=language==='markdown'?[...definitionLoaders.keys()]:language==='html'?['html','css','typescript','javascript']:['typescript','javascript'].includes(language)?['typescript','javascript']:[language];
  return Promise.all(group.map(loadDefinition));
}
let users=0,basePromise,typescriptPromise,EditorWorker,TypeScriptWorker,services;
let serviceGeneration=0,configuredGeneration=-1;
const workers=new Set();
function track(WorkerType){
  // Monaco can ask for a worker after its final editor is removed. Do not
  // leave a live worker behind or throw from its asynchronous callback.
  if(!users){const stale=new WorkerType();stale.terminate();return stale;}
  const worker=new WorkerType(),terminate=worker.terminate.bind(worker);
  worker.terminate=()=>{workers.delete(worker);terminate();};workers.add(worker);return worker;
}
export function retainEditorServices(){
  // The previous Monaco worker-manager may have cached a terminated worker.
  // Reset its compiler configuration before reopening an editor.
  if(++users===1){
    ++serviceGeneration;
    if(services)for(const defaults of [services.typescriptDefaults,services.javascriptDefaults])defaults.setCompilerOptions({...defaults.getCompilerOptions()});
  }
  let active=true;
  return ()=>{if(!active)return;active=false;if(--users)return;
    // Do not mutate TypeScript defaults during teardown: setCompilerOptions
    // schedules asynchronous Monaco worker creation after the last owner exits.
    for(const worker of [...workers])worker.terminate();
  };
}
export async function ensureEditorWorkers(){
  if(!basePromise)basePromise=import('monaco-editor/editor/editor.worker.js?worker').then(module=>{EditorWorker=module.default;}).catch(error=>{basePromise=undefined;throw error;});
  await basePromise;
  if(!users)return; // Owner unmounted during the worker module import.
  globalThis.MonacoEnvironment={...globalThis.MonacoEnvironment,getWorker:(_module,label)=>{
    if(label==='typescript'||label==='javascript'){
      if(!TypeScriptWorker)throw Error('TYPESCRIPT_WORKER_NOT_READY');
      return track(TypeScriptWorker);
    }
    return track(EditorWorker);
  }};
}
export async function ensureTypeScriptServices(){
  await ensureEditorWorkers();
  await ensureEditorLanguageDefinitions('typescript');
  if(!typescriptPromise)typescriptPromise=(async()=>{
    TypeScriptWorker=(await import('monaco-editor/languages/features/typescript/ts.worker.js?worker')).default;
    services=await import('monaco-editor/languages/features/typescript/register.js');
    return services;
  })().catch(error=>{typescriptPromise=undefined;throw error;});
  const ready=await typescriptPromise;
  // Initialization may finish after the final editor unmounted. Re-apply all
  // options on the next owner generation, not only on first import.
  if(users&&configuredGeneration!==serviceGeneration){
    const compiler={allowNonTsExtensions:true,allowJs:true,noEmit:true,strict:true,target:services.ScriptTarget.ES2020,module:services.ModuleKind.ESNext,moduleResolution:services.ModuleResolutionKind.NodeJs,allowImportingTsExtensions:true,jsx:services.JsxEmit.Preserve,types:[],typeRoots:[]};
    ready.typescriptDefaults.setCompilerOptions(compiler);
    ready.javascriptDefaults.setCompilerOptions({...compiler,strict:false,checkJs:true,noImplicitAny:false});
    for(const defaults of [ready.typescriptDefaults,ready.javascriptDefaults]){
      defaults.setDiagnosticsOptions({noSemanticValidation:false,noSyntaxValidation:false,onlyVisible:true});
      // Only active/open TS/JS models are synchronized by syncOpenScriptModels.
      // Avoid cloning every Monaco model into each worker on startup.
      defaults.setEagerModelSync(false);
    }
    configuredGeneration=serviceGeneration;
  }
  return ready;
}
export async function syncOpenScriptModels(models,cancelled=()=>false){
  const epoch=serviceGeneration;
  const active=()=>users>0&&epoch===serviceGeneration&&!cancelled();
  const scripts=()=>models.filter(model=>!model.isDisposed()&&['typescript','javascript'].includes(model.getLanguageId()));
  if(!active()||!scripts().length)return;
  const service=await ensureTypeScriptServices();
  if(!active())return;
  // Registration is asynchronous. Recheck the owner generation and live
  // model set before retrying, after getter resolution and before syncing.
  async function getRegisteredWorker(getter){
    for(let attempt=0;attempt<100;attempt++){
      if(!active()||!scripts().length)return null;
      try{const worker=await getter();return active()?worker:null;}catch(error){
        if(!active())return null;
        if(!String(error).includes('not registered'))throw error;
        await new Promise(resolve=>setTimeout(resolve,30));
      }
    }
    if(active())throw Error('TypeScript language service did not initialize');
    return null;
  }
  for(const [language,getter] of [['typescript',service.getTypeScriptWorker],['javascript',service.getJavaScriptWorker]]){
    if(!active()||!scripts().some(model=>model.getLanguageId()===language))continue;
    const worker=await getRegisteredWorker(getter);
    if(!worker||!active())continue;
    const live=scripts();
    if(live.some(model=>model.getLanguageId()===language))await worker(...live.map(model=>model.uri));
  }
}
