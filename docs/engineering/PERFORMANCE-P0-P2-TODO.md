# BrowserOS P0–P2 性能 TODO / 实施记录

**基线**：`master@81a9feca`；**日期**：2026-10-31；**目标分支**：`perf/p0-p2-20261031`。

状态定义：`[x]` = 代码已提交 **且** 必要验收通过；`[ ]` = 未完成或未验证。分支有代码不等于已通过测试。

| 编号 | 优先级 | 工作项 | 本轮实现/证据 | 状态 |
| --- | --- | --- | --- | --- |
| PERF-01 | P0 | Tauri Grid create/close/open/position 非阻塞入口 | `bridge.rs` 已迁移耗时命令到 `async + spawn_blocking`，内部 blocking 入口供原生测试复用；前置契约检查已通过，Rust check/test 与真实 GUI 未验收 | [ ] |
| PERF-02 | P0 | 资源监控线性进程树聚合与线程迁移 | O(N) `process_tree_rss_kb`、资源采样后台 worker、750ms PID 感知缓存及进程树测试已提交；准确性/失效边界待 Rust 测试与真机比对 | [ ] |
| PERF-03 | P0 | Grid 定位 latest-only 合并/单飞/限频 | `useGridHost.ts` latest-only 单飞合并已提交；跨会话 resize/zoom、错误重试与 p95 IPC 实测待验收 | [ ] |
| PERF-04 | P1 | Grid 渐进启动与复用/生命周期 | 增量 resize、健康 child 复用、URL 不变不导航、休眠恢复失败回滚、关闭 Grid WebView 和独立进程组回收已提交；真机生命周期/子进程清理待验收 | [ ] |
| PERF-05 | P1 | LSP 持久安全 Session | 已实现按工作区隔离的 bwrap LSP Session 复用（上限 2、空闲 TTL 300s、后台回收、didChange、失败驱逐）；安全隔离/诊断一致性/恢复与 Rust 测试待验收 | [ ] |
| PERF-06 | P1 | Monaco editor 实例复用/增量 worker | 普通 Monaco Editor 跨文件 setModel 复用；TS/JS 已关闭 eagerModelSync，增量模型同步及 owner 代次回收已有候选；真实 UI、诊断和 worker 回收验收 NOT_RUN | [ ] |
| PERF-07 | P1 | 文件树大目录虚拟化/分批/刷新 | `list_dir`/`read_file` 已移 worker，读取上限 8MiB；Agent tree_page 的 snapshot/offset 和前端「加载更多」已实现，1万文件虚拟滚动与并发刷新/GUI 验收尚缺 | [ ] |
| PERF-08 | P1 | Agent 按 session 锁/Provider 有界并发与流式 token | Agent 只读 tree/tree_page/read/search/sessions_list 已脱离长锁；现行 Rig 使用有界 unary transport，不推断 SSE；界面 Run 代次过滤、取消回执与预览预算已有候选；逐 Provider 能力、写冲突域及审批/取消端到端仍未验收 | [ ] |
| PERF-09 | P2 | 自适应内存压力休眠 | 默认关闭；已增加内存压力 10m/2m/30s 阈值、保护媒体/焦点/未保存表单与文件选择、WebView/隐藏 Grid 进程释放及 URL+滚动位置恢复；未验收数据安全、加载和关闭竞态 | [ ] |
| PERF-10 | P2 | 基线/性能 CI/安装版 5、30 分钟实测 | 已新增 scheduled/手动 installed-client 持续采样 workflow、5/30 分钟脚本、采样精度和硬件 provenance；只有自测证据，未拿到安装版真实前后对比指标 | [ ] |

## 本轮变更与验证流水
- `97c714b2` — 后台化耗时 Tauri 命令，进程树 O(N) 汇总，大文件防护及进程树单测。
- `5448cbc2` — Grid 矩形 IPC 最新状态合并（仍需验证重启与定位时序）。
- `4e833a90` — 普通 Monaco 编辑器在文件切换时 setModel 复用。
- `4c79c782` — 750ms PID 感知的 ResourceStats 缓存。
- `78a02655` — Grid 按目标数量增量调整，保留存活 child。
- `bc078af1` — 暴露 Grid child 最近 URL 快照。
- `b08058ab` — Grid resize 时 URL 未变化则不重复导航。
- `675a0784` — Agent 只读工作区操作绕开全局写会话锁。
- 源码获取：GitHub connector，可读取与提交。
- Ubuntu 桌面：**离线**；GUI 验证：`GUI_PENDING`。
- CI 检查（`6849612c`，北京时间 2026-10-31 11:03 所见）：Engineering Governance、UI Safety、Hot-Plug Acceptance = PASS；Supply Chain Assurance 同一 SHA 同时存在 PASS 和 FAIL 运行，FAIL 是两条 **真实 RustSec 漏洞**；Full Validation 一轮 FAIL、一轮尚运行，详见下文。不得将此前成功运行当最新整套门禁已全绿。
- 实测改善数据：**无**。不得声称性能提升 x% 或 P0–P2 全部完成。

