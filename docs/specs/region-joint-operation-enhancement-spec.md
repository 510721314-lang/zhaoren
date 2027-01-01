# 区域联营支撑能力增强技术方案 v1.8

| 项 | 内容 |
|---|---|
| 版本/状态 | v1.8 / **设计稿·待立项批准**（技术方案，不含代码实施；已按双专家复审 v1.2 意见修正；R-11 于 2027-01-01 拍板为**书面豁免**（十条草案生效，G0-5 已关闭，dev 环境暂缓创建），R-06/R-08/R-09/R-10 维持**默认假设（待最终拍板）**；R-01~R-05/R-07/R-12 已拍板，见 [decision ledger](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md)） |
| 日期 | 2026-12-31 |
| 适用项目 | `c:\zhaoren`（微信原生小程序 + 微信云开发 + admin-web 运营后台） |
| 依据 | [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L115-L116)、[authz.js](file:///c:/zhaoren/cloudfunctions/admin-action/authz.js#L5-L9)、[action_publish.js](file:///c:/zhaoren/cloudfunctions/demand-publish/action_publish.js#L306-L316)、[DATA_MODEL.md](file:///c:/zhaoren/docs/DATA_MODEL.md)、[ARCHITECTURE.md](file:///c:/zhaoren/docs/ARCHITECTURE.md)、[API.md](file:///c:/zhaoren/docs/API.md)、[release-zero-checklist.md](file:///c:/zhaoren/docs/runbooks/release-zero-checklist.md)、[tech-debt-inventory-20261123.md](file:///c:/zhaoren/docs/tech-debt-inventory-20261123.md)、[env-isolation-spec.md](file:///c:/zhaoren/docs/specs/env-isolation-spec.md)、[real-pay-extend-funding-spec.md](file:///c:/zhaoren/docs/specs/real-pay-extend-funding-spec.md)、[region-joint-operation-enhancement-spec-review-v1.0.md](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec-review-v1.0.md)、[HANDOFF-20261231.md](file:///c:/zhaoren/docs/HANDOFF-20261231.md) |
| 阶段边界 | **仅设计文档；零代码、零配置、零集合/索引变更、零云函数部署、零提审**；按用户 2026-12-31 拍板“先设计立项（不改代码）→ 批准 → P0 实施”推进 |
| 版本记录 | v1.0 2026-12-31 初稿；v1.1 按双专家审核（RR/RA/RB）与用户拍板修订；v1.2 写入 R-06/R-08/R-09/R-10/R-11 默认假设；v1.3 按复审 v2 修正；v1.4 按用户 2026-12-31 指示将 R-06/R-08/R-09/R-10/R-11 明确改为**默认假设（待最终拍板）**；v1.5 用户 2027-01-01 拍板 R-11=恢复 dev 环境隔离（附条件）；v1.6 核实文档型新建入口不存在（官方公告 2026-10-30）后，R-11 拍板改为**书面豁免**（十条草案生效，G0-5 关闭），R-06/R-08/R-09/R-10 维持默认假设（见 §19）；v1.7 §13.1 补数据库选型拍板标注（D-11 延续文档型）；v1.8 §3.2 R-08/09/10 状态转已拍板（D-A） |

## 1. 目标与边界

### 1.1 目标
在**不破坏现有「找人帮忙」单区域（成都）业务**的前提下，把系统从「全平台单一经营域」升级为可支撑**按城市内分区、一城多合作方**的区域联营经营底座：
1. 区域经营域：城市内分区 `region`、合作方主体 `partner_org`、一城多合作方绑定与路由、订单归属快照。
2. 权限隔离：区域/组织级 RBAC 数据范围 + 可后台配置的数据可见/导出策略。
3. 区域配置：平台默认 + 区域覆盖 + 版本化 + 订单快照 + 灰度回滚。
4. 结算对账：后台可配置的分润/结算周期/冲减/税费发票规则；与既有 `settlement`/`withdraw_record` 明确衔接；虚拟台账 → 真实支付阶段持牌分账与日终对账。
5. 合作方治理：后台独立管理模块配置营业执照/保险/保证金/培训认证/合同签约主体/售后赔付责任等参数与状态。
6. 区域运营：区域工作台、导出审批、工单/争议分派、渠道归因与补贴预算。
7. 平台底座：环境隔离（待拍板恢复/豁免）、异步任务、区域可观测、限流配额与灰度回退。

### 1.2 非目标
- 本阶段不改订单 13 态状态机、金额单位（整数分）、四确认等既有核心规则；不改 `@VERIFIED` 关键逻辑。
- P0 不接真实支付/真实分账；真实资金前必须另行通过法务、财税、支付合规评审。
- 不做多级分销/加盟返佣、跨区域自动调拨、跨平台账户打通。
- 不触及健康时空模块（其独立设计见 `docs/jiankang/`）。
- 不做区域级独立数据库/独立云环境（先用数据范围隔离；物理隔离另行评估）。

### 1.3 成功标准（P0，演练口径）
- **旧客户端与旧订单结算口径零变化**；新增字段对旧读路径不可见；旧订单默认归属默认区域；派生写回 `city_enabled`、权限包装等回归面按 §14 清单验证（不表述为“所有行为零变化”）。
- 区域角色无法读取/写入其他区域或未授权合作方数据（接口级拒绝，非前端隐藏）；区域账号无第二合作方时用夹具测试组织验证隔离。
- 同一订单在「订单—支付流水—`settlement`—`settlement_ledger`—`withdraw_record`—对账单」之间核对平衡；**P0 为 mock/演练口径，差异为 0 不代表可对外真实结算**。
- 区域配置与结算规则版本化发布、可回滚；在途订单按快照结算。
- 区域写操作/导出/调账/资质/状态变更全部留审计。

## 2. 现状与差距（实测证据）

| 差距 | 实测依据 | 影响 |
|---|---|---|
| 配置为全平台全局 | [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L115-L116)：仅 `platform_fee_rate_fen:1000`、`city_enabled:['成都']`；无区域实体/分区/费率/场景/补贴覆盖 | 无法按分区/合作方差异化配置；一改全平台生效 |
| 城市仅为开通判断 | [action_publish.js](file:///c:/zhaoren/cloudfunctions/demand-publish/action_publish.js#L306-L316)：发布按 `city_enabled` 校验 `location.city`；`city` 存于 location（L429） | 无城市内分区、无合作方归属/区域快照；不能按区域/合作方统计与分润 |
| 后台角色为全局三类 | [authz.js](file:///c:/zhaoren/cloudfunctions/admin-action/authz.js#L5-L9)：`R1 超管 / R2 审核 / R3 运营`，无区域/组织数据范围 | 区域人员开号即看全平台；无区域财务/客服/审核角色 |
| 已有按单结算与提现链，但无区域/合作方维度 | `settlement` 集合（`order_id/partner_openid/base_fen/fee_fen/net_fen/state`，[DATA_MODEL.md](file:///c:/zhaoren/docs/DATA_MODEL.md#L100)）、`withdraw_record`（提现记录）、`withdraw_lock`（并发锁）已在 [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L14-L15)、索引 [L65-L66](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L65-L66) 声明 | **不能再说“无结算集合”**：现有 `settlement` 是服务者按单结算事实，新方案必须定义与其映射/去留，避免重复记账；区域分润、平台台账、对账单、提现对账需在此之上扩展 |
| 资金仍为模拟 | [release-zero-checklist.md](file:///c:/zhaoren/docs/runbooks/release-zero-checklist.md) 4.5/4.6 保持 mock；[real-pay-extend-funding-spec.md](file:///c:/zhaoren/docs/specs/real-pay-extend-funding-spec.md) 为真实支付前置设计 | 区域联营真实收费与分润无法闭环；P0 虚拟台账不等于可对外结算 |
| 单云环境共用（阶段 2 暂缓） | [tech-debt-inventory-20261123.md](file:///c:/zhaoren/docs/tech-debt-inventory-20261123.md#L29) P3-60；[env-isolation-spec.md](file:///c:/zhaoren/docs/specs/env-isolation-spec.md#L3)：阶段 2 因计费/商务决策于 **2026-12-13 暂缓**，恢复条件=商务确认后创建 dev 环境并给 `DEV_ENV_ID` | 多区域/多租户代码实施前需先拍板是否恢复环境隔离或书面豁免（见 R-11），不能默认把它当成已定前置 |
| 无区域运营支撑 | admin-web 无区域看板/区域工单/区域营销归因/区域级开关；导出无统一异步任务模型 | 合作方缺少运营、对账与稽核支撑；直接同步导出/对账可能触碰网关/云函数超时（按 §13.3 实测口径） |

## 3. 业务模式与决策台账（R-01~R-12）

### 3.1 已拍板（用户 2026-12-31）

| 编号 | 决策项 | 拍板结果 | 影响/Obligation |
|---|---|---|---|
| R-01 | 区域经营与结算模式 | **A：平台面向用户统一收款，按合同给区域服务商分润**（用户拍板；P0 仅虚拟台账） | 资金通道与合规路径按 R-06/§9.4 落地：**优先持牌支付机构直收+分账**（平台=交易/服务主体收服务费）；法务/财税/支付机构书面确认前不开放真实资金；严禁无真实交易背景资金归集形成二清 |
| R-02 | 区域粒度与多合作方 | **按城市内分区；允许一城多合作方** | `region` 为城市内分区（city_code + 分区/商圈/行政片区），同一城市多个 region、同一 region 可绑定多个 org；需定义同城多合作方路由策略（见 R-10） |
| R-03 | 分润规则 | **平台/区域/服务者比例、结算周期、退款/取消/违约金冲抵、税费与发票主体**均通过后台管理配置 | 设计独立「结算规则配置中心」+ 规则版本 + 订单/支付快照；不写死比例；配置须校验平衡、留审计、可回滚 |
| R-04 | 数据权限 | **区域合作方可见范围（订单明细/用户脱敏信息/投诉）与导出及审批层级，均通过后台管理设置** | 设计「数据可见策略 + 导出审批」配置模块；但**合规红线不可配置放宽**（原始 PII、支付敏感、其他区域、未成年人/健康敏感数据禁导出或仅按法务白名单） |
| R-05 | 结算周期 | 并入 R-03，后台可配置 | 结算周期类型（周结/月结/按单等）、账期起算、确认与付款流程由后台配置；默认示例仅作占位不写死 |
| R-07 | 合作方主体与资质 | **要求营业执照、保险、保证金、人员培训认证；由谁签约、谁承担售后与赔付均需后台独立管理模块设置参数** | 设计独立「合作方管理」后台模块：资质清单/保险/保证金/培训认证/合同签约主体/售后与赔付责任/合同模板版本；参数化配置 + 审核 + 到期提醒 + 证据留档；合同/责任条款须法务确认 |
| R-12 | 推进方式 | **先设计文档立项（不改代码）→ 批准 → P0 实施；先产出《区域联合运营技术方案》（数据模型/权限矩阵/结算对账/接口契约/合规前置）** | 本文件为交付物；批准并完成 P0 详细设计、环境/合规前置拍板后才进入代码实施 |
| R-11 | 环境隔离 | **书面豁免**（用户 2027-01-01 确认十条草案，替代同日「恢复隔离」拍板）：dev 环境暂缓创建（实测新建仅 PostgreSQL 不等价 + 项目未上线无真实用户数据）；P0a/P0b 写库在生产 cloud1 带约束进行（范围点名/批次 ≤500+dry-run/备份回滚/夹具 §43/回读）；提审上线或真实用户数据前自动失效，违反即吊销 | G0-5 已关闭（豁免生效即判据达成）；豁免全文见 [决策台账 v1.5](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md) §1/§4 |

### 3.2 待最终拍板项：按默认假设写入方案（R-06/R-08/R-09/R-10）

> 用户 2026-12-31 指示：**R-06/R-08/R-09/R-10/R-11 改按默认假设写入方案，状态为「默认假设（待最终拍板）」**，不视为已拍板。P0 代码实施前须由用户最终确认（R-06 另需法务/财税/支付机构书面意见）。2027-01-01 用户拍板 R-11（先恢复隔离，同日核实文档型入口不存在后改为**书面豁免**，见 §3.1）；R-06/R-08/R-09/R-10 经用户确认暂不拍板、维持默认假设。R-01~R-05、R-07、R-12 已拍板，见 [决策台账](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md)。

| 编号 | 事项 | 默认假设（已写入方案） | 方案落点 | 不决策后果/可切换点 |
|---|---|---|---|---|
| R-06 | 真实支付与分账合规路径（P1 硬门禁） | **默认假设（待最终拍板）**：优先采用持牌支付机构直收+分账（平台作为交易/服务主体收取服务费，合作方按合同分润）；备选：经法务/财税/支付机构确认后，平台商户号直收并按服务合同分润。两方案均以**不形成无真实交易背景资金归集（二清）**为底线；P0 仍 mock、台账仅演练 | §9.4/§13/§16/§17 | 未拍板/未获书面意见前不开放真实资金/不对外承诺结算；切换备选需重定合规文件与支付接口，不改变台账模型 |
| R-08 | 区域供给策略 | **已拍板（2027-01-01 D-A：按默认假设实施）**：耍伴须完成目标城市/分区认证（培训、背景核验、必要资质/保险），在既有 `partner_profile` 区域扩展字段中维护；跨城市/跨分区默认关闭；区域合作方供给不足时由平台自营池兜底或按 R-10 路由；区域/合作方暂停时隐藏对应供给 | §5.1/§8/§10 | 开放跨区需重定调度、分润、保险与责任归属；切换可通过 `partner_profile` 供给状态与区域配置控制 |
| R-09 | 营销补贴承担与上限 | **已拍板（2027-01-01 D-A：按默认假设实施）**：平台与合作方分设预算池；支持活动/月/券种预算上限、单用户/单日领用上限、总补贴上限；预算耗尽或异常自动熔断；退单原路回冲预算；归因按下单时区域/渠道/合作方固定；反刷单按同设备/同支付/高频/异常地址规则；补贴入台账与对账单 | §5.1/§9/§11.3 | 无预算隔离易超支/刷单；补贴比例与预算上限由后台配置，可随时收紧/停活动 |
| R-10 | 同城多合作方路由策略 | **已拍板（2027-01-01 D-A：按默认假设实施）**：服务端按顺序：①服务分区匹配（用户定位/地址所在城市内分区）→ ②场景白名单 → ③合作方绑定 active、配额未满、资质有效 → ④`priority` 降序；同 `priority` 按 `weight` 份额/轮转（`assignment_cursor/random_seed` 确定性）→ ⑤无可用时平台自营池兜底（`ORG_PLATFORM_SELF`；可按区域配置为拒绝 `REGION_NO_PARTNER`）→ ⑥平台/区域运营可人工改派（`region_assignment_override`，原因+审计）。`routing_mode`（priority/weighted/manual）在 `region_config` 后台可配；配额按 `quota_period` CAS 扣减；用户端不选合作方 | §5.1/§8/§12.2 | 若改用户自选/竞价/按历史评分，需调整订单归属与前端交互；默认策略可通过后台配置切换，不写死在代码 |

## 4. 总体架构与设计原则

```
C 端定位（city/district）
  → regionResolver（服务端：city+district→region_id；校验 region active）
  → regionOrgRouting（分区+场景+状态→候选 org；优先级/权重；平台兜底）
  → regionConfig（平台默认 + 区域覆盖，返回 version）
  → demand/order 写入 region_id、city_code、org_id、config_version 快照
  → payment / settlement（规则版本快照；复用 settlement 服务者结算；
     新台账记录平台/区域分润与调整）
  → statement 对账（合作方/区域维度；提现/退款纳入核对）
  → admin-web（区域数据策略/导出审批/看板/工单/合作方管理）

后台（D-9：首批以 action_region_*.js 并入 admin-action，不改 admin-web 网关）
  → withAdminScope（scope_role + org_id + region_ids）
  → 统一作用域 + 数据策略 + 写操作审计 + 异步任务（export/statement）
```

设计原则：
1. **服务端定归属**：`region_id/city_code/org_id` 只能由服务端按定位/分区/路由规则解析，禁止信任客户端传参。
2. **快照不可变**：需求发布/订单创建/支付完成时固化区域、合作方、配置版本、分润规则版本；后续调价/改规则不倒改历史。
3. **默认区域兼容**：存量数据视为默认区域（成都）；`city_enabled` 保留兼容并明确派生规则（见 §7.2），不再作为新建区域依据。
4. **单一真源**：分润费率以 `region_settlement_rule` 生效版本为真源；全局 `platform_fee_rate_fen` 仅作无区域规则时的历史兼容默认。**服务者按单应得以实核结果为准**：初查 `settlement` 仅见后台读取/导出、未见写入方；实际口径为订单 `partner_income_fen`/`tip_total_fen` 减 `withdraw_record` 提现（P0 详细设计先全量核对写入方；若 `settlement` 有写入按映射处理，若无写入按遗留只读、不用于 P0 对账）。新台账只记平台/区域分润与调整，不重复记服务者应得。
5. **最小权限 + fail-closed**：后台所有查询/写操作必须带 scope 与数据策略；缺 scope、越界、区域未开通一律拒绝。
6. **资金双账**：订单/支付/退款/提现事实与区域台账分离，台账只追加不修改，冲正用反向分录；对账差异专门队列 + 双人复核。
7. **渐进发布**：先加字段/读双轨 → 回填 → 开启区域强制过滤 → 单区域/夹具试点 → 多分区多合作方；每步可回滚。
8. **核心状态机不动**：区域能力以扩展字段、旁路台账与作用域包装实现，禁止改既有 `@VERIFIED` 关键逻辑。

## 5. 数据模型设计（拟增/扩展，未实施）

### 5.1 拟增集合（均为设计拟增，未落地）

| 集合（拟） | 关键字段 | 说明/索引建议 |
|---|---|---|
| `region` | region_id, name, city_code, district_codes[]/area_codes[]（城市内分区）, parent_region_id(可空), geo_policy(可空), status(draft/active/suspended/closed), created_by/at, updated_at | **城市内分区**；一城多 region；`city_code+status`、`district_codes` 索引 |
| `partner_org` | org_id, name, region_city_codes[]/service_city_codes[]（服务范围可经绑定表细化）, contract_no, contract_party（签约主体）, after_sales_party, compensation_party, unified_social_credit_code（加密）, legal_rep（加密）, contact（加密）, settlement_account（加密）, invoice_profile, deposit_required/deposit_fen, insurance_required, training_cert_required, qualification_status, status(applied/reviewing/approved/active/pending_renewal/suspended/rejected/terminated), started_at, ended_at | 统一状态枚举；敏感字段加密；`status`+城市索引；合同/责任主体由后台配置参数并留证 |
| `partner_qualification` | qual_id, org_id, region_id(可空), type(license/insurance/industry/training), cert_no（加密）, issuing_authority, valid_from, valid_to, file_ids[], status(pending/approved/rejected/expired), reviewed_by/at | 资质/保险/培训认证到期提醒；`org_id+type+valid_to` 索引 |
| `region_org_binding` | binding_id, region_id, org_id, status(active/suspended/terminated), priority, weight, scene_whitelist[], capacity_quota, quota_used, quota_period(month/week/custom), assignment_cursor, random_seed, last_assigned_at, effective_from, effective_to, created_by/at | **一城多合作方/一区多合作方**绑定与路由参数；`routing_mode` 归属 `region_config`（非 binding）；配额按 `quota_period` 重置（默认自然月，可配），分配用 CAS/事务更新 `quota_used/cursor/last_assigned_at`；`region_id+status`、`org_id` 索引；变更审计 |
| `region_assignment_override` | override_id, order_id/demand_id, region_id, from_org_id, to_org_id, reason, applicant, approver, status(pending/approved/rejected), created_at | 人工改派单（平台/区域运营申请+审批；不得改已支付/已结算订单归属，需售后改派流程并审计） |
| `region_config` | region_id, version, overrides(object), status(active/archived), effective_from, change_reason, created_by/at | 区域配置版本；`region_id+version` 唯一；禁止改历史 |
| `region_settlement_rule` | rule_id, region_id, org_id, version, rule_name, platform_fee_rate_bp, partner_share_rate_bp, provider_share_mode/provider_rate_bp, share_base(platform_fee/gmv 等), settlement_cycle_type/week/month/per_order, cycle_day, fee_base, rounding_mode, tax_rate_bp, tax_bearer, invoice_issuer(platform/partner/provider), invoice_type, refund_offset_policy(见 §9), cancel_penalty_policy, penalty_allocation, effective_from, effective_to, status(draft/active/archived), contract_ref, created_by/at | **分润/周期/冲抵/税费发票主体唯一配置真源**；后台配置中心；`region_id+org_id+status` 索引；订单/支付固化 `rule_version` |
| `settlement_ledger` | ledger_id, order_id, demand_id, region_id, city_code, org_id, rule_version, biz_type(platform_fee/partner_share/subsidy/refund_reverse/penalty/subsidy_clawback/tax_withholding), direction, amount_fen(>0 整数), currency, status(pending/settled_mock/settled/reversed), idempotency_key, ref_type/ref_id(可指向 settlement), created_at | 区域/平台侧重台账；`idempotency_key` 唯一；`order_id+biz_type` 索引；金额分 |
| `settlement_statement` | statement_id, statement_type(partner/platform), org_id, region_id, period_type/week/month/custom, period_start, period_end, rule_versions[], gmv_fen, refund_fen, platform_fee_fen, partner_share_fen, adjustment_fen, payable_fen, status(draft/confirmed/disputed/paid_simulated/paid/closed), generated_at, confirmed_by/at, paid_ref, simulate_flag | 对账单；合作方/平台分列；P0 只用 `paid_simulated`；`org_id+period_start+period_end+type` 唯一；关闭后不可重算 |
| `settlement_adjustment` | adj_id, statement_id, org_id, region_id, amount_fen, reason, evidence_file_ids[], maker, checker, status(pending/approved/rejected), created_at | 差异/人工调整，双人复核；审计 |
| `export_task`（统一命名，替代原 `settlement_export_task`） | task_id, type(statement/dashboard/ledger/qualification), requester, scope_role, org_id, region_id, filters, fields[], status(pending/running/success/failed/expired), file_ref, expires_at, approve_status(pending/approved/rejected), approver, created_at | **导出与异步生成任务**（网关/函数超时限制，见 §13.3）；`requester`、`status`、`expires_at` 索引 |
| `partner_profile`（既有集合，扩展；不新建独立真源） | 现有字段 + region_ids[], city_code, scene_whitelist[], certification_status, training_records[], background_check_status, cert_valid_to, supply_status, updated_at | **复用既有 `partner_profile`**（openid 唯一索引）扩展供给字段；不再新建 `supply_partner_region` 独立集合（原方案名统一为本行扩展字段）；`region_ids+supply_status+scene_whitelist` 索引；如后续需拆表另行立项 |
| `region_data_policy` | policy_id, org_id(可空=区域), role_scope, version, order_detail_level(full/summary/masked), user_info_level(masked_only/no_contact/deny), complaint_visibility(own_region_masked/deny/read), export_allowed(bool), export_fields[], export_approval_chain[], retention_days, status(active/archived), created_by/at | R-04 后台可配置数据可见与导出审批；合规红线字段不可配置放开；版本化+审计 |
| `region_promo_attribution`（P1） | attr_id, channel_code, region_id, org_id, user_openid, demand_id/order_id, scene, created_at | 渠道归因；`order_id` 索引；与补贴预算联动 |

### 5.2 既有集合扩展（设计拟增字段）
- 需求/订单/支付/退款/评价/工单/审计等增加：`region_id`、`city_code`、`org_id`（归属快照）、`region_config_version`；订单与支付增加 `settlement_rule_version`。新增字段均可空，旧记录缺省走默认区域解析（默认区域成都）。
- **`settlement`（既有集合，真源待实核，初查为遗留只读）**：保留其字段声明；**初查 cloudfunctions 仅见 `admin-action` 读取/导出、未见写入方，实际服务者应得口径为订单 `partner_income_fen`/`tip_total_fen` 减 `withdraw_record` 提现**。P0 详细设计第一步做全量写入核对：若无写入方，按遗留只读保留，不用于 P0 对账、不新增双记；若有写入方，则按 `order_main` 映射并纳入对账。新增可选 `region_id/org_id/rule_version` 仅在确认有写入时补。
- **`withdraw_record`（既有提现）**：保留不动；新增可选 `region_id/org_id`；对账时提现记录按服务者/订单汇总纳入「服务者应得 vs 已结算 vs 已提现」核对，不从零重建提现。
- `admin_accounts`（后台账号集合）：增加 `org_id`、`region_ids[]`、`scope_role`、`status`；**鉴权优先级**：有 `scope_role` 按新作用域，旧账号无 `scope_role` 时按旧 `role` 映射平台级兼容（R1→P_SUPER、R2→P_AUDIT、R3→P_OPS）；两者皆无/非法 → fail-closed。
- 审计集合 `audit_log`：增加 `region_id`、`org_id`、`scope_role`、`target_region_id`、`change_before/after`（敏感字段脱敏）。

### 5.3 迁移与兼容
1. 建默认 city=成都 的默认分区 region（`region_default`，city_code=成都，默认覆盖全市未细分地址），存量需求/订单等回填 `region_id/org_id=默认/平台自营`；分批、dry-run、可回滚；回填前备份。
2. 迁移异常清单：无法解析城市/分区的记录输出 dry-run 异常清单并人工确认映射；禁止静默全部塞默认区域；对已确认白名单外记录走人工补录；回填失败可依据备份与迁移批次回滚（记录批次号、回填前后字段）。
3. 新增字段全部可空；读取兼容 `resolveRegion(record) = record.region_id || legacyCityToRegion(record.location.city) || defaultRegion`。
4. 开启强制作用域前先把默认区域配置版本与默认结算规则建好；旧 `city_enabled` 映射见 §7.2。
5. 索引必须经云端回读验证（代码声明不等于已建）。

## 6. 权限、数据范围与数据策略

### 6.1 角色建议
- **平台级**：`P_SUPER`（全平台超管）、`P_OPS`（平台运营）、`P_AUDIT`（平台审核）、`P_FINANCE`（平台财务）。
- **区域/合作方级**（必须绑定 `org_id + region_ids`）：`R_ADMIN`（区域管理员）、`R_OPS`（区域运营）、`R_REVIEW`（区域审核）、`R_FINANCE`（区域财务，只读/申领导出）、`R_CS`（区域客服）。
- 兼容：旧 `R1/R2/R3` 映射为平台级角色，默认平台范围；新建区域账号必须带范围，不能为 null；`scope_role` 与旧 `role` 的读取优先级见 §5.2。

### 6.2 权限矩阵（设计，核心项）

| 能力 | P_SUPER | P_OPS | P_AUDIT | P_FINANCE | R_ADMIN | R_OPS | R_REVIEW | R_FINANCE | R_CS |
|---|---|---|---|---|---|---|---|---|---|
| 城市/分区/区域状态管理 | ✅ | ✅（按授权） | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| 合作方入驻/资质/保证金/保险/培训认证审核 | ✅ | ✅ | ✅(审核) | ❌ | 提交/查看本区 | ❌ | ✅ 本区审核 | ❌ | ❌ |
| 合作方签约主体/售后赔付参数配置 | ✅ | ✅ | ❌ | ❌ | 查看本区 | ❌ | ❌ | ❌ | ❌ |
| 区域配置读取 | 全量 | 全量 | 全量 | 全量 | 本区 | 本区 | 本区 | 本区 | 本区 |
| 区域配置/结算规则修改与发布 | ✅ | 需授权 | ❌ | 仅结算规则（与财务会签） | 不可改 | ❌ | ❌ | 结算规则配置（按授权） | ❌ |
| 订单/用户查询 | 全量 | 全量 | 全量 | 仅结算所需 | 本区（按数据策略） | 本区（按数据策略） | 本区（审核域） | 仅对账/脱敏 | 本区（工单关联） |
| 退款/争议/扣罚 | ✅ | ✅ | 按审核权限 | ❌ | 申请（按平台授权） | ❌ | ✅ 本区 | ❌ | ❌ |
| 台账/对账单查看 | ✅ | 只读 | ❌ | ✅ | 本区只读 | ❌ | ❌ | ✅ 本区 | ❌ |
| 对账差异调整 | 审批 | ❌ | ❌ | 发起/复核（双人） | 仅查看 | ❌ | ❌ | 发起/复核 | ❌ |
| 数据导出 | 审批/全量 | 脱敏导出 | 审计导出 | 财务导出 | 依数据策略 + 审批链 | 依策略 | ❌ | 依策略+审批 | ❌ |
| 区域暂停/合作方暂停开关 | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |

### 6.3 数据可见策略与导出审批（R-04，后台可配置但有合规红线）
- **配置维度**：按 `org_id`（或区域默认模板）+ `scope_role` 配置 `region_data_policy`（字段级）：
  - 订单明细：`full` / `summary`（仅金额/状态/时间）/ `masked`（默认，隐藏用户联系方式与地址细节）；
  - 用户信息：`masked_only`（昵称脱敏+手机号掩码）/ `no_contact`（无联系方式）/ `deny`；默认 `masked_only`；
  - 投诉/工单：`own_region_masked`（默认）/`deny`/`read`；
  - 导出：`export_allowed`（默认 false/需审批）、`export_fields[]`（字段白名单）、`export_approval_chain[]`（如区域管理员申请→平台运营→平台财务/超管；支持单级或双级审批配置）、导出文件有效期、水印/脱敏规则。
- **不可配置放宽的合规红线**：原始身份证号/证件照片、原始手机号（只能脱敏或平台客服代联系）、支付密钥/凭证、其他区域/合作方数据、**未满 18 周岁未成年人数据（禁导出，另走法定监护人流程）**、健康/医疗/生物特征等敏感信息、原始附件下载；任何导出均不得包含上述字段；违者接口拒绝对应字段。**18–22 岁按附录 A#10 仅单笔 200 元上限，不作敏感分类，但导出仍按数据策略脱敏**。
- **默认安全预设**：P0 默认 `summary/masked_only/own_region_masked/export_allowed=false`；开放导出需平台超管审批并留审计；每次导出记录申请人、角色、字段/筛选、行数、审批人、下载时间。**未完成隐私政策改版（含区域合作方接收方清单）、用户告知同意与平台↔合作方 DPA 前，不向区域合作方开放用户信息/导出**。
- **配置执行**：配置写入 `region_data_policy` 后由云函数在查询投影/导出生成时强制裁剪；前端仅展示裁剪后的字段；配置变更审计+版本化+可回滚。

### 6.4 执行机制
- 新增 `_shared/admin_scope.js`（拟）：`resolveScope(token)` 返回 `{admin_id, scope_role, org_id, region_ids, is_platform}`；`assertScope(scope, resource_region_id, org_id, permission)`；`scopeFilter(scope)` 注入查询条件；`applyDataPolicy(scope, rows, policy)` 做字段裁剪（与 `region_data_policy` 联动）。
- 所有后台读/写/导出入口强制包一层 `withAdminScope`；无 scope/类型异常 fail-closed。
- **`_shared` 交付纪律**：`admin_scope.js`、`region.js`、`region_timeout` 等规范源按现有 `_shared` 机制同步至各云函数本地副本，并执行现有 `sync-*.ps1`/`check-shared-sync` 与 SHA 清单校验；不得只改单函数副本。
- 写操作审计统一字段：操作者、角色、org/region、目标类型/ID、变更前后摘要（敏感字段脱敏）、原因、请求 ID。
- 账号生命周期：平台超管创建/停用/改角色；停用立即失效会话；导出另需审批单与审计。

## 7. 区域化配置与策略

### 7.1 分层与解析
- 解析函数：`getEffectiveRegionConfig(region_id, at)` = 平台默认（全局 `admin_config`）⊕ `region_config.active` 最新版本；返回 `{config, version}`。
- **后台可配置白名单（键名为实际口径）**：`scene_list`（区域启用场景子集）、`rate_min_fen`、`rate_max_fen`、`scene_default_rate_fen`、`publish_distance_max_km`、`take_distance_max_km`、超时/取消策略、服务分区/`district_mapping`、`routing_mode`（priority/weighted/manual）、`capacity_quota_period`、区域公告/客服路由。禁止覆盖安全/鉴权/全局合规开关。**分润/结算周期/冲抵/税费发票主体不放入通用覆盖，而由 `region_settlement_rule` 专用配置中心管理（见 §9）。**
- 发布流程：校验 schema → 版本号递增 → 置 active（旧版本 archived）→ 写审计（原因）→ 支持回滚到指定历史版本（生成新版本而非改历史）。
- 快照规则：需求/订单保存 `region_config_version` 与 `settlement_rule_version`；结算按订单/支付时固化的规则版本计算，不因后续改配置而变。

### 7.2 与现有 `city_enabled` 关系
- 单一真源改为 `region` 表（city_code + district/area + status=active）；`city_enabled` 仅保留旧客户端/旧代码兜底，值由区域启停变更时**派生写回**（由区域状态变更 action 调用现有配置写入口+审计，同步失效配置缓存 `config_cache`/`invalidateConfigCache` 口径）；禁止运营再手改全局 `city_enabled` 来开新城，后台入口提示改由区域管理操作。
- 兼容：旧客户端只识 `city_enabled` 时提示不变；新逻辑解析失败用 `REGION_NOT_FOUND`/`REGION_DISABLED`，并映射旧 `publish_city_disabled` 文案。

## 8. 交易归属、同城多合作方路由与供给调度

1. **发布需求**：服务端由 location（city/district/坐标）→ 候选 `region` → 校验 region active + 城市开通；写 `region_id/city_code/config_version` 快照；禁止前端传 region/org 覆盖。
2. **同城多合作方路由（R-10，默认假设·待最终拍板）**：`region_org_binding` 配置分区+场景+优先级/权重/配额/状态；服务端顺序：**分区映射（精确区县/街道码优先→城市默认区；重叠配置在发布时校验拒绝）** → 场景白名单 → 绑定 active、`quota_used<capacity_quota`、资质有效 → `priority` 降序 → 同优先级按 `weight` 份额/轮转（`assignment_cursor/random_seed` 确定性）→ 无可用按区域配置走平台自营池（`org_id='ORG_PLATFORM_SELF'` 哨兵）或返回 `REGION_NO_PARTNER`。`routing_mode`（priority/weighted/manual）在 `region_config` 配置；配额按 `quota_period` 重置（默认自然月，可配），分配用事务/CAS 防并发超发；用户端不选合作方；运营可人工改派（写入 `region_assignment_override` 改派单，申请+审批+原因+审计），不得修改已支付/已结算订单归属。
3. **创建订单**：继承需求 `region_id/city_code/org_id` 快照；订单不可变更归属；后续支付/退款/评价/提现全链路继承。
4. **接单/匹配**：接单校验耍伴属于订单区域/分区且在既有 `partner_profile` 区域扩展字段 active + 培训认证有效；跨区域默认拒绝；平台代操作留审计。
5. **区域暂停/关闭语义**：`suspended` 阻止新发布/接单/新单，允许履约中完成、取消、退款、争议与结算；`closed` 只读、禁止新交易；暂停填原因并通知区域角色；合作方暂停/终止同步影响其 `region_org_binding` 状态（在途单走完，见 §10）。
6. **C 端体验**：区域未开通/暂停/无合作方碍用当前入口文案明确提示；不新增 tabBar，不破坏现有入口。

## 9. 结算、分账与对账（核心）

### 9.1 与既有 `settlement` / `withdraw_record` 的关系（必须对齐）
- **服务者侧**：`withdraw_record`/`withdraw_lock` 仍为服务者提现真源；服务者应得以订单 `partner_income_fen`/`tip_total_fen` 减提现为准（初查 `settlement` 仅见后台读取/导出，未见写入方；P0 详细设计先全量核对：无写入则视为遗留只读，不用于对账；有写入则按订单映射并纳入对账，P0 不重建、不双记）。
- **平台/区域侧**：新增 `settlement_ledger` 记录区域/平台分润、补贴、税费预提、退款冲回、违约金分摊、人工调整；服务者应得不在台账重复入账，以 `ref_type='settlement', ref_id` 关联。
- **唯一对账清单**（P0/P1 可验收性见 [最终执行方案 §4](file:///c:/zhaoren/docs/specs/region-joint-operation-final-execution-plan-v1.0.md)；P0 无真实支付流水）：
  1. 订单金额 = 用户实付 + 优惠/补贴（按出资方拆分）（P0 mock 可核对）；
  2. 用户实付 = 支付流水（**仅 P1 真实资金可验收**，P0 不作为验收项）；
  3. 服务者应得 = 订单 `partner_income_fen`+`tip_total_fen` 按规则应得；已提现（`withdraw_record`）核对差额（P0 mock 可核对）；如 `settlement` 确认有写入则并入映射；
  4. 平台/区域分润台账（`settlement_ledger`）汇总与对应 `settlement_statement` 一致（P0 演练可核对，`paid_simulated`）；
  差异均进入 `settlement_adjustment`/异常队列，禁止直接改历史分录/对账单。

### 9.2 规则配置中心（R-03，后台可配置）
- `region_settlement_rule` 由后台“结算规则配置”管理，按区域/合作方/合同版本配置：
  - 比例：`platform_fee_rate_bp`、`partner_share_rate_bp`、`provider_share_mode/provider_rate_bp`；必须校验合计与基数（`share_base`：订单 GMV / 平台佣金等），异常拒绝发布；
  - 结算周期：周/月/按单、结算日、订单完成/确认起算、冻结期（如售后期）；
  - 退款/取消/违约金冲抵：`refund_offset_policy`（冲减顺序：平台费用→区域分润→服务者应得，或按配置；全额/比例）、`cancel_penalty_policy`、`penalty_allocation`（各主体承担比例）、已结算后的反向冲正规则；
  - 税费与发票主体：`tax_rate_bp`、`tax_bearer`、`invoice_issuer`（平台/合作方/服务者）、`invoice_type`；开票与税务需法务/财税确认（R-06 前置）；
  - 生效期与版本：`effective_from/to`、`status`、`contract_ref`；发布需校验 + 审计 + 可回滚（生成新版本）；**平台全局 `platform_fee_rate_fen` 仅作无区域规则时的缺省，不覆盖已生效的区域规则**。
- 订单/支付创建时取生效版本并固化 `rule_version`；后续修改只影响新单；已生成台账采用原版本。

### 9.3 P0 虚拟台账（演练口径，非真实结算）
- 明确标注：**P0 支付仍为 mock，所有台账/对账单为演练/内部验证，不得对外作为结算凭据或收益承诺**；对账单 P0 终态为 `paid_simulated`，UI 和接口字段带 `simulate_flag=true`。
- 订单完成生成台账分录（平台佣金/区域合作方分润/补贴/税费预提）；退款/取消/违约金/补付生成反向或调整分录，不改原分录；幂等键 `order_id + biz_type + ref_id`。
- 对账单状态：`draft → confirmed → disputed? → paid_simulated`（P0）；`disputed` 可由确认前/确认后发起，进入调整单双人复核；关闭后不可重算，更正以新版本/调整单处理；P1 真实资金时增加 `paid`（由持牌支付回执/流水确认）。
- 对账任务：日终/周期任务按 §9.1 口径输出差异；P0 演练数据用夹具订单覆盖完成/取消/退款/部分退款/违约金/补贴场景。

### 9.4 P1 真实支付与分账（硬门禁）
- 接入前必须完成：R-06 法务/财税/支付机构方案确认；商户/主体资料；持牌支付机构直收/分账或平台经营主体收款后按服务合同分润的合规方案；隐私与 DPA；税务/发票流程。**严禁无真实服务交易背景的资金归集/转付形成二清**。
- 接入后同一台账模型：支付流水/分账单号关联台账；日终对账；退款原路/分账冲正；对账单 `paid` 以支付回执为准；结算付款与提现依赖既有提现/打款合规流程，不从零自建未审计打款通道。

### 9.5 平衡式与场景分录对照（示意，具体以后台配置为准）
- 完成单：`可分配总额 = 用户实付 + 平台补贴 + 合作方补贴`；`可分配总额 = 服务者应得(settlement.net/gross 口径匹配) + 平台佣金 + 区域分润 + 代扣税费 − 冲减项`（按 `share_base` 与税费主体配置校验，合法且无负值）。
- 场景表（必须在单元测试固化）：

| 场景 | 处理要点 | 台账动作 |
|---|---|---|
| 完成结算 | 按快照规则分平台/区域/服务者/税费 | 新增 platform_fee、partner_share、tax、关联 settlement |
| 取消（未接单/未支付） | 无服务费，无台账 | 无或只记平台事件 |
| 取消（已接单已支付） | 按取消策略扣违约金与退比例 | 原分录反向/冲减 + penalty 按 `penalty_allocation` |
| 全额退款 | 原路退回，已结算则追回 | 台账反向，服务者 settlement 冲正/发起追回 |
| 部分退款/售后 | 按配置退还比例与冲抵顺序 | 反向分录金额 = 退款×规则；保留原分录 |
| 补贴/优惠券 | 区分平台出资/合作方出资；退单回冲预算 | subsidy 入账/反向；预算池回冲 |
| 爽约/扣罚 | 按责任与配置分摊 | penalty 分录；信用分/申诉按既有规则 |

- 精度：金额全部整数分；比例基点；舍入模式 `rounding_mode`（余数归属明确配置，单测覆盖边界）。

## 10. 合作方管理独立后台模块（R-07）

> 用户要求：合作方主体与资质要求营业执照、保险、保证金、人员培训认证；签约主体、售后与赔付责任由后台独立管理模块设置参数。本方案在 admin-web 新增「合作方管理」模块（区域联营配置与审核中心）。

- **模块功能**：
  1. 合作方主体列表/详情：基本信息、服务城市/分区（`region_org_binding`）、状态；
  2. 资质管理：营业执照、法人/联系人（加密）、行业资质、保险单（到期提醒）、培训认证记录、背景核验、保证金（金额/流水/退还/扣罚）、结算账户（加密）、发票信息；
  3. 参数配置中心（按平台模板 + 合作方/区域覆盖，版本化）：`qualification_required[]`（执照/保险/行业资质/培训认证/背景核验）、`deposit_required/deposit_fen`、`insurance_required/min_coverage`、`training_cert_required`、`contract_party`（签约主体）、`after_sales_party`、`compensation_party`、`after_sales_sla`、`penalty_cap`、`insurance_claim_process`、合同模板版本与电子签记录；参数变更审计、发布需平台超管/授权法务/Ops 会签（按后台配置审批链）；
  4. 状态机与开关：统一枚举 `applied → reviewing → approved → active → suspended/terminated`；资质到期/未续保 → `pending_renewal`（限制新单，不追溯已履约单）；`rejected` 终止申请；区域/合作方暂停触发 binding 停用；所有迁移 CAS+原因+审计。
  5. 终止处置 SOP（系统化待办）：停新单 → 在途单按合约完成/改派 → 结算冻结期（默认可配置，覆盖售后期）→ 已确认应付→保证金按合同退还或扣罚（双人复核）→ 发票/结算结清 → 数据交还/删除依 DPA 与法务时限；全程留审计与导出清单。
  6. 合同/责任模板：签约主体（由哪个主体与用户/服务者签约）、售后/赔付责任方与上限、争议仲裁与保险理赔流程；模板条款须法务确认，系统只管理版本与签署证据，不替代法务审核。
- **与既有规则关系**：合作方管理不替代平台现有审核/风控/信用分；涉及线下安全/保险/行业资质要求法务与合规确认；医疗陪诊/健康等场景另按健康合规方案与法务意见执行。

## 11. 区域运营工作台、工单与营销

### 11.1 区域看板与导出（统一异步）
- 指标：有效需求、成单率、完成率、GMV、取消/退款、投诉率、SLA、供给饱和度、分润/补贴支出、合作方考核分（含按城市内分区/合作方维度）。
- 维度 `region_id/city_code + org_id + 时间`；平台看全局，区域按 scope+数据策略脱敏；默认不展示原始 PII。
- **异步任务**：所有导出/看板重查询（大时间范围聚合）/对账单生成走 `export_task`/任务集合；接口返回 `task_id`，轮询获取状态与短期签名下载链接；**按现网网关/云函数超时实测口径执行（复审实测网关约 15s/14.5s、函数约 20s，实施前用现网配置复测）**；单请求同步处理目标 ≤8s 留余量，超大数据分页/分片异步执行，禁止同步一把梭。
- P0 即加导出频控/配额（每账号/每小时次数上限、并发上限、文件过期时间）防滥用。

### 11.2 工单/客服/争议路由与 SLA（可配置）
- 现有工单/客服/争议事件增加 `region_id/city_code/assigned_org_id/routing_level`；路由：区域客服 → 区域管理员 → 平台运营/客服，按区域/合作方配置；跨区域不可见（平台角色除外）。
- **SLA 默认模板（后台可配置，需运营拍板最终值）**：首次响应 ≤2 小时（工作时间）、争议受理 ≤24 小时、平台升级 ≤48 小时、结单/答复 ≤72 小时；超时提醒/升级/考核扣分规则可配置并审计。

### 11.3 营销归因与补贴（P1，后台可配置）
- 渠道码/二维码/邀请链接绑定 `region_id/org_id`；下单归因写入 `region_promo_attribution`；补贴/优惠按平台/合作方预算池扣减并设上限熔断；退单自动回冲；反刷单校验（同设备/同支付/高频/异常地址）并留审计；频控与预算消耗看板。

## 12. 接口契约草案（拟增，实施前另出正式 API 契约）

### 12.1 云函数与 action 归属
- **后台接入（D-9 已按建议拍板：首批并入 `admin-action`，不改网关）**：区域联营后台 action 以新增 `action_region_*.js` 文件并入既有 `admin-action`（城市/分区/区域、合作方与资质、数据策略、区域配置、结算规则、台账/对账单/调整、区域看板/导出、合作方管理参数），复用后台会话与 `_shared/admin_scope.js`；**不改 admin-web 网关路由**（网关硬编码代理 `admin-action`；独立 `region-admin` 需改网关，属高风险，另行批准）；**所有导出/对账生成/大聚合走异步任务**（§11.1），不在同步请求内完成。
- **拟增 `region-timer`**（可选，或复用现有定时器但需评估拆分/超时）：结算周期生成对账单、对账任务、资质/保险到期提醒、迁移回填批次；若复用现有 `order-timer` 必须评估文件体积与网关/函数超时限制，优先独立轻量定时器。
- **扩展现有云函数**：`demand-publish`、`order-create`、`order-action`、`payment-mock`（或未来 `payment`）、`order-timer`、`admin-action` 接入 `_shared/region.js`（解析/快照/作用域）与 `_shared/admin_scope.js`；**不改既有 action 语义与状态机**。
- **C 端**：区域/合作方解析在服务端完成；C 端不暴露可越权的 region/org 传参；仅按服务端返回的可用区域提示。
- **`_shared` 变更**：规范源统一放 `cloudfunctions/_shared`，经现有 `sync-*.ps1` 同步至各函数副本并过 `check-shared-sync`/SHA 校验；交付步骤列入 P0 任务与 DoD。

### 12.2 核心 action 清单（草案）

| 域 | action（草案） | 鉴权/作用域 | 幂等/并发 | 说明 |
|---|---|---|---|---|
| 区域 | region_list / region_get / region_create / region_update / region_set_status | 平台角色（P_SUPER/P_OPS） | status 变更 CAS+原因 | 创建/暂停/关闭；写审计；触发 `city_enabled` 派生与缓存失效 |
| 合作方绑定 | region_org_bind / region_org_unbind / region_org_set_status / routing_config_set | 平台/区域按矩阵 | CAS+审计 | 一区多合作方绑定、优先级/权重/配额/路由策略 |
| 合作方管理 | partner_org_apply / partner_org_review / partner_org_set_status / partner_qualification_submit / partner_qualification_review / partner_manage_config_set / partner_contract_set | 平台审核/区域提交 | 审核 CAS；资质到期任务；参数版本化 | 独立管理模块（R-07）；参数变更审计、会签 |
| 数据策略 | data_policy_get / data_policy_set / export_task_create / export_task_list / export_approve / export_download | 平台/区域按矩阵 | 配置版本 CAS；导出审批防双批 | R-04；合规红线硬编码校验不可放宽 |
| 配置 | region_config_get / region_config_set / region_config_publish / region_config_rollback | 平台配置权限 + 区域读 | version CAS；禁止改历史 | 版本化/审计/回滚 |
| 结算规则 | settlement_rule_get / settlement_rule_set / settlement_rule_publish / settlement_rule_rollback | 平台财务/超管（按授权） | rule_version 单调递增；校验平衡 | R-03 后台可配置比例/周期/冲抵/税费发票 |
| 台账/对账 | ledger_list / statement_generate_async / statement_task_poll / statement_get / statement_confirm / adjustment_request / adjustment_approve | 财务角色（双人）+区域只读 | 任务幂等 + 唯一约束 | generate 异步（网关/函数超时缓解，§13.3）；差异双人复核；P0 `paid_simulated` |
| 区域看板 | region_dashboard / dashboard_export_async | 区域/平台按矩阵 | 查询缓存 + 导出任务 | 大范围聚合异步/缓存；频控 |
| 工单 | ticket_route / ticket_list（扩展现有） | 区域角色 | — | 区域分派、SLA/升级 |
| 营销（P1） | promo_code_create / attribution_bind / subsidy_budget_set | 平台/区域按权限 | 预算扣减 CAS | 防超支/回冲 |
| C 端 | 发布/接单/订单/支付/退款既有 action + region 上下文 | 用户会话 + 服务端区域 | 沿用现有 | 不新增用户可传 region/org 参数 |

### 12.3 错误码（新增，示意）
`REGION_NOT_FOUND`、`REGION_DISABLED`、`REGION_CITY_DISABLED`、`REGION_NO_PARTNER`、`CROSS_REGION_FORBIDDEN`、`SCOPE_FORBIDDEN`、`DATA_POLICY_FORBIDDEN`、`CONFIG_VERSION_CONFLICT`、`SETTLEMENT_RULE_MISSING`、`SETTLEMENT_RULE_CONFLICT`、`SETTLEMENT_RULE_UNBALANCED`、`STATEMENT_CLOSED`、`STATEMENT_NOT_BALANCED`、`LEDGER_IDEMPOTENT_CONFLICT`、`QUALIFICATION_EXPIRED`、`EXPORT_PENDING_LIMIT`、`EXPORT_FORBIDDEN_FIELD`。均需前后端文案映射与错误码测试；不得用 toast 吞错。

## 13. 平台底座与可运维性

1. **环境隔离（R-11 已拍板 2027-01-01：书面豁免）**：dev 云环境**暂缓创建**——2027-01-01 实测 IDE 云开发控制台 v2.0.5 新建环境固定 **PostgreSQL**（与生产 cloud1 文档型集合 API 不等价，个人版 ¥19.9/月起），且官方公告 2026-10-30 起全渠道新建环境不再提供文档型选项（文档型 dev 入口不存在），叠加项目未上线、无真实运营数据；用户确认**书面豁免十条**：P0a/P0b 写库型开发在生产 cloud1 带约束进行——写库范围按 P0 详细设计批准版点名（未列明拒绝、存量字段语义禁改/存量数据禁删）、迁移批次 ≤500 + dry-run 影响清单核对、每写库 PR 备份+回滚点+回读核验、夹具 §43 前缀+点名注册+清理回读、配额纪律不放宽；**豁免于提审上线或真实用户数据产生前自动失效，违反任一条款即吊销并冻结写库开发**（全文见 [决策台账 v1.5](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md) §4 G0-5；G0-5 已关闭）。参考 [env-isolation-spec.md](file:///c:/zhaoren/docs/specs/env-isolation-spec.md#L3) 与 P3-60（后续如建 PG dev 须先评估不等价影响，不得默认视为等价隔离）。**数据库选型（D-11，2027-01-01 用户拍板）**：延续文档型数据库、与生产 `cloud1` 保持一致，不迁移 PostgreSQL；区域联营拟增集合均按文档型集合设计。
2. **区域观测**：按 `region_id/org_id/city_code` 聚合调用量、错误率、业务指标、配额消耗；日志/告警带 `request_id/region_id`；配额阈值预警（基础套餐约 20 万次/月为历史估算，需按真实用量复算）。
3. **异步与网关限额**：所有导出/对账/批量任务走异步；**复审实测网关约 15s/14.5s、云函数超时约 20s（实施前用现网配置复测；旧文 3s/12s 作废）**；同步请求目标 ≤8s 留余量，长任务分片执行并记录进度。
4. **灰度与开关**：区域级 `region_enforcement` 开关（影子读→强制过滤），按 region 白名单灰度；问题可回退旧行为（数据保留新字段）。
5. **权限与数据合规**：敏感字段加密/脱敏沿用现有口令；合作方人员与平台人员账号分离；`region_data_policy` 配置与导出审计定期巡检；DPA 与数据交还/删除条款落地。
6. **备份恢复**：区域/合作方/台账/对账单/任务集合纳入全量备份；恢复演练须验证台账/对账单与 `settlement` 一致；对象存储异地通道未接入另行规划。
7. **容量与配额评估（待实测）**：区域看板/导出/对账任务增加数据库读写与函数调用；按 P0 试点规模做调用量/存储/索引配额预算与告警，不凭历史估算放量；严禁在配额不足 1 万时并行触发写/部署。

## 14. 测试与验收设计

| 类别 | 用例/验收点 | 验证通道 |
|---|---|---|
| 区域解析与分区 | 成都某分区开通；未配置区域/分区 `REGION_NOT_FOUND`；暂停区域发布被拒；同城两分区路由不同 org | 单测 + 契约测试 |
| 同城多合作方路由 | 分区+场景匹配到不同 org；优先级/权重切换；无合作方走平台兜底或拒绝；人工改派留痕 | 单测 + 后台 UAT |
| 数据隔离 | 用夹具 `REGION_TEST_A/B`、`ORG_TEST_1/2` 造数；A 区域/合作方账号查/改/导出 B 区域与合作方数据全部拒绝；平台角色可跨区 | 契约/越权单测 + 后台 API |
| 数据策略与导出 | 区域角色看不到原始手机号/身份证/健康敏感字段；导出需审批、字段白名单、过期链接、水印/审计；未批不可导出 | 单测 + 后台验收 |
| 角色权限 | 区域财务不能改价/退款；区域审核不能改配置；停用账号会话立即失效；旧 role 兼容路径与 `scope_role` 优先级 | 单测 + 后台 UI |
| 配置与规则快照 | 下单后改区域费率/场景/分润规则，旧订单按旧版本展示与结算，新订单按新版本；配置发布/回滚/审计 | 单测 + 后台回归 |
| 结算规则配置 | 比例合计校验、基数/舍入、结算周期切换、税费/发票主体、退款/取消/违约金冲抵各配置组合；非法规则拒绝发布 | 契约测试 + 财务抽检 |
| 台账与既有结算 | 完成/取消/退款/部分退款/违约金/补贴/爽约各生成分录；复核 `settlement`/`withdraw_record` 不重复记账；幂等重放不双记；对账差异入队列 | 自动对账测试 + 人工抽检 |
| 对账单状态机 | P0 `draft→confirmed→disputed→paid_simulated`；`closed` 不可重算；调整双人复核；`simulate_flag=true`；P1 `paid` 以支付回执 | 自动测试 + 财务复核 |
| 合作方状态与终止 | 入驻审核、资质/保险到期 `pending_renewal`、暂停、终止 SOP（停新单/在途/冻结结算/保证金/数据交还）全链路 | UAT + 单测 |
| 异步任务/超时限额 | 大导出/对账生成返回 task_id，轮询完成；同步接口在网关超时内留余量（按 §13.3 实测口径）；超时/重试/幂等 | 单测 + 环境实测 |
| 迁移与回滚 | 旧数据回填默认区域/分区 dry-run 输出异常清单；可回滚；旧订单无回归 | 迁移脚本测试 + 备份恢复演练 |
| 成都旧流程回归 | 发布→接单→四确认→支付 mock→履约→评价→提现 mock 全链路无变化；iOS/Android 真机 | `verify:offline` + 双端真机 |
| 青少年/敏感保护 | 18–22 岁单笔上限（附录 A#10）与未满 18 周岁/健康数据禁导出在区域角色下仍生效；隐私告知同意/DPA 未完成不开放区域用户数据 | 单测/越权测试 |
| 真实支付（P1） | 持牌分账/沙箱、日终对账、退款冲正、异常回调补偿；未过评审核验不上线 | 支付方沙箱 + 财务复核 |
| 性能/配额 | 区域看板/导出并发、批量结算任务耗时、配额用量；频控生效 | 压测/演练（待补） |

门禁纪律：实施时每步遵守 `npm run verify:offline`、`verify:attest`、真机验收与部署前后回读；文档同步 `check-doc-links.js`；不得以单段绿代替全链绿。

## 15. 分期计划（无工期承诺，以验收门槛控制）

### P0：单区域/分区试点最小集（不涉真实资金）
**前置**：R-01/R-02/R-03/R-04/R-05/R-07/R-12 已拍板；R-11 已拍板**书面豁免**（2027-01-01 十条草案生效，G0-5 已关闭：写库型开发在生产带约束进行，豁免于提审上线/真实用户数据前自动失效）；**R-06/R-08/R-09/R-10 为默认假设（待最终拍板，P0 代码实施前须确认）**；法务/财税/合规边界确认（P0 不做真实分账）；P0 详细设计获批；**按最终执行方案拆 P0a（主数据+权限+迁移+回归）与 P0b（演练对账+合作方管理+看板运营），各自独立出口门槛**。
**交付**：
1. `region`（城市内分区）、`partner_org`、`partner_qualification`、`region_org_binding`、`region_config`、`region_settlement_rule`、`region_data_policy` 主数据与版本化；
2. `admin_scope` 作用域、区域/合作方角色与数据策略、账号生命周期、导出审批/任务集合；
3. 需求/订单/支付/退款区域与合作方快照、迁移回填（含异常清单与回滚）与旧流程兼容；
4. 与既有 `settlement`/`withdraw_record` 对齐的虚拟台账 + 对账单（`paid_simulated`）+ 差异/调整双人复核（演练口径）；
5. 合作方管理独立后台模块（主体/资质/保险/保证金/培训认证/签约主体/售后赔付参数、状态机、终止 SOP）；
6. 区域看板/导出异步任务/工单路由与可配置 SLA；
7. 夹具 `REGION_TEST_A/B`、`ORG_TEST_1/2` 隔离/越权/对账/迁移/旧链路回归测试与双端真机验证。
**出口门槛**：跨区/跨合作方零泄漏（含夹具）；唯一对账清单（§9.1，P0 可核对项）演练平衡；成都既有链路无回归；数据策略/导出审批生效；真机通过；审计可追溯；无未解释差异。
**不做**：真实资金结算、对外承诺分润收益、营销补贴（P1）。

### P1：多分区/多合作方复制与真实资金
**前置**：R-06 真实支付与持牌分账合规路径过法务/财税/支付机构评审；税务/发票/合同模板；第二/更多合作方完成入驻并绑定分区；环境隔离已恢复或书面豁免；容量与配额评估通过。
**交付**：真实支付/分账与日终对账、对账单 `paid` 与付款流程、保证金扣罚/退还、发票与结算单导出；区域供给池与按分区调度、区域营销归因/补贴（R-09）、工单/争议 SLA 考核、区域监控告警、灰度回滚。
**出口门槛**：真实支付沙箱/小额实单对账通过；资金不经无背景归集；多分区/多合作方隔离复核；合规文件齐备。

### P2：规模化运营
合伙人自助门户、开放 API/SaaS 授权、自动对账与异常预警、财务 BI、区域风控与反刷单模型、预算自动化；如在分区内继续增加合作方/引入竞争机制，按 R-10 扩展路由策略。

## 16. 风险台账与合规边界

| 风险 | 等级 | 说明 | 缓解 |
|---|---|---|---|
| 二清/资金归集 | 高 | 平台先收后付可能触及二清；分润税务责任不清 | R-06 法务/财税/支付评审为 P1 硬门禁（责任人/判据/截止日见决策台账 §4；未关闭不开放真实资金）；优先持牌直收+分账；P0 不涉真实资金 |
| 跨区域/跨合作方越权 | 高 | 页面隐藏但接口可绕；一城多合作方增加隔离维度 | 云函数强制 scope+数据策略、默认拒绝、夹具越权测试、审计；导出审批 |
| 订单主链路回归 | 高 | 区域/合作方字段侵入需求/订单/支付/退款/状态机 | 仅加字段与包装层，不改状态机语义；快照+CAS；全链路回归与双端真机 |
| 配置/规则漂移与在途订单错算 | 中高 | 区域改价/改分润影响历史单 | 版本化配置/规则 + 订单规则快照 + 回滚 + 单一真源 |
| 合作方资质/线下安全/保险/赔付 | 中高 | 资质过期、保险未落地、线下纠纷责任；用户要求后台管理参数 | 合作方管理模块参数化+审核+到期提醒+保证金；合同/售后/赔付模板法务确认；不替代法定资质与保险 |
| 特许经营/加盟合规 | 中 | 区域授权若构成加盟需备案与信息披露 | 法务出具模式定性后再锁合同/授权；避免“加盟/保底收益”承诺 |
| 单云环境 | 中高 | 测试/生产混用放大区域配置与结算误操作 | R-11 已拍板书面豁免（十条生效，G0-5 已关闭）+约束缓解；实施前落决策记录 |
| 对账/结算错账 | 高 | 退款、取消、扣罚、补贴、既有 settlement/提现交叉；`settlement` 写入真源待实核 | 只追加台账、幂等+CAS、唯一对账清单（P0/P1 分列）、差异双人复核、备份恢复演练；P0 先完成结算真源核对 |
| 网关/函数超时 | 中高 | 导出/看板/对账生成超时失败（复审实测约 15s/20s，实施前复测） | 异步任务 + task 集合 + 分片 + 频控 |
| 合规责任人/告知同意/保证金存管/特许经营缺位 | 高 | 复审 v2：DPA/隐私告知同意、保证金性质与存管、特许经营定性/备案、责任人判据时限缺失 | 合规门禁台账（角色/判据/截止日）；未完成隐私改版+DPA 不开放区域用户信息；保证金专户/存管；法务定性前禁用“区域授权/合伙人”对外宣传 |
| 配额/成本 | 中 | 看板/导出/批量结算增加调用与 DB 开销 | 异步/缓存/区域指标聚合/配额告警；试点前复算；配额不足禁并行写 |
| 发票/税务/保证金/仲裁规则缺失 | 中高 | 主体/税负/退还/扣罚/争议处理不清 | 财税/法务先出合同与开票口径并写入规则字段；保证金/扣罚双人复核 |
| 未成年人/敏感信息导出风险 | 中 | 区域导出可能带出青少年/敏感字段 | 合规红线字段不可配置放宽；区域字段白名单；越权/导出测试 |
| 健康/医疗相邻合规 | 中高 | 若区域合作含陪诊/健康，涉及敏感信息与资质 | 另按健康时空合规方案与法务意见执行；未过不上线 |
| 数据委托/终止后数据交还 | 中 | 合作方退出后数据删除/交还责任不清 | DPA 条款、终止 SOP、审计导出清单、法务时限确认 |

## 17. 待用户拍板与外部确认（实施前）

> 说明：用户 2026-12-31 指示 **R-06/R-08/R-09/R-10/R-11 改按默认假设写入方案，状态为「默认假设（待最终拍板）」**；2027-01-01 用户拍板 R-11=书面豁免（十条草案生效，G0-5 已关闭），R-06/R-08/R-09/R-10 经确认暂不拍板、维持默认假设（见 §3.2 与 [决策台账](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md)）；以下保留**最终拍板/外部确认与手动操作项**：R-06 法务/财税/支付机构书面意见、R-08/R-09 默认参数按运营/财务模板落地。

1. **R-06 真实支付与分账合规路径**（P1 硬门禁）：法务/财税/支付机构意见；责任人、完成判据、逾期后果。
2. **R-08 区域供给策略**：默认耍伴区域认证/跨区关闭，是否开放跨区。
3. **R-09 营销补贴**：预算承担、上限、熔断与回冲规则。
4. **R-10 同城多合作方路由策略**：默认自动分配+优先级/权重+平台兜底，是否需用户自选/竞价；后台配置项最终范围。
5. **R-11 环境隔离**：已拍板（2027-01-01）**书面豁免**并生效（G0-5 已关闭）：dev 环境暂缓创建，P0a/P0b 写库在生产带约束进行；豁免于提审上线/真实用户数据前自动失效。
6. **结算规则默认值**：平台/区域/服务者比例、结算周期、税费/发票主体、退款/取消/违约金冲抵默认模板（后台可改，但 P0 需初始值）。
7. **数据策略默认值**：区域角色默认订单/用户/投诉可见级别、导出审批链（如默认 `summary/masked_only/own_region_masked/export=false`+超管审批）。
8. **合作方参数模板**：执照/保险/保证金/培训认证必选项、保证金金额、签约主体、售后/赔付责任与上限、终止保证金退还/扣罚规则（法务先审）。
9. **SLA 默认值**：首响/受理/升级/结单时限与考核扣罚。
10. **立项批准**：是否批准本方案并进入 P0 详细设计与实施准备（本阶段仍不改代码）。

> 用户 2026-12-31 已接受建议中与技术路线/立项相关的部分（批准 Gate 0→P0a→P0b→P1→P2 路线；D-9 首批并入 `admin-action` 不改网关；D-10 启动 P0 详细设计——仅设计/只读核验，不写业务代码）；**涉及 R-06/R-08/R-09/R-10/R-11 的决策项按用户后续指示改为默认假设（待最终拍板），2027-01-01 R-11 已拍板书面豁免（G0-5 已关闭）、其余四项暂不拍板维持默认假设**。详细设计包见 [region-joint-operation-p0-detailed-design-v1.0.md](file:///c:/zhaoren/docs/specs/region-joint-operation-p0-detailed-design-v1.0.md)。

## 18. 不做的事与说明

- 本方案不改任何现有业务代码、配置、集合、索引、云函数、后台页面与提审状态。
- 不承诺区域联营收益、上线时间或自动分润；涉及金额/税费/分账/合同责任均以合同与法务意见为准。
- 方案中集合名、字段名、action 名为设计草案；实施前须按 [DATA_MODEL.md](file:///c:/zhaoren/docs/DATA_MODEL.md) 与现有代码逐项核对，并按项目规则“先说后做”走审批。
- 既有 `settlement`/`withdraw_record`/`withdraw_lock` 语义不因本方案改变；任何迁移与下线另行立项并留回滚点。
- 证据与更新：2026-12-31 形成 v1.1；后续决策变更以增补版本记录于本文件末尾。

## 19. 版本记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-12-31 | 初稿：现状差距、区域域数据模型、RBAC 作用域、区域配置、结算对账、入驻治理、区域工作台、接口草案、测试验收、P0~P2 分期、风险与待拍板项 |
| v1.1 | 2026-12-31 | 按双专家审核与用户拍板修订：回写 R-01/R-02/R-03/R-04/R-05/R-07/R-12 已拍板与 R-06/R-08/R-09/R-10/R-11 待拍板；纠正“无结算集合”并定义与 `settlement`/`withdraw_record` 关系；环境隔离改待拍板并引用既有 spec；P0 明确演练口径与 `paid_simulated`；补分区/一城多合作方/绑定路由、独立合作方管理模块、数据策略与导出审批、结算规则配置中心、3s 异步任务、`_shared` 同步、状态枚举统一、费率真源、配置键名 `_fen`、台账平衡式/场景表、终止 SOP、SLA、合规红线与夹具测试 |
| v1.2 | 2026-12-31 | 将剩余待拍板项 R-06（持牌直收+分账优先）、R-08（区域认证/跨区关闭）、R-09（预算池/熔断/回冲）、R-10（分区→场景→绑定→优先级/权重→平台兜底路由）、R-11（默认恢复环境隔离或书面豁免）的默认假设、落点与可切换点写入方案；状态保持待拍板，P0 实施前需最终确认 |
| v1.3 | 2026-12-31 | 按复审 v2 与用户「接受建议」修正：统一 R-01/R-06 路径口径；R-06/R-08/R-09/R-10/R-11 按建议拍板（决策台账 D-1~D-10）；修正服务者结算真源（`settlement` 初查遗留只读，实际以订单 `partner_income_fen`/`tip_total_fen`−提现）；超时改实测口径（约 15s/14.5s、20s，旧 3s/12s 作废）；D-9 首批并入 `admin-action` 不改网关；R-10 补 quota/cursor/seed/改派单与分区仲裁/平台自营池哨兵；复用 `partner_profile` 扩展替代 `supply_partner_region`；P0 拆 P0a/P0b 并统一唯一对账清单；青少年/未成年人术语拆分；补告知同意/DPA/保证金/特许经营合规门禁 |
| v1.4 | 2026-12-31 | 按用户指示将 R-06/R-08/R-09/R-10/R-11 由「已按建议拍板」改为「默认假设（待最终拍板）」写入方案；其余 R-01~R-05/R-07/R-12 已拍板不变；Gate 0/P0 详细设计等交付物保留，P0 实施前需最终确认 |
| v1.5 | 2027-01-01 | 用户拍板 R-11=恢复 dev 环境隔离（移入 §3.1 已拍板，附条件 G0-5：用户手动创建 dev 环境/配置 `DEV_ENV_ID`/承担计费，就绪前不启动写库型开发）；R-06/R-08/R-09/R-10 经用户确认暂不拍板、维持默认假设（待最终拍板）；同步 §3.2/§13.1/§15/§17 与决策台账 v1.2 |
| v1.6 | 2027-01-01 | 核实文档型 dev 环境入口不存在（官方公告 2026-10-30 起新建环境仅 PG、安全规则 JSON 表达式仅存量环境提供；IDE v2 控制台实测固定 PostgreSQL）后，用户拍板 R-11 改**书面豁免**（十条草案确认生效，G0-5 已关闭）：dev 环境暂缓创建、P0a/P0b 写库在生产带约束（范围点名/批次≤500/dry-run/备份回滚/夹具 §43/回读），提审上线或真实用户数据前自动失效；同步 §3.1/§3.2/§13.1/§15/§17 与决策台账 v1.4 |
| v1.7 | 2027-01-01 | §13.1 补数据库选型拍板标注（**D-11：延续文档型数据库**、与生产 cloud1 一致、不迁移 PostgreSQL）；同步决策台账 v1.5（新增 D-11）及 §3.1/§13.1 台账版本引用；修正标题版本号（V1 漂移）与 §16 单云环境风险缓解口径（V6） |
| v1.8 | 2027-01-01 | §3.2 R-08/R-09/R-10 状态转「已拍板（D-A：按默认假设实施）」；R-06 仍维持默认假设（待 G0-2）；同步决策台账 v1.9（D-C/D-A 批准记录） |
