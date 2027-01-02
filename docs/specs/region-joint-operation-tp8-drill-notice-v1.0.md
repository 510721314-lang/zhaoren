# TP-8 region-timer 云端场景演练结果通报 v1.0

| 项目 | 内容 |
|---|---|
| 版本/状态 | v1.1 / 2027-01-02 / 正式通报（已归档，可转发；v1.1 补充定时自动触发核验 + 工单 SLA/日导出量补演练，原 v1.0 结果与清理结论不变） |
| 演练对象 | `region-timer` 定时任务（P0b TP-8 交付物，独立轻量云函数 + 15 分钟触发器 `regionTimer`） |
| 演练时间 | 2027-01-02 北京时间约 10:17（`ran_at=1798856277768`，手动管理员 run）；补演练 10:36（`ran_at=1798857377563`）；自动触发核验点 10:30:16（`heartbeat_at=1798857016560`） |
| 演练环境 | 生产云环境 `cloud1-d9gkefwcp5c777088`（仅灰度区域 `REGION_TEST_A`、`REGION_TEST_B`；`region_default` 未开启） |
| 演练结论 | **✅ 通过**——5 类场景全部按预期生效，`alerts:5`、`errors:0`，演练数据已全部点名清理，残留 0，既有夹具与生产数据未受影响 |
| 依据记录 | [deploy-log](file:///c:/zhaoren/docs/deploy-log.md)（演练记录行）、[CHANGELOG](file:///c:/zhaoren/docs/CHANGELOG.md)（三十七）、[roadmap](file:///c:/zhaoren/docs/specs/region-joint-operation-execution-roadmap-v1.0.md)（§五 TP-8 段）、代码提交 `14ebbd20` |

> 分发说明：本通报为**可转发文档**（未自动发送外部消息）；建议分发对象：平台管理员/平台运营/平台财务/平台审计、灰度区域管理员（`REGION_TEST_A`/`REGION_TEST_B` 对应）、研发与值班 on-call、客服（工单 SLA）。仓库未登记具体干系人名单与联系方式，请由平台负责人按组织实际人员转发。

---

## 一、演练背景与边界

- **背景**：Gate P0b 已签核通过（2027-01-02），`region-timer` 已按区域灰度开启 `REGION_TEST_A` + `REGION_TEST_B`（配置 `admin_config.region_timer` version 2，`region_default` 仍关闭）。本次演练用于验证定时任务在云端真实运行时的对账、到期/终止提醒、清理与配额告警链路。
- **支付口径**：遵循用户约束「目前只能采取模拟支付」——**全程模拟支付 + 虚拟台账（`simulate_flag:true`、`settled_mock`）**，不接真实支付通道、不涉真实资金、不产生真实结算/分账/提现。
- **数据边界**：所有演练数据均为临时夹具，统一 `drill_tp8_*` 前缀 + `is_test:true` + `created_by:tp8-cloud-drill-20270102`，演练核对完成后已按显式 ID 列表全部物理删除。

## 二、演练夹具（15 份临时文档）

| 集合 | 数量 | 演练内容 |
|---|---|---|
| `partner_org` | 2 | 演练合作方 `ORG_TP8_DRILL_A`（带终止流程 `in_progress`、`freeze_until` 已届满）、`ORG_TP8_DRILL_B`（正常 `active`） |
| `region_org_binding` | 2 | A 区绑定 `drill_tp8_bind_a`（配额 10/50）；B 区绑定 `drill_tp8_bind_b`（配额 95/100，用于饱和度告警） |
| `partner_qualification` | 2 | 到期资质（`valid_to=NOW-1h`）+ 临期资质（`valid_to=NOW+10d`，提醒窗口 30 天） |
| `order_main` | 1 | 退款演练单 `drill_tp8_order_refund`（`S9`，总额 10000 / 平台费 1000 / 用户实付 10000 / 已退款 500，结算时间在昨日周期内） |
| `settlement_ledger` | 3 | 平台费收入 1000、合作方分成 2000、退款反向 `refund_reverse` 500（3 条唯一 `idempotency_key`） |
| `settlement_statement` | 1 | 对应昨日周期对账草稿（平台费 500 / 合作方 2000 / 应付 2000） |
| `export_task` | 3 | B 区：success 已过期（`expires_at=NOW-1h`）、40 天前 cancelled 终态旧任务、pending 卡单 2 小时 |
| `platform_event` | 1 | 40 天前旧定时事件 `drill_tp8_old_event`（用于验证旧事件清理） |

## 三、演练结果（手动 `run` 实测）

总览：`regions_processed: 2`、`alerts: 5`、`alerts_deduped: 0`、`errors: 0`、`retries` 全 0（`processed/recovered/requeued/dead/dropped=0`）、`dry_run: false`。

### 1️⃣ 退款反向对账（reconcile）✅

| 区域 | 周期 | orgs_total | processed | skipped | diffs | queued | alerts |
|---|---|---|---|---|---|---|---|
| `REGION_TEST_A` | `2027-01-01_1d` | 2 | 1 | 1（既有 `ORG_TEST_1` 幂等跳过） | 0 | 0 | 0 |
| `REGION_TEST_B` | `2027-01-01_1d` | 2 | 1 | 1（既有 `ORG_TEST_2` 幂等跳过） | 0 | 0 | 0 |

- 演练合作方 A 报告（P2 `rt_rec_995861522fdd1a21d6af9b40`）：`order_count=1`、`gmv_fen=10000`、`paid_fen=10000`、`refunded_fen=500`、`refund_reverse_fen=500`；台账汇总 `platform_fee_fen=500`、`partner_share_fen=2000`、`refund_reverse_fen=500`、`entry_count=3`；`refund_ok:true`、`ledger_vs_statement_ok:true`、`diffs:0`（全部核对项通过）。
- 演练合作方 B 报告（P2 `rt_rec_5ad1569697973e9ffc207da4`）：0 单 0 差异，核对通过。

### 2️⃣ 资质到期提醒与级联（expire_remind）✅

- `REGION_TEST_A`：`quals_expired:1`、`quals_expiring:1`、`orgs_pending:1`、`termination_due:1`、`alerts:3`；`REGION_TEST_B` 全 0。
- 落库结果：
  - 过期资质 `drill_tp8_qual_expired`：`status=expired`（写入 `expired_at`）；临期资质保持 `approved`；
  - 演练合作方 A：`status=pending_renewal`、`qualification_status=expired`、`pending_renewal_reason=qualification_expired`；
  - 演练绑定 A：`status=suspended`、`suspended_by_org=true`、`suspend_reason=qualification_expired`。
- 告警：P1 `region_timer_qualification_expired`（`rt_qualification_expired_b437d72e88d46eb1f9143a9c`）+ P2 `region_timer_qualification_expiring`（`rt_qualification_expiring_480dcfba12cf322fac753e9a`）。

### 3️⃣ 终止冻结期届满提醒 ✅

- P2 `region_timer_termination_freeze_due`（`rt_termination_freeze_due_15e363b003fc6a9b97b29c1d`）：携带 `org_id=ORG_TP8_DRILL_A`、`freeze_until` 与终止步骤快照，按预期触发。

### 4️⃣ 导出过期与清理（cleanup）✅

- `REGION_TEST_A`：`purged_events:1`（40 天前旧 `region_timer_run` 事件已删除），`expired_tasks:0`、`purged_tasks:0`。
- `REGION_TEST_B`：`expired_tasks:1`（success 过期任务→`status=expired` 并写 `expired_at`），`purged_tasks:1`（40 天前 cancelled 终态任务清除 `file_ref=""`、`download_token=""`、`result_preview=[]` 并写 `purged_at`），`purged_events:0`。
- 卡单 `drill_tp8_exp_stuck` 保持 `pending/pending`，保留供配额告警识别。

### 5️⃣ 配额告警（quota_alert）✅

- `REGION_TEST_A`：0 告警（A 区绑定已被到期级联置 `suspended`，不参与活跃配额告警）。
- `REGION_TEST_B`：`binding_alerts:1`、`export_stuck:1`、`volume_alerts:0`、`alerts:2`：
  - P1 `region_timer_quota_alert`（`rt_quota_alert_0de6700ffb907a8053ff6231`）：`ORG_TP8_DRILL_B` 绑定 `BIND_TP8_DRILL_B` 配额 95/100，饱和度 9500bp≥阈值 90%，日键 `2027-01-02`；
  - P1 `region_timer_export_stuck`（`rt_export_stuck_741c420d1c597ef56dc07d14`）：卡单 `drill_tp8_exp_stuck` pending 121 分钟。
- 说明：日导出量告警（默认阈值 200）在首轮演练中因当日仅 1 条未触发，已在补充演练中云端实测通过（见 6️⃣/7️⃣）。

### 6️⃣ 定时自动触发核验 ✅（补验）

- 在无人工调用的条件下，15 分钟定时触发器自动执行并刷新 `region_timer_state`：`heartbeat_at=1798857016560`（北京时间 10:30:16，恰为 15 分钟窗口后约 16s；上一次手动 run 早于北京时间 10:20:23），`last_run_at` 同步更新、`last_status=ok`、`regions_processed=2`、`alerts=0`、`errors=0`、`retry_queue=0`；既有报告幂等跳过、无重复报告/告警。

### 7️⃣ 补充云端演练：工单 SLA 超时 + 日导出量告警 ✅（补验）

- **临时夹具**（`drill_tp8_*` + `is_test:true`）：A 区临时工单 `drill_tp8_ticket_sla`（`open`，首响/受理已超时、结单未到期）；B 区 200 条当日 success 导出任务（`drill_tp8_vol_001`~`200`，未过期、未卡单，不带真实结果）。
- **手动 run**（`ran_at=1798857377563`，北京时间约 10:36）：`regions_processed:2`、`alerts:2`、`errors:0`、retries 0；既有对账报告幂等跳过。
  - **工单 SLA 超时**：`REGION_TEST_A` `sla_overdue_tickets:1`、`alerts:1` → P2 `region_timer_ticket_sla_overdue`（`rt_ticket_sla_overdue_3ffb387c0b065e229bacd431`）：`ticket_id=drill_tp8_ticket_sla`、`ticket_status=open`、`stages=["first_response","accept"]`、`overdue_ms=10886707`、`day=2027-01-02`。
  - **日导出量告警**：`REGION_TEST_B` `volume_alerts:1`、`alerts:1` → P1 `region_timer_export_volume`（`rt_export_volume_741066a4b264c93673cc77c1`）：`region_id=REGION_TEST_B`、`day=2027-01-02`、`count=200`、`threshold=200`。
- **点名清理**：删除 1 条临时工单 + 200 条临时导出任务 + 2 条演练事件（上述两个事件 ID），残留核验：`ticket_residual=0`、`vol_residual=0`、`extra_event_residual=0`、`export_task` 总数 0；随后空跑重置状态 `alerts=0`/`errors=0`/`retry_queue=0`、`last_status=ok`；`fx_org_1`、`fx_binding_a` 仍 `active`。

## 四、清理与终态确认 ✅

- **点名物理删除**：15 份演练文档 + 7 条演练事件全部按显式 ID 删除：
  - 演练事件：`rt_rec_995861522fdd1a21d6af9b40`、`rt_rec_5ad1569697973e9ffc207da4`、`rt_qualification_expired_b437d72e88d46eb1f9143a9c`、`rt_qualification_expiring_480dcfba12cf322fac753e9a`、`rt_termination_freeze_due_15e363b003fc6a9b97b29c1d`、`rt_quota_alert_0de6700ffb907a8053ff6231`、`rt_export_stuck_741c420d1c597ef56dc07d14`（旧事件 `drill_tp8_old_event` 已由 cleanup 任务先行清除）。
- **残留核验**：`drill_doc_residual=0`、`drill_event_residual=0`。
- **既有夹具未受影响**：`fx_org_1`、`fx_org_2`、`fx_binding_a`、`fx_binding_b` 全程保持 `active`，无字段被改写。
- **重置空跑**：清理后管理员手动 `run` 一次，`regions_processed:2`、`alerts:0`、`errors:0`，两区既有合作方对账报告幂等跳过（skipped 1/1）。
- **终态数据**：`partner_qualification` 0 条、`export_task` 0 条；`region_timer_state` `last_status=ok`、`last_summary.alerts=0`、`errors=0`、`retry_queue=0`；`platform_event` 仅存 2 条历史 `region_timer_config_set` 审计 + 2 条原夹具对账报告（`ORG_TEST_1`/`ORG_TEST_2`）。

## 五、风险、边界与后续

- **无生产数据/资金影响**：演练仅在灰度夹具区临时数据上执行，已全部清理；`region_default`（成都默认区域）未开启；全程模拟支付/虚拟台账，不涉真实资金。
- **灰度状态不变**：`region-timer` 仍仅对 `REGION_TEST_A`、`REGION_TEST_B` 开启（配置 version 2），15 分钟触发器继续自动执行；如需扩大到 `region_default` 或其他区域，需管理员显式 `config_set`。
- **回滚方式**：配置级 `config_set` patch `{"regions":{"REGION_TEST_B":null}}` 或 `{"regions":{"REGION_TEST_A":null}}`；总停用 `{"enabled":false}`。
- **覆盖项说明（v1.1 更新）**：首轮演练时「工单 SLA 超时」因无带 `region_id` 工单、「日导出量告警」因当日仅 1 单未触发；两者均已在补充演练中完成云端实测并通过、数据点名清理（见 6️⃣/7️⃣）。定时触发器自动执行也已通过 10:30:16 心跳独立核验（见 6️⃣），不依赖手动 run。
- **后续建议**：①保留灰度 A+B 继续观察自动周期运行；②P1/TP-9 真实支付仍按用户约束暂缓（须 G0-2+D-B 硬门禁）；③如后续上线真实区域，按区域逐个灰度并在扩灰度前重复本演练清单。

## 六、附：技术证据索引

| 项 | 值 |
|---|---|
| 演练代码版本 | `549f705b`（演练前 HEAD）；记录提交 `14ebbd20` |
| 配置 | `admin_config.region_timer` version 2：`enabled:true`、默认四任务全开、`regions:{REGION_TEST_A:{enabled:true},REGION_TEST_B:{enabled:true}}` |
| 演练 run 结果 | 首轮：`ok:true`、`ran_at:1798856277768`、`alerts:5`、`errors:0`；补演练：`ok:true`、`ran_at:1798857377563`、`alerts:2`、`errors:0` |
| 自动触发信号 | `heartbeat_at:1798857016560`（10:30:16 自动；`last_status:ok`、`regions_processed:2`、`alerts:0`、`errors:0`） |
| 清理后状态 | `region_timer_state` `last_status:ok`、`alerts:0`、`errors:0`、`retry_queue:0`；首轮 15 文档+7 事件残留 0；补演练 1 工单+200 导出任务+2 事件残留 0 |
| 文档留痕 | [deploy-log](file:///c:/zhaoren/docs/deploy-log.md) 演练记录行、[CHANGELOG](file:///c:/zhaoren/docs/CHANGELOG.md) 三十七、[roadmap](file:///c:/zhaoren/docs/specs/region-joint-operation-execution-roadmap-v1.0.md) TP-8 段 |
| 离线测试门禁 | `verify:offline` EXIT=0（A/B 518 EQUIVALENT / 1464 用例 / 161 known） |
