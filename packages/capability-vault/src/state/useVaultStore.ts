import { defineStore } from "pinia";
import { computed, inject, ref, shallowRef, watchEffect } from "vue";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { buildVaultProjection, resolveNote, searchNotes, planNoteRename, type VaultRenamePlan } from "../internal/vault.mjs";
import { parseVaultCanvas, resolveVaultResource, type VaultCanvas } from "../internal/resources.mjs";
import { VAULT_PORTS_KEY, type VaultPorts, type VaultResource } from "../ports";

// 领域层只经 inject(VAULT_PORTS_KEY) 取得 Host 提供的原生契约；不直接 import src/bridge.ts。
// 缺失则 fail-fast（见 createVaultCapability assertVaultPorts + 此处守卫）。
// 注意：inject 必须在 setup 上下文内调用；模块顶层无组件实例，inject 恒为 undefined，故守卫移入 store setup。
export const useVaultStore = defineStore("vault", () => {
  const injectedPorts = inject(VAULT_PORTS_KEY);
  if (!injectedPorts) {
    throw new Error("[vault] VAULT_PORTS_KEY 未提供 —— M2 边界违反：Host 必须 app.provide(VAULT_PORTS_KEY, ports)");
  }
  const ports: VaultPorts = injectedPorts;
  const path = ref("");
  const root = ref("");
  const notes = shallowRef<{ path: string; text: string }[]>([]);
  const resources=shallowRef<VaultResource[]>([]),resourcesTruncated=ref(false);
  const revision=ref<string|null>(null),needsReload=ref(false);
  const selected = ref("");
  const query = ref("");
  const line = ref(1);
  const anchor = ref("");
  const busy = ref(false);
  const error = ref("");
  const warning = ref("");
  const choices = ref<string[]>([]);
  const sourceMode = ref(false);
  const vaultCurrent = computed(() => notes.value.find((n) => n.path === selected.value));
  const vaultResults = computed(() => searchNotes(notes.value, query.value));
  const projection = computed(() => buildVaultProjection(notes.value));
  const vaultEdges = computed(() => projection.value.edges);
  const vaultBacklinks = computed(() => (projection.value.incoming.get(selected.value)||[]).map(e=>e.from));
  const vaultOutgoing = computed(() => projection.value.outgoing.get(selected.value)||[]);
  const vaultUnresolved = computed(() => projection.value.unresolved.get(selected.value)||[]);
  const openTabs = ref<string[]>([]);
  const drafts=ref(new Map<string,{base:string;text:string}>());
  const draft=computed(()=>drafts.value.get(selected.value));
  const dirtyCount=computed(()=>[...drafts.value.values()].filter(d=>d.text!==d.base).length);
  const saving=ref(false),syncing=ref(false),snapshotIncomplete=ref(false),indexStatus=ref('');
  const notice=ref('');
  const history=ref<{path:string;line:number;anchor:string}[]>([]);
  const historyIndex=ref(-1);
  const canBack=computed(()=>historyIndex.value>0);
  const canForward=computed(()=>historyIndex.value>=0&&historyIndex.value<history.value.length-1);
  const locked=computed(()=>busy.value||saving.value||syncing.value);
  const renamePlan=shallowRef<(VaultRenamePlan&{revision:string})|null>(null);
  const renameReport=ref('');
  const resourcePreview=shallowRef<{path:string;kind:'image'|'canvas';content?:string;canvas?:VaultCanvas}|null>(null);
  const resourceBusy=ref(false),resourceError=ref('');let resourceGeneration=0;
  const currentMetadata=computed(()=>projection.value.metadata.get(selected.value));
  const allTags=computed(()=>[...new Set([...projection.value.metadata.values()].flatMap(meta=>meta.tags))].sort());
  const canRename=computed(()=>!!ports.native.renameNote&&!!root.value&&!snapshotIncomplete.value&&!needsReload.value&&!dirtyCount.value&&!locked.value);
  watchEffect(()=>{ports.documents?.replace(root.value,openTabs.value.map(path=>({path,dirty:!!drafts.value.get(path)&&drafts.value.get(path)!.base!==drafts.value.get(path)!.text})));},{flush:'sync'});
  let generation=0;
  function publishDirectory(){
    if(root.value&&(projection.value.hasLinks||!snapshotIncomplete.value)){try{ports.shell.reportDirectory?.(root.value,projection.value.hasLinks);}catch{/* Display evidence must not change file-save receipts. */}}
  }
  function canReplace(){
    if(locked.value)return false;
    if(dirtyCount.value){notice.value='还有未保存的笔记，请先保存或明确放弃修改，再切换或刷新知识库。';return false;}
    return true;
  }
  async function syncIndex(){
    if(!root.value||locked.value||snapshotIncomplete.value||needsReload.value)return;
    const scope=root.value,request=generation;syncing.value=true;indexStatus.value='正在同步全局图谱…';
    try{
      const graph=await ports.native.syncGraph(scope);
      if(generation===request&&root.value===scope)indexStatus.value='全局图谱已同步：'+graph.node_count+' 节点 / '+graph.edge_count+' 关系';
    }catch{
      if(generation===request&&root.value===scope)indexStatus.value='全局索引同步失败，笔记仍可使用。可手动重试。';
    }finally{if(generation===request)syncing.value=false;}
  }
  async function open(){
    const requested=path.value.trim();
    if(!requested||!canReplace())return false;
    const request=++generation;busy.value=true;error.value='';notice.value='';
    let opened=false;
    try{
      const snapshot=await ports.native.openVault(requested);
      if(generation!==request)return false;
      const sameRoot=root.value===snapshot.root;
      ports.documents?.reset();closeResource();renamePlan.value=null;
      root.value=snapshot.root;path.value=snapshot.root;notes.value=snapshot.notes;
      resources.value=snapshot.resources||[];resourcesTruncated.value=!!snapshot.resources_truncated;revision.value=snapshot.revision||null;needsReload.value=false;
      drafts.value=new Map();
      const known=new Set(notes.value.map(n=>n.path));
      if(!sameRoot){selected.value='';openTabs.value=[];query.value='';sourceMode.value=false;}
      openTabs.value=openTabs.value.filter(p=>known.has(p));
      history.value=[];historyIndex.value=-1;
      const initial=sameRoot&&known.has(selected.value)?selected.value:notes.value[0]?.path||'';
      selected.value='';choices.value=[];line.value=1;anchor.value='';
      if(initial)applySelection(initial,1,'',true);
      snapshotIncomplete.value=!!snapshot.truncated||snapshot.skipped>0;
      warning.value=(snapshot.truncated?'已达到 Vault 读取上限；本次结果不完整。':'')+(snapshot.skipped?' 跳过 '+snapshot.skipped+' 个不可读或过大文件。':'');
      indexStatus.value=snapshotIncomplete.value?'快照不完整，未替换全局图谱索引。':'等待同步全局图谱';
      publishDirectory();opened=true;
    }catch{if(generation===request)error.value='无法打开 Vault，请检查目录位置和读取权限；原知识库仍保留。';}
    finally{if(generation===request)busy.value=false;}
    if(opened&&generation===request&&!snapshotIncomplete.value)await syncIndex();
    return opened;
  }
  async function saveExisting(relativePath:string,expectedText:string,content:string){
    if(locked.value||needsReload.value||!root.value||!notes.value.some(n=>n.path===relativePath&&n.text===expectedText))throw Error('VAULT_EDIT_CONFLICT');
    if(new TextEncoder().encode(content).length>512*1024)throw Error('VAULT_EDIT_LIMIT');
    const scope=root.value,request=generation;saving.value=true;
    try{
      let graphPending=false;
      try{await ports.native.saveNote(scope,relativePath,expectedText,content);}
      catch(err){if(String(err).includes('VAULT_NOTE_SAVED_GRAPH_SYNC_PENDING'))graphPending=true;else throw err;}
      if(root.value!==scope||generation!==request)throw Error('VAULT_EDIT_SCOPE_CHANGED');
      notes.value=notes.value.map(n=>n.path===relativePath?{...n,text:content}:n);revision.value=null;renamePlan.value=null;
      drafts.value.delete(relativePath);
      if(graphPending)indexStatus.value='文件已保存；全局图谱同步待处理，请手动同步。';
      else indexStatus.value='文件与对应的全局索引已更新。';
      publishDirectory();return {graphPending};
    }finally{saving.value=false;}
  }
  function beginEdit(){
    if(locked.value||needsReload.value||!vaultCurrent.value||draft.value)return;
    drafts.value.set(selected.value,{base:vaultCurrent.value.text,text:vaultCurrent.value.text});notice.value='';
  }
  function setDraftFor(path:string,scope:string|undefined,text:string){
    const value=drafts.value.get(path);if(!locked.value&&!needsReload.value&&scope===root.value&&value)value.text=text;
  }
  function setDraft(text:string){setDraftFor(selected.value,root.value,text);}
  function discardDraft(target=selected.value){if(!locked.value){drafts.value.delete(target);notice.value='已放弃该笔记的编辑稿。';}}
  async function saveDraft(){
    const current=draft.value,target=selected.value;
    if(!current||locked.value||current.text===current.base)return;
    notice.value='';
    try{const receipt=await saveExisting(target,current.base,current.text);notice.value=receipt.graphPending?'文件已保存，局部双链已刷新；全局图谱仍待同步。':'笔记已保存，双链已刷新。';}
    catch(err){const msg=String(err);notice.value=msg.includes('VAULT_EDIT_CONFLICT')?'文件已被外部修改，未覆盖原文件。编辑稿仍保留，请复制备份后处理冲突。':msg.includes('VAULT_EDIT_LIMIT')?'笔记超过 512 KiB，未写入。':'保存结果未确认；编辑稿仍保留，请核对文件后再重试。';}
  }
  function applySelection(target:string,row:number,heading:string,record:boolean){
    if(!notes.value.some(n=>n.path===target))return false;
    if(!openTabs.value.includes(target)){
      if(openTabs.value.length>=12){
        const evict=openTabs.value.find(p=>p!==selected.value&&!drafts.value.has(p));
        if(!evict){notice.value='最多打开 12 个笔记页签，请先关闭一个页签。';return false;}
        openTabs.value=openTabs.value.filter(p=>p!==evict);
      }
      openTabs.value.push(target);
    }
    selected.value=target;line.value=row;anchor.value=heading;choices.value=[];error.value='';
    if(row>1)sourceMode.value=true;
    if(record){
      const prev=history.value[historyIndex.value];
      if(!prev||prev.path!==target||prev.line!==row||prev.anchor!==heading){
        history.value=[...history.value.slice(0,historyIndex.value+1),{path:target,line:row,anchor:heading}].slice(-100);
        historyIndex.value=history.value.length-1;
      }
    }
    return true;
  }
  function closeTab(target:string){
    if(locked.value)return;
    const pending=drafts.value.get(target);
    if(pending&&pending.text!==pending.base){notice.value='该页签有未保存内容，请先保存或明确放弃。';return;}
    drafts.value.delete(target);
    const at=openTabs.value.indexOf(target);
    openTabs.value=openTabs.value.filter(p=>p!==target);
    if(selected.value===target){
      const next=openTabs.value[Math.max(0,at-1)];
      if(next)applySelection(next,1,'',true);else{selected.value='';choices.value=[];}
    }
  }
  function navigateHistory(delta:number){
    if(locked.value)return;
    const index=historyIndex.value+delta,entry=history.value[index];
    if(entry&&applySelection(entry.path,entry.line,entry.anchor,false))historyIndex.value=index;
  }
  function closeResource(){++resourceGeneration;resourcePreview.value=null;resourceBusy.value=false;resourceError.value='';}
  async function previewResource(path:string){
    const item=resources.value.find(r=>r.path===path);
    if(!item||!root.value||locked.value||needsReload.value)return;
    closeResource();
    if(item.kind==='attachment'){resourceError.value='该附件类型不在内嵌预览白名单内，可在资源管理器中定位。';return;}
    if(!ports.native.readResource){resourceError.value='当前客户端未提供原生附件预览。';return;}
    const request=++resourceGeneration,scope=root.value;resourceBusy.value=true;
    try{
      const result=await ports.native.readResource(scope,path);
      if(request!==resourceGeneration||scope!==root.value)return;
      if(result.kind==='canvas'&&item.kind==='canvas')resourcePreview.value={path,kind:'canvas',canvas:parseVaultCanvas(result.content)};
      else if(result.kind==='image'&&item.kind==='image'&&/^data:image\/(png|jpeg|gif|webp|bmp);base64,[A-Za-z0-9+/=]+$/.test(result.content))resourcePreview.value={path,kind:'image',content:result.content};
      else throw Error('VAULT_RESOURCE_INVALID');
    }catch{if(request===resourceGeneration)resourceError.value='预览不可用：文件格式、权限、大小或 Canvas 结构校验失败。';}
    finally{if(request===resourceGeneration)resourceBusy.value=false;}
  }
  async function revealResource(path:string){
    if(!resources.value.some(r=>r.path===path)||!ports.shell.revealResource||!root.value||needsReload.value)return;
    try{await ports.shell.revealResource(root.value,path);}catch{resourceError.value='无法定位该附件。';}
  }
  function followResource(target:string){
    const candidates=resolveVaultResource(target,selected.value,resources.value.map(r=>r.path));
    if(candidates.length===1){void previewResource(candidates[0]);return;}
    resourceError.value=candidates.length?'附件名称存在歧义，请在附件列表选择准确路径。':'附件未找到或未纳入当前快照。';
  }
  async function prepareRename(newName:string){
    if(!canRename.value||!selected.value)return;
    renamePlan.value=null;renameReport.value='';notice.value='';busy.value=true;
    const scope=root.value,source=selected.value;
    try{
      const fresh=await ports.native.openVault(scope);
      if(!fresh.revision||fresh.truncated||fresh.skipped||fresh.root!==scope||
        fresh.notes.length!==notes.value.length||fresh.notes.some((note,i)=>note.path!==notes.value[i]?.path||note.text!==notes.value[i]?.text)){
        needsReload.value=true;notice.value='磁盘知识库已变化，请刷新后重新预览。';return;
      }
      const plan=planNoteRename(fresh.notes,source,newName.trim());
      if(plan.changes.length>128||plan.conflicts){notice.value='存在无法安全自动重写的链接歧义或超过 128 个修改文件；未执行改名。';return;}
      renamePlan.value={...plan,revision:fresh.revision};
    }catch(err){notice.value=String(err).includes('VAULT_RENAME_EXISTS')?'目标笔记已存在，禁止覆盖。':'无法生成重命名预览，请检查名称和知识库状态。';}
    finally{busy.value=false;}
  }
  function cancelRename(){if(!locked.value)renamePlan.value=null;}
  async function confirmRename(){
    const plan=renamePlan.value,scope=root.value;
    if(!plan||!canRename.value||!ports.native.renameNote)return;
    busy.value=true;renamePlan.value=null;let report='',target='';
    try{
      const receipt=await ports.native.renameNote(scope,plan.source,plan.newName,plan.revision,plan.changes.map(edit=>({path:edit.path,expected_text:edit.before,content:edit.after})));
      target=receipt.renamed?plan.destination:plan.source;
      report=receipt.renamed?(receipt.error?'笔记已改名；已更新 '+receipt.applied.length+' / '+plan.changes.length+' 个引用文件，'+(receipt.failed_path||'后续步骤')+' 未完成，请核对后处理。':'笔记已改名；已更新 '+receipt.applied.length+' 个引用文件。'):'改名未获确认，请核对文件。';
    }catch{report='重命名结果未确认，未自动重试。请核对实际文件及引用。';}
    finally{busy.value=false;needsReload.value=true;}
    path.value=scope;
    if(await open()){if(target&&notes.value.some(n=>n.path===target))select(target);}
    else report+=' 重新读取失败；保存已暂停，须刷新知识库。';
    renameReport.value=report;
  }
  async function pickDirectory() {
    if(!canReplace())return;
    error.value = "";
    try {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        defaultPath: path.value.trim() || undefined,
        title: "选择 Markdown / Obsidian 知识库目录",
      });
      if (typeof picked === "string") {
        path.value = picked;
        await open();
      }
    } catch {
      error.value = "无法打开目录选择器，请检查客户端权限。";
    }
  }
  function select(path:string,row=1){if(!locked.value)applySelection(path,row,'',true);}
  function follow(target:string){
    if(locked.value||!selected.value)return;
    const resourceMatches=resolveVaultResource(target,selected.value,resources.value.map(r=>r.path));
    if(resourceMatches.length){followResource(target);return;}
    const matches=resolveNote(target,selected.value,notes.value.map(n=>n.path));
    if(matches.length===1){
      let heading='';try{heading=decodeURIComponent(target.split('#')[1]||'');}catch{}
      applySelection(matches[0],1,heading,true);
    }else if(matches.length>1){choices.value=matches;error.value='';}
    else{choices.value=[];error.value='链接目标不存在、不是笔记或不在本 Vault 内。';}
  }
  return {
    path,
    root,
    notes,
    selected,
    query,
    line,
    anchor,
    busy,
    error,
    warning,
    choices,
    sourceMode,
    vaultCurrent,
    vaultResults,
    vaultEdges,
    vaultBacklinks,
    vaultOutgoing,vaultUnresolved,projection,openTabs,drafts,draft,dirtyCount,saving,syncing,locked,snapshotIncomplete,indexStatus,notice,canBack,canForward,
    beginEdit,setDraft,setDraftFor,discardDraft,saveDraft,closeTab,navigateHistory,syncIndex,
    resources,resourcesTruncated,needsReload,currentMetadata,allTags,canRename,renamePlan,renameReport,prepareRename,cancelRename,confirmRename,
    resourcePreview,resourceBusy,resourceError,previewResource,closeResource,revealResource,followResource,
    open,
    pickDirectory,
    select,
    follow,
    saveExisting,
  };
});
