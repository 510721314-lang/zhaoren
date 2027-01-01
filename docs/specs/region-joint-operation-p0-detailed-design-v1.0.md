# 区域联营 P0 详细设计包 v1.0

| 项 | 内容 |
|---|---|
| 状态 | **设计交付物（未批准前不实施代码、不改配置/集合/云函数）** |
| 日期 | 2026-12-31 |
| 依据 | [方案 v1.7](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec.md)、[最终执行方案 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-final-execution-plan-v1.0.md)、[决策台账](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md)、[复审 v2](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec-review-v2.md) |
| 范围 | P0a（主数据/作用域/迁移）与 P0b（演练台账对账/合作方管理/区域运营台）详细设计；不含真实资金与补贴实现 |

## 1. 前置核实任务（TP-0，Gate 0 内完成，未完成不进入编码）

| 编号 | 核实项 | 方法与判据 | 影响的输出 |
|---|---|---|---|
| TP-0.1 | 服务者结算真源 | 全量检索 `settlement` 写入（含 `db.collection('settlement').add/update/set`、聚合写入）；若无写入方 → 按遗留只读处理，不用于 P0 对账；若有写入方 → 列出写入函数与字段映射 | TP-5 台账/对账口径 |
| TP-0.2 | 网关/云函数超时 | 复测现网 admin-web 网关代理超时与云函数超时（复审初测约 15s/14.5s 与 20s）；记录到设计；同步异步分片目标 ≤8s | TP-5/TP-8 异步任务 |
| TP-0.3 | 费率/分润注入点 | 核对 `splitOrderAmount`/`platform_fee_rate_fen` 5 处：`order-create/action_take.js:410`、`payment-mock/action_pay.js:400`、`order-action/action_confirm.js:196`、`order-action/action_change.js:110/316`；列出 `@VERIFIED` 边界、快照取点（下单/确认/支付）与回滚 | TP-3/TP-5 |
| TP-0.4 | 后台接入 | 核对 admin-web 网关硬编码代理 `admin-action`；确认新增 `action_region_*.js` 可直接被路由；不修改网关 | TP-1/TP-2/TP-5~TP-7 |
| TP-0.5 | 既有耍伴真源 | 确认 `partner_profile` openid 唯一索引；在其上加区域扩展字段（不建 `supply_partner_region` 集合） | TP-3/TP-8 |

## 2. 数据模型（P0 详细字段与索引）

### 2.1 拟增集合

