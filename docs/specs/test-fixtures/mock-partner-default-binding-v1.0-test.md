# 模拟资料 · 合作方资质与 `region_default` 绑定数据（内部测试用）

> **⚠️ 模拟测试资料 MOCK ONLY**
> - 本文件仅用于**内部开发/测试**，所有主体、证件、联系人均为虚构/占位；不构成真实合作方入驻、资质审核或绑定生效。
> - **当前未写入云端数据库**；如后续测试需要写入，必须带 `is_test:true` 并使用 `TEST-FIXTURE` 标识，且作为提审前清零事项按 ID 点名删除。
> - 详见 [提审前清零待办](file:///c:/zhaoren/docs/specs/region-joint-operation-pre-submission-cleanup-todo-v1.0.md)。

| 项目 | 内容 |
|---|---|
| 版本/状态 | v1.0-mock / 2027-01-02 / **内部测试模拟数据（MOCK ONLY，未入库）** |
| 对应门禁 | B3/B4（仅测试口径模拟；不关闭真实门禁） |
| 区域 | `region_default`（成都默认区，现有结算规则 `rule_region_default_v1` active） |
| 用途 | 内部开发/测试 `region-timer` 绑定遍历与空跑/对账边界（如后续执行，须先确认测试范围） |

## 一、模拟合作方 `partner_org`

```json
{
  "_id": "fx_mock_org_default",
  "org_id": "ORG_TEST_DEFAULT_MOCK",
  "name": "成都模拟区域服务合作方有限公司（TEST-FIXTURE）",
  "service_city_codes": ["REGION_DEFAULT"],
  "contract_no": "MOCK-DEFAULT-001",
  "contract_party": "TEST-FIXTURE-NO-REAL-ENTITY",
  "after_sales_party": "TEST-FIXTURE-NO-REAL-ENTITY",
  "compensation_party": "TEST-FIXTURE-NO-REAL-ENTITY",
  "unified_social_credit_code": "TEST-FIXTURE-NO-REAL-ENTITY",
  "legal_rep": "模拟法人（TEST-FIXTURE）",
  "contact": "TEST-FIXTURE",
  "settlement_account": "TEST-FIXTURE",
  "invoice_profile": "platform",
  "dpa_signed": true,
  "dpa_signed_at": 1798848000000,
  "deposit_required": false,
  "deposit_fen": 0,
  "insurance_required": false,
  "qualification_required": ["license"],
  "training_cert_required": false,
  "qualification_status": "approved",
  "status": "active",
  "started_at": 1798848000000,
  "ended_at": null,
  "is_test": true,
  "is_deleted": false
}
```

> 注：`dpa_signed:true` 仅为测试夹具字段，对应 [模拟 DPA](file:///c:/zhaoren/docs/specs/test-fixtures/mock-privacy-dpa-signed-v1.0-test.md)，不具真实法律效力；提审前清零并替换为真实数据。

## 二、模拟资质 `partner_qualification`

```json
{
  "_id": "q_mock_default",
  "qual_id": "q_mock_default",
  "org_id": "ORG_TEST_DEFAULT_MOCK",
  "region_id": "region_default",
  "type": "license",
  "cert_no_enc": "mock-only-no-real-license",
  "cert_no_mask": "MOCK****TEST",
  "valid_from": 1767225600000,
  "valid_to": 1830297600000,
  "status": "approved",
  "is_test": true,
  "is_deleted": false
}
```

## 三、模拟绑定 `region_org_binding`

```json
{
  "_id": "fx_mock_binding_default",
  "binding_id": "BIND_TEST_DEFAULT_MOCK",
  "region_id": "region_default",
  "org_id": "ORG_TEST_DEFAULT_MOCK",
  "status": "active",
  "priority": 1,
  "weight": 1,
  "capacity_quota": 100,
  "quota_used": 0,
  "created_at": 1798848000000,
  "is_test": true,
  "is_deleted": false
}
```

## 四、使用与清零约束

1. **当前仅文档夹具**：未向云端写入 `partner_org`/`partner_qualification`/`region_org_binding`，不改变现有云端 0 条默认区绑定状态。
2. 若后续内部测试需入库，必须：
   - 仅写上述三条 `is_test:true` 夹具记录（不写真实/其他业务数据）；
   - 测试完成后按 `_id` 点名删除 `fx_mock_org_default`、`q_mock_default`、`fx_mock_binding_default`，并回读确认 `region_default` 绑定=0、已审资质=0、active 真实合作方不受影响；
   - 如临时将 `region_default` 加入 `region_timer` 灰度，须同步恢复仅 `REGION_TEST_A/B`、`dry_run=false` 并记录 deploy-log。
3. **提审前统一清零**：删除本模拟件与任何由其派生的云端夹具/测试证据；真实 B3/B4 须以真实合作方、真实资质与真实绑定数据核验。
