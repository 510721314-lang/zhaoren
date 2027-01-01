# 区域联营 L3 · @VERIFIED 边界清单与费率注入改造触碰面（D-C 审批件）v1.0

| 版本/状态 | v1.0 / 2027-01-01 / **✅ 已批准（2027-01-01 D-C 通过：采纳路径 B）**——TP-0 报告 v1.1 遗留项 L3 闭环；仓库只读精读产出，零代码变更 |
|---|---|
| 用途 | P0a 前置审批件：判定 5 处费率注入点改造的 @VERIFIED 触碰面，供决策点 D-C 批准实现路径 |
| 方法 | Grep 全量标记行 + 亲读配置读取链（子代理初判不足，关键结论均亲读复核） |

## 一、@VERIFIED 标注形态（实测）

项目采用**两种形态**，均为单行注释、无区间起止标记：
1. **文件级头声明**：`// @VERIFIED <日期> 已真机验证：<主题>`（文件第 1 行，语义=**该文件整体**真机验证通过，改动需专项审批）——order-action/index.js、money_rules.js、order_state.js、urge_rules.js、openid.js 等
2. **行级说明**：`// @VERIFIED <日期> 已真机验证：<该行逻辑>`——action_query.js L488/505/529 等

## 二、5 处注入点与费率读取链判定表

| # | 文件 | 行 | 内容 | @VERIFIED？ | 判定 |
|---|---|---|---|---|---|
| 1 | [order-create/action_take.js](file:///c:/zhaoren/cloudfunctions/order-create/action_take.js) | 410 | `splitOrderAmount(totalFen, config.platform_fee_rate_fen)` | **无**（全文件零标记） | 可改（正常 PR+回归） |
| 2 | [payment-mock/action_pay.js](file:///c:/zhaoren/cloudfunctions/payment-mock/action_pay.js) | 400 | `splitOrderAmount(newTotal, cfg && cfg.platform_fee_rate_fen)` | **无** | 可改 |
| 3 | [order-action/action_confirm.js](file:///c:/zhaoren/cloudfunctions/order-action/action_confirm.js) | 196 | `splitOrderAmount(clampedFee, config.platform_fee_rate_fen)`（config 来自 L141 附近 `getConfig()`） | **无** | 可改 |
| 4 | [order-action/action_change.js](file:///c:/zhaoren/cloudfunctions/order-action/action_change.js) | 110 / 316 | 两处 `splitOrderAmount(fee/pc.new_value, config.platform_fee_rate_fen)` | **无** | 可改 |
| 5 | [order-action/index.js](file:///c:/zhaoren/cloudfunctions/order-action/index.js) | **L1 头声明**；getConfig 定义 L103-109（fallback `platform_fee_rate_fen: 1000` 于 L108）；上下文注入表 L579-585 | 费率读取链核心 | **✅ 文件级 @VERIFIED（2026-10-13）** | **触碰需专项审批** |
| 6 | [order-action/money_rules.js](file:///c:/zhaoren/cloudfunctions/order-action/money_rules.js) | **L1 头声明**；splitOrderAmount 定义 L52-69 | 拆分与舍入本体 | **✅ 文件级 @VERIFIED（2026-10-13）** | 方案已定**不改本体** ✓ |

## 三、改造触碰面与两条实现路径（D-C 二选一）

**路径 B（推荐·不触碰 @VERIFIED）**：5 个 action 文件内，各自在 `getConfig()` 之后、`splitOrderAmount(...)` 之前取区域结算规则快照（`region_settlement_rule` 按 `config_version`）替换费率入参。
- 改动面：5 文件 ×（+1 处快照读取 + 注入点行入参替换）≈ 5 处小改 + `_shared/region.js` 新增辅助函数
- 不触碰 index.js / money_rules.js（两个 @VERIFIED 文件零变更）
- 代价：快照读取分散（5 处，可由 `_shared/region.js` 封装为单调用），符合方案 §12「不改既有 action 语义」与本报告推荐

**路径 A（触碰 @VERIFIED，不推荐先行）**：在 index.js `getConfig()` 内统一注入区域费率（所有 action 自动获得区域费率）。
- 改动面：1 文件 1 处，改动最集中
- 代价：触碰文件级 @VERIFIED（2026-10-13 真机验证声明）→ 需专项审批 + 最重回归；且 getConfig 被 order-action 全部 action 共享，影响面超出费率注入点清单

**结论**：推荐 **路径 B**；路径 A 留作 P0b/P1 若出现「全局配置统一区域化」需求时的专项提案。

## 四、请 D-C 批准项

1. ✅ **采纳路径 B**（5 文件注入点改造，@VERIFIED 文件零触碰）——用户 2027-01-01 批准
2. ✅ **确认「快照不可变」原则**在注入点的落点：区域规则按订单 `config_version` 快照读取，改规则不影响已创建订单（与方案 §9 一致）——用户 2027-01-01 批准
3. ✅ **授权 P0a TP-3 按路径 B 出具体改动清单**（改动前每文件仍有独立 PR+回归门禁）——用户 2027-01-01 批准

## 版本记录

| 版本 | 日期 | 内容 |
|---|---|---|
| v1.0 | 2027-01-01 | 初版：形态判定 + 6 行判定表 + 路径 A/B 对比（TP-0 遗留 L3 闭环） |
| v1.1 | 2027-01-01 | **D-C 批准落库**：路径 B + 快照不可变 + TP-3 改动清单授权，三项 ✅ |