| 集合 | 字段（必填/可选） | 索引建议（需云端回读确认） | P0 验收 |
|---|---|---|---|
| `region` | region_id(PK), name, city_code, district_codes[], parent_region_id(可空), geo_policy(可空), status(draft/active/suspended/closed), created_by/at, updated_at | `city_code+status`、`district_codes` | 分区解析/暂停关闭状态生效 |
| `partner_org` | org_id(PK), name, service_city_codes[], contract_no, contract_party, after_sales_party, compensation_party, unified_social_credit_code(加密), legal_rep(加密), contact(加密), settlement_account(加密), invoice_profile, deposit_required/deposit_fen, insurance_required, qualification_required[], training_cert_required, qualification_status, status(applied/reviewing/approved/active/pending_renewal/suspended/rejected/terminated), started_at, ended_at | `status+service_city_codes` | 状态机/审核校验/敏感加密 |
| `partner_qualification` | qual_id(PK), org_id, region_id(可空), type(license/insurance/industry/training/background), cert_no(加密), issuing_authority, valid_from, valid_to, file_ids[], status(pending/approved/rejected/expired), reviewed_by/at | `org_id+type+valid_to`、`valid_to+status`（到期扫描） | 到期→`pending_renewal` 演练 |
| `region_org_binding` | binding_id(PK), region_id, org_id, status(active/suspended/terminated), priority(整数), weight(整数≥1), scene_whitelist[], capacity_quota(整数), quota_used(整数≥0), quota_period(month/week/custom), assignment_cursor, random_seed, last_assigned_at, effective_from/to, created_by/at | `region_id+status`、`org_id`、`binding_id` 唯一 | 路由优先/权重/配额/CAS 并发 |
| `region_assignment_override` | override_id(PK), order_id/demand_id, region_id, from_org_id, to_org_id, reason, applicant, approver, status(pending/approved/rejected), created_at | `order_id`、`status+region_id` | 改派审批+审计；不改已支付/已结算 |
| `region_config` | region_id, version(整数), overrides{scene_list, rate_min_fen, rate_max_fen, scene_default_rate_fen, publish_distance_max_km, take_distance_max_km, timeout/cancel, district_mapping, routing_mode(priority/weighted/manual), capacity_quota_period, ...}, status(active/archived), effective_from, change_reason, created_by/at | `region_id+version` 唯一；`region_id+status` | 版本发布/回滚/订单快照 |
| `region_settlement_rule` | rule_id, region_id, org_id, version, rule_name, platform_fee_rate_bp, partner_share_rate_bp, provider_share_mode(remainder/rate_bp), provider_rate_bp, share_base(gmv/platform_fee), settlement_cycle_type(week/month/per_order/custom), cycle_day, fee_base, rounding_mode, tax_rate_bp, tax_bearer, invoice_issuer(platform/partner/provider), invoice_type, refund_offset_policy, cancel_penalty_policy, penalty_allocation, effective_from/to, status(draft/active/archived), contract_ref, created_by/at | `region_id+org_id+status`、`rule_id+version` 唯一 | 平衡校验、订单固版本快照 |
| `settlement_ledger` | ledger_id(PK), order_id, region_id, city_code, org_id, rule_version, biz_type(platform_fee/partner_share/subsidy/refund_reverse/penalty/tax_withholding/adjustment), direction, amount_fen(整数>0), currency, status(pending/settled_mock/settled/reversed), idempotency_key, ref_type/ref_id, created_at | `idempotency_key` 唯一；`order_id+biz_type`、`org_id+created_at` | 只追加；重放不双记；退款反向 |
| `settlement_statement` | statement_id(PK), statement_type(partner/platform), org_id, region_id, period_type/week/month/custom, period_start/end, rule_versions[], gmv_fen, refund_fen, platform_fee_fen, partner_share_fen, adjustment_fen, payable_fen, status(draft/confirmed/disputed/paid_simulated/paid/closed), simulate_flag, generated_at, confirmed_by/at, paid_ref | `org_id+period_start+period_end+type` 唯一；`status` | 状态机、关闭不可重算、演练标记 |
| `settlement_adjustment` | adj_id(PK), statement_id, org_id, region_id, amount_fen, reason, evidence_file_ids[], maker, checker, status(pending/approved/rejected), created_at | `statement_id+status` | 双人复核（maker≠checker） |
| `export_task` | task_id(PK), type(statement/dashboard/ledger/qualification), requester, scope_role, org_id, region_id, filters, fields[], status(pending/running/success/failed/expired), file_ref, expires_at, approve_status(pending/approved/rejected), approver, created_at | `requester+status`、`expires_at` | 异步轮询/审批/到期失效 |
| `region_data_policy` | policy_id, org_id(可空=区域默认), role_scope, version, order_detail_level(full/summary/masked), user_info_level(masked_only/no_contact/deny), complaint_visibility(own_region_masked/deny/read), export_allowed, export_fields[], export_approval_chain[], retention_days, status(active/archived), created_by/at | `org_id+role_scope+status`、`policy_id+version` | 字段裁剪/导出红线不可放宽 |

### 2.2 既有集合扩展（可空字段，旧读路径不可见）
- `demand` / `order_main` / 支付流水 / 退款 / 评价 / 工单 / 审计：`region_id`、`city_code`、`org_id`（归属快照；平台自营池 `ORG_PLATFORM_SELF`）、`region_config_version`；订单与支付另加 `settlement_rule_version`。
- `partner_profile`：扩展 `city_code/region_ids[]/scene_whitelist[]/certification_status/training_records[]/background_check_status/cert_valid_to/supply_status/updated_at`；不新建 `supply_partner_region`。
- `admin_accounts`：`org_id/region_ids[]/scope_role/status`；鉴权优先级：`scope_role` 优先，旧账号无 `scope_role` 按旧 `role` 映射平台级（R1→P_SUPER、R2→P_AUDIT、R3→P_OPS）；皆无/非法 fail-closed。
- `audit_log`：`region_id/org_id/scope_role/target_region_id/change_before/change_after`（敏感脱敏）。
- `admin_config`：`city_enabled` 仍保留旧键，由区域状态变更派生写回+缓存失效；`platform_fee_rate_fen` 仅作无区域规则回退，规则生效由 `region_settlement_rule` 决定。

