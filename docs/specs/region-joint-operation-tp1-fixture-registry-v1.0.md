# 区域联营 TP-1 夹具登记台账 v1.0

| 项 | 内容 |
|---|---|
| 版本/状态 | v1.0 / 2027-01-01 / ✅ 已注册并回读核验（10/10 落库；成都/重庆 region docs=0） |
| 依据 | [P0 详细设计 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-p0-detailed-design-v1.0.md) §6.6（夹具 REGION_TEST_A/B、ORG_TEST_1/2）；[roadmap](file:///c:/zhaoren/docs/specs/region-joint-operation-execution-roadmap-v1.0.md) TP-1「夹具 §43 注册」 |
| 清理铁律 | §43（project-rules-core §122）：仅按本表 `_id` 点名删除，**禁止** `where({is_test:true}).remove()` 全量删 |
| 零行为前提 | 夹具城市码 `REGION_TEST_A/B` 不在 `city_enabled`（成都/重庆无 region 文档）——真实城市订单恒走全局费率，区域路径仅 dev 夹具需求可达（发布容错：location.name 含「成都」放行、city 原值落库） |

## 夹具清单（云端点名清理键 = `_id`）

| 集合 | `_id` | 业务主键 | 关键值 | 状态 |
|---|---|---|---|---|
| region | `fx_region_a` | region_id=REGION_TEST_A | city_code=REGION_TEST_A, district_codes=[], status=active | ✅ |
| region | `fx_region_b` | region_id=REGION_TEST_B | city_code=REGION_TEST_B, status=active | ✅ |
| partner_org | `fx_org_1` | org_id=ORG_TEST_1 | service_city_codes=[REGION_TEST_A], status=active | ✅ |
| partner_org | `fx_org_2` | org_id=ORG_TEST_2 | service_city_codes=[REGION_TEST_B], status=active | ✅ |
| region_org_binding | `fx_binding_a` | binding_id=BIND_TEST_A | REGION_TEST_A↔ORG_TEST_1, active | ✅ |
| region_org_binding | `fx_binding_b` | binding_id=BIND_TEST_B | REGION_TEST_B↔ORG_TEST_2, active | ✅ |
| region_settlement_rule | `fx_rule_a_v1` | rule_id=RULE_TEST_A v1 | **platform_fee_rate_bp=800**，2027-01-01 演化测试后 status=**archived** | ✅ |
| region_settlement_rule | `fx_rule_a_v2` | rule_id=RULE_TEST_A v2 | **platform_fee_rate_bp=900**，status=active（夹具终态） | ✅ |
| region_settlement_rule | `fx_rule_b_v1` | rule_id=RULE_TEST_B v1 | **platform_fee_rate_bp=1200**，status=active | ✅ |
| region_config | `fx_cfg_a_v1` | REGION_TEST_A v1 | overrides={}, active | ✅ |
| region_config | `fx_cfg_b_v1` | REGION_TEST_B v1 | overrides={}, active | ✅ |

- 全部文档带 `is_test:true` + `created_by:'tp1-fixture-20270101'`；敏感字段（信用代码/法人/联系方式/结算账户）为 `TEST-FIXTURE-*` 占位，非真实主体。
- 空集合（仅建集合无夹具文档）：`partner_qualification` / `region_assignment_override` / `settlement_ledger` / `settlement_statement` / `settlement_adjustment` / `region_data_policy`（TP-2/TP-5/TP-7 范围）。

## 清理命令模板（按点名，确认后再执行）

```
node scripts/tcb-exec.js <commands.json>
# commands.json 内每条: {"TableName":"<集合>","CommandType":"COMMAND","Command":"{\"delete\":\"<集合>\",\"limitMultiple\":1,\"query\":{\"_id\":\"<点名id>\"}}"}
```

## 夹具回归覆盖（2027-01-01 实测，[flow-tp3-region-fixture.js](file:///c:/zhaoren/tests/e2e/flow-tp3-region-fixture.js) ALL PASS）

| 用例 | 实测 |
|---|---|
| A 区 800bp 创建 | 快照 5 字段全非空（REGION_TEST_A/ORG_TEST_1/cfg_v1/rule_v1），fee=240/3000 ✓ |
| A 区变更重算 | change fee 3500 按订单快照 v1=800bp → fee=280 ✓ |
| 规则演化隔离 | v2=900bp active → 新单 fee=270/3000 + settlement_rule_version=2；老单保持 v1 ✓ |
| 老单快照贯穿支付 | order1 四确认→mock_pay 后金额 3500/280（800bp）不变 ✓ |
| B 区独立绑定 | REGION_TEST_B/ORG_TEST_2/1200bp，fee=360/3000 ✓ |
