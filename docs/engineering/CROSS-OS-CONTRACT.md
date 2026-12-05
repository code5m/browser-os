# BrowserOS 跨操作系统契约与验收矩阵

适用 Windows / Linux / macOS 预适配。来源基线 `a6bf96b86866b3e9f3c547e77713a08a75da81de`；本轮仅源码候选整改，未运行构建、测试、门禁、安装或 Actions。保留 ADR-20261125 和现有锁定规则。

## 共享边界与平台差异

| 域 | 共享权威 | 平台适配边界 | 当前状态 |
|---|---|---|---|
| Browser | Rust Browser Owner、页签状态与回执 | WebView2 / WebKitGTK / WKWebView | Windows/Linux 已有实现，macOS 未验收 |
| 文件 | Workspace Owner、授权根、冲突与草稿保护 | Windows 句柄、Linux 文件描述符、macOS 安全访问待专项 | 不承诺任意外部写者 CAS |
| 下载 | Native download observation、历史与任务状态 | 各 WebView 下载接口；controls 以实际任务返回为准 | 不根据 OS 猜测暂停/取消；未知终态不冒充完成 |
| 恢复 | 原生回执、代次、权威故障域 | 进程监管与隔离 | 未确认故障或无恢复资格不得开放按钮 |
| 资源 | 共享预算与调度 | Windows Job Object、Linux cgroup、macOS 待验证 | 不宣称等价硬上限 |
| AI / MCP / Skills | 现有 Foundation、Owner、模型/工具/审批契约 | 系统执行、凭证、进程传输 | 不新增第三运行时 |
| Git / DB / 终端 | 原有 Capability Owner / public API | 平台进程和受保护存储 | 不复制业务 Store |
| 窗口 / 快捷键 | Vue Shell、逻辑像素、操作语义 | Win32、GTK、AppKit | 锁定 GTK 热路径保留 |
| 发布 | 同一源码、证据绑定、独立验收 | NSIS/MSI、DEB/RPM、DMG/PKG 目标 | macOS 未发布、未验证 |

## 源码门禁

- `native-commands.yaml` 中 `runtime_guard: "legacy-main"` 仅记录已进入现有明确审核集合的 69 个命令；不等于所有命令均获得授权。新增命令需显式审核，不能从登记或 ACL 自动生成运行时授权。
- 现有 inventory、command-set consistency、native legacy security 三组门禁共同覆盖 Rust 定义/注册、前端调用、权限与已审查运行时 guard；新增正反向一致性、远程 ACL 不得包含 main-only 命令、dev main 限定回环地址检查。它们是静态契约检查，不是完整运行时安全证明。
- `npm run check:os-platform-contract` 运行上述既有门禁及诊断投影回归。保留 `check:multiplatform` 作为内容发布平台检查，不混淆操作系统。
- 不修改工作流触发器、门禁阈值、Rust Owner 或锁定原生 WebView 布局与生命周期。Windows/Linux 工作流继续复用既有 `windows-linux-v2-experimental.yml` 和 Developer Feedback；macOS 新 lane 必须在实际目标机验证后登记。

## 构建指纹与发布证据

Vite 和 Cargo 分别获取 Git HEAD、分支、工作树状态。策略摘要为有序文件路径和 LF 规范化内容的 SHA-256。原生通过已经受限的 resource_stats 返回只读元数据，不扩张 IPC 授权。运行时显示实际目标 OS/arch、Rust crate 版本、渲染 IPC 协议、构建模式及引擎家族（不是引擎实测版本）。无 Git、dirty、debug、缺字段均不能判为正式一致。指纹相同仅证明所报告源码/策略匹配，不是签名、产物校验或 GUI PASS。

发布必须分别记录每个平台：源 commit、前端/原生指纹、协议、构建模式、安装包 SHA-256、安装入口及运行 PID、安装后冷启动证据、验证日志、GUI 截图。不同 OS 的二进制哈希不要求相同；同一平台的安装包和实际安装产物证据必须匹配。不得删除用户数据来替代旧进程诊断。

