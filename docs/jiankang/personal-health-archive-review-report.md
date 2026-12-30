# 健康时空（个人健康档案管理）设计文档 T-9 双专家终审与整改报告

| 项 | 内容 |
|---|---|
| 版本/状态 | v1.0 / **设计稿·未实施**（T-9 产出） |
| 审定日期 | 2026-12-30 |
| 审定对象 | T-1~T-8 共 8 份产物：[design.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-design.md)（T-1）、[frontend-ia.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-frontend-ia.md)（T-2）、[data-model.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-data-model.md)（T-3）、[api-contract.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-api-contract.md)（T-4）、[admin-rbac.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-admin-rbac.md)（T-5）、[compliance.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-compliance.md)（T-6）、[test-acceptance.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-test-acceptance.md)（T-7）、[roadmap.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-roadmap.md)（T-8） |
| 对照基线 | [tasks.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-tasks.md) v0.2（DoD）、[decisions.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-decisions.md) v0.4（D-01~D-12 默认假设）、[review-v0.1.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-review-v0.1.md)（v0.1 审定记录） |
| 审定方式 | 按 `zhaoren-tech-review` 双代理并行（general-purpose，只读）：代理 A 事实核验 20 条（数字/引用/跨文一致/决策冲突/边界/凭据）；代理 B 完整性与偏离审查 18 条（DoD/割裂/遗漏/误导/凭据扫描） |
| 处置口径 | 2/2 双确认 → 立项整改并改文档；1/1 可核验/低成本 → 主对话裁决纳入或登记不修；无法核验 → 登记并注明证据缺口 |
| 阶段边界 | 仅 docs 改动；**零代码/零配置/零集合/零部署/零提审**；不含用户自有未跟踪资产与工作区既有 `project.private.config.json` 改动 |
| 输出 | 本报告；与 `review-v0.1.md` 分文件；T-10 决策包见 [decision-brief.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-decision-brief.md) |

## 1. 总体结论

- 8 份产物主链（需求→接入→数据模型→接口→后台→合规→测试→分期）自洽度较高：39 页/22 云函数目录/35 action/34 视图/39 集合等实测数字、D-01~D-12 默认假设标注、状态机/错误码/枚举跨文一致，代理 A 18/20 项核实属实。
- 代理 A 命中「不符」8 条、无法核验 1 条（另有 1 组属事实修正）；代理 B 命中高 3 条、中 8 条、低 7 条。两者交叉确认 **4 组 2/2 问题（Q-01~Q-04）** 与 **1 组配置口径问题（Q-07）**，已全部整改。
- 1/1 问题 14 项经主对话逐项核验：11 项已低成本整改（Q-05/Q-06/Q-08~Q-11/Q-13~Q-16/Q-17~Q-20 合并计），3 项登记不修（Q-21/Q-22/Q-23），1 项无法核验登记（Q-24）。无未回应项。
- 整改后未发现新增偏离；`docs/jiankang/` 已无演示口令/验证码明文（仅保留「由用户提供/不写入仓库」表述）。

## 2. 问题表（含判定列）

