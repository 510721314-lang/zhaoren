# 真实支付前 · 加时资金位收敛设计（方案 B：`pay_transaction` 唯一真值）

> 立项：P3-72（2026-12-13 用户裁定）｜状态：**阶段1+2+3 已实施并部署（2026-12-13）**——总闸 + `extend_pay` 原子补付/幂等/分账 + `extend_confirm` 待补付登记 + `paid_fen` 防覆盖 + 详情补付入口（真机 PASS，REGISTRY #317）；**仅真实支付通道切换未实施**（提审前清零事项）｜适用范围：接入真实微信支付**之前**必须全部落地
> 约束：**mock 阶段不动代码**（`payment-mock` 行为保持现状）；本文只定义口径、改动面与上线顺序
> 现状证据：`docs/API.md` §5.11 / §5.12；[action_modify_extend.js](../cloudfunctions/order-action/action_modify_extend.js#L340-L371)；[action_pay.js](../cloudfunctions/payment-mock/action_pay.js#L213)；[action_lifecycle.js](../cloudfunctions/order-timer/action_lifecycle.js#L153)

---

## 1. 现状与问题

1. `extend_confirm` 只改 `duration_h` / `total_fen` / `fee_fen` / `partner_income_fen`，**不写 `fund`、不写 `pay_transaction`**（[action_modify_extend.js:340-371](../cloudfunctions/order-action/action_modify_extend.js#L340-L371)）。
2. 退款按 `total_fen`（[action_pay.js:213](../cloudfunctions/payment-mock/action_pay.js#L213)、`admin-action/action_dispute_handle.js:35-42`），结算也按 `total_fen`，order-timer 还会把 `paid_fen` 自愈覆盖为 `total_fen`（[action_lifecycle.js:153](../cloudfunctions/order-timer/action_lifecycle.js#L153)）。
3. mock 阶段：加时不产生真实收款 → 无资损，但口径差被掩盖。
4. **接真实支付后**：加时差额从未实收，却会被退款按 `total_fen` 全额退出、并按 `total_fen` 计入结算 → **平台垫付差额，直接资损**。

## 2. 目标与不变量（方案 B 核心）

| 编号 | 不变量 | 检验方式 |
|---|---|---|
| I1 | `paid_fen` = Σ(`pay_transaction.type=pay` + `type=extend_pay`)，`refunded_fen` = Σ(`type=refund`)，流水是唯一真值 | 对账脚本 `scripts/reconcile-funds.js` |
| I2 | 任何 `total_fen` 增加都必须有对应流水；无流水不得增加 | 单测 + 代码审查（禁止无流水改金额） |
| I3 | 退款上限 = `paid_fen − refunded_fen`，**禁止用 `total_fen` 作退款基准** | 单测 + 争议裁决回归 |
| I4 | 结算基数 ≤ `paid_fen`；`partner_income_fen` 由流水口径派生，不由 `total_fen` 反推 | 结算单测 + 对账 |
| I5 | 展示口径与资金口径分离：页面可展示「含待补付加时」的服务时长/金额，但必须标注「待补付」，且不进入可退/可结算基数 | UI 走查 |

## 3. 设计要点

### 3.1 加时两态（区分「不计费」与「计费」）
- **不计费加时（现口径，保持）**：仅 `duration_h += add_hours`，金额三字段不动；不生成流水。
- **计费加时（真实支付启用后）**：确认后进入「待补付」状态，补付成功才增加金额。

### 3.2 新增流水类型 `extend_pay`（唯一收口）
- 字段：`order_id`、`extend_seq`（订单内自增，幂等键）、`amount_fen`（整数分）、`status`、`paied_at`、`channel`。
- 幂等：同一 `order_id + extend_seq` 只允许一条成功流水。
- 集合：沿用 `pay_transaction`（不新建集合），`type='extend_pay'`；对账按 `type` 分组。

### 3.3 `extend_confirm` 行为（改造后）
1. 只更新 `duration_h`、`pending_extend` 清理、`extend_confirmed_at`。
2. 若为计费加时：写 `order_main.pending_extend_pay = { extend_seq, amount_fen, status:'unpaid', created_at }`，**不改** `total_fen/fee_fen/partner_income_fen`。
3. 通知文案按 `假设计费` 场景追加「待补付 ¥X」，支付成功后追加「加时已生效」。

### 3.4 补付成功（原子）
- `payment-mock.action_pay`（真实支付上线时替换通道）新增分支 `extend_pay`：
  - 校验 `pending_extend_pay.status='unpaid'` + 幂等键；
  - 同一事务/原子更新：`fund.paid_fen += amount_fen`、`total_fen += amount_fen`、按 `splitOrderAmount` 重算 `fee_fen/partner_income_fen`、`pending_extend_pay.status='paid'`；
  - 写 `pay_transaction` 一条 `extend_pay`；写通知与审计。
- 失败/重复：返回 `extend_pay_conflict`，不重复加钱。

### 3.5 退款与结算口径
- 退款：`action_pay.js`、`admin-action/action_dispute_handle.js` 的基准改 `paid_fen − refunded_fen`（I3）。
- 结算：`order-timer/action_lifecycle.js` 按 `partner_income_fen`（由流水派生）结算，**移除**「`paid_fen = total_fen` 自愈」。
- 展示：`order-action/action_query.js` 的 `fund` 投影保留 `paid_fen / refunded_fen / unpaid_extend_fen` 三值供前端展示。

### 3.6 对账（已落地 `scripts/reconcile-funds.js`，只读）
- 对每个有 `fund.paid_fen` 的订单校验：`paid_fen == Σ(pay + extend_pay)`；`refunded_fen == Σ(refund)`；`total_fen − paid_fen == unpaid_extend_fen`（可为 0）。
- 输出异常清单（只读，不自动修数）；`--strict` 时异常退出 1，可用于结算前置门禁。
- 存量标记：`scripts/flag-legacy-extend-unpaid.js`（默认 dry-run，`--apply --ids` 白名单写入 `legacy_extend_unpaid=true`）。

## 4. 存量兼容（legacy）

- 判定：`total_fen > paid_fen` 且无 `extend_pay` 流水的订单 → 标 `legacy_extend_unpaid=true`（只读回填脚本，先 dry-run 预览）。
- 退款：按 `paid_fen`（保守，不多退）。
- 结算：按 `min(partner_income_fen, paid_fen)` 比例结算；差额不入可提现余额。
- 禁止按 `is_test` 全量处理；回填必须 `_id` 白名单 + 单次上限 + 回读（§43）。

## 5. 改动面（预估，实施时再按 §3 高危走批准）

| 文件 | 改动 |
|---|---|
| `cloudfunctions/order-action/action_modify_extend.js` | `extend_confirm` 金额分支改为「只加时长 + 待补付」 |
| `cloudfunctions/payment-mock/action_pay.js` | 新增 `extend_pay` 分支；退款基准改 `paid_fen` |
| `cloudfunctions/order-timer/action_lifecycle.js` | 结算口径 + 移除 `paid_fen` 自愈 |
| `cloudfunctions/admin-action/action_dispute_handle.js` | 争议退款基准改 `paid_fen` |
| `cloudfunctions/order-action/action_query.js` | `fund` 投影新增 `unpaid_extend_fen` |
| `miniprogram/pages-v2/pay/*`、`pages-v2/order-detail/*` | 加时补付入口 + 待补付提示 |
| `cloudfunctions/_shared/money_rules.js` 及副本 | 如涉及分账逻辑需 sync 5 副本 |
| 测试 | 单测（退款上限/幂等/对账）+ A/B 用例 + e2e 链路 |

## 6. 上线顺序（每步独立验证 + 回读）

1. 新增 `extend_pay` 流水类型与 `pending_extend_pay` 字段（**只写不读**，向后兼容）→ verify + 部署。
2. 退款基准切 `paid_fen`（fail-safe：旧单差额不再多退）→ 单测 + 争议裁决回归。
3. 结算口径切换 + 移除自愈 → 结算单测 + 对账脚本空跑。
4. 开加时补付入口（UI）→ 模拟器/真机双端。
5. 真实支付通道切换前：对账脚本全量空跑异常 0 + 沙箱支付一笔端到端。
6. 回滚点：每步独立 commit + 部署前 `git bundle`，回滚 = checkout 上一 commit 后重部署。

## 7. 验收清单

| # | 验收 | 预期 |
|---|---|---|
| 1 | 计费加时确认 → 未补付 | `total_fen` 不变、`pending_extend_pay.status=unpaid` |
| 2 | 补付成功 | `paid_fen/total_fen` 同步增加、流水 1 条、幂等重复支付被拒 |
| 3 | 退款 | 退 ≤ `paid_fen − refunded_fen`；无流水加时不产生退款额度 |
| 4 | 结算 | 按 `partner_income_fen`；`paid_fen` 不被 `total_fen` 覆盖 |
| 5 | legacy 单 | 退款按 `paid_fen`；结算按 min 比例 |
| 6 | 对账 | 异常 0；异常单阻断结算 |
| 7 | mock 存量 | 不计费加时行为与现状一致（回归零差异） |

## 8. 决策点（实施前需用户拍板）

1. 是否保留「计费加时」产品能力（若不保留，则永久只加时长，方案可大幅简化）。
2. legacy 单退款口径（按 `paid_fen` 保守 vs 按差额豁免）。
3. 补付是否视为新交易（合规/发票/退款政策）。

## 9. 明确不做（本期）

- 不改任何云函数/前端代码；mock 阶段行为保持。
- 不迁移存量 `total_fen`，不回填历史流水。
- 不接真实支付通道。