## 2026-10-31 最新真实 GitHub CI 核验（不等于安装版验收）

- 分支：`perf/p0-p2-20261031`；PR：[#43](https://github.com/code5m/browser-os/pull/43)，保持 Draft、未合并 master。核查 head：`6849612c96fdb4462444cf98907ba78d3f1f4ba8`。
- PASS：Engineering Governance [run 41162367498](https://github.com/code5m/browser-os/actions/runs/41162367498)；UI Safety [run 41162367479](https://github.com/code5m/browser-os/actions/runs/41162367479)；Hot-Plug [run 41162367484](https://github.com/code5m/browser-os/actions/runs/41162367484)。前置检查已实测 Native command registry 178/178、AppState 27/27、Rust/TS 交叉层契约、LSP/Agent 工作台配置与负向 fixture = PASS（但**不代表** Rust 编译/测试/打包通过）。
- FAIL：Full Validation [run 41162363966](https://github.com/code5m/browser-os/actions/runs/41162363966)，失败发生在 **Early frozen frontend size gate**。基线 `logs/m0-build-metrics/build-metrics-052b18a.json` 为 795,517 bytes，本次 `dist` 为 12,976,614 bytes、169 文件，增长 **1531.22%**；最大 chunk `ts.worker-Cjxrm33T.js` 6,989,587 bytes。门禁 30% 警告 / 45% 阻断。此为实际打包体积检测结果，需按相同构建口径核对 master 与历史基线，**禁止改大或绕开现有阈值来制造 PASS**。另一个 [run 41162367529](https://github.com/code5m/browser-os/actions/runs/41162367529) 核查时仍进行中。
- FAIL：Supply Chain [run 41162367493](https://github.com/code5m/browser-os/actions/runs/41162367493)，`cargo audit` 检出漏洞 **RUSTSEC-2026-0385**（`ctutils 0.4.2`，推荐 `>=0.4.4`）和 **RUSTSEC-2026-0418**（`libz-sys 1.1.29`，推荐 `>=1.1.31`）；同 head 较早 [run 41162363948](https://github.com/code5m/browser-os/actions/runs/41162363948) PASS，但不能抵消更新的 RustSec 数据库 FAIL。应先升级兼容依赖并重新审计、构建。
- 关键改动：`docs/engineering/governance.json` 已登记 `browseros-sustained-performance.yml`；LSP Session 后台回收和错误驱逐、Grid 关闭 WebView 后回收进程组、资源采样时间校准、休眠重激活检查、滚动位置恢复等已提交。**这都是 CODE_CHANGE，尚无完整 Rust/GUI/PSS 真实性能验收**。
- 避免连续短间隔提交使 Full Validation 自动取消。接下来采用小批次稳定提交 → 等待该 SHA 的完整检查 → 失败后定点修复。

### 下一步阻塞顺序（均未完成）
1. 核对并修复真实前端体积预算；提供相同构建方式的 master 对比和分 chunk 增长分析，严禁无审批改阈值。
2. 在 `Cargo.lock` 安全更新 `ctutils` 与 `libz-sys` 及相关上游依赖，确认 `cargo audit` 无漏洞；不要忽略 advisory。
3. 通过最新 SHA 的 Full Validation 全套（包括 `cargo fmt`、`cargo check`、`cargo test`、真实打包和 GUI 自动回归），处理新增测试与流式响应的潜在编译错误。
4. 补齐文件树大目录虚拟化、Monaco worker 增量同步、Agent session 写锁冲突域与完整基准。
5. Ubuntu 安装版独立实测前后 5/30min CPU、RSS/PSS、首屏及编辑/导航 p50/p95/p99；尚无数据不得记录提速百分比。

## 前端体积基线核对与 CI 修复（2026-10-31）

- 已核对 master@81a9feca 与 perf@8090f000 同口径构建：前者 12,975,246 B，后者 12,976,614 B（+1,368 B，+0.01054%）。
- 历史 M0 795,517 B / 45% 门禁未删除或改阈值，master 已不满足历史限额；属于独立历史治理问题，不能误归因本次 perf 优化。
- CI 增加已有 Monaco 有限预算审计及同 runner 构建 master 的 1% 性能增量审查线；代码已提交不等于 CI PASS，请以最新工作流运行结果为准。
- 详细策略：docs/engineering/FRONTEND-SIZE-DUAL-BASELINE-20261031.md。
- Rust 编译、真机 GUI、P0–P2 真实性能验收仍独立阻塞，严禁因体积门禁修复就将全部 TODO 标记完成。

## Rust 编译阻塞修复（2026-10-31）

- 已提交修复代码：Coding 缺失 HashMap 导入；LSP 未定义 URI、可变锁及遗漏的测试 URI；AI ProviderSemaphore 借用守卫；Tauri Channel IPC 必选命令参数。
- 保留 `coding_service` 命令名、来源权限、流式 delta/complete/error；调用方未提供流式回调时由 TypeScript bridge 显式传递丢弃事件的 Channel。
- 独立 Rust CI 检查前先真实执行 `npm ci && npm run build` 生成 `dist`，不是创建占位文件；不改变原有前端体积门禁。
- **这仅表示代码修改已提交；Rust fmt/check/test、Full Validation 和真机 GUI 仍须以最新 CI 实际结果验收，不能提前标记 PASS。**

## 未完成工作与复核重点
1. 立即确认各 GitHub Actions job 结果；有失败则定位原因，修复后重新运行。
2. 检查 Tauri Command 包装与 `main.rs` 内部调用签名，保证异步调用契约、权限不变；检查 Grid 增量 resize 不误导航且失败回滚正确。
3. 针对 Grid 关闭重开、不同 session/布局、快速拖动和缩放验证最新状态与错误重试。
4. 完成 PERF-05 LSP 持久安全 Session、PERF-06 TS/JS worker 增量同步、PERF-08 Agent 按 session 写锁/Provider 有界并发及 SSE 流式、PERF-09 自适应资源休眠、PERF-10 交互基准/安装版实测；不得将规划当完成。
5. Ubuntu 设备在线后跑发布版、真机 GUI、性能基线及对比；记录硬件环境、PSS/RSS、p95、原始日志与截图。
6. 全部门禁通过后再合并 `master`；受保护分支不执行强推。

## 结果准则
- `CODE_PASS`：构建与自动门禁实际通过。
- `PACKAGE_PASS`：实际打包成功并验证。
- `GUI_PENDING`：真实桌面尚未验收（当前）。
- `GUI_PASS`：用户确认桌面实测。
- `BLOCKED`：CI 失败、安全不变量破坏或必要验收条件不满足。

**结论（截至此记录）：P0–P2 未完成；已有部分 P0/P1 代码提交，但完整功能与真机验收仍未完成。**

## 固定分支对账（2026-12-04）

本文件前述 2026-10-31 记录属于历史性能分支，保留真实历史证据，不得在当前固定分支照旧实施或将旧 CI 结果当最新状态。当前认领及剩余范围见 [固定分支 TODO 对账](../product/fixed-branch-todo-reconciliation-20261204.md)。

PERF-07 当前新增源码候选：工作区递归目录每批 200 个子节点，目标路径所在批自动定位；同路径读取合并，刷新/切换根目录隔离迟到回执，旧请求不得释放新请求状态。未新增原生文件权限、未修改原有文件业务 owner 或 Agent tree_page。此为前端分批展示，不是全树虚拟滚动；万级文件 GUI、原生 IO 性能、并发刷新测试仍 NOT_RUN。禁止重复实施已经交付的批次显示和代次保护。其余 PERF 证据按对账表核对，未执行 CI 或安装。

## PERF-07 后续实施（2026-12-04）

基线 `f260fae501c9a1e5b8552c60015fd8b6f39fc2be`。在此前每目录 200 节点分批与请求代次保护基础上，工作区文件树默认采用全树可见节点投影 + 34px 固定行高 + viewport/overscan 虚拟渲染，保持已展开目录、定位和原 FileTreeNode 的菜单/拖拽/打开逻辑；拖拽源额外挂载以免滚动时被卸载。提供原分批模式作为显式退路，150000 个可见节点上限明确提示；不改变 native listDir、文件权限或 Agent tree_page。纯逻辑新增 10001 子项夹具、窗口范围、拖拽固定和折叠/加载状态测试，尚未执行。全树虚拟渲染候选已交付，不重复实施；真实万级节点滚动、拖拽、定位、键盘焦点、两平台 WebView、内存和原生 IO/并发刷新验收 NOT_RUN。

本轮进一步固定虚拟窗口中的键盘焦点与拖拽源，跨窗口上下/Home/End 导航及拖拽结束清状态；已提交候选，实际焦点、拖拽及性能验收 NOT_RUN。

## PERF-02 资源采样准确性补充（2026-12-04）

基线 `5e926a8b93fd21663d89191ad6ebe0aeb7f0ba44`。当前 tab_runtime.rs 已有 O(N) 进程树汇总、阻塞线程池、750ms 缓存及 RendererProcess 身份（含 spawn_epoch）。此次修正 Linux/Windows RSS 读取失败被当作 0 的语义：未知子树不返回已知总量，确实测得的 0 与缺失区分；不完整循环不冒充完成树。扫描期间原生 owner 变化时有限重试一次，再失败返回错误，不把旧拓扑统计冒充当前；blocking 路径变化时标为未知。状态栏保留最后样本但醒目标记旧值和收到时间，隐藏/失败不显示实时低内存预警。增加合成缺失值/循环回归，NOT_RUN。未改变休眠、WebView/GTK 或进程终止策略。RSS 仍非 PSS，系统进程采样仍非原子快照，无法保证任意外部 PID 重用识别；需真实 Windows/Linux 与系统工具比对。本次已提交范围不重复实施。

## 当前源码 owner 核对（2026-12-04，基线 `878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba`）

| 项目 | 现行源码已核对范围 | 剩余验收（NOT_RUN） |
| --- | --- | --- |
| PERF-04 | [Linux Grid 进程 owner](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/grid_process.rs)、[Windows Grid 进程 owner](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/grid_process_windows.rs)、[生命周期](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/grid_lifecycle.rs) 已有 spawn/reuse、关闭/retirement、shutdown 等路径。 | 真机关闭、重复建关、孤儿进程和 native WebView 清理；不重写已有生命周期，不以源码推定清理成功。 |
| PERF-08 | [coding 会话/工作区 owner](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/capabilities/agent/coding.rs)、[执行 owner](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/capabilities/agent/execution_owner.rs)、[Rig transport](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/framework/ai/rig_transport.rs)。Rig 现行为绑定单 HTTPS endpoint/model 的有界 unary 请求，而非直接以历史 SSE 结论覆盖所有 transport。 | 逐 Provider 确认实际有界并发、流式支持、取消传播和真实审批/恢复；已存在的锁、限额和执行 owner 不重复实施。 |
| PERF-09 | [自适应窗口、批量预算、保护及策略代次](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/bridge/tab_runtime.rs#L850-L920)；[Linux 空白页约束](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/grid_process.rs#L560-L571)；[Windows 空白页约束](https://github.com/code5m/browser-os/blob/878e3a15f5fb0c4d62b0f18b7451acbee5ae41ba/src-tauri/src/grid_process_windows.rs#L348-L360)。Grid 无完整会话快照时仅回收 about:blank，不能将 URL+矩形视为可恢复任意网页。 | 真机压力、媒体/草稿/焦点保护、禁用竞态、重新加载及内存回落；不得放宽现有保护。 |

本轮补齐源码定位，不宣称上述实际回归通过。性能结果与平台验收仍以当前分支真实记录为准。

## PERF-06 Monaco 生命周期与异步模型同步补充（2026-12-04）

基线 `56776a815a7f10416f92b07a49c893e7242042c1`。静态确认旧编辑器在异步语言服务加载前可能仍绑定待淘汰模型；首次异步 import 完成后未检查已卸载就注册全局 Monaco provider / marker listener；worker 同步先捕获 URI，再等待注册，可能向过期代次提交已关闭模型。此次先解绑再回收，保留编辑器实例复用，owner 外部值回填不触发草稿回写；初始化、模型同步和诊断按当前 owner/挂载代次失效，检查已 dispose；最后释放在清理 finally 执行。新增实际 Monaco 浏览器夹具早卸载、快速 TS/JS 切换、最后 worker 回收断言（NOT_RUN）。不新增语言进程、外部包下载或权限，既有 Monaco 真实客户端/跨平台验证仍未执行，禁止重复实施。

## PERF-08 / Agent 运行回执与取消交互补充（2026-12-04）

基线 `2546b366241781ebb4e39f7b0cc9d9588abe2cb2`。静态确认 CodingWorkbench 仅对 session 事件检查项目代次，delta/error 可在同项目旧 Run 终止后迟到；取消回执无 Run 代次且重复点击可覆盖新状态，异常恢复可能以空 ID 查询，成功回执会清空运行期间新输入。本次全部 stream 事件与取消响应按项目代次 + Run ID + 活动态核验，取消采用请求中/已请求/未知状态，明确等原生终态，不重复启动；未知取消允许重请求同一 Run；不以空会话 ID 恢复，不自动重试/批准；终态清空临时预览、保留运行期间新草稿，错误不回显流式原始异常。实时预览上限 64 KiB UTF-8，截断仅影响界面预览，不影响已持久化会话。新增 UTF-8 容量、迟到 delta/error、取消回执交错夹具（NOT_RUN）。Rig unary 不伪称 SSE；真实 Provider、桌面审批、执行与恢复仍未验收，禁止重复实施已交付范围。

## 2026-12-04 构建日志专项 BUILD-01～09

[固定分支构建专项对账](../product/fixed-branch-todo-reconciliation-20261204.md) 已记录历史资源、Monaco 模型按需加载、Rust/GLib/PTY 局部告警和真实模块归因的源码交付。GLib 12 个文件逆向还原原始 blob 已逐一核对，但完整 checker、编译及 release 运行回归 NOT_RUN。三个 Monaco 大 chunk 与剩余 native dead_code、实际总量/耗时/RSS 仍需当前真实构建图与调用图；不得提高体积阈值或盲拆/删。保留所有既有门禁与历史记录；禁止重复实施已交付源码范围，未勾最终验收。

## 2026-12-05 构建日志专项后续：BUILD-04 / BUILD-07 / BUILD-08

固定分支 `ci/browseros-v2-final-20261127`。本轮源码子项已交付，不重复派发；真实编译、测试、打包和性能验收仍 NOT_RUN。

- [x] BUILD-04 分包策略：以 Rollup 实际静态依赖图、强连通分量和懒加载入口需求划分 Monaco 模块，480000 字节源代码分组目标，不拆循环分量、不强拉共享模块；生产 Vite 接入显式 manualChunks，生成产物阶段拒绝 Monaco 进入入口静态依赖及新增涉及 Monaco 分组的静态 chunk 循环。保留原 vendor 分类。[56596bc](https://github.com/code5m/browser-os/commit/56596bc59532bf82722423ca1caee4151d043deb)、[ee846dc](https://github.com/code5m/browser-os/commit/ee846dc5b733cca740aa8ebe19a688efdf7b33c4)。
- [x] BUILD-07 局部 Rust dead_code：删除当前文件无调用的私有恢复辅助函数 present_hash/read_recovery_file，Unix 专用 Read 导入按平台编译；会话 flush 仅测试读取的 session_id、原始失败文字与跳过原因保留在 test cfg 中，生产仍保留原成功/失败/跳过分类、草稿变更对账、退出门禁和脱敏 DTO。[dc7365c](https://github.com/code5m/browser-os/commit/dc7365c0b63b444bce59984eb13a6529ea97f103)、[ab7c9bb](https://github.com/code5m/browser-os/commit/ab7c9bba1c504b968f86ba134961125e260dc2bb)。
- [x] BUILD-08 构建参数及测量工具：Terser passes 8 调整为 4，仍使用 maxWorkers=1、原压缩选项、原质量与体积预算；新增 `npm run benchmark:frontend-build -- --rounds=3`，在同一干净 checkout 的隔离临时输出目录串行比较 legacy-8、split-8、split-4，记录 Vite 耗时中位数、实际输出字节、超 500 kB JS、Monaco 主图 chunk 清单与产物摘要，不覆盖 dist、不安装、不将失败当作测量。原有前端大小核验仍保留。图分组回归夹具已接入 check:coding-workbench。[4edd4f6](https://github.com/code5m/browser-os/commit/4edd4f62298e57880889518808024e81629dfff5)、[22da814](https://github.com/code5m/browser-os/commit/22da814d97121b2cba30bb9481ff1012262089dd)、[ecc700c](https://github.com/code5m/browser-os/commit/ecc700cebad645a2df00a7ac9e31f94de3feb855)。
- [ ] BUILD-04/08 实际构建图及三组压缩产物、构建耗时、总字节预算、xterm 与其他 vendor 分组、Monaco 语言服务及真实 WebView 验收 NOT_RUN。480000 是分组启发值而非输出上限；单模块/循环分量可能仍大于 500 kB。基准仅测前端 Vite，排除 npm prebuild、Rust、安装、冷启动及 RSS；本轮没有耗时或提速数据。
- [ ] BUILD-07 Windows/Linux 全量 cargo check、现有测试及剩余 native dead_code 调用图复核 NOT_RUN；未删除未证实无调用的原生公共/IPC/跨平台接口。
- [ ] 本地 Desktop Commander 设备离线，无法执行用户机器构建。本轮没有启动 CI、测试、编译或安装；不得把源码提交记为 CODE_PASS、性能达标或零警告。真实结果若超原预算或出现运行回归须回调分组或压缩策略，不能抬高阈值。
