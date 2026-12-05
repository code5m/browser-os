# BrowserOS 智能体交互竞品 TODO

范围：固定分支 `ci/browseros-v2-final-20261127` 的编码工作台。提出人：dot；登记：2026-12-04，北京时间 22:49。下列为**源码及官方资料对照的提案**，不是安装版验收；全部未批准、未实施、NOT_RUN。认领、决策和审核走[总入口](agent-intake-todo.md)，已有验证记录见[智能体验收](../tasks/browseros-agent-acceptance-todo.md)。

## 首批差异

- [ ] **AGUX-01 · P1 · 重要性高 · 难度中：跨文件审阅进度与应用前总览。** [Codex 的改动文件列表和行内反馈](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)和 [Cursor 的 Agent 审阅](https://cursor.com/guides/ai-code-review)供参考。BrowserOS 已能打开单文件 Diff、整批应用或导出独立变更集；[待审列表](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L733-L737)只显示路径和数量，不区分未看、已看、需复核，[应用入口](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L598-L619)也已有草稿/失效保护，不重做。建议增加「已审 N/M」、改动摘要、下一未审文件、将应用的文件与位置；旧提案内容或路径变动立即撤销已审标记。首期不增加按行直接写入、不取消确认或整批冲突门禁。**验收**：3 个合成文件，查看 1 个仍能清楚看到 2 个未看；改动失效后不保留旧审核结论；预览、切换与导出均不会应用变更；最终仍需显式确认。
- [ ] **AGUX-02 · P1 · 重要性高 · 难度中：让本轮停在哪一步一眼可见。** 参考 [TRAE SOLO 的工作进度视图](https://www.trae.ai/blog/product_solo)和 [Codex 的进度与审批](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)。BrowserOS 已分别显示流式预览、操作审批、未知结果、从检查点继续；[会话区与页脚](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L733-L743)把这些分散在对话、列表和底部。建议给当前 Run 一个固定状态条和唯一下一步入口（规划／执行中／等待批准／待查看变更／停止已请求／结果待核对），只投影原有回执，不创造另一套执行状态。**验收**：模拟一次待批操作和一次超时，能定位当前阻塞和对应卡片；未知不显示成功，不自动重试；换工作区或迟到回包不得改写当前状态。
- [ ] **AGUX-03 · P2 · 重要性中 · 难度中：运行中存一条「下一条草稿」，不悄悄发送。** [Codex 区分运行中纠偏和稍后发送](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)。BrowserOS [发送门禁](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L528-L542)已阻止并发请求及绕过待审步骤，[输入区](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L735-L741)仍支持编辑文字、显式发送；不重做已修的输入保留和取消逻辑。建议把普通草稿和明确标记的下一条分开，显示归属项目和会话，允许改删；等本轮结束并处理待审事项后，由人再次点发送。首期只记当前窗口，不自动发、不随项目切换带走。**验收**：A 运行时写 B，取消或审批不发送 B；回到原会话仍可编辑草稿；换项目不泄露；显式发送一次只产生一个新 Run。

三项执行人、独立复核人、完成时间均待登记。优先 AGUX-01 和 AGUX-02，先用合成工作区验收，不扩大文件、命令、浏览器或 MCP 权限。

## 2026-12-04 23:10 北京 · 证据补充（dot）

- **AGUX-02 审批定位补验收。** 参考 [Codex 对审批范围的呈现](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)。[BrowserOS 对话](https://github.com/code5m/browser-os/blob/bfaf44351a2a23afc06a1997720735b3b7c2b4b6/src/capabilities/agent/ui/CodingWorkbench.vue#L735-L743)当前分屏展示工具消息、独立审批卡及会话状态；[审批卡](https://github.com/code5m/browser-os/blob/bfaf44351a2a23afc06a1997720735b3b7c2b4b6/src/capabilities/agent/ui/CodingOperationReview.vue#L104-L113)已有实际请求参数、未知结果和原生回执等保护。补验收：同一 Run 有两笔同类型操作时，焦点从状态条或工具消息应能定位唯一对应卡和回执；有权限的真实成功、拒绝、结果待核对均不串到另一项。定位只读，绝不批准、扩大授权或重放；复用已有原生操作 ID。NOT_RUN。

## 2026-12-05 02:10 北京 · 恢复后审阅基线（dot）

- [ ] **AGUX-01 补验收 · P1 · 交互 / UI · 重要性高 · 难度中：磁盘已变更时不要把旧提案显示成可直接审核的最新 Diff。** [Codex 改动审阅](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)与 [Cursor 审阅上下文](https://cursor.com/guides/ai-code-review)供呈现参考，不推断其会话恢复和文件冲突语义。
  - **现状：** [工作台预览](https://github.com/code5m/browser-os/blob/cbd23e48227820f35101b8545d9b98aa37b38c5f/src/capabilities/agent/ui/CodingWorkbench.vue#L598-L600)用提案中的 `expected_hash` 判断是否已有文件，却读取当前磁盘内容作为 Diff 左侧，没有在显示前核对原基线；对新文件提案，左侧直接为空，未区分恢复后同名文件已存在。原生 [应用前校验](https://github.com/code5m/browser-os/blob/cbd23e48227820f35101b8545d9b98aa37b38c5f/src-tauri/src/capabilities/agent/coding.rs#L1687-L1700)已拒绝哈希不符，不能说已存在写入绕过；[前端应用回执](https://github.com/code5m/browser-os/blob/cbd23e48227820f35101b8545d9b98aa37b38c5f/src/capabilities/agent/ui/CodingWorkbench.vue#L619-L628)把确认识别的路径失效单列，内容冲突则落入通用状态未知提示。
  - **验收：** 隔离样稿分别准备「已恢复提案的同路径内容变了」「新文件提案但同名文件现已存在」「原基线未变」。前两种在当前文件卡明确标「基线已变，需重新检查」，不计入审阅进度、不自动应用；第三种仍可只读正常预览。首次预览后才更改磁盘，若确有原生冲突回执，显示明确冲突，不混同传输中断或真实结果未知；保留原提案和草稿，不自动重试、覆盖或放宽权限。源码核对，安装版及独立实机 NOT_RUN；执行／复核待登记。

## 2026-12-05 06:10 北京 · 停止之后的下一条操作回执（dot）

- [ ] **AGUX-02 补验收 · P1 · 交互 / UI · 重要性高 · 难度低：保留原 Run 的停止标志，但不能盖掉随后操作的提示。** [Codex 的运行进度和人工决策入口](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)供信息分层参考；未实测竞品停止后的回执。BrowserOS [页脚](https://github.com/code5m/browser-os/blob/7859b4479c2e29f2c9d3799954b80d01f058dcf8/src/capabilities/agent/ui/CodingWorkbench.vue#L738-L743)在 Run 为 `cancelled` 时用固定文案替代 `notice`；[打开项目](https://github.com/code5m/browser-os/blob/7859b4479c2e29f2c9d3799954b80d01f058dcf8/src/capabilities/agent/ui/CodingWorkbench.vue#L286-L294)遇到未保存文件或待审变更只更新 `notice` 并返回，[项目入口](https://github.com/code5m/browser-os/blob/7859b4479c2e29f2c9d3799954b80d01f058dcf8/src/capabilities/agent/ui/CodingWorkbench.vue#L656-L658)仅在忙时禁用。由源码可推断：Run 已停止后再尝试打开另一项目，保护仍会拦住切换，但用户不一定看得到为什么没切换。这不是取消信号失效，也不重做已有取消归属保护。
  - **验收：** 合成会话 A 已取消、项目中有手工草稿，再点打开 B；当前项目和草稿不变，按原保护拦截并明确提示先处理草稿，原 Run 仍标「已停止」。另测只有待审变更，以及人工关闭提示后不重复播报；旧 Run 迟到回包不能覆盖当前操作反馈。停止、下一步和错误分别用已有回执呈现，不自行恢复、切项目、写文件或重放工具。源码核对，安装版 NOT_RUN；执行与独立复核待定。

## 2026-12-05 09:10 北京 · 只读归档读取失败与当前会话分开（dot）

- [ ] **AGUX-02 补验收 · P2 · 交互 / UI · 重要性中 · 难度低：选 B 查归档失败，不能让 A 看起来是 B 的回执。** [Cursor 官方变更日志](https://cursor.com/docs/release-notes/cloud-agents)将归档与活动会话分开，[Codex 工作区导览](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)可参考会话与运行上下文；未找到 TRAE 官方对该归档失败情形的相同行为。只参考分层，不沿用任何自动恢复归档的机制。BrowserOS [读取归档](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src/capabilities/agent/ui/CodingWorkbench.vue#L365-L372)仅在成功后更换详情，未为目标 B 设置独立加载／错误状态；[会话工具栏与归档详情](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src/capabilities/agent/ui/CodingWorkbench.vue#L732-L739)仍渲染 A（含真实 A 的 ID），错误和已读详情不在同一处。[原生归档读取](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src-tauri/src/capabilities/agent/coding.rs#L3235-L3254)是不同于恢复和执行的入口，不能用失败推断当前运行失效。
  - **验收：** 活动会话 C 保持草稿；从历史查看 A，再明确点 B。延迟和错误分别显示「正在读取 B」「B 无法读取」，如保留 A 就显式标为上次成功读取；B 成功后才渲染 B 的消息。关闭详情用键盘回本次触发处，C 的输入、审批与运行状态保持原样，不自动重试、恢复、发送或泄露其他项目记录。源码核对、安装版 NOT_RUN。执行／复核待定。

## 2026-12-05 10:40 北京 · 旧会话续跑不能替换下一条草稿（dot）

- [ ] **AGUX-03 补验收 · P1 建议 · 交互 / 功能 · 重要性高 · 难度中：继续旧任务时，保留用户已经写好的下一条。** [Cursor 发行说明](https://cursor.com/en-US/changelog/1-4)把稍后发送和立即干预划为不同动作；BrowserOS 不沿用自动发出队列。当前 [审批后与步数到限后的继续函数](https://github.com/code5m/browser-os/blob/a2ab0fb960fbed572cad75fec6da34e34f11f824/src/capabilities/agent/ui/CodingWorkbench.vue#L278-L285)在没有检查点的旧会话会先把预设语句写进同一个 `prompt`；[发送入口](https://github.com/code5m/browser-os/blob/a2ab0fb960fbed572cad75fec6da34e34f11f824/src/capabilities/agent/ui/CodingWorkbench.vue#L528-L543)随后才检查模型、恢复状态与待审改动。因此即使没有发出，原输入也可能已被覆盖。带检查点的续跑分支不写 `prompt`，不能把本项算成两套路径都坏了。
  - **验收：** 旧会话无检查点，用户先输入 B，再分别点「审批后继续」与「继续本轮任务（新指令）」；B 不被替换也不自动发送，明确显示是否另起一轮。模型不可用或仍有待审改动时，保留 B 和焦点且提示原因，不产生新 Run；明确继续成功也只发送这次明确同意的续跑内容。对照已有检查点，仍用原模型／原任务，不清 B。仅源码核对，安装版 NOT_RUN；执行与独立复核待定。优先级调整尚未决定，不更改主表状态。

## 2026-12-05 12:10 北京 · 跨文件审阅时保持预览位置（dot）

- [ ] **AGUX-01 补验收 · P1 · 布局 / 交互 · 重要性高 · 难度中：从 A 的 Diff 切到尚未读完的 B，别突然切回正在编辑的文件。** [Cursor IDE 发行记录](https://prod.cursor.com/docs/release-notes/ide)按需加载待审 Diff，可作加载边界参考；未核实 Cursor 在 A/B 间的具体返回焦点。BrowserOS [点击提案文件](https://github.com/code5m/browser-os/blob/d4c5c04563c109ff745b1b722ed084787485e8f9/src/capabilities/agent/ui/CodingWorkbench.vue#L598-L600)会立即清空已有预览并关掉对比，B 的内容读到才设置新预览；[编辑器区域](https://github.com/code5m/browser-os/blob/d4c5c04563c109ff745b1b722ed084787485e8f9/src/capabilities/agent/ui/CodingWorkbench.vue#L723-L726)在预览为空时显示原编辑器或欢迎页，工具栏仅有「取消预览」，没有在 Diff 区标出正在读 B、也未显式回到清单中的触发项。请求代次与提案归属保护已经存在，本项不重做回包校验，也不同于「文件基线已变」。
  - **验收：** 用合成会话打开待审 A，再用鼠标／键盘点慢加载的 B。Diff 区明确显示「正在读取 B」，若保留 A 则清楚标成 A、只读；不能让普通编辑器看起来是 B 的内容。B 失败时在原位置显示 B 的读取失败并允许明确重试或返回，取消后焦点回 B 的清单按钮，应能继续键盘选 C。若改点 C，B 的迟到结果仍无效。再核对原编辑器有未保存草稿时只是切换视图，草稿、光标和滚动位置不改；整个流程不应用、不保存、不自动重试，不减弱原有审核和写入门禁。源码核对；安装版、键盘与读屏 NOT_RUN；执行／独立复核待定。

## 2026-12-05 13:40 北京 · 审批卡标题与下一步一致（dot）

- [ ] **AGUX-02 补验收 · P1 · 交互 / UI / 无障碍 · 重要性高 · 难度低：回执已到或结果未知时，卡片不再一律写「等待审批」。** 参考 [Codex 的审批与运行进度呈现](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)，不推断它有相同的对账流程。BrowserOS [卡片标题](https://github.com/code5m/browser-os/blob/fa66818ae3e808b00d99853b00e0e1f95a50d2f8/src/capabilities/agent/ui/CodingOperationReview.vue#L102-L104)固定显示「等待审批」，而同一卡片[正文已经区分](https://github.com/code5m/browser-os/blob/fa66818ae3e808b00d99853b00e0e1f95a50d2f8/src/capabilities/agent/ui/CodingOperationReview.vue#L107-L113)尚未执行、已取得原生回执但待记录、执行中或结果未知。这是标题和可访问说明落后于现有回执，并非回执缺失，也不同于从状态栏定位审批卡。
  - **验收（NOT_RUN）：** 同一会话中放两张同型合成卡：A 待批准，B 先显示执行中，随后分别模拟「已取得回执，待记录」和「外部结果未确认」。卡片标题、读屏名称及当前动作随已有状态对应；正文真实回执仍可核对，待记录不是本轮完成，未知不是失败或允许再跑。使用键盘在同类卡间移动时不串操作；状态变化不把焦点推到执行按钮，不自动批准、记录、续跑或重试，不增授权范围。源码核对，实机、键鼠和读屏未验；执行／独立复核待定。

## 2026-12-05 15:40 北京 · 刷新模型后明确下一条会发给谁（dot）

- [ ] **AGUX-03 补验收 · P1 建议 · 交互 / UI · 重要性高 · 难度中：原选模型不再可用时，不要只说「模型列表已刷新」。** [Cursor 模型说明](https://cursor.com/docs/models-and-pricing)区分用户直接选择与路由选择，作为显示来源的参考；不引入自动路由，也不推断竞品刷新语义。BrowserOS [刷新](https://github.com/code5m/browser-os/blob/4d11644164781e251da88d56cd9dfeb52f6cf8fd/src/capabilities/agent/ui/CodingWorkbench.vue#L638-L645)会用[模型选择 helper](https://github.com/code5m/browser-os/blob/4d11644164781e251da88d56cd9dfeb52f6cf8fd/src/capabilities/agent/model/codingWorkbench.mjs#L7-L10)保留有效选择，否则回落到绑定或首个可用模型，但提示不说明选择是否变化。[新 Run](https://github.com/code5m/browser-os/blob/4d11644164781e251da88d56cd9dfeb52f6cf8fd/src/capabilities/agent/ui/CodingWorkbench.vue#L535-L539)在用户明确发送后才用当前选择，[检查点续跑](https://github.com/code5m/browser-os/blob/4d11644164781e251da88d56cd9dfeb52f6cf8fd/src/capabilities/agent/ui/CodingWorkbench.vue#L556-L559)仍绑定原配置。静态证据不是自动发送或泄露。
  - **验收（NOT_RUN）：** 合成 A/B 两种模型配置，已选 A 时保留草稿和所选上下文。A 仍有效时刷新不打断；A 消失时提示原模型和替代候选，若涉及不同提供方，下一次发送前明确重新选定目标。刷新不发消息、不清草稿、不改选择的上下文；没有可用模型时给明确下一步。带检查点的旧 Run 必须继续按原模型核验，不允许因可用列表更新改投 B。页面和读屏区分「列表已刷新」「下次所选模型改变」；安装版未测、无真实提供方请求；执行／独立复核待定。不增加自动切换续跑、重试或外发权限。

### 2026-12-05 · 用户要求继续全部整改：本轮源码交付

固定分支 `ci/browseros-v2-final-20261127`；执行人 ChatGPT，独立复核待安排。下列勾选仅指明确源码子项，不代表 CODE_PASS/PACKAGE_PASS/GUI_PASS。已交付子项禁止重复实施，发现真实回归再定点打开。所有本轮测试夹具、编译、CI、安装、GUI 和跨平台实测 NOT_RUN。

- [x] AGUX-01 源码子项：逐文件确认计数、下一未确认文件、应用前范围与未确认数；新提案/会话/路径代次清除旧标记，原生 hash 不符时停止审核，缺失的新建目标须原生确认不存在；切换预览时明确标记原视图保留，失败与取消区分。保持原生共享文件写入/冲突门禁、显式应用及独立导出。 [3d6cf10](https://github.com/code5m/browser-os/commit/3d6cf1002ddd5fed940522da27249663704ffe81)、[21f5a0b](https://github.com/code5m/browser-os/commit/21f5a0b7f914a1332620ab80db081f8777a2fc02)。
- [x] AGUX-02 源码子项：只投影已有 Run/操作/检查点状态，显示停止请求、未知、待审批、待确认回执和下一操作 ID；定位对应卡片，不执行、不批准；审批标题随真实回执变化；停止状态不覆盖后续操作提示，归档读取先清旧详情并检查会话 ID。 [64a0058](https://github.com/code5m/browser-os/commit/64a00581b2bceb3ab42657389667015fd2082678)、[0f19fd3](https://github.com/code5m/browser-os/commit/0f19fd3923669bde4a6bd70d9aed42b5e73a9c85)、3d6cf10。
- [x] AGUX-03 源码子项：单独下一条草稿，需显式移入输入框再发送；项目+会话内存隔离（最多保留 12 个其他会话草稿，超限阻止丢稿切换）；旧会话续跑通过独立参数发送预设指令，不覆盖现有输入或下一条，不隐式附加草稿上下文；原选模型消失后不自动切换，要求重新选择。[3d6cf10](https://github.com/code5m/browser-os/commit/3d6cf1002ddd5fed940522da27249663704ffe81)、[fe5b4a2](https://github.com/code5m/browser-os/commit/fe5b4a258cf73f2b435dbf5a265ea2bfc00a390d)。
- [ ] AGUX-01/02/03 独立实际 GUI/Provider/重启回归：NOT_RUN。审阅计数是 UI 确认，不是磁盘写入证明，不强制审阅全部后才能显式应用，不保证外部文件在最终原生检查后仍不变；保留既有安全契约。回归夹具 [96927b6](https://github.com/code5m/browser-os/commit/96927b60dfba5ebf2d4c70383e3500e46560fd15)、[0504329](https://github.com/code5m/browser-os/commit/05043299851ce6285d421cdfa72e5f9f73633a4f)。

## 2026-12-05 18:40 北京 · 审批卡可见标题已跟上，读屏区块名称仍待补（dot）

- [ ] **AGUX-02 源码复核 · 原 P1 不变 · 无障碍 · 重要性高 · 难度低。** [当前卡片](https://github.com/code5m/browser-os/blob/f1d9994910eb021186d38d7374dad31226fc2d6d/src/capabilities/agent/ui/CodingOperationReview.vue#L102-L104)可见标题已按运行状态更新，不再重复实施；区块的 `aria-label` 仍只取操作类型。同会话两张同型卡的区块名称相同，且状态变化不反映到该名称；这不代表整张卡都读不出状态，真实读屏未测。[WAI 区块命名](https://www.w3.org/WAI/ARIA/apg/patterns/landmarks/examples/region.html)要求同页区块名称可区分。沿用上面的 Codex 参考和双卡验收：在区块列表区分两张同型卡，使用状态加不敏感短标识，不把参数、路径或回执全文放进名称；状态变化应可读，焦点仍留在原操作。只改显示语义，不执行、批准或重跑请求。独立键盘、读屏验收 NOT_RUN。

## 2026-12-05 · 后续源码整改及状态对账

固定分支 `ci/browseros-v2-final-20261127`。执行：ChatGPT；独立审核待安排。以下 `[x]` 仅标记已经提交的明确源码子项，不是 CODE_PASS。所有编译、自动化、原生、跨平台、安装及实际 GUI/读屏验收 NOT_RUN。历史记录保留，下面覆盖同名源码子项旧状态。

- [x] AGUX-02（P1 / 低 / 高）审批卡区块名称跟随当前审批状态和类型，使用完整会话操作列表中的顺序编号区分同类卡；独立入口回退到短操作 ID，不加入参数或回执正文；仅修改展示语义，不改审批、执行和重试。[8d1aa06](https://github.com/code5m/browser-os/commit/8d1aa065e2021f71ce44d3c09c7f018b602cd236)。
- [ ] AGUX-02 同型双卡、状态变化和实际读屏/焦点验收 NOT_RUN。
- [x] FCTX-12（P1 / 中 / 高）文件/目录右键接入现有 AI 编码工作区：仅发送一个内存路径意图，文件使用已识别最近项目祖先或父目录；经现有视图导航和项目读取 owner，用户确认后打开精确资源，保留脏草稿、待审核变更、恢复、检查点及 MCP 门禁；后续模型、提案、Diff 和显式应用沿用现有编码工作区，不自动发送模型请求或写入。[d7c4c33](https://github.com/code5m/browser-os/commit/d7c4c3387f0784c4a3959b00d5e52c1117db9760)。
- [ ] FCTX-12 真实模型、提案、Diff、文件身份、权限及应用失败恢复完整联动验收 NOT_RUN。FCTX-13 独立构建执行输出、系统剪贴板/跨卷移动、大文件扩展、macOS 原生适配、DBUX-15、TASKUX-08/09、DLUX-06 历史下载、GITUX-02 与性能及跨平台验收仍需处理。


## 2026-12-05 · GPT / TRAE 对话入口与输入框专项（用户明确要求优化）

固定分支 `ci/browseros-v2-final-20261127`，审查基线 `56af43ec341d4ab6655cfd7a724a360bfa66379d`。执行人 ChatGPT；独立复核待安排。以下只冻结明确源码子项，不重复实施 AGUX-01/02/03 或 FCTX-12 的原生执行链路；所有构建、自动化、CI、安装和 GUI 均 NOT_RUN。

- [x] AGUX-04（P0 / 中 / 高）编码及普通对话模型选择、刷新进入输入框；模式选择与聊天指令紧邻，窄窗控件可换行。
- [x] AGUX-05（P0 / 低 / 高）FCTX-12 增量：右键命名为「在此处打开 AI 对话」，确认所选精确路径后聚焦输入框，不自动发送或写入。
- [x] AGUX-06（P0 / 中 / 高）普通聊天明确切换模型时新建会话、保留未发送草稿，不带入旧会话上下文。
- [x] AGUX-07（P0 / 中 / 高）普通聊天刷新时原模型消失或模型标识改变不自动改投，保留会话及草稿，原模型不可用不允许续跑；旧记录查看仍保留。
- [x] AGUX-08（P1 / 中 / 高）Ask、Review、Debug 作为 Plan 任务预设；Build 复用原生生成变更。原检查点仍用原模型及原模式；不新增调试器、原生执行模式或工具权限。
- [x] AGUX-09（P1 / 中 / 高）输入框明确显示实际项目根目录；文件入口默认引用当前文件路径，目录入口不默认引用旧编辑文件，可明确勾选；不自动读取或上传文件内容，不扩大项目根目录。
- [ ] AGUX-04～09 独立验收：新增模式映射及编码输入框回归夹具 NOT_RUN；实际目录与文件焦点、跨项目及引用范围、普通聊天切换及失效、恢复原模型、窄窗、键盘、Provider 与原生审批门禁仍需验证。不可将源码勾选当作 CODE_PASS 或 GUI_PASS。
- [ ] 后续范围：统一普通/编码面板外观与会话入口、@资源选择器、/命令、按模型能力提供思考强度、附件、Skills/MCP 选择、Markdown 安全渲染、独立窗口及多智能体。逐一核实现有能力与权限，未接通不显示成可执行。


## 2026-12-05 · 对话剩余范围第二轮源码交付（第一批）

固定分支 ci/browseros-v2-final-20261127，基线 680bb7c0444ecd50019d05e344f95d14e28829fd。执行 ChatGPT，独立复核未安排。源码交付不等于 CODE_PASS；构建、测试、CI、安装、GUI 全部 NOT_RUN。

- [x] AGUX-11：@已加载项目文件/目录选择、筛选、可移除路径引用；显式编辑器代码选区、8 KiB 限制；指令与上下文 32000 字节前置校验，不自动读取/发送。
- [x] AGUX-12：/ask /plan /build /review /debug /test /explain /summary /solo 任务模板，选择仅改变草稿和现有模式；SOLO 是受控 Build 模板，不是自主运行。自定义任务要求和回答详略使用提示词，不新增权限或真实推理预算参数。
- [x] AGUX-13：用户主动选择 UTF-8 文本/代码附件，8 KiB 限制，拒绝非文本及非法编码；异步结果按会话范围隔离，不自动发送。图片/PDF/Office 未接通。
- [x] AGUX-14：输入框直达 Skills/MCP 原有面板，保留审批和凭据门禁。
- [x] AGUX-15：共享安全 Markdown 子集（标题、粗体、列表、行内及围栏代码、复制），Vue 文本插值，不执行 HTML 或加载外链。新增纯逻辑回归夹具 NOT_RUN。
- [ ] 独立实际验收及后续多会话、布局、真实推理、多模态、独立窗口和多智能体仍开放。


### 第二批 · 会话与布局

基线 3d5ef8ff8947b48c62c6485e8b55604f4e964014，执行 ChatGPT；独立复核待安排；编译、测试、CI、安装与 GUI 全部 NOT_RUN。

- [x] AGUX-10：统一 AI 工作台导航及可访问状态；普通/项目聊天使用共享消息和附件组件。新增项目独立会话，核对原生返回的项目与新会话 ID，已有文字草稿按原会话隔离，存在未处理上下文或原检查点时不隐式丢弃。普通新聊天保留未发送草稿，历史恢复前阻止覆盖未发送草稿。
- [x] AGUX-16：普通及项目会话的已加载摘要筛选（ID、状态、日期），不自动解密全库；原生归档和恢复 Owner 保留。
- [x] AGUX-17：同一工作台内专注聊天/恢复分屏，不销毁已挂载编辑器；Skills/MCP 入口自动恢复分屏。
- [ ] AGUX-18：真实模型思考强度：AiProfile/Provider 当前没有已验证的推理预算契约，现有回答详略只是提示词。仍需原生参数、能力声明与检查点绑定兼容性。
- [ ] AGUX-19：图片、PDF、Office 文档：当前 Provider 与会话 Owner 是文本消息契约；需多模态和本地文档解析，不把文本附件冒充图片支持。
- [ ] AGUX-20：真正 SOLO 自主任务、多智能体调度、可持久化自定义 Agent 及权限隔离：当前 /solo 只是受控 Build 任务模板，保留 Task/Run、审批、检查点语义，未新建平行运行时。
- [ ] AGUX-21：独立原生聊天窗口、跨窗口会话所有权：目前只交付同窗口分屏/专注布局；真实跨窗口需要原生窗口及会话治理。全历史全文索引、跨重启自定义模板亦需单独的加密存储与权限契约。
- [ ] AGUX-10～17 实际验收：添加资源路径无自动读取、快捷指令与分屏切换 UI 夹具；纯逻辑与 UI 夹具均未运行。仍需原生、Provider、跨会话、窄窗、剪贴板及安装版验证。


## 2026-12-05 · 第三轮交互复核与缺陷整改

固定分支 ci/browseros-v2-final-20261127，基线 11b40696ab4553a148ecbac03ce8df624fee5e57。执行 ChatGPT；独立复核待安排。以下只标记明确源码子项，所有测试、构建、CI、安装与实际 GUI 验收 NOT_RUN。

- [x] AGUX-22（P0 / 中 / 高）：会话草稿从文字扩展为显式上下文、模式、自定义要求和回答详略的内存快照；同一项目新建/恢复及切换项目时按项目+会话隔离，切换不默认引用旧编辑文件，不写入浏览器持久存储；原检查点和提供方冲突阻止普通项目/会话切换。
- [x] AGUX-23（P0 / 中 / 高）：普通和编码模型刷新比较实际模型、端点、用途及凭据版本引用，不仅是 ID；原选择变化要求重新明确选择，旧检查点仍由 native fingerprint 核对。
- [x] AGUX-24（P0 / 中 / 高）：附件、Skills、知识库、受控命令输出、MCP 统一有界上下文加入；技能异步回执检查会话代次，工具未结束不发送模型指令；附件读取失效及复制回执检查代次。MCP 超限保留输出与回执，不假报已加入。
- [x] AGUX-25（P1 / 中 / 高）：普通聊天附件独立预览、移除、计数及总消息预算；仅在明确发送时拼入消息，成功后清除完全匹配的草稿与附件；模型切换/新建保留未发送草稿，历史恢复阻止覆盖；回执 ID 不匹配不替换当前会话。
- [ ] AGUX-22～25 新增纯逻辑回归夹具 NOT_RUN；独立 GUI、恢复、Provider 和跨平台验收待执行。
- [ ] AGUX-18～21 仍开放：native AiRequest/AiProfile 与 foundation ModelRequest 现为文本模型契约；真实推理预算和多模态需要贯通 Provider 请求、检查点、历史及凭据隔离。已存在调度器支持已登记 Agent 的文本任务，但不能等同无人值守项目编码或多智能体并行；独立原生窗口及跨窗口所有权须独立实施。现有接口未被假扩展。


### 第三轮追加 · DOCX 正文与运行归属

基线 3dbe66af9570fef48f3e18871405f420e92eef8e，执行 ChatGPT；独立复核待安排，构建、测试、CI、安装和 GUI 全部 NOT_RUN。

- [x] AGUX-19 DOCX 文本子项（P1 / 中 / 高）：用户显式选择最多 2 MiB 的 .docx 文件；只在内存读取 ZIP 的 word/document.xml，校验目录、本地头、CRC、解压上限 256 KiB，禁止 DTD/实体；只提取正文段落与表格中的段落文本，正文超过 8 KiB 明确拒绝；不发送原文件、图片、链接或宏，不自动上传。压缩 DOCX 依赖客户端 DecompressionStream deflate-raw；不支持的客户端明确提示另存文本，未承诺跨平台通过。图片、PDF、其他 Office 格式仍开放。
- [x] AGUX-24/25 追加复核：受控命令输出绑定启动时会话，切换不额外销毁命令面板、不允许跨会话加入旧输出；编码输入框显示最终请求字节数；只有已确认处理状态且原草稿/上下文仍精确匹配才清理本轮数据，失败、中断、取消保留。普通聊天指令和回答要求在历史读取时禁用，计算包含附件的总预算。
- [ ] DOCX 存储 ZIP、CRC、截断、超限、DTD 拒绝回归夹具已新增，NOT_RUN；真实压缩 DOCX、XML 正文、跨平台浏览器兼容、源消息与回执核对待实测。

## 2026-12-05 22:10 北京 · 移除附件后继续用键盘整理草稿（dot）

- [ ] **AGUX-24/25 补验收 · P1 建议 · 交互 / 无障碍 · 重要性中 · 难度低。** [ChatGPT 文件帮助](https://help.openai.com/en/articles/8555545-file-uploads-faq)只作聊天输入处管理附件的产品参考，未实测竞品移除焦点；按 [WAI 键盘焦点指南](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/)核对移除控件之后的连续操作。BrowserOS [普通对话附件列表](https://github.com/code5m/browser-os/blob/9587c41cdd2b7051336baa422608c2fe64312b12/src/capabilities/agent/ui/GeneralChatPanel.vue#L315-L319)与[编码对话上下文列表](https://github.com/code5m/browser-os/blob/9587c41cdd2b7051336baa422608c2fe64312b12/src/capabilities/agent/ui/CodingWorkbench.vue#L949-L958)均按数组序号复用节点、用文件名生成移除按钮名称，点击仅执行 `splice`。同名项无法仅凭移除按钮名称区分；删除最后一项没有显式焦点落点。源码静态核对，不推定所有 WebView 的实际行为；不重复建设附件解析或多模态。
  - **验收（NOT_RUN）：** 普通和编码对话各加入来自两个目录、同名但正文不同的纯文本，再加一份异名文件；用 Tab 定位及 Enter/Space 移除第一项、中间项、最后一项。需要能区分同名项（例如序号或可识别的标签，不展示本机绝对路径），只删目标；焦点优先到后一个移除按钮，其次前一个，没有剩余则到输入框或添加按钮，读屏可获知哪项被移除。不发送、不自动重新读取，不改另一个会话的草稿；并检查正在切换会话时不把焦点抢回旧对话。执行／独立复核待定。

## 2026-12-06 00:40 北京 · 普通聊天切换工作区与停止生成要分开（dot）

- [ ] **AGUX-02 / AGUX-10 补验收 · P1 建议 · 交互 · 重要性高 · 难度中。** [Codex 运行和纠偏](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)只作区分查看进度与主动干预的参考，不假定竞品在切页时的取消行为。BrowserOS [统一工作台](https://github.com/code5m/browser-os/blob/cf47ddf5e2df4d7ab2371a9276465e66549bbf3a/src/capabilities/agent/ui/AgentManagerPanel.vue#L10-L25)用 `v-show` 隐藏普通聊天、保留挂载，同时将 `active` 设为 false；[普通聊天观察器](https://github.com/code5m/browser-os/blob/cf47ddf5e2df4d7ab2371a9276465e66549bbf3a/src/capabilities/agent/ui/GeneralChatPanel.vue#L280-L286)在隐藏且有请求时主动调用停止。这意味着用户查看编码或智能体定义，甚至从文件目录打开编码工作区时，也可能中断普通对话，不只是显式点「停止生成」。单列普通聊天导航，不重做编码审批或下一条草稿。
  - **验收（NOT_RUN）：** 用可控假模型保持聊天流未结束，分别点编码页、定义页及文件右键入口，再返回。允许后台继续时，应只恢复同一运行、草稿和真实回执；若原有契约不许后台继续，则切换前明确说明将停止，并提供留下页内的选择。显式停止应仍绑定原请求，只发一次，并区分请求停止、已停止、未知；检查迟到回执不串会话，不自动重试、不发第二次请求、不扩大批准权限。保留窗口真正关闭时的现有生命周期门禁，不使用外部模型验收。执行／独立复核待定。