## 3. 权限、数据策略与安全

### 3.1 scope_role 与权限矩阵（P0 验收口径）
- 平台级：`P_SUPER/P_OPS/P_AUDIT/P_FINANCE`；区域级：`R_ADMIN/R_OPS/R_REVIEW/R_FINANCE/R_CS`（必须带 `org_id+region_ids`）。
- 矩阵与方案 §6.2 一致；P0 重点验收：
  1. 区域/合作方任意角色读写/导出别区或别合作方数据 → 拒绝（`CROSS_REGION_FORBIDDEN`/`SCOPE_FORBIDDEN`），平台角色可跨区；
  2. `R_FINANCE` 仅台账/对账单只读（或按授权配置规则），不能改价/退款/改配置；`R_REVIEW` 不能改配置；`R_CS` 仅工单域；
  3. 账号停用立即失效会话；旧 `R1/R2/R3` 兼容映射生效；缺 scope fail-closed；
  4. 所有写操作/导出/审批/资质/状态变更写 `audit_log`（变更前后+原因）。

### 3.2 数据策略与导出（P0 默认值，D-6）
- 区域/合作方默认：`order_detail_level=summary`、`user_info_level=masked_only`、`complaint_visibility=own_region_masked`、`export_allowed=false`；开放导出需平台审批链（默认：区域管理员申请 → 平台运营 → 平台财务/超管；后台可配单级/双级）。
- 不可配置红线：原始身份证/证件照、原始手机号、支付凭证、其他区域/合作方数据、未满 18 周岁数据、健康/医疗/生物特征、原始附件下载；违反直接拒绝对应字段/导出。
- 导出：异步 `export_task`，文件短期签名链接+有效期+水印/脱敏；频控（每账号每小时次数/并发上限，默认值在详细设计评审确认）；未签 DPA/未完成隐私改版与告知同意前不开放区域用户信息/导出。
- 实现：`_shared/admin_scope.js`（拟）+ 规范源同步（`sync-*.ps1`/SHA 门禁）；数据投影统一 `applyDataPolicy`。

## 4. 结算规则配置中心与演练台账（P0b）

### 4.1 规则配置字段与默认模板（D-5，默认值待财务确认）
- 可配字段即 `region_settlement_rule` 全字段；发布校验：
  - `platform_fee_rate_bp + partner_share_rate_bp + provider_rate_bp = 10000`（若 base 不同按 `share_base` 公式校验，且任一方非负）；校验失败拒绝（`SETTLEMENT_RULE_UNBALANCED`）；
  - `effective_from/to` 不重叠（同区域/合作方同一时点仅一条 active）；版本单调递增；归档不改历史。
- **P0 演练默认模板（仅占位，上线前由财务确认）**：平台费率 1000bp（沿用现有 10% 全局配置，仅规则未配置时回退）；区域合作方分润 0bp（未启用分润，待合作合同确认）；服务者其余份额按现有订单口径；结算周期默认月结（自然月）；税费/发票主体默认平台；退款/取消/违约金冲抵顺序与比例设为"按配置、默认原路按比例冲回、已发生平台费不退"，需财务在 P0 详细评审确认。
- 订单/支付：取生效规则版本并固化 `settlement_rule_version`；后续改规则只影响新单。

### 4.2 台账与对账唯一清单（P0 可验收 vs P1）
| 对账项 | P0（演练，mock 支付） | P1（真实资金） |
|---|---|---|
| 订单金额 = 用户实付 + 优惠/补贴（按出资方） | 可核对（mock 支付记录） | 必须核对（支付流水） |
| 用户实付 = 支付流水 | **不验收（无真实流水）** | 必须核对（支付回执） |
| 服务者应得 = 订单 `partner_income_fen`+`tip_total_fen` 按规则；提现（`withdraw_record`）核对差额 | 可核对（以 TP-0.1 实核结果为准；`settlement` 若遗留只读不用于对账） | 必须核对 |
| 平台/区域台账 `settlement_ledger` 汇总 = `settlement_statement` | 可核对（`paid_simulated`、`simulate_flag=true`、水印） | 必须核对（`paid` 以支付回执为准） |
| 税费/发票/保证金/扣罚 | 仅规则结构校验，不对外 | 必须核对并留凭证 |