## 20 项验收（初始均 NOT_RUN）

记录真实运行后填写证据链接、commit、产物 hash、时间与结果。macOS 为待接入目标，不计入 Windows/Linux PASS。

| ID | 级别 | 操作及判据 | Windows | Linux | macOS |
|---|---|---|---|---|---|
| OS01 | P0 | 安装版冷启动、网页加载和真实绘制 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS02 | P0 | 新建/切换/关闭页签；普通关闭不弹窗 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS03 | P0 | 前进/后退/刷新；原生回执与网页实际状态 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS04 | P0 | 授权文本读取成功，未授权读取拒绝 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS05 | P0 | 目录访问及无权限诊断 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS06 | P0 | 图片预览懒加载、错误状态 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS07 | P0 | 中文/空格/Unicode 路径；大小写语义按文件系统 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS08 | P0 | 文件创建/保存/冲突；草稿保持 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS09 | P0 | 重命名/移动/删除与确认 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS10 | P0 | 越权、符号链接/重解析点、祖先替换拒绝 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS11 | P0 | 远程 tab/grid 调主窗口命令拒绝，受限回传正常 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS12 | P0 | 下载、取消、实际 controls 与未知终态 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS13 | P0 | 页签故障恢复、迟到回执、旧代次隔离 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS14 | P0 | 资源预算、进程退出与系统级限制证据 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS15 | P0 | 发布模式、前后端指纹、无 dev server、安装入口 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS16 | P0 | 覆盖升级，旧进程不接管，核对安装产物 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS17 | P1 | AI Agent、MCP、Skills、审批及取消 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS18 | P1 | 快捷键/窗口/默认浏览器真实动作 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS19 | P1 | 长时间运行与资源回收 | NOT_RUN | NOT_RUN | NOT_RUN |
| OS20 | P1 | 高 DPI、多屏、窗口/网页几何 | NOT_RUN | NOT_RUN | NOT_RUN |

## 尚待实施或实机核验

完整平台能力接口（浏览器、下载、截图、恢复、文件授权的真实运行态组合）、全域重复业务扫描及需要平台证据的原生重构尚未完成。现有下载/恢复 Owner 保留，不能仅凭源码保证每个平台可用。macOS 的安全路径、隔离、TCC、WKWebView、安装/签名需独立实现和验收；不把现有占位适配器当作支持。发布级自动产物 SHA/PID 证据和跨平台原生/安装/GUI 验收均未执行。本轮状态 SOURCE_CANDIDATE / NOT_RUN / GUI_PENDING。


## 专项第二轮：三个源码整改闭环（2026-12-03）

基线 `c4bdaf790ec3aeb0d7b9115578aa9f20b2fe4fa1`。未运行编译、测试、CI、安装或 GUI。

| ID | 已完成的源码事项 | 证据入口 | 验收 |
|---|---|---|---|
| CP-R2-01 | 四处 native 审计/门禁统一使用 repository-relative POSIX 路径，修复 Windows 路径分隔符导致的来源匹配和证据路径漂移 | inventory、capability boundaries、legacy security、legacy review generator | NOT_RUN |
| CP-R2-02 | 冻结 remote telemetry 与 BFC ACL 的精确命令和 capability 范围；核对 dev/release main 权限一致性，阻止非 legacy 命令被误加入远程 ACL | tests/check-native-legacy-security.mjs | NOT_RUN |
| CP-R2-03 | Linux 安装/解包启动区分、实际 /proc/PID/exe 字节核验及 JSON 证据；Windows smoke 核对实际进程映像路径、磁盘摘要和启动时间 | scripts/verify-installed-client.sh、scripts/windows/verify-installed-browseros.ps1 | NOT_RUN / GUI_PENDING |

