# 区域联营 Gate P0b 报告 v1.0（供签核）

| 项 | 内容 |
|---|---|
| 版本/状态 | v1.0 / 2027-01-02 / **✅ 用户已签核通过（放行 P0 试点内部演练，2027-01-02，§六；用户原文「通过，放行 P0b」）** |
| Gate 定义 | [roadmap](file:///c:/zhaoren/docs/specs/region-joint-operation-execution-roadmap-v1.0.md) §五 P0b + [最终执行方案](file:///c:/zhaoren/docs/specs/region-joint-operation-final-execution-plan-v1.0.md) Gate P0b 行：**演练对账唯一清单全部可核对项平衡；导出审批/合规红线测试；合作方终止演练；双端真机；审计可追溯；无未解释差异**；通过口径= **P0 试点可内部演练，不对外真实结算**；未通过= **不带真实资金上线** |
| 快照 | 代码/文档 HEAD=`007d781c`（本地=origin=mirror，2027-01-02 三方核一致）；`verify:offline` attest head=`007d781c` at=2027-01-02T01:49:43Z |
| 核验人 | AI（2027-01-02 执行 TP-5 虚拟台账 → TP-6 合作方模块 → TP-7 看板/导出/工单 → TP-8 region-timer 全过程留痕于 CHANGELOG 二十八~三十一 + 决策台账 v2.5~v2.9 + deploy-log 11~14 行） |
| 签核人 | 用户（§六签核区） |

## 一、门槛逐项核验

### 门槛① 演练对账唯一清单全部可核对项平衡 — ✅ 通过
- **虚拟台账唯一清单**（TP-5）：[settlement_rules.test.js](file:///c:/zhaoren/cloudfunctions/_shared/settlement_rules.test.js) **20/20** + [admin-action-region-settlement.entry.test.js](file:///c:/zhaoren/cloudfunctions/_shared/admin-action-region-settlement.entry.test.js) **14/14**（合计 34）：
  - 规则平衡校验（`SETTLEMENT_RULE_UNBALANCED` 不平衡不落库）+ 生效窗重叠拒绝（`SETTLEMENT_RULE_OVERLAP`）+ 版本单调发布/回滚（回滚生成新版本克隆旧版）。
  - `statement_generate_async`：订单完成入账 `platform_fee` + 幂等键 `order_id+biz_type+ref_id` 重放不双记 + 对账清单 `buildReconcile` 平衡（订单实付=总额、台账汇总=对账单）。
  - 对账单状态机 `draft→confirmed→(disputed→confirmed)*→paid_simulated→closed`；**确认前强制「台账汇总=对账单」**，不平衡拒绝 `STATEMENT_NOT_BALANCED`；`closed` 不可重算/确认；`draft` 不可直跳 `paid_simulated`；`simulate_flag`/水印不可关闭（P0 不开放真实 `paid`）。
  - **退款反向**：部分退款生成 `refund_reverse` 借方（target=`platform_fee`）冲减台账，重放不双记，原分录不动。
  - **差异入队**：订单实付≠总额 → reconcile 差异 + `settlement_adjustment` pending（`maker:'system_reconcile'`），重放幂等；调整单 maker≠checker（同人拒绝）→ 另一账号复核 → `adjustment_fen/payable` 更新 → `disputed` 可再确认。
  - 作用域/放行：`R_FINANCE`/`R_ADMIN` 只读、`P_FINANCE` 写、`R_FINANCE` 调整单；跨区 `CROSS_REGION_FORBIDDEN`、`P_OPS` 写 `scope_forbidden`、无 token `SCOPE_FAIL_CLOSED`；列表仅本区 + 水印恒 true。
- **周期对账（定时）**（TP-8）：[region_timer_rules.test.js](file:///c:/zhaoren/cloudfunctions/_shared/region_timer_rules.test.js) **15/15** + [region-timer.entry.test.js](file:///c:/zhaoren/cloudfunctions/_shared/region-timer.entry.test.js) **9/9**（合计 24）：
  - reconcile 按北京昨日窗口逐合作方核对订单实付/台账汇总/对账单平衡/退款 `refund_reverse` 分录：夹具 `ORG_A1`（退款 500 对应 `refund_reverse` 500、`platform_fee` 净额 500=对账单 500）报告 `refund_ok:true`/`ledger_vs_statement_ok:true`/`diffs:[]`；`ORG_A2`（实付 4000≠总额 5000）差异 1 条入队 `settlement_adjustment`（pending / `source:'reconcile_auto'` / `maker:'system_reconcile'`）并 P1 `region_timer_reconcile_diff` 告警；确定性 `_id` 报告 `platform_event.region_timer_reconcile`，重跑幂等跳过不重复入队/告警。
  - 清理/配额：过期导出 `success→expired`、终态超保留期清除 `result_preview/file_ref/download_token`；绑定饱和度 9500bp≥9000bp P1、导出 pending 超时积压 P1、日用量超阈值 P1；重跑同日幂等。

### 门槛② 导出审批/合规红线测试 — ✅ 通过
- **导出审批链与门禁**（TP-7）：[region_ops_rules.test.js](file:///c:/zhaoren/cloudfunctions/_shared/region_ops_rules.test.js) **15/15** + [admin-action-region-ops.entry.test.js](file:///c:/zhaoren/cloudfunctions/_shared/admin-action-region-ops.entry.test.js) **8/8**（合计 23）：
  - **导出默认关**：`export_allowed=false` 缺省 → `EXPORT_FORBIDDEN`；平台按角色+数据策略显式开启后才可创建；非平台未签 DPA → `EXPORT_DPA_REQUIRED`（TP-6 合同 DPA 门控联动）。
  - **审批链**：默认 `['P_OPS','P_FINANCE']` 逐级审批（首级 P_OPS 角色不符 `EXPORT_APPROVE_FORBIDDEN`、第二级须 P_FINANCE）；**防自批** `EXPORT_SELF_APPROVAL`（平台申请人自审拒绝 + 同人连批拒绝）；驳回必填原因 `EXPORT_REJECT_REASON_REQUIRED` → 终态 `EXPORT_REJECTED`；CAS 并发冲突 `EXPORT_TASK_CONFLICT`。
  - **异步返回 task_id+轮询**：创建 `pending/pending` → 审批逐级 → 末级 `approved/running` → poll 生成结果 `success`（`file_ref`/`download_token`/`expires_at`/`result_preview` 50 行/水印 `区域联营演练导出 · 内部验证 · 禁止外传`/`simulate_flag:true`）；未批不可导出 `EXPORT_NOT_APPROVED`、轮询未批不签发令牌；下载令牌错误 `EXPORT_TOKEN_INVALID`、过期链接 `EXPORT_TASK_EXPIRED`。
  - **频控生效**：并发 2 / 每小时 3 / 每日 5 → `EXPORT_PENDING_LIMIT`，取消释放并发。
  - **数据策略版本化/回滚**：默认导出关可读、枚举校验 `DATA_POLICY_BAD_FIELD`、原因必填、版本单调旧版归档、回滚追加新版本（`rolled_back_from`）、审计 P2 变更前后；区域只读本合作方、越权 `SCOPE_FORBIDDEN`/`scope_forbidden`。
  - **看板/工单**：看板平台全量/区域按 scope 隔离/跨区 `CROSS_REGION_FORBIDDEN`/窗口 ≤366 天约束；工单路由作用域+升级链 `R_CS→R_ADMIN→P_OPS`（最大升级 `TICKET_ESCALATE_MAX`）+ SLA 默认模板 2/24/48/72h 可配版本化+脱敏 `initiator_openid_mask` 永不回明文 openid。
- **合规红线**（TP-2 + TP-7 + TP-6）：
  - 红线七类硬拒（策略不可放宽）：[admin_scope.test.js](file:///c:/zhaoren/cloudfunctions/_shared/admin_scope.test.js) **28/28**；原始手机号仅脱敏/剥离；未满 18 整行剔除；`phone_hash/phone_enc` 技术字段豁免；summary 白名单 + redline_hits 审计。
  - 导出字段红线：`isRedlineExportField` 七类正则拒绝（`_mask` 后缀豁免）→ `EXPORT_FORBIDDEN_FIELD`；`EXPORT_FIELD_ALLOWLIST` 四类型安全字段白名单投影（仅请求字段）；策略传红线字段 `export_fields:['phone']` 同样拒绝。
  - 合作方敏感加密/输出投影（TP-6）：密钥缺失 fail-closed、夹具兼容掩码、永不回明文/密文；资质 `cert_no_mask` 仅掩码。

### 门槛③ 合作方终止演练 — ✅ 通过
- [admin-action-region-partner.entry.test.js](file:///c:/zhaoren/cloudfunctions/_shared/admin-action-region-partner.entry.test.js) **9/9** + [partner_org_rules.test.js](file:///c:/zhaoren/cloudfunctions/_shared/partner_org_rules.test.js) **21/21**（合计 30）：
  - **终止 SOP 全链路演练**：启动停新单 → 在途处理 → 冻结 → 保证金双人复核 → 发票 → 数据交还 → 终止（合作方 `terminated` + 绑定 `terminated` + 审计），逐步骤 CAS/前置校验，全程审计可追溯。
  - **资质到期/终止联动**（TP-6+TP-8）：资质过期提交 `QUALIFICATION_EXPIRED`；到期扫描 `active→pending_renewal` + 绑定停用；TP-8 定时 `termination_freeze_due` 对 `in_progress` 且冻结期届满合作方发 P2 提醒（不自动改状态，人工续办 SOP），重跑幂等。
  - 状态机与 CAS（跳级/直终/非审核态审核拒绝、`ORG_STATUS_CONFLICT`）、配置版本化/回滚、合同 DPA 门控 `user_data_visible` 切换均在测试覆盖。

### 门槛④ 双端真机 — ✅ 通过（沿用 TP-3/TP-4 真机回归证据；P0b 零触碰双端链路）
- **证据沿用**：[flow-tp3-regression.js](file:///c:/zhaoren/tests/e2e/flow-tp3-regression.js) ALL PASS（2027-01-01 23:12，DevTools 自动化真实身份通道：用户端+合作方端 发布→接单→四确认→变更重算→mock 支付→履约→提现前置全流转）；TP-4 升级后复跑 ALL PASS（创建快照 region_default 5 字段+fee 300/3000 拆分等价+补付闸门/休眠链墓碑不变）。
- **P0b 零触碰声明**：TP-5（纯新增后台 action+规则副本）、TP-6（纯新增后台 action+规则副本）、TP-7（纯新增后台 action+规则副本）、TP-8（新建独立定时器云函数+纯规则副本）均**未修改**用户端/合作方端页面、旧链路 action（`order-action/index.js`、`money_rules.js` 等 `@VERIFIED` 文件零触碰）、旧支付/提现/订阅链；`verify:offline` 全量门禁（含 A/B 518 EQUIVALENT 自动/显式等价 + 旧链路用例）全绿。
- **透明说明**：P0b 期间**未重新启动 DevTools 真机自动化复跑**（因双端零改动且无新增前端接线）；若用户要求在签核前补跑一轮双端真机回归，可在签核意见中注明，AI 再执行并附证据。

### 门槛⑤ 审计可追溯 — ✅ 通过
- **后台审计**：TP-5 规则设定/发布/回滚、对账单生成/确认/争议/模拟支付/关闭、调整单申请/复核（10 类事件），TP-6 入驻申请/审核/状态/终止启动与步骤/终止完成/资质提交与审核/到期扫描/配置与合同版本化回滚（13 类事件），及 TP-7 数据策略变更/导出审批与下载/工单路由与 SLA 变更，均走 `logEvent('P2', ...)` 落 `platform_event` + `audit_log` 含变更前后与操作者（测试断言事件类型与 `change_before/change_after`）。
- **定时器审计**：TP-8 配置变更 `region_timer_config_set` P2 审计（版本/原因/操作者/前后版本）；任务报告/告警/调整单确定性 `_id` 落 `platform_event`（P1 复用 `order-timer` error_scan 巡检推送管理员）；状态 `admin_config.region_timer_state` 心跳+`last_summary`+`retry_queue` 可查。
- **部署审计**：`deploy-log.md` 11~14 行逐次部署记录（回滚点+bundle 备份+冷启动核验+代码回读 SHA）；四次部署回滚点分别为 `5b043514`/`80e8d528`/`4c590b05`/`8726e80f`，bundle 位于 `C:\zhaoren-bak\tp{5,6,7,8}-20270102\zhaoren-pre-tp{5,6,7,8}.bundle`（均 verify OK）。
- **测试审计**：变更记录 CHANGELOG 二十八~三十一；决策台账 v2.5~v2.9 逐条留痕（含无新决策点声明）。

### 门槛⑥ 无未解释差异 — ✅ 通过
- **演练口径差异均有归因**：订单实付≠总额 → `ORDER_PAID_MISMATCH` 入调整单队列；退款缺反向分录 → `REFUND_REVERSE_MISSING`；对账单存储值与台账不平衡 → `STATEMENT_NOT_BALANCED`；全部进 `settlement_adjustment` pending `system_reconcile` + P1 告警，无静默忽略。
- **线上现状**：P0b 新增后台能力对现网零激活（无 scope 新账号/新后台页面未接线；导出默认 `export_allowed=false`；`region-timer` 配置缺省区域白名单为空 fail-closed + 总开关可停用），云端无演练外写入，无未解释差异；TP-4 迁移异常清单 273 条已单独登记（见 P0a 报告，不属 P0b 对账范围）。
- **金额纪律**：P0 全程虚拟台账 `simulate_flag:true` + 水印不可关闭，不接触真实资金；`@VERIFIED` 文件零触碰。

## 二、演练对账/退款/终止/到期场景演练专项

| 场景 | 覆盖测试/入口 | 结果 |
|---|---|---|
| 订单完成入账+对账清单平衡+幂等重放 | TP-5 入口 `statement_generate_async` | ✅ 平衡、重放不双记 |
| 部分退款反向分录 | TP-5 入口「退款反向分录」+ TP-8 对账 `refund_ok` | ✅ `refund_reverse` 冲减、报告 `refund_ok:true` |
| 对账单不平衡拒绝确认 | TP-5 入口 `statement_confirm` `STATEMENT_NOT_BALANCED` | ✅ 硬拒 |
| 差异入队+双人复核调整 | TP-5 入口「差异入队」「adjustment maker≠checker」+ TP-8 对账差异入队 | ✅ pending→复核→更新金额 |
| 周期对账差异 P1 告警+幂等 | TP-8 入口「周期对账」 | ✅ 告警落库、重跑幂等 |
| 合作方终止 SOP 全链路 | TP-6 入口「终止 SOP 全链路演练」 | ✅ 停新单→冻结→保证金双人复核→发票→数据交还→终止+绑定终止 |
| 终止冻结期届满提醒 | TP-8 入口「到期提醒」`termination_freeze_due` | ✅ P2 提醒、重跑幂等 |
| 资质过期自动降级/临期提醒 | TP-6 入口资质到期 + TP-8 入口到期提醒 | ✅ `expired`+`pending_renewal`+绑定 `suspended` 级联 |
| 导出过期/终态清理 | TP-8 入口「清理批次」 | ✅ `success→expired`+结果快照/令牌清除+旧日志清理 |
| 看板异步导出全链路 | TP-7 入口「看板异步导出」+「导出全链路」 | ✅ task_id→审批→成功 26 指标行投影+水印 |
| 定时器按区域灰度/可停用/重试/dry-run | TP-8 入口「区域灰度」「鉴权与配置」「重试队列」「dry-run」 | ✅ 白名单 fail-closed、`enabled=false` skipped、重试恢复/dead 告警、dry-run 零写入 |

## 三、P0b 任务包执行清单

| 任务包 | 状态 | commits（代码/计数台账/文档） | 核心产出 | 测试 | 部署 |
|---|---|---|---|---|---|
| TP-5 虚拟台账 | ✅ | `ee8ca10b` / `6b684133` / `80e8d528` | `_shared/settlement_rules.js` 纯规则规范源（20 导出）+ `action_region_settlement.js` 15 actions（规则/台账/对账单/调整单）+ 铁律（只追加+幂等键+退款反向+状态机+水印/模拟标记+maker≠checker）+ 放行矩阵 | 20 纯规则 + 14 入口 = **34** | admin-action 已部署（bundle tp5-20270102+deploy-log 行+冷启动 2/2 `admin_no_openid`+回读 4 文件 SHA 一致） |
| TP-6 合作方模块 | ✅ | `dfec3d99` / `f6bdd1c8` / `4c590b05` | `_shared/partner_org_rules.js` 纯规则规范源（状态机/资质/DPA/保证金/终止 SOP/到期扫描）+ `action_region_partner.js` 13 actions + 敏感加密与掩码投影 + 配置/合同版本化回滚 | 21 纯规则 + 9 入口 = **30** | admin-action 已部署（bundle tp6-20270102+deploy-log 行+冷启动 2/2 `admin_no_openid`+回读 4 文件 SHA 一致） |
| TP-7 看板/导出/工单 | ✅ | `00d1a1d0` / `8bbed2c3` / `8726e80f` | `_shared/region_ops_rules.js` 纯规则规范源（看板 26 指标/红线字段/数据策略版本化/审批链/频控/令牌下载/SLA 可配/工单路由升级脱敏）+ `action_region_ops.js` 15 actions + `export_task` 集合+2 索引（canonical 51×5、索引台账 75/75）+ 放行矩阵 | 15 纯规则 + 8 入口 = **23** | admin-action 已部署（bundle tp7-20270102+deploy-log 行+冷启动 2/2 `admin_no_openid`+回读 6 文件 SHA 一致） |
| TP-8 region-timer | ✅ | `9747156a` / `46b858dd` / `007d781c` | `_shared/region_timer_rules.js` 纯规则规范源 + 新建独立轻量云函数 `region-timer`（4 任务：reconcile/expire_remind/cleanup/quota_alert；区域灰度+总开关可停用+任务双层开关+确定性 _id 幂等+retry_queue 指数退避/dead P1 告警+dry-run；配置/状态存 `admin_config` 文档，无新增集合） | 15 纯规则 + 9 入口 = **24** | region-timer 已部署（bundle tp8-20270102+deploy-log 行+触发器 `regionTimer` `0 */15 * * * * *`+runtime `Nodejs16.13`/超时 60s+冷启动 2/2 `rt_forbidden`+回读 5 文件 SHA 一致；默认区域白名单空=上线即全停） |

**P0b 汇总**：新增测试 **111 例**（纯规则 71 + 入口契约 40）；`verify:offline` 快照 `007d781c` **EXIT=0**：A/B **518 EQUIVALENT**（237 explicit + 281 auto；161 known-evolution）+ npm test **101 文件 1464 用例** 0 fail + 静态门禁全绿（SHARED SYNC/INDEX LEDGER 75/75/COLLECTIONS 51×5/HANDLER-RUNTIME 205 actions/SILENT-CATCH 基线 190 未新增/PS1-BOM/DOC-LINKS/SECRETS 等）；`@VERIFIED` 文件零触碰。

## 四、现网行为影响声明（Gate 视角）

1. **虚拟台账**：仅 `simulate_flag:true` 演练口径 + 水印不可关闭；不接触真实资金、不写真实支付/提现链；`paid_simulated` 为模拟态，无真实 `paid` 入口。
2. **合作方管理**：新增后台模块/13 actions/独立放行矩阵；现网无 scope 新账号，未激活前对线上零影响；敏感字段加密输出仅掩码；保证金/合同/终止均演练数据。
3. **看板/导出/工单**：**导出默认关**（`export_allowed=false`），需平台按角色+数据策略显式开启且非平台须签 DPA；审批链 P_OPS→P_FINANCE 防自批；红线字段硬拒；下载为模拟引用+令牌+水印+过期；工单脱敏、SLA 默认占位可配；全部为新增 action，旧 action/旧后台页面行为零变更。
4. **定时器**：`region-timer` 独立轻量函数（不影响 `order-timer` 既有调度）；**区域白名单缺省为空 fail-closed + 总开关可停用**——部署后默认不处理任何区域、不写任何数据；开启需管理员 `config_set` 显式灰度；P1 告警复用 `order-timer` error_scan 巡检推送；配置/状态存既有 `admin_config` 文档，无新增集合。
5. **数据模型**：仅 TP-7 新增 `export_task` 集合+2 索引（云端 createIndexes 建成+canonical/init-db/tcb-scan 同步）；其余复用既有集合；集合/索引台账与云端一致（51×5 / 75×75）。
6. **回滚**：每次部署均有 bundle 备份+deploy-log 回滚点+代码回读 SHA 核验；配置级回滚=导出策略改回 `export_allowed=false`/数据策略版本回滚/`region_timer.enabled=false` 或删触发器；数据级=演练数据夹具 `_id` 点名清理；代码级=按 deploy-log 回滚点重部署/删除 `region-timer` 函数（`@VERIFIED` 零触碰）。

## 五、豁免与遗留（透明列出，不阻塞本 Gate）

| 项 | 状态 | 归属 |
|---|---|---|
| G0-2/G0-3/G0-4/G0-6 用户侧进行中 | AI 限底稿 | **G0-3（01-10）签署前导出维持默认不开放（`export_allowed=false`）**；G0-6 参数为占位默认+可配（SLA 2/24/48/72h、频控 2/3/5、配额阈值 90% 等）；G0-2/D-B 为 P1 TP-9 硬门禁 |
| D-B（R-06 支付分账路径拍板） | ☐ 依赖 G0-2 | P1 TP-9 真实支付硬门禁；P0 无真实支付 |
| 真实支付/真实结算 | 未开放（P0 演练口径） | 通过本 Gate 仅放行 **P0 试点内部演练，不对外真实结算**；真实资金上线须待 P1 TP-9 硬门禁（G0-2+D-B）及 Gate P1 |
| 双端真机复跑 | P0b 未复跑（双端零改动，沿用 TP-3/TP-4 ALL PASS 证据） | 如签核要求补跑，AI 按指示执行并附证据；不影响 P0b 后台/定时器交付 |
| region-timer 云端默认全停 | 白名单空 fail-closed（部署后默认不处理任何区域） | 需要演练时由管理员 `config_set` 开启区域灰度；上线后需运维按区域灰度 SOP 显式开启 |
| 导出文件为模拟引用 | `export://p0-sim/...`+随机令牌+水印+过期（无真实对象存储签名 URL） | 真实文件存储/签名 URL 属 P1 或后续批次（G0-3 合规确认后） |
| 看板/工单/合作方前端页面未接线 | 仅后台 actions+测试入口就绪 | 前端接线按后续批次；当前仅后台/云端调用验证 |
| 异常清单未回填 273 条（P0a 遗留，含 `??` 225 已取证待数据治理；分类口径以 P0a 报告 §五为准） | 已登记 | 不属 P0b 对账范围，后续补录/数据治理批次 |
| region 状态变更 action / region enforcement 影子→强制 | 未实施 | P1（TP-9 阶段） |

## 六、Gate 结论与签核区

**AI 核验结论**：Gate P0b 六项门槛全部通过（演练对账唯一清单全部可核对项平衡、导出审批/合规红线测试通过、合作方终止演练通过、双端真机沿用 TP-3/TP-4 全绿证据且 P0b 零触碰双端、审计可追溯、无未解释差异），P0b 四任务包 TP-5/6/7/8 全部落地+已部署+文档回写，111 例新增测试全绿、`verify:offline` EXIT=0（518 EQUIVALENT / 1464 用例 / 161 known）、现网零激活安全默认（导出默认关+定时器白名单空 fail-closed+@VERIFIED 零触碰）——**建议 Gate P0b 通过，放行 P0 试点内部演练（不对外真实结算）**；真实资金/支付须待 P1 TP-9 硬门禁（G0-2+D-B）。

| 签核项 | 内容 |
|---|---|
| 签核意见 | **☑ 通过，放行 P0 试点内部演练**　☐ 有条件通过（附条件）　☐ 驳回 |
| 签字/日期 | 用户（会话内签核，2027-01-02，原文「通过，放行 P0b」；签核动作由 AI 会话代录，push 三方核 SHA 为凭） |
| 附加指令 | —（未要求补跑双端真机/调整导出开关/开启区域灰度；P0b 双端真机沿用 TP-3/TP-4 ALL PASS 证据） |
| Gate 状态 | **✅ Gate P0b 通过（2027-01-02），P0 试点内部演练放行（不对外真实结算）**——P0b 四任务包 TP-5/6/7/8 全闭环；G0-3（01-10）签署前导出维持 `export_allowed=false`；`region-timer` 默认区域白名单空 fail-closed 不处理任何区域（演练开启须管理员 `config_set` 显式灰度）；D-B/G0-2 为 P1 TP-9 真实支付硬门禁不变；P0 全程虚拟台账 `simulate_flag:true` 不涉真实资金 |
