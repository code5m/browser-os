# BrowserOS 固定分支 TODO 对账与剩余验收（2026-12-04）

分支：`ci/browseros-v2-final-20261127`。来源：[总入口](agent-intake-todo.md)、[数据库 TODO](database-grid-parity-todo.md)、[Git TODO](git-ui-parity-todo.md)、[性能 TODO](../engineering/PERFORMANCE-P0-P2-TODO.md)、[跨平台契约](../engineering/CROSS-OS-CONTRACT.md)、[Agent 验收](../tasks/browseros-agent-acceptance-todo.md)、[历史需求](../../后续需求TODO.md)。

用户要求全部完成并防止重复修改。此轮交付是增量源码候选和对账，**不是正式结案**。源码核对基线 `6da4363541f5b7f312ce9073a0f3943ca6bd3af4`；当前提交补充记录面板、文件树分批与刷新请求代次。所有新源码的编译、测试、CI、GUI、安装和性能实测均 NOT_RUN。未启动 CI，不改变权限、发布闸门和冻结原生边界。

## 1. 界面工作

| 专项 | 当前范围 | 剩余范围 |
|---|---|---|
| DBUX-01～11 | 11/11 主项有候选；筛选/多列排序、草稿/事务、导出、列布局、值和记录、分页、SQL 来源、DEFAULT、对象树 | DBUX-08 查询与表数据（含新增草稿）统一宽表分页预算已接通，性能实测与是否需要进一步虚拟化；DBUX-11 对象树语义与 roving 焦点已接通；DBUX-03 网格焦点和键鼠/各视图一致性仍需独立验收。列布局仅本会话保存；不假称跨重启持久化 |
| GITUX-01～11 | 11/11 主项有候选；分支起点、冲突、精确哈希、原生历史筛选、整仓 Stash、提交检查、紧凑/键盘布局、Push 明细、跨页比较、无效偏好；只读 Rebase 计划 | GITUX-02 Linux 实际交互式执行候选已接通，Windows/macOS 仅演练，跨平台和冲突恢复未验收；GITUX-07 配置元数据与逐 Hook Trace2 观察回执已接通，未观察不推断实际跳过，真实兼容性待验收；GITUX-09 显式远端实查与源/目标票据复核已接通，真实远端及所有主项独立验收 |
| 图解 | 两张 SVG 与 22 项中文说明已提交 | 会话原始两张 PNG 字节未传入仓库，不重复绘制 |

