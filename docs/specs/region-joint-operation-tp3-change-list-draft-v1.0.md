# 区域联营 TP-3 具体改动清单（草案 v1.0 · 路径 B）——费率注入与区域快照

| 版本/状态 | v1.0 / 2027-01-01 / **✅ 已实施+已部署+真机回归（2027-01-01 D-D 立项后开工令内，commit `0f27ef6f`）**：region.js 4 导出+5 注入点改造入库，order-create/order-action/payment-mock 三函数部署+回读 SHA 一致+冷启动核验通过；@VERIFIED 文件零触碰；verify:offline 全绿；真机回归 ✅（[flow-tp3-regression.js](file:///c:/zhaoren/tests/e2e/flow-tp3-regression.js) ALL PASS：成都旧链路 S1→S8 全流转+快照全 null+全局 10% 拆分+变更重算一致+补付闸门/休眠链不可达；§五门禁⑤达成口径=「区域未启用恒全局」，REGION_TEST_A/B 完整费率用例（rate≠global）待 TP-1 建集合后补测） |
|---|---|
| 依据 | [L3 边界清单 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-l3-verified-boundaries-v1.0.md)（D-C ✅ 路径 B）；[方案 v1.8](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec.md) §5/§9/§12；[台账 v1.9](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md) |
| 铁律 | ①`order-action/index.js` 与 `money_rules.js` **零触碰**（@VERIFIED）②订单后续环节费率一律取**订单快照版本**（改规则只影响新单）③fallback=全局 `platform_fee_rate_fen`（现网 1000）④每 PR 独立门禁 |

## 一、新增：`_shared/region.js`（新建，约 150 行）

| 导出 | 签名（草案） | 职责 |
|---|---|---|
| `resolveActiveRegionRate` | `async ({ db, cityCode, districtCode, scene, globalRateFen }) => { regionId, orgId, ruleVersion, rateFen, source }` | **创建时**：city+district→region（三级回退：精确区县/街道→城市默认区→城市禁用回退）→ `region_settlement_rule` 生效版本费率；无区域/无规则→ `{ source:'global', rateFen: globalRateFen }` |
| `resolveOrderRegionRate` | `async ({ db, order }) => { rateFen, source }` | **后续环节**：按订单 `settlement_rule_version` 读快照版本费率；订单无区域字段（存量单）→ 全局费率 |
| `regionSnapshotFields` | `(resolveResult) => ({ region_id, city_code, org_id, config_version, settlement_rule_version })` | 订单快照字段组（写入 orderData/patches） |
| `failClosedGuards` | 内部 | `city_enabled=false`/`REGION_DISABLED`/规则缺失且区域启用 → 抛区域错误码（`REGION_NOT_FOUND/CITY_DISABLED`）；区域未启用路径永不抛错（兼容存量） |

- 同步纪律：`_shared/region.js` 经既有 `sync-*.ps1`/`check-shared-sync` SHA 门禁同步副本（不得只改单副本）。
- 不含：分账/资金逻辑（P1）、路由 `regionOrgRouting`（TP-3 后半或 TP-3b，见 §四）。

## 二、逐文件改动表（5 注入点，全部在无 @VERIFIED 文件）

| # | 文件:行 | 现状 | 改动 | 预估行数 |
|---|---|---|---|---|
| 1 | [order-create/action_take.js](file:///c:/zhaoren/cloudfunctions/order-create/action_take.js) L22-24（预取区）、L410（注入）、L431+/618（orderData/insert） | `splitOrderAmount(totalFen, config.platform_fee_rate_fen)` | ①预取区加 `const regionRate = await resolveActiveRegionRate(...)` ②L410 入参改 `regionRate.rateFen` ③orderData 加 `...regionSnapshotFields(regionRate)`（订单区域快照首写点） | ~8 |
| 2 | [payment-mock/action_pay.js](file:///c:/zhaoren/cloudfunctions/payment-mock/action_pay.js) L400 | `splitOrderAmount(newTotal, cfg && cfg.platform_fee_rate_fen)` | 入参改 `await resolveOrderRegionRate({ db, order })`（**按订单快照**，非当前配置） | ~5 |
| 3 | [order-action/action_confirm.js](file:///c:/zhaoren/cloudfunctions/order-action/action_confirm.js) L196 | `splitOrderAmount(clampedFee, config.platform_fee_rate_fen)` | 同 #2（订单快照） | ~5 |
| 4 | [order-action/action_change.js](file:///c:/zhaoren/cloudfunctions/order-action/action_change.js) L110 | `splitOrderAmount(fee, config.platform_fee_rate_fen)`（变更发起校验） | 同 #2（订单快照） | ~5 |
| 5 | [order-action/action_change.js](file:///c:/zhaoren/cloudfunctions/order-action/action_change.js) L316 | `splitOrderAmount(Number(pc.new_value), config.platform_fee_rate_fen)`（变更接受重算） | 同 #2（订单快照） | ~5 |

- 合计：新文件 ~150 行 + 5 文件 ~28 行。**@VERIFIED 文件（index.js/money_rules.js）零变更**（L3 v1.1 批准口径）。

## 三、订单快照字段（读写点闭环）

- **写**：仅创建时一次（#1 的 orderData）；`config_version`/`settlement_rule_version` 来自 resolveActiveRegionRate 返回（全局 fallback 时为 `null`+`source:'global'`）。
- **读**：#2~#5 全部走 `resolveOrderRegionRate`（快照优先→存量单回退全局）。
- **不改**：既有 13 态状态机、金额单位、四确认语义；新字段全部可空、旧读路径不可见（方案 §5 兼容约束）。

## 四、本清单不含（后续任务包边界）

- `regionOrgRouting` 路由引擎与 `region_config`/`region` 等集合创建（TP-1 主数据 + TP-3b）
- 存量回填（TP-4）、权限 `admin_scope.js`（TP-2）、虚拟台账（TP-5）
- R-06 真实支付（P1，硬门禁 G0-2+D-B）

## 五、实施门禁（每 PR 强制）

①`verify:offline` 全绿（A/B 475 + npm test）→ ②`_shared` SHA 门禁通过 → ③独立 commit（code 单独，docs 分开）→ ④部署后冷启动日志核验（sax checklist）→ ⑤真机回归：成都旧链路全流程 + 新区域夹具（REGION_TEST_A/B）费率隔离用例 → ⑥台账/roadmap 状态回写。

## 六、批准与执行

- 本草案经用户批准后，于 **D-D（立项批准）后** 作为 TP-3 实施蓝图执行（P0a 开工令内）。
- 版本记录：v1.0 草案（2027-01-01，D-C 第 3 项授权产物）；v1.0 **已实施**（2027-01-01，D-D 开工令内 commit `0f27ef6f`）。
- 落地口径备忘（清单未明说处，已在 region.js 头注释留痕）：①快照字段名 `config_version` 按本清单 §三（方案 §5.2 用名 `region_config_version`，TP-1 建集合时二选一对齐，当前恒 null 零数据影响）；②「三级回退…城市禁用回退」落地为 fail-closed 抛 `CITY_DISABLED`（对齐 failClosedGuards 行与方案 §7.2），仅未接入城市回退全局；③结算规则费率字段读 `region_settlement_rule.platform_fee_rate_bp`（与全局费率同万分比刻度）；④`resolveActiveRegionRate` 返回值在草案签名上追加 `configVersion/cityCode`（regionSnapshotFields 需要，可空）。
