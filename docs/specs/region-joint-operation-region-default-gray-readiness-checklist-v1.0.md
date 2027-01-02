# region_default 扩灰度准入清单 / dry-run 前检查清单 v1.0

| 项目 | 内容 |
|---|---|
| 版本/状态 | v1.9 / 2027-01-02 / **待触发（未开启）**——已按用户指令完成内部测试扩灰度并**按清零待办 v1.2 清零**：`config_set` version 9→10 移除 `region_default`、恢复仅 `REGION_TEST_A/B`、`dry_run=false`（normalized 与 v6 等价），手动 run `regions_processed=2`/`alerts=0`/`errors=0`；三条 `is_test:true` mock 夹具与 mock 报告 `rt_rec_4a9fa45ff27f6a5bde4799b8` 已删除回读残留 0；真实 A1/A3/B3/B4 门禁仍未关闭，文档模拟件仍待提审前替换（[清零待办 v1.3](file:///c:/zhaoren/docs/specs/region-joint-operation-pre-submission-cleanup-todo-v1.0.md)） |
| 背景 | 当前 `region-timer` 灰度=`REGION_TEST_A`+`REGION_TEST_B`（最终配置 version 6，2027-01-02 dry-run 预演后恢复；预演前 version 2），`region_default` 仍关闭；自动触发心跳与四任务+补演练均已通过（见 [TP-8 演练通报 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-tp8-drill-notice-v1.0.md)） |
| 评估结论 | **当前无必要扩展到 `region_default`**：云端 `region_org_binding` 仅有 A/B 夹具绑定，`region_default` 无绑定合作方，开启后四任务均空跑；A2/B5/B6/B7 默认参数/安全策略已由用户确认，但 G0-3 DPA 未签、G0-2/G0-4 书面意见未回收、无真实合规合作方/已审资质/绑定（B3/B4），导出默认关闭。待剩余门禁满足后再由用户明确指示扩灰度 |
| 关联约束 | 模拟支付口径不变（用户 2027-01-02「目前只能采取模拟支付」）；`region_default` 存量数据：demand 6023（回填后）/ order_main 282 等，参见 [TP-4 批次报告](file:///c:/zhaoren/docs/specs/region-joint-operation-tp4-backfill-report-v1.0.md) |

---

## 一、准入门禁 Checklist（全部 ☑ 才可扩灰度）

### A. 合规与业务参数

| # | 准入项 | 关闭凭证 | 责任 | 状态 |
|---|---|---|---|---|
| A1 | G0-3 用户告知同意与 DPA 签署（涉及合作方数据/导出时必过；签署前导出保持 `export_allowed=false`） | 隐私改版稿 + 签署版 DPA | 用户→法务 | △（2027-01-02 内部测试模拟资料：[mock 隐私稿+模拟 DPA](file:///c:/zhaoren/docs/specs/test-fixtures/mock-privacy-dpa-signed-v1.0-test.md)；不构成真实签署、真实门禁未关闭；提审前清零并替换真实材料；export 维持 false） |
| A2 | G0-6 业务默认参数确认：SLA 阈值（默认首响 2h/受理 24h/升级 48h/结单 72h）、配额告警阈值（饱和度 90%、卡单 2h、日导出量 200）、保留期等 | 模板升「已确认」 | 用户+财务+运营 | ☑（2027-01-02 用户拍板确认默认值：SLA 2/24/48/72h+penalty 5；quota 90%/卡单 30min/日导出 200；cleanup/日志保留 30d/批次 200；reconcile 1d/50；remind 30d；[G0-6 草稿 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-g0-default-params-draft-v1.0.md) 非占位项已登记；财务/运营后补如有调整走变更，占位项随 G0-2） |
| A3 | G0-2/G0-4 书面意见回收并关闭台账（若触及真实支付/发票/分账，保持 TP-9 暂缓） | 台账 §4 已关闭 | 用户→AI | △（2027-01-02 内部测试模拟资料：[mock 律所/财税/支付意见](file:///c:/zhaoren/docs/specs/test-fixtures/mock-legal-tax-pay-opinions-v1.0-test.md)；不构成真实法律/财税/支付意见、真实门禁未关闭；TP-9 真实支付仍冻结；提审前清零替换真实意见） |
| A4 | D-B（R-06 支付分账路径）仅真实支付需要；当前模拟支付口径下不阻塞本灰度，但真实支付仍冻结 | 拍板记录 | 用户 | ☐（P1 前置） |

### B. 主数据与区域配置

| # | 准入项 | 核验方式 | 状态 |
|---|---|---|---|
| B1 | `region` 文档 `region_default` 存在且 `status=active`、`is_deleted≠true` | 只读查询回读 | ☑（2027-01-02 回读 active；dry-run 加载 region_default 正常、无 region 缺失错误） |
| B2 | `region_default` 结算规则已发布且生效（`region_settlement_rule`，默认规则 v1 1000bp=全局等价已由 TP-4 建立，如调整须走发布/版本单调） | 规则回读 + 生效窗 | ☑（2027-01-02 回读 `rule_region_default_v1` active，1000bp/ORG_PLATFORM_SELF） |
| B3 | 具备经审核的合作方：`partner_org` 为 `active`、资质 `approved` 且在有效期（`partner_qualification`，无过期/临期未处理）、DPA 已签（`canViewUserData` 门控） | 合作方详情/资质回读 | △（2027-01-02 内部测试模拟资料：[mock 合作方/资质](file:///c:/zhaoren/docs/specs/test-fixtures/mock-partner-default-binding-v1.0-test.md)（`ORG_TEST_DEFAULT_MOCK`/`q_mock_default`，未入库）（2027-01-02 内部测试扩灰度时曾临时入库，已按清零待办 v1.3 删除残留 0）；真实云端仍 0 条已审资质，真实 B3 未关闭；文档待提审前移除；不伪造真实合作方） |
| B4 | `region_org_binding` 存在 `REGION_DEFAULT` 有效绑定（`status=active`、`is_deleted≠true`），明确 `capacity_quota/quota_used`（避免 0/0 或超过饱和度阈值误报） | 绑定回读 | △（2027-01-02 内部测试模拟资料：[mock 绑定](file:///c:/zhaoren/docs/specs/test-fixtures/mock-partner-default-binding-v1.0-test.md)（`BIND_TEST_DEFAULT_MOCK`，未入库）（2027-01-02 内部测试扩灰度时曾临时入库，已按清零待办 v1.3 删除残留 0）；云端真实绑定仍 0 条，真实 B4 未关闭；文档待提审前移除） |
| B5 | 数据策略（`region_data_policy`）已按业务确认；**导出保持默认关闭**，如需开启须在 G0-3 签署后按角色显式设置并记录审批链 | `data_policy_get` 回读 | ☑（2027-01-02 用户确认按默认安全档：`order_detail_level=summary`、`user_info_level=masked_only`、`complaint_visibility=own_region_masked`、`export_allowed=false`、审批链 `P_OPS→P_FINANCE`、保留期 7d；云端 `region_data_policy` 仍 0 条回退默认，显式文档待扩灰度前写入；G0-3 签署前导出保持关闭） |
| B6 | 工单 SLA 模板确认（`admin_config.ticket_sla` 默认或自定义版本）；工单存量数据是否带 `region_default` 已确认 | `ticket_sla_get` + 抽样查询 | ☑（2027-01-02 用户确认默认模板：首响 2h/受理 24h/升级 48h/结单 72h、`overdue_remind=true`、`penalty_score=5`；无 `admin_config.ticket_sla` 文档→默认生效；`region_default` 工单 0，存量 `complaint` 2 条均无 `region_id` 不纳入默认区） |
| B7 | 配额/告警阈值按 `region_default` 预期量级核对（供给绑定、导出卡单、日导出量） | 配置回读/评审 | ☑（2027-01-02 用户确认默认阈值：`reconcile.window_days=1/max_orgs=50/alert_on_diff=true`、`quota.saturation_pct=90/export_pending_max_age_min=30/export_daily_max=200`、`cleanup.export_purge_days=30/run_log_days=30/batch=200`、`remind.qualification_days=30`；默认区当前无绑定/无导出，绑定就绪后按实际量级复核） |

### C. 数据基线与 dry-run（扩灰度前必做）

| # | 准入项 | 要求 | 状态 |
|---|---|---|---|
| C1 | 明确 `region_default` 对账范围：基于北京昨日窗口 + 区域绑定合作方筛选；确认存量 282 单中哪些落在周期内、是否会产生预期差异 | 基线核对记录 | ☑（2027-01-02 只读基线：`order_main(region_default)` 原始 282/active 238/已删 44；状态分布 S4 3/S6 133/S9 20/S10 36/S2 29/S3 9/S7 4/S10.5 4；`org_id` 全为 `ORG_PLATFORM_SELF`；权属时间 2026-09-09~2026-12-26；北京昨日窗口 `2027-01-01_1d` 内订单 0、S8/S9/S10 可对账 0；绑定 0 → `orgs_total=0`/processed 0/预期差异 0；`settlement_ledger`/`settlement_statement` region_default 均 0；基线存 `C:\zhaoren-bak\p0-l9-20270102\c1-baseline.json`；绑定就绪后若需覆盖存量 `ORG_PLATFORM_SELF` 须另行评估） |
| C2 | 存量异常清单 388 条治理状态知悉（`??` 225 条疑似脏数据等），不阻塞 timer 但不得误判为新增差异 | 引用 TP-4 报告 | ☑（引用 [TP-4 报告 §五](file:///c:/zhaoren/docs/specs/region-joint-operation-tp4-backfill-report-v1.0.md#L48-L59)：388 条=重庆 50〔demand 48+order 2〕+ city=`??` 226〔demand 225+order 1；2026-10-17 单日疑似脏数据，用户确认不回填〕+ demand 失联 order 112；均不在 `region_default` 绑定对账范围，不会误判为 timer 新增差异；数据治理决策仍按 TP-4 待处置） |
| C3 | 备份当前区域配置：记录 `admin_config.region_timer` 当前 version 与配置快照 | 只读回读 + deploy-log 留痕 | ☑（2027-01-02：version 2 配置/状态/业务基线快照已存 `C:\zhaoren-bak\p0-l9-20270102\`） |
| C4 | 临时开启 `dry_run=true` 对 `region_default`（仅加入区域白名单但不写业务/告警）跑至少 1 个完整对账周期（建议覆盖一次 15 分钟自动触发 + 手工 run 核对） | dry-run 统计记录，零业务写入 | ☑（2027-01-02 空跑一轮 version 3；**mock 绑定场景复验**：临时写入三条 `is_test:true` 夹具（`fx_mock_org_default`/`q_mock_default`/`fx_mock_binding_default`），version 7 加入 `region_default`+`dry_run=true` 手动 run 一轮，`regions_processed=3`、`region_default reconcile orgs_total=1/processed=1/skipped=0`，其余任务 0、`alerts=0`/`errors=0`；随后恢复并清零） |
| C5 | 核对 dry-run 输出：`regions_processed`、各任务计数、预期对账差异/告警基线；确认 `errors=0`、无意外写库/告警 | 核对结论（差异清单/告警预期） | ☑（空跑基线：`region_default` 四任务全 0/`orgs_total=0`；**mock 绑定复验**：绑定遍历生效 `orgs_total=1/processed=1`、`diffs=0`/`queued=0`/`alerts=0`/`errors=0`、`retry_queue=[]`、`settlement_adjustment`/`export_task` 0 写入、`region_timer_reconcile` 事件仍 2 条〔无新增〕；业务集合零写入；mock 夹具已按 ID 删除残留 0） |
| C6 | dry-run 后恢复 `dry_run=false`（或保持仅 A/B 灰度），记录配置版本变化与审计 | config 回读 + 审计 P2 | ☑（发现 CloudBase update 深层合并残留 region_default，已 `$unset` 修正并修复 code `c74c6246`；恢复 version 4，部署后 `REGION_TEST_Z` 加白/移除烟测 version 5→6 验证真实移除；最终 config 与预演前 normalize 等价） |

### D. 扩灰度执行与回滚（准入通过后）

| # | 步骤 | 操作/凭证 | 状态 |
|---|---|---|---|
| D1 | 用户明确指示「扩展灰度加入 `region_default`」 | 会话签核/指令 | △ 内部测试授权（2027-01-02 用户选择「授权内部测试扩灰度并保留夹具」，明确仅用 `is_test:true` mock 夹具测试、真实门禁未关闭） |
| D2 | 管理员 `region-timer config_set` patch `{"regions":{"region_default":{"enabled":true}}}`（保留 A/B；默认任务或显式指定任务；reason 写明） | 配置 version+1 + P2 审计 `region_timer_config_set` | △ 内部测试执行：version 8→9，`gray_regions=[REGION_TEST_A,REGION_TEST_B,region_default]`、`dry_run=false`；写入并保留三条 `is_test:true` mock 夹具（`fx_mock_org_default`/`q_mock_default`/`fx_mock_binding_default`）；`region_timer_config_set` 审计 9 条 |
| D3 | 手动 run 验证首轮：`regions_processed:3`、`errors:0`、告警与 dry-run 基线一致；回读 `region_timer_state` 心跳/摘要/retry_queue | run 结果 + state 回读 | △ 内部测试通过：`regions_processed=3`、`region_default` reconcile `orgs_total=1/processed=1/skipped=0/diffs=0/queued=0/alerts=0`，expire/cleanup/quota 0，总 `alerts=0`/`errors=0`/`retry_queue=[]`；生成 mock 报告 `rt_rec_4a9fa45ff27f6a5bde4799b8`（P2、0 单/0 差异）；`settlement_adjustment`/`export_task` 0 |
| D4 | 观察至少一个 15 分钟自动触发周期：心跳刷新、无重复报告/告警、幂等跳过正常 | heartbeat 时间戳 + 报告/事件核对 | △ 内部测试通过：自动触发 `heartbeat_at=1798867812927`（2027-01-02T05:30:12.927Z，05:30 窗口 +12.9s）；`last_status=ok`、`regions_processed=3`、`alerts=0`/`errors=0`/`retries 0`/`retry_queue=[]`；mock 对账报告仍 1 条（幂等跳过）、`reconcile_events=3`、`region_timer_*` 事件 12 条（均配置/既有+1 条 mock 报告，无重复告警）；06:00:14.045Z 再次自动触发仍 `ok`/3 区域/0 告警/0 错误、mock 报告仍 1 条（幂等持续正常） |
| D5 | 记录 deploy-log 配置变更行 + CHANGELOG + 必要时通报干系人 | 文档提交/推送三方一致 | ☑ 本批 deploy-log/CHANGELOG 五十三/roadmap Step 11/审计清单 v1.11/清零待办 v1.2 回写并推送 |
| D6 | 回滚预案（任一异常）：`config_set` patch `{"regions":{"region_default":null}}` 或总停用 `{"enabled":false}`；核查演练/告警事件与状态（code `c74c6246` 修复后 regions null 移除真实生效，已用 `REGION_TEST_Z` 云上验证） | 执行记录 | ☑ 内部测试清零完成（2027-01-02 06:18 UTC）：`config_set` version 9→10 恢复仅 `REGION_TEST_A/B`、`dry_run=false`、normalized 与 v6 等价；手动 run `regions_processed=2`/`alerts=0`/`errors=0`；按 ID 删除三条夹具及 mock 报告 `rt_rec_4a9fa45ff27f6a5bde4799b8` 并回读残留 0；证据 `cleanup-before.json`/`cleanup-delete-actions.json`/`cleanup-final.json` |

---

## 二、当前现状快照（2027-01-02，只读核验）

- 配置：`admin_config.region_timer` version 2，`enabled:true`，四任务默认全开；`regions:{REGION_TEST_A:{enabled:true},REGION_TEST_B:{enabled:true}}`；`REGION_DEFAULT` 未启用。
- 绑定：`region_org_binding` 仅 `ORG_TEST_1`（A 区）与 `ORG_TEST_2`（B 区），`region_default` 无绑定。
- 数据：`partner_qualification` 0 条、`export_task` 0 条；`platform_event` 仅 2 条 `region_timer_config_set` 审计 + 2 条原夹具对账报告。
- 健康：自动触发已验证（`heartbeat_at=1798857016560` 对应北京时间 10:30:16，`last_status=ok`/2 区域/0 告警/0 错误）；最近一次状态 `last_status=ok`、`alerts=0`、`errors=0`、`retry_queue=0`；演练残留 0。
- 结论：**保持 A+B 灰度继续观察，暂不开启 `region_default`；待本清单 A/B/C 全部满足并经用户指示后按 D 执行。**
- **2027-01-02 只读复核（find-only，未改任何配置）**：`admin_config.region_timer` version=2（仅 A+B）、`region_timer_state` `last_status=ok`/`heartbeat_at=1798860610357`/`retry_queue=[]`；`region_default` active 存在 + `rule_region_default_v1` active(1000bp/ORG_PLATFORM_SELF) → B1/B2 满足；`region_org_binding(region_default)` **0 条**（B4 不满足，开启即空跑）；`partner_org` active 仅 `ORG_TEST_1/ORG_TEST_2` 两个 `is_test` 夹具、`partner_qualification` approved **0 条**（B3 不满足）；默认 `region_data_policy` **0 条**（B5 未确认）；A1/A2/A3 合规与参数门禁未关闭；C 组 dry-run 未执行。**用户选择「维持关闭并登记复核」，不做 dry-run/不扩灰度；待 G0 门禁关闭且 `region_default` 有有效合作方绑定与已审资质后重新评估。**
- **2027-01-02 内部测试 D 组扩灰度清零（MOCK ONLY，已完成）**：按用户指令执行清零：`config_set` version 9→10 移除 `region_default` 并恢复仅 `REGION_TEST_A/B`/`dry_run=false`（响应与回读 `gray_regions=[REGION_TEST_A,REGION_TEST_B]`、`normalized_equals_v6=true`）；手动 run（`ran_at=1798870729925`，`heartbeat_at=1798870729925`/06:18:49.925Z）`regions_processed=2`、A/B reconcile 各 `orgs_total=1/processed=0/skipped=1`、`alerts=0`/`errors=0`/`retry_queue=[]`；按 `_id` 删除三条 mock 夹具及 mock 报告 `rt_rec_4a9fa45ff27f6a5bde4799b8`，回读残留：`mock_org/mock_qual/mock_bind=0`、`default_binding=0`、`mock_report_residual=0`、`partner_org_total=2`/`qualification_total=0`/`binding_total=2`、`reconcile_events=2`、`region_timer_config_set=10`、`region_timer_*=12`、`settlement_adjustment`/`export_task` 0；证据 `C:\zhaoren-bak\p0-l9-20270102\cleanup-before.json`/`cleanup-delete-actions.json`/`cleanup-final.json`/`region_timer-config-after-v10.json`。**真实 A1/A3/B3/B4 门禁仍未关闭；文档模拟件仍待提审前替换。**
- **2027-01-02 内部测试 D 组扩灰度（MOCK ONLY，已清零）**：用户授权「授权内部测试扩灰度并保留夹具」后：写入三条 `is_test:true` mock 夹具（`fx_mock_org_default`/`q_mock_default`/`fx_mock_binding_default`，`region_default` 绑定 1 条）；`config_set` version 8→9 保留 A/B 并加入 `region_default`（`dry_run=false`）；D3 手动 run（`heartbeat_at=1798867286852`）`regions_processed=3`、`region_default` reconcile `orgs_total=1/processed=1/skipped=0/diffs=0/queued=0/alerts=0`、expire/cleanup/quota 0、`alerts=0`/`errors=0`、`settlement_adjustment`/`export_task` 0，生成 mock 报告事件 `rt_rec_4a9fa45ff27f6a5bde4799b8`（P2、0 单/0 差异）；D4 自动触发（`heartbeat_at=1798867812927`，05:30:12.927Z）`last_status=ok`、`regions_processed=3`、`alerts=0`/`errors=0`/`retries 0`/`retry_queue=[]`，mock 报告仍 1 条（幂等）、`reconcile_events=3`、`region_timer_config_set` 9 条、`region_timer_*` 12 条；06:00:14.045Z（`heartbeat_at=1798869614045`）再次自动触发仍 `ok`/3 区域/0 告警/0 错误/`retry_queue=[]`、mock 报告 1 条、夹具仍在；证据 `C:\zhaoren-bak\p0-l9-20270102\expand-test-before.json`/`expand-test-d3-result.json`/`expand-test-d4-auto.json`。**真实 A1/A3/B3/B4 门禁未关闭；保留期间自动触发可能按日新增同 org mock 报告，提审前按清零待办 v1.2 恢复仅 A/B、删除三条夹具及 mock 报告。**
- **2027-01-02 内部 mock 绑定场景 dry-run 复验（MOCK ONLY，已清零）**：临时写入三条 `is_test:true` 夹具（`partner_org fx_mock_org_default`、`partner_qualification q_mock_default`、`region_org_binding fx_mock_binding_default`，`region_default` 绑定 0→1）；`config_set` version 6→7 临时加入 `region_default`+`dry_run=true`，手动 run（`heartbeat_at=1798866952793`）实测 `regions_processed=3`、`region_default` reconcile `orgs_total=1/processed=1/skipped=0/diffs=0/queued=0/alerts=0`、expire/cleanup/quota 全 0、总 `alerts=0`/`errors=0`/`retry_queue=[]`、业务集合零写入（`settlement_adjustment`/`export_task` 0，reconcile 事件仍 2 条）；随后 `config_set` version 7→8 恢复 `dry_run=false` 并移除 `region_default`（响应/回读均仅 `REGION_TEST_A/B`、normalized 配置与 v6 等价），正常 run `regions_processed=2`/`alerts=0`/`errors=0`；按 `_id` 删除三条 mock 夹具并回读残留 0（`partner_org_total=2`/`qualification_total=0`/`binding_total=2`/`default_binding=0`），`region_timer_config_set` 事件 8 条、`region_timer_*` 事件 10 条（均为配置/既有报告）；证据 `C:\zhaoren-bak\p0-l9-20270102\mock-test-*.json` 与 `region_timer-config-after-v8.json`；**真实门禁未关闭、`region_default` 仍关闭**。
- **2027-01-02 内部开发模拟资料（MOCK ONLY，不关闭真实门禁）**：用户确认内部开发阶段可用模拟资料测试，已提供三份模拟件：①[mock 隐私改版稿+模拟签署 DPA](file:///c:/zhaoren/docs/specs/test-fixtures/mock-privacy-dpa-signed-v1.0-test.md)（A1 测试用）；②[mock 律所/财税/支付书面意见](file:///c:/zhaoren/docs/specs/test-fixtures/mock-legal-tax-pay-opinions-v1.0-test.md)（A3 测试用，TP-9 真实支付仍冻结）；③[mock 合作方资质与 region_default 绑定夹具](file:///c:/zhaoren/docs/specs/test-fixtures/mock-partner-default-binding-v1.0-test.md)（B3/B4 测试用，当前未入库，真实云端仍 0 绑定/0 已审资质）。三份均带 `MOCK ONLY` 水印，不构成真实签署/法律意见，不改变真实门禁状态；已列入 [提审前清零待办](file:///c:/zhaoren/docs/specs/region-joint-operation-pre-submission-cleanup-todo-v1.0.md)，提审/对外上线前必须替换真实材料或点名清零。**`region_default` 仍保持关闭，真实 A1/A3/B3/B4 未关闭。**
- **2027-01-02 用户确认（剩余门禁推进）**：用户明确选择：①确认采用默认参数（A2/G0-6 timer 相关、B6 SLA 模板 2/24/48/72h+penalty 5、B7 配额 90%/30min/200、cleanup/日志 30d/批次 200、reconcile 1d/50、remind 30d）；②按默认安全档确认 B5（summary/masked_only/own_region_masked、`export_allowed=false`、审批链 P_OPS→P_FINANCE、保留期 7d；云端策略文档 0 条仍回退默认，未写库）；③B3/B4 选择「维持关闭等待真实合作方」，不伪造合作方/资质/绑定。结果：A2/B5/B6/B7 ✅；A1/A3（G0-3 DPA、G0-2/G0-4 书面意见）与 B3/B4 仍待外部补齐；**未修改云端配置/数据、未扩灰度**。
- **2027-01-02 C1/C2 基线核对与 B6/B7 技术现状（只读，无配置变更）**：C1 基线见 `C:\zhaoren-bak\p0-l9-20270102\c1-baseline.json`（282 原始/238 active/44 已删；昨日窗口 `2027-01-01_1d` 内 0 单可对账；绑定 0）；C2 引用 TP-4 §五 388 条构成（50/226/112），均不纳入默认区绑定对账；B6 `ticket_sla` 无自定义文档→默认 2/24/48/72h+penalty 5，`complaint` 2 条均无 region_id；B7 阈值均为默认值（配额 90%/卡单 30min/日导出 200 等）；证据 `b6-b7-baseline.json`。**B1/B2 ✅；B6/B7 待业务确认，B3/B4/B5 与 A 组仍需外部补齐。**
- **2027-01-02 C3~C6 dry-run 空跑预演（用户确认执行；未扩灰度）**：备份 version 2 配置/状态/业务基线；`config_set` version 3 临时加入 `region_default` 且 `dry_run=true` → 手动 run 实测 `regions_processed=3`、`region_default` 四任务全 0（`orgs_total=0`）、`alerts=0`/`errors=0`、`retry_queue=[]`，`settlement_adjustment`/`export_task`/`partner_qualification` 均 0 写入；恢复时发现 **CloudBase `update` 深层合并**导致 `regions.region_default=null` 仅响应/历史移除、文档顶层仍残留启用键（version 4）→ 立即 `$unset config.regions.region_default` 修正；根因修复 code `c74c6246`（`region-timer` `config_set` 改用 `_.set(v.fields)` 整对象替换 config + 回归断言，已部署/冷启动/回读 SHA 一致）；部署后 `REGION_TEST_Z` 加白/移除烟测 version 5→6 验证移除真实生效；最终 version 6：`dry_run=false`、仅 `REGION_TEST_A/B`、normalize 配置与预演前等价、`region_timer_state` `last_status=ok`/`regions_processed=2`/`alerts=0`/`errors=0`/`retry_queue=[]`、业务集合零写入（`region_timer_config_set` 审计 6 条、`region_timer_*` 事件 8 条均为配置/既有报告）；**仍保持关闭，A/B 类门槛未满足，待主数据就绪后按 D 执行（C1/C2 需在正式扩灰度前补齐）。**

## 三、附：执行入口备忘（不改变当前配置）

- 配置读取：管理员调用 `region-timer` `action=status`；或只读查询 `admin_config` 文档 `region_timer` / `region_timer_state`。
- 配置修改：`region-timer` `action=config_set`（仅平台管理员；须 `reason`；版本递增 + P2 审计 `region_timer_config_set`）；`admin_action` 侧无直写入口。
- 手动演练：`region-timer` `action=run`（管理员 `mock_openid`）；定时触发由 SCF `regionTimer`（`0 */15 * * * * *`）自动执行。
- 所有临时演练数据须 `drill_tp8_*` / `is_test:true` 前缀并**点名物理删除**，核对残留 0、既有夹具 `active` 后才算收尾。
