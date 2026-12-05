# BrowserOS 数据库界面竞品差异 TODO

认领、决策和审核统一登记到 [BrowserOS Agent 需求与任务总入口](agent-intake-todo.md)。

## 2026-12-04 · 首批验收更新（dot，16:40 北京）

- **DBUX-01/02 · 代码候选，父项开放。** [实现候选](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749) 已把本地筛选提示放到控件旁，并能限定某一列；表数据另标数据库端。尚无安装版回执，多列排序未完成。不因提示上线而宣称查询范围已全量验收。
- **DBUX-05 · 代码候选，仍有范围决策。** [当前面板](https://github.com/code5m/browser-os/blob/4bc9dd81eed669eff891085fb99cf424f29063f7/src/capabilities/database/ui/DatabaseOutput.vue#L162-L175) 已在操作前显示已匹配行数、原始列数和隐藏列数量。[复制和下载使用的范围](https://github.com/code5m/browser-os/blob/4bc9dd81eed669eff891085fb99cf424f29063f7/src/capabilities/database/ui/DatabaseOutput.vue#L118-L134) 仍是已加载且匹配的全部行、全部原始列，不按可见列投影或当前页截取。因此本次不能关单。**建议待决策**：默认不含隐藏列，含隐藏列需显式选择；区分当前页与已加载匹配结果，暂不增加全库范围。
- 独立验收：合成 52 行、其中 51 行匹配、两列可见和一列隐藏备注。分别核对复制与文件：当前页仅 50 行，已加载匹配结果 51 行；默认不带隐藏字段，明确选择后才包含；换结果或连接不沿用旧范围。全部 **NOT_RUN**，无已验收记录。

阅读图解：[数据库工作区与交互场景](browseros-ui-visual-guide-20261204.md)。图为设计示意，验收 NOT_RUN。

首轮：2026-12-03；BrowserOS 源码基线 `4e7d9754e323189126c7bb0bd8d8a839e8043ed0`。
参照：[IDEA Data Editor and Viewer](https://www.jetbrains.com/help/idea/data-editor-and-viewer.html)、[IDEA 提交和撤销](https://www.jetbrains.com/help/idea/submitting-and-reverting-changes.html)、开源 [DBX t8y2/dbx](https://github.com/t8y2/dbx) 的 [Data Grid](https://dbxio.com/en/docs/data-grid)。对照官方产品资料和 BrowserOS 源码，不是三个产品的真机测评。所有条目是待评审建议，桌面验收 **NOT_RUN**。

已做、不重复立项：表数据与查询 Output 均有 Table / Tree / Text / 转置；查询 Output 已可调整高度、最大化、隐藏列和查看单元格；表数据已支持服务端参数化筛选、分页、草稿和参数化 DML 预览。范围补充自 [既有 IDEA 对齐审计](idea-database-git-parity-audit-20261017.md)。

- [ ] **DBUX-01 · P1 · 交互 / UI：把查询范围放到筛选与排序控件旁。** IDEA 区分本地和数据库筛选，DBX 明确区分已加载值过滤、当前页排序与数据库条件。BrowserOS 表数据走服务端、查询 Output 走已读取结果的全局搜索和单列排序，现有提示分处不同区域（[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L156-L163)、[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L50-L65)、[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L157-L196)）。验收：同一份测试数据中能在操作前辨认“数据库端”与“仅已加载 N 行”；仅后续批次命中时，本地空结果不暗示全库无结果；支持的条件清除后回到第一批。不引入自由 SQL 拼接。
- [ ] **DBUX-02 · P1 · 功能 / 交互：增加按列定位、按列过滤及多列优先级。** IDEA 有列筛选，DBX 有本地值过滤及数据库 ORDER BY 控件。BrowserOS 查询侧全局字符串搜索，表数据已有多条条件但排序每次只保留一列（[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L48-L56)、[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L114-L127)）。验收：同名值可只筛目标列；可见排序优先级，可移除其中一列；表数据保留稳定主键兜底，不改变脏草稿、连接与权限约束。
- [ ] **DBUX-03 · P1 · 交互 / UI：键盘网格和明确的焦点。** IDEA 提供单元格菜单及快捷操作，DBX 记录键盘取消/撤销语义。BrowserOS 查询正文格通过双击打开详情，表数据格点击进入下方草稿编辑区（[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L177-L190)、[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L170-L185)）。验收：方向键在格间移动，Enter 打开详情/可编辑值，Esc 退回原格，不误提交、不开事务、不夺走 SQL 编辑器焦点；只读格仍可用键盘查看和复制。
- [ ] **DBUX-04 · P1 · 交互 / UI：区分未保存草稿、已应用未提交、最终提交/回滚。** IDEA 有待提交预览和按选区撤销；DBX 展示待保存变更。BrowserOS 已有预览、应用及分离的会话事务控件，表工具提供整页撤销，尚无该界面入口的按格/选区撤销（[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L151-L156)、[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L184-L187)、[数据库工作区](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseWorkspace.vue#L39-L46)）。验收：每一阶段展示受影响项、数据源和结果；只撤销选中草稿时保留其他草稿；关闭、切换、冲突或回滚不能把“应用”标成“已提交”；保留现有安全确认。
- [ ] **DBUX-05 · P1 · 功能 / UI：复制与导出前展示范围。** IDEA 有格式提取器及多种导出操作，DBX 按选区、当前页和适用数据范围区分。BrowserOS 查询 Output 按当前已加载且筛选的行导出并使用原始列数组，表数据仅导出已读取原始批次（[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L108-L133)、[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L157-L172)、[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L141-L147)）。验收：明确“选区／本批已筛结果”等实际范围、行列数量和是否包含隐藏列；本期不承诺全库导出或导出未提交草稿；NULL、空串和截断不得混为一谈。
- [ ] **DBUX-06 · P2 · UI / 交互：列管理补齐搜索、宽度、顺序和固定。** IDEA 管理列支持查找、显隐、排序和固定；DBX 支持拖拽、固定与每表/查询保留布局。BrowserOS 查询侧为显隐勾选，表数据可见表头提供排序按钮（[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L167-L172)、[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L164-L172)）。验收：宽表可用键鼠调整列，按连接和表/查询隔离保存并可恢复默认；调列不改变排序、筛选目标或导出列范围。
- [ ] **DBUX-07 · P2 · UI / 功能：独立值/记录面板。** IDEA 有 Record View / Value Editor，DBX 有复杂值详情。BrowserOS 已有只读长值文本框和编辑草稿区，Tree 有逐行展开（[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L185-L209)、[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L178-L185)）。验收：窄窗口用独立布局展示同一格内容、列名、类型、只读原因；支持安全可读的多行文本和 JSON 格式化，类型不识别时保留原文，不发送到外部，不因格式化修改草稿。
- [ ] **DBUX-08 · P2 · 交互 / 性能：减少两级翻页认知负担。** IDEA 有可见页大小和分页导航，DBX 以可视区域虚拟滚动。BrowserOS 表数据每批最多 100 行再手动切前后 50 行，查询 Output 每页 50 条（[表数据编辑器](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/TableDataEditor.vue#L183-L187)、[查询 Output](https://github.com/code5m/browser-os/blob/4e7d9754e323189126c7bb0bd8d8a839e8043ed0/src/capabilities/database/ui/DatabaseOutput.vue#L191-L197)）。验收：比较“可视区域渲染”与“明确页容量”方案；前后切换能辨认已加载范围、保留数据行身份，不放宽原生批次上限；安装版实际测量前不宣称性能提升。

- [ ] **DBUX-09 · P1 · 功能 / 交互：从结果回到生成它的 SQL。** [IDEA Database Output](https://www.jetbrains.com/help/idea/database-output-tool-window.html)能查看生成结果的 SQL；BrowserOS 已有批量结果切换和可选查询历史，但 Output 表头只显示数据源、行数和耗时，切换条目只切当前结果，不显示对应的语句来源（[Output](https://github.com/code5m/browser-os/blob/91c501eb9aaaa96aee708aabe951bfa76f112a2c/src/capabilities/database/ui/DatabaseOutput.vue#L145-L154)、[结果选择](https://github.com/code5m/browser-os/blob/91c501eb9aaaa96aee708aabe951bfa76f112a2c/src/capabilities/database/state/useDatabaseStore.ts#L639-L644)、[查询与可选历史](https://github.com/code5m/browser-os/blob/91c501eb9aaaa96aee708aabe951bfa76f112a2c/src/capabilities/database/state/useDatabaseStore.ts#L485-L513)）。验收：两条 SQL 返回同名字段时，两个结果仍能各自定位或预览实际执行的语句；关闭查询历史也不影响本次会话内的对应关系，修改编辑器草稿不会改变旧结果来源。默认不持久化或自动复制 SQL，不提供隐式重跑或写入。

- [ ] **DBUX-10 · P1 · 功能 / 交互：新行单格恢复数据库默认值。** [IDEA Cells](https://www.jetbrains.com/help/idea/cells.html)分别提供默认值与 NULL 动作，[DBX Data Grid](https://dbxio.com/en/docs/data-grid)也区分默认值、NULL 与空串。BrowserOS 新行能显示未赋值的 DEFAULT，但点击空字段时编辑器初始化为空串，保存只会写文本或 NULL，不能在保留相邻字段的同时把单格恢复为未赋值（[草稿逻辑](https://github.com/code5m/browser-os/blob/7663509e5b27b386111694b3a74b4bf08c57badf/src/capabilities/database/ui/TableDataEditor.vue#L52-L76)、[显示与编辑入口](https://github.com/code5m/browser-os/blob/7663509e5b27b386111694b3a74b4bf08c57badf/src/capabilities/database/ui/TableDataEditor.vue#L170-L185)）。验收：使用有非空默认值的可空文本列，四个草稿分别表示数据库默认值、NULL、空字符串、字面字符串 DEFAULT；能单格恢复默认值，并在参数化预览和隔离数据库结果中保持这四种状态不同。范围只含新行草稿，不接受任意 SQL 表达式，不跳过预览或事务确认。

- [ ] **DBUX-11 · P1 · 交互 / 无障碍：不靠双击就能从对象树打开数据。** [IDEA Database Tool Window](https://www.jetbrains.com/help/idea/database-tool-window.html)提供对象搜索和直接导航，[DBX 对象树](https://dbxio.com/en/docs/schema-browser)区分打开数据与查看结构。BrowserOS 已可筛选加载后的表/视图，点击对象更新详情，双击进入表数据；对象按钮未给出等效的键盘打开动作（[当前对象树](https://github.com/code5m/browser-os/blob/ea8591b9daae42725a80319b336361dc0a9b6b90/src/capabilities/database/ui/DatabasePanel.vue#L491-L516)）。验收：按 [WAI-ARIA Tree View](https://www.w3.org/WAI/ARIA/apg/patterns/treeview/)定义方向键导航和展开，提供能看见/读出的键盘“打开数据”动作；区分获得焦点、选中对象、打开数据。用两个连接的同名对象验证只打开当前连接，筛选清除后焦点仍可预测，不自动写库或扫其他连接。此条处理对象树，DBUX-03 处理网格，不合并二者。

后续验收用固定的宽表、长文本、NULL/空串、无主键对象、联表只读结果和仅后续批次命中的合成数据。在受支持的平台记录同一提交、默认与窄窗口、键鼠、明暗状态和反馈；截图或安装验收均未执行。优先 DBUX-01 / 03 / 04 / 05，先避免范围误解和误写，再完善布局。未经单独评审不启用结果集写入、批量更新或新增权限。

> **平台验收边界｜dot · 2026-12-05 12:14 北京（源码核对，实机 NOT_RUN）**：[连接配置登记探测](https://github.com/code5m/browser-os/blob/8ffe48efc840e739dc369843c8c2ab1b86b06e3a/src-tauri/src/capabilities/database/commands.rs#L406-L416)与[工作台会话](https://github.com/code5m/browser-os/blob/8ffe48efc840e739dc369843c8c2ab1b86b06e3a/src-tauri/src/capabilities/database/studio.rs#L533-L540)都走同一 [DbPool::connect](https://github.com/code5m/browser-os/blob/8ffe48efc840e739dc369843c8c2ab1b86b06e3a/src-tauri/src/capabilities/database/database.rs#L453-L480)。配置合法时，非 Linux 在选择 SQLite、MySQL、PostgreSQL 之前即返回 `DB_NOT_SUPPORTED`。当前 Windows 可独立验安装、启动和 Git；数据库只验受限提示，不把连不上当白名单、密码错误或普通查询故障。下文所有 Windows 数据库功能验收均以原生连接获正式支持为前提。本轮不解除平台门禁。
>
> **DBUX-05 首轮读回**：按既有 [MON-01 验收](https://github.com/code5m/agent-workbench/blob/main/tasks/browser-os/MON-01.md)先选已确认来源的 Ubuntu 安装版，在应用已允许的项目根目录内用合成 SQLite，只执行已审的只读查询，无需外部数据库或凭据。52 行样本中取 ID 1–51 的 `open`，只查 `id,state` 且按 ID 排序；首页 50 行，实际落盘 JSON 须恰好 51 行、末 ID 51、无 `internal_note`。记录实际运行版本、独立读回及冷启复跑；未跑 GUI、未下载读回，不标通过。

## 已提交范围与剩余任务（2026-12-04 对账）

本专项遵循 [总入口的已交付冻结规则](agent-intake-todo.md)。未勾选表示尚未最终验收，**不表示可以从头开发**。已提交范围不再派发实施；只审核、验收，或在有证据并经决定后针对真实缺陷返修。原始需求、源码基线及验收条件保留。

| 编号 | 已提交范围（禁止重复实施） | 剩余范围 / 验收 |
| --- | --- | --- |
| DBUX-01 | 表数据数据库端标签、查询 Output 本地筛选/排序范围提示（[8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)） | 独立核对后续批次命中、空结果、清除筛选回首批、错误回执 |
| DBUX-02 | 查询 Output 指定列筛选、重置页并保留排序及列显隐（[8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)） | 按列定位、多列排序优先级/移除列、稳定主键兜底及验收 |
| DBUX-05 | 复制/导出前行列数、隐藏列及表数据草稿/批次边界提示（[8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)） | 选区/当前页/已加载匹配结果范围控制；隐藏列默认排除方案待决策；NULL/空串/截断与导出结果核对 |
| DBUX-10 | 新行单格恢复 DEFAULT，邻列保留；网格区分 DEFAULT、NULL、空串、字面 DEFAULT（[8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)） | 参数化预览、隔离数据库结果、其他视图及 GUI 验收 |
| DBUX-01 / 05 子项 | 查询失败保留生效条件和旧结果（[1c23dc4](https://github.com/code5m/browser-os/commit/1c23dc4b1ae71b0c073c8102ba3fd6b578e1b55e)） | 仅独立审核/验收 |

图解交付已完成（[4bc9dd8](https://github.com/code5m/browser-os/commit/4bc9dd81eed669eff891085fb99cf424f29063f7)），包括两张 SVG 与 22 项中文说明；不重绘、不重复立项。原始高保真 PNG 尚未补录。编译、测试、桌面、安装验证 NOT_RUN。


## 增量实施记录：DBUX-02 / 04 / 05 / 08（2026-12-04）

用户在聊天中要求全部完成。本次只提交既有 TODO 的增量源码候选（基线 `b6c0a9094eac87d4e0268f714f8643688817d8da`，执行人 ChatGPT）。不代替独立审核或正式结案；编译、测试、GUI、安装版均 NOT_RUN。

| 编号 | 新增交付（不得重复实施） | 仍需核对/实施 |
| --- | --- | --- |
| DBUX-02 | 表数据复用原生 8 列排序与主键兜底；查询结果多列排序、优先级和删除 | 按列定位、全部排序回归与 GUI 验收 |
| DBUX-04 | 表数据草稿/预览/应用待事务结束状态、单格撤销 | 提交/回滚最终回执、切换/关闭/错误情形、独立验收 |
| DBUX-05 | 查询结果已匹配/当前页/勾选行与可见列投影，隐藏列须显式选择；表数据已读取批次/当前页；CSV/TSV NULL 歧义拒绝并指向 JSON | 表数据选区、Markdown 无损边界和复制/导出独立核验；不得新增全库读取 |
| DBUX-08 | 查询结果页容量 25/50/100；表数据批内 50/100，明确已读取与本批显示数量 | 性能实测、分页/虚拟渲染评估和草稿/焦点验收 |

实现文件：`resultGrid.mjs`、`DatabaseOutput.vue`、`TableDataEditor.vue`，回归补充 `tests/check-database-idea-dock.mjs`。保留父项开放，仅认领上述剩余范围。未执行任何写库、安装或 CI 操作。


## 增量实施记录：DBUX-03 / 07 / 09 / 11（2026-12-04）

基线 `6f97f972b948d78187078944de48223a0977a898`，执行人 ChatGPT；同提交源码证据，编译、测试、桌面及安装验证 NOT_RUN。已提交范围禁止重复实施。

| 编号 | 新增交付 | 剩余范围 |
| --- | --- | --- |
| DBUX-03 | 查询与表数据网格方向键移动、Enter 编辑或只读查看、Esc 退出并尽量恢复原格焦点 | 真实键盘/焦点、只读、转置和 SQL 编辑器互不抢焦点的验收 |
| DBUX-07 | 查询结果独立流式布局值面板、表数据只读详情，JSON 格式化不改原值 | 记录级详情、表数据各视图、窄窗及实际类型验证 |
| DBUX-09 | 会话内以原始结果对象身份绑定实际 SQL；批量仅完整对应时关联，编辑草稿不改旧来源，不自动保存/复制/运行 | 批量同名字段、断开及关闭历史设置后的独立验收 |
| DBUX-11 | 当前连接对象树方向键、分组展开收起、Enter 打开数据、Space 查看结构；切换连接清筛选 | 完整 WAI-ARIA tree 焦点模型、两个同名对象和筛选清除的 GUI 验收 |

实现：resultGrid.mjs、DatabaseOutput.vue、TableDataEditor.vue、useDatabaseStore.ts、DatabasePanel.vue，补充纯逻辑回归；不新增 Tauri 命令或扩大连接权限。父项保持开放；仅派发剩余范围或审核验收。


## 增量实施记录：DBUX-06 及 DBUX-02/04/05/07 补齐（2026-12-04）

基线 `7437834d25b05b8dcc56605638e5141556bc566f`，执行人 ChatGPT。查询与表数据共用列管理：列搜索、定位、宽度、拖拽/键盘顺序、最多两固定列、恢复默认；按连接与表/实际 SQL 的本会话范围隔离保存，不把 SQL 持久化。表数据的批次/当前页/勾选原始行及隐藏列显式选择均接通；SQL INSERT 只允许全部字段；导出字段保持原顺序。单格详情 JSON 仅格式化空白，避免大整数精度损失。事务提交/回滚只根据真实 idle 回执区分，关闭/未知结果不冒充已提交。上述新增实现冻结，编译、回归、GUI NOT_RUN。

| 编号 | 剩余范围 |
| --- | --- |
| DBUX-02 | 列定位和多列排序实际回归/GUI |
| DBUX-04 | 切换连接、事务失败、关闭/回滚的真实数据库验收 |
| DBUX-05 | 原始数据、选区、隐藏列、NULL/空串、二进制限制、导出格式独立验收；Markdown 明示为展示格式 |
| DBUX-06 | 明暗主题、窄窗固定列/拖拽/宽度及按连接/表/查询隔离的 GUI 验收；跨重启持久化若需要另行决定，不保存原始 SQL |
| DBUX-07 | 记录级面板与表数据各视图体验仍待补齐；已提交值详情不重做 |

## 谁提出、谁完成

时间统一为北京时间。历史条目的添加时间取该条目首次进入此文档的提交时间；「提出／整理人」标记本清单的提议整理者，不等同 Git 提交账号。后续按同一条目编号更新：代码已提交但未验收时，记录实际处理人和提交，不勾完成；验收通过后，再填写实际完成人、完成时间及验收证据。 优先级沿用清单定义：P0 先处理，P1 下一批，P2 后续。难度按改动和验收范围估为低／中／高；重要性按用户任务、数据准确性或合规影响估为低／中／高，是初评，不是排期承诺。

| 条目 | 提出／整理人 | 添加时间（北京时间） | 优先级 | 难度 | 重要性 | 状态 | 完成人 | 完成时间（北京时间） | 处理人及证据 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DBUX-01 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 中 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT 源码候选 [8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)；验收 NOT_RUN |
| DBUX-02 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 高 | 中 | 源码候选已提交；仅审核/验收（禁止重复实施，详见增量记录） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-03 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 高 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-04 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 高 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施，详见增量记录） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-05 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P1 | 中 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施，详见增量记录） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-06 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P2 | 高 | 中 | 源码候选已提交；仅审核/验收（禁止重复实施，详见增量记录） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-07 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P2 | 中 | 中 | 源码候选已提交；禁止重复实施，待独立审核/验收 | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-08 | dot | [2026-12-03 12:50:12](https://github.com/code5m/browser-os/commit/91c501eb9aaaa96aee708aabe951bfa76f112a2c) | P2 | 高 | 中 | 源码候选已提交；宽表预算、局部键盘导航、折叠树惰性渲染已实现；二维虚拟化评估与性能待验收 | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-09 | dot | [2026-12-03 13:12:13](https://github.com/code5m/browser-os/commit/7663509e5b27b386111694b3a74b4bf08c57badf) | P1 | 中 | 中 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-10 | dot | [2026-12-03 13:39:29](https://github.com/code5m/browser-os/commit/ea8591b9daae42725a80319b336361dc0a9b6b90) | P1 | 中 | 高 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT 源码候选 [8d40a12](https://github.com/code5m/browser-os/commit/8d40a12091455e8b6212ce8f7dee72e8e5569749)；验收 NOT_RUN |
| DBUX-11 | dot | [2026-12-03 14:11:02](https://github.com/code5m/browser-os/commit/46c914326a39be124dc7703c1f2c6d4ea5fea36b) | P1 | 中 | 中 | 源码候选已提交；仅审核/验收（禁止重复实施） | — | — | ChatGPT；本轮增量记录及同提交源码；验收 NOT_RUN |
| DBUX-01 / 05 子项：查询失败时保留旧的生效条件与数据 | dot | [2026-12-04 10:30（本次核对）](https://github.com/code5m/browser-os/commit/1c23dc4b1ae71b0c073c8102ba3fd6b578e1b55e) | P1 | 中 | 高 | 代码已提交；仅独立审核/验收（禁止重复实施） | — | — | [dot 提交 1c23dc4](https://github.com/code5m/browser-os/commit/1c23dc4b1ae71b0c073c8102ba3fd6b578e1b55e)；不关闭父项 |

## DBUX-07 记录详情补充（2026-12-04）

已提交查询记录只读详情、表数据记录及草稿只读投影、转置与树视图字段完整值查看；独立值查看不额外查询，不扩大写权限，新增行 DEFAULT 与文本状态显式区分。结果面板挂载恢复同一连接/查询的会话列布局。待键鼠、草稿、窄窗和不同数据库真实类型验收，NOT_RUN。此源码范围冻结，不再从头实施。

## 2026-12-04 后续整改：DBUX-03 / DBUX-08 / DBUX-11

基线 `35c844f4a37f1776d916e094796c976eae1d06a7`。本提交补充三个明确剩余源码事项；禁止重复实施，独立审核和 GUI/性能验收仍 NOT_RUN。

| 编号 | 本次实际源码 | 尚需核验 |
| --- | --- | --- |
| DBUX-03 | 两种结果/表数据网格统一单一数据格 Tab 入口；方向键及 Home/End、Ctrl+Home/End；不劫持内部输入或工具栏；转置和树视图跟随可见列 | 焦点恢复、跨页及真实键鼠/辅助技术回归 |
| DBUX-08 | 查询结果宽表按照 4096 数据格预算自动缩减实际分页行数，保留用户选择的上限和完整已读数据范围，界面明示实际页容量 | 真实宽表性能、表数据草稿与渲染成本；不是虚拟滚动 |
| DBUX-11 | 活动连接内独立对象树语义、嵌套分组、单一 roving tabindex、父子移动及同名表/视图独立焦点 ID；连接按钮保留普通列表语义 | Windows/Linux 实际键鼠、读屏、切换数据源和搜索验收 |

未新增原生能力、权限、SQL 查询、写入或发布操作；未执行构建、测试或 CI。新增纯逻辑测试候选。

## DBUX-08 宽表草稿分页补齐（2026-12-04）

基线 `fbf34bf0f003dfc0ad2ac53745f81aa229d20146`。表数据编辑器原来只对原始行分页，最多 100 条新增草稿全部渲染在第一页，宽表预算未覆盖。现复用已有数据格预算，把已读原始行与新增草稿统一按批内多页展示；原始行排在前、草稿排在后，所有行可达，编辑中不允许切页或导入，新增/导入后定位草稿页；记录、转置、树形和文本视图使用同一页数据，文本遵守可见列。当前页导出仍仅原始已读行，完整批次和勾选范围不缩水，未增加查询或写入。新增合成 100 原始行 + 100 草稿、128 列测试，未执行。用户所选每页容量作为上限；单行超过 4096 列时仍保留该行，预算非绝对硬限。继续评估实机是否需要数据库行/列虚拟化，不把分批当作实测性能通过。禁止重复实施上述范围，NOT_RUN。

## DBUX-03 / DBUX-08 宽表交互成本补充（2026-12-04）

基线 `f83ea297008edd44cc52354190ae9e4da83a6895`。静态复核确认原方向键每次扫描整个 tbody 所有数据格，focusin 又扫描全部数据格，宽表布局归一化使用重复线性 includes，折叠 Tree 仍创建所有字段 DOM。此次方向键仅查当前行和目标行（空行才继续查找），focusin 只更新前后两个 Tab 停靠格；布局查重及可见列判断改 Set；查询结果和表数据树形记录展开时才创建字段 DOM，分页/筛选/换结果清空展开态，查询表行以原始行索引标识。保留现有列顺序、固定列、草稿、导出与原生查询/权限语义。新增 50×128 导航访问次数、4096 列布局及展开态测试候选（NOT_RUN）。不是二维虚拟滚动或实际帧率证据；真实宽表性能和辅助技术验收仍未运行。已交付范围禁止重复实施。

## 2026-12-04 22:22（北京时间）· 每日竞品增补（dot）

- [ ] **DBUX-12 · P1 · 重要性高 · 难度中：结果区最大化时仍可取消当前查询，并显示真实停止状态。** 新提案，未批准、未实施。IDEA 在 [Database Output 工具栏](https://www.jetbrains.com/help/idea/database-output-tool-window.html)提供停止运行语句；[DBX Query Editor](https://dbxio.com/en/docs/query-editor)把执行进度和结果放在同一工作区，本文不据此断言其取消等同终止服务器会话。BrowserOS 已有取消能力和取消请求提示：[Workspace](https://github.com/code5m/browser-os/blob/7a54d2ea33e13439520c1397ae20428edd2be8fa/src/capabilities/database/ui/DatabaseWorkspace.vue#L40-L49) 最大化时隐藏了含「取消查询」的工具栏，[Output](https://github.com/code5m/browser-os/blob/7a54d2ea33e13439520c1397ae20428edd2be8fa/src/capabilities/database/ui/DatabaseOutput.vue#L185-L222) 不提供同一入口；[store](https://github.com/code5m/browser-os/blob/7a54d2ea33e13439520c1397ae20428edd2be8fa/src/capabilities/database/state/useDatabaseStore.ts#L233-L243) 已按当前文档选择会话或查询取消。仅提议补齐结果区入口与回执，不重做取消后端；“已请求”不等于“已停止”，不把关闭会话或事务回滚混入普通停止按钮。
  - 独立验收（NOT_RUN）：在隔离库开启 A/B 两个只读查询，最大化 A 的结果区；键盘可聚焦并取消 A，B 不受影响。不重复提交取消请求；验证启动中、运行完成与取消交错、后端不确认三种分支，界面不提前报成功，不误清上一份结果。缩回后保持同一状态。执行人、验收人、完成时间：待认领/待验收。

## 2026-12-04 · 第二轮竞品调研（dot，北京时间 22:25）

- [ ] **DBUX-13 · P1 · 重要性高 · 难度中：区分显示省略、查询结果截断、单字段截断，并说明如何安全继续。** 新提案，未批准、未实施。[IDEA Database Output](https://www.jetbrains.com/help/idea/database-output-tool-window.html)提供结果页导航及页大小；[DBX Data Grid](https://dbxio.com/en/docs/data-grid)区分客户端范围与数据库端范围，不据此声称 DBX 对任意 SQL 都能续取。BrowserOS 的[页导航和导出范围](https://github.com/code5m/browser-os/blob/bd03d40d186381e4decd76600b2d01b108ad7c21/src/capabilities/database/ui/DatabaseOutput.vue#L74-L92)只处理已取回的数据；[原生限制器](https://github.com/code5m/browser-os/blob/bd03d40d186381e4decd76600b2d01b108ad7c21/src-tauri/src/capabilities/database/database.rs#L940-L997)可停止取行或先截去超长字段，不会因 UI 翻页或导出恢复。当前文本模式“完整内容请使用导出”的提示只在显示层截短时有效，遇到原生截断会误导。优先明确“仅导出已取回内容”，提醒用户缩小只读查询或显式重新查询；不自动重放 SQL，不放宽原生上限、不暗示支持任意 SQL 的游标续取。与 DBUX-05 的列/选区和 DBUX-08 的渲染预算分开。
  - 独立验收（NOT_RUN）：分别准备仅文本面板超限、原生行数/字节超限、单个长字段超限的隔离只读结果；三种提示和导出范围分别准确，最后一页不写“全量已读”，筛选零结果不视作全库不存在。未经确认不重新执行查询。执行人、验收人、完成时间：待认领/待验收。

## 2026-12-04 · 第三轮竞品调研（dot，北京时间 22:27）

- [ ] **DBUX-14 · P2 · 重要性中 · 难度中：明确区分优化器估算计划和普通查询结果。** 新提案，未批准、未实施。[IDEA](https://www.jetbrains.com/help/idea/code-editor-tips-and-ref-db-tools-and-sql.html)有独立 Plan 视图，[DBX Explain Plan](https://dbxio.com/en/docs/query-editor#explain-plan)区分树、摘要和表格回退。BrowserOS 并非没有执行计划：[工作区入口](https://github.com/code5m/browser-os/blob/69ed241716bdad024c454fc7d9f461d57b78119c/src/capabilities/database/ui/DatabaseWorkspace.vue#L44-L49)只给 MySQL 启用，[状态层](https://github.com/code5m/browser-os/blob/69ed241716bdad024c454fc7d9f461d57b78119c/src/capabilities/database/state/useDatabaseStore.ts#L328-L340)只接受以 SELECT 开头的内容，把普通 EXPLAIN 放进新查询页，仍走原执行门禁与结果区。建议先在计划结果里显示「优化器估算，并非实测」以及连接、语句来源和不支持原因；保留原表格，树图、其他数据库或语句类型另行评估。禁止自动改用 EXPLAIN ANALYZE 或扩大执行权限。
  - 独立验收（NOT_RUN）：隔离 MySQL 中用合成只读 SELECT 得到可识别的估算结果；普通 SQL 的结果不被标为计划；不支持的数据库、非 SELECT、权限拒绝和空结果各有明确说明；原查询页文本保留。执行人、验收人、完成时间：待认领/待验收。

## 2026-12-04 · 第四轮竞品调研（dot，北京时间 22:38）

- [ ] **DBUX-15 · P1 · 重要性高 · 难度高：SQL 控制台执行前审阅参数，历史重开只恢复模板。** 新提案，未批准、未实施。[IDEA Run Queries](https://www.jetbrains.com/help/idea/run-a-query.html)提供参数核对，[DBX SQL Parameters](https://dbxio.com/en/docs/query-editor#sql-parameters-and-variables)提供类型输入；只借鉴交互，不照搬文本替换或原始 SQL 参数。BrowserOS 的表数据筛选已有参数化能力，不重复建设。此处限定普通控制台：[执行入口](https://github.com/code5m/browser-os/blob/ce27447111fe7988f17b439b0271c4dfb9ea95d3/src/capabilities/database/state/useDatabaseStore.ts#L489-L511)提交 SQL 字符串，没有单独参数清单；[会话历史](https://github.com/code5m/browser-os/blob/ce27447111fe7988f17b439b0271c4dfb9ea95d3/src/capabilities/database/state/useDatabaseStore.ts#L513-L525)保留语句，[重开](https://github.com/code5m/browser-os/blob/ce27447111fe7988f17b439b0271c4dfb9ea95d3/src/capabilities/database/state/useDatabaseStore.ts#L348-L360)已有原数据源检查且不自动执行。建议首期仅在获批驱动的只读单语句增加明确类型绑定与参数审阅；历史保留模板，不保留或自动回填值；保留原权限和确认规则，不把字符串拼接当绑定。
  - 独立验收（NOT_RUN）：用隔离只读库验证文本、数字、NULL、缺参提示和参数审阅；历史重开须重新确认参数，即使切库也不自动执行，不支持的驱动明确提示。值不出现在查询历史、来源展示、错误日志或导出元数据。执行人、复核人和完成时间待登记。

## 2026-12-04 23:10 北京 · 证据补充（dot）

- **DBUX-04 验收补项：多语句批量失败回执。** [IDEA Output](https://www.jetbrains.com/help/idea/database-output-tool-window.html)分开呈现执行输出与结果，[DBX Query Editor](https://dbxio.com/en/docs/query-editor)支持多结果查看；不据此推定竞品的回滚语义。[当前原生批处理](https://github.com/code5m/browser-os/blob/bfaf44351a2a23afc06a1997720735b3b7c2b4b6/src-tauri/src/capabilities/database/studio.rs#L460-L517)先校验整批，运行失败时对写批走回滚，并在回滚路径之后返回错误；[结果页](https://github.com/code5m/browser-os/blob/bfaf44351a2a23afc06a1997720735b3b7c2b4b6/src/capabilities/database/ui/DatabaseOutput.vue#L226-L229)只按结果编号列全量返回。验收：用隔离夹具分别检查预检拒绝、第二句执行失败且回滚已确认、回滚状态未知、读批成功；清楚区分已执行、未执行、已回滚和未知。无部分回执时不把旧卡片当本轮成功，不自动重跑、不改事务策略。NOT_RUN。

## 2026-12-04 · IDEA 布局和操作路径深度对照（dot，北京时间 23:19）

对照 [IDEA Database 工具窗](https://www.jetbrains.com/help/idea/database-tool-window.html)、[查询控制台](https://www.jetbrains.com/help/idea/query-consoles.html)、[Database Output](https://www.jetbrains.com/help/idea/database-output-tool-window.html)及[数据编辑器](https://www.jetbrains.com/help/idea/data-editor-and-viewer.html)。重点不是复制皮肤，而是让「找对象 → 打开工作页 → 看结果 → 回到原处」不中断。以下来自资料和源码对照，未运行两端安装版。

```text
左：数据源 → Schema → 对象       中：SQL / 表数据页（保持编辑光标）
                               下：随当前页切换的结果 / 输出
                               临时固定结果：独立只读页，可回到来源
```

- [ ] **DBUX-16 · P1 · 重要性高 · 难度中：切换查询页后恢复自己的结果视图和焦点。** 当前 [查询页切换](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/database/ui/DatabaseWorkspace.vue#L31-L49)复用同一结果区；[Output 监听选中页和结果](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/database/ui/DatabaseOutput.vue#L94-L112)重建结果视图并对有结果的页重新展开。建议按文档和结果代次恢复本地筛选、页码、滚动、行选区和焦点；同页换新结果才清空失效选区。全局布局尺寸可以继续共享，不重做列管理（DBUX-06）或性能分页（DBUX-08）。验收：A 页滚到后段并选行，切 B 再回 A，无须重新查询，B 不继承 A 状态；A 重跑后不沿用错误选区。
- [ ] **DBUX-17 · P2 · 重要性中 · 难度中：固定结果供对照，不必在同一结果区来回切。** IDEA Output 支持独立结果页；BrowserOS [已有折叠和最大化](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/database/ui/DatabaseOutput.vue#L190-L203)，但当前面板只跟随活动文档、没有把当前结果固定成独立对照页的入口。首期仅固定当前已取回的只读结果，标连接、SQL 来源与截断状态，不重跑 SQL、不增加连接、不把副本当活数据。验收：固定 A 后运行 B，仍能读取 A，点来源回正确页与位置；关闭固定页不动原稿或事务。DBUX-13 的取数边界继续沿用。
- [ ] **DBUX-18 · P1 · 重要性高 · 难度中：从工作页反向定位左侧对象。** 当前 [对象树](https://github.com/code5m/browser-os/blob/350d4eea55b01688ee59ca7baf092df59d9e0102/src/capabilities/database/ui/DatabasePanel.vue#L534-L565)能搜表和视图并打开编辑器，DBUX-11 已记录正向导航；缺少从当前表页返回并指出其真实来源的对应入口。建议一条「在对象树显示」：用连接 ID＋对象限定身份，不靠可见名称猜测；定位不静默切换 SQL 会话。验收：在两连接创建同名表，打开第二个后反向定位第二个；树折叠或过滤挡住目标时提示并可恢复原搜索；键盘退出返回调用处。

**布局与性能验收建议（NOT_RUN）**：Windows/Linux 同 SHA、同硬件与窗口尺寸（1280×800 和 1536×864），在两连接、100 个对象、三张查询页的合成库记录找表、回源、切页用时。测量用户输入到可见反馈与实际查询响应分开；建议本地切页/还原焦点 p95 ≤ 150 ms，连做 20 次无焦点跳失、无请求串页。该数字是待验收目标，不是竞品实测或当前成绩。提出人 dot；执行人与独立验收人待指派。

### 23:21 独立复核补记（北京时间）

- **DBUX-16｜同一批次内往返也要保留位置。** [结果切换](https://github.com/code5m/browser-os/blob/79228e6e27e22a103bb0ffd33a093e906f25c54c/src/capabilities/database/state/useDatabaseStore.ts#L656-L661)直接替换当前结果，[监听](https://github.com/code5m/browser-os/blob/79228e6e27e22a103bb0ffd33a093e906f25c54c/src/capabilities/database/ui/DatabaseOutput.vue#L94-L100)因此清除筛选、排序、页码和选区；[结果编号按钮](https://github.com/code5m/browser-os/blob/79228e6e27e22a103bb0ffd33a093e906f25c54c/src/capabilities/database/ui/DatabaseOutput.vue#L226-L229)未暴露当前选中状态。补验收：同一批次结果 1 → 2 → 1 不重跑 SQL，各自还原筛选、滚动、排序和有效数据选区；重新执行后才清旧选区，键盘或读屏能获知当前结果编号。源码证据；安装版 NOT_RUN。

### 2026-12-04 · 数据库 / Git 已定位缺陷源码交付

- [x] DBUX-13 源码子项：区分文本预览截断、原生行/字段截断及失败/取消/超时，导出不承诺恢复未返回值，提示手工缩小只读查询；不发起自动查询。[c08054c](https://github.com/code5m/browser-os/commit/c08054c84fbe19781ac2d705fd70d440a7e785c6)。
- [x] DBUX-14 源码子项：根据实际结果 SQL 来源与 MySQL 连接类型显示 EXPLAIN SELECT 优化器估算标识，不把普通 SQL 或 ANALYZE 标成估算计划；同上提交。
- [ ] DBUX-13/14 独立回归、真实数据库与安装版 GUI：NOT_RUN。

仅上述提交覆盖范围禁止重复实施；保留未完成条目。未运行编译、测试、CI 或安装。

## 2026-12-05 01:40 北京 · 未知事务的工具栏与恢复（dot）

- [ ] **DBUX-04 补验收 · P1 · 交互 / UI · 重要性高 · 难度低：结果未知时，回滚按钮与实际可做操作一致。** [IDEA 手动事务工具栏](https://www.jetbrains.com/help/idea/data-editor-and-viewer.html)将提交和回滚与当前事务关联；[DBX Data Grid](https://dbxio.com/en/docs/data-grid)区分待保存和撤销。不据此断言竞品如何处理断线或提交回执丢失。
  - **BrowserOS 源码：** [事务工具栏](https://github.com/code5m/browser-os/blob/dc3d9ba3ad41b06db5f006243cb29329b683ff91/src/capabilities/database/ui/DatabaseWorkspace.vue#L39-L42)对 `unknown` 禁用提交，却仍在会话 ID 存在、未忙时显示可回滚；确认后 [sessionAction / ensureSession](https://github.com/code5m/browser-os/blob/dc3d9ba3ad41b06db5f006243cb29329b683ff91/src/capabilities/database/state/useDatabaseStore.ts#L626-L641)经 [保守保护](https://github.com/code5m/browser-os/blob/dc3d9ba3ad41b06db5f006243cb29329b683ff91/src/capabilities/database/state/useDatabaseStore.ts#L546-L574)拒绝未知结果会话。这不是原生绕过，也未证实发生了数据库写入。[关会话](https://github.com/code5m/browser-os/blob/dc3d9ba3ad41b06db5f006243cb29329b683ff91/src/capabilities/database/state/useDatabaseStore.ts#L590-L606)保留 `unknown`，不会冒充回滚成功。
  - **验收：** 对比三种独立夹具：①正常未提交事务允许显式回滚并显示真实回执；②可回滚的 `failed` 保留合法恢复入口；③提交回执无法判断的 `unknown`（分别有/无会话 ID）不出现误导性的可点击回滚、重提或自动重连写操作；短文案指向关闭旧会话并在独立只读会话核对。关闭、切页、回原页和最大化结果时不得把未知改为成功；状态和可用操作能用键盘/读屏发现。纯源码核对，未运行数据库、GUI、测试，NOT_RUN；不新增提交重试或权限，执行与复核人待登记。

## 2026-12-05 02:40 北京 · 所选范围与不可导出字段（dot）

- [ ] **DBUX-05 补验收 · P1 · 功能 / 交互 · 重要性高 · 难度中：选区与复制/下载的拒绝范围一致。** [IDEA 导出](https://www.jetbrains.com/help/idea/export-data.html)按结果、选中数据或提取器组织导出，[DBX Data Grid](https://dbxio.com/en/docs/data-grid)区分已选数据和分页范围；不推断两者对二进制值的行为。BrowserOS [查询结果导出](https://github.com/code5m/browser-os/blob/bc85638ca9cddec8f92b0ecd5c3eefa715c13106/src/capabilities/database/ui/DatabaseOutput.vue#L153-L175)已共用选区/分页/隐藏列投影，但 [二进制占位保护](https://github.com/code5m/browser-os/blob/bc85638ca9cddec8f92b0ecd5c3eefa715c13106/src/capabilities/database/model/studioSql.mjs#L112-L115)在投影前扫描所有已读原始行。因此即使选择的行列不包含占位值，也会阻止复制和下载；这是源码可见的范围差异，不把保护当成缺陷移除。
  - **验收与待定：** 准备已读取的两行以及可隐藏列，模拟仅未选择行、仅隐藏列、以及选中单元格各自含一个原始占位值。选中值确为占位时，必须拒绝且解释原因；仅范围外有占位时，只有能用原始行标识和列索引证明投影安全，才考虑允许该子集，否则仍拒绝并说明检查覆盖整个已读取结果。复制和下载各验一次，二进制不冒充原内容，不隐式重跑，不放宽字节上限，不改 CSV/TSV 的 NULL 歧义保护。源码核对，实机 NOT_RUN；执行和复核待定。

## 2026-12-05 03:40 北京 · 同名列的排序与筛选一致性（dot）

- [ ] **DBUX-02 补验收 · P1 · 交互 / 无障碍 · 重要性中 · 难度低：JOIN 结果中的两个同名列要能独立识别及移除排序。** 参考 [IDEA 数据网格](https://www.jetbrains.com/help/idea/data-editor-and-viewer.html)和 [DBX Data Grid](https://dbxio.com/en/docs/data-grid)的列级工具与排序上下文，不推断其处理重复列名的具体表现。BrowserOS [匹配与排序](https://github.com/code5m/browser-os/blob/bc42fba0fc437b2f41e32c3e47e15df25ac4e7e7/src/capabilities/database/ui/DatabaseOutput.vue#L73-L77)以列索引寻址；[工具栏](https://github.com/code5m/browser-os/blob/bc42fba0fc437b2f41e32c3e47e15df25ac4e7e7/src/capabilities/database/ui/DatabaseOutput.vue#L221-L228)的筛选已用原始列序号区分同名项，但排序标签只显示排序优先级和列名，其移除按钮的可访问名称只包含列名。排序优先级并不是原始列位置，两个 `id` 的移除名称相同。
  - **验收：** 准备两个原始标题均为 `id`、值明显不同的合成列。分别排序、Shift 追加、重排列、隐藏一列，工具栏仍能说明排序优先级及实际列，键盘焦点和读屏名称能识别要移除哪条；移除只影响指定索引，不改另一条排序或当前筛选。无可靠表来源时优先用稳定原始列序号，不从 SQL 猜别名。不重写列值、导出规则或查询，不新增实库读取；源码核对，NOT_RUN，执行与独立复核待定。

## 2026-12-05 04:40 北京 · 查询结果分隔条的键盘反馈（dot）

- [ ] **DBUX-16 补验收 · P1 · 布局 / 无障碍 · 重要性中 · 难度低：键盘调整 Output 高度时，读屏应报告有效位置。** [IDEA Output](https://www.jetbrains.com/help/idea/database-output-tool-window.html)用独立工具窗口保留结果上下文，未核验 IDEA/DBX 分隔条的读屏行为；可访问语义依据 [WAI-ARIA 1.2 separator](https://www.w3.org/TR/wai-aria-1.2/#separator)。BrowserOS [分隔条](https://github.com/code5m/browser-os/blob/b431ed0626403247b3d71555205f56d4d4fff663/src/capabilities/database/ui/DatabaseOutput.vue#L192-L193)已可聚焦，且[键盘上下键](https://github.com/code5m/browser-os/blob/b431ed0626403247b3d71555205f56d4d4fff663/src/capabilities/database/ui/DatabaseOutput.vue#L137-L141)按像素更新高度；但目前用像素直接作为 `aria-valuenow` 且未给 `aria-valuemin/max`，默认高度 270 已超出分隔条隐含的 0–100 范围。[布局默认与限制](https://github.com/code5m/browser-os/blob/b431ed0626403247b3d71555205f56d4d4fff663/src/capabilities/database/model/ideaDock.mjs#L3-L13)不是读屏的数值语义。
  - **验收：** 用 1280×800 / 1536×864 在编辑器与结果之间用鼠标和键盘调整；读屏获得同一个面板名称、有效的上下界和当前高度/比例，方向键加减到边界不漂移。结果最大化或收起时不会留不可见分隔条的焦点，恢复后 Tab 可重新进入分隔条，不清 SQL 草稿、选区或重跑查询。优先统一单位与实际窗口边界，不重写拖拽引擎。静态核对，NOT_RUN；执行与独立复核待定。

## 2026-12-05 05:40 北京 · 从搜索框直接进入对象树（dot）

- [ ] **DBUX-11 补验收 · P1 · 键盘交互 / 无障碍 · 重要性高 · 难度中：搜索到对象后可以直接用方向键进入结果，不必先 Tab 到分组。** [IDEA Database 工具窗](https://www.jetbrains.com/help/idea/database-tool-window.html#find-db-objects)文档支持按名称快速搜索并用上下键切换匹配项；[DBX 对象树](https://dbxio.com/en/docs/schema-browser)区分搜索对象和可见范围。参考路径，不声称竞品的清除搜索或读屏行为已实测。BrowserOS [筛选框是树前的独立控件](https://github.com/code5m/browser-os/blob/d843daa37a04110e51d34296219494ce3d989971/src/capabilities/database/ui/DatabasePanel.vue#L545-L563)，上下键[只由树内当前节点接收](https://github.com/code5m/browser-os/blob/d843daa37a04110e51d34296219494ce3d989971/src/capabilities/database/ui/DatabasePanel.vue#L418-L439)，[匹配变化](https://github.com/code5m/browser-os/blob/d843daa37a04110e51d34296219494ce3d989971/src/capabilities/database/ui/DatabasePanel.vue#L394-L410)只修改下一次 Tab 的停靠项，不把已有焦点移到匹配对象。现有树内 Enter 打开数据 / Space 查看结构保留。
  - **验收：** 用已加载的只读合成元数据，分别准备仅匹配一张表、同名表和视图、零匹配；从搜索框输入后，用一次方向键进入第一条可用匹配，上下键切换，Enter 只打开当前明确选中的对象，Escape 能返回搜索框继续输入。分组折叠且有匹配时标明如何展开，不静默跳到另一连接。中文输入法组词期间不截获方向键和 Enter；零匹配不意外打开内容；键鼠、读屏都区分焦点与选择。仅用当前已加载范围，不触发自动元数据查询或改写连接状态。源码核对，实际安装版 NOT_RUN；执行与独立复核待定。

## 2026-12-05 07:40 北京 · 多个 SQL 页签的键盘选择（dot）

- [ ] **DBUX-16 补验收 · P1 · 键盘交互 / 无障碍 · 重要性中 · 难度中：快速找回正确查询页，不必逐个经过关闭按钮。** [IDEA 查询控制台](https://www.jetbrains.com/help/idea/query-consoles.html)按编辑页签组织控制台，[IDEA 编辑器](https://www.jetbrains.com/help/idea/using-code-editor.html)有活动页签和隐藏页入口。未实测竞品按键。BrowserOS [查询页签和 Query/Schema/AI 分区](https://github.com/code5m/browser-os/blob/0595964389e608e7bafb36914bcf040085b34fa6/src/capabilities/database/ui/DatabaseWorkspace.vue#L30-L39)已有 Tab 角色及选中状态；每个查询页签和独立关闭按钮仍各占键盘停靠点，两个 tablist 都只有普通点击激活，未接左右键或页签与面板对应关系。与同项已记的结果滚动恢复不同：这是切过去之前的导航和焦点归还。
  - **验收：** 用三个合成查询页，其中两页同名但数据源不同。一处 Tab 进入每组，方向键／Home／End 只移动该组焦点，按 Enter 或 Space 明确激活才改变面板；读屏能区分数据源、已焦点和已激活的页。用明确的关闭按钮关闭被选空页时，焦点交给相邻页或新增查询入口；有草稿或事务时保持既有确认，不新增 Delete 快捷关页、不自动执行 SQL、不静默换数据源。按 [WAI-ARIA Tabs](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)验收，且编辑器或数据格的方向键不被截获。源码核对，Windows/Linux 与读屏 NOT_RUN；执行／复核待定。

## 2026-12-05 08:40 北京 · 对象结构与右侧检查器的数字（dot）

- [ ] **DBUX-18 补验收 · P1 · 布局 / 交互 · 重要性高 · 难度中：从对象树看结构、回到查询时，始终知道在看哪个对象、哪类记录。** [IDEA Database 工具窗](https://www.jetbrains.com/help/idea/database-tool-window.html#view-quick-documentation)支持从树打开当前对象的快速说明；[DBX Schema Browser](https://dbxio.com/en/docs/schema-browser#connection-and-object-hierarchy)在对象下分字段、索引和外键。它们提供区分对象和详情类型的参考，不据此推断其面板或焦点行为。BrowserOS 已有[左侧具体结构](https://github.com/code5m/browser-os/blob/fb79fc3c3fa0cb2a541eab723ffed60c75903138/src/capabilities/database/ui/DatabasePanel.vue#L583-L618)，中间的 [Schema 页](https://github.com/code5m/browser-os/blob/fb79fc3c3fa0cb2a541eab723ffed60c75903138/src/capabilities/database/ui/DatabaseWorkspace.vue#L51-L56)却只有汇总和提示；右侧 [Inspector 的「字段」数字](https://github.com/code5m/browser-os/blob/fb79fc3c3fa0cb2a541eab723ffed60c75903138/src/capabilities/database/ui/DatabasePanel.vue#L624-L637)直接取当前详情行数，[切索引、外键或 DDL 会更换这份行集](https://github.com/code5m/browser-os/blob/fb79fc3c3fa0cb2a541eab723ffed60c75903138/src/capabilities/database/state/useDatabaseStore.ts#L282-L298)，不能当字段总数。这里补的是三栏角色和计数口径，不重复立项反向定位。
  - **建议布局与验收：** 左侧仍选对象，中间 Schema 展示当前对象的只读详情（复用一套内容），右侧只显示带明确类型的摘要及显式「查看数据」。用两连接同名表、6 字段/2 索引、一条 DDL 回执验证：从树用键盘选对象、切到 Schema 和索引，数字要么写成「2 条索引记录」，要么保持经确认的「6 个字段」，不能把 2 标作字段。加载中、无权限、确实零项能区分；关掉 Inspector 仍能看结构，返回 Query 后连接、草稿、选区和焦点保留，不自动执行 SQL 或取表数据。仅源码与官方资料核对；Windows/Linux、读屏、时延 NOT_RUN，执行与独立复核待定。

## 2026-12-05 09:10 北京 · SQL 格式化后切页、返回与撤销（dot）

- [ ] **DBUX-16 补验收 · P1 · 功能 / 交互 · 重要性高 · 难度中：撤销格式化只作用于原来的 SQL 页，不能覆盖另一个草稿。** [IDEA SQL 代码样式](https://www.jetbrains.com/help/idea/configure-the-sql-code-style.html)有编辑器格式化命令，[IDEA 撤销](https://www.jetbrains.com/help/idea/saving-and-reverting-changes.html)是编辑动作；[DBX 格式化](https://dbxio.com/en/docs/query-editor#formatting-compacting-and-folding)明确仅改编辑器文本，不执行 SQL。未实测竞品跨页撤销。BrowserOS [工作区](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src/capabilities/database/ui/DatabaseWorkspace.vue#L14-L18)按连接名称和库名拼显示标签，[SQL 编辑器](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src/capabilities/database/ui/DatabaseWorkspace.vue#L39-L46)不以文档 ID 为 key；[撤销快照](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src/capabilities/database/ui/SqlEditor.vue#L31-L35)保存在组件里，[只在来源标签或禁用变化时清除](https://github.com/code5m/browser-os/blob/eefe6d058a25e2699b61ab1df7eccf39d2c2104e/src/capabilities/database/ui/SqlEditor.vue#L49-L54)。因此两张同连接互不忙的查询页之间切换时，源码可推出 A 的「撤销格式化」仍可能作用到 B。原生执行和数据源绑定不在变更范围。
  - **操作链与验收：** 左树选数据源，中间两个同连接的 Query 页分别填不同草稿；用鼠标格式化 A，键盘切到 B 后进入编辑器工具栏，不能撤掉 A 的格式而改写 B。回 A 时若文本未再编辑，只能在 A 恢复其原文本与光标；若已继续输入，不能用旧整页快照静默覆盖新内容。再测同名/同库名的两个不同连接、从 Schema 返回、只读历史进入编辑器，焦点回正确页，结果区未重跑。写入原生门禁不动。建议在 20 次已有页面往返中度量可见焦点恢复 p95 ≤150ms（目标，不是实测）；源码核对，安装版 NOT_RUN。执行／复核待定。

## 2026-12-05 09:40 北京 · 折叠 Output 后打开 SQL 来源（dot）

- [ ] **DBUX-09 补验收 · P2 · 交互 / 无障碍 · 重要性中 · 难度低：按下「SQL 来源」应看见语句，而不是只改变按钮状态。** [IDEA Database Output](https://www.jetbrains.com/help/idea/database-output-tool-window.html)把查看源 SQL 与复制到控制台/剪贴板分成独立动作；不推断其折叠行为。BrowserOS [Output 表头](https://github.com/code5m/browser-os/blob/29b7c83941bbaa426e9f18d0ad60cff531adf96e/src/capabilities/database/ui/DatabaseOutput.vue#L194-L205)在整体收起后仍保留「SQL 来源」按钮。它只翻转 `sourceOpen`，详情实际还需 `resultOpen` 才挂载；[整体收起](https://github.com/code5m/browser-os/blob/29b7c83941bbaa426e9f18d0ad60cff531adf96e/src/capabilities/database/ui/DatabaseOutput.vue#L103-L115)也不清来源状态。因此按钮可以报「已展开」而屏幕、读屏都没有来源内容。这与现有来源绑定与批量映射不同，不重做关联逻辑。
  - **验收：** 将含结果的 Output 收起，用鼠标或键盘 Enter / Space 打开来源：同次操作显示当前结果的只读 SQL或明确说明无可验证来源；也可选择折叠时不显示可操作入口，但不能报展开而无内容。按 [WAI-ARIA 折叠模式](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/)对照可见性和读屏状态；切批次、收起再展开时不显示上个结果的 SQL；返回表格不丢筛选和选区。不复制、不改草稿、不重查。源码核对，Windows/Linux 实机 NOT_RUN，执行／复核待定。

## 2026-12-05 11:10 北京 · SQL 复制与下载回执归属（dot）

- [ ] **DBUX-05 补验收 · P1 · 交互 / UI · 重要性高 · 难度中：复制提示对应实际选区，下载请求不冒充文件已保存。** [IDEA 导出](https://www.jetbrains.com/help/idea/export-data.html)和 [DBX Data Grid](https://dbxio.com/en/docs/data-grid)区分本次选区、复制和文件导出；未实测它们的异步回执。BrowserOS [切结果会清提示](https://github.com/code5m/browser-os/blob/a6c92c73128468b87bccc343fb167d8359cdab58/src/capabilities/database/ui/DatabaseOutput.vue#L95-L100)，但 [剪贴板等待完成后直接写同一提示](https://github.com/code5m/browser-os/blob/a6c92c73128468b87bccc343fb167d8359cdab58/src/capabilities/database/ui/DatabaseOutput.vue#L153-L165)，没有用结果或操作代次核对归属。A 复制尚未返回，切到 B 后，A 的成功/失败可能显示在 B。独立地，[下载](https://github.com/code5m/browser-os/blob/a6c92c73128468b87bccc343fb167d8359cdab58/src/capabilities/database/ui/DatabaseOutput.vue#L167-L178)点出 WebView 下载请求即显示「已导出」，代码没有系统写盘确认。
  - **验收：** A/B 各有不同列与选区。点击 A 的复制后切 B，模拟 A 的成功和拒绝；B 不显示 A 的结果。若同页再发起 B 的复制，较早的 A 回执不覆盖 B；保留本次可核实的行列范围，区分已提交到剪贴板和失败。分别测接收、用户取消、系统未报告完成的下载：只有外部真实完成确认才显示文件已保存，否则说明已发起。验收时独立读回目标文件行列，不靠提示文字关单；不自动重试、不扩大选区、不改现有 NULL 和截断门禁。静态核对、安装版 NOT_RUN，执行／复核待定。

## 2026-12-05 12:40 北京 · 连接设置从打开到返回的键盘路径（dot）

- [ ] **DBUX-03 补验收 · P1 · 布局 / 交互 / 无障碍 · 重要性高 · 难度中：连接设置打开后，键盘不要留在背后的 SQL 页。** [IDEA 数据源和驱动对话框](https://www.jetbrains.com/help/idea/data-sources-and-drivers-dialog.html)作为连接列表和属性分区的参照；键盘契约按 [WAI-ARIA 模态对话框](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)，不把 IDEA 的实际焦点顺序当已测。BrowserOS 已有[连接设置入口](https://github.com/code5m/browser-os/blob/18521a7e0649b95fde119802e4c3a7dc787956af/src/capabilities/database/ui/DatabasePanel.vue#L509-L518)及[遮罩、模态声明、关闭和手动／IDEA 导入切换](https://github.com/code5m/browser-os/blob/18521a7e0649b95fde119802e4c3a7dc787956af/src/capabilities/database/ui/DatabasePanel.vue#L646-L658)，但组件没有显式的入场聚焦、模态内 Tab 管理和退出焦点归还；[连接成功出口](https://github.com/code5m/browser-os/blob/18521a7e0649b95fde119802e4c3a7dc787956af/src/capabilities/database/ui/DatabasePanel.vue#L484-L497)也只是关表单并提示。这里不重做数据源列表，也不改变已启用的只读、密码清理或平台门禁。
  - **验收（Ubuntu 安装版，NOT_RUN）：** 查询页保留一段未执行 SQL，从工具栏或数据源入口打开设置；焦点进入对话框，Tab／Shift+Tab 只能走可见项，手动与 IDEA 导入切换时不落入隐藏表单或背景编辑器。Escape 先交给已打开的下拉/文件选择层，关闭最上层设置时回原触发点；触发点已不可见时回连接设置入口。取消不重查、不执行 SQL、不切数据源；草稿、结果和滚动位置不变。仅在以后单独批准的合成连接复验成功后，核对成功关闭也有可预测焦点；不以取消／关闭代替连接回执，不保存凭据、不自动导入。源码核对，键鼠、读屏、实机未验；执行／独立复核待定。

## 2026-12-05 14:10 北京 · 查询记录侧栏与排序后的行归属（dot）

- [ ] **DBUX-07 补验收 · P1 · 布局 / 交互 · 重要性高 · 难度中：排序后，记录侧栏仍明确是此前选择的哪一行。** [IDEA 单记录视图](https://www.jetbrains.com/help/idea/tables-view-data.html#single-record-view)从当前选中的行打开独立侧栏。BrowserOS 已有同类只读侧栏，不重建。[侧栏按原始批次索引读取](https://github.com/code5m/browser-os/blob/93635ca4c3887f9723d4404d776cc9771f6519da/src/capabilities/database/ui/DatabaseOutput.vue#L77-L83)，而[排序只重置当前页](https://github.com/code5m/browser-os/blob/93635ca4c3887f9723d4404d776cc9771f6519da/src/capabilities/database/ui/DatabaseOutput.vue#L143-L145)，[清理监听未包含排序](https://github.com/code5m/browser-os/blob/93635ca4c3887f9723d4404d776cc9771f6519da/src/capabilities/database/ui/DatabaseOutput.vue#L95-L101)。若用户本来就在第一页，反向排序后原行可能离开当前页，但[侧栏标题](https://github.com/code5m/browser-os/blob/93635ca4c3887f9723d4404d776cc9771f6519da/src/capabilities/database/ui/DatabaseOutput.vue#L266-L269)只写通用「已读取记录」，没有当前行标识或离页提示。源码不显示串读另一行，差距是用户看不出内容归属。
  - **验收（Ubuntu 安装版，NOT_RUN）：** 合成 52 行，页容量 50，让 ID 1 在升序第一页可见、降序时移出。打开该行侧栏后排序：同一行仍在页内则显示行定位和归属；移出时明确标「上次查看的记录不在当前页」并保持只读，或明确关闭并把焦点留在排序按钮，不自动改为新首行。再核对两个显示值相同但 ID 不同的记录、不含主键的结果及新增查询结果；行标识只在当前结果批次有效，不伪造主键。侧栏关闭不改筛选、复制或导出范围，不重查、不写库。源码核对，键鼠、窄窗、读屏未验；执行／独立复核待定。

## 2026-12-05 14:40 北京 · 数据库导出与网页下载不是同一回执（dot）

- [ ] **DBUX-05 补技术验收 · P1 · 功能 / 交互 · 重要性高 · 难度中：以实际导出的文件为准。** 已有「发起下载不等于保存」条目，本处补证据，不另立项。[数据库导出](https://github.com/code5m/browser-os/blob/c50941fe21c4f5ef95b40182e74f2023d731bcfb/src/capabilities/database/ui/DatabaseOutput.vue#L167-L178)由主工作台触发 Blob 下载，[主窗口创建](https://github.com/code5m/browser-os/blob/c50941fe21c4f5ef95b40182e74f2023d731bcfb/src-tauri/src/main.rs#L2183-L2195)没有显式下载回调。[Linux 浏览器标签观察器](https://github.com/code5m/browser-os/blob/c50941fe21c4f5ef95b40182e74f2023d731bcfb/tauri-browser-tabs/crates/tauri-plugin-browser-tabs/src/native_downloads.rs#L241-L281)按发起网页视图匹配，[独立浏览网格](https://github.com/code5m/browser-os/blob/c50941fe21c4f5ef95b40182e74f2023d731bcfb/src-tauri/src/main.rs#L491-L510)上报计数但无目标文件路径。不能用这些网页下载记录为数据库导出签收。[当前依赖 Tauri 2.11.5 的事件定义](https://github.com/tauri-apps/tauri/blob/tauri-v2.11.5/crates/tauri/src/webview/mod.rs#L74-L103)可提供成功标识及可选路径；是否对 Ubuntu 主工作台的 Blob 可用，仍待实测，不用缺失事件推断下载失败。
  - **验收（NOT_RUN）：** 沿用 MON-01 的 51 行 JSON，只按实际落盘文件读回列、条数和末 ID；如果安装版确有保存交互，另记一次取消不能算成功。若以后评审批准改为直接保存，保留 [当前 CSV／TSV／JSON 5 MiB 序列化上限](https://github.com/code5m/browser-os/blob/c50941fe21c4f5ef95b40182e74f2023d731bcfb/src/capabilities/database/model/studioSql.mjs#L117-L129)，不可直接以 [1 MiB 的通用授权文本写入](https://github.com/code5m/browser-os/blob/c50941fe21c4f5ef95b40182e74f2023d731bcfb/src-tauri/src/bridge/filesystem_commands.rs#L270-L299)代替。用合成的 1 MiB 以上、5 MiB 内结果另验，不放宽已批准目录、覆盖或权限门禁。不改源码，未安装、未查库、未读回。执行／独立复核待定。

### 2026-12-05 · 用户要求继续全部整改：本轮源码交付

固定分支 `ci/browseros-v2-final-20261127`；执行人 ChatGPT，独立复核待安排。下列勾选仅指明确源码子项，不代表 CODE_PASS/PACKAGE_PASS/GUI_PASS。已交付子项禁止重复实施，发现真实回归再定点打开。所有本轮测试夹具、编译、CI、安装、GUI 和跨平台实测 NOT_RUN。

- [x] DBUX-05 源码子项：仅验证实际选中原始行列的二进制占位保护，复制回执按结果与请求代次及实际行列范围核对；Blob 下载明确是请求，不冒充磁盘保存。[bc82caa](https://github.com/code5m/browser-os/commit/bc82caa015ca3382269dae98be63505a3e9692d4)、[c0fdb3b](https://github.com/code5m/browser-os/commit/c0fdb3ba19fca04e4a31e763ae84afe7bca1bfbd)。
- [x] DBUX-09 源码子项：收起的 Output 点击 SQL 来源主动展开，收起后同步来源显示与 aria 状态；bc82caa。
- [x] DBUX-12 源码子项：按文档及查询 ID 单飞取消，连接准备时可阻止尚未派发的查询；已派发仅接受原生取消回执，未知允许明确重请求，不自动关闭会话/事务；最大化 Output 有取消入口与结果/错误提示。[28fc7d2](https://github.com/code5m/browser-os/commit/28fc7d211f542888315b386c99a2a74feeb2a4b9)、bc82caa。
- [x] DBUX-16 源码子项：按精确原生结果对象与文档恢复本地筛选、排序、分页、选区、滚动位置和网格 Tab 入口；新结果不继承旧选区；同批结果编号 aria-pressed，分隔条像素数值范围、查询页与工作区方向键、SQL 编辑器按文档 ID 隔离撤销。[af63e60](https://github.com/code5m/browser-os/commit/af63e602f2ea7b0f0cc65bdaac11586c14cefecf)、c0fdb3b、[8546034](https://github.com/code5m/browser-os/commit/85460344ae00c7e4335016c432a31a7cdcdadd6b)。
- [x] DBUX-07 源码子项：只读记录详情明确原始返回行索引，不把排序显示序号冒充原始身份；bc82caa。
- [ ] DBUX-05 真实文件写盘回执、DBUX-12 真正停止/数据库事务语义、DBUX-16 多页/多批次/焦点与表页卸载重挂等真实回归，以及 DBUX-15 参数绑定、DBUX-17 固定结果、DBUX-18 对象回源剩余范围未结案。回归候选 [1b0b521](https://github.com/code5m/browser-os/commit/1b0b52110ffae5fc7faf9d7774b4b90d8e3db004)；NOT_RUN。

## 2026-12-05 本轮固定分支增量交付

状态口径：`[x]` 表示指定源码子项已提交，不代表编译或真实环境验收。此前历史记录保留，以下覆盖同名子项的旧状态。所有回归夹具与真实环境检查均为 `NOT_RUN`。

- [x] DBUX-17 固定结果源码：会话内独立只读快照，最多 3 份且总序列化容量 8 MiB；保留精确结果身份、列/行/批次来源、分页及单元格详情，来源失效时不冒充可返回旧结果，不重执行 SQL；禁用/删除连接及挂起清理相关快照。[6630d13](https://github.com/code5m/browser-os/commit/6630d1396f7b00f973b7087f21394c0a06fae150)、[6cea926](https://github.com/code5m/browser-os/commit/6cea926f4d5deea04314d438eee651e28bcfb150)。
- [x] DBUX-18 对象回源源码：核对连接、表对象、文档 ID 与当前 schema，明确定位树节点，展开对应分组，恢复搜索和焦点；无可验证的唯一对象时提示而不猜测。[6630d13](https://github.com/code5m/browser-os/commit/6630d1396f7b00f973b7087f21394c0a06fae150)、[6cea926](https://github.com/code5m/browser-os/commit/6cea926f4d5deea04314d438eee651e28bcfb150)。
- [ ] DBUX-15 类型化 SQL 参数绑定须经过原生数据库驱动与原始 SQL 契约，未实现；不使用字符串插值冒充绑定。DBUX-17/18 真实数据库、内存、重挂载、焦点及跨平台验收 NOT_RUN。

## 2026-12-05 16:40 北京 · 固定结果已可切换，并排比较仍待评审（dot）

- [ ] **DBUX-17 补项 · P2 · 布局 / 交互 · 重要性中 · 难度中：同时看两份固定结果，不必背下上一页内容。** [IDEA 查询结果对比](https://www.jetbrains.com/help/idea/viewing-query-results.html#compare-two-result-sets)支持从当前结果选另一份放入差异视图。BrowserOS 已提交固定结果，不重复实现；[当前面板](https://github.com/code5m/browser-os/blob/7a9755e31fe3acb9012aeb0e5d6d837df5e4a527/src/capabilities/database/ui/PinnedResultPanel.vue#L7-L19)只选中一个快照，切换即清分页和单格详情，[布局](https://github.com/code5m/browser-os/blob/7a9755e31fe3acb9012aeb0e5d6d837df5e4a527/src/capabilities/database/ui/PinnedResultPanel.vue#L22-L33)同一时刻只显示一张网格。两份快照能保留不等于已经可以并排对照。首期建议只加只读并排，不直接仿制 IDEA 的自动配对或容差算法。未批准，安装版 NOT_RUN。
  - **验收：** 固定 A/B 两份已取回的合成结果，显式选作左／右；各自标注连接、捕获时间、列与截断，不以原始行序号冒充同一业务记录。宽屏并排，窄窗可切 A/B 且各自分页位置不丢；调换左右不重跑 SQL。关闭一侧或来源失效时明确提示，图形和读屏能分清两侧，键盘退出回比较入口。不新增取数、保存、数据写入或持久化，沿用 3 份／8 MiB 会话限制，不重复复制快照；执行与独立复核待定。

## 2026-12-05 · 新增 TODO 审查后的源码交付（用户批准继续全部实施）

执行人：ChatGPT；独立复核待安排。固定分支 `ci/browseros-v2-final-20261127`。已提交子项勾选并冻结范围，不再重复开发；未完成能力、编译、自动化、实际 Windows/Linux/macOS、GUI 与安装版验收保留未勾选，均 NOT_RUN。以下增量覆盖先前文档中的同名子项旧状态。

- [x] DBUX-17 补项（P2 / 中 / 中）：用户批准只读并排对照；引用现有固定快照身份，不再复制/重新查询，不新增持久化。支持选左右、交换、各自分页、列与截断信息、原始单格详情、窄窗切 A/B、移除一侧明确缺失而非自动替换，Esc 退出回比较入口；不以行号冒充业务键、不做自动差异或容差。复用原 3 份 / 8 MiB 快照预算和单侧分页预算。[4b693a4](https://github.com/code5m/browser-os/commit/4b693a4ad947633c62571de7ed2e92ce3970f99b)、[f938bfc](https://github.com/code5m/browser-os/commit/f938bfc586c5bd712ec65d203abfd1e8ceccdc42)。
- [ ] DBUX-17 补项真实 GUI、宽窄窗口、读屏、键盘、内存、跨平台验收 NOT_RUN；新增 `tests/check-database-idea-dock.mjs` 对准确快照身份/移除/重复选择的合成断言，未运行。旧固定快照功能不重复实施。

## 2026-12-05 18:10 北京 · 对象回源的原按钮消失时也要能找回焦点（dot）

- [ ] **DBUX-18 补验收 · P1 建议 · 交互 / 无障碍 · 重要性中 · 难度低。** [IDEA Database 工具窗](https://www.jetbrains.com/help/idea/database-tool-window.html)及 [DBX 对象树](https://dbxio.com/en/docs/schema-browser)用于参照对象层级和键盘定位，不据此推断竞品的返回焦点。BrowserOS 已有树定位和恢复搜索；[触发按钮](https://github.com/code5m/browser-os/blob/37a8a076238910366f667c9285f8ddbd64e9255a/src/capabilities/database/ui/DatabaseWorkspace.vue#L57-L67)只存在于 Query 的表数据区域，[退出定位](https://github.com/code5m/browser-os/blob/37a8a076238910366f667c9285f8ddbd64e9255a/src/capabilities/database/ui/DatabasePanel.vue#L401-L406)仅在原节点还连着时回焦。定位后留在同一文档触发 Schema 切换，再点击[返回按钮](https://github.com/code5m/browser-os/blob/37a8a076238910366f667c9285f8ddbd64e9255a/src/capabilities/database/ui/DatabasePanel.vue#L553)，源码上无稳定的备用焦点，实际落点未验证。
  - **验收（NOT_RUN）：** 两个合成连接含同名表；在正确连接的 Query 数据页定位，离开时先测原按钮还可见，再用键盘切到同文档 Schema 后执行返回。两条路径均恢复原搜索；原按钮消失时焦点交给当前可见的稳定工作区控件，不落回页面根、不误切连接、草稿、选择或执行 SQL。若已换文档／连接，不把焦点交给旧页；名称不唯一仍按当前规则明确拒绝猜测。看键盘和读屏实际焦点，不以源码候选关闭。执行／独立复核待定。

## 2026-12-05 · 后续源码整改及状态对账

固定分支 `ci/browseros-v2-final-20261127`。执行：ChatGPT；独立审核待安排。以下 `[x]` 仅标记已经提交的明确源码子项，不是 CODE_PASS。所有编译、自动化、原生、跨平台、安装及实际 GUI/读屏验收 NOT_RUN。历史记录保留，下面覆盖同名源码子项旧状态。

- [x] DBUX-18（P1 / 低 / 中）对象回源焦点：恢复搜索后再次核对连接和查询文档，原按钮仍可见且可用时优先返回；否则按当前工作区选中页签、精确查询页签和工作台容器寻找焦点，不切换连接、不执行 SQL；新定位、设置弹出或页签已变更时放弃回焦。[8d1aa06](https://github.com/code5m/browser-os/commit/8d1aa065e2021f71ce44d3c09c7f018b602cd236)。
- [ ] DBUX-18 Query/Schema 切换、焦点与实际读屏、跨平台验收 NOT_RUN。

## 2026-12-05 · DBUX-15 只读参数化控制台源码交付

固定分支 `ci/browseros-v2-final-20261127`；执行 ChatGPT；独立复核待安排。本段覆盖 DBUX-15 旧源码状态，不表示编译/真实数据库/安装版验收通过。

- [x] DBUX-15（P1 / 高 / 高）原生绑定源码：既有 `db_studio_call` 增 `execute_bound`，用户明确确认后只允许空闲会话的单条只读语句；沿用原始 SQL 分类、生产/权限门禁、原生连接 owner、只读事务和取消/超时/结果上限，内部事务回滚确认后返回结果。SQLite `params_from_iter`（匿名 `?` + 原生只读/数量检查）；MySQL 原生 prepare/exec_iter（`?`）；PostgreSQL 原生 prepare/query_raw（`$1...`，依据实际推断类型验证基础标量/NULL）。支持 1–64 项文本、i64、有限浮点、布尔和 NULL，参数总量 64 KiB、文本单项 16 KiB；i64 保留精确十进制，SQLite/MySQL 布尔按整数，PG 不支持类型拒绝，不插值、不允许参数模式写入，不扩展原生命令权限，不把结果中的值冒充脱敏。源码 [da35440](https://github.com/code5m/browser-os/commit/da3544006d14f3cc8a51a3a22c01f1101efaf1b7)。
- [x] DBUX-15 前端审阅：当前/选中语句的「带参数运行」显示准确数据源和模板，手工增减类型和值，驱动最终核对数量，明确确认后发独立参数 DTO；编辑器、文档、数据源、事务或工作区页变化清除未发送参数，提交/取消清除输入，历史仅保留模板与参数模板标识，不保存值；旧原生版本不回退到字符串拼接。错误仅显示稳定参数校验码或脱敏提示。源码 [f4cbfc7](https://github.com/code5m/browser-os/commit/f4cbfc76b5641e214b19d8a8fb9468a86c83b216)。
- [ ] DBUX-15 编译、SQLite/MySQL/PostgreSQL 隔离实际库、参数数量与类型、取消/超时/事务、键鼠、历史重开/导出、原生跨平台验收均 NOT_RUN。新增 Rust 与前端合成测试候选未运行；不宣称命名参数、复杂类型或跨平台真实连接已支持。原生连接适配器当前仍保留 Linux 限制。其他旧 P0/P1 功能缺口及 PERF/OS 验收仍保留。

## 2026-12-05 · IDEA / DBX DataGrid 统一交互源码提交

用户明确要求数据库对齐 IDEA DataGrid / DBX 并提交固定分支。源码提交 [ad22a14](https://github.com/code5m/browser-os/commit/ad22a1481e63d1478eee13548f98afc7e31a1d7e)。以下仅标记本次已交付的源码子项，不覆盖此前原生/真实验收任务，不宣称与竞品全部等价。

- [x] DBUX-04/05（P1）统一查询结果和表数据的紧凑网格、行高/隔行色、选中/NULL 样式；折叠导出设置，保留真实行列范围与既有导出保护；数据库端筛选和本地结果筛选明确区分。
- [x] DBUX-06/16（P1）复用 GridColumnResize 与原列布局：拖动后提交宽度、左右键微调、双击/Enter 按最多 64 条已读取样本适配，72–480 px 边界；保留原字段索引和冻结列偏移。
- [x] DBUX-08/16（P1）复用 GridPager：首/末/前/后页、当前已读范围、每页 25/50/100 行、宽表渲染预算；表数据保留独立服务端批次，末页不冒充全表末尾。
- [x] DBUX-04/07（P1）表头当前页全选及半选、按当前批次原始行 ID 标记/恢复批量删除草稿、预先校验完整变更预算；单击聚焦、双击/F2 打开值编辑器或只读详情、Ctrl+Alt+Z 撤销当前原始单元格草稿。原生 DML 预览、事务确认、只读和权限门禁不变；不直接提交数据。
- [ ] DBUX-08/16 后续验收：真实数据库/编译/自动化/GUI/跨平台全部 NOT_RUN；新增合成断言尚未运行。单元格完整右键菜单、矩形范围选区、真正虚拟滚动、其他高级视觉一致性仍未完成，避免重复实现已提交子项。

执行人：ChatGPT；独立复核待安排。仅修改前端组件、纯模型和回归夹具，不变更原生 IPC 或 WebView 层级，不执行编译、测试、安装或部署。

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

## 2026-12-05 21:40 北京 · 单元格菜单退出后的 Tab 顺序（dot）

- [ ] **DBUX-03 补验收 · P1 建议 · 键盘交互 / 无障碍 · 重要性中 · 难度低。** 最新[数据库 TODO](#独立实机验收清单全部-not_run隔离测试库)已覆盖菜单与 Esc；本项只区分退出后的下一站，不重做矩形选区、菜单或键位映射。[IDEA Cells](https://www.jetbrains.com/help/idea/cells.html)与 [DBX Data Grid](https://dbxio.com/en/docs/data-grid)用于核对网格操作入口，不推断竞品的 Tab 行为。[WAI 菜单键盘规范](https://www.w3.org/WAI/ARIA/apg/patterns/menubar/#keyboard-interaction)区分 Tab / Shift+Tab 离开菜单与 Esc 回到触发对象。BrowserOS [共用菜单](https://github.com/code5m/browser-os/blob/fa8c63325b6a271a7251e7d9851ad12e1673aaab/src/capabilities/database/ui/GridCellMenu.vue#L14-L24)对三者执行同一个关闭并回焦动作；[网格回焦](https://github.com/code5m/browser-os/blob/fa8c63325b6a271a7251e7d9851ad12e1673aaab/src/capabilities/database/ui/useGridSurface.ts)在原格不再挂载时回到同一网格容器。源码上，Tab 的正向和逆向离开没有得到区分。
  - **验收（NOT_RUN）：** 在查询结果和可写表各以 Shift+F10 打开同一矩形选区内的单元格菜单，验证方向键只在菜单内移动；Esc 关闭并回到原格，Tab 或 Shift+Tab 一次关闭并按正常页面顺序前进或后退到可见控件，不落到 body，也不顺便执行菜单项。另测滚动导致原行卸载、切换查询页、只读结果和窄窗；只在同一活动网格回焦，不抢走外部控件焦点，不改变选区、草稿和事务。执行／独立复核待定。

## 2026-12-05 23:10 北京 · 矩形选区不等于工具栏复制／导出范围（dot）

- [ ] **DBUX-05 补验收 · P1 建议 · 交互 / UI · 重要性高 · 难度低。** [IDEA Export](https://www.jetbrains.com/help/idea/export-data.html)把选中数据和整份数据作为不同入口，[DBX Data Grid](https://dbxio.com/en/docs/data-grid)用于对照行选择和网格操作；未实测竞品矩形导出。BrowserOS [矩形复制](https://github.com/code5m/browser-os/blob/9d4090251358153550b3fdaf6734b14c700fc1f2/src/capabilities/database/ui/DatabaseOutput.vue#L279-L302)读取当前矩形及真实列，已有范围校验和快捷键；[顶部导出工具栏](https://github.com/code5m/browser-os/blob/9d4090251358153550b3fdaf6734b14c700fc1f2/src/capabilities/database/ui/DatabaseOutput.vue#L360-L364)另用当前页、勾选行或已读匹配结果，列可包含隐藏列。顶部有范围文字，但按钮只写「复制／导出」，没有说明不会跟随当前可见矩形。这里补按下前的范围确认，不是重做复制，也不自动改变现有导出范围。
  - **验收（NOT_RUN）：** 在隔离读库用 51 行、至少三列，拖出 2×2 矩形，另勾选一行，隐藏一列后明确打开「含隐藏列」。分别操作 Ctrl/Cmd+C、顶部复制和顶部导出，并用键盘及读屏在执行前识别每个动作的行数、列数、隐藏列和范围名称。矩形只得四格；顶部动作匹配其明确设置，不因矩形的存在静默扩张或缩小范围。对 JSON 实际读回行列，区分「已请求下载」和文件已保存；不重新查询、不写库，保持二进制与 NULL 防护。执行／独立复核待定。
