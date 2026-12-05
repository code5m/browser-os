// Real Vue and Monaco; native/provider transport deliberately simulated with confined fixture files.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.CODING_UI_URL||'http://127.0.0.1:1433';
(async()=>{
 const transformed=await(await fetch(base+'/src/capabilities/agent/ui/CodingWorkbench.vue')).text();
 const vue=transformed.match(/from ["']([^"']+\/vue\.js\?[^"']+)["']/)?.[1];assert.ok(vue);
 const browser=await chromium.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:1600,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  const html=`<style>html,body,#app{height:100%;margin:0}</style><div id="app"></div><script type="module">
  import {createApp,h,ref} from '${vue}';import Workbench from '/src/capabilities/agent/ui/CodingWorkbench.vue';import {bridge} from '/src/bridge.ts';
  window.__TAURI_INTERNALS__={transformCallback:()=>1};
  const files={'main.ts':'const original = 1;','other.ts':'const other = 2;'},calls=[];let session={session_id:'fixture-session',root:'/fixture',messages:[],changes:[],tool_events:[]};
  bridge.aiService=async()=>({profiles:[{id:'fixture',name:'Fixture',model:'fixture-model',kind:'chat'}],bindings:{default:'fixture'}});
  // Match Tauri's JSON request boundary; incoming Vue proxies are not structured-cloneable.
  bridge.codingService=async request=>{request=JSON.parse(JSON.stringify(request));calls.push(request);if(request.action==='tree')return {entries:Object.keys(files).map(path=>({path,name:path,kind:'file'})),truncated:true};if(request.action==='session')return structuredClone(session);if(request.action==='read')return {path:request.path,content:files[request.path],hash:'hash:'+files[request.path]};if(request.action==='propose'){if(request.expected_hash!=='hash:'+files[request.path])throw Error('fixture stale source');session.changes=[{path:request.path,content:request.content,expected_hash:request.expected_hash}];return structuredClone(session);}if(request.action==='apply'){for(const change of session.changes)files[change.path]=change.content;session.changes=[];return structuredClone(session);}if(request.action==='chat'){session.messages.push({role:'user',content:request.message},{role:'assistant',content:'Review the proposed change'});session.changes=[{path:'main.ts',content:'const agent = 3;',expected_hash:'hash:'+files['main.ts']}];return structuredClone(session);}if(request.action==='discard'){session.changes=[];return structuredClone(session);}if(request.action==='skills_list')return {skills:[{path:'/fixture/skill/SKILL.md',name:'fixture-skill'}]};if(request.action==='skill_read')return {text:'Fixture skill instructions'};return {};};
  const show=ref(true);window.fixture={files,calls,bridge,show};createApp({render:()=>show.value?h(Workbench):h('div','other view')}).mount('#app');</script>`;
  await page.route('**/__coding_test',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto(base+'/__coding_test');
  const composer=page.getByRole('form',{name:'项目 AI 对话输入框'});
  assert.equal(await composer.getByLabel('模型',{exact:true}).count(),1);
  assert.equal(await composer.getByLabel('智能体模式',{exact:true}).count(),1);
  for(const mode of ['ask','review','debug','plan','build']) await composer.getByLabel('智能体模式',{exact:true}).selectOption(mode);
  await composer.getByLabel('智能体模式',{exact:true}).selectOption('plan');
  await page.getByLabel('模型',{exact:true}).selectOption('fixture');
  await page.evaluate(()=>{window.fixture.bridge.aiService=async()=>({profiles:[{id:'fixture',name:'Fixture',model:'fixture-model',kind:'chat'},{id:'new-model',name:'New',model:'new-model',kind:'chat'}],bindings:{default:'new-model'}})});
  await page.getByRole('button',{name:'刷新模型',exact:true}).click();
  await page.getByText('模型列表已刷新；当前选择：Fixture',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('模型',{exact:true}).inputValue(),'fixture','refresh should preserve a still available user selection');
  await page.getByLabel('模型',{exact:true}).selectOption('new-model');
  await composer.getByLabel('智能体指令',{exact:true}).fill('保留我的草稿');
  await page.evaluate(()=>{window.fixture.bridge.aiService=async()=>({profiles:[{id:'fixture',name:'Fixture',model:'fixture-model',kind:'chat'}],bindings:{default:'fixture'}})});
  await page.getByRole('button',{name:'刷新模型',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('select[aria-label="模型"]').value==='');
  assert.equal(await composer.getByLabel('智能体指令',{exact:true}).inputValue(),'保留我的草稿');
  assert.equal(await composer.getByRole('button',{name:'发送 ↑',exact:true}).isDisabled(),true);
  await page.getByLabel('模型',{exact:true}).selectOption('fixture');
  await composer.getByLabel('智能体指令',{exact:true}).fill('');
  await page.evaluate(()=>{window.fixture.bridge.aiService=async()=>{throw Error('secret-value')}});
  await page.getByRole('button',{name:'刷新模型',exact:true}).click();
  await page.getByText('模型列表刷新失败，请检查 AI 配置后重试。',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('模型',{exact:true}).inputValue(),'fixture','a failed refresh must retain the prior valid selection');
  assert.equal(await page.getByText('secret-value',{exact:false}).count(),0,'refresh errors must not expose backend details');
  await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.getByText('项目根目录未完整显示；可从第一页分页查看，超出扫描上限的内容仍须另行检查。',{exact:true}).waitFor();
  const beforeReference=await page.evaluate(()=>window.fixture.calls.length);
  await composer.getByRole('button',{name:'@ 资源',exact:true}).click();
  await composer.getByLabel('筛选项目资源').fill('main.ts');
  await composer.getByRole('button',{name:'文件 · main.ts',exact:true}).click();
  await composer.getByText('@文件 main.ts',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.calls.length),beforeReference,'path reference must not read or send');
  await composer.getByRole('button',{name:'移除上下文 @文件 main.ts',exact:true}).click();
  await composer.getByRole('button',{name:'/ 指令',exact:true}).click();
  await composer.getByRole('button',{name:/^\/review ·/}).click();
  assert.equal(await composer.getByLabel('智能体模式',{exact:true}).inputValue(),'review');
  assert.ok(await composer.getByLabel('智能体指令').inputValue());
  await composer.getByLabel('智能体指令').fill('');
  await composer.getByLabel('智能体模式').selectOption('plan');
  await page.getByRole('button',{name:'专注聊天',exact:true}).click();
  assert.equal(await page.locator('.editor-column').isVisible(),false);
  await page.getByRole('button',{name:'恢复分屏',exact:true}).click();
  assert.equal(await page.locator('.editor-column').isVisible(),true);
  for(const path of ['dir/./alias.ts','dir//alias.ts','dir\\alias.ts','dir/','.']){
    await page.getByLabel('新文件相对路径').fill(path);await page.getByRole('button',{name:'新建',exact:true}).click();
    await page.getByRole('status').filter({hasText:'请输入项目内相对文件路径'}).waitFor();
    assert.equal(await page.locator('.editor-tab').count(),0,'ambiguous paths must not create a second document identity');
  }
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>request.action==='knowledge_search'?{hits:[],limited:true}:original(request)});
  await page.getByRole('button',{name:'知识库',exact:true}).click();await page.getByLabel('知识库关键词').fill('fixture');await page.getByRole('button',{name:'检索',exact:true}).click();
  await page.getByRole('status').filter({hasText:'知识检索不完整'}).waitFor();await page.getByRole('button',{name:'文件',exact:true}).click();
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>request.action==='knowledge_search'?new Promise(resolve=>{window.fixture.finishKnowledge=()=>resolve({hits:[{path:'stale.md',line:1,text:'stale knowledge'}],limited:false})}):original(request)});
  await page.getByRole('button',{name:'知识库',exact:true}).click();await page.getByLabel('知识库关键词').fill('late');await page.getByRole('button',{name:'检索',exact:true}).click();
  await page.waitForFunction(()=>typeof window.fixture.finishKnowledge==='function');await page.getByRole('button',{name:'技能',exact:true}).click();await page.getByText('fixture-skill',{exact:true}).waitFor();
  await page.evaluate(()=>window.fixture.finishKnowledge());await page.waitForTimeout(100);
  assert.equal(await page.getByText('stale knowledge',{exact:true}).count(),0,'late knowledge result must not replace the skills panel');
  await page.evaluate(()=>{
    const original=window.fixture.bridge.codingService;
    window.fixture.mcpRuns=0;window.fixture.mcpReviews=[];window.fixture.mcpRequests=[];window.fixture.mcpCancels=[];
    window.fixture.bridge.codingService=async request=>{
      request=JSON.parse(JSON.stringify(request));
      if(request.action==='mcp_review'){
        window.fixture.mcpReviews.push(structuredClone(request));
        const reference='ai:1234567890abcdef12345678:11111111-1111-4111-8111-111111111111';
        const review={action:request.review_action,command:request.server.command,args:request.server.args,
          workspace:request.root,cwd:request.root,isolation:'user_process',source:'Manual fixture configuration',
          environment_names:['FIXTURE_MODE'],credential_refs:[reference],
          credentials:[{environment:'FIXTURE_TOKEN',name:'Fixture model',endpoint:'https://fixture.invalid/v1',reference}],
          tool:null,arguments:null,timeout_seconds:20,revision:String(window.fixture.mcpReviews.length).padStart(64,'0')};
        window.fixture.latestMcpReview=structuredClone(review);return review;
      }
      if(request.action==='mcp_tools'){
        window.fixture.mcpRequests.push(structuredClone(request));window.fixture.mcpRuns++;
        return new Promise(resolve=>{window.fixture.finishMcp=()=>resolve({run_id:request.run_id,receipt_phase:'completed',result:{tools:[]}})});
      }
      if(request.action==='cancel'&&request.run_id===window.fixture.mcpRequests[0]?.run_id){
        window.fixture.mcpCancels.push(structuredClone(request));return {cancel_requested:true};
      }
      return original(request);
    };
  });
  await page.getByRole('button',{name:'MCP',exact:true}).click();await page.getByLabel('MCP 可执行文件').fill('/usr/bin/fixture');
  const mcpApproval=page.getByRole('checkbox',{name:'我已检查并批准本次启动及工具参数',exact:true});
  const mcpScopeApproval=page.getByRole('checkbox',{name:'我允许本次进程取得以上凭据和配置环境变量',exact:true});
  const mcpLaunch=page.getByRole('button',{name:'启动并列出工具',exact:true});
  const mcpReview=page.getByRole('button',{name:'审阅列出工具的执行范围',exact:true});
  assert.equal(await mcpApproval.isDisabled(),true,'execution approval requires a native review');
  assert.equal(await mcpLaunch.isDisabled(),true);
  await mcpReview.click();await page.locator('.mcp-execution-review').waitFor();
  assert.match(await page.locator('.mcp-execution-review').innerText(),/\/usr\/bin\/fixture/);
  await mcpApproval.check();
  assert.equal(await mcpLaunch.isDisabled(),true,'parameter approval cannot grant credential or environment access');
  await mcpScopeApproval.check();assert.equal(await mcpLaunch.isEnabled(),true);
  await page.getByLabel('MCP 启动参数').fill('["--reviewed"]');
  await page.locator('.mcp-execution-review').waitFor({state:'hidden'});
  assert.equal(await mcpApproval.isChecked(),false,'changed arguments revoke approval');
  assert.equal(await mcpLaunch.isDisabled(),true);assert.equal(await page.evaluate(()=>window.fixture.mcpRuns),0);
  await mcpReview.click();await page.locator('.mcp-execution-review').waitFor();
  assert.equal(await mcpApproval.isChecked(),false);assert.equal(await mcpScopeApproval.isChecked(),false);
  await mcpApproval.check();await mcpScopeApproval.check();await mcpLaunch.click();
  await page.waitForFunction(()=>typeof window.fixture.finishMcp==='function');
  const mcpExecution=await page.evaluate(()=>({request:window.fixture.mcpRequests[0],review:window.fixture.latestMcpReview,reviews:window.fixture.mcpReviews}));
  assert.equal(mcpExecution.reviews.length,2);
  assert.equal(mcpExecution.reviews[1].review_action,'mcp_tools');
  const runId=mcpExecution.request.run_id;
  assert.match(runId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,'each approved dispatch requires a canonical v4 run identity');
  assert.ok(mcpExecution.reviews.every(review=>!Object.hasOwn(review,'run_id')),'inspection must not allocate or dispatch a run');
  assert.deepEqual(mcpExecution.request,{root:'/fixture',action:'mcp_tools',run_id:runId,server:{command:'/usr/bin/fixture',args:['--reviewed']},
    tool:'',arguments:{},approved:true,review_revision:mcpExecution.review.revision,
    approved_credential_refs:mcpExecution.review.credential_refs,approved_environment_names:['FIXTURE_MODE']},
    'execution must carry the current native revision and exactly the separately approved scopes');
  await page.getByLabel('项目目录',{exact:true}).fill('/other-project');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.getByRole('status').filter({hasText:'MCP 调用进行中，请等待完成后切换项目'}).waitFor();
  await page.getByLabel('项目目录',{exact:true}).fill('/fixture');
  await page.getByText('会话恢复',{exact:true}).click();await page.getByLabel('恢复会话 ID').fill('other-session');await page.getByRole('button',{name:'恢复',exact:true}).click();
  await page.getByRole('status').filter({hasText:'MCP 调用进行中，请等待完成后恢复其他会话'}).waitFor();
  assert.equal(await mcpLaunch.isDisabled(),true,'an in-flight MCP request must prevent a second launch');
  assert.equal(await mcpApproval.isDisabled(),true,'approval cannot be reused while a request is running');
  assert.equal(await mcpScopeApproval.isDisabled(),true,'credential scope cannot be changed while a request is running');
  await page.getByRole('button',{name:'请求取消 MCP',exact:true}).click();
  await page.getByRole('button',{name:'等待取消回执',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.fixture.mcpCancels),[{root:'/fixture',action:'cancel',run_id:runId}],
    'cancel must refer to the original admitted run rather than a new identity');
  assert.equal(await mcpLaunch.isDisabled(),true,'cancel request is not a terminal receipt');
  await page.evaluate(()=>{window.fixture.show.value=false});await page.getByText('other view',{exact:true}).waitFor();await page.evaluate(()=>{window.fixture.show.value=true});
  await page.getByRole('status').filter({hasText:'MCP 调用仍在执行'}).waitFor();await page.getByRole('button',{name:'MCP',exact:true}).click();
  assert.equal(await mcpApproval.isDisabled(),true,'remount must retain the in-flight lock');
  await page.evaluate(()=>window.fixture.finishMcp());
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='审阅列出工具的执行范围'&&!button.disabled));
  assert.equal(await mcpApproval.isChecked(),false,'completion must require a fresh approval');
  assert.equal(await mcpApproval.isDisabled(),true,'a consumed review cannot authorize another launch');
  assert.equal(await mcpLaunch.isDisabled(),true);assert.equal(await page.evaluate(()=>window.fixture.mcpRuns),1);
  await page.getByLabel('MCP 可执行文件').fill('/usr/bin/fixture');await mcpReview.click();await page.locator('.mcp-execution-review').waitFor();
  assert.equal(await mcpApproval.isEnabled(),true,'completion releases the lock for a new explicit review');
  assert.equal(await mcpApproval.isChecked(),false);assert.equal(await mcpScopeApproval.isChecked(),false);
  assert.equal(await mcpLaunch.isDisabled(),true);assert.equal(await page.evaluate(()=>window.fixture.mcpRuns),1);
  await page.getByRole('button',{name:'文件',exact:true}).click();
  await page.getByLabel('新文件相对路径').fill('empty-new.ts');await page.getByRole('button',{name:'新建',exact:true}).click();
  await page.getByRole('button',{name:'empty-new.ts ●',exact:true}).waitFor();
  await page.locator('.monaco-editor textarea.inputarea').first().focus();await page.keyboard.type('unsaved draft');
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.monaco-editor .view-lines')).some(element=>element.textContent.replace(/\u00a0/g,' ').includes('unsaved draft')));
  await page.evaluate(()=>{window.fixture.show.value=false});await page.getByText('other view',{exact:true}).waitFor();
  await page.evaluate(()=>{window.fixture.show.value=true});
  await page.getByRole('button',{name:'empty-new.ts ●',exact:true}).waitFor({timeout:3000});
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.monaco-editor .view-lines')).some(element=>element.textContent.replace(/\u00a0/g,' ').includes('unsaved draft')));
  assert.equal(await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}).includes('unsaved draft')),false,'unsaved source must not be copied into browser storage');
  const callsBeforeSwitch=await page.evaluate(()=>window.fixture.calls.length);
  await page.getByLabel('项目目录',{exact:true}).fill('/other-project');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.fixture.calls.length),callsBeforeSwitch,'switching projects must not discard a new empty file or access the new project');
  assert.ok(await page.getByRole('button',{name:'empty-new.ts ●',exact:true}).isVisible());
  await page.getByLabel('项目目录',{exact:true}).fill('/fixture');
  await page.getByRole('button',{name:'关闭 empty-new.ts'}).click();
  assert.ok(await page.getByRole('button',{name:'empty-new.ts ●',exact:true}).isVisible(),'closing a new empty file must preserve the unsaved draft');
  await page.getByRole('button',{name:'放弃修改',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'empty-new.ts ●',exact:true}).count(),0,'discard explicitly removes the unsaved new file');
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let pending=false;window.fixture.bridge.codingService=async request=>{if(request.action==='propose'&&request.path==='empty-save.ts'){if(request.expected_hash!==null)throw Error('new file must have no prior hash');pending=true;return {session_id:'fixture-session'};}if(request.action==='apply'&&pending){pending=false;window.fixture.files['empty-save.ts']='';return {session_id:'fixture-session',changes:[],tool_events:[]};}return original(request);};});
  await page.getByLabel('新文件相对路径').fill('empty-save.ts');await page.getByRole('button',{name:'新建',exact:true}).click();
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).click();
  await page.getByRole('button',{name:'empty-save.ts',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.files['empty-save.ts']), '', 'saving the new empty file writes an empty fixture file');
  await page.getByRole('button',{name:'关闭 empty-save.ts'}).click();
  assert.equal(await page.getByRole('button',{name:'empty-save.ts',exact:true}).count(),0,'saved empty files can be closed');
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.restoreRecoveryBridge=()=>window.fixture.bridge.codingService=original;window.fixture.failedApplyCount=0;window.fixture.bridge.codingService=async request=>{if(request.action==='propose'&&request.path==='interrupted-new.ts')return {session_id:'fixture-session'};if(request.action==='apply'){window.fixture.failedApplyCount++;throw Error('transport interrupted');}if(request.action==='read'&&request.path==='interrupted-new.ts')throw Error('AGENT_PATH_NOT_FOUND');if(request.action==='session')return {session_id:'fixture-session',changes:[],messages:[],tool_events:[],operations:[]};return original(request);};});
  await page.getByLabel('新文件相对路径').fill('interrupted-new.ts');await page.getByRole('button',{name:'新建',exact:true}).click();
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).click();
  await page.getByRole('status').filter({hasText:'草稿和原校验基准已保留'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.failedApplyCount),1,'recovery must not automatically retry writes');
  assert.equal(await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).count(),0,'verified absence does not permanently lock the session');
  await page.getByRole('button',{name:'关闭 interrupted-new.ts'}).click();
  assert.ok(await page.getByRole('button',{name:/interrupted-new.ts.*●/}).count(),'missing file remains an unsaved draft');
  await page.getByRole('button',{name:'放弃修改',exact:true}).click();
  await page.evaluate(()=>window.fixture.restoreRecoveryBridge());
  await page.locator('.file-row').filter({hasText:'main.ts'}).click();await page.locator('.monaco-editor .view-lines').first().waitFor();
  await page.locator('.coding-code[data-editor-ready="true"]').waitFor();
  await page.evaluate(async()=>{window.fixtureApi=await import(performance.getEntriesByType('resource').map(item=>item.name).find(name=>/monaco-editor.*editor.*api/.test(name)));});
  assert.ok(await page.locator('.monaco-editor .line-numbers').count()>0,'real Monaco line numbers');
  await page.locator('.monaco-editor textarea.inputarea').first().focus();
  await page.waitForFunction(()=>{
    const api=window.fixtureApi;
    return api.editor.getEditors().some(editor=>editor.hasTextFocus()&&editor.getModel()?.getValue()==='const original = 1;');
  });
  await page.keyboard.press('Control+g');
  await page.locator('.quick-input-widget').waitFor({state:'visible'});
  await page.locator('.quick-input-widget input').fill(':1');await page.keyboard.press('Enter');
  await page.locator('.quick-input-widget').waitFor({state:'hidden'});
  await page.keyboard.press('F1');
  await page.locator('.quick-input-widget').waitFor({state:'visible'});
  assert.ok(await page.locator('.quick-input-widget .monaco-list-row').count()>0,'editor commands are populated, not an empty popup');
  await page.keyboard.press('Escape');
  await page.locator('.quick-input-widget').waitFor({state:'hidden'});
  await page.locator('.monaco-editor textarea.inputarea').first().focus();
  await page.keyboard.press('Control+Home');await page.keyboard.press('Control+/');
  await page.waitForFunction(()=>window.fixtureApi.editor.getEditors().some(editor=>editor.getModel()?.getValue()==='// const original = 1;'),null,{timeout:5000});
  await page.keyboard.press('Control+/');
  await page.waitForFunction(()=>window.fixtureApi.editor.getEditors().some(editor=>editor.getModel()?.getValue()==='const original = 1;'),null,{timeout:5000});
  await page.evaluate(async()=>{const url=performance.getEntriesByType('resource').map(item=>item.name).find(name=>/monaco-editor.*editor.*api/.test(name));const api=await import(url);const model=api.editor.getModels().find(item=>item.uri.path==='/main.ts');window.fixture.contentTrace=[];model.onDidChangeContent(event=>window.fixture.contentTrace.push({value:model.getValue(),undo:event.isUndoing,redo:event.isRedoing,flush:event.isFlush}));});
  const editor=page.locator('.monaco-editor textarea.inputarea').first();await editor.focus();await page.keyboard.press('Control+End');await page.keyboard.type('\n// manual draft');
  await page.waitForFunction(()=>{
    const api=window.fixtureApi;return api.editor.getEditors().some(item=>item.getModel()?.getValue()==='const original = 1;\n// manual draft');
  });
  await page.keyboard.press('Control+Home');await page.keyboard.press('Control+g');
  await page.locator('.quick-input-widget').waitFor({state:'visible'});
  await page.locator('.quick-input-widget input').focus();await page.keyboard.press('Control+A');await page.keyboard.type(':2');
  try{await page.locator('.quick-input-widget .monaco-list-row').filter({hasText:/go to line 2/i}).waitFor();}
  catch(error){console.error('GOTO_DIAGNOSTIC',JSON.stringify(await page.evaluate(async()=>{const url=performance.getEntriesByType('resource').map(item=>item.name).find(name=>/monaco-editor.*editor.*api/.test(name));const api=await import(url);return {input:document.querySelector('.quick-input-widget input')?.value,focus:document.activeElement?.outerHTML?.slice(0,400),trace:window.fixture.contentTrace,widgets:[...document.querySelectorAll('.quick-input-widget')].map(w=>({text:w.innerText,visible:!!w.getClientRects().length})),editors:api.editor.getEditors().map(e=>({uri:e.getModel()?.uri.toString(),value:e.getModel()?.getValue(),lines:e.getModel()?.getLineCount(),position:e.getPosition(),focus:e.hasTextFocus()}))};}),null,2));await page.screenshot({path:'/tmp/browseros-goto-failure.png'});throw error;}
  await page.keyboard.press('Enter');
  await page.locator('.quick-input-widget').waitFor({state:'hidden'});
  const cursorLine=await page.evaluate(async()=>{
    const url=performance.getEntriesByType('resource').map(item=>item.name).find(name=>/monaco-editor.*editor.*api/.test(name));
    if(!url)throw Error('loaded Monaco API module not found');
    const api=await import(url);return api.editor.getEditors().find(item=>item.hasTextFocus())?.getPosition()?.lineNumber;
  });
  assert.equal(cursorLine,2,'Go to Line must move the actual Monaco cursor');
  if(process.env.CODING_INPUT_RACE_ONLY==='1'){
    const state=await page.evaluate(async()=>{const url=performance.getEntriesByType('resource').map(item=>item.name).find(name=>/monaco-editor.*editor.*api/.test(name));const api=await import(url);return {value:api.editor.getEditors().find(item=>item.hasTextFocus())?.getModel()?.getValue(),trace:window.fixture.contentTrace};});
    assert.equal(state.value,'const original = 1;\n// manual draft',`typing and quick navigation must preserve the entire draft: ${JSON.stringify(state.trace)}`);
    console.log('CODING_INPUT_RACE=PASS');return;
  }
  await page.locator('.file-row').filter({hasText:'other.ts'}).click();await page.getByRole('button',{name:'main.ts ●',exact:true}).click();
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>{if(request.action==='propose')await new Promise(resolve=>setTimeout(resolve,250));return original(request);};});
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).evaluate(button=>{button.click();button.click();});
  await page.waitForFunction(()=>document.querySelector('.editor-toolbar button:nth-last-child(2)')?.disabled===true);
  assert.equal(await page.getByRole('button',{name:'停止本轮请求',exact:true}).count(),0,'saving a file must not expose a stop button for a model request');
  await page.waitForFunction(()=>window.fixture.files['main.ts'].includes('manual draft'));
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='propose').length),1,'overlapping save requests must not stage twice');
  const propose=await page.evaluate(()=>window.fixture.calls.find(request=>request.action==='propose'));assert.equal(propose.path,'main.ts');assert.equal(propose.expected_hash,'hash:const original = 1;');
  await page.locator('.monaco-editor textarea.inputarea').first().focus();await page.keyboard.press('Control+End');await page.keyboard.type('\n// interrupted view save');
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let once=true;window.fixture.bridge.codingService=async request=>{const result=await original(request);if(once&&request.action==='apply'){once=false;await new Promise(resolve=>{window.fixture.finishViewSave=resolve});}return result;};});
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).click();
  await page.waitForFunction(()=>typeof window.fixture.finishViewSave==='function');
  const writesBeforeUnmount=await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='apply').length);
  await page.evaluate(()=>{window.fixture.show.value=false});await page.getByText('other view',{exact:true}).waitFor();
  await page.evaluate(()=>{window.fixture.finishViewSave();window.fixture.show.value=true});
  await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).click();
  await page.getByRole('status').filter({hasText:'已恢复当前会话'}).waitFor();
  assert.equal(await page.locator('.editor-tab').filter({hasText:'main.ts ●'}).count(),0,'recovery should reconcile a successfully saved snapshot');
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='apply').length),writesBeforeUnmount,'recovery must not repeat a file write');
  await page.locator('.monaco-editor textarea.inputarea').first().focus();await page.keyboard.press('Control+End');await page.keyboard.type('\n// response lost');
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let fail=true,failRead=true;window.fixture.bridge.codingService=async request=>{const result=await original(request);if(fail&&request.action==='apply'){fail=false;throw Error('fixture saved but response lost');}if(!fail&&failRead&&request.action==='read'){failRead=false;throw Error('fixture read unavailable');}return result;};});
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).click();await page.getByRole('status').filter({hasText:'文件或会话状态未知'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'根据审批结果继续',exact:true}).count(),0);await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).click();await page.getByRole('status').filter({hasText:'已恢复当前会话'}).waitFor();
  assert.ok(await page.evaluate(()=>window.fixture.files['main.ts'].includes('response lost')));assert.equal(await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='apply').length),writesBeforeUnmount+1,'no automatic save retry');
  await page.evaluate(()=>{window.fixture.bridge.aiService=async()=>({profiles:[{id:'fixture',name:'Fixture',model:'fixture-model',kind:'chat'},{id:'second-model',name:'Second',model:'second-model',kind:'chat'}],bindings:{default:'fixture'}})});
  await page.getByRole('button',{name:'刷新模型',exact:true}).click();
  await page.getByLabel('模型',{exact:true}).selectOption('second-model');
  await page.getByLabel('智能体模式',{exact:true}).selectOption('build');await page.getByLabel('智能体指令',{exact:true}).fill('Improve main');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();
  await page.waitForFunction(()=>window.fixture.calls.some(request=>request.action==='chat'&&request.model_id==='second-model'));
  await page.getByText('Review the proposed change',{exact:true}).waitFor();await page.locator('.changes').getByRole('button',{name:'main.ts',exact:true}).click();await page.getByText('变更预览 · main.ts',{exact:true}).waitFor();
  await page.getByRole('button',{name:'确认已查看当前 Diff',exact:true}).click();await page.getByRole('heading',{name:'待审核变更 · 已确认 1 / 1',exact:true}).waitFor();
  await page.locator('.monaco-diff-editor').waitFor();
  await page.locator('.coding-code[data-editor-ready="true"]').filter({has:page.locator('.monaco-diff-editor')}).waitFor();
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let applied=false,failRead=true;window.fixture.bridge.codingService=async request=>{if(request.action==='apply'){await new Promise(resolve=>setTimeout(resolve,250));const result=await original(request);applied=true;return result;}if(applied&&failRead&&request.action==='read'){failRead=false;throw Error('fixture read unavailable');}return original(request);};});
  const beforeApply=await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='apply').length);
  await page.getByRole('button',{name:'原地应用（共享文件）',exact:true}).evaluate(button=>{button.click();button.click();});
  await page.evaluate(async()=>{const url=performance.getEntriesByType('resource').map(item=>item.name).find(name=>/monaco-editor.*editor.*api/.test(name));const api=await import(url);const model=api.editor.getModels().find(item=>item.uri.scheme==='browseros-coding'&&item.getValue().includes('response lost'));if(!model)throw Error('editable model missing');model.setValue(model.getValue()+'\n// edit during apply');});
  await page.waitForFunction(()=>window.fixture.files['main.ts']==='const agent = 3;');
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='apply').length),beforeApply+1,'overlapping apply requests must not write twice');
  await page.getByRole('status').filter({hasText:'应用响应中断'}).waitFor();await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).click();await page.getByRole('status').filter({hasText:'已恢复当前会话'}).waitFor();
  await page.getByRole('button',{name:'main.ts ●',exact:true}).waitFor();
  assert.ok(await page.evaluate(async()=>{const url=performance.getEntriesByType('resource').map(item=>item.name).find(name=>/monaco-editor.*editor.*api/.test(name));const api=await import(url);return api.editor.getModels().some(model=>model.uri.scheme==='browseros-coding'&&model.getValue().includes('edit during apply'));}),'new draft must survive apply');
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).click();await page.waitForFunction(()=>window.fixture.files['main.ts'].includes('edit during apply'));
  await page.getByRole('button',{name:'技能',exact:true}).click();await page.getByRole('button',{name:'读取并加入上下文',exact:true}).click();await page.locator('.context-chip').getByText('fixture-skill',{exact:true}).waitFor();
  await page.screenshot({path:'/tmp/browseros-coding-workbench.png'});
  await page.evaluate(()=>{
    const original=window.fixture.bridge.codingService;
    const state={session_id:'fixture-session',root:'/fixture',messages:[],changes:[],tool_events:[],status:'approval_required',operations:[{id:'11111111-1111-4111-8111-111111111111',kind:'mcp',input:{server_id:'fixture-server',tool:'fixture-read',arguments:{query:'test'}},status:'pending'}]};let chats=0,failRecovery=true;
    window.fixture.bridge.codingService=async request=>{
      request=JSON.parse(JSON.stringify(request));
      if(request.action==='chat'){window.fixture.calls.push(request);chats++;if(chats>1){state.status='complete';state.messages=[{role:'assistant',content:'Continued after reviewed operation'}];}return structuredClone(state);}
      if(request.action==='mcp_review'){
        window.fixture.calls.push(structuredClone(request));
        const review={action:'mcp_call',command:'/usr/bin/fixture',args:['--operation'],workspace:request.root,cwd:request.root,
          isolation:'user_process',source:'Fixture saved MCP server',environment_names:['FIXTURE_MODE'],credential_refs:[],credentials:[],
          tool:request.tool,arguments:request.arguments,timeout_seconds:20,revision:'f'.repeat(64)};
        window.fixture.operationReview=structuredClone(review);return review;
      }
      // The real native owner admits, executes and persists one receipt.
      // The frontend must never claim and dispatch a second manual MCP call.
      if(request.action==='mcp_call'||request.action==='claim_operation'){
        window.fixture.calls.push(request);throw Error('unexpected frontend dispatch');
      }
      if(request.action==='execute_operation'){
        window.fixture.calls.push(request);
        const operation=state.operations[0],review=window.fixture.operationReview;
        if(operation.status!=='pending'||request.operation_id!==operation.id||request.run_id!==operation.id||
           request.session_id!==state.session_id||request.root!==state.root||request.approved!==true||
           request.review_revision!==review.revision||
           JSON.stringify(request.approved_credential_refs)!==JSON.stringify(review.credential_refs)||
           JSON.stringify(request.approved_environment_names)!==JSON.stringify(review.environment_names))
          throw Error('fixture native approval mismatch');
        operation.status='result_ready';
        operation.result=JSON.stringify({content:[{type:'text',text:'fixture MCP result'}]});
        operation.execution={phase:'returned',run_id:operation.id};
        state.status='operation_review';return structuredClone(state);
      }
      if(request.action==='resolve_operation'){
        window.fixture.calls.push(request);
        const operation=state.operations[0];
        if(request.operation_id!==operation.id||request.session_id!==state.session_id||
           request.root!==state.root||operation.status!=='result_ready'||request.status!=='accepted'||request.result!=='')
          throw Error('fixture native receipt review mismatch');
        operation.status='succeeded';operation.execution.phase='native_reviewed';state.status='ready';
        throw Error('fixture response lost after saving');
      }
      if(request.action==='session'&&request.session_id==='fixture-session'){if(failRecovery){failRecovery=false;throw Error('fixture recovery unavailable');}return structuredClone(state);}
      return original(request);
    };
  });
  await page.getByLabel('智能体指令',{exact:true}).fill('approval fixture');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();
  const review=page.locator('.operation-review');await review.waitFor();
  await page.getByText('会话恢复',{exact:true}).click();
  await page.getByLabel('恢复会话 ID',{exact:true}).fill('another-session');
  await page.getByRole('button',{name:'恢复',exact:true}).click();
  await page.getByRole('status').filter({hasText:'请先处理待审批操作，再恢复其他会话'}).waitFor();
  assert.equal(await review.count(),1,'pending review must remain visible when session switching is rejected');
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(r=>r.action==='mcp_call').length),0);
  assert.equal(await review.getByRole('button',{name:'执行本次 MCP 请求',exact:true}).isDisabled(),true);
  await review.getByRole('button',{name:'读取本次执行范围',exact:true}).click();
  await review.locator('.mcp-execution-review').waitFor();
  await review.getByRole('checkbox',{name:'我批准这一次工作区操作',exact:true}).check();
  assert.equal(await review.getByRole('button',{name:'执行本次 MCP 请求',exact:true}).isDisabled(),true,'operation approval must not grant configured environment access');
  await review.getByRole('checkbox',{name:'我允许本次进程取得以上凭据和配置环境变量',exact:true}).check();
  await review.getByRole('button',{name:'执行本次 MCP 请求',exact:true}).click();
  const acceptReceipt=review.getByRole('button',{name:'接受原生回执并记录结果',exact:true});
  await acceptReceipt.waitFor();
  assert.match(await review.innerText(),/fixture MCP result/,'review displays the persisted native result');
  const operationExecution=await page.evaluate(()=>({calls:window.fixture.calls.filter(request=>['mcp_review','claim_operation','mcp_call','execute_operation'].includes(request.action)),review:window.fixture.operationReview}));
  assert.deepEqual(operationExecution.calls.map(request=>request.action),['mcp_review','execute_operation']);
  assert.deepEqual(operationExecution.calls[0],{root:'/fixture',action:'mcp_review',review_action:'mcp_call',
    server_id:'fixture-server',tool:'fixture-read',arguments:{query:'test'}});
  const ownedId='11111111-1111-4111-8111-111111111111';
  assert.deepEqual(operationExecution.calls[1],{root:'/fixture',action:'execute_operation',session_id:'fixture-session',
    operation_id:ownedId,run_id:ownedId,approved:true,review_revision:operationExecution.review.revision,
    approved_credential_refs:[],approved_environment_names:['FIXTURE_MODE']},
    'Workbench must execute exactly the admitted native operation with its own run and approved scopes');
  assert.equal(await review.getByRole('button',{name:'执行本次 MCP 请求',exact:true}).count(),0,'a returned native receipt must not offer redispatch');
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(r=>r.action==='resolve_operation').length),0);
  await acceptReceipt.click();await review.waitFor({state:'detached'});
  await page.getByText('会话状态未知，恢复并核对之前不能重新操作。',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'根据审批结果继续',exact:true}).count(),0);
  await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).click();
  await page.getByRole('status').filter({hasText:'已恢复当前会话'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(r=>r.action==='resolve_operation').length),1,'ambiguous result must not be resubmitted automatically');
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(r=>r.action==='execute_operation').length),1,'native dispatch must not be replayed');
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(r=>r.action==='mcp_call'||r.action==='claim_operation').length),0,'no legacy frontend dispatch');
  const recorded=await page.evaluate(()=>window.fixture.calls.find(r=>r.action==='resolve_operation'));
  assert.deepEqual(recorded,{root:'/fixture',action:'resolve_operation',session_id:'fixture-session',operation_id:ownedId,status:'accepted',result:''},
    'receipt acceptance must not allow frontend output to replace native evidence');
  await page.getByRole('button',{name:'根据审批结果继续',exact:true}).click();await page.getByText('Continued after reviewed operation',{exact:true}).waitFor();
  await page.evaluate(()=>{
    const original=window.fixture.bridge.codingService;let finish;
    window.fixture.bridge.codingService=async (request,channel)=>{
      if(request.action==='chat'){window.fixture.calls.push(request);window.fixture.lastRunChannel=channel;return new Promise(resolve=>{finish=resolve;});}
      if(request.action==='cancel'){window.fixture.calls.push(request);finish({session_id:'fixture-session',root:'/fixture',messages:[],changes:[],tool_events:[],status:'cancelled'});await new Promise(resolve=>setTimeout(resolve,50));return {cancel_requested:true};}
      return original(request);
    };
  });
  await page.getByLabel('智能体指令',{exact:true}).fill('cancel fixture');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();
  await page.evaluate(()=>window.fixture.lastRunChannel?.onmessage?.({type:'delta',text:'A'.repeat(70000)}));
  await page.getByText('实时预览达到 64 KiB 上限；最终内容以原生会话回执为准。',{exact:true}).waitFor();
  await page.getByRole('button',{name:'停止本轮请求',exact:true}).click();
  await page.getByRole('status').filter({hasText:'本轮已停止'}).waitFor();
  await page.evaluate(()=>{window.fixture.lastRunChannel?.onmessage?.({type:'delta',text:'STALE_RUN_DELTA'});window.fixture.lastRunChannel?.onmessage?.({type:'error',message:'STALE_RUN_ERROR'});});
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.message.streaming').count(),0,'terminal run must ignore all late stream deltas');
  assert.equal(await page.getByText('STALE_RUN_ERROR',{exact:false}).count(),0);
  await page.getByRole('status').filter({hasText:'本轮已停止'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'停止本轮请求',exact:true}).count(),0);
  const chatsBeforeUnmount=await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='chat').length);
  const cancelsBeforeUnmount=await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='cancel').length);
  await page.getByLabel('智能体指令',{exact:true}).fill('leave while running');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();
  await page.getByRole('button',{name:'停止本轮请求',exact:true}).waitFor();
  await page.evaluate(()=>{window.fixture.show.value=false});await page.getByText('other view',{exact:true}).waitFor();
  await page.waitForFunction(count=>window.fixture.calls.filter(request=>request.action==='cancel').length===count+1,cancelsBeforeUnmount);
  await page.evaluate(()=>{window.fixture.show.value=true});
  await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='chat').length),chatsBeforeUnmount+1,'remount must not repeat the model request');
  await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).click();
  await page.getByRole('status').filter({hasText:'已恢复当前会话'}).waitFor();
  await page.evaluate(()=>{
    const previous=window.fixture.bridge.codingService;window.fixture.stepRequests=0;
    window.fixture.bridge.codingService=async request=>{
      if(request.action==='chat'){window.fixture.stepRequests++;return {session_id:'fixture-session',root:'/fixture',status:window.fixture.stepRequests===1?'step_limit':'complete',messages:[{role:'assistant',content:window.fixture.stepRequests===1?'More file pages remain':'Continued after tool limit'}],changes:[],operations:[],tool_events:[]};}
      return previous(request);
    };
  });
  await page.getByLabel('智能体指令',{exact:true}).fill('Read a large file');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();
  await page.getByRole('status').filter({hasText:'已达到本轮工具步数上限'}).waitFor();assert.equal(await page.evaluate(()=>window.fixture.stepRequests),1,'tool limit must not implicitly send another model request');
  await page.getByRole('button',{name:'继续本轮任务（新指令）',exact:true}).click();await page.getByText('Continued after tool limit',{exact:true}).waitFor();
  // A slow read from the previous root must never populate the new project.
  await page.evaluate(()=>{
    const previous=window.fixture.bridge.codingService;
    window.fixture.bridge.codingService=async request=>{
      if(request.action==='read'&&request.path==='late.ts')return new Promise(resolve=>{window.fixture.finishOldRead=()=>resolve({content:'OLD PROJECT CONTENT',hash:'old-root'});});
      if(request.action==='tree')return {entries:[{name:'late.ts',path:'late.ts',kind:'file'}]};
      if(request.action==='sessions_list')return {sessions:[{session_id:'saved-project-session',modified_ms:1793000000000,status:'approval_required',pending_changes:2,pending_operations:1}],truncated:true};
      if(request.action==='session'){window.fixture.sessionReads=(window.fixture.sessionReads||[]).concat([{root:request.root,session_id:request.session_id??null}]);return {session_id:request.session_id||'session:'+request.root,root:request.root,messages:[],changes:[],tool_events:[],operations:[]};}
      return previous(request);
    };
  });
  await page.getByLabel('项目目录',{exact:true}).fill('/old-project');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.locator('.activity-bar button').first().click();
  await page.locator('.file-row').filter({hasText:'late.ts'}).click();
  await page.waitForFunction(()=>!!window.fixture.finishOldRead);
  await page.getByLabel('项目目录',{exact:true}).fill('/new-project');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.getByRole('status').filter({hasText:'已打开 /new-project'}).waitFor();
  await page.evaluate(()=>window.fixture.finishOldRead());
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.editor-tab').count(),0,'old-root read must not create a tab in new project');
  await page.getByText('会话恢复',{exact:true}).click();
  await page.getByRole('button',{name:'刷新当前项目会话',exact:true}).click();
  await page.getByRole('button',{name:/approval_required · 2 个变更 \/ 1 个待审批/}).click();
  await page.getByRole('status').filter({hasText:'已恢复项目会话'}).waitFor();
  assert.equal(await page.getByLabel('恢复会话 ID',{exact:true}).inputValue(),'saved-project-session');
  assert.deepEqual(await page.evaluate(()=>window.fixture.sessionReads.at(-1)),{root:'/new-project',session_id:'saved-project-session'},'the selected session must be recovered in the current project');
  await page.getByText('当前会话：saved-project-session',{exact:true}).waitFor();
  await page.getByText('会话列表不完整：可能达到扫描上限，或有记录因密钥、权限或损坏无法读取；可输入已知 ID 核对。',{exact:true}).waitFor();
  await page.evaluate(()=>{
    const previous=window.fixture.bridge.codingService;
    window.fixture.recoveryUnavailable=true;window.fixture.failedChats=0;
    window.fixture.bridge.codingService=async request=>{
      if(request.action==='chat'){window.fixture.failedChats++;throw Error('AGENT_PROVIDER_FAILED: AI_PROVIDER_TIMEOUT');}
      if(request.action==='session'){if(window.fixture.recoveryUnavailable)throw Error('AGENT_SESSION_READ_FAILED');return {session_id:'saved-project-session',root:'/new-project',status:'provider_error',messages:[{role:'user',content:'recoverable request'}],changes:[{path:'generated.ts',content:'const pending = 1;',expected_hash:null}],tool_events:[],operations:[]};}
      return previous(request);
    };
  });
  await page.getByLabel('智能体指令',{exact:true}).fill('recoverable request');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();
  await page.getByRole('status').filter({hasText:'模型请求超时，请检查服务状态后重试'}).waitFor();
  assert.equal(await page.getByLabel('智能体指令',{exact:true}).inputValue(),'recoverable request','failed prompt remains available');
  await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).waitFor();
  await page.getByRole('button',{name:'发送 ↑',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.fixture.failedChats),1,'uncertain session must not send a second model request');
  await page.evaluate(()=>window.fixture.recoveryUnavailable=false);
  await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).click();
  await page.getByRole('heading',{name:'待审核变更 · 已确认 0 / 1',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'停止本轮请求',exact:true}).count(),0);
  assert.ok(await page.evaluate(()=>window.fixture.calls.some(r=>r.action==='cancel'&&r.session_id==='fixture-session')));
  await page.goto(base+'/__coding_test');await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.locator('.file-row').filter({hasText:'main.ts'}).click();await page.locator('.coding-code[data-editor-ready="true"]').waitFor();
  await page.locator('.monaco-editor textarea.inputarea').first().focus();await page.keyboard.press('Control+End');await page.keyboard.type('\n// my draft');
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let once=true;window.fixture.bridge.codingService=async request=>{const result=await original(request);if(once&&request.action==='apply'){once=false;window.fixture.files['main.ts']='external modification';throw Error('response lost');}return result;};});
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).click();await page.getByRole('status').filter({hasText:'磁盘内容与保存内容不一致'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.files['main.ts']),'external modification');
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).click();await page.waitForFunction(()=>window.fixture.calls.filter(request=>request.action==='propose').length===2);await page.getByRole('status').filter({hasText:'磁盘内容与保存内容不一致'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.files['main.ts']),'external modification','recovery must not silently overwrite external changes');
  assert.ok((await page.getByRole('button',{name:'main.ts ●',exact:true}).count())===1,'draft remains unsaved after conflict');
  await page.goto(base+'/__coding_test');await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.locator('.file-row').filter({hasText:'main.ts'}).click();await page.locator('.coding-code[data-editor-ready="true"]').waitFor();
  await page.locator('.monaco-editor textarea.inputarea').first().focus();await page.keyboard.press('Control+End');await page.keyboard.type('\n// first');
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>{if(request.action==='propose')await new Promise(resolve=>setTimeout(resolve,600));return original(request);};});
  await page.getByRole('button',{name:'保存 ⌘/Ctrl S',exact:true}).click();await page.locator('.monaco-editor textarea.inputarea').first().focus();await page.keyboard.press('Control+End');await page.keyboard.type('\n// newer');
  await page.waitForFunction(()=>window.fixture.files['main.ts'].includes('// first'));assert.ok(!(await page.evaluate(()=>window.fixture.files['main.ts'])).includes('// newer'));
  await page.getByRole('button',{name:'main.ts ●',exact:true}).waitFor();await page.getByRole('status').filter({hasText:'之后的编辑仍未保存'}).waitFor();
  await page.goto(base+'/__coding_test');await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.locator('.file-row').filter({hasText:'other.ts'}).click();await page.locator('.coding-code[data-editor-ready="true"]').waitFor();
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>{if(request.action==='read'&&request.path==='main.ts')await new Promise(resolve=>setTimeout(resolve,600));const result=await original(request);if(request.action==='chat')result.changes.push({path:'other.ts',content:'expected other',expected_hash:'hash:const other = 2;'});if(request.action==='apply')window.fixture.files['other.ts']='external other';return result;};});
  await page.getByLabel('智能体模式',{exact:true}).selectOption('build');await page.getByLabel('智能体指令',{exact:true}).fill('multi-file fixture');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();await page.getByRole('heading',{name:'待审核变更 · 已确认 0 / 2',exact:true}).waitFor();
  await page.locator('.changes').getByRole('button',{name:'main.ts',exact:true}).click();assert.equal(await page.getByRole('button',{name:'原地应用（共享文件）',exact:true}).isDisabled(),true,'apply must be unavailable while preview loads');await page.locator('.editor-tab').getByRole('button',{name:'other.ts',exact:true}).click();await page.waitForTimeout(900);assert.equal(await page.getByText('变更预览 · main.ts',{exact:true}).count(),0,'switching to a file must cancel pending preview');
  await page.locator('.changes').getByRole('button',{name:'main.ts',exact:true}).click();await page.locator('.changes').getByRole('button',{name:'other.ts',exact:true}).click();await page.getByText('变更预览 · other.ts',{exact:true}).waitFor();await page.waitForTimeout(900);assert.equal(await page.getByText('变更预览 · other.ts',{exact:true}).count(),1,'late response must not replace the latest preview');
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let fail=true;window.fixture.bridge.codingService=async request=>{if(fail&&request.action==='read'&&request.path==='main.ts'){fail=false;throw Error('fixture preview failed');}return original(request);};});
  await page.locator('.changes').getByRole('button',{name:'main.ts',exact:true}).click();await page.getByRole('status').filter({hasText:'预览读取失败'}).waitFor();
  assert.equal(await page.getByText('变更预览 · other.ts',{exact:true}).count(),1,'failed preview retains the explicitly labeled previous read-only view');assert.equal(await page.getByText('读取 main.ts 失败；原视图保留',{exact:true}).count(),1,'failed target must be identified separately');assert.equal(await page.getByRole('button',{name:'原地应用（共享文件）',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'取消预览',exact:true}).click();
  await page.getByRole('button',{name:'原地应用（共享文件）',exact:true}).click();await page.getByRole('status').filter({hasText:'磁盘内容已发生变化'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.files['other.ts']),'external other','unopened file conflict must be reported');
  await page.goto(base+'/__coding_test');await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.locator('.file-row').filter({hasText:'main.ts'}).click();await page.locator('.coding-code[data-editor-ready="true"]').waitFor();
  await page.locator('.file-row').filter({hasText:'other.ts'}).click();await page.locator('.coding-code[data-editor-ready="true"]').waitFor();
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let once=true;window.fixture.bridge.codingService=async request=>{const result=await original(request);if(request.action==='chat')result.changes.push({path:'other.ts',content:'updated other',expected_hash:'hash:const other = 2;'});if(once&&request.action==='apply'){once=false;window.fixture.files['other.ts']='updated other';await new Promise(resolve=>{window.fixture.finishBatchApply=resolve});}return result;};});
  await page.getByLabel('智能体模式',{exact:true}).selectOption('build');await page.getByLabel('智能体指令',{exact:true}).fill('batch interruption fixture');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();await page.getByRole('heading',{name:'待审核变更 · 已确认 0 / 2',exact:true}).waitFor();
  await page.getByRole('button',{name:'原地应用（共享文件）',exact:true}).click();await page.waitForFunction(()=>typeof window.fixture.finishBatchApply==='function');
  const batchWrites=await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='apply').length);
  await page.evaluate(()=>{window.fixture.show.value=false});await page.getByText('other view',{exact:true}).waitFor();await page.evaluate(()=>{window.fixture.finishBatchApply();window.fixture.show.value=true});
  await page.getByRole('button',{name:'恢复当前会话并核对状态',exact:true}).click();await page.getByRole('status').filter({hasText:'已恢复当前会话'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(request=>request.action==='apply').length),batchWrites,'batch recovery must not repeat writes');
  assert.equal(await page.evaluate(()=>window.fixture.files['main.ts']),'const agent = 3;');assert.equal(await page.evaluate(()=>window.fixture.files['other.ts']),'updated other');
  await page.getByRole('button',{name:'main.ts',exact:true}).click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('.monaco-editor .view-lines')).some(element=>element.textContent.includes('agent')));
  await page.getByRole('button',{name:'other.ts',exact:true}).click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('.monaco-editor .view-lines')).some(element=>element.textContent.includes('updated')));
  await page.goto(base+'/__coding_test');await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let fail=true;window.fixture.bridge.codingService=async request=>{if(fail&&request.action==='read'&&request.path==='main.ts'){fail=false;throw Error('fixture preview failed');}return original(request);};});
  await page.getByLabel('智能体模式',{exact:true}).selectOption('build');await page.getByLabel('智能体指令',{exact:true}).fill('first proposal');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();await page.getByRole('heading',{name:'待审核变更 · 已确认 0 / 1',exact:true}).waitFor();
  await page.locator('.changes').getByRole('button',{name:'main.ts',exact:true}).click();await page.getByRole('status').filter({hasText:'预览读取失败'}).waitFor();await page.getByRole('button',{name:'放弃本轮变更',exact:true}).click();
  await page.getByLabel('智能体指令',{exact:true}).fill('next proposal');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();await page.getByRole('heading',{name:'待审核变更 · 已确认 0 / 1',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'原地应用（共享文件）',exact:true}).isDisabled(),false,'discarding failed preview must not poison the next proposal');
  await page.goto(base+'/__coding_test');await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>{if(request.action==='read'&&request.path==='main.ts')await new Promise(resolve=>setTimeout(resolve,600));return original(request);};});
  await page.locator('.file-row').filter({hasText:'main.ts'}).click();await page.locator('.file-row').filter({hasText:'other.ts'}).click();await page.waitForTimeout(900);
  assert.equal(await page.locator('.editor-tab.selected').innerText(),'other.ts\n×','late file read must not change the selected editor');
  await page.goto(base+'/__coding_test');await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>{if(request.action==='tree'&&request.path==='')return {entries:[{name:'src',path:'src',kind:'directory'}]};if(request.action==='tree'&&request.path==='src'){await new Promise(resolve=>setTimeout(resolve,600));return {entries:[{name:'inside.ts',path:'src/inside.ts',kind:'file'}]};}return original(request);};});
  await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.locator('.file-row').filter({hasText:'src'}).evaluate(button=>{button.click();button.click();});await page.waitForTimeout(900);
  assert.equal(await page.locator('.file-row').filter({hasText:'inside.ts'}).count(),0,'cancelled folder expansion must not reopen after late response');
  await page.evaluate(()=>{const previous=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>{if(request.action==='tree'&&request.path==='src'&&request.root==='/next')return {entries:[{name:'new-child.ts',path:'src/new-child.ts',kind:'file'}],truncated:true};if(request.action==='tree'&&request.path==='src')return new Promise(resolve=>{window.fixture.finishOldFolder=()=>resolve({entries:[{name:'old-child.ts',path:'src/old-child.ts',kind:'file'}]});});if(request.action==='tree'&&request.root==='/next'&&request.path==='')return {entries:[{name:'src',path:'src',kind:'directory'}]};if(request.action==='session'&&request.root==='/next')return {session_id:'next-session',root:'/next',messages:[],changes:[],tool_events:[],operations:[]};return previous(request);};});
  await page.locator('.file-row').filter({hasText:'src'}).click();await page.waitForFunction(()=>typeof window.fixture.finishOldFolder==='function');
  await page.getByLabel('项目目录',{exact:true}).fill('/next');await page.getByRole('button',{name:'打开项目',exact:true}).click();await page.getByRole('status').filter({hasText:'已打开 /next'}).waitFor();
  await page.locator('.file-row').filter({hasText:'src'}).click();await page.locator('.file-row').filter({hasText:'new-child.ts'}).waitFor();await page.getByText('src 未完整显示；可分页查看，超出扫描上限的内容仍须另行检查。',{exact:true}).waitFor();await page.evaluate(()=>window.fixture.finishOldFolder());await page.waitForTimeout(100);assert.equal(await page.locator('.file-row').filter({hasText:'old-child.ts'}).count(),0,'old project folder results must not enter the new project');assert.equal(await page.locator('.file-row').filter({hasText:'new-child.ts'}).count(),1);
  await page.goto(base+'/__coding_test');await page.getByLabel('项目目录',{exact:true}).fill('/fixture');await page.getByRole('button',{name:'打开项目',exact:true}).click();
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;window.fixture.bridge.codingService=async request=>{if(request.action==='chat')throw Error('fixture-private-secret-value');return original(request);};});
  await page.getByLabel('智能体指令',{exact:true}).fill('synthetic request');await page.getByRole('button',{name:'发送 ↑',exact:true}).click();await page.getByRole('status').filter({hasText:'模型调用失败，请检查配置'}).waitFor();
  assert.ok(!(await page.locator('body').innerText()).includes('fixture-private-secret-value'),'unknown provider error must not leak in visible output');
  await page.evaluate(()=>{const original=window.fixture.bridge.codingService;let stale=true;window.fixture.bridge.codingService=async request=>{if(request.action==='tree_page'){if(request.offset===0)return {entries:[{name:'first.ts',path:'first.ts',kind:'file'}],snapshot:stale?'old':'new',next_offset:500,truncated:false};if(stale){stale=false;throw Error('AGENT_TREE_CHANGED');}if(request.snapshot!=='new')throw Error('wrong snapshot');return {entries:[{name:'second.ts',path:'second.ts',kind:'file'}],snapshot:'new',next_offset:null,truncated:false};}return original(request);};});
  await page.getByRole('button',{name:'分页查看项目根目录',exact:true}).click();
  await page.locator('.file-row').filter({hasText:'first.ts'}).waitFor();
  await page.getByRole('button',{name:'加载更多根目录文件',exact:true}).click();
  await page.getByRole('status').filter({hasText:'目录内容已变化，请重新从第一页加载'}).waitFor();
  await page.getByRole('button',{name:'分页查看项目根目录',exact:true}).click();
  await page.getByRole('button',{name:'加载更多根目录文件',exact:true}).click();
  await page.locator('.file-row').filter({hasText:'second.ts'}).waitFor();
  assert.equal(await page.locator('.file-row').filter({hasText:'first.ts'}).count(),1,'retry must replace the old page instead of duplicating it');
  assert.equal(await page.getByRole('button',{name:'加载更多根目录文件',exact:true}).count(),0);
  assert.deepEqual(errors,[]);console.log('CODING_UI=PASS real Monaco/edit/draft-switch/hash-save/chat/proposal-diff/apply/explicit-skill/operation-approval/record/resume/cancel; simulated native transport');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
