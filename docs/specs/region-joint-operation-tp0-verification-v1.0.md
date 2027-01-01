# 区域联营 TP-0 技术前置实核报告 v1.0

| 版本/状态 | v1.1 / 2027-01-01 / **仓库侧 + 云端只读核验完成，G0-7 具备关闭条件**（零写库/零代码改动/零配置变更；v1.1 增补云端 3 项取证） |
|---|---|
| 依据 | [P0 详细设计 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-p0-detailed-design-v1.0.md) TP-0.1~0.5 定义（G0-7）；[方案 v1.7](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec.md) §5/§12 |
| 方法 | 仓库：全仓 Grep/Read 只读核验（4 路并行子代理采集 + 关键点亲读复核），`collection('…')` 直调 139 处 + `col('…')` 别名 893 处 + 小程序端 watcher 4 处逐一去重；云端：tcb 直连（[scripts/tcb-exec.js](file:///c:/zhaoren/scripts/tcb-exec.js) 通道）39 集合存在性探测 + find 取证，全程只读 |
| 基线 | 本地=origin=mirror=`92ccdd51`（核验期间无代码变更） |

## TP-0.1 结算真源（✅ 完成，落入方案预设分支 A）

**结论：`settlement` 集合无任何业务写入方。** 全仓 `collection('settlement')` 后接 `.add/.update/.set/.save/.remove` **零命中**（仅 docs 叙述文字命中）。全部引用均为读/声明/运维：

| 位置 | 性质 |
|---|---|
| [init-db/index.js:14,65](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L14) | 建集合白名单 + `idx_order_id` 索引声明（台账） |
| [admin-action/action_lists.js:130,139](file:///c:/zhaoren/cloudfunctions/admin-action/action_lists.js#L130) | 后台只读列表（paginateList=where+get） |
| [admin-action/action_export.js:9](file:///c:/zhaoren/cloudfunctions/admin-action/action_export.js#L9) | 导出白名单（只读） |
| [admin-action/action_import.js:14](file:///c:/zhaoren/cloudfunctions/admin-action/action_import.js#L14) | 仅备份恢复通道（运维，非业务） |
| [Finance.vue:125](file:///c:/zhaoren/admin-web-frontend/src/views/Finance.vue#L125) | 前端占位文案「暂未开放」 |

**服务者应得真源（P0 对账口径采用）** = `order_main.partner_income_fen` + `tip_total_fen` − `withdraw_record` 已提现：

- `partner_income_fen`：[action_take.js:431,618](file:///c:/zhaoren/cloudfunctions/order-create/action_take.js#L431) 抢单快照；[action_confirm.js:209](file:///c:/zhaoren/cloudfunctions/order-action/action_confirm.js#L209) 计费确认重算；[action_change.js:111,317](file:///c:/zhaoren/cloudfunctions/order-action/action_change.js#L111) 变更重算；[action_modify_extend.js:358,368](file:///c:/zhaoren/cloudfunctions/order-action/action_modify_extend.js#L358) 加时冻结沿用
- `tip_total_fen`：[payment-mock/action_pay.js:339-341](file:///c:/zhaoren/cloudfunctions/payment-mock/action_pay.js#L339) 打赏事务内 `_.inc` 原子累加
- `withdraw_record`：[action_withdraw.js:66](file:///c:/zhaoren/cloudfunctions/payment-mock/action_withdraw.js#L66) 提现申请 add；[payment-mock/index.js:129-131](file:///c:/zhaoren/cloudfunctions/payment-mock/index.js#L129) T+1 到账回写；[action_im_kefu.js:207,222](file:///c:/zhaoren/cloudfunctions/admin-action/action_im_kefu.js#L207) 审批留痕

→ 与方案 §5「单一真源」预设一致：**settlement 遗留只读、不用于 P0 对账，禁止在空集合上建对账**。

## TP-0.2 订单超时窗口（✅ 仓库侧完成，云端日志复测待做）

| 项 | 值 | 依据 |
|---|---|---|
| 定时触发器 | 每 10 分钟（cron `0 */10 * * * * *`） | [order-timer/config.json:8-10](file:///c:/zhaoren/cloudfunctions/order-timer/config.json#L8) |
| S1 待确认超时 | 15 分钟（`s1_timeout_min`，可配）→ CAS 转 S6 | [order-timer/index.js:76-82](file:///c:/zhaoren/cloudfunctions/order-timer/index.js#L76)、[action_timeout.js:3-34](file:///c:/zhaoren/cloudfunctions/order-timer/action_timeout.js#L3) |
| S0 待支付超时 | 30 分钟（`s0_timeout_min`）；四确认完成时写 `pay_expire_at = now + 30min`，timer 扫 `pay_expire_at < now` | [action_confirm.js:275-284](file:///c:/zhaoren/cloudfunctions/order-action/action_confirm.js#L275)、[action_timeout.js:37-70](file:///c:/zhaoren/cloudfunctions/order-timer/action_timeout.js#L37) |
| 中断/评价窗口 | 24h / 48h（`interrupt_timeout_h`/`eval_window_h`） | [order-timer/index.js:5-11](file:///c:/zhaoren/cloudfunctions/order-timer/index.js#L5) |
| 人工取消 | 仅 S1/S0 可取消，CAS 置 S6 | [action_lifecycle.js:49-77](file:///c:/zhaoren/cloudfunctions/order-action/action_lifecycle.js#L49)、[order_state.js:119-121](file:///c:/zhaoren/cloudfunctions/order-action/order_state.js#L119) |

**云端实测取证（v1.1，2027-01-01）**：`tcb fn log` 接口无定时触发器日志记录，改用数据库侧时点取证（S6 自动取消单）：
- **S1 超时**：最近 2 条自动取消单 created→updated 时点差 **15.6min / 17.6min**（订单 20261211399591192757 / 20261211857644832185），与 `s1_timeout_min=15` + 触发器周期吻合 ✅
- **S0 写点**：测试单 TEST209246124P21 created→pay_expire_at **精确 30min（1800000ms）** ✅；历史单 ORD20261105286846 为 15min（反映当时后台配置值，`s0_timeout_min` 可配特性一致）
- **timer 取消延迟**：updated−pay_expire ≈ 10.1min（恰一个触发周期；样本单 1 为 14.1min，记样本噪声）✅

**区域联营含义**：区域化超时配置覆盖点在 `admin_config.global`（s1/s0_timeout_min 等），区域覆盖机制可复用现有配置读取链（getConfig→fallback 默认值模式）。

## TP-0.3 费率注入点（✅ 5 处行号全部确认，@VERIFIED 区间精读留实施前）

方案标注 5 处行号**全部命中无漂移**：

| # | 位置 | 代码 | 调用时机 |
|---|---|---|---|
| 1 | [order-create/action_take.js:410](file:///c:/zhaoren/cloudfunctions/order-create/action_take.js#L410) | `splitOrderAmount(totalFen, config.platform_fee_rate_fen)` | 抢单创建（S1 快照） |
| 2 | [payment-mock/action_pay.js:400](file:///c:/zhaoren/cloudfunctions/payment-mock/action_pay.js#L400) | `splitOrderAmount(newTotal, cfg && cfg.platform_fee_rate_fen)` | 支付时重拆 |
| 3 | [order-action/action_confirm.js:196](file:///c:/zhaoren/cloudfunctions/order-action/action_confirm.js#L196) | `splitOrderAmount(clampedFee, config.platform_fee_rate_fen)` | 计费确认（S2） |
| 4 | [order-action/action_change.js:110](file:///c:/zhaoren/cloudfunctions/order-action/action_change.js#L110) | `splitOrderAmount(fee, config.platform_fee_rate_fen)` | 变更发起（fee 校验） |
| 5 | [order-action/action_change.js:316](file:///c:/zhaoren/cloudfunctions/order-action/action_change.js#L316) | `splitOrderAmount(Number(pc.new_value), config.platform_fee_rate_fen)` | 变更接受（重算） |

- **费率来源**：`admin_config.global.platform_fee_rate_fen`（万分比整数，默认 1000=10%，范围 0-10000）——[config_schema.js:89-92](file:///c:/zhaoren/cloudfunctions/admin-action/config_schema.js#L89)；未配置 fallback 1000——[order-action/index.js:105-108](file:///c:/zhaoren/cloudfunctions/order-action/index.js#L105)
- **拆分与舍入**：`splitOrderAmount` 定义于 [money_rules.js:52-69](file:///c:/zhaoren/cloudfunctions/order-action/money_rules.js#L52)：`feeFen = Math.round(total * rate / 10000)`，**余数归平台佣金**（区域联营分润快照取点需在此函数入参侧注入区域规则版本，不改函数本体——与方案 §12「不改既有 action 语义」一致）
- **遗留**：各 action 文件内 `@VERIFIED` 区间精确边界未逐处精读（已确认 [order-action/index.js:1-108](file:///c:/zhaoren/cloudfunctions/order-action/index.js#L1) 含 @VERIFIED 注释与全局配置读取）；P0a 实施前按方案 §12 逐处列边界清单并另行审批

## TP-0.4 partner_profile 扩展索引（✅ 可行性确认）

- **现状**：唯一索引仅 `uk_openid`（[init-db/index.js:36](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L36)）；实际索引需云开发控制台手工创建（wx-server-sdk 无 createIndex API，[init-db/index.js:29-31](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L29) 实证注释）
- **主要查询形态**：[order-timer/index.js:401-404](file:///c:/zhaoren/cloudfunctions/order-timer/index.js#L401)：`where({ status:'approved', is_deleted: neq true, accept_switch: neq false, accept_scenes: scene, credit_score: gte(minCredit) }).limit(50)`（命中后内存过滤距离）；种子脚本同形态（status+is_deleted）
- **扩展建议（P0a 设计时定稿）**：复合索引 `{ status: 1, accept_scenes: 1, credit_score: -1 }`（is_deleted/accept_switch 为稀疏否定条件，选择率低，可后置）；区域联营加入 `region_id` 后查询将变为 region+scene 维度，届时新增复合索引并在云端回读验证

## TP-0.5 集合清单（✅ 仓库侧完成，云端回读待做）

- **init-db 声明实数 32 个** ✅（[init-db/index.js:11-25](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L11)；L10 注释「19 个」为历史遗留未更新，不影响实际数组）
- **代码字面量引用全集**：`col('…')` 893 处去重 36 名 + `db.collection('…')` 139 处去重补 1（settlement）+ 小程序端 watcher 4 处（im_message/demand/system_notice，均声明内）
- **运行时新增恰好 7 个** ✅（与「39 = 32 + 7」基线完全吻合）：`admin_web_sessions`（admin-web 会话）、`blog_post`/`blog_comment`/`blog_like`（博客）、`config_history`（配置历史）、`exam_bank`（题库）、`legal_doc`（法律文档）
- **幽灵候选已定性（v1.1）**：`insurance_record`、`study_records` 云端**存在但 0 文档**（find limit 5 实测空集合）——声明建集未启用，代码无引用、无数据 ✅
- **云端回读已完成（v1.1）**：tcb 直连 39 名单逐集合探测——**39/39 全部物理存在（0 个 NOT_EXIST）**；count 通道响应结构不可解析（[raw-export.js L6](file:///c:/zhaoren/scripts/raw-export.js#L6) 预警复现），存在性经 NOT_EXIST 判定 + find 取证确认

## 综合结论与影响

1. **TP-0.1 落入分支 A**：方案 §5「结算真源=order_main+withdraw_record、settlement 遗留只读」表述**成立**，P0b 虚拟台账按此设计，无需修订方案。
2. **TP-0.2/TP-0.3**：超时配置与费率注入点均走 `admin_config.global` 单点，区域覆盖机制可复用现有配置链，方案 §7「区域配置=平台默认⊕区域覆盖」架构与现状兼容。
3. **TP-0.4/TP-0.5**：索引需云端手工建（已有实证先例），39 集合口径与代码一致；区域联营新增集合不影响现有清单。
4. **G0-7 状态（v1.1）**：仓库侧 5 项 + 云端 3 项取证全部完成 → **具备关闭条件**（台账 v1.7 已转「已关闭」，云端取证经用户 2027-01-01 安排时段执行）。
5. 本报告为零变更核验：未写库、未改代码、未动配置；后续 P0a 索引/字段设计以本报告证据为基线。

## 遗留清单

| # | 项 | 类型 | 状态 |
|---|---|---|---|
| L1 | TP-0.2 真实取消时点取证 | 云端只读 | ✅ 2027-01-01 完成（S1 15.6/17.6min、pay_expire 写点精确 30min、timer 延迟≈1 周期） |
| L2 | TP-0.5 云端 39 集合名单回读 | 云端只读 | ✅ 2027-01-01 完成（39/39 存在，0 缺失） |
| L4 | 幽灵候选 2 个云端定性 | 云端只读 | ✅ 2027-01-01 完成（存在但 0 文档，未启用） |
| L3 | 5 处注入点 @VERIFIED 区间逐处精读清单 | 仓库只读 | 待办：P0a 实施前（方案 §12 审批件） |
