# BrowserOS Git 界面竞品差异 TODO

认领、决策和审核统一登记到 [BrowserOS Agent 需求与任务总入口](agent-intake-todo.md)。

## 2026-12-04 · 首批验收更新（dot，16:40 北京）

- **GITUX-01 · 已有源码候选，待独立审核。** [实现候选](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749) 已将预览解析出的选中提交绑定到创建命令：[界面传入选择](https://github.com/code5m/browser-os/blob/4bc9dd81eed669eff891085fb99cf424f29063f7/src/capabilities/git/ui/GitStudio.vue#L459-L467)、[原生固定起点](https://github.com/code5m/browser-os/blob/4bc9dd81eed669eff891085fb99cf424f29063f7/src-tauri/src/capabilities/git/studio.rs#L1113-L1123)、[执行时必须使用该起点](https://github.com/code5m/browser-os/blob/4bc9dd81eed669eff891085fb99cf424f29063f7/src-tauri/src/capabilities/git/studio.rs#L1314-L1318)。原「只传分支名」描述保留为实现前问题，不再当作当前实现。源码含回归用例，不代表执行过。
- 验收仍需要：同一临时仓库选旧提交 A（当前 HEAD B），新引用指向 A、HEAD 与工作区不变；分别核对历史行、分支行、工具栏三种入口的实际起点，取消不创建、换仓及旧预览不生效。分支行与工具栏的行为未做桌面复核；不默认等同历史行。全部 **NOT_RUN**，不关闭 P0。
- **GITUX-03 · 代码候选待审核。** [现有实现](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749) 根据合并、变基、挑拣当前状态显示合法操作；还缺两处冲突、继续/中止、重新进面板的安装版验收。其他编号与审批状态不变。

阅读图解：[Git 工作区与交互场景](browseros-ui-visual-guide-20261204.md)。图为设计示意，验收 NOT_RUN。

首轮：2026-12-03；BrowserOS 源码基线 `4e7d9754e323189126c7bb0bd8d8a839e8043ed0`。
参照 [IntelliJ IDEA Git Log](https://www.jetbrains.com/help/idea/log-tab.html)、[IDEA 分支应用变更与变基](https://www.jetbrains.com/help/idea/apply-changes-from-one-branch-to-another.html)、[IDEA 冲突解决](https://www.jetbrains.com/help/idea/resolve-conflicts.html) 和开源 [Rebased](https://github.com/DetachHead/rebased)（[已有选型证据](../design/rebased-prototype-audit-2026-10-20.md)、[上游版本 1.1.24](https://github.com/DetachHead/rebased/releases/tag/1.1.24)）。这是源码与官方资料对照，不是已安装版测评；以下全部待评审，桌面验收 **NOT_RUN**。

已有功能不再记为缺失：Changes 与分块暂存、历史及分支图、分面板布局、原生变基入口、操作预览、冲突编辑和提交确认。差异聚焦从点击到完成的体验。

- [ ] **GITUX-01 · P0 · 功能与界面承诺：从所选提交新建分支。** 现有入口传入 `commit.oid`，原生预览未固定这个起点，执行只传新分支名，因此仍按当前 HEAD 创建（[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L445-L457)、[原生 Git Studio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src-tauri/src/capabilities/git/studio.rs#L1113-L1117)、[原生 Git Studio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src-tauri/src/capabilities/git/studio.rs#L1295-L1301)）。[IDEA 分支管理](https://www.jetbrains.com/help/idea/manage-branches.html)作为参照。验收：选中与 HEAD 不同的提交，预览显示原始目标和精确哈希，新分支指向所选提交；取消不创建、不自动切换或推送，旧预览不能套用到不同仓库。此为源码证据，尚无 GUI 回执。
- [ ] **GITUX-02 · P1 · 功能 / 交互：交互式变基计划。** IDEA 支持从历史发起交互式变基，对提交重新排序、改说明、合并或丢弃；BrowserOS 现有主入口为指定上游的普通变基（[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L644-L658)、[原生 Git Studio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src-tauri/src/capabilities/git/studio.rs#L1329-L1332)）。验收：独立计划面板显示仓库、源、目标和待操作提交，不确认不改历史；遇到已发布分支、未干净工作树或预览过期，保留现有限制，不自动推送。
- [ ] **GITUX-03 · P1 · 交互 / UI：冲突按当前操作收口。** IDEA 有待解决文件列表及逐文件合并；现有单文件工作区和多列预览保留，非 Clean 时底栏展示多种操作的继续/中止按钮（[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L637-L642)、[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L744-L750)）。验收：显式显示当前是 merge / rebase / cherry-pick 哪一种、未解决文件和进度，只提供该操作合法动作；两处冲突需全部处理，重新进面板能找回剩余，取消不能被显示为完成。
- [ ] **GITUX-04 · P1 · 功能 / 交互：按提交哈希定位而不是只搜消息。** 历史输入写着 “Text or hash”，原生文本路径使用 `--grep`（[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L724-L734)、[原生 Git Studio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src-tauri/src/capabilities/git/studio.rs#L670-L702)）；以 IDEA Git Log 为参照。验收：完整或唯一短哈希定位至当前授权仓库旧页的确切提交；歧义、未找到与普通文本匹配分别提示。切换仓库清除旧定位结果，不隐式扩大访问范围。
- [ ] **GITUX-05 · P1 · 交互：历史筛选横跨分页。** IDEA Git Log 提供作者、日期等维度；现状作者候选取自已加载记录，日期过滤在前端现有页执行（[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L83-L85)、[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L285-L294)、[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L733-L740)）。验收：选过滤条件后能定位只能在后页看到的提交，筛选中与无匹配区分；清除恢复普通浏览，旧仓库返回值不得覆盖当前仓库。
- [ ] **GITUX-06 · P1 · 交互 / UI：选中文件和整仓 Stash 边界醒目。** [IDEA Shelf](https://www.jetbrains.com/help/idea/shelving-and-unshelving-changes.html)可按本地变更归档，BrowserOS 当前 Shelf 区使用 Git Stash，原生动作按整棵工作树纳入未跟踪文件（[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L711-L718)、[原生 Git Studio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src-tauri/src/capabilities/git/studio.rs#L1365-L1377)）。预览已显示整仓范围（[当前确认面板](https://github.com/code5m/browser-os/blob/91c501eb9aaaa96aee708aabe951bfa76f112a2c/src/capabilities/git/ui/GitStudio.vue#L629-L631)）；差异在入口名称及触发之前。验收：在 Shelf 的入口和选中行旁提前标明整仓语义；选中 A 后打开预览，不能让人误以为只处理 A；取消不变更工作区。将来如需“只归档选中文件”，独立评审，不偷换现有操作。
- [ ] **GITUX-07 · P2 · 交互 / UI：提交检查入口和结果。** [IDEA Commit](https://www.jetbrains.com/help/idea/commit-and-push-changes.html)及 [Rebased 1.1.20](https://github.com/DetachHead/rebased/releases/tag/1.1.20)均可参考提交选项/检查，现有面板主要是提交消息、变更和预览，不能从 UI 推断 Git hook 缺失（[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L493-L519)、[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L711-L718)）。验收：已通过、失败、跳过、未配置可辨；失败保留消息和选区。不得因此新增未经批准的脚本执行或忽略已有门禁。
- [ ] **GITUX-08 · P2 · UI / 交互：窄窗口与键盘布局。** BrowserOS 已有中区/底部 Log，分隔条入口主要依赖指针（[GitStudio](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/git/ui/GitStudio.vue#L686-L695)）；[Rebased 截图](https://github.com/DetachHead/rebased/blob/master/screenshot.png)用于审查信息密度，不要求像素复制。验收：窄窗内可用键盘调整和恢复尺寸，侧栏折叠时焦点回到可见控件；明暗主题下仓库、分支、暂存状态都可辨，错误在独立布局内。

- [ ] **GITUX-09 · P1 · 功能 / 交互：Push 预览列出实际待发提交。** [IDEA Push](https://www.jetbrains.com/help/idea/commit-and-push-changes.html)可在确认前检查待推送的提交。BrowserOS 已有远端校验、确认和目标校验；界面以当前分支跟踪文本解析 ahead 数量，预览只显示数量而不列具体提交（[跟踪数量](https://github.com/code5m/browser-os/blob/91c501eb9aaaa96aee708aabe951bfa76f112a2c/src/capabilities/git/ui/GitStudio.vue#L166-L174)、[预览界面](https://github.com/code5m/browser-os/blob/91c501eb9aaaa96aee708aabe951bfa76f112a2c/src/capabilities/git/ui/GitStudio.vue#L625-L631)、[原生预览](https://github.com/code5m/browser-os/blob/91c501eb9aaaa96aee708aabe951bfa76f112a2c/src-tauri/src/capabilities/git/studio.rs#L1634-L1645)）。验收：同一仓库的两个待发提交能逐条检查短哈希与标题；已知为空、尚未核实、目标变更三种状态分开。列表绑定已验证上游和源版本，过期则重新预览；不新增强推、自动更改目标或自动提交。

- [ ] **GITUX-10 · P2 · 功能 / 交互：跨页保留两个比较端点。** [JetBrains 支持说明](https://support.jetbrains.com/hc/en-us/articles/40159825243538-How-to-compare-two-arbitrary-git-commits-via-the-IDE-UI)通过并列搜索后的双选比较任意远距提交；并不证明 IDEA 任意翻页保留选择。BrowserOS 已有选中两笔提交并查看改动，但 Git Log 加载历史页会清空已选哈希（[翻页和双选](https://github.com/code5m/browser-os/blob/7663509e5b27b386111694b3a74b4bf08c57badf/src/capabilities/git/ui/GitStudio.vue#L291-L342)、[比较入口](https://github.com/code5m/browser-os/blob/7663509e5b27b386111694b3a74b4bf08c57badf/src/capabilities/git/ui/GitStudio.vue#L738-L740)）。验收：在至少 51 笔提交的临时仓库从不同历史页选取端点，比较区显示两个有顺序的短哈希与改动文件；同页比较仍工作，换仓时清空两端，不因普通选行或翻页误换端点。只做只读比较，不执行写入。

- [ ] **GITUX-11 · P2 · UI / 交互：保存的偏好与实际启用的能力分开。** [IDEA Git 设置](https://www.jetbrains.com/help/idea/settings-version-control-git.html)对暂存区等设置描述具体效果；[BrowserOS Rebased 源码审计](../design/rebased-source-audit.md)已指出两个原生效果待落地。当前 GitStudio 对 Log 位置、`.idea` 写入和 Git 索引一起保存；后两项仍显示成可用开关（[偏好存储](https://github.com/code5m/browser-os/blob/ea8591b9daae42725a80319b336361dc0a9b6b90/src/capabilities/git/ui/GitStudio.vue#L126-L141)、[设置面板](https://github.com/code5m/browser-os/blob/ea8591b9daae42725a80319b336361dc0a9b6b90/src/capabilities/git/ui/GitStudio.vue#L607-L615)）。验收：Log 位置维持真实效果，未接通的开关明确标记“尚未生效”或暂不提供；不要把 Git 索引开关与既有暂存操作混为一谈。对照设置前后，不新增 `.idea` 写入或后台索引；真正实现另立需求并明确权限。不是新增 Rebased 原型待办，而是把既有候选落实为可验收条目。

优先核对 GITUX-01、GITUX-03、GITUX-06，再补历史检索和布局。实际验收只用临时合成仓库，在 Windows / Linux 分别留下同一版本的键鼠和界面证据；不触碰真实仓库，不自动推送。其它分支和原生权限契约不在本轮文档范围。

## 已提交范围与剩余任务（2026-12-04 对账）

本专项遵循 [总入口的已交付冻结规则](agent-intake-todo.md)。未勾选表示尚未最终验收，**不表示可以从头开发**。已提交范围不再派发实施；只审核、验收，或在有证据并经决定后针对真实缺陷返修。原始需求、源码基线及验收条件保留。

| 编号 | 已提交范围（禁止重复实施） | 剩余范围 / 验收 |
| --- | --- | --- |
| GITUX-01 | 选中 SHA 传入预览，原生固定起点并用于创建；预览显示起点（[8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)） | 历史行、分支行、工具栏三入口，取消、换仓、旧预览及引用/HEAD/工作区一致性验收 |
| GITUX-03 | 按实际 Merge/Rebase/Cherry-pick 状态收口动作，原生拒绝错误状态/未解决冲突继续（[8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)） | 两处冲突、进度、重新进入、继续/中止及安装版验收 |
| GITUX-06 | 入口与预览说明整棵工作树（含未跟踪文件），不局限选中文件（[8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)） | 选择 A 后确认范围、取消不变更工作区等 GUI 验收；选中文件归档另行评审 |
| GITUX-11 | 未接通的 .idea 元数据、Git 索引偏好禁用并说明，不影响现有暂存（[8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)） | 验证 Log 位置及未发生 .idea 写入/后台索引；原生能力另行决策 |

图解交付已完成（[4bc9dd8](https://github.com/code5m/browser-os/commit/4bc9dd81eed669eff891085fb99cf424f29063f7)），包括两张 SVG 与 22 项中文说明；不重绘、不重复立项。原始高保真 PNG 尚未补录。编译、测试、桌面、安装验证 NOT_RUN。


## 增量实施记录：GITUX-04 / 05 / 08 / 10（2026-12-04）

基线 `a7a4e0da14f754f1f37ff71fccf1d59891519615`，执行人 ChatGPT。原生读取仍经原有授权源与 git_studio_read；未新增命令、未扩大 ACL、未执行 Git 写操作测试、编译和 GUI（NOT_RUN）。

| 编号 | 新增交付（禁止重复实施） | 剩余范围 |
| --- | --- | --- |
| GITUX-04 | 原生精确解析完整/唯一短哈希，区分歧义、未找到、非提交；与文本检索分流，其他筛选存在时明确要求清除 | 临时仓库短哈希、旧页、歧义和换仓验收 |
| GITUX-05 | 作者包含条件、UTC 提交日期在原生分页前筛选；日期遍历不提前截断；增加请求代次防迟到回执 | 不同日期/作者、后页和 Git 版本兼容的原生与 GUI 验收 |
| GITUX-08 | 既有四个分隔条键盘操作及恢复布局尺寸 | 窄窗口、折叠焦点与主题实测；不改原生 WebView 层级 |
| GITUX-10 | 比较端点 A/B 独立于当前页和普通选行、右键固定，换仓清空；比较请求防迟到结果 | 51 笔以上的临时仓库及 GUI 验收 |

源文件 GitStudio.vue、studio.rs、回归脚本 check-git-ui-logic.mjs。原生日期语义明确为 committer UTC；使用已有 StudioInput.other 的 log 分支专用 date: 参数，不改变 Tauri 命令签名。未承诺老版本 Git 支持 --since-as-filter；不支持时返回明确错误。

## 谁提出、谁完成

时间统一为北京时间。历史条目的添加时间取该条目首次进入此文档的提交时间；「提出／整理人」标记本清单的提议整理者，不等同 Git 提交账号。后续按同一条目编号更新：代码已提交但未验收时，记录实际处理人和提交，不勾完成；验收通过后，再填写实际完成人、完成时间及验收证据。 优先级沿用清单定义：P0 先处理，P1 下一批，P2 后续。难度按改动和验收范围估为低／中／高；重要性按用户任务、数据准确性或合规影响估为低／中／高，是初评，不是排期承诺。

| 条目 | 提出／整理人 | 添加时间（北京时间） | 优先级 | 难度 | 重要性 | 状态 | 完成人 | 完成时间（北京时间） | 处理人及证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GITUX-01 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P0 | 中 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT 源码候选 [8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)；验收 NOT_RUN |
| GITUX-02 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 高 | 中 | 部分源码候选；Linux 执行、计划写入观察及恢复票据已接通；Windows/macOS 仍演练，真实验收未运行 | — | — | ChatGPT；本轮源码及增量记录；验收 NOT_RUN |
| GITUX-03 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 高 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT 源码候选 [8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)；验收 NOT_RUN |
| GITUX-04 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 中 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| GITUX-05 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 高 | 中 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| GITUX-06 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 中 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT 源码候选 [8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)；验收 NOT_RUN |
| GITUX-07 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P2 | 中 | 中 | 源码候选已提交；逐 Hook 观察回执已接通，待独立验收（禁止重复实施） | — | — | ChatGPT；本轮源码及增量记录；验收 NOT_RUN |
| GITUX-08 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P2 | 中 | 中 | 源码候选已提交；禁止重复实施，待独立审核/验收 | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| GITUX-09 | dot | [2026-12-03 13:12:13](https://github.com/code5m/browser-os/commit/7663509e5b27b386111694b3a74b4bf08c57badf) | P1 | 中 | 高 | 源码候选已提交；本地预览只读，实际推送强制实时核实完整清单；待独立验收 | — | — | ChatGPT；本轮源码及增量记录；验收 NOT_RUN |
| GITUX-10 | dot | [2026-12-03 13:39:29](https://github.com/code5m/browser-os/commit/ea8591b9daae42725a80319b336361dc0a9b6b90) | P2 | 中 | 中 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| GITUX-11 | dot | [2026-12-03 14:11:02](https://github.com/code5m/browser-os/commit/46c914326a39be124dc7703c1f2c6d4ea5fea36b) | P2 | 中 | 中 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT 源码候选 [8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)；验收 NOT_RUN |

## 增量实施记录：GITUX-02 / 07 / 08 / 09（2026-12-04）

基线 `6d059d0ddcd713f0eab7daee5621b5fcc2b007b9`，ChatGPT 提交源码候选；编译、自动化、真实 GUI、安装版均 NOT_RUN。继续冻结已交付范围。

| 编号 | 新增交付（禁止重复实施） | 仅允许的剩余工作 |
| --- | --- | --- |
| GITUX-02 | 当前授权仓库的干净工作树、未被本地远程跟踪引用包含的 HEAD；真实源/目标提交及最多 100 笔线性提交的只读计划；内存演练排序、pick/reword/squash/drop | **真实交互式 Rebase 执行未接通**。原生现有 apply 后端、sequence editor、Windows/Linux 冲突恢复及安全审查必须先解决，禁止把演练标为执行成功；不自动推送 |
| GITUX-07 | 提交说明、已暂存选区、仅未暂存选区、冲突检查；原生提交实际回执，失败/未知/已创建但暂存修复区分 | 独立 hook 状态（通过/失败/跳过/未配置）和失败保留选区 GUI 核验；不得新增未经批准的脚本执行 |
| GITUX-08 | 紧凑布局入口复用已持久化的窗格折叠；不修改原生窗口层级 | 窄窗、主题、焦点和键盘实际验收 |
| GITUX-09 | 本地同名 origin 上游与 HEAD 的逐条 SHA/标题；未知、空、上限状态；上游/端点变化触发票据拒绝 | 远端实时状态没有核验，不将本地引用冒充实时服务器；测试预览两笔/空/未知/上游变化与原有执行回执。保持原推送命令，不增加自动推送/强推 |

同时限制 JSON 美化最大深度和输出大小，并修正精确哈希前缀比较。新增 Rust 合成仓库回归候选但未执行。只读变基计划不创建 ticket，不修改工作树，也不改变普通变基命令。


## GITUX-07 / GITUX-09 后续实施（2026-12-04）

基线 `0b0a0ed237c2bcea8102f15cf2cc99abd907a51f`。已提交：
- GITUX-09：保留本地预览入口，增加明确的「联网核实远端并重新预览」；原生按当前 symbolic HEAD 的完整 ref 执行只读 ls-remote（不 fetch、不改远端），区分远端分支不存在、远端 SHA、本地缺对象、分歧及上限；仅接受单一且与 fetch 一致的 origin 地址，拒绝镜像模式。新票据绑定实时远端 SHA、源、提交清单和端点摘要；确认时再次核实并复查本地指纹，不完整实时预览拒绝执行。保持原普通 Push、不新增强推；两次远端操作不是原子 CAS，服务器仍可能变化。未实际联网执行或测试。
- GITUX-07：在提交检查面板显式核对固定 5 个 Hook 的配置元数据，已配置、未配置、Unix 非可执行、未知区分；仅检查授权仓库内目录，不返回路径或脚本内容、不执行 Hook。实际逐 Hook 运行状态尚未接通，不把整体提交成功、文件存在或非可执行推断为真实通过、失败、跳过。
- GITUX-02：继续保持交互式变基演练与真正执行区分。现有 Windows apply 后端兼容限制、可审查 sequence editor 机制和冲突恢复尚缺实际验证；不以普通 rebase 冒充交互式执行。

新增解析和 Hook 元数据合成仓库测试候选。编译、测试、CI、真实远端/GUI 均 NOT_RUN，已提交范围禁止重复实施。

## GITUX-07 原生逐 Hook 回执补充（2026-12-04）

基线 `4e9413ef3b44c18d5db441bd9bdb56f9a71b41ea`。复用既有 Git commit/amend 进程，显式收集 Git Trace2 直接子进程事件；以 sid、child_id 和固定 Hook 名称关联 start/exit，实际退出码 0 / 非 0 分别展示；本次未观察到、配置未配置/不可执行、遥测不完整分别展示。仅返回有限状态与观察次数，禁止回传原始事件、路径、argv 或脚本内容，不写遥测文件，不额外运行 Hook，不改变原提交权限/门禁。stderr 达容量后继续排空，避免关闭管道影响真实结果。未观察到不能认定为确实跳过；不把不完整事件或整体提交结果冒充单 Hook PASS。新增合成事件回归（含嵌套 SID、丢失 exit、截断），NOT_RUN。实际 Windows/Linux Git Trace2 兼容、真实失败保留选区和安装版 GUI 待验收，不再重复实施本次已提交范围。

## GITUX-02 实际交互式变基执行候选（2026-12-04）

基线 `bc2bf903e142a8ec2fd3464b0ff8da6634fc6173`。在原只读计划之外，Linux 新增实际交互式变基候选，复用原 git_studio_preview/confirm、原生仓库 owner 和既有进程管理；不改变普通 rebase 的 apply 后端，不新增命令/ACL。原生核对干净工作树、源分支/HEAD/目标 SHA、完整待改写提交集合、全部本地远端跟踪引用（包含较早提交的发布判定）、无 merge、计划大小及动作顺序。确认票据固定真实逐条计划；仅固定 sequence editor 加已验证数据生成 todo，reword 内容转为八进制字节后进入固定 amend 命令，不接受任意 shell 指令，不跳过 Hook；squash 采用 Git 的合并说明。Git 自有冲突状态/继续/中止，不自动推送或自动回滚；检查最终状态、目标祖先、分支及提交数，拒绝仅凭退出 0 宣称完成。全部 drop 不支持；单次最多 100 提交、16KB 改写说明。Git 旧版本不支持选项时应明确失败。

**Windows/macOS 仍仅演练**，此前 Windows merge 后端已知故障不能凭未运行候选消除。Linux 执行候选尚未编译、实际执行、冲突恢复和 GUI 验证；本地远端跟踪不等于实时发布状态，外部 Git 进程也可能产生竞态，不能当作跨进程原子锁。新增临时仓库 reorder/reword 合成回归（含 shell 字符字面量），NOT_RUN。已交付 Linux 源码范围不重复实施。

附带修复 GITUX-07：提交失败后刷新不再吞掉本次失败提示；提交后推送预览仅由真实成功回执触发，不因 refresh 清空错误而误触发。现有提交检查与 Hook 回执保持；真实失败与选区验收 NOT_RUN。

## GITUX-09 推送确认闸门补齐（2026-12-04）

基线 `1b20df6f33d213ad5e8f6da6616c8a55e43f12f4`。静态复核发现旧本地预览仍可直接确认，原生保留 `git push origin HEAD` 旁路，可能绕过实际待发清单与精确 SHA/ref 约束；远程 IPC 抛错会一直显示执行中，成功文案也早于实际刷新。本次保留离线本地预览，实际确认必须显式联网核实、完整清单且精确源/目标；原生 confirm 和 execute 两层拒绝本地-only/缺失票据，移除动态 HEAD 旁路，仍为非强推单 ref。UI 展示 review / executing / success / error / unknown，未知结果不自动重试，成功与刷新成功分开，仓库切换代次核对。已知限制：现有实时清单最多 100 笔，超限需另行批准分页扩容或按适用流程推送；网络不通则本工作台不执行 Push。远端最终核验与服务器实际接收仍不是原子操作。新增真实模型辅助函数与原生票据负例，NOT_RUN。此处只改 GitStudio，未改变旧独立同步能力、权限或 CI。禁止重复实施上述范围。

## GITUX-02 变基计划写入及恢复票据补充（2026-12-04）

基线 `3f5705acf623bce8dd827ec6813dc41116603f7e`。Linux 交互式 Rebase 增加 sequence editor 成功写入的单次观察回执；仅 Git 退出 0、无真实计划观察时不宣称完成（该回执非安全认证）。继续/中止预览和执行额外绑定当前 Git owner 的固定 rebase-merge / rebase-apply 元数据摘要；使用共享受限读取，不返回 todo/消息原文。外部 edit-todo 等变化会使旧票据失效，继续/中止还须核对 Clean 状态才能报成功。新增真实临时仓库冲突、禁止未解决继续、外部改 todo 失效、中止恢复 HEAD、解决后继续测试候选（NOT_RUN）。普通 rebase apply 后端不变；仍不启用 Windows 已知 merge 兼容故障路径、不把 macOS 预适配当已支持；这些平台需要真实 Git 和客户端证据。本次源码范围不重复实施。

## 2026-12-04 22:22（北京时间）· 每日竞品增补（dot）

- [ ] **GITUX-12 · P1 · 重要性高 · 难度中：文件改名历史跨页不断链。** 新提案，未批准、未实施。[IDEA Git Log 设置](https://www.jetbrains.com/help/idea/settings-version-control-log.html)将文件改名名称作为文件历史线索；[Rebased 1.1.24](https://github.com/DetachHead/rebased/releases/tag/1.1.24)为对照版本，其改名跨页行为尚无真机证据，不假定与 IDEA 一致。BrowserOS 已有「文件历史」入口，首次使用 `follow`；[界面入口](https://github.com/code5m/browser-os/blob/7a54d2ea33e13439520c1397ae20428edd2be8fa/src/capabilities/git/ui/GitStudio.vue#L598-L599)保留文件上下文，但[分页入口](https://github.com/code5m/browser-os/blob/7a54d2ea33e13439520c1397ae20428edd2be8fa/src/capabilities/git/ui/GitStudio.vue#L954-L961)走[通用 loadLog](https://github.com/code5m/browser-os/blob/7a54d2ea33e13439520c1397ae20428edd2be8fa/src/capabilities/git/ui/GitStudio.vue#L363-L376)，请求变成 `log`；[原生分支](https://github.com/code5m/browser-os/blob/7a54d2ea33e13439520c1397ae20428edd2be8fa/src-tauri/src/capabilities/git/studio.rs#L1081-L1113)仅对 `follow` 加 `--follow`。因此不能保证第二页继续追踪改名前的路径，且界面仍标「文件历史」。不是重做已有的哈希定位、分支筛选或跨页提交比较。
  - 独立验收（NOT_RUN）：用临时仓库准备至少 52 笔相关提交，让改名卡在第 50/51 笔边界；打开文件历史并切前后页，核对改名前后的提交均可见、无重复，标明所用范围；切文件或退出回仓库 Log 后不串旧列表。仅只读，不改工作树、暂存或引用。执行人、验收人、完成时间：待认领/待验收。

## 2026-12-04 · 第二轮竞品调研（dot，北京时间 22:25）

- **GITUX-12 / GITUX-05 · 补验收，不另立编号。** [IDEA 文件历史](https://www.jetbrains.com/help/idea/version-control-tool-window-history-tab.html)显式给出分支过滤；[Rebased 1.1.24](https://github.com/DetachHead/rebased/releases/tag/1.1.24)的切换表现待实机，不推断。BrowserOS [read 已按来源和代次拒绝旧回执](https://github.com/code5m/browser-os/blob/bd03d40d186381e4decd76600b2d01b108ad7c21/src/capabilities/git/ui/GitStudio.vue#L315-L322)，[换仓清理](https://github.com/code5m/browser-os/blob/bd03d40d186381e4decd76600b2d01b108ad7c21/src/capabilities/git/ui/GitStudio.vue#L731-L751)已有，未发现跨仓污染的源码证据，不重做。剩余证据：同仓从仓库 Log 进入文件历史时，[首次请求](https://github.com/code5m/browser-os/blob/bd03d40d186381e4decd76600b2d01b108ad7c21/src/capabilities/git/ui/GitStudio.vue#L598-L599)仅带路径，而界面的旧作者/分支/日期仍保留；[后续刷新](https://github.com/code5m/browser-os/blob/bd03d40d186381e4decd76600b2d01b108ad7c21/src/capabilities/git/ui/GitStudio.vue#L363-L376)才传这些条件，可能出现“筛选已显示、首屏未应用”，不是单纯的改名断链。
  - 验收（NOT_RUN）：在 A 仓库设置分支、作者及日期，进入文件历史。要么明确清除这些条件，要么从首屏、翻页到清除筛选都使用同一条件；然后在 A 响应延迟时切到 B，不能出现 A 的提交或路径，保留已有来源校验。只用临时仓库，不做写入。记录：dot，P1，重要性高，难度中，待独立复核。

## 2026-12-04 · 第三轮竞品调研（dot，北京时间 22:27）

- [ ] **GITUX-13 · P1 · 重要性高 · 难度中：双版本对比明确展示改名前后两个路径。** 新提案，未批准、未实施。[IDEA 文件历史](https://www.jetbrains.com/help/idea/version-control-tool-window-history-tab.html)有版本差异视图，[Git Log 设置](https://www.jetbrains.com/help/idea/settings-version-control-log.html)提供改名线索；[Rebased 1.1.24](https://github.com/DetachHead/rebased/releases/tag/1.1.24)该场景未独立试机。BrowserOS 已有双版本比较；[原生比较列表](https://github.com/code5m/browser-os/blob/69ed241716bdad024c454fc7d9f461d57b78119c/src-tauri/src/capabilities/git/studio.rs#L1196-L1221)每行只切成状态与一个路径字段，遇 Git 返回旧路径与新路径时没有分别解码；[界面](https://github.com/code5m/browser-os/blob/69ed241716bdad024c454fc7d9f461d57b78119c/src/capabilities/git/ui/GitStudio.vue#L574-L581)按一个 path 请求详情，不能保证选中改名后仍能对比真实的两端。单提交处理路径中已有 [previous_path](https://github.com/code5m/browser-os/blob/69ed241716bdad024c454fc7d9f461d57b78119c/src-tauri/src/capabilities/git/studio.rs#L1283-L1318)，不重做已有文件历史分页或提交定位。
  - 独立验收（NOT_RUN）：在临时仓库用带空格文件名做纯改名及改名加内容变化；列表显示旧名 → 新名，选中后同时标清两端版本和各自路径，纯改名不能误报为空。二进制/过大、删除、空文本独立核对，不能用同一“空白”冒充无差异。只读，不写工作区。执行人、验收人、完成时间：待认领/待验收。

## 2026-12-04 · 第四轮竞品调研（dot，北京时间 22:38）

- [ ] **GITUX-14 · P2 · 重要性中 · 难度中：父提交切换后，明确旧选中文件不存在、空差异或读取失败。** 新提案，未批准、未实施。[IDEA 合并提交对照](https://www.jetbrains.com/help/idea/investigate-changes.html)按所选父提交展示差异；[Rebased 1.1.24](https://github.com/DetachHead/rebased/releases/tag/1.1.24)此场景未独立验收。BrowserOS [原生校验父提交归属](https://github.com/code5m/browser-os/blob/ce27447111fe7988f17b439b0271c4dfb9ea95d3/src-tauri/src/capabilities/git/studio.rs#L1235-L1267)，[界面](https://github.com/code5m/browser-os/blob/ce27447111fe7988f17b439b0271c4dfb9ea95d3/src/capabilities/git/ui/GitStudio.vue#L389-L403)切换时清空并重读列表，[Diff](https://github.com/code5m/browser-os/blob/ce27447111fe7988f17b439b0271c4dfb9ea95d3/src/capabilities/git/ui/GitStudio.vue#L439-L467)也带所选父提交；源码复核未发现正常成功路径的父提交不一致。剩余交互缺口：新父提交下旧文件未变时，界面会自动显示首个其他文件而无原因提示；读回失败也需明确没有成功切到该差异。与 GITUX-13 的改名路径问题分开，不重做父选择或代次保护。
  - 独立验收（NOT_RUN）：合成两父提交，准备只相对父 A 变化的文件及两侧均变化的文件；切到 B 后保留仍存在的选择，对不再变化的文件给提示，不把另一文件的 Diff 当旧文件；区分没有差异、读取失败和成功。同仓切换及中途换仓不得显示迟到回包。只读，不修改引用或工作区。执行人、复核人和完成时间待登记。

## 2026-12-04 23:10 北京 · 证据补充（dot）

- **GITUX-05 已覆盖源码语义，补可访问性验收。** [IDEA Log 设置](https://www.jetbrains.com/help/idea/settings-version-control-log.html)区分作者时间和提交时间；[当前 BrowserOS](https://github.com/code5m/browser-os/blob/bfaf44351a2a23afc06a1997720735b3b7c2b4b6/src/capabilities/git/ui/GitStudio.vue#L953-L961)已按 UTC 提交日期筛选，列表显示提交时间 UTC，作者时间在悬停提示中。不新增第二套筛选。验收：同一提交作者时间和提交时间跨 UTC 日期、用户在 UTC+8 时能对照；纯键盘能否读到作者时间另查。Rebased 此场景无独立客户端证据。NOT_RUN。

## 2026-12-04 · IDEA 布局和操作路径深度对照（dot，北京时间 23:19）

对照 [IDEA Log 的提交、文件和详情面板](https://www.jetbrains.com/help/idea/log-tab.html)、[Commit 工具窗](https://www.jetbrains.com/help/idea/commit-and-push-changes.html)与 [Diff & Merge 设置](https://www.jetbrains.com/help/idea/settings-tools-diff-and-merge.html)。目标不是复制主题：在不同面板之间走一圈，回来仍知道刚才在哪和将操作什么。以下是源码和资料证据，安装版未测。

```text
Commit / 本地变更：文件树 → 同屏 Diff → 显式预览提交
Git Log：筛选与提交表 → 改动文件 → Diff / 提交详情
切回 Commit / Log：找回自己原来的位置，不带旧操作票据
```

- [ ] **GITUX-15 · P1 · 重要性高 · 难度中：Commit ↔ Log 往返不丢当前工作位置。** BrowserOS [已有工作区切换](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/git/ui/GitStudio.vue#L757-L775)和 [Log / Diff 区](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/git/ui/GitStudio.vue#L909-L927)；[selectPane 会清路径条件和详情](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/git/ui/GitStudio.vue#L352-L357)，[重新取 Log](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/git/ui/GitStudio.vue#L363-L376)也清提交和详情选区。建议只按当前仓库恢复每个视图自己的滚动、筛选、选中提交与文件；恢复前核实引用和文件仍存在，不恢复陈旧审批票据或把旧仓状态带进新仓。验收：Commit 勾好本地文件，切 Log 检查旧提交后返回；再次进 Log 仍停在原来位置，停用/换仓后不还原旧状态。GITUX-08 继续管窄窗、分隔条和主题。
- [ ] **GITUX-16 · P1 · 重要性高 · 难度中：键盘在提交表、文件列表和 Diff 之间各走各的。** 当前已有 [Log 方向键、Diff 切换键](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/git/ui/GitStudio.vue#L699-L722)及 [上一／下一变更文件](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/git/ui/GitStudio.vue#L895-L906)；现有按键处理按 Log 工作区状态分支，未在该函数中排除筛选输入和 Diff 内部焦点，需做键盘回归。建议按焦点收敛快捷键，提供下一差异、从 Diff 回选中文件、从文件回选中提交；不重写现有 Diff。验收：输入框方向键仍编辑，文件列表方向键不切提交，Diff 中能定位下一处且返回后保持原滚动；键位以当前平台为准并可查看，不硬编码覆盖浏览器和系统快捷键。

**实际操作验收建议（NOT_RUN）**：同一 SHA 在 Windows/Linux 用 100 笔提交、20 个变化文件的临时仓库，记录 Commit → Log → 文件 → Diff → 返回，以及筛选/折叠、清除和换仓表现；连续 20 次不丢选区、不触发无关写操作。建议本地键盘焦点/切换反馈 p95 ≤ 150 ms，真正 Git 读回时长单列，禁止以加载动画代替结果，禁止先报性能达标。提出人 dot；执行人与独立验收人待指派。

### 23:21 独立复核补记（北京时间）

- **GITUX-16｜缩小焦点验收范围。** [按键处理](https://github.com/code5m/browser-os/blob/79228e6e27e22a103bb0ffd33a093e906f25c54c/src/capabilities/git/ui/GitStudio.vue#L699-L722)在 [窗口级注册](https://github.com/code5m/browser-os/blob/79228e6e27e22a103bb0ffd33a093e906f25c54c/src/capabilities/git/ui/GitStudio.vue#L750-L754)。独立复核用合成事件调用处理函数：INPUT、文件 BUTTON 上的 ArrowDown 都被拦截并切换提交；TEXTAREA 的 Ctrl+D 同样被拦截、切换了 Diff 展示。只证明处理函数行为，Windows/Linux 安装版焦点 NOT_RUN。补验收：分别聚焦文件筛选、文件行、提交表，只有提交表方向键应切换提交；文本框 Ctrl+D 不应切换 Diff，Diff 焦点下再验证显式快捷键。不得削弱操作保护。

### 2026-12-04 · 数据库 / Git 已定位缺陷源码交付

- [x] GITUX-16 源码子项：输入/编辑区不消费 Log 快捷键；提交方向键仅作用于聚焦的提交行，菜单键仅在当前菜单内生效，Ctrl+D 限定聚焦 Diff 容器；[5adfc5c](https://github.com/code5m/browser-os/commit/5adfc5cc4395e22ed1aeb8ed6f78563289444d12)。
- [x] GITUX-14 源码子项：切换合并提交父节点时，保留同一文件路径；该路径无变更则提示并留空，不自动跳往另一个文件；同上提交。
- [ ] GITUX-14/16 完整键盘往返、真实 merge 仓库和安装版 GUI 验收：NOT_RUN；未将原任务全部勾完。

仅上述提交覆盖范围禁止重复实施；保留未完成条目。未运行编译、测试、CI 或安装。

## 2026-12-05 00:15 北京 · 独立复核补记（dot）

- **GITUX-16 修复后独立复核：6 个合成按键场景通过，安装版仍 NOT_RUN。** [当前处理函数](https://github.com/code5m/browser-os/blob/51c56f9138ea2f7d8bf6022a59193814ac4a1d2a/src/capabilities/git/ui/GitStudio.vue#L701-L734)：筛选输入、文件按钮、Git 外部的方向键以及文本框 Ctrl+D 都未被拦截；提交行方向键只定位下一提交，Diff 容器 Ctrl+D 切换展示。此回执仅为抽取函数的合成事件，不代表真实 WebView、Tab 顺序或 Windows/Linux 安装版通过。

## 2026-12-05 00:40 北京 · Log 历史范围与空态（dot）

- [ ] **GITUX-05 补验收 · P1 · 功能 / 交互 / UI · 重要性高 · 难度中：让用户分得清空仓、筛选无结果和浅克隆边界。** [IDEA Log](https://www.jetbrains.com/help/idea/log-tab.html)将分支范围、提交列表、文件与详情分区，筛选语义有明确上下文；未验证 IDEA 或 [Rebased 1.1.24](https://github.com/DetachHead/rebased/releases/tag/1.1.24) 对浅克隆或未提交仓的具体空态，不把建议冒充竞品已有行为。[Git 文档](https://git-scm.com/docs/git-rev-parse#Documentation/git-rev-parse.txt---is-shallow-repository)提供只读浅克隆识别。
  - **BrowserOS 证据：** [原生 status](https://github.com/code5m/browser-os/blob/f480ea5c9a95ab32247b1f943996ff0246ba5d7f/src-tauri/src/capabilities/git/studio.rs#L1011-L1033)已给出未产生当前分支提交时的 `(unborn)` 与空 HEAD，但不提供浅克隆标志；当前分支无提交也不等于其他引用无历史。[Log 原生读取](https://github.com/code5m/browser-os/blob/f480ea5c9a95ab32247b1f943996ff0246ba5d7f/src-tauri/src/capabilities/git/studio.rs#L1097-L1144)无指定修订时默认查本地所有引用，查询失败另有错误码。[前端结果](https://github.com/code5m/browser-os/blob/f480ea5c9a95ab32247b1f943996ff0246ba5d7f/src/capabilities/git/ui/GitStudio.vue#L969-L973)把成功回传的空列表统一显示为“没有符合条件的提交”，未解释空原因或本地历史边界；未证明所有空仓都会成功回空列表。
  - **建议验收：** 在 IDEA 类似的提交列表区域保留范围与筛选上下文。隔离夹具分别核对①无可读提交的全新仓库②当前分支未提交、其他本地引用仍有历史③普通仓库筛选无结果，`Tab` 可到“清除筛选”、`Enter` 执行后保留本仓范围④浅克隆可有结果也可无结果，两种均明确“只包含已下载的历史”，不把未下载历史说成不存在⑤原生失败保留错误状态，不落成正常空态。换仓后迟到回执不得带回旧仓提示；选中分支只筛选、不自动检出。不给仓库自动 Fetch、深化克隆或写入；不改变现有授权和分页。源码检查，安装版 Windows/Linux 与竞品实机均 NOT_RUN；执行、复核人待登记。

## 2026-12-05 01:10 北京 · 工作区详情的迟到错误（dot）

- [ ] **GITUX-15 补验收 · P1 · 交互 / UI · 重要性高 · 难度低：换仓后不得把上一仓库的错误显示在当前仓库。** [IDEA Log 布局](https://www.jetbrains.com/help/idea/log-tab.html)独立显示仓库范围与所选提交的文件详情；这里只把上下文归属作为 BrowserOS 的目标，不声称已经验证 IDEA/Rebased 的请求时序。
  - **源码证据：** BrowserOS [换仓清理](https://github.com/code5m/browser-os/blob/5e39443927d94d832c2c6b5084a24f9bb84ceb58/src/capabilities/git/ui/GitStudio.vue#L743-L761)同步递增详情代次并清空错误；[读取工作区文件/Diff](https://github.com/code5m/browser-os/blob/5e39443927d94d832c2c6b5084a24f9bb84ceb58/src/capabilities/git/ui/GitStudio.vue#L337-L345)对成功结果检查代次，但失败分支直接写共享错误，因此旧仓的异步失败可能覆盖新仓当前状态。不同于 GITUX-05 的“Log 结果是否为空”。
  - **验收：** 用两个合成仓库模拟 A 的文件/Diff 读取仍在等待时换到 B，B 正常后再让 A 拒绝；仍保留 B 的仓库、列表和详情，且不出现 A 的提示。反向验证 B 自身读取失败仍有真实提示；同仓状态有效、不做自动重试或仓库写入。Windows/Linux 安装版验收 NOT_RUN；目前仅登记，不修改源码，执行与独立复核人待定。
  - **01:15 北京 · 同仓文件的独立复核（dot，函数级，非 GUI）：** 固定版 [`openFile`](https://github.com/code5m/browser-os/blob/1605cb74705abe746179881fb7e5a1279030247a/src/capabilities/git/ui/GitStudio.vue#L337-L345)在打开新文件时未清旧文件错误。受控 stub 的顺序场景（A 先失败，再打开 B 且成功）仍会留下 A 的错误；并发模拟（直接发起 A、B 两次详情加载，让 B 先成功、A 后失败）也会让 B 的 Diff 与 A 的错误同时存在；当前请求失败的对照仍会显示错误。[界面全局加载门控](https://github.com/code5m/browser-os/blob/1605cb74705abe746179881fb7e5a1279030247a/src/capabilities/git/ui/GitStudio.vue#L168-L170)可能限制普通鼠标操作触发并发，不能把模拟当成界面复现。验收补两条：正常顺序切文件后只清理上一文件的详情错误，不清除仓库或其他操作提示；会产生并发详情请求的路径按仓库和文件详情代次丢弃旧失败，当前文件失败仍如实呈现。实机 NOT_RUN，未改源码。

## 2026-12-05 03:10 北京 · 三处新建分支入口的起点文案（dot）

- [ ] **GITUX-01 补验收 · P0 主项原级别不变 · 交互 / UI · 重要性高 · 难度低：分支右键不能把所选分支写成当前 HEAD。** [IDEA 分支管理](https://www.jetbrains.com/help/idea/manage-branches.html)区分从当前分支、所选分支或历史提交创建；未验证 [Rebased](https://github.com/DetachHead/rebased/releases/tag/1.1.24)的同名入口，不断言其行为。BrowserOS [分支右键菜单](https://github.com/code5m/browser-os/blob/59e3660e22d9897b42744297607270d513cfe984/src/capabilities/git/ui/GitStudio.vue#L882-L889)写“当前 HEAD”，但 [分支处理器](https://github.com/code5m/browser-os/blob/59e3660e22d9897b42744297607270d513cfe984/src/capabilities/git/ui/GitStudio.vue#L556-L559)把右键分支名作为 `revision`，与[工具栏默认入口](https://github.com/code5m/browser-os/blob/59e3660e22d9897b42744297607270d513cfe984/src/capabilities/git/ui/GitStudio.vue#L957)和[历史提交入口](https://github.com/code5m/browser-os/blob/59e3660e22d9897b42744297607270d513cfe984/src/capabilities/git/ui/GitStudio.vue#L565-L569)语义不同；[原生预览](https://github.com/code5m/browser-os/blob/59e3660e22d9897b42744297607270d513cfe984/src-tauri/src/capabilities/git/studio.rs#L1589-L1593)优先解析显式 revision，只有省略才用 HEAD，[执行](https://github.com/code5m/browser-os/blob/59e3660e22d9897b42744297607270d513cfe984/src-tauri/src/capabilities/git/studio.rs#L1817-L1820)复用固定起点。现有起点保护不重做。
  - **验收：** 临时仓库准备当前 HEAD、右键所选本地分支和历史旧提交三个不同 SHA。分别检查菜单/工具栏当下显示的起点来源、预览完整 SHA 和最终引用一致；右键分支须显示分支名而不是当前 HEAD，工具栏明确默认起点；取消不创建，创建不自动检出或推送。分别用鼠标与键盘进入、取消及回焦，保留脏工作区和过期预览门禁。源码核对，未创建分支、未运行实机，NOT_RUN。

## 2026-12-05 04:10 北京 · Log 慢读取时的焦点和选择（dot）

- [ ] **GITUX-16 补验收 · P1 · 交互 / UI · 重要性高 · 难度中：详情读取慢时，不让提交焦点、选中状态与详情悄悄失配。** [IDEA Log](https://www.jetbrains.com/help/idea/log-tab.html)把选中的提交与改动文件和详情分区关联；这不是对 IDEA 或 Rebased 的慢盘实测。现有键盘作用域候选保留：[方向键](https://github.com/code5m/browser-os/blob/70dbfeadef1610f12388a1d737549dde066ae113/src/capabilities/git/ui/GitStudio.vue#L716-L733)先移动行焦点再调用详情，鼠标 [先改选择](https://github.com/code5m/browser-os/blob/70dbfeadef1610f12388a1d737549dde066ae113/src/capabilities/git/ui/GitStudio.vue#L407-L421)；[详情入口](https://github.com/code5m/browser-os/blob/70dbfeadef1610f12388a1d737549dde066ae113/src/capabilities/git/ui/GitStudio.vue#L389-L405)遇到 [全局 loading](https://github.com/code5m/browser-os/blob/70dbfeadef1610f12388a1d737549dde066ae113/src/capabilities/git/ui/GitStudio.vue#L168-L170)先返回。故前一笔详情仍在读取时，键盘焦点或鼠标选择可能先变，详情仍跟上一笔，且没有排队加载最新目标。不是 GITUX-15 已记录的文件错误路径。
  - **验收：** 合成提交 A/B/C，给 A 的文件/Diff 读取注入可控延迟；鼠标单击 B 和焦点上用方向键到 C 各验一次。选择与焦点应立即得到一致反馈，详情明确标当前目标正在加载，或明确反馈暂不能变更选择；旧结果不可贴在新提交名下。若采用仅最新目标生效，应丢弃迟到响应并有并发上限，不自动增加写操作；提交/变基等写入门禁原样。慢读、错误、切仓分开验，现有键盘作用域与 p95 建议不动。源码核对，NOT_RUN；执行与复核人待定。

## 2026-12-05 05:10 北京 · 提交与分支菜单退出后的焦点（dot）

- [ ] **GITUX-16 补验收 · P1 · 交互 / 无障碍 · 重要性中 · 难度低：退出菜单才回焦，点到新控件不要被抢焦点。** [IDEA Log](https://www.jetbrains.com/help/idea/log-tab.html)区分分支及提交上下文操作；菜单键盘语义参考 [WAI-ARIA 菜单模式](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/)，不声称竞品实测。[BrowserOS 打开／关闭逻辑](https://github.com/code5m/browser-os/blob/309b324ae515789e4ac039984c6c3ea2d686ef3f/src/capabilities/git/ui/GitStudio.vue#L536-L550)让两种菜单共享触发行引用、关闭时延后回焦；[外部指针处理](https://github.com/code5m/browser-os/blob/309b324ae515789e4ac039984c6c3ea2d686ef3f/src/capabilities/git/ui/GitStudio.vue#L735-L740)即使另一菜单没打开也调用它的关闭函数。因此点分支菜单内控件可被提交菜单的关闭逻辑清掉共有引用并安排回焦；点搜索框关闭菜单也可能被旧行抢回焦点。这是源码可推导路径，未实机确认。
  - **验收：** 提交行与分支行各开菜单：Esc 或显式取消返回所属行；点击外部搜索框后焦点保持可输入；打开另一菜单时只给新菜单焦点；确认预览时进入预览而不是旧行。不扩大窗口快捷键，不自动执行菜单写操作。源码核对，Windows/Linux 键鼠和读屏 NOT_RUN；执行与复核待定。

## 2026-12-05 07:10 北京 · 折叠侧栏后的 Git 分隔条（dot）

- [ ] **GITUX-08 补验收 · P2 · 布局 / 交互 · 重要性中 · 难度低：隐藏另一侧时，拖拽和键盘应到达同一布局边界。** [IDEA Log](https://www.jetbrains.com/help/idea/log-tab.html)说明分支、提交和详情的分区，[Rebased 布局](https://github.com/DetachHead/rebased)作多栏参考，未实测竞品拖拽。BrowserOS [折叠侧宽度归零](https://github.com/code5m/browser-os/blob/c2da2704191874d5446f6f8e133b1978fad0f90b/src/capabilities/git/ui/GitStudio.vue#L95-L100)，[键盘上限](https://github.com/code5m/browser-os/blob/c2da2704191874d5446f6f8e133b1978fad0f90b/src/capabilities/git/ui/GitStudio.vue#L471-L484)也不扣隐藏侧；[指针拖拽](https://github.com/code5m/browser-os/blob/c2da2704191874d5446f6f8e133b1978fad0f90b/src/capabilities/git/ui/GitStudio.vue#L504-L517)却总扣对侧上次记录宽度。例：布局宽 1,200px，右栏保存 350px 后折叠，左栏键盘 End 上限 810px、拖动上限只有 460px（源码公式推导，不是实测）。已支持的四个分隔条和恢复尺寸不重做。
  - **验收：** 双侧打开、仅左侧打开、仅右侧打开各测一次；同样的窗口宽度下，鼠标拖到边界应与键盘 Home/End 一致。宽变窄、折叠再展开时保留可用的中区；若无法同时满足三栏最小宽度，明确降级安排，而非挤出画面。用 [WAI-ARIA 分隔条模式](https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/)核对读屏范围及控制目标；保留已有焦点、Log 过滤和 Diff 当前内容，不改变 WebView 层级或 Git 写入门禁。源码核对、Windows/Linux 实机 NOT_RUN，执行/复核待定。

## 2026-12-05 08:10 北京 · 关闭 Git Diff 回到原列表（dot）

- [ ] **GITUX-16 补验收 · P1 · 布局 / 键盘交互 · 重要性高 · 难度低：主动退出 Diff 不应看起来像还在加载。** [IDEA Log](https://www.jetbrains.com/help/idea/log-tab.html#changed-files-pane)把选中提交的文件列表和 Diff 预览分开；不推断 IDEA/Rebased 的退出焦点策略。BrowserOS [「返回 Log」按钮](https://github.com/code5m/browser-os/blob/dcd85a97ec6d03d33011b2262e908ed57e4f4786/src/capabilities/git/ui/GitStudio.vue#L924-L929)仅清三个当前文件／暂存架标识并卸载自身，不把焦点交回来源；历史提交仍选中时，紧接着显示「正在读取提交的变更文件，或该提交没有文本文件」，即便只是用户关闭预览。这不是已有菜单 Esc 或慢读取场景，也不涉及切换仓库。
  - **验收：** 从历史文件、工作区文件、暂存架三个来源各打开 Diff，使用键盘激活返回按钮。原列表仍在、筛选与滚动保留，焦点回原来源行；该行不再可见时回列表标题或搜索，不自动去另一条、也不重读。明确区分主动关闭、真实加载和确实无可预览文件。只关闭只读预览，不修改暂存区、工作树或挂起的写入操作。源码核对，Windows/Linux 实机 NOT_RUN；执行／复核待定。

## 2026-12-05 09:10 北京 · 从 Diff 定位本地改动，保持提交勾选不变（dot）

- [ ] **GITUX-16 补验收 · P1 · 布局 / 功能 / 键盘 · 重要性高 · 难度中：定位当前文件不等于把文件加入下次提交。** [IDEA Commit 工具窗](https://www.jetbrains.com/help/idea/commit-and-push-changes.html)区分选中文件查看 Diff（Ctrl+D）与暂存／提交范围；[Rebased](https://github.com/DetachHead/rebased)作并排布局参考，不推断同一定位按钮的行为。在 BrowserOS 左栏 [「选中已打开文件」工具](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src/capabilities/git/ui/GitStudio.vue#L941-L946)只把路径推入批量勾选数组，没有展开该分组、滚动或交还焦点；[提交／暂存等预览](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src/capabilities/git/ui/GitStudio.vue#L614-L627)直接使用该数组。只是定位仍不会直接写 Git，最终预览确认门禁原样保留。
  - **操作链与验收：** 左栏已勾选暂存文件 A，中间 Diff 打开未勾选文件 B，再将 B 所在组折叠；用鼠标或键盘触发「在改动列表定位」，只展开 B 所在组、滚动并聚焦 B，A 的勾选不变，B 仍未勾选。右边 Log 的过滤和选中提交、当前 Diff 都保留；B 因刷新已离开列表时给明确反馈、焦点回按钮，不猜测同名文件。随后显式勾选 B 才影响预览范围。测正常与窄窗口各 20 次，本地定位反馈 p95 ≤150ms 为建议目标；不提交、不暂存、不改工作树，安装版 NOT_RUN。执行／复核待定。

## 2026-12-05 10:10 北京 · 只用键盘比较两笔提交（dot）

- [ ] **GITUX-10 补验收 · P2 · 交互 / 键盘 · 重要性中 · 难度低：普通浏览选择与比较端点的两套操作应一眼可辨。** [JetBrains 的双提交比较](https://support.jetbrains.com/hc/en-us/articles/40159825243538-How-to-compare-two-arbitrary-git-commits-via-the-IDE-UI)先选两笔再比较；[Rebased](https://github.com/DetachHead/rebased)作图形布局参考，未实测两者键盘多选。BrowserOS [多选](https://github.com/code5m/browser-os/blob/3d2848899bb821316c043f26defe4b47f34c0daa/src/capabilities/git/ui/GitStudio.vue#L407-L420)由点击配合修饰键处理，[提交行方向键](https://github.com/code5m/browser-os/blob/3d2848899bb821316c043f26defe4b47f34c0daa/src/capabilities/git/ui/GitStudio.vue#L716-L733)只作单行导航；键盘无需造新的多选模式，因为 [A/B 工具栏](https://github.com/code5m/browser-os/blob/3d2848899bb821316c043f26defe4b47f34c0daa/src/capabilities/git/ui/GitStudio.vue#L969-L973)已有可聚焦按钮，但普通「已选 N 条」与固定端点两种概念并列，未解释选错时如何继续。补清晰提示与无鼠标流程，不重写跨页固定。
  - **验收：** 在 51 笔以上的隔离样本，用方向键选第一笔并固定 A，翻页后固定 B，按 Enter 比较；两个短哈希与 A/B 顺序可辨，普通浏览第三笔不换端点。端点缺失或相同时，即使比较按钮禁用，邻近文本也应解释原因；从比较结果返回时焦点回比较入口或原提交，过滤和固定端点仍在同一仓库。鼠标 Ctrl/Shift 选行保留现状；只读比较，不触发变基、提交或推送。源码核对、安装版及读屏 NOT_RUN，执行／复核待定。

## 2026-12-05 11:40 北京 · 打开分支菜单不离开 Changes（dot）

- [ ] **GITUX-15 补验收 · P1 · 布局 / 交互 · 重要性高 · 难度低：查看顶栏分支菜单和主动打开 Log 是两件事。** [IDEA 分支管理](https://www.jetbrains.com/help/idea/manage-branches.html)以顶栏当前分支打开 VCS 菜单，[Rebased](https://github.com/DetachHead/rebased)参考顶栏布局；未实测两者从各工作区打开菜单后的焦点。BrowserOS 的 [打开菜单函数](https://github.com/code5m/browser-os/blob/d5c009617fb986166c9c151e02112e4c4f90c683/src/capabilities/git/ui/GitStudio.vue#L384-L388)同时把当前工作区设为 `log`。从 [普通工作区分支入口](https://github.com/code5m/browser-os/blob/d5c009617fb986166c9c151e02112e4c4f90c683/src/capabilities/git/ui/GitStudio.vue#L799-L801)触发时，即使尚未点菜单里的「查看分支与提交历史」，也可能切到 Log；Rebased 布局还会[替换整个顶栏触发器](https://github.com/code5m/browser-os/blob/d5c009617fb986166c9c151e02112e4c4f90c683/src/capabilities/git/ui/GitStudio.vue#L771-L774)。此项检查的是打开动作本身，不重复处理右键菜单关闭的焦点归还。
  - **验收：** 在 Changes 有已勾选文件、正在查看 Diff 和未提交说明时，鼠标与键盘打开分支菜单；Changes、原 Diff 和焦点所属工作区不变。Esc 或外部取消关闭后回原触发器，状态保留。只选「查看分支与提交历史」才改到 Log，能返回原 Changes；普通与 Rebased 布局各测一次。不自动 Fetch、Update、Push 或检出分支，原有预览与确认继续生效。仅源码核对，Windows/Linux/读屏 NOT_RUN；执行／复核待定。

## 2026-12-05 13:10 北京 · 刷新 Log 后留在同一提交（dot）

- [ ] **GITUX-15 补验收 · P1 · 布局 / 交互 · 重要性高 · 难度中：按刷新后，仍能继续看同一提交与文件。** [IDEA Log](https://www.jetbrains.com/help/idea/log-tab.html)以选中提交驱动文件和详情分区；[Rebased 1.1.24](https://github.com/DetachHead/rebased/releases/tag/1.1.24)作为编辑区内 Log 布局参照，未实测两者刷新后保留状态的策略。BrowserOS [普通 Refresh](https://github.com/code5m/browser-os/blob/567a019cc805012264b479426acc13349bc897b8/src/capabilities/git/ui/GitStudio.vue#L324-L334)先读状态再走 `loadLog`；[`loadLog`](https://github.com/code5m/browser-os/blob/567a019cc805012264b479426acc13349bc897b8/src/capabilities/git/ui/GitStudio.vue#L363-L373)会先清空已选提交、父提交、文件路径、文件筛选和预览，即使同仓、同过滤条件、同提交仍在当前页。此项只补主动刷新，不重复同仓换视图、分支菜单或选择新提交的既有条目。
  - **验收（NOT_RUN）：** 在隔离仓库已按分支和作者筛选，选中一个合并提交 B、父节点 P2，正在看文件 F 的只读 Diff；键盘及鼠标点 Refresh。刷新中显示当前上下文在核验，任何保留的旧画面明确标为上次结果。B／P2／F 仍在则按精确 ID 和路径恢复，文件筛选、视图模式与原焦点不丢；任一项不再有效，明确说明哪一项，保持相应区域为空，不自动跳到首行或换父节点。失败时能区分刷新失败和空仓，换仓后旧回包不能恢复旧视图。只检查本地状态和历史，不自动 Fetch、更新分支、暂存或写工作树。源码核对，Windows/Linux、键鼠及读屏未验；执行／独立复核待定。

## 2026-12-05 15:10 北京 · 同一文件已暂存和未暂存时的 Diff 范围（dot）

- [ ] **GITUX-16 补验收 · P1 · 布局 / 交互 · 重要性高 · 难度中：同一路径出现在两组时，不用猜当前看的是哪段改动。** [IDEA 的部分提交](https://www.jetbrains.com/help/idea/commit-and-push-changes.html#commit-part-of-a-file)明确区分查看差异和将变更纳入提交；[Rebased](https://github.com/DetachHead/rebased/releases/tag/1.1.24)作并列布局参照，未核实同路径双组语义。BrowserOS [已分两组](https://github.com/code5m/browser-os/blob/28ee9e4754f35af50c6abf2d1e177fe63c1325f3/src/capabilities/git/ui/GitStudio.vue#L205-L212)，但 [Changes 行](https://github.com/code5m/browser-os/blob/28ee9e4754f35af50c6abf2d1e177fe63c1325f3/src/capabilities/git/ui/GitStudio.vue#L862-L864)仅按路径标活动，勾选也按路径共享；同一文件同时列在两组时，两行均可呈活动色或勾选，不过 [Diff 请求](https://github.com/code5m/browser-os/blob/28ee9e4754f35af50c6abf2d1e177fe63c1325f3/src/capabilities/git/ui/GitStudio.vue#L337-L344)确实区分暂存与未暂存。这里不改提交规则，也不把共享勾选说成两份内容都进了提交。
  - **验收（NOT_RUN）：** 隔离仓库同一文件准备两段不同改动，一段已暂存、一段未暂存。用鼠标和键盘分别选两行，只有对应行标为正在查看，标题与读屏明确区分「HEAD → 暂存区」和「暂存区 → 工作区」。如果仍沿用按文件共享勾选，应在两个入口都说明这是一份文件选择，提交预览仅呈现已暂存内容；打开／切换 Diff 不改变勾选。取消预览回原组和文件行，保留滚动与提交说明；在 Rebased 单列表保留明确对比范围。仅只读预览，不提交、不暂存、不丢弃，不改现有确认门禁。源码核对，Windows/Linux 实机未验；执行／独立复核待定。

### 2026-12-05 · 用户要求继续全部整改：本轮源码交付

固定分支 `ci/browseros-v2-final-20261127`；执行人 ChatGPT，独立复核待安排。下列勾选仅指明确源码子项，不代表 CODE_PASS/PACKAGE_PASS/GUI_PASS。已交付子项禁止重复实施，发现真实回归再定点打开。所有本轮测试夹具、编译、CI、安装、GUI 和跨平台实测 NOT_RUN。

- [x] GITUX-12 源码子项：文件历史从首次读取到翻页、筛选、刷新均使用既有 follow action，保持路径和筛选条件；明确当前起点与普通全分支 Log 不同。真实 >50 笔改名边界仍需验证。[c79150a](https://github.com/code5m/browser-os/commit/c79150af006c0e63ee572e7093ef69f33cb84f19)。
- [x] GITUX-13 源码子项：原生 NUL 分隔 name-status 解析两端路径，路径检查及 FILE_CAP 保留，使用 literal pathspec 和 rename 检测；前端列表显示旧→新，文件详情绑定已解析两端提交 OID 与两个路径，显示独立比较补丁，不自动写入。[1c5d9d1](https://github.com/code5m/browser-os/commit/1c5d9d1061d194acab40620d28198466d4e538fd)、[5b4ab0b](https://github.com/code5m/browser-os/commit/5b4ab0b1c0b13fe77e0c73d9cb556ce7f4164aba)、c79150a。
- [x] GITUX-15 源码子项：同仓刷新尽量恢复仍存在的原提交、父节点、文件和滚动；分支菜单不再改变 Changes/Log；工作区读取错误、暂存架/PR 详情按代次与目标核对。完整 Commit↔Log 各自视图位置恢复仍待实现；[c79150a](https://github.com/code5m/browser-os/commit/c79150af006c0e63ee572e7093ef69f33cb84f19)、[a62d3f6](https://github.com/code5m/browser-os/commit/a62d3f6e2db8b5c991c12d737c894ee02847795e)。
- [x] GITUX-16 源码子项：点其他控件关闭菜单不抢焦；显式退出预览失效旧请求、清加载状态并回到原文件/提交入口；定位工作区文件不改变提交勾选。[d756d22](https://github.com/code5m/browser-os/commit/d756d22e5f8e99c31a779bae242372102eaf4c16)、a62d3f6、c79150a。
- [ ] GITUX-12/13/15/16 真 Git、键盘与 GUI 独立验收仍 NOT_RUN；比较原生合成解析测试及前端真实 SFC 模拟 IO 夹具 [3a0308b](https://github.com/code5m/browser-os/commit/3a0308b0a62761d7e5e0adb7c561da75bd663a27)。

## 2026-12-05 本轮固定分支增量交付

状态口径：`[x]` 表示指定源码子项已提交，不代表编译或真实环境验收。此前历史记录保留，以下覆盖同名子项的旧状态。所有回归夹具与真实环境检查均为 `NOT_RUN`。

- [x] GITUX-15 Changes/Log 位置恢复源码：按仓库分别记忆视图位置、筛选、页码、父节点、提交、文件、Diff 模式与滚动；切回重新读取原生状态并核验原身份，不恢复陈旧审批，不以历史选区覆盖当前勾选；切仓/挂起失效。[6cea926](https://github.com/code5m/browser-os/commit/6cea926f4d5deea04314d438eee651e28bcfb150)。
- [x] GITUX-16 补充源码：详情读取/写入/预览期间阻止误切换；相同路径的已暂存与未暂存行分开高亮及标识。[6cea926](https://github.com/code5m/browser-os/commit/6cea926f4d5deea04314d438eee651e28bcfb150)。
- [ ] 实际 Git 大历史、索引/工作树、键盘/滚动、GUI 与安装版验证 NOT_RUN。Windows/macOS 真实交互式 Rebase 执行仍未完成。

## 2026-12-05 · 新增 TODO 审查后的源码交付（用户批准继续全部实施）

执行人：ChatGPT；独立复核待安排。固定分支 `ci/browseros-v2-final-20261127`。已提交子项勾选并冻结范围，不再重复开发；未完成能力、编译、自动化、实际 Windows/Linux/macOS、GUI 与安装版验收保留未勾选，均 NOT_RUN。以下增量覆盖先前文档中的同名子项旧状态。

- [x] FCTX-07 Git 入口子项：准确文件/目录范围、分支意图与原生仓库相对路径核对；显式退出文件/目录范围后才显示整个仓库历史。[e9ccf60](https://github.com/code5m/browser-os/commit/e9ccf60959f853297c6f7d7704b112302e29311f)。
- [ ] Windows/Linux 真仓库、快速切换、历史改名分页及独立 GUI 验收 NOT_RUN；没有改变 GITUX-02 原生 Rebase 剩余范围。

## 2026-12-05 17:40 北京 · 文件树发来的历史意图不应被读取忙碌吞掉（dot）

- [ ] **FCTX-07 / GITUX-12 补验收 · P1 建议 · 交互 / UI · 重要性高 · 难度中。** [IDEA 的文件和目录历史](https://www.jetbrains.com/help/idea/investigate-changes.html)会按明确对象打开历史；这里借鉴目标可辨认，不要求复制多标签布局。[Rebased](https://github.com/DetachHead/rebased)仅作为 Log 工作台参考，未验证相同入口。BrowserOS 已有文件／目录历史与分支入口，不重复立项；[父视图传入序号](https://github.com/code5m/browser-os/blob/1b20ec01b0259d00dbfecef0f34a0ca7001ff926/src/capabilities/git/ui/GitHistory.vue#L3-L9)，但[接收分支](https://github.com/code5m/browser-os/blob/1b20ec01b0259d00dbfecef0f34a0ca7001ff926/src/capabilities/git/ui/GitStudio.vue#L890-L909)只观察模式、类型与序号，读取中、有预览或写入中直接返回。忙碌结束本身不触发该观察器；同一路径／同仓且不重新挂载时，源码上不能保证最后一次请求得到处理或明确拒绝。这是尚未实机复现的风险，不是已确认的故障。
  - **验收（NOT_RUN）：** 用同仓合成数据将 A 文件历史读取人为延迟；期间对同一路径依次提出「分支」再「文件历史」，最新意图必须有明确反馈：安全时按最新一次进入，或明确说明未打开并提供手动重试；不能静默停在旧请求、悄悄扩大到全仓或让迟到 A 覆盖新视图。另用目录历史、预览未取消、写入中与换仓重复检验；旧意图不得跨仓，也不能取消审批、执行 Git 写入或强制重试。核对范围标签、键盘焦点和关闭后的返回位置。执行／独立复核待定。

## 2026-12-05 · 后续源码整改及状态对账

固定分支 `ci/browseros-v2-final-20261127`。执行：ChatGPT；独立审核待安排。以下 `[x]` 仅标记已经提交的明确源码子项，不是 CODE_PASS。所有编译、自动化、原生、跨平台、安装及实际 GUI/读屏验收 NOT_RUN。历史记录保留，下面覆盖同名源码子项旧状态。

- [x] FCTX-07 / GITUX-12（P1 / 中 / 高）后续补项：已接受路径/模式/类型与最新待打开意图分离；读取、写入或操作预览中保留当前范围，显示最新请求及显式打开/取消入口；新意图不静默取消审批，不自动执行 Git 写入，不将忙碌的旧路径当作新范围。接受同路径历史请求后按明确范围读取，不先读取旧记忆范围。[8d1aa06](https://github.com/code5m/browser-os/commit/8d1aa065e2021f71ce44d3c09c7f018b602cd236)。
- [ ] GITUX-12 / FCTX-07 双请求、迟到回执、换仓、预览及真实键盘交互验收 NOT_RUN。

## 2026-12-05 21:10 北京 · GITUX-02 三平台源码与实机状态对账（dot）

- [x] **GITUX-02 源码子项：Windows/macOS 不再只有演练入口。** [原生计划响应](https://github.com/code5m/browser-os/blob/045fc9d36b97d1db8da73df752dbd30a9bd34cb4/src-tauri/src/capabilities/git/studio.rs#L755-L763)将 Linux、Windows、macOS 标为已接入执行源码；[Windows 进程准备](https://github.com/code5m/browser-os/blob/045fc9d36b97d1db8da73df752dbd30a9bd34cb4/src-tauri/src/capabilities/git/studio.rs#L262-L284)为交互式开始及继续／中止绑定同一 Git 元数据目录所在卷的临时路径，仍复用原有 merge backend 与明确确认；[界面](https://github.com/code5m/browser-os/blob/045fc9d36b97d1db8da73df752dbd30a9bd34cb4/src/capabilities/git/ui/GitStudio.vue#L1000-L1006)明确说明已接入源码但未实测。覆盖之前的「Windows/macOS 仅演练」历史状态，不移除历史证据。参考 [IDEA 变基流程](https://www.jetbrains.com/help/idea/apply-changes-from-one-branch-to-another.html)与 [Rebased 1.1.24](https://github.com/DetachHead/rebased/releases/tag/1.1.24)的工作台方向，不推断竞品在不同卷上的具体行为。
- [ ] **原项验收仍未结案（NOT_RUN）。** 沿用[总清单](https://github.com/code5m/browser-os/blob/045fc9d36b97d1db8da73df752dbd30a9bd34cb4/docs/product/fixed-branch-todo-reconciliation-20261204.md)；尤其 Windows 项目与系统临时目录分别在不同卷的样例，必须区分「进程退出为 0」「交互计划已被实际读取」「所选历史实际改变且已退出冲突状态」；一旦无可靠回执或冲突未解，界面不得报完成。只在获准的隔离仓库验收，核对继续／中止及撤销后的可见状态，不改真实仓库或推送。执行／独立复核待定。

## 2026-12-05 22:40 北京 · GITUX-17：预览必须显示实际会执行的 Update 策略（dot）

- [ ] **GITUX-17 · P1 建议 · 交互 / UI · 重要性高 · 难度中。** 待评审，未实施；关联 GITUX-09 的预览承诺，但不涉及 Push。参照 [IDEA 的 Update 与 Pull](https://www.jetbrains.com/help/idea/sync-with-a-remote-repository.html)对合并、变基及明确选择的区分；[Rebased](https://github.com/DetachHead/rebased/releases/tag/1.1.24)只作为 Git 操作工作台参考，未确认它是否有同类确认票据。BrowserOS [发起预览](https://github.com/code5m/browser-os/blob/cabe94aff0abb59e9cc68eb61b18f51003c04830/src/capabilities/git/ui/GitStudio.vue#L747-L762)把当时的策略交给原生逻辑，[票据](https://github.com/code5m/browser-os/blob/cabe94aff0abb59e9cc68eb61b18f51003c04830/src-tauri/src/capabilities/git/studio.rs#L2243-L2247)保存当时的请求，[确认](https://github.com/code5m/browser-os/blob/cabe94aff0abb59e9cc68eb61b18f51003c04830/src-tauri/src/capabilities/git/studio.rs#L2294-L2318)依然用票据里的请求执行；但[工具栏](https://github.com/code5m/browser-os/blob/cabe94aff0abb59e9cc68eb61b18f51003c04830/src/capabilities/git/ui/GitStudio.vue#L981-L983)在预览期间仍允许改策略，且[确认卡](https://github.com/code5m/browser-os/blob/cabe94aff0abb59e9cc68eb61b18f51003c04830/src/capabilities/git/ui/GitStudio.vue#L1019-L1032)显示实时选择。由源码可推断，预览时选 Merge、之后改成 Rebase 时，卡片可以显示 Rebase，却仍拿着 Merge 的票据。
  - **验收（NOT_RUN）：** 用假票据模拟三种策略，分别在请求返回前、确认前改选；普通和 Rebased 布局都要求确认卡与原票据一致，或立即使旧预览失效、丢弃迟到回执并要求重新预览和确认。三种策略都测到，含无待更新提交、取消、换仓及键盘。状态切换不得自动 Fetch、Pull、Rebase 或确认，保留现有票据、有效期和仓库指纹校验；先做合成回执，真实 Git 仅另行批准后在隔离仓库验证。执行／独立复核待定。

## 2026-12-05 23:40 北京 · 暂存记录的差异还在读取，不应显示「没有差异」（dot）

- [ ] **GITUX-06 补验收 · P1 建议 · 交互 / UI · 重要性中 · 难度低。** [IDEA Shelve/Stash](https://www.jetbrains.com/help/idea/shelving-and-unshelving-changes.html)说明可在还原前查看具体记录；[Rebased](https://github.com/DetachHead/rebased/releases/tag/1.1.24)仅用于工作台布局参考，不推断竞品的异步状态。BrowserOS [读取 Stash](https://github.com/code5m/browser-os/blob/ae8d3a8687953d36c2c2b07cf8877ab2362c1fc6/src/capabilities/git/ui/GitStudio.vue#L829)会先绑定目标并清空旧内容，且已有请求代次检查；但 [Rebased 布局的详情](https://github.com/code5m/browser-os/blob/ae8d3a8687953d36c2c2b07cf8877ab2362c1fc6/src/capabilities/git/ui/GitStudio.vue#L1097-L1099)对所有空内容都立即显示「没有可显示的文本差异」，[普通布局](https://github.com/code5m/browser-os/blob/ae8d3a8687953d36c2c2b07cf8877ab2362c1fc6/src/capabilities/git/ui/GitStudio.vue#L1150)则仅显示空白。两者都没有单独展示本条 Stash 的读取中、确认空和读取失败状态。不重复实施已有范围、请求代次或写入确认。
  - **验收（NOT_RUN）：** 用隔离仓库或合成回执让 A 查询延迟，再切 B。B 先显示目标及读取中；成功有文本才显示 Diff，成功确实为空才写暂无可显示文本，失败附明确状态和手动重试。A 晚到的成功或失败不能改 B；再测普通和 Rebased 布局、换仓和回原行的键盘路径。任何状态都不自动恢复、弹出、删除或重试，保留现有核对机制；执行／独立复核待定。