Linux 的 package-process.json 仅为观察记录，不是签名或源码到产物的密码学证明。Windows 的进程映像路径加磁盘摘要不等于映射内存字节摘要。现有 Windows NSIS payload 验证及发布流程保持不变；完整发布清单、产物与 Git 构建指纹绑定和 macOS 原生验证仍需完成。任何 smoke 或 first-paint probe 都不得替代 GUI_PASS。


## 专项第三轮：浏览器运行态契约（2026-12-03）

基线 `9cc9c4ebeaada1b3884830787d90eb8afe572ab4`。三个独立源码事项如下；所有回归源码 NOT_RUN。

| ID | 实际修改 | 验收状态 |
|---|---|---|
| CP-R3-01 | Rust Browser Owner 声明已编入的下载适配器，前端从已核对 Owner 快照投影 unknown/unsupported/embedded/isolated；旧客户端缺字段不猜测普通模式，不显示可操作下载入口 | NOT_RUN |
| CP-R3-02 | 下载任务和历史共享严格运行时校验（平台、任务 ID、u64、文件名、历史去重、状态及允许的控制集合）；重新查询库存撤销旧任务确认，保留原生准入复查与未知结果语义 | NOT_RUN |
| CP-R3-03 | 故障域快照二次核对相同 scope；确认前复查 epoch/sequence/ticket/scope，单页签回收前复查 PID/代次与逻辑页签身份；不自动替换用户已确认目标 | NOT_RUN |

复用 `tab_mutation`、原有 download adapter、现有 Browser Store；不新增 IPC 命令，不改变原生热路径、权限或 CI 工作流。适配器声明仅表示代码具备查询路径，不证明实际监听注册、每个下载对象支持控制或完整平台 GUI 可用。macOS 下载原生适配尚未实现；截图能力、全域重复业务收敛、发布证据及三平台实际验收仍需独立完成。


## 专项第四轮：截图、文件安全适配和错误诊断（2026-12-03）

基线 `3a83d1b33ac806d57f2deaa427676006645f32c8`，三个独立源码事项，编译/测试/安装/GUI NOT_RUN。

| ID | 实际修改 | 验收 |
|---|---|---|
| CP-R4-01 | 统一宿主发布与独立截图 PNG 字节/尺寸预算；既有截图 Owner 返回适配器能力、资源限制，UI 与桥接启动前拒绝未知或不支持模式；Rust 再校验 | NOT_RUN |
| CP-R4-02 | safe_paths 统一声明 Linux 目录描述符、Windows 句柄或未实现；经现有 build identity 暴露只读声明；文件读取、创建、修改、删除、移动等在原生授权之后检查适配器，无不安全降级 | NOT_RUN |
| CP-R4-03 | 文件路径策略、常见文件 I/O 失败及工作区用户提示统一稳定错误码；未知失败保留草稿并要求核对；不在已迁移提示中展示任意原生路径或错误负载 | NOT_RUN |

截图限制：PNG 32 MiB、单边 16384 像素、总像素 1600 万；独立宿主预算 2 GiB、截图阶段时限 60 秒、独立交互等待 600 秒。这些是声明与准入限制，不代表当前页 WebView 具有 2 GiB 硬上限、宿主已经完成内核委派、或截图已成功。macOS 安全文件和截图发布适配仍未实现。未扩大权限、未改 CI 工作流、未改变底层文件安全原语。发布证据、全域错误迁移及实机验证仍需继续。


## 专项第五轮：Agent / Skill、MCP 和终端契约（2026-12-03）

基线 `684c28ec6139e5123c2321796b285180607476dc`。三项独立源码整改，编译、测试、安装与 GUI 均 NOT_RUN。

