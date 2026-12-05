<script setup lang="ts">
import { computed, inject, nextTick, ref, watch } from 'vue';
import { FolderOpen, RefreshCw, Network, PanelLeftClose, PanelLeftOpen, ChevronLeft, ChevronRight, FileText, X } from '@lucide/vue';
import { useVaultStore } from '../state/useVaultStore';
import { renderVaultMarkdown } from '../internal/markdown.mjs';
import { selectGraphSlice } from '../internal/vault.mjs';
import { VAULT_PORTS_KEY } from '../ports';
import VaultResourcePreview from './VaultResourcePreview.vue';
const ports = inject(VAULT_PORTS_KEY);
if (!ports) throw new Error('Vault host ports unavailable');
const vault=useVaultStore();
const workbenchCollapsed=computed(()=>ports.shell.isWorkbenchCollapsed());
const treeOpen=ref(true),graphOpen=ref(true),reader=ref<HTMLElement>(),editor=ref<HTMLTextAreaElement>();
const collapsed=ref(new Set<string>());
const treeTag=ref('');
const folderGroups=computed(()=>{
  const groups=new Map<string,typeof vault.vaultResults>();
  for(const note of vault.vaultResults){
    if(treeTag.value&&!vault.projection.metadata.get(note.path)?.tags.includes(treeTag.value))continue;
    const folder=note.path.split('/').slice(0,-1).join('/')||'/',items=groups.get(folder)||[];
    items.push(note);groups.set(folder,items);
  }return groups;
});
const folders=computed(()=>[...folderGroups.value.keys()].sort());
const group=(folder:string)=>folderGroups.value.get(folder)||[];
const editorKind=ref<'monaco'|'plain'>(ports.shell.editor?'monaco':'plain');
const editorReady=ref(false);
const editorComponent=ports.shell.editor;
const renameOpen=ref(false),renameName=ref('');
const resourceFilter=ref(''),resourceKind=ref<'all'|'image'|'canvas'|'attachment'>('all');
const resourceList=computed(()=>vault.resources.filter(r=>(resourceKind.value==='all'||r.kind===resourceKind.value)&&r.path.toLocaleLowerCase().includes(resourceFilter.value.trim().toLocaleLowerCase())));
function startRename(){if(!vault.canRename)return;vault.cancelRename();renameName.value=vault.selected.split('/').pop()||'';renameOpen.value=true;}
watch(()=>vault.root,()=>{treeTag.value='';resourceFilter.value='';renameOpen.value=false;});
function toggleFolder(folder:string){const next=new Set(collapsed.value);next.has(folder)?next.delete(folder):next.add(folder);collapsed.value=next;}
const mode=ref<'reading'|'source'|'split'>('reading');
watch(()=>vault.sourceMode,value=>{mode.value=value?'source':'reading';},{flush:'sync'});
function setMode(value:'reading'|'source'|'split'){vault.sourceMode=value==='source';mode.value=value;if(value==='split')vault.beginEdit();}
watch(()=>vault.selected,()=>{if(mode.value==='split'&&!vault.draft)mode.value='reading';});
watch(()=>vault.draft,value=>{if(!value&&mode.value==='split')mode.value='reading';});
const renameReviewPath=ref('');watch(()=>vault.renamePlan,plan=>{renameReviewPath.value=plan?.changes[0]?.path||'';});
const renameReview=computed(()=>vault.renamePlan?.changes.find(change=>change.path===renameReviewPath.value));
const html=computed(()=>renderVaultMarkdown(vault.draft?.text??vault.vaultCurrent?.text??''));
const outline=computed(()=>vault.currentMetadata?.headings||[]);
const scope=ref<'local'|'all'>('local'),depth=ref(1),graphQuery=ref(''),isolated=ref(true),zoom=ref(1),graphTag=ref(''),graphFolder=ref(''),graphCap=ref(120),labelsVisible=ref(true);
const graphFolders=computed(()=>[...new Set(vault.notes.map(n=>n.path.split('/').slice(0,-1).join('/')).filter(Boolean))].sort());
const graph=computed(()=>selectGraphSlice(vault.notes.map(n=>n.path),vault.projection,{center:vault.selected,depth:depth.value,scope:scope.value,query:graphQuery.value,tag:graphTag.value,folder:graphFolder.value,includeIsolated:isolated.value,cap:scope.value==='local'?Math.min(120,graphCap.value):graphCap.value,edgeCap:720}));
const graphNodes=computed(()=>graph.value.nodes),graphEdges=computed(()=>graph.value.edges);
const points=computed(()=>new Map(ports.graphLayout.layoutGraph(graphNodes.value,graphEdges.value,scope.value==='local'?vault.selected:undefined).map(p=>[p.id,p])));
const bounds=computed(()=>{const pts=[...points.value.values()];if(!pts.length)return {x:0,y:0,w:800,h:600};const minX=Math.min(...pts.map(p=>p.x))-65,minY=Math.min(...pts.map(p=>p.y))-65,maxX=Math.max(...pts.map(p=>p.x))+65,maxY=Math.max(...pts.map(p=>p.y))+65;return {x:minX,y:minY,w:Math.max(200,maxX-minX),h:Math.max(200,maxY-minY)};});
const pan=ref({x:0,y:0});
const viewBox=computed(()=>{const b=bounds.value,w=b.w/zoom.value,h=b.h/zoom.value;return [b.x+(b.w-w)/2+pan.value.x,b.y+(b.h-h)/2+pan.value.y,w,h].join(' ');});
function fit(){zoom.value=1;pan.value={x:0,y:0};}
watch([scope,graphTag,graphFolder,graphCap,()=>vault.root,()=>vault.selected],fit);
function zoomBy(delta:number){zoom.value=Math.max(.5,Math.min(4,zoom.value+delta));}
let drag:{x:number;y:number;panX:number;panY:number}|null=null;
function down(e:PointerEvent){if((e.target as Element).closest('g[role="button"]'))return;drag={x:e.clientX,y:e.clientY,panX:pan.value.x,panY:pan.value.y};(e.currentTarget as SVGElement).setPointerCapture(e.pointerId);}
function move(e:PointerEvent){if(!drag)return;const rect=(e.currentTarget as SVGElement).getBoundingClientRect();const factor=Math.max(bounds.value.w/Math.max(1,rect.width),bounds.value.h/Math.max(1,rect.height))/zoom.value;pan.value={x:drag.panX-(e.clientX-drag.x)*factor,y:drag.panY-(e.clientY-drag.y)*factor};}
function link(e:MouseEvent){const a=(e.target as HTMLElement).closest('a');if(!a)return;e.preventDefault();const href=a.getAttribute('href')||'';if(/^https?:\/\//i.test(href)){if(ports.shell.openExternal)void ports.shell.openExternal(href).catch(()=>{vault.notice='无法打开外部链接。';});return;}if(a.dataset.vaultResource)vault.followResource(href);else vault.follow(href);}
function chooseNote(path:string,line=1){vault.closeResource();vault.select(path,line);}
function openCanvasFile(path:string){if(vault.notes.some(n=>n.path===path))chooseNote(path);else if(vault.resources.some(r=>r.path===path))void vault.previewResource(path);else vault.resourceError='画布文件节点不在当前知识库快照中。';}
function openSource(path:string,line:number){vault.select(path,line);setMode('source');}
function locate(){if(!vault.selected)return;vault.query='';treeTag.value='';const folder=vault.selected.split('/').slice(0,-1).join('/')||'/';const next=new Set(collapsed.value);next.delete(folder);collapsed.value=next;treeOpen.value=true;void nextTick(()=>{const rows=document.querySelectorAll<HTMLElement>('.vault-panel .note-row');Array.from(rows).find(row=>row.dataset.path===vault.selected)?.scrollIntoView({block:'nearest'});});}
const request=computed(()=>ports.shell.requestedDirectory?.()||null);
async function acceptRequest(){const item=request.value;if(!item||vault.locked||vault.dirtyCount)return;vault.path=item.root;if(await vault.open())ports.shell.finishDirectoryRequest?.(item.id);}
function cancelRequest(){if(request.value)ports.shell.finishDirectoryRequest?.(request.value.id);}
function keys(e:KeyboardEvent){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&vault.draft){e.preventDefault();void vault.saveDraft();}}
watch(()=>[vault.selected,vault.line,vault.anchor,vault.sourceMode],async()=>{await nextTick();if(vault.sourceMode)reader.value?.querySelector('[data-line="'+vault.line+'"]')?.scrollIntoView({block:'center'});else if(vault.anchor){const headings=Array.from(reader.value?.querySelectorAll('h1,h2,h3,h4,h5,h6')||[]);headings.find(h=>h.textContent?.trim().toLowerCase()===vault.anchor.toLowerCase())?.scrollIntoView({block:'start'});}else if(reader.value)reader.value.scrollTop=0;});
const inspector=ref<'links'|'outline'|'problems'|'properties'|'resources'>('links');
</script>
<template>
<div class="vault-panel" :class="{'workbench-collapsed':workbenchCollapsed}" @keydown="keys">
  <header class="vault-toolbar">
    <button :title="treeOpen?'收起文件树':'展开文件树'" @click="treeOpen=!treeOpen"><PanelLeftClose v-if="treeOpen" :size="17"/><PanelLeftOpen v-else :size="17"/></button>
    <strong class="workspace-title">知识库</strong>
    <input v-model="vault.path" :disabled="vault.locked" aria-label="Vault 目录" placeholder="Markdown / Obsidian 知识库目录" @keydown.enter="vault.open()"/>
    <button :disabled="vault.locked" title="选择 Vault 目录" @click="vault.pickDirectory()"><FolderOpen :size="17"/></button>
    <button :disabled="vault.locked||!vault.path.trim()" title="打开 Vault" @click="vault.open()">打开</button>
    <button :disabled="vault.locked||!vault.root" title="刷新 Vault" @click="vault.path=vault.root;vault.open()"><RefreshCw :size="16"/></button>
    <button title="局部知识图谱" :aria-pressed="graphOpen" @click="graphOpen=!graphOpen"><Network :size="17"/></button>
  </header>
  <section v-if="request" class="status request" aria-label="打开知识库请求"><b>从资源管理器打开：</b><span>{{request.root}}</span><button :disabled="vault.locked||!!vault.dirtyCount" @click="acceptRequest">确认打开</button><button :disabled="vault.locked" @click="cancelRequest">取消</button><small v-if="vault.dirtyCount">请先处理未保存编辑。</small></section>
  <p v-if="vault.busy||vault.syncing||vault.saving" class="status" role="status">{{vault.busy?'正在读取 Vault…':vault.saving?'正在保存…':'正在同步知识索引…'}}</p>
  <p v-if="vault.renameReport" class="status" role="status">{{vault.renameReport}}</p><p v-if="vault.needsReload" class="status danger">文件快照待刷新，已暂停写入。</p>
  <p v-if="vault.error" role="alert" class="status danger">{{vault.error}}</p><p v-if="vault.warning" role="status" class="status">{{vault.warning}}</p>
  <div v-if="vault.choices.length" class="status choices"><b>同名笔记，请选择确切路径：</b><button v-for="path in vault.choices" :key="path" @click="chooseNote(path)">{{path}}</button></div>
  <div class="vault-body">
    <aside v-if="treeOpen" class="vault-tree">
      <header class="tool-title"><b>Project · 笔记</b><button title="定位当前笔记" @click="locate">⌖</button></header>
      <input v-model="vault.query" aria-label="搜索笔记" placeholder="搜索笔记与正文"/>
      <select v-model="treeTag" aria-label="按标签筛选笔记" class="tree-tag"><option value="">全部标签</option><option v-for="tag in vault.allTags" :key="tag" :value="tag">#{{tag}}</option></select>
      <div class="tree-actions"><button @click="collapsed=new Set()">全部展开</button><button @click="collapsed=new Set(folders)">全部折叠</button></div>
      <div class="tree-scroll"><template v-for="folder in folders" :key="folder">
        <button class="folder" :aria-expanded="!collapsed.has(folder)" @click="toggleFolder(folder)">{{collapsed.has(folder)?'▸':'▾'}} {{folder}}</button>
        <div v-if="!collapsed.has(folder)"><button v-for="note in group(folder)" :key="note.path" :data-path="note.path" class="note-row" :class="{selected:vault.selected===note.path}" :title="note.path" @click="chooseNote(note.path,note.line)"><FileText :size="13"/><span>{{note.path.split('/').pop()}}<small v-if="vault.query">L{{note.line}} {{note.snippet}}</small></span><i v-if="vault.drafts.has(note.path)">●</i></button></div>
      </template><p v-if="!vault.vaultResults.length">{{vault.root?'没有匹配笔记':'请选择知识库目录'}}</p><small v-if="vault.query&&vault.vaultResults.length===100">最多显示 100 项</small></div>
    </aside>
    <main class="vault-document">
      <nav class="note-tabs" aria-label="已打开笔记"><span v-for="path in vault.openTabs" :key="path" class="note-tab" :class="{selected:path===vault.selected}"><button :title="path" :aria-pressed="path===vault.selected" @click="chooseNote(path)"><FileText :size="13"/>{{path.split('/').pop()}}<i v-if="vault.drafts.has(path)"> ●</i></button><button :aria-label="'关闭 '+path" @click="vault.closeTab(path)"><X :size="13"/></button></span></nav>
      <div class="document-bar"><button title="后退" :disabled="!vault.canBack||vault.locked" @click="vault.navigateHistory(-1)"><ChevronLeft :size="16"/></button><button title="前进" :disabled="!vault.canForward||vault.locked" @click="vault.navigateHistory(1)"><ChevronRight :size="16"/></button><span class="breadcrumb" :title="vault.selected">{{vault.selected||'选择笔记'}}</span></div>
      <div class="document-bar view-modes"><button :aria-pressed="mode==='reading'" @click="setMode('reading')">阅读</button><button :aria-pressed="mode==='source'" @click="setMode('source')">原文</button><button :disabled="!vault.vaultCurrent||vault.locked" :aria-pressed="mode==='split'" @click="setMode('split')">编辑 / 预览</button><button v-if="vault.vaultCurrent&&!vault.draft" :disabled="vault.locked" @click="vault.beginEdit();setMode('split')">编辑</button><button v-if="vault.draft" :disabled="vault.locked||vault.needsReload||vault.draft.text===vault.draft.base" @click="vault.saveDraft()">保存</button><button v-if="vault.draft" :disabled="vault.locked" @click="vault.discardDraft();setMode('reading')">放弃修改</button><button :disabled="!vault.canRename||!vault.selected" title="重命名笔记并维护链接" @click="startRename">重命名…</button><button v-if="mode==='split'&&vault.draft&&editorComponent" @click="editorKind=editorKind==='monaco'?'plain':'monaco'">{{editorKind==='monaco'?'轻量编辑':'Monaco'}}</button></div>
      <p v-if="vault.notice" class="status" role="status">{{vault.notice}}</p>
      <section v-if="renameOpen" class="rename-box" aria-label="重命名影响预览">
        <b>重命名笔记及关联引用</b><div class="rename-actions"><input v-model="renameName" :disabled="vault.locked" aria-label="笔记新名称" placeholder="新名称.md" @input="vault.cancelRename()"/><button :disabled="!vault.canRename" @click="vault.prepareRename(renameName)">预览影响</button><button :disabled="vault.locked" @click="vault.cancelRename();renameOpen=false">取消</button></div>
        <template v-if="vault.renamePlan"><p>{{vault.renamePlan.source}} → {{vault.renamePlan.destination}}</p><small>将修改 {{vault.renamePlan.changes.length}} 个引用文件；保留别名及标题锚点。非跨文件原子事务，冲突时停止。</small>
          <select v-if="vault.renamePlan.changes.length" v-model="renameReviewPath" aria-label="选择引用文件差异"><option v-for="change in vault.renamePlan.changes" :key="change.path" :value="change.path">{{change.originalPath}} · {{change.count}} 处</option></select><div v-if="renameReview" class="rename-diff"><pre>{{renameReview.before}}</pre><pre>{{renameReview.after}}</pre></div>
          <button class="primary" :disabled="!vault.canRename" @click="vault.confirmRename();renameOpen=false">确认改名并维护链接</button>
        </template>
      </section>
      <VaultResourcePreview v-if="vault.resourcePreview" :preview="vault.resourcePreview" @close="vault.closeResource()" @file="openCanvasFile"/>
      <p v-if="vault.resourceBusy||vault.resourceError" class="status" role="status">{{vault.resourceBusy?'正在读取附件…':vault.resourceError}}</p>
      <div v-show="!vault.resourcePreview" class="editor-split" :class="{split:mode==='split'&&!!vault.draft}">
        <div v-if="mode==='split'&&vault.draft&&editorKind==='monaco'&&editorComponent" class="monaco-pane"><component :is="editorComponent" :key="vault.root" :path="vault.selected" :scope="vault.root" :open-paths="[...vault.drafts.keys()]" :model-value="vault.draft.text" :read-only="vault.locked||vault.needsReload" @edit="vault.setDraftFor($event.path,$event.scope,$event.content)" @save="vault.saveDraft()" @ready="editorReady=$event"/><small v-if="!editorReady">Monaco 正在加载；如不可用可切换轻量编辑。</small></div>
        <textarea v-else-if="mode==='split'&&vault.draft" ref="editor" :value="vault.draft.text" :disabled="vault.locked||vault.needsReload" class="vault-editor" :maxlength="512*1024" spellcheck="false" aria-label="Markdown 笔记编辑器" @input="vault.setDraft(($event.target as HTMLTextAreaElement).value)"/>
        <article ref="reader" class="vault-reader" @click="link">
          <p v-if="!vault.vaultCurrent" class="muted">选择一个 Markdown 笔记开始阅读。</p>
          <pre v-else-if="mode==='source'"><span v-for="(text,i) in (vault.vaultCurrent?.text||'').split('\n')" :key="i" :data-line="i+1" :class="{hit:i+1===vault.line}"><i>{{i+1}}</i>{{text||' '}}&#10;</span></pre>
          <div v-else class="markdown" v-html="html"></div>
        </article>
      </div>
    </main>
    <aside v-if="graphOpen" class="vault-graph">
      <header class="tool-title"><b>Graph · 知识图谱</b><button :aria-pressed="scope==='local'" @click="scope='local'">局部</button><button :aria-pressed="scope==='all'" @click="scope='all'">全库</button></header>
      <div class="graph-controls"><input v-model="graphQuery" placeholder="过滤图谱节点" aria-label="过滤图谱节点"/><select v-model="graphTag" aria-label="图谱标签"><option value="">所有标签</option><option v-for="tag in vault.allTags" :key="tag" :value="tag">#{{tag}}</option></select><select v-model="graphFolder" aria-label="图谱目录"><option value="">所有目录</option><option v-for="folder in graphFolders" :key="folder" :value="folder">{{folder}}</option></select><label v-if="scope==='local'">深度 <select v-model.number="depth"><option :value="1">1</option><option :value="2">2</option><option :value="3">3</option></select></label><label><input v-model="isolated" type="checkbox"/>孤立笔记</label><label><input v-model="labelsVisible" type="checkbox"/>标签文字</label><select v-model.number="graphCap" aria-label="图谱节点上限"><option :value="60">60</option><option :value="120">120</option><option :value="240">240</option></select><button @click="zoomBy(-.25)" title="缩小图谱">−</button><button @click="zoomBy(.25)" title="放大图谱">+</button><button @click="fit">适应</button></div>
      <svg v-if="graphNodes.length" :viewBox="viewBox" class="graph-canvas" aria-label="笔记关系图" @pointerdown="down" @pointermove="move" @pointerup="drag=null" @pointercancel="drag=null" @wheel.prevent="zoomBy($event.deltaY<0?.25:-.25)">
        <defs><marker id="vault-arrow" markerWidth="6" markerHeight="6" refX="15" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="currentColor"/></marker></defs>
        <line v-for="e in graphEdges" :key="e.from+'|'+e.to" :x1="points.get(e.from)?.x" :y1="points.get(e.from)?.y" :x2="points.get(e.to)?.x" :y2="points.get(e.to)?.y" :class="{related:e.from===vault.selected||e.to===vault.selected}" marker-end="url(#vault-arrow)"/>
        <g v-for="n in graphNodes" :key="n.id" :transform="'translate('+points.get(n.id)?.x+','+points.get(n.id)?.y+')'" tabindex="0" role="button" :aria-label="n.label" :aria-pressed="n.id===vault.selected" @click="chooseNote(n.id)" @keydown.enter="chooseNote(n.id)" @keydown.space.prevent="chooseNote(n.id)"><circle r="13" :class="{current:n.id===vault.selected,orphan:!vault.projection.degree.has(n.id)}"/><text v-if="labelsVisible&&(graphNodes.length<=60||zoom>1.5||n.id===vault.selected)" y="29" text-anchor="middle">{{n.label.slice(0,22)}}</text><title>{{n.id}}</title></g>
      </svg>
      <p v-else class="muted">没有可显示节点。</p><small class="graph-caption">{{graphNodes.length}} / {{graph.totalNodes}} 节点 · {{graphEdges.length}} / {{graph.totalEdges}} 关系<span v-if="graph.truncated"> · 已限制范围</span></small>
      <div class="inspector-tabs"><button :aria-pressed="inspector==='links'" @click="inspector='links'">双向链接</button><button :aria-pressed="inspector==='outline'" @click="inspector='outline'">大纲</button><button :aria-pressed="inspector==='problems'" @click="inspector='problems'">未解析 ({{vault.vaultUnresolved.length}})</button><button :aria-pressed="inspector==='properties'" @click="inspector='properties'">属性</button><button :aria-pressed="inspector==='resources'" @click="inspector='resources'">附件 / Canvas</button></div>
      <div class="inspector-scroll">
        <template v-if="inspector==='links'"><h4>反向链接 · {{vault.vaultBacklinks.length}}</h4><p v-if="!vault.vaultBacklinks.length" class="muted">暂无已索引入站链接</p><button v-for="e in (vault.projection.incoming.get(vault.selected)||[])" :key="e.from" class="relation" @click="openSource(e.from,e.line)">{{e.from}} <small>L{{e.line}}</small></button><h4>出站链接 · {{vault.vaultOutgoing.length}}</h4><button v-for="e in vault.vaultOutgoing" :key="e.to" class="relation" @click="chooseNote(e.to)">{{e.to}}</button></template>
        <template v-else-if="inspector==='outline'"><button v-for="heading in outline" :key="heading.line" class="relation" :style="{paddingLeft:(heading.level-1)*8+6+'px'}" @click="openSource(vault.selected,heading.line)">{{heading.title}}</button><p v-if="!outline.length" class="muted">暂无标题</p></template>
        <template v-else-if="inspector==='properties'">
          <h4>标签</h4><div class="tag-list"><button v-for="tag in vault.currentMetadata?.tags||[]" :key="tag" @click="treeTag=tag;treeOpen=true">#{{tag}}</button></div>
          <h4>别名</h4><p class="muted">{{vault.currentMetadata?.aliases.join(' · ')||'无'}}</p>
          <h4>Frontmatter 属性（只读）</h4><dl class="property-list"><template v-for="(property,i) in vault.currentMetadata?.properties||[]" :key="i"><dt>{{property.key}}</dt><dd>{{property.value||'—'}}</dd></template></dl><small>编辑属性请修改 Markdown 原文。复杂 YAML 不做自动转换。</small>
        </template>
        <template v-else-if="inspector==='resources'">
          <h4>当前笔记引用的附件</h4><button v-for="item in vault.currentMetadata?.attachments||[]" :key="item.target" class="relation" @click="vault.followResource(item.target)">{{item.target}} · L{{item.line}}</button>
          <h4>知识库附件 · {{vault.resources.length}}</h4><input v-model="resourceFilter" placeholder="搜索附件" aria-label="搜索附件"/><select v-model="resourceKind" aria-label="附件类型"><option value="all">全部</option><option value="image">图片</option><option value="canvas">Canvas</option><option value="attachment">其他附件</option></select>
          <div v-for="item in resourceList.slice(0,100)" :key="item.path" class="asset-row"><button class="relation" :disabled="item.kind==='attachment'" @click="vault.previewResource(item.path)">{{item.path}} <small>{{item.kind}} · {{Math.ceil(item.size/1024)}} KiB</small></button><button title="在资源管理器定位" @click="vault.revealResource(item.path)">定位</button></div><small v-if="resourceList.length>100||vault.resourcesTruncated">结果有上限，请缩小搜索范围。</small>
        </template>
        <template v-else><div v-for="item in vault.vaultUnresolved" :key="item.target" class="problem"><b>{{item.reason==='ambiguous'?'同名歧义':'目标未找到'}}</b><button class="relation" @click="openSource(vault.selected,item.line)">{{item.target}} · L{{item.line}}</button><button v-for="path in item.matches" :key="path" class="relation" @click="chooseNote(path)">{{path}}</button><small v-if="item.matchCount>item.matches.length">仅列前 20 个候选</small></div><p v-if="!vault.vaultUnresolved.length" class="muted">当前笔记无已发现的未解析链接</p></template>
      </div>
    </aside>
  </div>
  <footer class="vault-status"><span>{{vault.notes.length}} 笔记 · {{vault.vaultEdges.length}} 关系 · {{vault.projection.unresolvedCount}} 未解析 · {{vault.dirtyCount}} 未保存 · {{vault.resources.length}} 附件</span><span>{{vault.indexStatus}}</span><button :disabled="!vault.root||vault.locked||vault.snapshotIncomplete||vault.needsReload" @click="vault.syncIndex()">同步全局图谱</button></footer>
</div>
</template>
<style scoped>
.vault-panel{--vbg:var(--ui-surface,#fff);--vfg:var(--ui-text,#26343e);--vmuted:var(--ui-text-muted,#64748b);--vline:var(--chrome-border,#dce2e5);--vsoft:var(--chrome-address,#f5f7fa);--vactive:var(--ui-hover-bg,#e6efff);height:100%;min-height:0;min-width:0;display:flex;flex-direction:column;background:var(--vbg);color:var(--vfg);font-size:13px}
button,input,select,textarea{font:inherit;color:inherit}button{display:inline-flex;align-items:center;justify-content:center;gap:4px;border:1px solid transparent;background:transparent;border-radius:5px;padding:5px 7px;cursor:pointer}button:hover,button[aria-pressed=true],.selected{background:var(--vactive)}button:disabled{opacity:.45;cursor:default}button:focus-visible,input:focus-visible,textarea:focus-visible,g:focus-visible{outline:2px solid #608ef0;outline-offset:1px}input,select{background:var(--vbg);border:1px solid var(--vline);border-radius:5px;padding:5px;min-width:0}.vault-toolbar,.document-bar,.tool-title,.vault-status{display:flex;align-items:center;gap:5px;padding:6px 9px;border-bottom:1px solid var(--vline);flex-wrap:wrap}.vault-toolbar input{flex:1;min-width:120px}.workspace-title{font-size:14px}.status{margin:0;padding:7px 10px;border-bottom:1px solid var(--vline);overflow-wrap:anywhere;font-size:12px}.danger{color:var(--ui-danger,#b42318)}.request,.choices{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.vault-body{display:flex;flex:1;min-height:0;min-width:0}.vault-tree{display:flex;flex-direction:column;width:220px;max-width:26%;flex:none;border-right:1px solid var(--vline);min-height:0;background:var(--vsoft)}.vault-tree>input{margin:7px}.tree-actions{display:flex;padding:0 5px}.tree-scroll{overflow:auto;flex:1;padding:5px}.folder,.note-row,.relation{width:100%;justify-content:flex-start;text-align:left;overflow-wrap:anywhere}.folder{font-weight:600;margin-top:3px}.note-row{padding-left:16px;align-items:flex-start}.note-row span{flex:1;min-width:0}.note-row small{display:block;color:var(--vmuted);font-size:11px;max-height:32px;overflow:hidden}.note-row i,.note-tab i{color:#e5a23b;font-style:normal}.vault-document{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}.note-tabs{display:flex;overflow:auto;flex:none;background:var(--vsoft);border-bottom:1px solid var(--vline);min-height:32px}.note-tab{display:flex;align-items:center;flex:none;border-right:1px solid var(--vline);border-bottom:2px solid transparent}.note-tab.selected{border-bottom-color:#608ef0}.note-tab button{white-space:nowrap}.note-tab button:last-child{padding:3px}.breadcrumb{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--vmuted)}.editor-split{display:flex;flex:1;min-height:0;min-width:0}.vault-editor,.vault-reader{flex:1;min-width:0;overflow:auto;padding:16px;box-sizing:border-box}.vault-editor{border:0;border-right:1px solid var(--vline);resize:none;background:var(--vbg);font-family:monospace;line-height:1.6}.vault-reader{line-height:1.7;overflow-wrap:anywhere}.vault-reader pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}.vault-reader pre span{display:block}.vault-reader pre i{color:var(--vmuted);display:inline-block;width:36px;font-style:normal}.vault-reader .hit{background:var(--vactive)}.markdown :deep(pre){padding:12px;background:var(--vsoft);border-radius:6px;overflow:auto}.markdown :deep(a){color:#578df1}.markdown :deep(blockquote){border-left:3px solid var(--vline);padding-left:12px;margin-left:0}.vault-graph{width:320px;max-width:36%;display:flex;flex-direction:column;min-height:0;min-width:0;border-left:1px solid var(--vline);background:var(--vsoft)}.tool-title b{flex:1}.graph-controls{display:flex;align-items:center;gap:4px;flex-wrap:wrap;padding:6px}.graph-controls>input{width:100%}.graph-controls label{display:flex;align-items:center;gap:4px;font-size:11px}.graph-canvas{width:100%;height:245px;flex:none;background:var(--vbg);touch-action:none;cursor:grab;color:#8496b1}.graph-canvas line{stroke:currentColor;stroke-width:1.4;opacity:.6}.graph-canvas line.related{stroke:#608ef0;opacity:1;stroke-width:2}.graph-canvas g{cursor:pointer}.graph-canvas circle{fill:#8298b8;stroke:var(--vbg);stroke-width:2}.graph-canvas circle.current{fill:#4279d5;stroke:#96b8ff;stroke-width:4}.graph-canvas circle.orphan:not(.current){fill:#a6a6a6}.graph-canvas text{fill:var(--vfg);font-size:12px}.graph-caption{padding:5px;color:var(--vmuted)}.inspector-tabs{display:flex;flex-wrap:wrap;gap:2px;border-block:1px solid var(--vline);padding:3px}.inspector-scroll{flex:1;overflow:auto;padding:7px}.inspector-scroll h4{font-size:12px;margin:6px 0}.relation{font-size:12px}.relation small,.muted{color:var(--vmuted);font-size:12px}.problem{border-bottom:1px solid var(--vline);padding:5px}.vault-status{border-bottom:0;border-top:1px solid var(--vline);font-size:11px;color:var(--vmuted)}.vault-status span:nth-child(2){flex:1}.workbench-collapsed .vault-tree,.workbench-collapsed .vault-graph{display:none}@media(max-width:1000px){.vault-tree{width:170px}.vault-graph{width:260px}.graph-canvas{height:190px}.editor-split.split{flex-direction:column}.vault-editor{border-right:0;border-bottom:1px solid var(--vline)}}@media(max-width:650px){.vault-body{flex-wrap:wrap;overflow:auto}.vault-tree{width:100%;max-width:none;max-height:160px;border-bottom:1px solid var(--vline)}.vault-document{min-width:100%;min-height:320px}.vault-graph{width:100%;max-width:none;min-height:360px}}
.tree-tag{margin:0 7px 6px}.rename-box{padding:8px;border-bottom:1px solid var(--vline);max-height:44%;overflow:auto;flex:none}.rename-actions,.tag-list,.asset-row{display:flex;gap:5px;align-items:center;flex-wrap:wrap}.rename-actions input{flex:1}.rename-box details{margin:5px 0}.rename-diff{display:grid;grid-template-columns:1fr 1fr;gap:6px}.rename-diff pre{max-height:150px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--vsoft);padding:6px;font-size:11px}.primary{background:#4279d5;color:white}.property-list{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:5px;font-size:12px}.property-list dt{color:var(--vmuted)}.property-list dd{margin:0;overflow-wrap:anywhere}.asset-row{flex-wrap:nowrap}.asset-row .relation{flex:1;min-width:0}.tag-list button{background:var(--vactive)}.monaco-pane{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;border-right:1px solid var(--vline)}.monaco-pane>div{flex:1;min-height:0}.monaco-pane small{padding:4px;color:var(--vmuted)}.graph-controls select{max-width:100%}.inspector-scroll>input,.inspector-scroll>select{width:100%;margin:3px 0}
</style>