- 台账幂等键：`order_id + biz_type + ref_id`（唯一索引）；重放/并发 CAS 不双记；退款/取消/违约金/部分退款用反向或调整分录（不改原分录）；舍入余数归属按规则配置，单测覆盖边界。
- 对账单状态：`draft → confirmed → disputed? → paid_simulated`（P0）；`closed` 不可重算；调整走 `settlement_adjustment`（maker≠checker）；P1 增加 `paid`。
- **P0 不做**：真实分账/打款、补贴预算池与补贴分录验收（归 P1）。

## 5. 接口契约（P0）

### 5.1 接入方式（D-9）
- 全部后台 P0 action 新增 `admin-action/action_region_*.js`，由既有 `admin-action` 入口分发；**不改 admin-web 网关**（网关仅代理 `admin-action`）。独立 `region-admin` 留待 P1 后评估（需改网关，高风险另批）。
- 现有 C 端/订单云函数扩展：`demand-publish`、`order-create`、`order-action`、`payment-mock`、`order-timer` 接入 `_shared/region.js`（解析/快照/作用域）与 `_shared/admin_scope.js`；**不改既有 action 语义与状态机**。
- 方式：`region-timer` 拟增（或评估现有定时器），承载对账/资质到期提醒/迁移批次；所有导出/对账生成异步任务（`export_task`）。

### 5.2 P0 action 清单（草案，正式契约在编码前冻结）
| 域 | action 名（示例） | 作用域/权限 | 幂等/并发 | 主要错误码 |
|---|---|---|---|---|
| 区域 | region_list/region_create/region_update/region_set_status | 平台 P_SUPER/P_OPS | status CAS+原因+审计 | REGION_DISABLED/VERSION_CONFLICT |
| 分区/绑定 | region_org_bind/unbind/set_status/routing_config_set | 平台/区域按矩阵 | binding 唯一约束+CAS | REGION_ORG_CONFLICT |
| 合作方 | partner_org_apply/review/set_status/qualification_submit/qualification_review/manage_config_set/contract_set | 平台审核/区域提交 | 审核 CAS；参数版本化 | QUALIFICATION_EXPIRED |
| 数据策略/导出 | data_policy_get/set；export_task_create/list/approve/download | 平台/区域按矩阵 | 配置版本 CAS；防双批 | EXPORT_FORBIDDEN_FIELD/EXPORT_PENDING_LIMIT |
| 区域配置 | region_config_get/set/publish/rollback | 平台配置+区域只读 | version CAS | CONFIG_VERSION_CONFLICT |
| 结算规则 | settlement_rule_get/set/publish/rollback | 平台财务/超管 | rule_version 单调递增+平衡校验 | SETTLEMENT_RULE_UNBALANCED |
| 台账/对账 | ledger_list；statement_generate_async/poll/get/confirm；adjustment_request/approve | 财务双人+区域只读 | 任务幂等+唯一约束 | STATEMENT_CLOSED/STATEMENT_NOT_BALANCED/LEDGER_IDEMPOTENT_CONFLICT |
| 看板/工单 | region_dashboard；ticket_route/list（扩展既有） | 区域/平台按矩阵 | 查询缓存；导出任务 | SCOPE_FORBIDDEN |
| C 端扩展 | 发布/接单/订单/支付/退款既有 action + region 上下文 | 会话+服务端解析 | 沿用现有 | REGION_NOT_FOUND/REGION_CITY_DISABLED/REGION_NO_PARTNER |

- 错误码统一映射文案；不吞错、不靠前端隐藏做隔离。
- 后台异步任务：接口返回 `task_id`；轮询到 `success` 后取短期签名链接；同步请求目标 ≤8s（按网关门限留余量）。

## 6. 迁移、回填与回滚（P0a）