| ID | 实际整改 | 验收 |
|---|---|---|
| CP-R5-01 | Agent/Skill 校验请求代次隔离；清空或新请求后禁止旧回执覆盖；共用既有定义脱敏函数，保留只读校验与执行闸门 | NOT_RUN |
| CP-R5-02 | MCP 审批要求完整规范的 SHA-256 revision、唯一且非空的凭据/环境授权项；拒绝 NUL 参数及大小写冲突环境名，审批摘要绑定执行平台；明确 Windows AppContainer 与 Linux 用户进程的不同隔离语义 | NOT_RUN |
| CP-R5-03 | 终端启动目录由现有 term_spawn_channel 可选参数传递，使用原生 PTY CommandBuilder.cwd，启动前复用工作区根路径校验；旧客户端未确认 cwd 时进入现有回收流程，不再拼接 cd shell 文本 | NOT_RUN |

环境变量名称大小写冲突在两平台统一拒绝，属于更严格的可移植配置约束。终端 cwd 回执仅确认启动参数已交给 native spawn，不代表 shell profile 不改变目录；终端后续交互不构成文件系统沙箱。未新增 IPC 命令、平行 Owner 或放宽权限，未改 CI 工作流。macOS MCP 本地执行及三平台实际运行验证仍未完成。


## 专项第六轮：Git、数据库与原生菜单交互（2026-12-03）

基线 `0f8571725d86df8927436a36ff027f74f73ea68e`，三个独立源码事项，全部编译、测试、安装与 GUI NOT_RUN。

| ID | 实际修改 | 验收 |
|---|---|---|
| CP-R6-01 | Git 仓库切换同步清空旧状态/分支/错误，旧刷新不能续发新仓库 diff；切文件清空旧 diff，审批预览核对仓库和操作，过期请求不得释放新审批锁 | NOT_RUN |
| CP-R6-02 | 数据库连接列表采用最新请求代次，连接验证回执匹配请求 ID，异步返回不改写已切换的查询页签，保留现有原生凭据和权限路径 | NOT_RUN |
| CP-R6-03 | 原生菜单子项继承父级禁用状态，拒绝过期/重复回调和无效坐标；回调绑定当次菜单生命周期，未改变底层 GTK/WebView 窗口实现 | NOT_RUN |

这是已有共享 UI 缺陷的源码修复，不是对所有 Git 路径、数据库驱动或系统快捷键的实机验收。回归测试源码已补充，未执行。

## 专项收口：冻结范围与结案标准

本专项以现有 20 项 OS 验收矩阵为固定验收范围，以既有 Windows/Linux 运行契约为当前支持目标，macOS 仅预适配。第二至第六轮记录的 15 个独立源码事项均为 SOURCE_CANDIDATE/NOT_RUN，不是 CODE_PASS。第一轮权限、构建指纹及治理基础也须复核。

| 剩余验收包 | 范围 | 结案证据 |
|---|---|---|
| A | 已修改模块统一复审；前端/Rust 类型、命令和共享回归门禁，包含跨轮接口兼容 | 同一冻结 commit 的实际检查及构建结果 |
| B | 发布清单、安装包与运行进程证据；原生能力及 20 项 Windows/Linux 实机矩阵 | 各平台独立包和运行证据；真实 GUI 验收 |
| C | macOS 预适配边界核查、能力未实现的明确标记 | 不误报可用，不承诺未实现的 macOS 原生功能；真正接入另立需求 |

上表是验收包，不是新的缺陷计数；不能把未验证风险当成已证实故障。仅当已有范围的复现、实际检查或明确契约证据证明缺陷时新增修复条目；记载证据、影响、修复及回归验证。新增功能或超范围优化另列，不默认纳入。每轮至少完成 3 个已有独立事项；最后不足 3 项按实际结案。未获得真实执行授权或目标机时标为 BLOCKED/NOT_RUN，不扩大范围或假报通过。

## 2026-12-04 固定分支增量状态

参考 [固定分支对账](../product/fixed-branch-todo-reconciliation-20261204.md)、[历史模块映射](../product/legacy-todo-mapping-20261204.md)。Git 交互式 Rebase 执行候选当前仅 Linux；Windows/macOS 仍为计划演练。Git Hook 观察、宽表草稿分页、资源采样未知值保护已有增量源码，均未真实构建或验收。原平台矩阵不批量标完成，按系统分别记录实际证据；不运行 CI 或安装以伪造结案。


