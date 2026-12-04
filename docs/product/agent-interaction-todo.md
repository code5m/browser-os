# BrowserOS 智能体交互竞品 TODO

范围：固定分支 `ci/browseros-v2-final-20261127` 的编码工作台。提出人：dot；登记：2026-12-04，北京时间 22:49。下列为**源码及官方资料对照的提案**，不是安装版验收；全部未批准、未实施、NOT_RUN。认领、决策和审核走[总入口](agent-intake-todo.md)，已有验证记录见[智能体验收](../tasks/browseros-agent-acceptance-todo.md)。

## 首批差异

- [ ] **AGUX-01 · P1 · 重要性高 · 难度中：跨文件审阅进度与应用前总览。** [Codex 的改动文件列表和行内反馈](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)和 [Cursor 的 Agent 审阅](https://cursor.com/guides/ai-code-review)供参考。BrowserOS 已能打开单文件 Diff、整批应用或导出独立变更集；[待审列表](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L733-L737)只显示路径和数量，不区分未看、已看、需复核，[应用入口](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L598-L619)也已有草稿/失效保护，不重做。建议增加「已审 N/M」、改动摘要、下一未审文件、将应用的文件与位置；旧提案内容或路径变动立即撤销已审标记。首期不增加按行直接写入、不取消确认或整批冲突门禁。**验收**：3 个合成文件，查看 1 个仍能清楚看到 2 个未看；改动失效后不保留旧审核结论；预览、切换与导出均不会应用变更；最终仍需显式确认。
- [ ] **AGUX-02 · P1 · 重要性高 · 难度中：让本轮停在哪一步一眼可见。** 参考 [TRAE SOLO 的工作进度视图](https://www.trae.ai/blog/product_solo)和 [Codex 的进度与审批](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)。BrowserOS 已分别显示流式预览、操作审批、未知结果、从检查点继续；[会话区与页脚](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L733-L743)把这些分散在对话、列表和底部。建议给当前 Run 一个固定状态条和唯一下一步入口（规划／执行中／等待批准／待查看变更／停止已请求／结果待核对），只投影原有回执，不创造另一套执行状态。**验收**：模拟一次待批操作和一次超时，能定位当前阻塞和对应卡片；未知不显示成功，不自动重试；换工作区或迟到回包不得改写当前状态。
- [ ] **AGUX-03 · P2 · 重要性中 · 难度中：运行中存一条「下一条草稿」，不悄悄发送。** [Codex 区分运行中纠偏和稍后发送](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)。BrowserOS [发送门禁](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L528-L542)已阻止并发请求及绕过待审步骤，[输入区](https://github.com/code5m/browser-os/blob/cc64992f493bf1213e4af1dc800551d80e5008f0/src/capabilities/agent/ui/CodingWorkbench.vue#L735-L741)仍支持编辑文字、显式发送；不重做已修的输入保留和取消逻辑。建议把普通草稿和明确标记的下一条分开，显示归属项目和会话，允许改删；等本轮结束并处理待审事项后，由人再次点发送。首期只记当前窗口，不自动发、不随项目切换带走。**验收**：A 运行时写 B，取消或审批不发送 B；回到原会话仍可编辑草稿；换项目不泄露；显式发送一次只产生一个新 Run。

三项执行人、独立复核人、完成时间均待登记。优先 AGUX-01 和 AGUX-02，先用合成工作区验收，不扩大文件、命令、浏览器或 MCP 权限。

## 2026-12-04 23:10 北京 · 证据补充（dot）

- **AGUX-02 审批定位补验收。** 参考 [Codex 对审批范围的呈现](https://developers.openai.com/blog/mastering-codex-remote-for-engineering)。[BrowserOS 对话](https://github.com/code5m/browser-os/blob/bfaf44351a2a23afc06a1997720735b3b7c2b4b6/src/capabilities/agent/ui/CodingWorkbench.vue#L735-L743)当前分屏展示工具消息、独立审批卡及会话状态；[审批卡](https://github.com/code5m/browser-os/blob/bfaf44351a2a23afc06a1997720735b3b7c2b4b6/src/capabilities/agent/ui/CodingOperationReview.vue#L104-L113)已有实际请求参数、未知结果和原生回执等保护。补验收：同一 Run 有两笔同类型操作时，焦点从状态条或工具消息应能定位唯一对应卡和回执；有权限的真实成功、拒绝、结果待核对均不串到另一项。定位只读，绝不批准、扩大授权或重放；复用已有原生操作 ID。NOT_RUN。