| 编号 | 判定来源 | 问题 | 证据（文件:行号） | 代理 A 判定 | 代理 B 判定 | 结论 | 处置 |
|---|---|---|---|---|---|---|---|
| Q-01 | A#8 / B#1 | 设计文档写入原型演示验证码/口令 `123456` 与演示账号 `operator`，违反 tasks §4 凭据纪律 | design.md:215,285,287；tasks.md:78 | 不符 | 高 | **2/2 立项** | 已删具体值，改为「由用户提供/不写入仓库」；全目录复扫无明文 |
| Q-02 | A#15 / B#2 | 草稿资料无 action 可到 `archived`：`task_manual`/知安保存产出 `draft`，`review_archive` 仅允许 `pending_review→archived` | api-contract.md:94,106,165 vs 95,97 | 不符 | 高 | **2/2 立项** | 已改：`review_archive` 接受 `pending_review` 或 `draft`→`archived`；§6.2 草稿流转同步；T-7 #5 补断言 |
| Q-03 | A#9 / B#3 | 分期编号冲突：D-09 台账为 P0~P2 三期，roadmap/design §9.1 为 P0~P3 四期；导出/注销在 T-4/T-6 标 P2、roadmap 列 P3 | decisions.md:37,53；design.md:502；api-contract.md:109,255；compliance.md:59,60；roadmap.md:59,60 | 不符 | 高 | **2/2 立项** | 统一为四期 P0~P3：回写 decisions D-09、design D-09；api-contract/compliance/data-model 导出口径统一改 P3 |
| Q-04 | A#16 / B#18 | 正式名「健康时空」已在 A-04 拍板，design 仍 5 处称「健康簿」（立项表述/角色/流程/分期/D-03） | decisions.md:20；design.md:21,75,298,496,516；frontend-ia.md:15 | 不符 | 低 | **2/2 立项** | 5 处统一改「健康时空」；原型 UI 原文「欢迎使用健康簿」保留并标注「原型原文」 |
| Q-07 | A#11 / B#6 | `health_config` 键集不一致：T-3 缺 `daily_chat_limit`/`daily_photo_limit` 与分项保留期/同意版本源，T-4 缺 `export_expire_days` 等 | data-model.md:141,195-202；api-contract.md:81,208；test-acceptance.md:91 | 不符 | 中 | **2/2 立项** | 两文 `health_config` 键集对齐：补限次、分项保留期、`consent_current_version`、`export_expire_days` |
| Q-05 | A#12 | 18+ 门禁死锁：`profile_save` 被列为 `AGE_RESTRICTED` 校验项，但它本身是写 `age_verified` 的入口 | api-contract.md:64,82,221；compliance.md:36 | 不符 | — | 1/1 核验属实 | 已改：新增首登唯一豁免入口 `profile_save(age_confirm=true)`，其余写操作仍硬校验；T-4/T-6 同步 |
| Q-06 | A#13 | `ticket_create` 18+ 校验点矛盾：T-6 同句既列 18+ 校验点又注「不强制建档」 | compliance.md:37 vs api-contract.md:64,107 | 不符 | — | 1/1 核验属实 | 已改：反馈仅需登录，不强制建档、不校验 18+；18+ 校验点去除 `ticket_create` |
| Q-08 | A#10 | decisions 更新记录称 D-10 数字写入两文，但 roadmap 无这些数字 | decisions.md:54；roadmap.md:86,108,128 | 不符 | — | 1/1 核验属实 | roadmap §5 补 D-10 默认数值；decisions v0.3 记录修订、D-10 补默认数值来源 |
| Q-09 | A#14 | T-5 白名单字段 `last_active_at`、`replied_at` 在 T-3 字段字典缺失 | admin-rbac.md:24,71,73 vs data-model.md:39-51,138 | 不符 | — | 1/1 核验属实 | 已在 `health_profile` 补 `last_active_at`、`health_ticket` 补 `replied_at` |
| Q-10 | A#19 | 审计事件 `target_type` 写 `admin_account`，实测集合名 `admin_accounts` | admin-rbac.md:93-94 vs init-db/index.js:16 | 不符 | — | 1/1 核验属实 | 事件字典 3 处统一 `admin_accounts` |
| Q-11 | B#5 | C 端关键操作（归档/删除/撤回/紧急风险）要求留痕，但 `health_audit_log` 仅后台写、无 openid/主体、事件字典仅后台事件 | data-model.md:31,139；api-contract.md:73；design.md:333,614；compliance.md:20；admin-rbac.md:84-97 | — | 中 | 1/1 核验属实 | 审计表补 `actor_type`/`openid`，写入方增 `health-action`/`health-worker`；T-5 §6 增 C 端/系统事件 13~16 |
| Q-12 | B#4 | 冻结用户无 C 端生效规则：鉴权链未校验 `status=frozen` | data-model.md:50；api-contract.md:43-59,61-67；admin-rbac.md:52 | — | 中 | 1/1 核验属实 | T-4 §3.3/§9 与 T-7 §3 补：`frozen` 时 C 端一律 `FORBIDDEN` |
| Q-13 | B#7 | 幂等键 `client_request_id` 声明存业务记录/幂等表，但各业务集合未定义该字段 | api-contract.md:71,73,254；data-model.md:66-85,112-125,138 | — | 中 | 1/1 核验属实 | T-3 补 `client_request_id` 到 profile/consent/document/metric/ticket（任务表沿用 `idempotency_key`） |
| Q-14 | B#8 | 「可回看历史版本」无存储模型，仅有 `version`/`source_version` 数字 | design.md:332,615；data-model.md:76-78 | — | 中 | 1/1 核验属实 | T-3 `health_document` 补 `versions[]` 快照（U-06：P0 仅展示版本号，P1 只读开放） |
| Q-15 | B#9 | 角色职责冲突：design §2 顾遥=工单处理、陈悦=用户运营可冻结；§3.3.5/T-5 为技术运营/内容审核且禁内容审核冻结 | design.md:77-79,275-276；admin-rbac.md:36-39,52 | — | 中 | 1/1 核验属实 | design §2 按 T-5 §4 矩阵对齐；登记原型 A699「陈悦冻结」冲突，正式以实现矩阵为准 |
| Q-16 | B#11 | `health-admin` 11 组 action 无页面/验收映射；`config_update`、`admin_list` 在 T-5 §11 无验收步骤 | api-contract.md:128-140；admin-rbac.md:136-150 | — | 中 | 1/1 核验属实 | T-4 §5 补页面/验收映射注；T-5 §11 增 #12 配置、#13 员工列表验收 |
| Q-17 | B#14 | `document_list` 出参口径留「archived + draft?」问号未入台账 | api-contract.md:87,249-258 | — | 低 | 1/1 核验属实 | 已裁定直接改：时间线仅 `archived`；`pending_review`/`draft` 经 `task_list`/`review_get` 获取 |
| Q-18 | B#16 | T-6 §7 供应商、§8 类目资质在 §10「要求→实现/验收」映射缺行 | compliance.md:87-113 vs 131-144 | — | 低 | 1/1 核验属实 | §10 增 2 行（供应商→L-03/G3；类目资质→L-04~L-07/G2） |
| Q-19 | B#13 | T-3 缺「与现有 39 集合/索引无冲突」核对结论；§6 安全规则未逐条标验收用例编号 | data-model.md:13,179-189,232-240 | — | 低 | 1/1 核验属实 | §1 补冲突核验结论（无 `health_*` 前缀）；§6 补验收映射（#3/#12/#7） |
| Q-20 | B#15 | P1 含 zhian 页但知安真实链路/#8/#9 验收归 P2，P1 出口口径有缺口 | roadmap.md:16,17,50；test-acceptance.md:42-43 | — | 低 | 1/1 核验属实 | roadmap P1 注明知安页仅模板/受控入口、#8/#9 验收获 P2 不阻断 P1 出口 |
| Q-21 | B#10 | T-1 要求已确认模板无【待产品确认】悬空，病历/体检仍标待产品确认 | tasks.md:40；data-model.md:92-93；design.md:603-604,575 | — | 中 | 1/1 登记不修 | 已由 design §12.1 U-01 默认假设 + 责任方（产品/用户）+ T-10 落点承接，符合 T-1 DoD 第二条；保留登记 |
| Q-22 | B#17 | T-7 14 条自标「概要，实施时细化到用例 ID」，如 #10 合并 6 场景于一步 | tasks.md:46；test-acceptance.md:33,44 | — | 低 | 1/1 登记不修 | 步骤/预期/验证通道/谁验齐备，满足 T-7 DoD；用例 ID 在实施阶段按 §3 契约用例清单展开（设计阶段不虚构 ID） |
| Q-23 | B#12 | 工作区 `project.private.config.json` 有未提交改动（libVersion 3.17.2→3.18.2），被指与「零配置」边界不符 | git diff；tasks.md:73 | — | 中 | 1/1 归因更正 | 非本轮产物、非任何设计文档改动所生（工作区既有用户本地改动）；不修改、不纳入 docs 提交，登记待用户自行确认 |
| Q-24 | A#20 | 原型站点逐页实测与「`requiredPrivateInfos` 仅限定位类 8 项」无法在本环境复核 | design.md:12,563；frontend-ia.md:84 | 无法核验 | — | 1/1 无法核验 | 沿用 v0.1 A-17 登记：需联网/后台配置复核，用户提供原型访问条件后另抽验 |