本轮源码链：[6f97f97](https://github.com/code5m/browser-os/commit/6f97f972b948d78187078944de48223a0977a898)、[a7a4e0d](https://github.com/code5m/browser-os/commit/a7a4e0da14f754f1f37ff71fccf1d59891519615)、[7437834](https://github.com/code5m/browser-os/commit/7437834d25b05b8dcc56605638e5141556bc566f)、[6d059d0](https://github.com/code5m/browser-os/commit/6d059d0ddcd713f0eab7daee5621b5fcc2b007b9)、[6da4363](https://github.com/code5m/browser-os/commit/6da4363541f5b7f312ce9073a0f3943ca6bd3af4)、本对账所在提交。冻结的是已有源码范围；真实缺陷经复现和审批可定点返修。

## 2. PERF-01～10 旧清单对账

以下明确区分当前源码直接核对与 10 月历史实现记录；不复制派发，不在缺少证据时声称全部实现。

| ID | 已有实现或当前证据 | 剩余范围（全部未结案） |
|---|---|---|
| PERF-01 | 当前 `src-tauri/src/bridge/grid_runtime.rs` 已有 create_grid/close_grid/grid_open/grid_position 异步入口 | 核对阻塞隔离、跨平台调度与真机响应 |
| PERF-02 | 当前 tab_runtime.rs O(N) 聚合、750ms renderer 身份缓存；补充未知 RSS 与 owner 变化保护、状态栏旧值标记 | 真机 RSS/工作集与系统工具比对；PID 复用与采样误差仍待验收，RSS 不等于 PSS |
| PERF-03 | 当前 `src/capabilities/grid/composables/useGridHost.ts` pending Map、latest-only、单飞、requestAnimationFrame 和代次 | 跨布局重启、缩放、错误及 p95 |
| PERF-04 | 当前 Linux/Windows Grid process、生命周期 owner 与原生关闭/shutdown 路径已核对 | 真机生命周期、子进程回收及重复建关验证 |
| PERF-05 | 当前 `src-tauri/src/capabilities/agent/coding_lsp.rs` MAX_CACHED_SESSIONS=2、TTL=300s、后台回收 | Linux/Windows 隔离语义、跨工作区、失败驱逐、诊断与真实客户端回归 |
| PERF-06 | 当前 `src/capabilities/agent/ui/CodingCodeEditor.vue` setModel 复用；`model/codingEditorServices.mjs` setEagerModelSync(false)、syncOpenScriptModels | 验证打开/关闭模型同步、诊断一致性与资源释放；不重复实现关闭 eager sync |
| PERF-07 | 原有 Agent tree_page 与加载更多；工作区树全树 viewport 虚拟滚动、原分批退路、定位、请求合并与刷新代次保护 | 原生目录 IO 与并发刷新、1 万文件真机指标、定位/拖拽/键盘回归 |
| PERF-08 | 当前 coding/session/workspace 锁、execution_owner 以及 Rig 有界 unary transport 已核对 | 逐 Provider 的流式支持/有界并发/取消、实际审批和恢复；不新增第二执行 runtime |
| PERF-09 | 自适应窗口、批量预算、策略代次和 Linux/Windows Grid 空白页限制已定位 | 媒体/草稿/焦点、恢复竞态、真实内存回落；不得放宽安全边界 |
| PERF-10 | 当前 `.github/workflows/browseros-sustained-performance.yml` 有手工入口 | 无本 SHA 安装版 5/30 分钟数据；不触发工作流、不改门禁，不从旧分支复制 PASS |

PERF-02/04/08/09 中未核实部分须先对账；现有实现不得当作空白需求。10 项全部保留原编号，不勾结案。

## 3. 原生、安装、Agent 与历史需求

- 跨平台 OS01～OS20：仍按原矩阵逐平台记录。Windows/Linux 真实环境和 macOS 能力分别核对，不以 Windows/Linux 支持推断 macOS 已实现。没有同一冻结 SHA 的实际证据就标 NOT_RUN。
- Agent：10 月 SenseNova 原生合成夹具证据保留，不等于当前版本 GUI 真实审批、命令执行与恢复通过；使用独立虚构工作区核对模型、MCP、技能、知识、待审 Diff、实际应用和会话恢复，必要授权单独办理。
- 历史 15 个需求模块：已建立 [15/15 主模块源码映射](legacy-todo-mapping-20261204.md)，不重派现有实现；原始子项完整性、待决策范围和真实验收仍须保留，不能按映射认定功能结案。
- 安装版与性能：须在用户授权的真实环境验收，编译/测试/打包/安装未执行；禁止伪造截图或使用模拟结果冒充实机。
- 原始 PNG：原始二进制没有可用上传链路；已完成 SVG 说明继续保留，原图附件待补录。

## 4. 认领及最终关闭

下次 Agent 开始前先读取固定分支 HEAD、本页和专项状态。只认领明确未交付范围；已有源码只做审核与验收。结案记录必须包含实际人、时间、提交 SHA、测试/GUI/安装/性能证据及结论。若失败，登记可复现步骤与定点修复范围，不能直接重做整个模块。任何历史通过状态不得替代当前版本验收；冻结不等于禁修真实缺陷。

## 2026-12-04 后续整改：DBUX-03 / DBUX-08 / DBUX-11

基线 `35c844f4a37f1776d916e094796c976eae1d06a7`。本提交补充三个明确剩余源码事项；禁止重复实施，独立审核和 GUI/性能验收仍 NOT_RUN。

| 编号 | 本次实际源码 | 尚需核验 |
| --- | --- | --- |
| DBUX-03 | 两种结果/表数据网格统一单一数据格 Tab 入口；方向键及 Home/End、Ctrl+Home/End；不劫持内部输入或工具栏；转置和树视图跟随可见列 | 焦点恢复、跨页及真实键鼠/辅助技术回归 |
| DBUX-08 | 查询结果宽表按照 4096 数据格预算自动缩减实际分页行数，保留用户选择的上限和完整已读数据范围，界面明示实际页容量 | 真实宽表性能、表数据草稿与渲染成本；不是虚拟滚动 |
| DBUX-11 | 活动连接内独立对象树语义、嵌套分组、单一 roving tabindex、父子移动及同名表/视图独立焦点 ID；连接按钮保留普通列表语义 | Windows/Linux 实际键鼠、读屏、切换数据源和搜索验收 |

未新增原生能力、权限、SQL 查询、写入或发布操作；未执行构建、测试或 CI。新增纯逻辑测试候选。

## PERF-07 后续实施（2026-12-04）

基线 `f260fae501c9a1e5b8552c60015fd8b6f39fc2be`。在此前每目录 200 节点分批与请求代次保护基础上，工作区文件树默认采用全树可见节点投影 + 34px 固定行高 + viewport/overscan 虚拟渲染，保持已展开目录、定位和原 FileTreeNode 的菜单/拖拽/打开逻辑；拖拽源额外挂载以免滚动时被卸载。提供原分批模式作为显式退路，150000 个可见节点上限明确提示；不改变 native listDir、文件权限或 Agent tree_page。纯逻辑新增 10001 子项夹具、窗口范围、拖拽固定和折叠/加载状态测试，尚未执行。全树虚拟渲染候选已交付，不重复实施；真实万级节点滚动、拖拽、定位、键盘焦点、两平台 WebView、内存和原生 IO/并发刷新验收 NOT_RUN。

## GITUX-07 / GITUX-09 后续实施（2026-12-04）

基线 `0b0a0ed237c2bcea8102f15cf2cc99abd907a51f`。已提交：
- GITUX-09：保留本地预览入口，增加明确的「联网核实远端并重新预览」；原生按当前 symbolic HEAD 的完整 ref 执行只读 ls-remote（不 fetch、不改远端），区分远端分支不存在、远端 SHA、本地缺对象、分歧及上限；仅接受单一且与 fetch 一致的 origin 地址，拒绝镜像模式。新票据绑定实时远端 SHA、源、提交清单和端点摘要；确认时再次核实并复查本地指纹，不完整实时预览拒绝执行。保持原普通 Push、不新增强推；两次远端操作不是原子 CAS，服务器仍可能变化。未实际联网执行或测试。
- GITUX-07：在提交检查面板显式核对固定 5 个 Hook 的配置元数据，已配置、未配置、Unix 非可执行、未知区分；仅检查授权仓库内目录，不返回路径或脚本内容、不执行 Hook。实际逐 Hook 运行状态尚未接通，不把整体提交成功、文件存在或非可执行推断为真实通过、失败、跳过。
- GITUX-02：继续保持交互式变基演练与真正执行区分。现有 Windows apply 后端兼容限制、可审查 sequence editor 机制和冲突恢复尚缺实际验证；不以普通 rebase 冒充交互式执行。

新增解析和 Hook 元数据合成仓库测试候选。编译、测试、CI、真实远端/GUI 均 NOT_RUN，已提交范围禁止重复实施。

## 补充静态复核与修正（2026-12-04）

基线 `dfe297cba0c72d18771675dff144f07ffa98624f`。实时核实的普通 Push 改用票据中固定源 SHA 与完整目标 ref（禁用 force、follow-tags 与递归子模块推送，不跳过已有 hook），再次核验结束后检查票据有效期和取消请求；仍不承诺远端读取与 Push 原子化。文件树固定拖拽源之外也固定键盘焦点节点，并支持上下/Home/End 跨虚拟窗口导航，拖拽结束清除旧目标；数据库对象树鼠标折叠将焦点回到父项。对应纯逻辑/原生测试候选已补充，未执行。上述已提交范围不重复实施。

## GITUX-07 原生逐 Hook 回执补充（2026-12-04）

基线 `4e9413ef3b44c18d5db441bd9bdb56f9a71b41ea`。复用既有 Git commit/amend 进程，显式收集 Git Trace2 直接子进程事件；以 sid、child_id 和固定 Hook 名称关联 start/exit，实际退出码 0 / 非 0 分别展示；本次未观察到、配置未配置/不可执行、遥测不完整分别展示。仅返回有限状态与观察次数，禁止回传原始事件、路径、argv 或脚本内容，不写遥测文件，不额外运行 Hook，不改变原提交权限/门禁。stderr 达容量后继续排空，避免关闭管道影响真实结果。未观察到不能认定为确实跳过；不把不完整事件或整体提交结果冒充单 Hook PASS。新增合成事件回归（含嵌套 SID、丢失 exit、截断），NOT_RUN。实际 Windows/Linux Git Trace2 兼容、真实失败保留选区和安装版 GUI 待验收，不再重复实施本次已提交范围。

## PERF-02 资源采样准确性补充（2026-12-04）

基线 `5e926a8b93fd21663d89191ad6ebe0aeb7f0ba44`。当前 tab_runtime.rs 已有 O(N) 进程树汇总、阻塞线程池、750ms 缓存及 RendererProcess 身份（含 spawn_epoch）。此次修正 Linux/Windows RSS 读取失败被当作 0 的语义：未知子树不返回已知总量，确实测得的 0 与缺失区分；不完整循环不冒充完成树。扫描期间原生 owner 变化时有限重试一次，再失败返回错误，不把旧拓扑统计冒充当前；blocking 路径变化时标为未知。状态栏保留最后样本但醒目标记旧值和收到时间，隐藏/失败不显示实时低内存预警。增加合成缺失值/循环回归，NOT_RUN。未改变休眠、WebView/GTK 或进程终止策略。RSS 仍非 PSS，系统进程采样仍非原子快照，无法保证任意外部 PID 重用识别；需真实 Windows/Linux 与系统工具比对。本次已提交范围不重复实施。

## DBUX-08 宽表草稿分页补齐（2026-12-04）

基线 `fbf34bf0f003dfc0ad2ac53745f81aa229d20146`。表数据编辑器原来只对原始行分页，最多 100 条新增草稿全部渲染在第一页，宽表预算未覆盖。现复用已有数据格预算，把已读原始行与新增草稿统一按批内多页展示；原始行排在前、草稿排在后，所有行可达，编辑中不允许切页或导入，新增/导入后定位草稿页；记录、转置、树形和文本视图使用同一页数据，文本遵守可见列。当前页导出仍仅原始已读行，完整批次和勾选范围不缩水，未增加查询或写入。新增合成 100 原始行 + 100 草稿、128 列测试，未执行。用户所选每页容量作为上限；单行超过 4096 列时仍保留该行，预算非绝对硬限。继续评估实机是否需要数据库行/列虚拟化，不把分批当作实测性能通过。禁止重复实施上述范围，NOT_RUN。

## GITUX-02 实际交互式变基执行候选（2026-12-04）

基线 `bc2bf903e142a8ec2fd3464b0ff8da6634fc6173`。在原只读计划之外，Linux 新增实际交互式变基候选，复用原 git_studio_preview/confirm、原生仓库 owner 和既有进程管理；不改变普通 rebase 的 apply 后端，不新增命令/ACL。原生核对干净工作树、源分支/HEAD/目标 SHA、完整待改写提交集合、全部本地远端跟踪引用（包含较早提交的发布判定）、无 merge、计划大小及动作顺序。确认票据固定真实逐条计划；仅固定 sequence editor 加已验证数据生成 todo，reword 内容转为八进制字节后进入固定 amend 命令，不接受任意 shell 指令，不跳过 Hook；squash 采用 Git 的合并说明。Git 自有冲突状态/继续/中止，不自动推送或自动回滚；检查最终状态、目标祖先、分支及提交数，拒绝仅凭退出 0 宣称完成。全部 drop 不支持；单次最多 100 提交、16KB 改写说明。Git 旧版本不支持选项时应明确失败。

**Windows/macOS 仍仅演练**，此前 Windows merge 后端已知故障不能凭未运行候选消除。Linux 执行候选尚未编译、实际执行、冲突恢复和 GUI 验证；本地远端跟踪不等于实时发布状态，外部 Git 进程也可能产生竞态，不能当作跨进程原子锁。新增临时仓库 reorder/reword 合成回归（含 shell 字符字面量），NOT_RUN。已交付 Linux 源码范围不重复实施。

附带修复 GITUX-07：提交失败后刷新不再吞掉本次失败提示；提交后推送预览仅由真实成功回执触发，不因 refresh 清空错误而误触发。现有提交检查与 Hook 回执保持；真实失败与选区验收 NOT_RUN。

## 历史及性能 owner 索引补充

[历史 15 项需求映射](legacy-todo-mapping-20261204.md)；[性能 owner 核对](../engineering/PERFORMANCE-P0-P2-TODO.md)。四次实际源码候选提交加本次文档对账均不代表实际验收完成。真实设备离线，本轮未构建、测试、安装或执行 CI；旧记录作为历史保留。

## DBUX-03 / DBUX-08 宽表交互成本补充（2026-12-04）

基线 `f83ea297008edd44cc52354190ae9e4da83a6895`。静态复核确认原方向键每次扫描整个 tbody 所有数据格，focusin 又扫描全部数据格，宽表布局归一化使用重复线性 includes，折叠 Tree 仍创建所有字段 DOM。此次方向键仅查当前行和目标行（空行才继续查找），focusin 只更新前后两个 Tab 停靠格；布局查重及可见列判断改 Set；查询结果和表数据树形记录展开时才创建字段 DOM，分页/筛选/换结果清空展开态，查询表行以原始行索引标识。保留现有列顺序、固定列、草稿、导出与原生查询/权限语义。新增 50×128 导航访问次数、4096 列布局及展开态测试候选（NOT_RUN）。不是二维虚拟滚动或实际帧率证据；真实宽表性能和辅助技术验收仍未运行。已交付范围禁止重复实施。

## PERF-06 Monaco 生命周期与异步模型同步补充（2026-12-04）

基线 `56776a815a7f10416f92b07a49c893e7242042c1`。静态确认旧编辑器在异步语言服务加载前可能仍绑定待淘汰模型；首次异步 import 完成后未检查已卸载就注册全局 Monaco provider / marker listener；worker 同步先捕获 URI，再等待注册，可能向过期代次提交已关闭模型。此次先解绑再回收，保留编辑器实例复用，owner 外部值回填不触发草稿回写；初始化、模型同步和诊断按当前 owner/挂载代次失效，检查已 dispose；最后释放在清理 finally 执行。新增实际 Monaco 浏览器夹具早卸载、快速 TS/JS 切换、最后 worker 回收断言（NOT_RUN）。不新增语言进程、外部包下载或权限，既有 Monaco 真实客户端/跨平台验证仍未执行，禁止重复实施。

## GITUX-09 推送确认闸门补齐（2026-12-04）

基线 `1b20df6f33d213ad5e8f6da6616c8a55e43f12f4`。静态复核发现旧本地预览仍可直接确认，原生保留 `git push origin HEAD` 旁路，可能绕过实际待发清单与精确 SHA/ref 约束；远程 IPC 抛错会一直显示执行中，成功文案也早于实际刷新。本次保留离线本地预览，实际确认必须显式联网核实、完整清单且精确源/目标；原生 confirm 和 execute 两层拒绝本地-only/缺失票据，移除动态 HEAD 旁路，仍为非强推单 ref。UI 展示 review / executing / success / error / unknown，未知结果不自动重试，成功与刷新成功分开，仓库切换代次核对。已知限制：现有实时清单最多 100 笔，超限需另行批准分页扩容或按适用流程推送；网络不通则本工作台不执行 Push。远端最终核验与服务器实际接收仍不是原子操作。新增真实模型辅助函数与原生票据负例，NOT_RUN。此处只改 GitStudio，未改变旧独立同步能力、权限或 CI。禁止重复实施上述范围。

## PERF-08 / Agent 运行回执与取消交互补充（2026-12-04）

基线 `2546b366241781ebb4e39f7b0cc9d9588abe2cb2`。静态确认 CodingWorkbench 仅对 session 事件检查项目代次，delta/error 可在同项目旧 Run 终止后迟到；取消回执无 Run 代次且重复点击可覆盖新状态，异常恢复可能以空 ID 查询，成功回执会清空运行期间新输入。本次全部 stream 事件与取消响应按项目代次 + Run ID + 活动态核验，取消采用请求中/已请求/未知状态，明确等原生终态，不重复启动；未知取消允许重请求同一 Run；不以空会话 ID 恢复，不自动重试/批准；终态清空临时预览、保留运行期间新草稿，错误不回显流式原始异常。实时预览上限 64 KiB UTF-8，截断仅影响界面预览，不影响已持久化会话。新增 UTF-8 容量、迟到 delta/error、取消回执交错夹具（NOT_RUN）。Rig unary 不伪称 SSE；真实 Provider、桌面审批、执行与恢复仍未验收，禁止重复实施已交付范围。

## GITUX-02 变基计划写入及恢复票据补充（2026-12-04）

基线 `3f5705acf623bce8dd827ec6813dc41116603f7e`。Linux 交互式 Rebase 增加 sequence editor 成功写入的单次观察回执；仅 Git 退出 0、无真实计划观察时不宣称完成（该回执非安全认证）。继续/中止预览和执行额外绑定当前 Git owner 的固定 rebase-merge / rebase-apply 元数据摘要；使用共享受限读取，不返回 todo/消息原文。外部 edit-todo 等变化会使旧票据失效，继续/中止还须核对 Clean 状态才能报成功。新增真实临时仓库冲突、禁止未解决继续、外部改 todo 失效、中止恢复 HEAD、解决后继续测试候选（NOT_RUN）。普通 rebase apply 后端不变；仍不启用 Windows 已知 merge 兼容故障路径、不把 macOS 预适配当已支持；这些平台需要真实 Git 和客户端证据。本次源码范围不重复实施。

## 本轮静态对账补充（2026-12-04）

基线 `b4b502ef866a004df788af0e1b46b5e858655d83`。旧 merge/rebase/cherry-pick 继续操作共用回归夹具改为传入 validate 生成的实际票据；apply patch 读取上限与工作树单文件 8 MiB 预算一致，其余恢复元数据保持 1 MiB；超限仍明确拒绝，不放宽路径验证。测试未执行。主状态表更新为当前交付范围；早期记录是历史，不作为重复派发依据。

本轮五次源码提交：

- `56776a8` DBUX-03/08：宽表键盘导航与惰性树渲染。
- `1b20df6` PERF-06：Monaco owner 代次与回收。
- `2546b36` GITUX-09：实时核验推送闸门。
- `3f5705a` PERF-08：Run 流式预览与取消代次。
- `b4b502e` GITUX-02：变基写入观察与恢复票据。

独立验收状态：NOT_RUN。Windows/macOS 交互式 Rebase、真实数据库与资源性能、Agent 真模型审批执行/恢复及跨平台安装仍未结案；禁止将本次源码提交或测试夹具当作实际通过。设备离线，未运行编译、测试、CI、安装或真实远端推送测试。


## 2026-12-04 下载与定时任务体验整改（用户明确要求）

统一分支 `ci/browseros-v2-final-20261127`。以下勾选只代表对应**源码范围已交付**，不等于 CODE_PASS、GUI_PASS 或正式结案。真实运行、跨平台与安装验收均 NOT_RUN。禁止重复实施已提交范围，复核发现真实缺陷时只重新打开对应子项。

| ID | 源码状态与证据 | 剩余验收或范围 |
|---|---|---|
| DLUX-01 | [x] 圆形下载图标移至右侧、明暗主题、焦点、Esc 收起：[2af3aa4](https://github.com/code5m/browser-os/commit/2af3aa4510c1c609e67a1607753e2e1a40820ec4) | 普通/紧凑窗口和真机 GUI |
| DLUX-02 | [x] Chrome 风格正常布局流卡片、来源选择和诊断折叠，同上 | WebView 实际几何同步；全宿主聚合仍待设计 |
| DLUX-03 | [x] 文件图标、名称、字节格式化、真实确定进度，同上 | 原生进度/未知值验收 |
| DLUX-04 | [x] 按原生 controls 呈现暂停/继续/取消；保留二次确认，同上 | 各平台实际支持不同，不模拟 WebKitGTK 暂停/继续 |
| DLUX-05 | [x] 当前任务与手动保存历史的文件名搜索，同上 | 自动持久历史不在本次已交付范围 |
| DLUX-06 | [ ] 打开文件/文件夹 | 原生现有 DTO 仅安全文件名、无受信任完整目标路径；须新增可验证的原生授权契约后实施，不拼接猜测路径 |
| DLUX-07 | [x] 面板打开且所选来源有下载中任务时 2 秒有限轮询，单飞、隐藏/确认/失败停止；同上 | 所有宿主实时聚合、下载开始事件和原生终态验收 |
| DLUX-08 | [x] 下载明暗色、键盘和窄窗样式候选，同上 | 实际键鼠/布局和读屏 |
| TASKUX-01 | [x] 简洁任务管理与创建页面：[456f01f](https://github.com/code5m/browser-os/commit/456f01fa7a22f73bdfe3bbe0108d9f7bbd276abc)、[6e202cb](https://github.com/code5m/browser-os/commit/6e202cbf4b4e4732b20c6569ae412850fc58b32c) | GUI/主题/尺寸 |
| TASKUX-02 | [x] 全部/启用/暂停、搜索、删除回执不明不移除：[456f01f](https://github.com/code5m/browser-os/commit/456f01fa7a22f73bdfe3bbe0108d9f7bbd276abc)、[9afdb8a](https://github.com/code5m/browser-os/commit/9afdb8ae776f039809e8f3129a04cd79581735b0) | 真机启停与删除 |
| TASKUX-03 | [x] 有界中文时间短句生成草稿：[b2256a2](https://github.com/code5m/browser-os/commit/b2256a22346c79089622decd243d5a82058ed840)、[6e202cb](https://github.com/code5m/browser-os/commit/6e202cbf4b4e4732b20c6569ae412850fc58b32c) | 完整自然语言任务理解不等于时间解析；自由指令与 Agent 执行待实现 |
| TASKUX-04 | [x] 每天、工作日、每周、时间选择及显式应用预览，同上 | 时区/DST/实际调度 |
| TASKUX-05 | [x] 既有任务名称、目标、非敏感参数、计划和高级设置编辑界面，6e202cb | 自由 Agent 指令字段及执行契约未实现 |
| TASKUX-06 | [x] 真实下次执行回执、本机时区/绝对时间展示，b2256a2、456f01f | 不是任意时区选择；跨时区与 DST 真机回归 |
| TASKUX-07 | [x] 手工运行单飞、目标历史代次和加载/失败/空状态，9afdb8a、[f33920d](https://github.com/code5m/browser-os/commit/f33920d70e9faf69a2b8790c0111942c0858efde) | 后端仅已有 task_list 数组及目标 script-runs；真正按 task_id 的跨重启历史、终态与取消仍需原生接口 |
| TASKUX-08 | [ ] Agent 定时执行 | 现有唯一 scheduler 只支持脚本/命令；需审查并扩展既有 Agent execution owner 与无人值守审批，不建立第二执行器 |
| TASKUX-09 | [ ] 完整任务结果/通知 | 已有会话手工回执/按目标历史，不是持久 task_id 结果；通知及结果回执需原生契约，禁止模拟 |
| TASKUX-10 | [x] 高级 Cron/补跑/重试/超时折叠，错误范围校验与受限 Cron 文案，b2256a2、6e202cb | 真实调度、参数边界、失败补偿和夏令时 |

新增任务逻辑回归候选：[cd29235](https://github.com/code5m/browser-os/commit/cd29235958911f036fad763284d51e82aefb3c73)（时间短句、拒绝非法输入、手工运行单飞、删除失败及历史迟到），NOT_RUN。全部源码均未运行编译、自动化、GUI、安装及 CI。OS12、历史模块 11、Agent 真实执行等旧清单验收维持未关闭；不得把本次前端范围标为完整竞品等价。


### TASKUX-06/07/09 · 原生结果链路补齐（后续源码交付）

- [x] TASKUX-06：编辑任务保留原生 scheduler 持久水位 `last_fired_at`，同计划编辑不覆盖原有 next_run_at，修改触发方式或显式重新启用时计算展示时间：[6577999](https://github.com/code5m/browser-os/commit/657799931a1d8bb83b31c4ae3c0671cd5e4988b0)。不宣称已修复重新启用/更换触发器后的所有错过时刻、旧重试归属与 DST 语义，须进一步实机验证。
- [x] TASKUX-07：按既有 A6 §6，原生 `task_list` 在原锁与原来源检查下附带最近最多 500 条 `task-runs.json` 原生回执。失败返回独立 history_error；失败原因采用明确白名单，其他内容统一脱敏。前端接受旧数组及新复合响应，按 task_id 分组，以原生持久回执替换同 Run 即时快照，读取失败不冒充空历史。证据：6577999、[50eaba1](https://github.com/code5m/browser-os/commit/50eaba14622db3e8af63d4719fa42f568d7d12b5)、[ae20eaf](https://github.com/code5m/browser-os/commit/ae20eaf61c6e2babf4b6727032469d60cb5de0e2)、[0d562ae](https://github.com/code5m/browser-os/commit/0d562ae088880088ba7e49b01fb47ec6b8d14f0e)、[6b843a8](https://github.com/code5m/browser-os/commit/6b843a8ce57c302af55b274514c015bf9f1ba310)。
- [x] TASKUX-09（应用内结果子项）：精确任务历史、开始/结束时间、退出码、持久/即时状态区别、按 run_id 关联的受限输出预览及最近终态结果提示。任务页面显示时每 60 秒有条件查询原生回执，不触发任务；[8f5fac2](https://github.com/code5m/browser-os/commit/8f5fac273093a65e4638b0a66fd188380d2c1646)、[67bcf42](https://github.com/code5m/browser-os/commit/67bcf4295df9dda40f2ed22262ffe3796e2da756)。
- [ ] TASKUX-09（剩余）：操作系统通知、应用关闭后通知、跨设备通知和交付确认未实现；不能把应用内结果提示冒充通知送达。TASKUX-08 Agent 定时执行及 DLUX-06 可信下载路径操作仍未交付。独立任务取消入口和旧运行未知状态恢复仍需明确安全契约。
- [ ] 所有回归及正式验收 NOT_RUN：Rust 合成水位/历史上限/脱敏测试已加入；前端持久回执去重、旧数组兼容及读失败测试：[f9aab46](https://github.com/code5m/browser-os/commit/f9aab46cf8c3c67b96af119505b2215cb34b443d)。既有未知命令变异测试锚点适配返回类型：[5acc7a1](https://github.com/code5m/browser-os/commit/5acc7a1555c9408deed362c174c45b0fa063aa73)，未取消门禁或放宽判定。仍使用原五条 task 命令、同一 scheduler、原 ACL 和权限；未运行 CI、编译、安装或真实任务。

上表早期 TASKUX-07「无精确持久历史」和 TASKUX-09「仅目标历史」描述为历史，以上述后续源码证据为准。

## 2026-12-04 构建日志专项 BUILD-01～09（固定分支增量）

用户原始日志显示 Vite 2m43s；历史 JS 1014.65 kB、Monaco iconLabel 919.00 kB、tsMode 581.80 kB、editor.api 564.38 kB；GLib 34 条、portable-pty 2 条警告。Rust 日志停在 794/795，未给出最终成功回执或源 commit。以下为当前固定分支真实源码提交，非已完成编译的证明。历史候选 `400d204` 未直接发布；并发分支变化及 GitHub 原子 ref 更新故障后，使用带 blob SHA 的增量更新，保留下载/定时任务及其他并发修改。

| ID | 已交付源码（禁止重复实施） | 尚需验收或处理 |
| --- | --- | --- |
| BUILD-01 | [598c802](https://github.com/code5m/browser-os/commit/598c802c8cce596e0dcb7dde77ee5bc9b359e447) 全量 Git 历史改为内容哈希紧凑 JSON，按需读取，兼容旧导出；[115a9a7](https://github.com/code5m/browser-os/commit/115a9a7bd64ebd671fdff0cfad75b64cf7e79284) roundtrip、资产和开发模式回归 | Windows/Linux 安装版同源本地资源读取、总字节与耗时 NOT_RUN |
| BUILD-02 | [beb9ad2](https://github.com/code5m/browser-os/commit/beb9ad2a74cbd9bc0c52e02d75b68516ac603b75) 浅响应式、空搜索不复制、详情懒渲染、分页与搜索重置展开态 | 历史完整性、GUI、键鼠及失败重试 NOT_RUN |
| BUILD-03 | [2dc6a8c](https://github.com/code5m/browser-os/commit/2dc6a8c11fa1dc983a7485c795bb84341bf3a71f)、[a263fe8](https://github.com/code5m/browser-os/commit/a263fe81dda456f05026f4866dcb782333ce8945) 赋值及三个 Binding 内部接口可见性修正 | Rust 两平台编译、审批/恢复回执 NOT_RUN |
| BUILD-04 | [bb6fc45](https://github.com/code5m/browser-os/commit/bb6fc4590fb3e755a3ed3294e791eebf1198493e)、[5626861](https://github.com/code5m/browser-os/commit/5626861d2a7805181c0ec2da4c28c4c408bb585d) Monaco 语言定义按实际模型加载，保留 Rust、TS/JS、HTML/Vue、Markdown 嵌入语言；[4493e07](https://github.com/code5m/browser-os/commit/4493e07fdb70978a15060884fb3a06e9100302fa) 去重/重试夹具；[b93394d](https://github.com/code5m/browser-os/commit/b93394d67a03e91cbc92a435d806da024877084b) 实际大 chunk 依赖及模块组成审计 | 三个 Monaco 大 chunk 仍需真实构建图才能安全拆分；不凭名称强切共享单例；实际资源大小 NOT_RUN |
| BUILD-05 | [bdf260e](https://github.com/code5m/browser-os/commit/bdf260e6eebab1b1cc6efb6c4d2bed9100c112c2) GLib 12 个文件共 34 处精确语法修正，原 manifest SHA 不变，逐一逆向还原并重算原始 Git blob 和字节长度全部吻合；最终 verifier 要求完整精确修改，过渡状态已移除；[c08712a](https://github.com/code5m/browser-os/commit/c08712a06578239442d57e449b2c8436d3cf1c18) 更新来源说明 | Rust 编译、完整供应链 checker、五个锁定 release 行为回归 NOT_RUN；不能由语法修改数断言旧日志警告全部消失 |
| BUILD-06 | [5577976](https://github.com/code5m/browser-os/commit/55779765cbde70d137b0dc80c427022658da5436) portable-pty 两处标准 clippy cfg 替代不存在的 feature 条件，保留原局部 lint 意图 | Rust 编译及 Clippy NOT_RUN |
| BUILD-07 | Agent Guard 测试字段/方法及 atomic_write、begin 测试入口已移至 test cfg；[0c14799](https://github.com/code5m/browser-os/commit/0c147999ef440b8368a466927c38bf1f922c1c0f) Foundation 测试审批入口；[7955f3c](https://github.com/code5m/browser-os/commit/7955f3cbd44fad8a551faeeefde1fdcf3c5fa3a7) BFC 测试常量 | 剩余 native 生命周期、IPC、跨平台 wrapper、session 内部诊断和旧 recovery 辅助函数的调用方与测试门禁需全仓核对，禁止盲删 |
| BUILD-08 | Git 历史大数据移出 Terser，语言定义按需；审计增加超 500kB chunk 的实际发射字节、静态入口依赖和模块组成。保留现有 maxWorkers=1、8 passes、原预算与阈值 | 同机同 SHA/lockfile 完整构建耗时、峰值 RSS、dist 和冷启动对比；不能先降低压缩 pass 或抬高阈值来伪造提速 |
| BUILD-09 | 本表与性能 TODO 记录真实提交及未完成验收 | 代码/安装/GUI 分别结案；保持 NOT_RUN/GUI_PENDING |

所有已交付范围为源码候选，不重复实施。Git 历史 JSON 仍属于 core/shared 完整 dist 预算；模块 renderedLength 是 Rollup 字符数而非 minified 字节。未改变权限、锁定 GTK 热路径、工作流、包版本或体积阈值。没有实际构建、测试、安装、CI 或 GUI 证据；不得勾最终完成。

### 2026-12-04 · 数据库 / Git 已定位缺陷源码交付

- [x] DBUX-13 源码子项：区分文本预览截断、原生行/字段截断及失败/取消/超时，导出不承诺恢复未返回值，提示手工缩小只读查询；不发起自动查询。[c08054c](https://github.com/code5m/browser-os/commit/c08054c84fbe19781ac2d705fd70d440a7e785c6)。
- [x] DBUX-14 源码子项：根据实际结果 SQL 来源与 MySQL 连接类型显示 EXPLAIN SELECT 优化器估算标识，不把普通 SQL 或 ANALYZE 标成估算计划；同上提交。
- [ ] DBUX-13/14 独立回归、真实数据库与安装版 GUI：NOT_RUN。
- [x] GITUX-16 源码子项：输入/编辑区不消费 Log 快捷键；提交方向键仅作用于聚焦的提交行，菜单键仅在当前菜单内生效，Ctrl+D 限定聚焦 Diff 容器；[5adfc5c](https://github.com/code5m/browser-os/commit/5adfc5cc4395e22ed1aeb8ed6f78563289444d12)。
- [x] GITUX-14 源码子项：切换合并提交父节点时，保留同一文件路径；该路径无变更则提示并留空，不自动跳往另一个文件；同上提交。
- [ ] GITUX-14/16 完整键盘往返、真实 merge 仓库和安装版 GUI 验收：NOT_RUN；未将原任务全部勾完。

仅上述提交覆盖范围禁止重复实施；保留未完成条目。未运行编译、测试、CI 或安装。

## 2026-12-05 00:15 北京 · 独立复核补记（dot）

- [ ] **TASKUX-10 / TASKUX-07 补验收｜P1，重要性高、难度中：编辑执行目标后，不把旧排程重试转给新配置。** [保存任务](https://github.com/code5m/browser-os/blob/51c56f9138ea2f7d8bf6022a59193814ac4a1d2a/src-tauri/src/capabilities/task/commands.rs#L215-L235)按 ID 更新定义；[重试到期](https://github.com/code5m/browser-os/blob/51c56f9138ea2f7d8bf6022a59193814ac4a1d2a/src-tauri/src/capabilities/task/scheduler.rs#L342-L372)按 ID 取当前定义，但仍带旧计划时刻及尝试次数。源码表明：A 失败入重试队列，期间将任务目标或参数改成 B，旧时刻就可能执行新配置。建议只因执行相关配置变更使旧重试退役，并留下原因可查的回执；仅改标题不影响原重试。验收：隔离环境用两个只输出不同标记的合成任务，核对目标/参数更改、标题更改分别符合语义，B 仅在新计划的有效触发或明确手工动作后运行。未启动调度器，NOT_RUN。本条不改变当前执行权限，不是第二套调度能力。

### 2026-12-05 · 用户要求继续全部整改：本轮源码交付

固定分支 `ci/browseros-v2-final-20261127`；执行人 ChatGPT，独立复核待安排。下列勾选仅指明确源码子项，不代表 CODE_PASS/PACKAGE_PASS/GUI_PASS。已交付子项禁止重复实施，发现真实回归再定点打开。所有本轮测试夹具、编译、CI、安装、GUI 和跨平台实测 NOT_RUN。

- [x] AGUX-01 源码子项：逐文件确认计数、下一未确认文件、应用前范围与未确认数；新提案/会话/路径代次清除旧标记，原生 hash 不符时停止审核，缺失的新建目标须原生确认不存在；切换预览时明确标记原视图保留，失败与取消区分。保持原生共享文件写入/冲突门禁、显式应用及独立导出。 [3d6cf10](https://github.com/code5m/browser-os/commit/3d6cf1002ddd5fed940522da27249663704ffe81)、[21f5a0b](https://github.com/code5m/browser-os/commit/21f5a0b7f914a1332620ab80db081f8777a2fc02)。
- [x] AGUX-02 源码子项：只投影已有 Run/操作/检查点状态，显示停止请求、未知、待审批、待确认回执和下一操作 ID；定位对应卡片，不执行、不批准；审批标题随真实回执变化；停止状态不覆盖后续操作提示，归档读取先清旧详情并检查会话 ID。 [64a0058](https://github.com/code5m/browser-os/commit/64a00581b2bceb3ab42657389667015fd2082678)、[0f19fd3](https://github.com/code5m/browser-os/commit/0f19fd3923669bde4a6bd70d9aed42b5e73a9c85)、3d6cf10。
- [x] AGUX-03 源码子项：单独下一条草稿，需显式移入输入框再发送；项目+会话内存隔离（最多保留 12 个其他会话草稿，超限阻止丢稿切换）；旧会话续跑通过独立参数发送预设指令，不覆盖现有输入或下一条，不隐式附加草稿上下文；原选模型消失后不自动切换，要求重新选择。[3d6cf10](https://github.com/code5m/browser-os/commit/3d6cf1002ddd5fed940522da27249663704ffe81)、[fe5b4a2](https://github.com/code5m/browser-os/commit/fe5b4a258cf73f2b435dbf5a265ea2bfc00a390d)。
- [ ] AGUX-01/02/03 独立实际 GUI/Provider/重启回归：NOT_RUN。审阅计数是 UI 确认，不是磁盘写入证明，不强制审阅全部后才能显式应用，不保证外部文件在最终原生检查后仍不变；保留既有安全契约。回归夹具 [96927b6](https://github.com/code5m/browser-os/commit/96927b60dfba5ebf2d4c70383e3500e46560fd15)、[0504329](https://github.com/code5m/browser-os/commit/05043299851ce6285d421cdfa72e5f9f73633a4f)。

- [x] DBUX-05 源码子项：仅验证实际选中原始行列的二进制占位保护，复制回执按结果与请求代次及实际行列范围核对；Blob 下载明确是请求，不冒充磁盘保存。[bc82caa](https://github.com/code5m/browser-os/commit/bc82caa015ca3382269dae98be63505a3e9692d4)、[c0fdb3b](https://github.com/code5m/browser-os/commit/c0fdb3ba19fca04e4a31e763ae84afe7bca1bfbd)。
- [x] DBUX-09 源码子项：收起的 Output 点击 SQL 来源主动展开，收起后同步来源显示与 aria 状态；bc82caa。
- [x] DBUX-12 源码子项：按文档及查询 ID 单飞取消，连接准备时可阻止尚未派发的查询；已派发仅接受原生取消回执，未知允许明确重请求，不自动关闭会话/事务；最大化 Output 有取消入口与结果/错误提示。[28fc7d2](https://github.com/code5m/browser-os/commit/28fc7d211f542888315b386c99a2a74feeb2a4b9)、bc82caa。
- [x] DBUX-16 源码子项：按精确原生结果对象与文档恢复本地筛选、排序、分页、选区、滚动位置和网格 Tab 入口；新结果不继承旧选区；同批结果编号 aria-pressed，分隔条像素数值范围、查询页与工作区方向键、SQL 编辑器按文档 ID 隔离撤销。[af63e60](https://github.com/code5m/browser-os/commit/af63e602f2ea7b0f0cc65bdaac11586c14cefecf)、c0fdb3b、[8546034](https://github.com/code5m/browser-os/commit/85460344ae00c7e4335016c432a31a7cdcdadd6b)。
- [x] DBUX-07 源码子项：只读记录详情明确原始返回行索引，不把排序显示序号冒充原始身份；bc82caa。
- [ ] DBUX-05 真实文件写盘回执、DBUX-12 真正停止/数据库事务语义、DBUX-16 多页/多批次/焦点与表页卸载重挂等真实回归，以及 DBUX-15 参数绑定、DBUX-17 固定结果、DBUX-18 对象回源剩余范围未结案。回归候选 [1b0b521](https://github.com/code5m/browser-os/commit/1b0b52110ffae5fc7faf9d7774b4b90d8e3db004)；NOT_RUN。

- [x] GITUX-12 源码子项：文件历史从首次读取到翻页、筛选、刷新均使用既有 follow action，保持路径和筛选条件；明确当前起点与普通全分支 Log 不同。真实 >50 笔改名边界仍需验证。[c79150a](https://github.com/code5m/browser-os/commit/c79150af006c0e63ee572e7093ef69f33cb84f19)。
- [x] GITUX-13 源码子项：原生 NUL 分隔 name-status 解析两端路径，路径检查及 FILE_CAP 保留，使用 literal pathspec 和 rename 检测；前端列表显示旧→新，文件详情绑定已解析两端提交 OID 与两个路径，显示独立比较补丁，不自动写入。[1c5d9d1](https://github.com/code5m/browser-os/commit/1c5d9d1061d194acab40620d28198466d4e538fd)、[5b4ab0b](https://github.com/code5m/browser-os/commit/5b4ab0b1c0b13fe77e0c73d9cb556ce7f4164aba)、c79150a。
- [x] GITUX-15 源码子项：同仓刷新尽量恢复仍存在的原提交、父节点、文件和滚动；分支菜单不再改变 Changes/Log；工作区读取错误、暂存架/PR 详情按代次与目标核对。完整 Commit↔Log 各自视图位置恢复仍待实现；[c79150a](https://github.com/code5m/browser-os/commit/c79150af006c0e63ee572e7093ef69f33cb84f19)、[a62d3f6](https://github.com/code5m/browser-os/commit/a62d3f6e2db8b5c991c12d737c894ee02847795e)。
- [x] GITUX-16 源码子项：点其他控件关闭菜单不抢焦；显式退出预览失效旧请求、清加载状态并回到原文件/提交入口；定位工作区文件不改变提交勾选。[d756d22](https://github.com/code5m/browser-os/commit/d756d22e5f8e99c31a779bae242372102eaf4c16)、a62d3f6、c79150a。
- [ ] GITUX-12/13/15/16 真 Git、键盘与 GUI 独立验收仍 NOT_RUN；比较原生合成解析测试及前端真实 SFC 模拟 IO 夹具 [3a0308b](https://github.com/code5m/browser-os/commit/3a0308b0a62761d7e5e0adb7c561da75bd663a27)。

仍未交付：DLUX-06 可信下载路径、TASKUX-08 真实无人值守 Agent 调度与批准边界、TASKUX-09 原生/关闭应用后/跨设备通知；Windows/macOS rebase 执行、DB 参数/固定页/对象定位、性能及各平台验收仍保留，不把新增审阅 UI 当成调度能力。

## 2026-12-05 本轮固定分支增量交付

状态口径：`[x]` 表示指定源码子项已提交，不代表编译或真实环境验收。此前历史记录保留，以下覆盖同名子项的旧状态。所有回归夹具与真实环境检查均为 `NOT_RUN`。

- [x] DBUX-17 固定结果源码：会话内独立只读快照，最多 3 份且总序列化容量 8 MiB；保留精确结果身份、列/行/批次来源、分页及单元格详情，来源失效时不冒充可返回旧结果，不重执行 SQL；禁用/删除连接及挂起清理相关快照。[6630d13](https://github.com/code5m/browser-os/commit/6630d1396f7b00f973b7087f21394c0a06fae150)、[6cea926](https://github.com/code5m/browser-os/commit/6cea926f4d5deea04314d438eee651e28bcfb150)。
- [x] DBUX-18 对象回源源码：核对连接、表对象、文档 ID 与当前 schema，明确定位树节点，展开对应分组，恢复搜索和焦点；无可验证的唯一对象时提示而不猜测。[6630d13](https://github.com/code5m/browser-os/commit/6630d1396f7b00f973b7087f21394c0a06fae150)、[6cea926](https://github.com/code5m/browser-os/commit/6cea926f4d5deea04314d438eee651e28bcfb150)。
- [ ] DBUX-15 类型化 SQL 参数绑定须经过原生数据库驱动与原始 SQL 契约，未实现；不使用字符串插值冒充绑定。DBUX-17/18 真实数据库、内存、重挂载、焦点及跨平台验收 NOT_RUN。

- [x] GITUX-15 Changes/Log 位置恢复源码：按仓库分别记忆视图位置、筛选、页码、父节点、提交、文件、Diff 模式与滚动；切回重新读取原生状态并核验原身份，不恢复陈旧审批，不以历史选区覆盖当前勾选；切仓/挂起失效。[6cea926](https://github.com/code5m/browser-os/commit/6cea926f4d5deea04314d438eee651e28bcfb150)。
- [x] GITUX-16 补充源码：详情读取/写入/预览期间阻止误切换；相同路径的已暂存与未暂存行分开高亮及标识。[6cea926](https://github.com/code5m/browser-os/commit/6cea926f4d5deea04314d438eee651e28bcfb150)。
- [ ] 实际 Git 大历史、索引/工作树、键盘/滚动、GUI 与安装版验证 NOT_RUN。Windows/macOS 真实交互式 Rebase 执行仍未完成。

- [x] DLUX-06 活跃原生宿主的完成下载操作源码：Linux/Windows 从准确的 native transfer 对象读取目标文件；由现有 tab_mutation 路径进行用户确认及 owner/epoch/PID/transfer ID 检查；拒绝路径猜测、无效名称、链接/reparse、设备/目录文件等；允许受限非可执行文件类型打开及打开所在目录。文件关联 dispatch 不代表桌面已成功打开，也不是跨进程文件系统 CAS。原生路径不进 WebView DTO 或历史。[976ccb7](https://github.com/code5m/browser-os/commit/976ccb7a8cdaa4ff97c6f9f3892a27690f398e8b)、[cfb6f3c](https://github.com/code5m/browser-os/commit/cfb6f3cb256ebe97ce72ec81c5e198ccd17347bf)。
- [ ] DLUX-06 历史/宿主已退出的文件路径授权、macOS 原生适配器及真实桌面打开/文件夹定位验收仍未实现或 NOT_RUN；不显示虚假打开成功。
- [x] TASKUX-07/09 当前运行与独立取消源码：既有 task_list 在既有锁内附带 scheduler 在飞运行的 task_id/run_id、触发、次数、开始时间和状态；旧 DTO 或失败禁用取消；二次确认前后精确匹配并复用 script capability cancel_script。取消回执只说明请求返回，不改未来计划，不冒充终态；持久回执仍为最终事实。[cfb6f3c](https://github.com/code5m/browser-os/commit/cfb6f3cb256ebe97ce72ec81c5e198ccd17347bf)。
- [ ] TASKUX-08 真实无人值守 Agent 调度须接入原有 execution owner 及显式授权；TASKUX-09 操作系统、关闭应用后的调度/通知、跨设备通知和送达确认尚未实现。TASKUX-10 重试配置代次及重启未知运行恢复仍需独立处理；运行取消/历史真实回归 NOT_RUN。

其余 PERF-01～10、OS01～20、安装版/实际 GUI、真实 Provider/Agent/工具/权限、独立审核及完整验证仍不得标为 PASS。未编译、未运行自动化测试、未触发 CI、未安装或部署。禁止重复实施上述已提交的源码子项，优先验收或补齐明确缺口。

## 2026-12-05 · 新增 TODO 审查后的源码交付（用户批准继续全部实施）

执行人：ChatGPT；独立复核待安排。固定分支 `ci/browseros-v2-final-20261127`。已提交子项勾选并冻结范围，不再重复开发；未完成能力、编译、自动化、实际 Windows/Linux/macOS、GUI 与安装版验收保留未勾选，均 NOT_RUN。以下增量覆盖先前文档中的同名子项旧状态。

- [x] FILEUX-04（P1 / 中 / 高）：修复原队列满时可见目录扫描请求丢失；可见订阅保留待处理意图，队列、并发及代次回执仍受约束；已释放/刷新旧请求不能写回。[85b8de9](https://github.com/code5m/browser-os/commit/85b8de9963f854bc228a84dfe9e1bb197b808c78)。
- [x] FILEUX-05（P1 / 中 / 高）：可见行标记不因非活跃缓存 512 项预算被淘汰；项目搜索使用独立最近识别目录索引，最多 2048 个正向发现，达到上限明确提示。刷新仍清空本次目录代次，非全盘索引、非仓库身份凭证。[85b8de9](https://github.com/code5m/browser-os/commit/85b8de9963f854bc228a84dfe9e1bb197b808c78)。
- [x] FCTX-16（P1 / 低 / 高）：新建表单 Tab/Shift+Tab 已由并行提交修复 [a9e114f](https://github.com/code5m/browser-os/commit/a9e114f3d4edccef52d428045656a5c6bb756f26)；本轮补无输入框的删除确认焦点和循环起点；[e9ccf60](https://github.com/code5m/browser-os/commit/e9ccf60959f853297c6f7d7704b112302e29311f)、[f938bfc](https://github.com/code5m/browser-os/commit/f938bfc586c5bd712ec65d203abfd1e8ceccdc42)。
- [x] FCTX-04（P1 / 中 / 高）文件主工作台子项：重命名与删除使用同一菜单内明确确认表单，展示目标路径，复用原生文件 owner 与未保存文档/变更锁保护。浏览器 Dock 保留既有确认路径，避免原生 WebView 浮层回归。[bd076da](https://github.com/code5m/browser-os/commit/bd076daba8a9ca64f5b31b4176518e67fcfe5d21)、[f938bfc](https://github.com/code5m/browser-os/commit/f938bfc586c5bd712ec65d203abfd1e8ceccdc42)。
- [x] FCTX-07（P1 / 中 / 高）源码子项：文件/目录意图携带类型，分支入口进入 Log 并打开实际分支菜单；文件历史 follow、目录路径范围区分；复用 documentPaths 计算 Windows/Linux 相对路径；路径无法核对不自动扩大范围，用户可明确返回整个仓库 Log。[e9ccf60](https://github.com/code5m/browser-os/commit/e9ccf60959f853297c6f7d7704b112302e29311f)。
- [x] FCTX-08 合成路径回归候选：Windows 盘符/大小写、同目录、自身及子目录、同名目标和父子重复选择保护，保留原生权限检查。[bd076da](https://github.com/code5m/browser-os/commit/bd076daba8a9ca64f5b31b4176518e67fcfe5d21)、[e9ccf60](https://github.com/code5m/browser-os/commit/e9ccf60959f853297c6f7d7704b112302e29311f)。真实文件系统验收 NOT_RUN。
- [x] FCTX-09/11（P1 / 中 / 高）源码子项：文件树/目录预览最多 50 项多选；明确剪切/文本复制、目标目录预览和批量确认；原生 move_path 移动文件/目录，UTF-8 文本复制复用 read_file 与 create_file 独占创建，单文件最多 1 MiB；核对原目录返回条目，按路径锁单飞、失败即停、逐项统计，不自动覆盖或重试。[bd076da](https://github.com/code5m/browser-os/commit/bd076daba8a9ca64f5b31b4176518e67fcfe5d21)、[f938bfc](https://github.com/code5m/browser-os/commit/f938bfc586c5bd712ec65d203abfd1e8ceccdc42)。
- [ ] FCTX-09/11 剩余：任意二进制、目录递归复制、大文件、系统文件剪贴板格式、跨文件系统移动回退、批量删除与属性变更；原生接口无统一复制/属性契约，不以文本接口或终端绕过权限，也不假称文件身份 CAS。待明确原生能力契约与独立验证。
- [x] FCTX-10（P2 / 低 / 中）基础属性：按选中路径从原生父目录重读名称、路径、类型、文件字节大小；读不到即标未知，不推断实时权限、时间及目录大小。[bd076da](https://github.com/code5m/browser-os/commit/bd076daba8a9ca64f5b31b4176518e67fcfe5d21)。
- [ ] FCTX-10 完整属性：mtime/ctime、权限、目录大小与原生属性变更未提供。
- [x] FCTX-12（P1 / 中 / 高）文件 AI 子项：右键读取明确文件的已保存磁盘文本，限 12000 字符；现有统一模型配置与 AI 助手，发送由用户操作、上下文需明确勾选，不自动发送或写入、不将磁盘文本冒充未保存草稿。[bd076da](https://github.com/code5m/browser-os/commit/bd076daba8a9ca64f5b31b4176518e67fcfe5d21)。
- [ ] FCTX-12 真实 Provider、编辑提案/Diff 审核及应用能力与失败恢复需独立验收；本轮仅只读 AI 建议。
- [x] FCTX-13（P1 / 中 / 高）构建联动子项：基于重新读取的实际项目标记、package.json 中存在的脚本名称、平台 Gradle wrapper 生成命令建议，Maven/Gradle/Node/Rust/Go，支持复制命令和现有原生项目终端；不自动运行任何项目脚本，不下载依赖。[e9ccf60](https://github.com/code5m/browser-os/commit/e9ccf60959f853297c6f7d7704b112302e29311f)。
- [ ] FCTX-13 IDE 任务运行按钮、原生构建输出/取消/结果、构建工具真实安装及各平台验收未实现或未验证。
- [ ] FILEUX-01～05、FCTX-04/07～13/15/16 独立验收：真实目录/权限/二进制失败/大目录/批量部分失败、两种文件树、菜单焦点、窄窗、主题、实际 Git、模型、终端和安装版 NOT_RUN。新增回归代码 `tests/check-workspace-project-markers.mjs`、`tests/check-file-operation-plans.mjs`、`tests/check-project-build-hints.mjs`，均未运行。

- [x] DBUX-17 补项（P2 / 中 / 中）：用户批准只读并排对照；引用现有固定快照身份，不再复制/重新查询，不新增持久化。支持选左右、交换、各自分页、列与截断信息、原始单格详情、窄窗切 A/B、移除一侧明确缺失而非自动替换，Esc 退出回比较入口；不以行号冒充业务键、不做自动差异或容差。复用原 3 份 / 8 MiB 快照预算和单侧分页预算。[4b693a4](https://github.com/code5m/browser-os/commit/4b693a4ad947633c62571de7ed2e92ce3970f99b)、[f938bfc](https://github.com/code5m/browser-os/commit/f938bfc586c5bd712ec65d203abfd1e8ceccdc42)。
- [ ] DBUX-17 补项真实 GUI、宽窄窗口、读屏、键盘、内存、跨平台验收 NOT_RUN；新增 `tests/check-database-idea-dock.mjs` 对准确快照身份/移除/重复选择的合成断言，未运行。旧固定快照功能不重复实施。

原有 TASKUX-08/09/10、DBUX-15、DLUX-06 剩余历史/平台范围、GITUX-02 及 PERF/OS 等旧专项未因本轮而关闭。本轮未运行编译、CI、自动化测试、构建、实际模型请求、文件写入验收或安装。不得用新增 UI、测试候选或提交数冒充正式验收。

## 2026-12-05 · 后续源码整改及状态对账

固定分支 `ci/browseros-v2-final-20261127`。执行：ChatGPT；独立审核待安排。以下 `[x]` 仅标记已经提交的明确源码子项，不是 CODE_PASS。所有编译、自动化、原生、跨平台、安装及实际 GUI/读屏验收 NOT_RUN。历史记录保留，下面覆盖同名源码子项旧状态。

- [x] TASKUX-10（P0 / 高 / 高）进程内重试和回执：每个重试链绑定原任务配置及进程内代次；明确编辑/删除、禁用、配置变更、较新槽位及总时长预算失效旧重试。原生 scheduler 保留现有 script supervisor 的精确句柄，不因 UI 进程表淘汰推定失败；重试拒绝及持久错误停用，预留槽位写入含当前任务列表已有变更，预留失败不派发。新增代次/重试回归候选。[1b20ec0](https://github.com/code5m/browser-os/commit/1b20ec01b0259d00dbfecef0f34a0ca7001ff926)。
- [ ] TASKUX-10 跨重启持久 admission/run 身份、未知效果对账、重新执行门禁及真实调度回归仍未结案；不把内存代次当作跨重启恢复。
- [x] FCTX-07 / GITUX-12（P1 / 中 / 高）后续补项：已接受路径/模式/类型与最新待打开意图分离；读取、写入或操作预览中保留当前范围，显示最新请求及显式打开/取消入口；新意图不静默取消审批，不自动执行 Git 写入，不将忙碌的旧路径当作新范围。接受同路径历史请求后按明确范围读取，不先读取旧记忆范围。[8d1aa06](https://github.com/code5m/browser-os/commit/8d1aa065e2021f71ce44d3c09c7f018b602cd236)。
- [ ] GITUX-12 / FCTX-07 双请求、迟到回执、换仓、预览及真实键盘交互验收 NOT_RUN。
- [x] DBUX-18（P1 / 低 / 中）对象回源焦点：恢复搜索后再次核对连接和查询文档，原按钮仍可见且可用时优先返回；否则按当前工作区选中页签、精确查询页签和工作台容器寻找焦点，不切换连接、不执行 SQL；新定位、设置弹出或页签已变更时放弃回焦。[8d1aa06](https://github.com/code5m/browser-os/commit/8d1aa065e2021f71ce44d3c09c7f018b602cd236)。
- [ ] DBUX-18 Query/Schema 切换、焦点与实际读屏、跨平台验收 NOT_RUN。
- [x] AGUX-02（P1 / 低 / 高）审批卡区块名称跟随当前审批状态和类型，使用完整会话操作列表中的顺序编号区分同类卡；独立入口回退到短操作 ID，不加入参数或回执正文；仅修改展示语义，不改审批、执行和重试。[8d1aa06](https://github.com/code5m/browser-os/commit/8d1aa065e2021f71ce44d3c09c7f018b602cd236)。
- [ ] AGUX-02 同型双卡、状态变化和实际读屏/焦点验收 NOT_RUN。
- [x] FCTX-12（P1 / 中 / 高）文件/目录右键接入现有 AI 编码工作区：仅发送一个内存路径意图，文件使用已识别最近项目祖先或父目录；经现有视图导航和项目读取 owner，用户确认后打开精确资源，保留脏草稿、待审核变更、恢复、检查点及 MCP 门禁；后续模型、提案、Diff 和显式应用沿用现有编码工作区，不自动发送模型请求或写入。[d7c4c33](https://github.com/code5m/browser-os/commit/d7c4c3387f0784c4a3959b00d5e52c1117db9760)。
- [ ] FCTX-12 真实模型、提案、Diff、文件身份、权限及应用失败恢复完整联动验收 NOT_RUN。FCTX-13 独立构建执行输出、系统剪贴板/跨卷移动、大文件扩展、macOS 原生适配、DBUX-15、TASKUX-08/09、DLUX-06 历史下载、GITUX-02 与性能及跨平台验收仍需处理。

## 2026-12-05 · DBUX-15 只读参数化控制台源码交付

固定分支 `ci/browseros-v2-final-20261127`；执行 ChatGPT；独立复核待安排。本段覆盖 DBUX-15 旧源码状态，不表示编译/真实数据库/安装版验收通过。

- [x] DBUX-15（P1 / 高 / 高）原生绑定源码：既有 `db_studio_call` 增 `execute_bound`，用户明确确认后只允许空闲会话的单条只读语句；沿用原始 SQL 分类、生产/权限门禁、原生连接 owner、只读事务和取消/超时/结果上限，内部事务回滚确认后返回结果。SQLite `params_from_iter`（匿名 `?` + 原生只读/数量检查）；MySQL 原生 prepare/exec_iter（`?`）；PostgreSQL 原生 prepare/query_raw（`$1...`，依据实际推断类型验证基础标量/NULL）。支持 1–64 项文本、i64、有限浮点、布尔和 NULL，参数总量 64 KiB、文本单项 16 KiB；i64 保留精确十进制，SQLite/MySQL 布尔按整数，PG 不支持类型拒绝，不插值、不允许参数模式写入，不扩展原生命令权限，不把结果中的值冒充脱敏。源码 [da35440](https://github.com/code5m/browser-os/commit/da3544006d14f3cc8a51a3a22c01f1101efaf1b7)。
- [x] DBUX-15 前端审阅：当前/选中语句的「带参数运行」显示准确数据源和模板，手工增减类型和值，驱动最终核对数量，明确确认后发独立参数 DTO；编辑器、文档、数据源、事务或工作区页变化清除未发送参数，提交/取消清除输入，历史仅保留模板与参数模板标识，不保存值；旧原生版本不回退到字符串拼接。错误仅显示稳定参数校验码或脱敏提示。源码 [f4cbfc7](https://github.com/code5m/browser-os/commit/f4cbfc76b5641e214b19d8a8fb9468a86c83b216)。
- [ ] DBUX-15 编译、SQLite/MySQL/PostgreSQL 隔离实际库、参数数量与类型、取消/超时/事务、键鼠、历史重开/导出、原生跨平台验收均 NOT_RUN。新增 Rust 与前端合成测试候选未运行；不宣称命名参数、复杂类型或跨平台真实连接已支持。原生连接适配器当前仍保留 Linux 限制。其他旧 P0/P1 功能缺口及 PERF/OS 验收仍保留。

## 2026-12-05 构建日志专项后续：BUILD-04 / BUILD-07 / BUILD-08

固定分支 `ci/browseros-v2-final-20261127`。本轮源码子项已交付，不重复派发；真实编译、测试、打包和性能验收仍 NOT_RUN。

- [x] BUILD-04 分包策略：以 Rollup 实际静态依赖图、强连通分量和懒加载入口需求划分 Monaco 模块，480000 字节源代码分组目标，不拆循环分量、不强拉共享模块；生产 Vite 接入显式 manualChunks，生成产物阶段拒绝 Monaco 进入入口静态依赖及新增涉及 Monaco 分组的静态 chunk 循环。保留原 vendor 分类。[56596bc](https://github.com/code5m/browser-os/commit/56596bc59532bf82722423ca1caee4151d043deb)、[ee846dc](https://github.com/code5m/browser-os/commit/ee846dc5b733cca740aa8ebe19a688efdf7b33c4)。
- [x] BUILD-07 局部 Rust dead_code：删除当前文件无调用的私有恢复辅助函数 present_hash/read_recovery_file，Unix 专用 Read 导入按平台编译；会话 flush 仅测试读取的 session_id、原始失败文字与跳过原因保留在 test cfg 中，生产仍保留原成功/失败/跳过分类、草稿变更对账、退出门禁和脱敏 DTO。[dc7365c](https://github.com/code5m/browser-os/commit/dc7365c0b63b444bce59984eb13a6529ea97f103)、[ab7c9bb](https://github.com/code5m/browser-os/commit/ab7c9bba1c504b968f86ba134961125e260dc2bb)。
- [x] BUILD-08 构建参数及测量工具：Terser passes 8 调整为 4，仍使用 maxWorkers=1、原压缩选项、原质量与体积预算；新增 `npm run benchmark:frontend-build -- --rounds=3`，在同一干净 checkout 的隔离临时输出目录串行比较 legacy-8、split-8、split-4，记录 Vite 耗时中位数、实际输出字节、超 500 kB JS、Monaco 主图 chunk 清单与产物摘要，不覆盖 dist、不安装、不将失败当作测量。原有前端大小核验仍保留。图分组回归夹具已接入 check:coding-workbench。[4edd4f6](https://github.com/code5m/browser-os/commit/4edd4f62298e57880889518808024e81629dfff5)、[22da814](https://github.com/code5m/browser-os/commit/22da814d97121b2cba30bb9481ff1012262089dd)、[ecc700c](https://github.com/code5m/browser-os/commit/ecc700cebad645a2df00a7ac9e31f94de3feb855)。
- [ ] BUILD-04/08 实际构建图及三组压缩产物、构建耗时、总字节预算、xterm 与其他 vendor 分组、Monaco 语言服务及真实 WebView 验收 NOT_RUN。480000 是分组启发值而非输出上限；单模块/循环分量可能仍大于 500 kB。基准仅测前端 Vite，排除 npm prebuild、Rust、安装、冷启动及 RSS；本轮没有耗时或提速数据。
- [ ] BUILD-07 Windows/Linux 全量 cargo check、现有测试及剩余 native dead_code 调用图复核 NOT_RUN；未删除未证实无调用的原生公共/IPC/跨平台接口。
- [ ] 本地 Desktop Commander 设备离线，无法执行用户机器构建。本轮没有启动 CI、测试、编译或安装；不得把源码提交记为 CODE_PASS、性能达标或零警告。真实结果若超原预算或出现运行回归须回调分组或压缩策略，不能抬高阈值。

## 2026-12-05 · TASKUX-10 重启恢复与 DLUX-06 历史定位续交付

固定分支 `ci/browseros-v2-final-20261127`；执行 ChatGPT，独立复核待安排。勾选仅表示指定源码子项提交，覆盖历史同名旧状态。编译、自动化、CI、实际运行、GUI、安装及跨平台验证均 NOT_RUN。

- [x] TASKUX-10（P0 / 高 / 高）跨重启准入身份与终态恢复：在同一 task-store lock、现有 script_runner 的 before_spawn 回调内持久化唯一 run ID、task/target ID、slot/attempt/trigger；仅记录无参数/路径/输出/凭据的元数据，单文件 512 KiB、最多 200 未解项，复用原生私有数据目录原子写及读回核对。调度/手工触发/重试拒绝未解同任务或同目标，损坏记录暂停调度；原生终态写入任务历史后才撤销准入记录。跨重启只在匹配准确 task receipt 或独立 script terminal receipt 后恢复；不从旧进程重建重试链，无记录不是失败。[b9ce58d](https://github.com/code5m/browser-os/commit/b9ce58dab2eddd4adcb116e26302904b9f9ad1b5)、[6228c60](https://github.com/code5m/browser-os/commit/6228c60b7c5331f67cf29286687b72ac4e23ee78)。
- [x] TASKUX-10（P0 / 高 / 高）显式人工对账：用户核实旧执行者和外部任务均已结束且无迟到效果，并选择外部结果已生效/未生效；主窗口新增独立 `task_reconcile_unknown`，原生核对 exact task/run ID、当前 owner、运行表和来源；先暂停关联任务并推进调度处理水位（不代表执行），再原子记录人工核对并解除旧准入门禁；不派发、不自动恢复任务、不伪造成功或失败回执。人工核对记录最多 500 条，任务列表最多展示 50 条；命令、main 注册、主窗口 ACL、native command registry 和 scheduler 白名单及夹具同步；不向远程 WebView 授权。[a95302a](https://github.com/code5m/browser-os/commit/a95302ade83473b6804ec3f4684910b8c93b22c1)。
- [x] TASKUX-10 UI/回归候选：展示未知旧运行、准确 ID 和相关目标阻断，人工核对与原生终态分开展示；明确确认后才提交，不将应用进程消失等同外部任务结束。新增 durable fence、同目标防重、精确撤销、损坏保留、人工对账重复拒绝、回执匹配测试候选。[6228c60](https://github.com/code5m/browser-os/commit/6228c60b7c5331f67cf29286687b72ac4e23ee78)、[a95302a](https://github.com/code5m/browser-os/commit/a95302ade83473b6804ec3f4684910b8c93b22c1)。
- [ ] TASKUX-10 实际验收：编译、退出/强杀/磁盘故障/历史淘汰/迟到外部结果/并发手工及计划/重启/人工核对/平台验证 NOT_RUN。应用不能证明旧外部执行已结束，人工结果属于操作者核对声明；不宣称对任意脚本外部副作用或非调度入口提供全局 exactly-once。
- [x] DLUX-06（P1 / 中 / 高）已保存历史同会话定位：从现有原生 owner 返回 epoch 获取会话，核对历史 session、tab ID、PID、spawn epoch、native instance 及 transfer ID；先重新读取原生下载对象，定位及高亮同一项，仅允许使用该项当前返回的原生打开操作，并继续原显式确认流程；不直接以历史数据派发控制、不猜测路径、不自动打开。[6228c60](https://github.com/code5m/browser-os/commit/6228c60b7c5331f67cf29286687b72ac4e23ee78)。
- [ ] DLUX-06 历史跨重启、宿主销毁后的文件打开仍未接入；历史仍不含可授权复用的文件路径/身份，不能从文件名推测。须先实现独立受信任文件回执与权限契约，真实 Linux/Windows/macOS 下载、文件关联、路径及 GUI 验收 NOT_RUN。
- [ ] 仍未完成的旧范围：TASKUX-08 Agent 无人值守定时执行、TASKUX-09 系统/跨设备通知、GITUX-02 Windows/macOS 交互式 Rebase、FCTX-13 独立构建执行与结果管理、FCTX-09 系统文件剪贴板/超预算复制、DLUX-06 跨重启历史打开、PERF/OS/BUILD 实际验收。不可把上述源码子项结案等同项目全部完成。


## 2026-12-05 · GITUX-02 Windows/macOS 交互式 Rebase 源码扩展

- [x] GITUX-02（P0 / 高 / 高）交互式 Rebase 源码扩展至 Linux、Windows、macOS：统一复用既有 Git merge backend、固定序列编辑器、已审阅的 rebase todo、HEAD/分支/工作区复核、编辑器 ACK 与最终祖先/提交数验证；Windows 将 TMPDIR/TEMP/TMP 锚定在实际 .git 目录下的唯一临时目录，解决系统临时目录与仓库跨卷导致 rebase-merge 状态初始化失败/错误零退出的问题；冲突态保留临时目录并继续使用原有 Continue/Abort 状态机。未增加第二套 Git 运行时或新的 native command。源码候选已提交；不宣称三平台实机 PASS。
- [ ] GITUX-02 Windows Git for Windows / macOS Git / Linux Git 实际版本矩阵、含空格/非 ASCII/符号路径、reword 注入边界、冲突继续/中止、取消子进程收口、worktree/submodule、真实桌面 GUI 与安装版验证 NOT_RUN。不得把源码平台门禁放行等同平台验收。

## 2026-12-05 · IDEA / DBX DataGrid 统一交互源码提交

用户明确要求数据库对齐 IDEA DataGrid / DBX 并提交固定分支。源码提交 [ad22a14](https://github.com/code5m/browser-os/commit/ad22a1481e63d1478eee13548f98afc7e31a1d7e)。以下仅标记本次已交付的源码子项，不覆盖此前原生/真实验收任务，不宣称与竞品全部等价。

- [x] DBUX-04/05（P1）统一查询结果和表数据的紧凑网格、行高/隔行色、选中/NULL 样式；折叠导出设置，保留真实行列范围与既有导出保护；数据库端筛选和本地结果筛选明确区分。
- [x] DBUX-06/16（P1）复用 GridColumnResize 与原列布局：拖动后提交宽度、左右键微调、双击/Enter 按最多 64 条已读取样本适配，72–480 px 边界；保留原字段索引和冻结列偏移。
- [x] DBUX-08/16（P1）复用 GridPager：首/末/前/后页、当前已读范围、每页 25/50/100 行、宽表渲染预算；表数据保留独立服务端批次，末页不冒充全表末尾。
- [x] DBUX-04/07（P1）表头当前页全选及半选、按当前批次原始行 ID 标记/恢复批量删除草稿、预先校验完整变更预算；单击聚焦、双击/F2 打开值编辑器或只读详情、Ctrl+Alt+Z 撤销当前原始单元格草稿。原生 DML 预览、事务确认、只读和权限门禁不变；不直接提交数据。
- [ ] DBUX-08/16 后续验收：真实数据库/编译/自动化/GUI/跨平台全部 NOT_RUN；新增合成断言尚未运行。单元格完整右键菜单、矩形范围选区、真正虚拟滚动、其他高级视觉一致性仍未完成，避免重复实现已提交子项。

执行人：ChatGPT；独立复核待安排。仅修改前端组件、纯模型和回归夹具，不变更原生 IPC 或 WebView 层级，不执行编译、测试、安装或部署。


## 2026-12-05 · 用户指定六项剩余事项源码交付对账（最新）

固定分支 `ci/browseros-v2-final-20261127`，执行人 ChatGPT；独立审核待指定。下列状态覆盖历史相同子项的旧实施描述。勾选仅冻结实际提交的范围，不是 CODE_PASS/GUI_PASS；未经独立复核和实际验收不得最终结案。

- [x] P0 / TASKUX-08：已安装 Agent 的只读文本任务进入既有 scheduler 与 ProductionExecution，原生绑定 Agent+模型配置修订、显式启用、独立 run ID、持久准入、取消及加密结果回执，未知效果保留对账门禁。不自动重试模型任务，不授予工具、文件写入或命令执行。源码 [1da5cd8](https://github.com/code5m/browser-os/commit/1da5cd8c7733f0af8f9e4105209cd413c261599d)。
- [x] P0 / GITUX-02：Linux/Windows/macOS 交互式 Rebase 源码统一，Windows 临时目录锚定仓库 Git 目录卷，复用既有序列编辑、冲突恢复及回执。源码 [01a0160](https://github.com/code5m/browser-os/commit/01a01603827d9e8bc4861176da3c4a5a01851782)。
- [x] P1 / TASKUX-09：任务持久终态触发独立有界通知 worker，系统通知和跨设备开关默认关闭，明确确认后保存；跨设备使用固定 ntfy.sh HTTPS 服务与随机订阅主题，仅发送通用状态，不传任务名/指令/输出/文件路径/账号；100 条本机送出回执、队列满/未知/拒绝及配置变化区分，不重发历史。源码 [5087108](https://github.com/code5m/browser-os/commit/508710887b731f606993abb8e80150a53191d8a2)。
- [x] P1 / FCTX-13：独立构建执行、精确项目运行身份、既有 script supervisor、显式命令确认、600 秒上限、输出/终态历史及取消。Linux 固定 Maven/Gradle/npm/Cargo/Go 入口，Windows Cargo/Go 入口；其他 Windows 工具仍用原生终端手工执行。源码 [045fc9d](https://github.com/code5m/browser-os/commit/045fc9d36b97d1db8da73df752dbd30a9bd34cb4)。
- [x] P1 / DLUX-06：对活跃已完成原生下载项明确保存跨重启打开凭据；文件路径、原生身份及 SHA-256 留在系统密钥库，UI 仅返回不透明 UUID；重启后重新核对同一对象及内容，拒绝链接/reparse、替换或改变内容、无凭据记录；直接打开限定文件关联白名单，限 64 MiB，系统派发不是打开成功。源码 [ec410b2](https://github.com/code5m/browser-os/commit/ec410b211f78f9c3c813dc3684cd018aaeff8e1c)。
- [x] P2 / FCTX-09/11：Linux/Windows 原生流式复制单文件 4 GiB、目录累计 16 GiB，保留数量/深度、独占发布及不覆盖保护；原生系统文件列表剪贴板双向互通，导入仍须原生授权及用户确认，外部剪切不解释为移动或删除。源码 [f6c2ee7](https://github.com/code5m/browser-os/commit/f6c2ee7cee165e7c972c0e207023a95b8f4ee21e)、[44f5f95](https://github.com/code5m/browser-os/commit/44f5f9500e502c8d8a3f17dee03aed5f3901f61c)。

明确仍开放的实施边界与验收：

- [ ] TASKUX-08/09：客户端进程完全退出后的调度/通知（未实现独立服务）、工具型 Agent 的受控授权执行、实际模型/时区/取消/恢复、系统通知助手和真实设备订阅及送达确认；公共 ntfy 主题属持有者凭据，关闭只撤销本机未来发送，不能撤回已投递内容。当前发送状态不等于送达。配置变更可撤销未开始队列，不保证撤销已在途网络请求；历史不重发。
- [ ] FCTX-13：Windows 其他构建工具的独立原生进程入口及 macOS 安全文件适配仍未接通；构建工具真实安装、构建环境、输出、取消、超时及 GUI 验收。
- [ ] DLUX-06：大于 64 MiB 的历史凭据、原未保存凭据的旧历史、macOS 原生下载/安全路径、真实密钥库/重启/文件替换/文件关联及安装版验证；不得猜路径或绕过身份检查。密钥库清理是尽力而为，未被有效历史引用的凭据不得打开文件。
- [ ] FCTX-09/11：超过 4/16 GiB 预算、跨卷移动回退、复制属性保留、系统剪切语义、macOS 安全适配及实际剪贴板/复制验收仍开放。
- [ ] GITUX-02：三个平台真实 Git 版本、跨卷、冲突继续/中止、路径字符及 GUI/安装版验收。其余 PERF/OS/BUILD 验收未改变。

全部上述构建、自动化测试、CI、安装、实际原生/GUI、真实模型调用和真实通知均 NOT_RUN；未运行测试不宣称通过。禁止其他 Agent 重复实施已提交子项；允许有复现证据的缺陷修复及表列剩余范围。

## 2026-12-05 · DataGrid 深度交互统一：剩余源码子项交付

固定分支 `ci/browseros-v2-final-20261127`。用户批准完成上一轮剩余项。执行人 ChatGPT；独立复核待安排。以下勾选仅限已经推送并重新读取核对的源码，不代表 CODE_PASS、GUI_PASS 或 PACKAGE_PASS。

- [x] DBUX-04/07/16（P1）单元格右键：查询结果与表数据正常网格共用局部菜单组件，点击位置在数据库工作区内自动避让。支持鼠标与 Shift+F10、方向键、Home/End、Esc/Tab 关闭、回焦；查看原始值与记录、复制单元格/字段名/矩形 TSV/JSON、选择整行/整列/当前视图、切换行勾选；可写表额外提供编辑、NULL、DEFAULT/撤销草稿、标记/恢复待删除、矩形粘贴。只读、事务、生成列与二进制门禁保持，不直接执行 SQL 或提交事务。树形、转置及固定快照保留原只读交互，不冒充具备编辑菜单。
- [x] DBUX-05/07/16（P1）Excel 风格单一连续矩形选区：按真实行标识及可见原列索引，支持鼠标拖选、边缘自动滚动、Shift+点击/方向键、Ctrl/Cmd+A/C；范围随文档、结果批次、排序或列布局改变失效。复制仅使用已返回数据/表草稿投影，最多 4096 格、512 列、1000 行、5 MiB；TSV 防公式注入，含 NULL 使用 JSON，二进制占位与未赋值 DEFAULT 不假装可无损复制。独立行勾选与矩形选区不混淆。Ctrl/Cmd+V 进入显式粘贴审阅，矩形尺寸严格一致，TSV 文本与 JSON null 保真，禁止隐式新建记录、只读目标或超预算操作；原子校验完整草稿，最多 100 行及原 DML 100 项 / 4 MiB 预算，精确数据页和旧草稿核对后才更新本地草稿。
- [x] DBUX-08/16（P1）真实前端行虚拟化：基于 28 px 固定行高和滚动视窗、前后占位行、有限 overscan，只挂载视窗附近的真实行；保留原生批次和分页，支持连续滚动已读匹配结果/当前批次及草稿，连续模式最多 128 个可见字段、视窗最大 640 px，超宽表回退有界分页。不增加原生读取上限、不自动请求更多数据、不推断全表总量；键盘及拖选可跨虚拟窗口，取消/重挂载按准确身份处理。
- [x] DBUX-04/06/07/16/17（P1）视觉统一：共享 DataGrid 样式变量，统一查询/表数据/列管理/值编辑器/固定结果/左右比较的紧凑行高、背景、边框、冻结表头、选区和修改/删除提示；记录入口压缩为行号，操作具有可访问名称。保留暗色工作区、原有菜单/事务结构与 WebView 层级，不增加全局浮层。

源码与回归证据：
[8fa306b](https://github.com/code5m/browser-os/commit/8fa306b5220759c94ee76655e8eb36cf63b76744)（共享模型、菜单和视窗）、
[7e1312c](https://github.com/code5m/browser-os/commit/7e1312c7387fb957883826a2c5deed5ee853e086)（查询结果）、
[10375b2](https://github.com/code5m/browser-os/commit/10375b259566b0980deaa94904f587a4c6e611c3)（表编辑及粘贴审阅）、
[0a4e571](https://github.com/code5m/browser-os/commit/0a4e57173b418e86e8667019828d3a5b0d307dad)（拖选边缘滚动）、
[b13da4f](https://github.com/code5m/browser-os/commit/b13da4f8d8817b760e850b84a26219f8244292cb)（草稿及焦点保护）、
[94e6174](https://github.com/code5m/browser-os/commit/94e61742bab74870f4b387a7efc56f0f2c9723fc)（统一视觉）、
[8e5675a](https://github.com/code5m/browser-os/commit/8e5675ad9933eec20fdebbb32383789486869b63)（回归候选）、
[eb6e945](https://github.com/code5m/browser-os/commit/eb6e945251198e47be0645d6fb4388c0d84b5760)、[fc7f45a](https://github.com/code5m/browser-os/commit/fc7f45aeb3bd40c0b1e8c60252928e15c72ef674)（编辑器快捷键归属和导入批次保护）。

- [ ] DBUX-04/05/07/08/16/17 本轮真实客户端验收（P1，NOT_RUN）：保持用户此前不执行编译、测试、CI、安装的约束。本次仅远端源文件静态复核。未获得安装版 GUI/真实数据库/性能数据；不能声称实际效果完全等同竞品。禁止重复实施已勾选源码范围，后续仅根据实测缺陷定点修正。

### 独立实机验收清单（全部 NOT_RUN，隔离测试库）

1. 使用实际原生读取的 1000 行窄结果和 129+ 可见列宽结果；开启连续滚动，滚至首/末与中间，核对行数、行号、冻结列、占位高度、可达性、DOM 已挂载行数、滚动耗时及内存；验证宽表回退分页和数据库调用数未增加。
2. 对含重复列名、NULL、空字符串、精确长整数、换行、制表符、公式样本文本与二进制占位的只读结果，排序/隐藏/固定列后拖选、Shift+键、边缘滚动、跨窗 Ctrl+Home/End、右键与 Esc；核对复制矩形只含准确原列/行，TSV/JSON 类型保护和失败提示。
3. 两个同名表/查询页切换，旧选区、菜单、异步复制/导入回执不得串页；切到固定结果或对照页、返回原页后检查滚动/焦点，列宽、最大化/缩窄、冻结表头与行号实际可用。
4. 隔离的可写事务表：对准确矩形粘贴合法 TSV 和 JSON null，再尝试错误尺寸、只读/生成/二进制列、待删除行、超过预算以及切批/切源；非法操作不得局部更新草稿。合法修改只进入草稿，原 DML 预览和明确提交/回滚仍生效；禁止对生产库验证写入。
5. Linux/Windows/macOS 可用平台分别检查真实键鼠/主题/缩放/窄窗、原生连接适配边界、实际已读范围、回执与图标安装版；如驱动/连接不可用标记 BLOCKED，不得填写 PASS。回归候选命令 `npm run check:database-idea-dock` 尚未执行。

## 2026-12-05 VAULTUX 第二轮优化（源码候选）

- [x] VAULTUX-05a 可见目录自动识别：既有 .obsidian 标记及普通 Markdown 小样本解析；最多四份直接子文件、单份 32 KiB 样本预算，沿用可见队列及并发限制，不递归扫盘。证据：11b4069、27214cd。
- [x] VAULTUX-05b 笔记重命名与引用维护：解析唯一目标、保留别名和标题、差异预览及明确确认；原生根内无覆盖改名，随后条件写入，128 文件 / 32 MiB 限制；冲突和部分提交明确回执，不盲重试。证据：3ad3a6f、2ed133f、6c8234a、c93ec86、27214cd。
- [x] VAULTUX-05c 标签、基础 YAML 属性/别名、附件与未解析链接：标签及文件夹过滤、附件清单、引用定位；代码及注释不参与链接解析。证据：3ad3a6f、6c8234a、c93ec86、27214cd。
- [x] VAULTUX-05d 附件与 Canvas 只读预览：常用光栅图 4 MiB、Canvas JSON 1 MiB，Canvas 200 节点/400 边，其他附件列出及定位，不自动访问外部链接。证据：2ed133f、6c8234a、c93ec86。
- [x] VAULTUX-05e 大图谱源码优化：路径索引、笔记缓存、原生边批量去重校验、分组布局、标签及目录过滤、可见节点/边预算；未测量真实性能。证据：3ad3a6f、c93ec86、27214cd。
- [x] VAULTUX-05f 复用 Monaco Markdown 编辑及快捷键，支持分屏和轻量编辑回退；共享文档 ownership，避免未保存草稿被改名或切换覆盖。证据：6c8234a、c93ec86；本提交补充 Markdown 自动换行、图谱刷新保护及原生边界静态修正。
- [ ] VAULTUX-05g 扩展兼容范围：深层/大目录完整发现、复杂 YAML、块级引用及嵌入、插件兼容、Canvas 编辑及引用重构、更多附件类型、跨文件事务及异常恢复。现有有界识别和只读 Canvas 不宣称完整兼容 Obsidian。
- [ ] VAULTUX-06 实机验收（NOT_RUN）：按约束未执行编译、测试、CI 或安装。分别核对 Windows/Linux/macOS 原生权限、文件冲突和部分成功回执、索引一致性、主题、Monaco、Canvas 及图谱性能；macOS 安全路径后端尚未实现的能力须标记 BLOCKED，不得放宽路径保护。

前端及 Rust 回归候选已经补充；所有 [x] 仅表示相关源码已提交，不等于 CODE_PASS 或 GUI_PASS。固定分支内禁止重复实施已勾选的范围；根据后续真实缺陷定点修复。
