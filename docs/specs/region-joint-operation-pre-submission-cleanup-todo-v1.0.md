# 区域联合运营 · 提审前清零待办（内部开发模拟资料）

| 项目 | 内容 |
|---|---|
| 版本/状态 | v1.3 / 2027-01-02 / **内部开发阶段待办**（以下均为模拟测试资料/夹具，提审或对外上线前必须清零或替换）；**云端已按用户指令完成清零**：`region_timer` config version 10 恢复仅 `REGION_TEST_A/B`、`dry_run=false`（normalized 与 v6 等价），三条 `is_test:true` mock 夹具及 mock 报告均已删除回读残留 0；剩余仅文档模拟件与模拟标记需在提审前移除/替换真实材料（见 MOCK-G0-A1/A3/B3B4/LABEL） |
| 触发背景 | 用户确认：当前为内部开发状态，A1/A3/B3/B4 所需资料可先用模拟资料测试；需继续技术开发工作，模拟资料列入提审前清零事项 |
| 相关台账 | [P0-L9 readiness checklist](file:///c:/zhaoren/docs/specs/region-joint-operation-region-default-gray-readiness-checklist-v1.0.md)、[未完结审计清单](file:///c:/zhaoren/docs/specs/region-joint-operation-open-items-audit-v1.0.md) |

## 一、模拟资料清单（均已加水印 MOCK ONLY）

| 待办 ID | 模拟资料 | 路径 | 用途（测试） | 提审前清零/替换动作 | 状态 |
|---|---|---|---|---|---|
| MOCK-G0-A1 | 隐私政策改版增补 + 模拟签署 DPA | [mock-privacy-dpa-signed-v1.0-test.md](file:///c:/zhaoren/docs/specs/test-fixtures/mock-privacy-dpa-signed-v1.0-test.md) | 验证 A1/G0-3 证据链与告知/DPA 字段口径（仅内部测试，导出仍保持关闭） | 以真实法务审定隐私改版稿 + 真实主体签署 DPA 替换；从提审材料中删除本模拟件及引用 | 待清零 |
| MOCK-G0-A3 | 模拟律所/财税/支付书面意见 | [mock-legal-tax-pay-opinions-v1.0-test.md](file:///c:/zhaoren/docs/specs/test-fixtures/mock-legal-tax-pay-opinions-v1.0-test.md) | 验证 A3/G0-2/G0-4 台账证据链；明确真实支付 TP-9 仍冻结 | 以真实书面意见替换并归档；更新决策台账关闭 G0-2/G0-4；删除模拟件 | 待清零 |
| MOCK-G0-B3B4 | 模拟合作方 `ORG_TEST_DEFAULT_MOCK`、资质 `q_mock_default`、绑定 `BIND_TEST_DEFAULT_MOCK` | [mock-partner-default-binding-v1.0-test.md](file:///c:/zhaoren/docs/specs/test-fixtures/mock-partner-default-binding-v1.0-test.md) | 供 `region-timer`/绑定/资质内部测试使用；曾入库并保留三条 `is_test:true` 夹具支持内部测试扩灰度，**已于 2027-01-02 清零** | 云端夹具已按 `_id` 点名删除并回读归零（`fx_mock_org_default`/`q_mock_default`/`fx_mock_binding_default` 均 0）；提审前删除本模拟件与派生测试证据；真实 B3/B4 须以真实合作方/资质/绑定核验 | 云端夹具已清零（残留 0）；文档待提审前移除 |
| MOCK-G0-LABEL | checklist/审计/文档中「模拟测试」标记 | readiness checklist A1/A3/B3/B4 标注、本文件 | 内部测试期间明确区分真实门禁与模拟资料 | 提审前恢复真实门禁状态：替换真实材料并更新 checklist/审计清单/台账；删除 mock 引用与 `test-fixtures/` 下模拟件 | 待清零 |
| MOCK-G0-CLOUD | 模拟夹具入库/扩灰度（**已清零**） | 云端集合 `partner_org`/`partner_qualification`/`region_org_binding`、`admin_config.region_timer`、`platform_event`（mock 对账报告） | ①2027-01-02 dry-run 复验（version 7）已执行并清零；②按用户授权执行 D 组内部测试扩灰度（version 9）并验证手动 run/05:30、06:00、06:15 自动触发，保留期间 `regions_processed=3`/`alerts=0`/`errors=0`、mock 报告 1 条幂等；③**2027-01-02 06:18 UTC 按清零待办 v1.2 执行清零**：`config_set` version 9→10 移除 `region_default`（保留 A/B、`dry_run=false`、normalized 与 v6 等价）；手动 run `regions_processed=2`/`alerts=0`/`errors=0`；按 `_id` 删除 `fx_mock_org_default`/`q_mock_default`/`fx_mock_binding_default` 及 mock 报告 `rt_rec_4a9fa45ff27f6a5bde4799b8` 并回读残留 0（`default_binding=0`/`qualification_total=0`/`partner_org_total=2`/`binding_total=2`/`reconcile_events=2`/`region_timer_*` 12 条/`config_set` 10 条；`settlement_adjustment`/`export_task` 0）；证据 `C:\zhaoren-bak\p0-l9-20270102\cleanup-before.json`/`cleanup-delete-actions.json`/`cleanup-final.json`/`region_timer-config-after-v10.json` | 已完成清零并回读归零；后续无需清理云端 mock 夹具/灰度（仅剩文档模拟件待提审前替换/移除） | **已清零（云端残留 0；2027-01-02）** |

## 二、清零验收口径（提审前必查）

1. `docs/specs/test-fixtures/` 下三个模拟件及测试引用全部移除或归档至非提交区；仓库检索 `MOCK ONLY`/`TEST-FIXTURE`/`ORG_TEST_DEFAULT_MOCK` 无提审材料残留。
2. 云端 `partner_org`、`partner_qualification`、`region_org_binding` 无 mock 夹具残留（若曾入库）；`region_default` 绑定按真实资料为准。
3. 真实 A1/A3/B3/B4 凭证已替换并登记；G0-3/G0-2/G0-4 台账按真实进度关闭；真实支付仍保持 TP-9 暂缓。
4. `admin_config.region_timer` 仅 A/B 灰度、`dry_run=false`（除非已按真实门禁与 D1 正式扩灰度），回读与 deploy-log 一致。
5. 本清零待办在完成以上项后标记「已清零」并关闭，不随提审材料提交模拟资料。

## 三、说明

- 模拟资料仅用于内部开发/测试，不构成法律/财税/支付意见，不构成真实签署，不关闭真实合规门禁；不得基于模拟资料开放真实用户数据或真实支付。
- 用户确认「需要继续开展技术开发工作」：模拟资料用于解除开发测试阻塞；正式提审/对外上线前必须按本清单逐项清零并换真实材料。