## 3. 整改变更清单（本轮 docs 改动）

| 文件 | 改动摘要 | 对应问题 |
|---|---|---|
| design.md | 删演示口令/验证码/账号明文；命名统一健康时空（保留原型原文标注）；§2 角色对齐 T-5；D-09 改四期；审计表字段同步 | Q-01/03/04/11/15 |
| api-contract.md | 年龄首登豁免 `profile_save(age_confirm=true)`；冻结用户 `FORBIDDEN`；`review_archive` 接受 `draft`；`document_list` 口径裁定；配置键集补齐；P2→P3；§5 验收映射注 | Q-02/03/05/07/12/16/17 |
| data-model.md | 补 `last_active_at`/`replied_at`/`client_request_id`/`versions[]`/`actor_type`/`openid`；`health_config` 键集补齐；冲突核验结论；安全规则验收映射；审计写入方扩 C 端；P3 口径 | Q-07/09/11/13/14/19 |
| admin-rbac.md | `target_type` 统一 `admin_accounts`；增 C 端/系统审计事件 13~16；§11 增 #12/#13 验收 | Q-10/11/16 |
| compliance.md | 18+ 首登豁免口径；`ticket_create` 脱离 18+ 校验点；导出/注销统一 P3；§10 增供应商/类目资质映射 | Q-03/05/06/18 |
| roadmap.md | P1 知安页范围与 #8/#9 验收归属；§5 补 D-10 默认数值；P0-5/RM-5 标已执行 | Q-03/08/20 |
| test-acceptance.md | #5 补 draft 归档断言；§3 鉴权补冻结用户拒绝 | Q-02/12 |
| frontend-ia.md | §8 注同步旧数字已订正 | Q-03/04 |
| decisions.md | A-08 执行授权；D-09 统一四期；D-10 补默认数值来源；D-03 命名；更新记录 v0.3 修订 + v0.4 | Q-03/04/08 |
| 评审记录行 | 8 份文档头部「评审记录」指向本报告 | — |

