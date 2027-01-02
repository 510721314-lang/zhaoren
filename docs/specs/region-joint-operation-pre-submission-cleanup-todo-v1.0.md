# 区域联合运营 · 提审前清零待办（内部开发模拟资料）

| 项目 | 内容 |
|---|---|
| 版本/状态 | v1.6 / 2027-01-02 / **内部开发阶段待办**（v1.6：补记 P0-L9 显式配置文档 `region_data_policy dp_GLOBAL_DEFAULT_v1` 与 `admin_config.ticket_sla` v1 的回滚/保留口径，及自检脚本 `scripts/check-region-timer.js` 仅在 `--expect-p0l9` 开发模拟模式检查模拟项、常规态用默认模式；以下均为模拟测试资料/夹具，提审或对外上线前必须清零或替换）；按用户「内部开发阶段所有需要提供真实材料的地方均通过系统提供模拟临时资料替代」：新增 [Gate 0 全量临时替代材料包](file:///c:/zhaoren/docs/specs/test-fixtures/mock-gate0-materials-pack-v1.0-test.md)（覆盖 G0-2/G0-3/G0-4/G0-6/D-B/D-8/D-4/D-5/D-7 的模拟意见/参数/决策/占位）；`region_timer` config version 11 启用 A/B+`region_default`（`dry_run=false`），三条 `is_test:true` mock 夹具及 mock 报告 `rt_rec_4a9fa45ff27f6a5bde4799b8` 保留；**开发阶段材料阻塞解除，真实门禁仍未关闭；TP-9 真实支付仍按「仅模拟支付」暂缓；提审前必须按本清单替换真实材料并清零模拟资源** |
| 触发背景 | 用户确认：当前为内部开发状态，A1/A3/B3/B4 所需资料可先用模拟资料测试；需继续技术开发工作，模拟资料列入提审前清零事项 |
| 相关台账 | [P0-L9 readiness checklist](file:///c:/zhaoren/docs/specs/region-joint-operation-region-default-gray-readiness-checklist-v1.0.md)、[未完结审计清单](file:///c:/zhaoren/docs/specs/region-joint-operation-open-items-audit-v1.0.md) |

## 一、模拟资料清单（均已加水印 MOCK ONLY）

| 待办 ID | 模拟资料 | 路径 | 用途（测试） | 提审前清零/替换动作 | 状态 |
|---|---|---|---|---|---|
| MOCK-G0-A1 | 隐私政策改版增补 + 模拟签署 DPA | [mock-privacy-dpa-signed-v1.0-test.md](file:///c:/zhaoren/docs/specs/test-fixtures/mock-privacy-dpa-signed-v1.0-test.md) | 验证 A1/G0-3 证据链与告知/DPA 字段口径（仅内部测试，导出仍保持关闭） | 以真实法务审定隐私改版稿 + 真实主体签署 DPA 替换；从提审材料中删除本模拟件及引用 | 开发阶段模拟通过（使用中），提审前替换/清零 |
| MOCK-G0-A3 | 模拟律所/财税/支付书面意见 | [mock-legal-tax-pay-opinions-v1.0-test.md](file:///c:/zhaoren/docs/specs/test-fixtures/mock-legal-tax-pay-opinions-v1.0-test.md) | 验证 A3/G0-2/G0-4 台账证据链；明确真实支付 TP-9 仍冻结 | 以真实书面意见替换并归档；更新决策台账关闭 G0-2/G0-4；删除模拟件 | 开发阶段模拟通过（使用中），提审前替换/清零 |
| MOCK-G0-B3B4 | 模拟合作方 `ORG_TEST_DEFAULT_MOCK`、资质 `q_mock_default`、绑定 `BIND_TEST_DEFAULT_MOCK` | [mock-partner-default-binding-v1.0-test.md](file:///c:/zhaoren/docs/specs/test-fixtures/mock-partner-default-binding-v1.0-test.md) | 供 `region-timer`/绑定/资质内部测试使用；**按开发阶段模拟推进已重新入库保留**三条 `is_test:true` 夹具（`fx_mock_org_default`/`q_mock_default`/`fx_mock_binding_default`，`region_default` 绑定 1 条） | 按 `_id` 点名删除三条夹具并回读归零；删除本模拟件与派生测试证据；真实 B3/B4 须以真实合作方/资质/绑定核验 | **已入库保留（开发阶段模拟使用中，待提审前清零）** |
| MOCK-G0-LABEL | checklist/审计/文档中「模拟测试」标记 | readiness checklist A1/A3/B3/B4 标注、本文件 | 内部测试期间明确区分真实门禁与模拟资料 | 提审前恢复真实门禁状态：替换真实材料并更新 checklist/审计清单/台账；删除 mock 引用与 `test-fixtures/` 下模拟件 | 开发阶段模拟通过（使用中），提审前替换/清零 |
| MOCK-G0-PACK | Gate 0 全量系统模拟临时替代材料包 | [mock-gate0-materials-pack-v1.0-test.md](file:///c:/zhaoren/docs/specs/test-fixtures/mock-gate0-materials-pack-v1.0-test.md) | 替代 G0-2/G0-3/G0-4/G0-6/D-B/D-8/D-4/D-5/D-7 真实材料阻塞：包含模拟意见引用、模拟参数占位（保证金/保险/发票主体/补贴/供给模板）、模拟决策（D-B 维持模拟支付不分账、TP-9 冻结）、模拟责任人占位（不冒用真实个人）、模拟财务/法务模板占位 | 提审前整体移除本包及引用；按真实材料替换：外部书面意见、隐私稿/DPA、正式参数确认、D-B 真实拍板（解除模拟支付约束后）、D-8 真实具名责任人、D-4/D-5/D-7 正式模板；更新审计清单/checklist/决策台账 | **开发阶段模拟替代使用中，提审前替换/清零** |
| MOCK-G0-CLOUD | 模拟夹具入库/扩灰度（**当前保留中**） | 云端集合 `partner_org`/`partner_qualification`/`region_org_binding`、`admin_config.region_timer`、`platform_event`（mock 对账报告） | ①2027-01-02 dry-run 复验（version 7）与 D 组内部测试扩灰度（version 9）均已验证并曾于 06:18 UTC 清零（v10）；②**按用户「按照开发阶段模拟方式推进」于 06:38 UTC 恢复开发阶段模拟状态**：重新写入三条 `is_test:true` 夹具并保留、`config_set` version 10→11 重新启用 `region_default`（A/B+region_default、`dry_run=false`）；手动 run（`ran_at=heartbeat_at=1798871973785`，06:39:33.785Z）`regions_processed=3`、`region_default` reconcile `orgs_total=1/processed=1/skipped=0/diffs=0/queued=0/alerts=0`、expire/cleanup/quota 0、`alerts=0`/`errors=0`/`retry_queue=[]`；mock 报告 `rt_rec_4a9fa45ff27f6a5bde4799b8` 1 条（`reconcile_events=3`、`config_set_events=11`、`region_timer_*` 14、`settlement_adjustment`/`export_task` 0）；证据 `devsim-restore-before.json`/`devsim-restore-d3.json`/`region_timer-config-after-v11.json`；正常自动触发按日幂等（可能按日新增同 org mock 报告，清零需删除全部该 org 报告） | **提审前清零步骤**：①`config_set` patch `{"regions":{"region_default":null}}` 并回读仅 `REGION_TEST_A/B`、`dry_run=false`；②按 `_id` 删除 `fx_mock_org_default`/`q_mock_default`/`fx_mock_binding_default` 并回读 `default_binding=0`/已审资质 0/`partner_org_total=2`/`binding_total=2`；③删除 mock 对账报告：`platform_event` 中 `type=region_timer_reconcile` 且 `payload.org_id=ORG_TEST_DEFAULT_MOCK`（至少含 `rt_rec_4a9fa45ff27f6a5bde4799b8`，以及保留期间自动触发生成的同 org 报告），回读 `reconcile_events` 恢复 2 条（仅 A/B 既有报告）、业务集合 0；④更新 deploy-log/CHANGELOG/checklist 清零记录 | **保留中（开发阶段模拟扩灰度；待提审前清零）** |
| MOCK-P0L9-CFG | P0-L9 显式配置文档（安全默认档/默认 SLA 模板，非 mock 业务数据） | 云端 `region_data_policy` 文档 `dp_GLOBAL_DEFAULT_v1`（org_id=''、role_scope=''、active/v1、安全默认档、`export_allowed=false`）与 `admin_config` 文档 `_id=ticket_sla`（v1 默认 SLA 2/24/48/72h+overdue_remind+penalty 5，history 1） | 消除 B5/B6 回退默认的隐式状态，`--expect-p0l9` 自检校验字段与默认全等；导出保持关闭 | 按原回滚点（`C:\zhaoren-bak\p0-l9-remaining-20270102\before-state.json`）按 `_id` 点名删除两条文档即可恢复默认回退，无业务影响；若真实业务确认该默认档/模板即最终口径，可保留并在 deploy-log 登记为正式配置（二选一，不残留 `devsim-p0l9-20270102` 变更人字样） | **开发阶段模拟保留中（安全默认档，导出关闭）** |

## 二、清零验收口径（提审前必查）

1. `docs/specs/test-fixtures/` 下四个模拟件（含 Gate 0 全量替代材料包 MOCK-G0-PACK）及测试引用全部移除或归档至非提交区；仓库检索 `MOCK ONLY`/`TEST-FIXTURE`/`ORG_TEST_DEFAULT_MOCK` 无提审材料残留。
2. 云端 `partner_org`、`partner_qualification`、`region_org_binding` 无 mock 夹具残留（若曾入库）；`region_default` 绑定按真实资料为准。
3. 真实 A1/A3/B3/B4 凭证已替换并登记；G0-3/G0-2/G0-4 台账按真实进度关闭；真实支付仍保持 TP-9 暂缓。
4. `admin_config.region_timer` 仅 A/B 灰度、`dry_run=false`（除非已按真实门禁与 D1 正式扩灰度），回读与 deploy-log 一致。
5. 本清零待办在完成以上项后标记「已清零」并关闭，不随提审材料提交模拟资料。

## 三、说明

- 模拟资料仅用于内部开发/测试，不构成法律/财税/支付意见，不构成真实签署，不关闭真实合规门禁；不得基于模拟资料开放真实用户数据或真实支付。
- 用户确认「需要继续开展技术开发工作」：模拟资料用于解除开发测试阻塞；正式提审/对外上线前必须按本清单逐项清零并换真实材料。
