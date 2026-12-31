# 区域联营支撑能力增强技术方案 v1.0

| 项 | 内容 |
|---|---|
| 版本/状态 | v1.0 / **设计稿·未实施**（技术方案，不含代码实施） |
| 日期 | 2026-12-31 |
| 适用项目 | `c:\zhaoren`（微信原生小程序 + 微信云开发 + admin-web 运营后台） |
| 依据 | [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L115-L116)、[authz.js](file:///c:/zhaoren/cloudfunctions/admin-action/authz.js#L5-L9)、[action_publish.js](file:///c:/zhaoren/cloudfunctions/demand-publish/action_publish.js#L306-L316)、[DATA_MODEL.md](file:///c:/zhaoren/docs/DATA_MODEL.md)、[ARCHITECTURE.md](file:///c:/zhaoren/docs/ARCHITECTURE.md)、[release-zero-checklist.md](file:///c:/zhaoren/docs/runbooks/release-zero-checklist.md)、[tech-debt-inventory-20261123.md](file:///c:/zhaoren/docs/tech-debt-inventory-20261123.md)、[HANDOFF-20261231.md](file:///c:/zhaoren/docs/HANDOFF-20261231.md) |
| 阶段边界 | **仅产出设计文档；零代码、零配置、零集合/索引变更、零云函数部署、零提审** |

## 1. 目标与边界

### 1.1 目标
在**不破坏现有「找人帮忙」单区域（成都）业务**的前提下，把系统从「全平台单一经营域」升级为可支撑多城市/区域合作方联营的经营底座，能力覆盖：
1. 区域经营域：区域/合作方主数据、订单归属快照、服务端区域路由。
2. 权限隔离：区域/组织级 RBAC 数据范围，防止跨区域越权与误操作。
3. 区域配置：平台默认 + 区域覆盖 + 版本化 + 订单快照 + 灰度回滚。
4. 结算对账：分润规则版本、结算台账、对账单、差异处理；真实支付阶段的持牌分账与日终对账（避免二清）。
5. 合作方治理：入驻资质、保证金、保险/行业资质、区域认证、暂停/终止开关。
6. 区域运营：区域工作台、导出审批、工单/争议分派、渠道归因与补贴预算。
7. 平台底座：环境隔离、区域可观测、限流配额与灰度回退。

### 1.2 非目标
- 本阶段不改订单 13 态状态机、金额单位（整数分）、四确认等既有核心规则。
- P0 不接真实支付/真实分账；真实资金前必须另行通过法务、财税、支付合规评审。
- 不做多级分销/加盟返佣、跨区域自动调拨、跨平台账户打通。
- 不触及健康时空模块（其独立设计见 `docs/jiankang/`）。
- 不做区域级独立数据库/独立云环境（先用数据范围隔离；物理隔离另行评估）。

### 1.3 成功标准（P0）
- 成都区域存量业务行为零变化；旧订单默认归属默认区域。
- 区域角色无法读取/写入其他区域数据（接口级拒绝，非前端隐藏）。
- 同单在「订单—支付流水—台账—对账单」四方核对差异为 0；差异进入异常队列可追溯。
- 区域配置可版本化发布、回滚；在途订单按快照结算。
- 所有区域写操作/导出/调账有审计记录。

## 2. 现状与差距（实测证据）

| 差距 | 实测依据 | 影响 |
|---|---|---|
| 配置为全平台全局 | [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L115-L116)：仅 `platform_fee_rate_fen:1000`、`city_enabled:['成都']`，无区域实体/费率/场景/补贴覆盖 | 区域费率、场景、价格区间、考核无法差异化；一改全平台生效 |
| 城市仅为开通判断 | [action_publish.js](file:///c:/zhaoren/cloudfunctions/demand-publish/action_publish.js#L306-L316)：发布时按 `city_enabled` 校验 `location.city`；`city` 存于 location（L429） | 无区域归属、合作方归属、区域快照；不能按区域统计/分润/隔离 |
| 后台角色为全局三类 | [authz.js](file:///c:/zhaoren/cloudfunctions/admin-action/authz.js#L5-L9)：`R1 超管 / R2 审核 / R3 运营`，无区域/组织数据范围 | 区域人员开号即看全平台；无法做区域财务/区域客服/区域审核 |
| 无区域/合作方/结算集合 | `init-db` 集合声明未见 `region / partner_org / settlement_*`；39 集合口径见 [DATA_MODEL.md](file:///c:/zhaoren/docs/DATA_MODEL.md) | 无合作方主体、资质、保证金、分润规则、台账、对账单 |
| 资金仍为模拟 | [release-zero-checklist.md](file:///c:/zhaoren/docs/runbooks/release-zero-checklist.md) 4.5/4.6 保持 mock；PRD 二清/真实分账未实现 | 区域联营真实收费与分润无法闭环；虚拟台账不等于可对外结算 |
| 单云环境共用 | [tech-debt-inventory-20261123.md](file:///c:/zhaoren/docs/tech-debt-inventory-20261123.md) P3-60：开发/生产共用云环境（阶段 2 暂缓） | 多租户/多区域上线前必须先隔离测试/生产，防止跨区域污染物 |
| 无区域运营支撑 | admin-web 无区域看板/区域工单/区域营销归因/区域级开关 | 区域合作方缺少自助或半自助运营与稽核能力 |

## 3. 业务模式与默认假设（待拍板）

建议采用 **A. 平台直收 + 合作方分润**：用户仍面对平台下单，由平台通过持牌支付机构/分账方案结算给服务者及合作方，资金不经平台归集（避免二清）。**P0 仅虚拟台账（mock 试点）；P1 接入真实资金前须法务/财税/支付合规评审通过。**

| 编号 | 决策项 | 默认假设（待用户拍板） | 可切换点/影响 |
|---|---|---|---|
| R-01 | 区域经营与结算模式 | A：平台统一收款/签约，按规则给合作方分润（P0 虚拟） | 改 B（合作方独立主体收款）需多商户、多主体结算与责任重构；改 C 混合需分账矩阵 |
| R-02 | 区域粒度 | 按城市（如成都）；P0/P1 一城一合作方 | 改一城多合作方需多 org 同区路由/分单与结算拆分 |
| R-03 | 分润规则 | 不预设比例；按合作合同配置并版本化（平台佣金/合作方分润/服务者应得/税费） | 具体比例由商务/财务拍板后写入结算规则，不改代码 |
| R-04 | 数据可见范围 | 区域角色仅本区域；用户敏感字段脱敏；财务看对账单不见用户 PII（除非审批导出） | 放宽需法务/DPA 确认并留审计 |
| R-05 | 结算周期 | 自然周对账、次周结算（可配置）；订单完成后进入可结算 | 改月结/按单结算只改配置与结算任务，影响合作方现金流 |
| R-06 | 真实支付与分账 | P1 必须使用持牌支付机构直收/分账，平台不归集资金 | 未通过合规评审不开放真实收费；P0 不对合作方做真实结算承诺 |
| R-07 | 合作方入驻资质 | 营业执照、法人、结算账户、合同、保证金、必要保险与行业资质；审核通过才 ACTIVE | 准入放宽增加合规/纠纷风险，需法务确认 |
| R-08 | 区域供给策略 | 耍伴必须属于目标区域且完成区域认证；跨区域默认关闭 | 开放跨区域需调度与结算归属规则 |
| R-09 | 营销与补贴 | 支持平台/合作方各自预算池，补贴计入对账；设预算上限与熔断 | 无预算隔离易超支/刷单 |

## 4. 总体架构与设计原则

```
C 端定位/城市
  → regionResolver（服务端：city→region_id，查区域状态）
  → regionConfig（全局默认 + 区域覆盖，返回 version）
  → demand/order 写入 region_id、org_id、config_version 快照
  → payment/ledger（分润规则版本快照，生成台账分录）
  → statement 对账（区域/合作方维度）
  → admin-web（区域角色 scope 过滤、看板、导出、工单）

后台 admin-action / region-admin
  → withAdminScope（role + org_id + region_ids）
  → 统一作用域过滤 + 写操作审计
```

设计原则：
1. **服务端定归属**：`region_id/org_id` 只能由服务端按城市/区域映射解析，禁止信任客户端传参。
2. **快照不可变**：需求发布/订单创建/支付完成时固化区域、配置版本、分润规则版本；后续调价/改费率不倒改历史。
3. **默认区域兼容**：存量数据视为默认区域（成都）；`city_enabled` 保留兼容并由区域注册表派生，避免硬编码城市继续蔓延。
4. **最小权限 + fail-closed**：后台所有查询/写操作必须带 scope；缺 scope、越界、区域未开通一律拒绝。
5. **资金双账**：订单/支付/退款事实与结算台账分离，台账只追加不修改，冲正用反向分录；对账差异专门队列 + 双人复核。
6. **渐进发布**：先加字段/读双轨 → 回填 → 开启区域强制过滤 → 单区域试点 → 多区域；每步可回滚。
7. **核心状态机不动**：区域能力以扩展字段、旁路台账与作用域包装实现，禁止改既有 `@VERIFIED` 关键逻辑。

## 5. 数据模型设计（拟增/扩展，未实施）

### 5.1 拟增集合（均为设计拟增，未落地）

| 集合（拟） | 关键字段 | 说明/索引建议 |
|---|---|---|
| `region` | region_id, name, city_codes[], status(draft/active/suspended/closed), org_id（主合作方，可空）, service_area, opened_at, created_by/at, updated_at | 区域主数据；`city_codes` 建索引支持解析；`status` 校验开通 |
| `partner_org` | org_id, name, region_ids[], contract_no, unified_social_credit_code（加密）, legal_rep（加密）, contact（加密）, settlement_account（加密）, invoice_profile, deposit_fen, qualification_status, status(applied/reviewing/active/suspended/terminated), started_at, ended_at | 合作方主体；`region_ids + status` 索引；敏感字段加密存储 |
| `partner_qualification` | qual_id, org_id, region_id, type(license/insurance/industry), cert_no（加密）, issuing_authority, valid_from, valid_to, file_ids[], status(pending/approved/rejected/expired), reviewed_by/at | 资质到期提醒；`org_id+type+valid_to` 索引 |
| `region_config` | region_id, version, overrides(object), status(active/archived), effective_from, change_reason, created_by/at | 区域配置版本；`region_id+version` 唯一；禁止改历史版本 |
| `region_settlement_rule` | rule_id, region_id, org_id, version, platform_fee_rate_bp, partner_share_rate_bp, provider_payable_mode, fee_base, rounding_mode, effective_from, effective_to, status(draft/active/archived), contract_ref | 分润规则版本；订单/支付时固化 `rule_version`；`region_id+org_id+status` 索引 |
| `settlement_ledger` | ledger_id, order_id, demand_id, region_id, org_id, rule_version, biz_type(commission/partner_share/provider_payable/refund/reverse/penalty/subsidy/tax), direction, amount_fen(>0 整数), currency, status(pending/settled/reversed), idempotency_key, ref_id, created_at | 台账追加写；`idempotency_key` 唯一；`order_id+biz_type` 索引；金额单位分 |
| `settlement_statement` | statement_id, org_id, region_id, period_type/week, period_start, period_end, rule_versions[], gmv_fen, refund_fen, platform_fee_fen, partner_share_fen, adjustment_fen, payable_fen, status(draft/confirmed/paid/disputed), generated_at, confirmed_by/at, paid_ref | 对账单；`org_id+period_start+period_end` 唯一；关闭后不可重算（新版本更正） |
| `settlement_adjustment` | adj_id, statement_id, org_id, region_id, amount_fen, reason, evidence_file_ids[], maker, checker, status(pending/approved/rejected), created_at | 差异/人工调整，双人复核 |
| `region_promo_attribution`（P1） | attr_id, channel_code, region_id, org_id, user_openid, demand_id/order_id, scene, created_at | 渠道归因；`order_id` 索引；与补贴预算联动 |

### 5.2 既有集合扩展（设计拟增字段）
- 需求/订单/支付/退款/评价/提现/工单/审计等：增加 `region_id`、`org_id`、`region_config_version`；订单与支付增加 `settlement_rule_version`。字段均为**新增可选**，旧记录缺省走默认区域解析（默认区域成都），保证向后兼容。
- `admin_config`：仍保留全局默认；区域覆盖迁移到 `region_config`，通过版本解析合并；不把区域配置写入全局 `admin_config`。
- `admin_accounts`（后台账号集合，具体以 [DATA_MODEL.md](file:///c:/zhaoren/docs/DATA_MODEL.md) 为准）：增加 `org_id`、`region_ids[]`、`scope_role`、`status`；既有 `R1/R2/R3` 账号默认平台级，向后兼容。
- 审计集合（现有 `audit_log` 口径）：增加 `region_id`、`org_id`、`scope_role`、`target_region_id`、`change_before/after`（敏感字段脱敏）。

### 5.3 迁移与兼容
1. 建默认区域 `region_default`（name=成都，city_codes=["成都"]，status=active）；存量需求/订单等按 city/默认规则回填 `region_id`（分批、dry-run、可回滚；回填前备份）。
2. 新增字段全部可空；读取时 `resolveRegion(record) = record.region_id || defaultRegionByCity(record.location.city) || 默认区域`。
3. 开启强制作用域前先在 `region_config` 建默认区域配置版本；旧配置经 `city_enabled` 映射，不改旧键值。
4. 索引必须经云端回读验证（代码声明不等于已建）。

## 6. 权限与数据范围（RBAC 扩展）

### 6.1 角色建议
- **平台级**：`P_SUPER`（全平台超管）、`P_OPS`（平台运营）、`P_AUDIT`（平台审核）、`P_FINANCE`（平台财务只读/对账）。
- **区域/合作方级**（必须绑定 `org_id + region_ids`）：`R_ADMIN`（区域管理员）、`R_OPS`（区域运营）、`R_REVIEW`（区域审核）、`R_FINANCE`（区域财务，只读/申领导出）、`R_CS`（区域客服）。
- 兼容：现有 `R1/R2/R3` 映射为平台级角色，默认 `region_ids=null`（平台范围）；新建区域账号必须带范围，不能为 null。

### 6.2 权限矩阵（设计，核心项）

| 能力 | P_SUPER | P_OPS | P_AUDIT | P_FINANCE | R_ADMIN | R_OPS | R_REVIEW | R_FINANCE | R_CS |
|---|---|---|---|---|---|---|---|---|---|
| 区域创建/状态/终止 | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| 区域配置读取 | 全量 | 全量 | 全量 | 全量 | 本区 | 本区 | 本区 | 本区 | 本区 |
| 区域配置修改/发布 | ✅ | ✅ | ❌ | ❌ | 申请/本区（按平台授权） | ❌ | ❌ | ❌ | ❌ |
| 合作方入驻/资质审核 | ✅ | ✅ | ✅(审核) | ❌ | 提交/查看本区 | ❌ | ✅ 本区审核 | ❌ | ❌ |
| 订单/用户查询 | 全量 | 全量 | 全量 | 仅结算所需 | 本区（脱敏） | 本区（脱敏） | 本区（审核域） | 仅对账/脱敏 | 本区（工单关联） |
| 退款/争议/扣罚 | ✅ | ✅ | 按审核权限 | ❌ | 申请（按平台授权） | ❌ | ✅ 本区 | ❌ | ❌ |
| 台账/对账单查看 | ✅ | 只读 | ❌ | ✅ | 本区只读 | ❌ | ❌ | ✅ 本区 | ❌ |
| 对账差异调整 | 审批 | ❌ | ❌ | 发起/复核（双人） | 仅查看 | ❌ | ❌ | 发起/复核 | ❌ |
| 数据导出 | 审批/全量 | 脱敏导出 | 审计导出 | 财务导出 | 本区脱敏（审批） | ❌ | ❌ | 财务导出（审批） | ❌ |
| 区域暂停开关 | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |

（实施时按 `admin-action` 现有 `ROLE_GRANTS` 模式扩展并补单测；所有权限判断在云函数内完成。）

### 6.3 执行机制
- 新增 `_shared/admin_scope.js`（拟）：`resolveScope(token)` 返回 `{admin_id, scope_role, org_id, region_ids, is_platform}`；`assertScope(scope, resource_region_id, permission)`；`scopeFilter(scope)` 注入数据库查询条件。
- 所有后台读/写/导出入口强制包一层 `withAdminScope`；无 scope/类型异常 fail-closed。
- 写操作审计统一字段：操作者、角色、org/region、目标类型/ID、变更前后摘要（敏感字段脱敏）、原因、请求 ID。
- 账号生命周期：平台超管创建/停用/改角色；停用立即失效会话；导出另需审批单与审计。

## 7. 区域化配置与策略

### 7.1 分层与解析
- 解析函数：`getEffectiveRegionConfig(region_id, at)` = 平台默认（全局 `admin_config`）⊕ `region_config.active` 最新版本；返回 `{config, version}`。
- 允许覆盖键白名单：平台费率（若由区域规则覆盖需与结算规则一致）、场景子集、`rate_min/max`、`scene_default_rate`、`publish/take_distance_max_km`、超时与取消相关策略、服务区域、区域公告/客服路由。禁止覆盖安全/鉴权/全局合规开关。
- 发布流程：校验 schema → 版本号递增 → 置 active（旧版本 archived）→ 写审计（原因）→ 可回滚到指定历史版本（生成新版本而非改历史）。
- 快照规则：需求/订单保存 `region_config_version`；结算按订单/支付时固化的规则版本计算，不因后续改配置而变。

### 7.2 与现有 `city_enabled` 关系
- 兼容期：`city_enabled` 保留作为旧客户端的兜底校验；新逻辑以 `region.city_codes + status=active` 为准，并把 `city_enabled` 由区域注册表同步生成（只读派生），禁止再手改全局城市数组。
- 发布失败/未知城市统一错误码：`REGION_NOT_FOUND` / `REGION_DISABLED`；保留旧 `publish_city_disabled` 兼容映射与文案。

## 8. 交易归属与供给调度

1. **发布需求**：服务端由 location.city/区域映射确定 `region_id`，校验区域 active + 城市开通；写 `region_id/org_id/config_version` 快照。禁止前端传 region 覆盖。
2. **创建订单**：继承需求快照；订单不可变更 region；支付/退款/评价/提现全链路继承。
3. **接单/匹配**：`take-order` 校验耍伴属于订单 region 且在 `supply_partner_region` 为 active；跨区域默认拒绝；平台客服/运营代操作只允许平台角色并留审计。
4. **区域暂停/关闭语义**：`suspended` 阻止新发布/接单/新单，但允许履约中完成、取消、退款、争议与结算；`closed` 只读、禁止新交易；暂停需填写原因并通知区域角色。
5. **C 端体验**：区域未开通/暂停时在发布/首页明确提示（复用/扩展现有城市未开通文案）；不新增 tabBar，不破坏现有入口。

## 9. 结算、分账与对账（核心）

### 9.1 P0 虚拟台账（mock/试点）
适用：当前支付仍为 mock、尚未接入真实资金；**只用于内部试点与对账演练，不对外承诺真实结算**。
- 订单完成后按 `settlement_rule_version` 生成台账分录：平台佣金、合作方分润、服务者应得、优惠/补贴、税费预提（如需）。
- 退款/取消/违约金/补付：生成反向或调整分录，不修改原分录；幂等键为 `order_id + biz_type + ref_id`。
- 对账：日终/周期任务比对 `order_main`、支付流水、台账、对账单汇总；差异写 `settlement_adjustment`/异常队列，人工双人复核调整。
- 对账单：按 `org_id + region_id + 周期` 生成；状态 `draft→confirmed→paid`（P0 `paid` 仅登记模拟支付/零元）；确认后不可改，需更正走新版本或调整单。

### 9.2 P1 真实支付与持牌分账
- 接入前必须完成：商户/主体资料、持牌支付机构方案（直收/分账）、法务/财税评审、隐私与 DPA；**平台不得先归集资金再转付（二清红线）**。
- 接入后保留同一台账模型：支付流水号/分账单号与台账关联；T+1/日终对账；退款按原路/分账冲正；结算周期、提现/付款、发票与税务由平台财务+合作方合同约定。
- 对账指标：订单金额=用户实付+优惠；用户实付=支付流水；支付流水=平台应得+合作方应得+服务者应得+税费（按规则）；对账单=台账按期间汇总；差异必须可解释、可追溯、可复核。
- 精度与舍入：金额全部整数分；分成比例用基点；舍入规则在 `settlement_rule` 配置（余数归属明确写清），单测覆盖边界。

### 9.3 状态机与并发
- 台账分录：`pending → settled`（付款/确认）或 `reversed`（冲正）；对账单：`draft → confirmed → paid`，可 `disputed`；调整单：`pending → approved/rejected`。
- 所有状态变更幂等 + CAS（version 字段）；生成/确认对账单需分布式锁或唯一约束，禁止重复入账；写操作记录请求 ID 与审计。

## 10. 合作方入驻与供给治理

- 入驻状态机：`applied(提交资料) → reviewing(平台审核) → approved(合同/保证金确认) → active → suspended/terminated`；任一资质过期自动转 `pending_renewal` 并限制新单（不追溯已履约单）。
- 必备资料：营业执照/主体信息（加密）、法人/联系人（加密）、结算账户（加密）、合作合同编号与期限、保证金金额/流水、保险（如适用）、行业资质（如医疗陪诊需另行合规确认）。
- 供给治理：耍伴区域认证（培训/考试/背景核验/健康或资质证明如适用）、区域服务 SOP、黑名单/违规记录；区域暂停时隐藏区域入口与供给。
- 数据保护：合作方只能访问其区域内的脱敏经营数据；导出涉个人信息须审批 + 脱敏 + 水印；签署 DPA 后方可共享必要数据。

## 11. 区域运营工作台、工单与营销

### 11.1 区域看板与导出
- 指标：有效需求数、成单率、完成率、GMV、取消/退款、投诉率、SLA（首次响应/完成时效）、供给饱和度、分润/补贴支出、合作方考核分。
- 维度固定为 `region_id + org_id + 时间`；平台看全局汇总，区域只看本区；敏感字段默认脱敏。
- 导出：申请→审批→异步生成（防超时）→ 下载链接短时有效→审计（申请人/角色/字段范围/行数/水印）。

### 11.2 工单/客服/争议路由
- 现有工单/客服/争议事件增加 `region_id`、`assigned_org_id`、`routing_level`（区域客服→区域管理员→平台运维）；升级规则按 SLA 超时与严重度；跨区域不可见。
- 区域公告/活动位：仅在区域内投放；区域紧急公告与停服提示走统一发布审计。

### 11.3 营销归因与补贴（P1）
- 渠道码/二维码/邀请链接绑定 `region_id/org_id`，下单归因写入 `region_promo_attribution`；补贴/优惠按预算池扣减并设上限熔断；退单自动回冲预算；反刷单校验（同设备/同支付/高频/异常地址）并留审计。

## 12. 接口契约草案（拟增，实施前另出正式 API 契约）

### 12.1 云函数与 action 归属
- **拟增 `region-admin`**（后台）：区域、合作方、资质、区域配置、结算规则、台账/对账单/调整、区域看板/导出、区域暂停开关；复用后台会话与 `_shared/admin_scope.js`；如并入 `admin-action` 需评估体积与网关 3s 限制（备选）。
- **扩展现有云函数**：`demand-publish`、`order-create`、`order-action`、`payment-mock`（或未来 `payment`）、`refund`/`order-timer`、`admin-action` 等接入 `_shared/region.js`（解析/快照/作用域）；**不改既有 action 语义与状态机**。
- **C 端**：区域解析在服务端完成；C 端不暴露区域切换越权能力；仅按服务端返回的可用城市提示。

### 12.2 核心 action 清单（草案）

| 域 | action（草案） | 鉴权/作用域 | 幂等/并发 | 说明 |
|---|---|---|---|---|
| 区域 | region_list / region_get / region_create / region_update / region_set_status | 平台角色（P_SUPER/P_OPS） | status 变更 CAS + 原因 | 创建/暂停/关闭；写审计 |
| 合作方 | partner_org_apply / partner_org_review / partner_org_set_status / partner_qualification_submit / partner_qualification_review | 平台审核/区域提交 | 审核 CAS；资质到期任务 | 入驻与资质状态机 |
| 配置 | region_config_get / region_config_set / region_config_publish / region_config_rollback | 平台配置权限 + 区域读 | version CAS；禁止改历史 | 版本化/审计/回滚 |
| 分润 | settlement_rule_set / settlement_rule_get | 平台财务/超管 | rule_version 单调递增 | 按合同配置，不写死比例 |
| 台账/对账 | ledger_list / statement_generate / statement_get / statement_confirm / adjustment_request / adjustment_approve | 财务角色（双人） + 区域只读 | 唯一约束 + 幂等键 | generate 限期内单客户；差异双人复核 |
| 区域看板 | region_dashboard / region_export_request / region_export_approve / region_export_poll | 区域/平台按矩阵 | 导出异步任务 | 脱敏 + 审批 + 审计 |
| 工单 | ticket_route / ticket_list（扩展现有） | 区域角色 | — | 区域分派与升级 |
| 营销（P1） | promo_code_create / attribution_bind / subsidy_budget_set | 平台/区域按权限 | 预算扣减 CAS | 防超支/回冲 |
| C 端 | 发布/接单/订单/支付/退款既有 action + region 上下文 | 用户会话 + 服务端区域 | 沿用现有 | 不新增用户可传 region 参数 |

### 12.3 错误码（新增，示意）
`REGION_NOT_FOUND`、`REGION_DISABLED`、`REGION_CITY_DISABLED`、`CROSS_REGION_FORBIDDEN`、`SCOPE_FORBIDDEN`、`CONFIG_VERSION_CONFLICT`、`SETTLEMENT_RULE_MISSING`、`SETTLEMENT_RULE_CONFLICT`、`STATEMENT_CLOSED`、`STATEMENT_NOT_BALANCED`、`LEDGER_IDEMPOTENT_CONFLICT`、`QUALIFICATION_EXPIRED`、`EXPORT_PENDING_LIMIT`。均需前后端文案映射与错误码测试；不得用 toast 吞掉错误（遵循现有错误规范）。

## 13. 平台底座与可运维性

1. **环境隔离（P0 前置）**：多区域/多租户上线前必须拆分开发/测试/生产云环境（对应 P3-60 恢复落实）；否则区域试点数据与生产互相污染，无法做回归。
2. **区域观测**：按 region_id/org_id 聚合调用量、错误率、关键业务指标、配额消耗；日志/告警携带 region_id/request_id；配额接近阈值预警（基础套餐约 20 万次/月为历史估算，按实测复算）。
3. **灰度与开关**：区域级 `region_enforcement` 开关（只读影子→拦截），按 region 白名单灰度；出问题可关闭强制作用域回退旧行为（数据仍保留新字段）。
4. **权限与数据合规**：区域后台访问最小权限；敏感字段加密/脱敏沿用现有口令；合作方人员与平台人员账号分离；定期审计导出权限。
5. **备份恢复**：区域/结算集合纳入全量备份；恢复演练须验证台账与对账单一致；备份仍按现有四通道（对象存储通道未接入另行规划）。

## 14. 测试与验收设计

| 类别 | 用例/验收点 | 验证通道 |
|---|---|---|
| 区域解析 | 成都成功开通；未配置城市 `REGION_NOT_FOUND`；暂停区域发布被拒 | 单测 + 开发者工具 |
| 数据隔离 | 区域 A 账号查/改/导出区域 B 订单、用户、对账单全部拒绝；平台角色可跨区 | 契约/越权单测 + 后台 API |
| 权限矩阵 | 区域财务不能改价/退款；区域审核不能改配置；停用账号会话立即失效 | 单测 + 后台 UI |
| 配置快照 | 下单后改区域费率/场景，旧订单按旧版本展示与结算，新订单按新版本 | 单测 + 后台回归 |
| 台账平衡 | 完成/取消/退款/补付/违约金/补贴各生成平衡分录；重复请求幂等不双记 | 自动对账测试 |
| 对账单 | 生成→确认→支付状态机；关闭后不可重算；差异入调整单需双人复核 | 自动测试 + 人工抽检 |
| 迁移 | 旧数据回填默认区域 dry-run 可预览、可回滚；旧订单无回归 | 迁移脚本测试 + 备份恢复演练 |
| 现有流程回归 | 成都发布→接单→四确认→支付 mock→履约→评价→提现 mock 全链路无变化 | `verify:offline` + Android/iOS 真机 |
| 真实支付（P1） | 持牌分账沙箱、日终对账、退款冲正、异常回调补偿；未过评审核验不上线 | 支付方沙箱 + 财务复核 |
| 性能/配额 | 区域看板/导出并发、批量结算任务耗时、配额用量 | 压测/演练（待补） |

门禁纪律：实施阶段每步遵循 `npm run verify:offline`、`verify:attest`、真机验收与部署前后回读；文档同步 `check-doc-links.js`；不得以单段绿代替全链绿。

## 15. 分期计划

### P0：单区域试点最小集（推荐先做，不动真实资金）
**前置**：R-01~R-09 拍板；开发/生产环境隔离；法务/合规与财税边界确认（P0 不做真实分账）；区域试点仅成都默认区域映射。
**交付**：
1. `region / partner_org / partner_qualification / region_config` 主数据与版本化；
2. `admin_scope` RBAC 作用域与区域账号生命周期；
3. 需求/订单/支付/退款区域快照，`region_id/org_id` 迁移回填与旧流程兼容；
4. 虚拟台账 + 对账单 + 差异队列 + 双人调整（仅 mock/模拟确认）；
5. 合作方入驻/资质状态机 + 区域暂停开关；
6. 区域看板与导出审批（脱敏）；
7. 隔离/越权/对账/迁移/旧链路回归测试与真机验证。
**出口门槛**：跨区零泄漏；四方对账 0 差异；成都既有链路无回归；真机验收通过；审计可追溯；无未解释差异。
**不做**：真实资金结算、对外承诺分润收益、多合作方同城。

### P1：多区域复制与真实资金
**前置**：真实支付与持牌分账方案过法务/财税/支付合规；税务/发票/合同模板；第二城市合作方完成入驻；容量与配额评估。
**交付**：真实支付分账与日终对账、对账单确认/付款、保证金与扣罚、发票/结算单导出；区域供给池与调度、区域营销归因/补贴、工单与争议区域 SLA、区域监控告警、灰度回滚。
**出口门槛**：真实支付沙箱/小额实单对账通过；资金不过平台归集；多区域隔离与权限复核；合规文件齐备。

### P2：规模化运营
合伙人自助门户、开放 API/SaaS 授权、自动对账与异常预警、财务 BI、区域风控与反刷单模型、预算自动化；若业务决定一城多合作方，再增同城多 org 路由与拆分结算。

## 16. 风险台账与合规边界

| 风险 | 等级 | 说明 | 缓解 |
|---|---|---|---|
| 二清/资金归集 | 高 | 平台先收后付可能触及二清；分润税务责任不清 | P1 前必须持牌支付机构直收/分账方案与法务/财税评审；P0 不涉真实资金 |
| 跨区域数据越权 | 高 | 页面隐藏但接口可绕；角色缺少作用域 | 云函数强制 scope、默认拒绝、越权测试、审计 |
| 订单主链路回归 | 高 | 区域字段侵入需求/订单/支付/退款/状态机 | 仅加字段与包装层，不改状态机语义；快照+CAS；全链路回归与真机 |
| 配置漂移/在途订单错算 | 中高 | 区域改价影响历史单 | 版本化配置 + 订单配置/规则快照 + 回滚 |
| 合作方资质/线下安全/保险 | 中高 | 资质过期、保险未落地、线下纠纷责任 | 入驻审核与到期限制、保证金、合同责任边界、保险要求（参考健康/陪诊合规另行确认） |
| 特许经营/加盟合规 | 中 | 区域授权若构成加盟需备案与合同合规 | 模式/合同由法务评审；避免以“加盟/保底收益”承诺 |
| 单云环境 | 中高 | 测试/生产混用放大区域配置与结算误操作 | 环境隔离作为 P0 前置并验收 |
| 对账/结算错账 | 高 | 退款、取消、扣罚、补贴组合复杂 | 只追加台账、幂等+CAS、自动对账、差异双人复核、备份恢复演练 |
| 配额/成本 | 中 | 区域看板/导出/批量结算增加调用与数据库开销 | 异步导出、缓存、区域指标聚合、配额告警与扩容评估 |
| 健康/医疗等相邻合规 | 中高 | 若区域合作含陪诊/健康，涉及敏感信息与资质 | 另按健康时空合规方案与法务意见执行；未过不上线 |

## 17. 待用户拍板事项（实施前）

1. R-01 经营与结算模式（推荐 A 平台直收+分润，P1 持牌分账）。
2. R-02 区域粒度与试点范围（建议先成都单一试点区域）。
3. R-03 分润比例/税费/舍入规则与合同模板（商务/财务给出）。
4. R-04 区域角色可见字段与导出审批层级。
5. R-05 结算周期与确认/付款流程。
6. R-06 真实支付机构与分账方案（P1 前置，法务/财税参与）。
7. R-07 合作方准入资质、保证金、保险要求。
8. R-08 区域供给认证与跨区域是否开放。
9. R-09 营销补贴预算承担与上限。
10. 授权立项与实施批次：本方案仅设计；需要你确认是否按 P0 出详细 PRD/接口契约/RBAC/结算与合规设计并另行立项审批后再改代码。

## 18. 不做的事与说明

- 本方案不改任何现有业务代码、配置、集合、索引、云函数、后台页面与提审状态。
- 不承诺区域联营收益、上线时间或自动分润；涉及金额/税费/分账均以合同与法务意见为准。
- 本方案中集合名、字段名、action 名为设计草案；实施前须按 [DATA_MODEL.md](file:///c:/zhaoren/docs/DATA_MODEL.md) 与现有代码逐项核对，并按项目规则“先说后做”走审批。
- 证据与更新：2026-12-31 形成 v1.0；后续决策变更以增补版本记录于本文件末尾。

## 19. 版本记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2026-12-31 | 初稿：现状差距、区域域数据模型、RBAC 作用域、区域配置、结算对账、入驻治理、区域工作台、接口草案、测试验收、P0~P2 分期、风险与待拍板项 |