## 4. 验证者修正

| # | 初判 | 修正后口径 | 依据 |
|---|---|---|---|
| V-01 | 代理 A#8 将「样例手机号 13800000826」也列为凭据明文入档 | 按凭据定义与 B#1 复核：示例手机号/姓名属原型样例数据，**不计凭据**；仅演示验证码/口令 `123456` 与演示账号 `operator` 属须移除的凭据 | tasks.md:78；B#1 凭据扫描结论 |
| V-02 | 代理 B#12 将 `project.private.config.json` 改动归因于本设计批次「与零配置边界不符」 | 该文件为工作区既有用户本地改动（libVersion 3.17.2→3.18.2），非本轮/历次设计文档产物；按 core §4 一律不改，仅登记 | git diff 仅该文件；本轮 zero 配置写入 |
| V-03 | 代理 A#9/B#3 指出分期编号冲突，但未定以哪一套为准 | 裁定以 roadmap/design §9.1 四期 P0~P3 为准，回写 decisions D-09（保留 P0 方案与合规前置），不把 roadmap 压回三期 | roadmap §1、design §9.1 与 tasks T-8 依赖一致 |
| V-04 | 代理 A#19 认为 `target_type=admin_account` 是集合名错误 | 核对实测集合确为 `admin_accounts`（init-db/index.js:16），事件字典其他行均用集合名，故按一致口径统一为 `admin_accounts` | init-db/index.js:16；admin-rbac.md §6 |
| V-05 | 代理 A#14 指出白名单字段无数据源，但未核 T-3 字典 | 逐项核对 T-3 §3.1/§3.7 确无 `last_active_at`/`replied_at`，补字段而非删白名单（后台列表与工单展示需要） | data-model.md §3.1/§3.7 |

## 5. 1/1 登记与裁决汇总

- **纳入整改（11）**：Q-05、Q-06、Q-08、Q-09、Q-10、Q-11、Q-12、Q-13、Q-14、Q-15、Q-16、Q-17、Q-18、Q-19、Q-20（合并计数见 §2）。
- **登记不修（3）**：Q-21（U-01 台账已承接，符合 DoD）、Q-22（满足 T-7 DoD，用例 ID 实施阶段展开）、Q-23（工作区既有用户改动，非本轮、不触碰）。
- **无法核验登记（1）**：Q-24（沿用 review-v0.1 A-17，待用户提供原型可访问条件后复核）。

## 6. 待外部输入（不阻塞 T-10 决策）

- D-04 供应商（DPA/不训练/留存/境内/报价）→ L-01~L-10 见 compliance §12；
- D-07 保留期限（30 天默认、工单 180 天、审计 ≥180 天、照片 24h 等）；
- D-12 注销期限与流程（默认 18+ 硬拒绝、P3 实现）；
- 法务/产品确认：U-01 病历/体检最小字段集、U-03 血糖场景、U-13 概览口径、RBAC 角色映射。

## 7. 门禁与验证结果

- `node scripts/check-doc-links.js`：EXIT=0（38 个 live 文档 / 124 条链接全部可达）。
- `npm run verify:offline`：EXIT=0（A/B EQUIVALENT 475 = 237 explicit + 238 auto；118 known-evolution；仅 docs 改动，无门禁回归）。
- `npm run verify:attest`：提交后复跑刷新（exitCode=0，HEAD 与本轮 docs 提交一致）。
- 提交范围：仅 `docs/**` 显式路径；未含 `project.private.config.json`、`docs/CMS/**` 用户资产与 `健康簿 · 运营后台原型.html`。
