# 区域联合运营 · 2027-01-02 开发任务执行成果专家审核报告

| 项目 | 内容 |
|---|---|
| 审核日期 | 2027-01-02 |
| 审核对象 | 2027-01-02 联合运营开发任务执行成果（核心交易与售后全链路、区域结算与对账前端、P0-L9 开发模拟闭环与运营可观测） |
| 仓库快照 | `HEAD=ace52c26`（本地 / origin / mirror 三方一致，工作区干净） |
| 审核方式 | 指派两名独立只读代理（Explore）分别审核：专家 A 负责核心交易/售后/前端结算与对账；专家 B 负责 P0-L9 自检/巡检权限/健康卡/文档证据；主对话汇总并补充运行态实测证据 |
| 审核约束 | 两名代理仅做只读检索与阅读，未修改任何文件、未执行云端写入；主对话补充证据来自交付前已执行的门禁与部署回读 |
| 审核状态 | **审核完成：2/2 PASS WITH NOTES；未发现高/中危阻断缺陷；存在若干低危/观察项与运行态复核建议** |

## 1. 审核结论汇总

| 专家代理 | 审核范围 | 结论 |
|---|---|---|
| 专家 A | 核心交易与售后全链路、[RegionSettlement.vue](file:///c:/zhaoren/admin-web-frontend/src/views/RegionSettlement.vue)、[Dispute.vue](file:///c:/zhaoren/admin-web-frontend/src/views/Dispute.vue) 及对应测试与文档 | **PASS WITH NOTES**：整体逻辑自洽，部分边界/精度/运行态校验需动态验证或补充测试覆盖 |
| 专家 B | [check-region-timer.js](file:///c:/zhaoren/scripts/check-region-timer.js) 及 18 例单测、[action_region_ops.js](file:///c:/zhaoren/cloudfunctions/admin-action/action_region_ops.js) `region_timer_status`、`admin_scope` 副本、[RegionOpsCenter.vue](file:///c:/zhaoren/admin-web-frontend/src/views/RegionOpsCenter.vue) 健康卡、文档与部署证据 | **PASS WITH NOTES**：实现与测试已覆盖审核重点，部署 SHA/线上 200/文档计数等静态无法确认项已由主对话运行态复核 |

**合并判断**：2/2 均未发现高/中危阻断缺陷；进入后续评审/运行时，重点跟踪第 4 节运行态复核项。

## 2. 专家 A 审核结果（核心交易与售后、区域结算/对账前端）

### 2.1 发现与建议

| 严重度 | 位置 | 问题与证据 | 建议 |
|---|---|---|---|
| 低 | [order-timer/action_lifecycle.js](file:///c:/zhaoren/cloudfunctions/order-timer/action_lifecycle.js#L68-L101) | 自动评价 S5→S8 使用 `eval_state='auto_done'`，并保留已有 `fund.paid_fen`；与“S9 兼容 + 自动评价状态统一”的声称一致。 | 补充存量 S9 订单与 `auto_done` 幂等路径的运行态测试覆盖确认。 |
| 低 | [evaluation-submit/index.js](file:///c:/zhaoren/cloudfunctions/evaluation-submit/index.js#L121-L123) | S9 或 S8+`auto_done` 返回 `ev_auto_evaluated`，实现旧状态读兼容；无代码缺陷。 | 确认业务侧对“系统默认评价”提示文案保持一致。 |
| 观察 | [evaluation-submit/index.js](file:///c:/zhaoren/cloudfunctions/evaluation-submit/index.js#L228-L241) | 评价事务失败补偿回 S5，并恢复 `eval_state`、`fund.paid_fen`、`fund.settle_state`、`fund.settled_at`；补偿字段完整。 | 关注极小窗口内定时器重复默认评价的并发风险。 |
| 观察 | [payment-mock/action_pay.js](file:///c:/zhaoren/cloudfunctions/payment-mock/action_pay.js#L198-L228) | `mock_refund` 按实付 `fund.paid_fen` 计算，顶层补 `refund_fen/refund_no/refund_source/refund_by`，并更新 `fund`；与 admin 纠纷视图口径一致。 | 加时/补付后不得再以 `total_fen` 作为退款基准。 |
| 观察 | [payment-mock/action_pay.js](file:///c:/zhaoren/cloudfunctions/payment-mock/action_pay.js#L245-L275) | 退款事务失败补偿回滚订单状态及 `refund_fen/refund_no/refund_source/refund_by/fund.refunded_fen`，避免残留“已退”状态。 | 监控 `reportCompensateFail` 是否真正写入 `platform_event` 落盘。 |
| 低 | [action_finance_dispute_views.js](file:///c:/zhaoren/cloudfunctions/admin-action/action_finance_dispute_views.js#L36-L42)、[Dispute.vue](file:///c:/zhaoren/admin-web-frontend/src/views/Dispute.vue#L176-L183) | 纠纷可退上限按 `paid_fen - refunded_fen` 计算并 `Math.max(0, ...)` 防负；前端优先使用后端 `refundable_fen`，否则按实付/已退计算并转元。 | 已在前后端同口径核验；保持与成功退款流水汇总口径一致。 |
| 低 | [Dispute.vue](file:///c:/zhaoren/admin-web-frontend/src/views/Dispute.vue#L245-L255) | 退款金额经 `yuanToFen` 后校验 `>0`、`<=maxFen`，再写入 `body.refund_fen`；可退负值边界有双重防护。 | 无需修改，保留边界测试。 |
| 低 | [RegionSettlement.vue](file:///c:/zhaoren/admin-web-frontend/src/views/RegionSettlement.vue#L659-L678) | 对账单生成入口调用 `statement_generate_async`，处理 `posted/skipped/queued_diffs` 并刷新列表。 | 继续验证异步生成状态轮询与后端落盘一致性。 |
| 低 | [RegionSettlement.vue](file:///c:/zhaoren/admin-web-frontend/src/views/RegionSettlement.vue#L772-L785) | 调整单金额校验要求 `amount_fen` 为非零整数且绝对值不超过 `100000000`，避免空值/零值/非整数导致对账异常。 | 已核验，保留该校验。 |

### 2.2 核验通过的关键点

- 自动评价状态统一：超时自动评价写 `S8 + eval_state='auto_done'`，`evaluation-submit` 对 `S8+auto_done` 与旧 `S9` 做幂等读兼容。
- 退款字段/流水来源/补偿统一：`mock_refund` 顶层与流水补齐来源字段，失败回滚订单退款摘要与 `fund.refunded_fen`；纠纷列表/详情按实付减成功退款流水计算可退上限。
- 前端可退上限：`Dispute.vue` 使用后端 `refundable_fen`（回退实付−已退），默认退款金额取上限并进行金额强校验。
- 区域结算前端：`RegionSettlement.vue` 覆盖结算规则、虚拟台账、对账单生成/列表/详情、调整单申请与复核、演练支付/关闭等标签页，关键金额参数做形态与范围校验。

### 2.3 无法静态确认或需运行验证的项（专家 A）

- 自动评价与旧 S9 状态的长期兼容：需运行测试确认存量 S9 订单不会误触发 `ev_auto_evaluated` 或重复默认评价。
- 退款补偿失败是否真正留痕：需确认 `reportCompensateFail` 写入的 `platform_event` 可查询且未被静默丢弃。
- `RegionSettlement.vue` 日期/金额精度：`fmt()` 使用毫秒时间戳，`fy()` 以分转元 `toFixed(2)`，需确认与后端分/元口径无舍入差异。
- 对账生成异步状态与轮询：`statement_generate_async` 与 `statement_poll` 的交互未静态验证，需确认 `draft→confirmed→disputed→paid_simulated→closed` 状态流转与后端事件一致。

## 3. 专家 B 审核结果（P0-L9 自检/巡检权限/健康卡/文档证据）

### 3.1 发现与建议

| 严重度 | 位置 | 问题与证据 | 建议 |
|---|---|---|---|
| 低 | [check-region-timer.js](file:///c:/zhaoren/scripts/check-region-timer.js#L31-L37) | 心跳阈值边界含等号（≤30min），与服务端 health `heartbeat_fresh` 的阈值语义一致。 | 保持 CLI 与 `action_region_ops.js` 的阈值边界一致。 |
| 低 | [check-region-timer.js](file:///c:/zhaoren/scripts/check-region-timer.js#L266-L305) | `readCloud` 通过 `payload.region_id` 点路径查询对账报告，并统计 `settlement_statement/ledger/adjustment/export_task` 作为零写入/重复报告校验数据源。 | 确认云端集合名与字段路径与线上环境一致。 |
| 低 | [admin_scope.js](file:///c:/zhaoren/cloudfunctions/_shared/admin_scope.js#L100-L131)、[admin-action/admin_scope.js](file:///c:/zhaoren/cloudfunctions/admin-action/admin_scope.js#L100-L131) | `P_OPS` 等 6 个看板角色放行 `region_timer_status`；未声明 action 默认拒绝，规范源与副本一致。 | 继续由 `check-shared-sync` 门禁保证副本同步。 |
| 低 | [action_region_ops.js](file:///c:/zhaoren/cloudfunctions/admin-action/action_region_ops.js#L164-L214) | `region_timer_status` 为只读健康巡检：无 scope 时 fail-closed；平台角色返回全部启用区域，区域角色按 `adminScope.region_ids` 过滤并标记 `scope_limited`；无 PII、零写库。 | 已核验，维护权限矩阵与测试断言。 |
| 低 | [admin.js](file:///c:/zhaoren/admin-web-frontend/src/api/admin.js#L15-L35) | `READ_ONLY_ACTIONS` 将 `region_timer_status` 标为只读并允许 504 安全重试，匹配健康卡调用。 | 无需修改，确认只读重试策略持续生效。 |

### 3.2 核验通过的关键点

- 自动化自检：[check-region-timer.js](file:///c:/zhaoren/scripts/check-region-timer.js) 与 [check-region-timer.test.js](file:///c:/zhaoren/scripts/check-region-timer.test.js) 覆盖默认严格模式、`--expect-p0l9` 开发模拟、心跳/状态/重试/策略/SLA/对账/零写入等判定；用例包含基线、边界与失败分支。
- 只读巡检 action：`region_timer_status` 无 scope 时 fail-closed，平台角色可见全部启用区域，区域角色按 `adminScope.region_ids` 过滤，返回 config/state/health，无 PII、零写库；非看板角色 `scope_forbidden`。
- 服务端 health 7 项 checks 与 CLI 口径对齐：`heartbeat_fresh`、`no_run_drift`、`last_status_ok`、`no_errors`、`no_retry_queue`、`retries_no_dead`、`retries_no_dropped`；`requeued>0` 不判失败但产生 `retries_requeued:N` warning。
- 健康卡：[RegionOpsCenter.vue](file:///c:/zhaoren/admin-web-frontend/src/views/RegionOpsCenter.vue) 使用服务端 `health.ok`、`heartbeat_age_ms`、`warnings`、`checks` 展示健康/提示/异常与中文明细，支持作用域提示与刷新；调用 `region_timer_status` 只读获取。
- 权限与副本：`_shared/admin_scope.js` 与 `cloudfunctions/admin-action/admin_scope.js` 均放行 `region_timer_status`，未声明 action 默认拒绝，符合 fail-closed；`READ_ONLY_ACTIONS` 标注合理。
- 单测覆盖：`admin-action-region-ops.entry.test.js` 11 例覆盖无权限 fail-closed、区域角色仅见本区、平台角色全量、`scope_limited`、零写库、非看板角色拒绝与服务端异常健康判定等。

### 3.3 代理静态无法确认项（主对话运行态已复核）

- 专家 B 纯静态读取无法确认部署 SHA、线上资源 HTTP 200 与文档 1516/A/B 534/178 known 等计数；主对话已在交付前运行验证，见第 4 节。
- 文档版本与计数需与实际运行一致；本次落盘后由 `verify:offline` 文档/计数门禁复核。

## 4. 主对话运行态实测补充证据

- 严格 `npm run verify` EXIT=0、`npm run verify:offline` EXIT=0：A/B **534 EQUIVALENT**（237 explicit + 297 auto，**178 known-evolution**）、用例 **1516** 0 fail。
- `node scripts/check-region-timer.js --expect-p0l9` PASS：`version=11`、三区启用（`REGION_TEST_A/B` + `region_default`）、`dry_run=false`、心跳新鲜（`heartbeat=2027/1/2 22:30:03`，`age=1.86min`）、`summary={regions_processed:3,alerts:0,errors:0}`、`policy_explicit=true`、`sla_version=1`、B3/B4 夹具语义通过、`region_default` 业务集合零写入。
- 部署回读：`admin-action` 部署完成 / Nodejs16.13 / 256MB / 超时 20s / 修改时间 2027-01-02 22:14:21；冷启动返回 `admin_no_openid`；`fn code download` 回读 `action_region_ops.js` SHA `217DF503716402FFA42A42EF53B7BAE3D10C25AD4C83932681BCE04A9C29CB7B` 与本地一致。
- 静态托管：`npm run build` EXIT=0；`tcb hosting deploy ./dist --safe --verify` 成功（57 文件）；线上 `/`、`index-CTkPXUN5.js`（860743B）、`RegionOpsCenter-BM8TVB34.js`（27844B）均 HTTP 200。
- 仓库状态：`HEAD=ace52c26`，本地 / origin / mirror 一致，工作区干净；回滚备份位于 `C:\zhaoren-bak\` 下对应批次目录。

## 5. 后续运行态复核建议（非阻断）

1. 存量 `S9` 与 `S8+auto_done` 幂等路径运行态复核，确认不会重复默认评价或重复触发 `ev_auto_evaluated`。
2. 退款补偿失败 `reportCompensateFail` 写入 `platform_event` 的可查询性与监控告警。
3. `RegionSettlement.vue` 异步对账生成/轮询与金额精度（分/元）运行态联调验证。
4. 云端集合名与 `payload.region_id` 点路径查询在报告累计增多后的持续有效性（自检脚本已用点路径过滤）。
5. 后续如调整角色或区域范围，同步重跑 `admin-action-region-ops.entry.test.js` 与 `check-shared-sync.js`。

## 6. 审核边界

- 两名代理为只读静态审核；运行态证据由主对话在交付前执行并回读，未在本次审核中产生新的云端写入或代码变更。
- 本报告仅记录审核结果与整改建议，不构成合规/法务/支付对外结论；TP-9 真实支付与分账仍冻结，真实 A1/A3/B3/B4/G0 材料与外部审批边界不变。