## OS12 / 历史模块 11 体验增量（2026-12-04）

DLUX-01/02/03/04/05/07/08 已提交共享 UI 候选 [2af3aa4](https://github.com/code5m/browser-os/commit/2af3aa4510c1c609e67a1607753e2e1a40820ec4)，DLUX-06 受信任原生路径未接入。定时任务沿用既有 task_list、调度 owner 和权限，添加原生历史及水位保护 6577999/50eaba1，前端结果中心 8f5fac2/67bcf42。各平台的原生任务、下载终态、键盘与布局、真实系统时区/恢复等仍 NOT_RUN，不改 OS01～OS20 的任何验收结论。详见 [固定分支对账](../product/fixed-branch-todo-reconciliation-20261204.md)。

## 2026-12-05 本轮固定分支增量交付

状态口径：`[x]` 表示指定源码子项已提交，不代表编译或真实环境验收。此前历史记录保留，以下覆盖同名子项的旧状态。所有回归夹具与真实环境检查均为 `NOT_RUN`。

- [x] DLUX-06 活跃原生宿主的完成下载操作源码：Linux/Windows 从准确的 native transfer 对象读取目标文件；由现有 tab_mutation 路径进行用户确认及 owner/epoch/PID/transfer ID 检查；拒绝路径猜测、无效名称、链接/reparse、设备/目录文件等；允许受限非可执行文件类型打开及打开所在目录。文件关联 dispatch 不代表桌面已成功打开，也不是跨进程文件系统 CAS。原生路径不进 WebView DTO 或历史。[976ccb7](https://github.com/code5m/browser-os/commit/976ccb7a8cdaa4ff97c6f9f3892a27690f398e8b)、[cfb6f3c](https://github.com/code5m/browser-os/commit/cfb6f3cb256ebe97ce72ec81c5e198ccd17347bf)。
- [ ] DLUX-06 历史/宿主已退出的文件路径授权、macOS 原生适配器及真实桌面打开/文件夹定位验收仍未实现或 NOT_RUN；不显示虚假打开成功。
- [x] TASKUX-07/09 当前运行与独立取消源码：既有 task_list 在既有锁内附带 scheduler 在飞运行的 task_id/run_id、触发、次数、开始时间和状态；旧 DTO 或失败禁用取消；二次确认前后精确匹配并复用 script capability cancel_script。取消回执只说明请求返回，不改未来计划，不冒充终态；持久回执仍为最终事实。[cfb6f3c](https://github.com/code5m/browser-os/commit/cfb6f3cb256ebe97ce72ec81c5e198ccd17347bf)。
- [ ] TASKUX-08 真实无人值守 Agent 调度须接入原有 execution owner 及显式授权；TASKUX-09 操作系统、关闭应用后的调度/通知、跨设备通知和送达确认尚未实现。TASKUX-10 重试配置代次及重启未知运行恢复仍需独立处理；运行取消/历史真实回归 NOT_RUN。

其余 PERF-01～10、OS01～20、安装版/实际 GUI、真实 Provider/Agent/工具/权限、独立审核及完整验证仍不得标为 PASS。未编译、未运行自动化测试、未触发 CI、未安装或部署。禁止重复实施上述已提交的源码子项，优先验收或补齐明确缺口。

## 2026-12-05 · TASKUX-10 重启恢复与 DLUX-06 历史定位续交付

固定分支 `ci/browseros-v2-final-20261127`；执行 ChatGPT，独立复核待安排。勾选仅表示指定源码子项提交，覆盖历史同名旧状态。编译、自动化、CI、实际运行、GUI、安装及跨平台验证均 NOT_RUN。

- [x] TASKUX-10（P0 / 高 / 高）跨重启准入身份与终态恢复：在同一 task-store lock、现有 script_runner 的 before_spawn 回调内持久化唯一 run ID、task/target ID、slot/attempt/trigger；仅记录无参数/路径/输出/凭据的元数据，单文件 512 KiB、最多 200 未解项，复用原生私有数据目录原子写及读回核对。调度/手工触发/重试拒绝未解同任务或同目标，损坏记录暂停调度；原生终态写入任务历史后才撤销准入记录。跨重启只在匹配准确 task receipt 或独立 script terminal receipt 后恢复；不从旧进程重建重试链，无记录不是失败。[b9ce58d](https://github.com/code5m/browser-os/commit/b9ce58dab2eddd4adcb116e26302904b9f9ad1b5)、[6228c60](https://github.com/code5m/browser-os/commit/6228c60b7c5331f67cf29286687b72ac4e23ee78)。
- [x] TASKUX-10（P0 / 高 / 高）显式人工对账：用户核实旧执行者和外部任务均已结束且无迟到效果，并选择外部结果已生效/未生效；主窗口新增独立 `task_reconcile_unknown`，原生核对 exact task/run ID、当前 owner、运行表和来源；先暂停关联任务并推进调度处理水位（不代表执行），再原子记录人工核对并解除旧准入门禁；不派发、不自动恢复任务、不伪造成功或失败回执。人工核对记录最多 500 条，任务列表最多展示 50 条；命令、main 注册、主窗口 ACL、native command registry 和 scheduler 白名单及夹具同步；不向远程 WebView 授权。[a95302a](https://github.com/code5m/browser-os/commit/a95302ade83473b6804ec3f4684910b8c93b22c1)。
- [x] TASKUX-10 UI/回归候选：展示未知旧运行、准确 ID 和相关目标阻断，人工核对与原生终态分开展示；明确确认后才提交，不将应用进程消失等同外部任务结束。新增 durable fence、同目标防重、精确撤销、损坏保留、人工对账重复拒绝、回执匹配测试候选。[6228c60](https://github.com/code5m/browser-os/commit/6228c60b7c5331f67cf29286687b72ac4e23ee78)、[a95302a](https://github.com/code5m/browser-os/commit/a95302ade83473b6804ec3f4684910b8c93b22c1)。
- [ ] TASKUX-10 实际验收：编译、退出/强杀/磁盘故障/历史淘汰/迟到外部结果/并发手工及计划/重启/人工核对/平台验证 NOT_RUN。应用不能证明旧外部执行已结束，人工结果属于操作者核对声明；不宣称对任意脚本外部副作用或非调度入口提供全局 exactly-once。
- [x] DLUX-06（P1 / 中 / 高）已保存历史同会话定位：从现有原生 owner 返回 epoch 获取会话，核对历史 session、tab ID、PID、spawn epoch、native instance 及 transfer ID；先重新读取原生下载对象，定位及高亮同一项，仅允许使用该项当前返回的原生打开操作，并继续原显式确认流程；不直接以历史数据派发控制、不猜测路径、不自动打开。[6228c60](https://github.com/code5m/browser-os/commit/6228c60b7c5331f67cf29286687b72ac4e23ee78)。
- [ ] DLUX-06 历史跨重启、宿主销毁后的文件打开仍未接入；历史仍不含可授权复用的文件路径/身份，不能从文件名推测。须先实现独立受信任文件回执与权限契约，真实 Linux/Windows/macOS 下载、文件关联、路径及 GUI 验收 NOT_RUN。


## 2026-12-05 · GITUX-02 交互式 Rebase 平台源码扩展

- [x] 统一 Git 交互式 Rebase 的 Linux/Windows/macOS 源码路径；Windows 临时目录固定在实际 Git 目录卷，继续/中止沿用原状态与回执门禁。
- [ ] Windows/macOS/Linux 真实 Git 版本、跨卷、路径字符、冲突恢复、取消和安装版验收 NOT_RUN；OS 平台矩阵不因源码扩展而改为 PASS。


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