1. 建立默认区域：`region_default`（city_code=成都，覆盖全市未细分地址，status=active）；初始化默认分区映射 `district_mapping`（以现有 `location.district` 实测值为准，缺省落城市默认区）。
2. 回填字段：需求/订单/支付流水/退款/评价/工单/审计，按历史 `location.city/district` 与关联订单回填 `region_id/city_code/org_id=ORG_PLATFORM_SELF/region_config_version/settlement_rule_version`（默认规则）。
3. 流程：只读扫描→dry-run 异常清单（无法解析/跨区冲突/缺 city）→人工逐条确认或按白名单补充→分批回填（批次号记录、限制单批条数、写前备份）→抽查与对账→回读验证；异常不静默塞默认区域。
4. 回滚：保留批次号与回填前快照；可依批次回滚；迁移期间开关 `region_enforcement=shadow`（仅写字段，不改变旧过滤），验证后再切强制过滤。
5. 旧兼容：`resolveRegion(record) = record.region_id || legacyCityToRegion(location.city/district) || defaultRegion`；旧客户端只识 `city_enabled` 时提示不变；`city_enabled` 由区域发布/暂停 action 派生写回并失效缓存。
6. 测试夹具：`REGION_TEST_A/B`、`ORG_TEST_1/2`、`TEST_` 前缀订单/用户；清理必须按夹具前缀+ID 点名（§43），禁止按标记位全量删。

## 7. 测试与验收（P0 详细用例包，编入 test-acceptance 执行）

- 隔离/越权：A 区/合作方账号读/写/导出 B 区/合作方（订单、用户、投诉、台账、对账单、导出任务）全部拒绝；平台角色可跨区；缺 scope fail-closed；旧账号映射正确。
- 路由：分区命中/重叠拒绝；priority/weight/cursor 确定性；配额扣减并发 CAS 不超发；无可用合作方走 `ORG_PLATFORM_SELF`/`REGION_NO_PARTNER`；改派审批+审计且不改已支付/已结算订单。
- 快照：下单后改区域配置/规则，旧订单按旧版本；新单按新版本；旧订单读取无变化。
- 迁移：dry-run 异常清单、回填幂等、回滚演练；成都旧链路（发布/接单/确认/支付 mock/履约/评价/提现 mock）回归。
- 演练账：完成/取消（未支付/已接单）/全额退款/部分退款/违约金/爽约场景分录；幂等重放不双记；对账唯一清单 P0 项平衡；`paid_simulated`/水印；调整双人复核；关闭不可重算。
- 合作方：入驻→审核→active→保险/资质到期 `pending_renewal`→暂停→终止 SOP；保证金双人复核；未签 DPA 不可见用户数据。
- 导出/异步：未批不可导出；红线字段拒绝；频控；`export_task` 状态流转/到期失效；同步接口 ≤8s（现网复测口径）。
- 双端真机：仅回归既有成都流程（iOS/Android 各一次）与区域提示文案。

## 8. 实施顺序与回滚开关（对应最终执行方案）

- **P0a**：TP-0 实核 → 集合/索引 → `_shared/admin_scope.js` + 权限 → 区域解析/快照 → 迁移回填/兼容；开关 `region_enforcement`（shadow→enforce）+ 迁移批次回滚。
- **P0b**：结算真源落地（按 TP-0.1）→ 规则配置中心 → 演练台账/对账单 → 合作方管理模块 → 看板/导出/工单/定时任务；开关：导出默认关、对账演练水印不可关、P0 不开放真实付款。
- 每一步遵守 `verify:offline`/`verify:attest`、`check-doc-links`（改 docs）、最小改动（≤3 文件/≤30 行，超出先问）；未批准 `@VERIFIED` 不内改；不跳真机与审计。
- **P1 前置**：G0-2 支付合规、G0-3 隐私/DPA、G0-4 保证金/特许经营、R-11 环境隔离、真实支付沙箱/小额实单对账。

## 9. 仍未关闭/待外部输入（Gate 0）

1. G0-2 R-06 法务/财税/支付书面意见（D-2 主路径确认）。
2. G0-3 隐私政策改版+单独同意+平台↔合作方 DPA 模板。
3. G0-4 保证金法律性质/存管、特许经营定性、健康/陪诊边界。
4. G0-5 **已关闭**（R-11 书面豁免 2027-01-01 生效：dev 暂缓创建，P0a/P0b 写库在生产带约束进行，豁免全文见 [决策台账 v1.5](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md) §4）。
5. G0-6 业务默认模板：D-5 财务模板、D-4 分区映射/配额周期、D-6 导出审批链、D-7 法务合同模板、SLA 默认。
6. G0-7 技术实核：`settlement` 写入真源（TP-0.1）、网关/云函数超时（TP-0.2）、注入点/`@VERIFIED` 边界（TP-0.3）、`partner_profile` 扩展索引（TP-0.5）。
7. 具名责任人与截止日（D-8）：用户指派法务/财税/业务/技术负责人。
