# 区域联营决策台账（R-01~R-12 / D-1~D-10 / Gate 0 合规门禁）

| 项 | 内容 |
|---|---|
| 版本/状态 | v2.9 / 2027-01-02 / **TP-8 region-timer 定时任务已落地（P0b 第四任务包；独立轻量定时器周期对账/到期提醒/清理批次/配额告警；区域灰度白名单缺省空 fail-closed+总开关可停用+幂等+重试+告警+dry-run；云端已部署+触发器 regionTimer 每 15 分钟）**；TP-7 区域看板/导出/工单已落地（P0b 第三任务包；看板聚合/数据策略版本化/异步导出审批链+频控+令牌下载/工单路由+SLA 可配；导出默认关，G0-3 签署前按角色+策略显式开启）；TP-6 合作方管理独立后台模块已落地（P0b 第二任务包；入驻/审核/资质到期/配置与合同版本化/保证金双人复核/终止 SOP 演练）；TP-5 虚拟台账已落地（演练口径不涉真实资金）；用户拍板 **R-11=书面豁免**（十条草案确认生效）：dev 环境暂缓创建，P0a/P0b 写库在生产环境带约束进行，**G0-5 已关闭**；R-06 维持**默认假设（待最终拍板，依赖 G0-2）**；**R-08/R-09/R-10 已拍板（D-A：按默认假设实施）**；R-01~R-05/R-07/R-12 已拍板不变；D-11 数据库选型拍板（延续文档型）；**G0-7 已关闭**（报告 v1.1）；**G0-2/3/4/6 已指派**（截止 2027-01-15/01-10/01-15/01-08，AI 限底稿不代出具）；**D-C 已批准（L3 路径 B）**；**D-D 立项已批准（2027-01-01）：P0a TP-3 开工**（Gate 0 余项 G0-2/3/4/6 与 D-B 未过，用户明确指示 TP-3 先行——TP-3 为零行为变更结构准备，全局 fallback 兜底）；实施阶段开始 |
| 依据 | [最终执行方案 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-final-execution-plan-v1.0.md)、[方案 v1.8](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec.md)、[复审 v2](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec-review-v2.md) |
| 维护规则 | 状态取值：已拍板 / 已拍板（附外部条件）/ 条件待关闭 / 待指派；任何变更改本台账并回写方案版本 |

## 1. 用户已拍板（2026-12-31，含此前批次）

| 编号 | 事项 | 拍板结果 | 状态 |
|---|---|---|---|
| R-01 | 区域经营与结算模式 | 平台面向用户统一收款，按合同给区域服务商分润；资金通道按 R-06（优先持牌支付机构直收+分账） | 已拍板（P0 仅虚拟台账） |
| R-02 | 区域粒度与多合作方 | 按城市内分区；允许一城多合作方 | 已拍板 |
| R-03 | 分润规则 | 平台/区域/服务者比例、结算周期、退款/取消/违约金冲抵、税费与发票主体均后台管理配置 | 已拍板 |
| R-04 | 数据权限 | 订单明细/脱敏用户信息/投诉可见性、导出及审批层级后台配置；合规红线不可放宽 | 已拍板 |
| R-05 | 结算周期 | 并入 R-03 后台配置 | 已拍板 |
| R-07 | 合作方主体与资质 | 营业执照/保险/保证金/人员培训认证；签约主体与售后赔付由独立后台管理模块设置参数 | 已拍板（合同/责任条款须法务定稿） |
| R-12 | 推进方式 | 先设计文档立项（不改代码）→ 批准 → P0 实施 | 已拍板 |
| R-08/R-09/R-10 | 区域供给/营销补贴/多合作方路由 | **按默认假设拍板（2027-01-01 D-A 批准）**：R-08 耍伴分区认证+跨区默认关闭+自营兜底；R-09 预算池+熔断+退单回冲+反刷单（P1 落地，P0 不验收）；R-10 服务端顺序路由（分区→场景→绑定→priority→weight→自营池/拒绝）+人工改派审计+后台可配（详见方案 §3.2 三行） | 已拍板（D-A） |
| R-11 | 环境隔离 | **书面豁免**（用户 2027-01-01 确认十条草案，替代同日「恢复隔离」拍板）：dev 环境暂缓创建——实测新建环境仅 PostgreSQL（与生产文档型不等价）且项目未上线无真实用户数据；P0a/P0b 写库型开发在生产 cloud1 带约束进行：写库范围按 P0 详细设计批准版点名（未列明拒绝、存量字段语义禁改/存量数据禁删）、迁移批次 ≤500+dry-run+备份回滚+夹具 §43 前缀清理+回读；**提审上线或真实用户数据产生前自动失效，违反任一条款即吊销** | 已拍板（书面豁免生效；G0-5 已关闭） |

## 2. 原待拍板项：按用户 2026-12-31 指示改为默认假设写入方案（待最终拍板）

> 用户 2026-12-31 指示：**R-06/R-08/R-09/R-10/R-11 按默认假设写入方案**，状态为「默认假设（待最终拍板）」，不视为已拍板；P0 代码实施前须最终确认（R-06 另需法务/财税/支付机构书面意见）。
> 2027-01-01 更新：用户拍板 **R-11=恢复 dev 环境隔离**（移入 §1，附条件 G0-5）；**R-06/R-08/R-09/R-10 经用户确认暂不拍板**，维持默认假设（待最终拍板）。
> 2027-01-01 二次更新：经核实「文档型新建入口已不存在」（官方公告 2026-10-30 起新建环境仅 PG，安全规则 JSON 表达式仅存量环境提供）+ 项目未上线无真实用户数据，用户确认 R-11 改为**书面豁免**（十条草案生效，见 §1 R-11 行与 §4 G0-5），替代「恢复隔离」拍板。

| 编号 | 事项 | 默认假设（待最终拍板） | 条件与备注 |
|---|---|---|---|
| R-06 | 真实支付与分账合规路径 | **默认假设（待拍板）**：优先**持牌支付机构直收+分账**（平台作为交易/服务主体收服务费，合作方按合同分润）；备选为经法务/财税/支付机构确认的平台直收分润；不得形成无真实交易背景资金归集（二清） | **外部条件**：法务/财税/支付机构书面确认前不开放真实资金；P0 仍 mock、台账仅演练 |
| R-08 | 区域供给策略 | **已拍板（2027-01-01 D-A：按默认假设实施，见 §1）**：耍伴目标城市/分区认证，维护于 `partner_profile` 区域扩展字段；跨区默认关闭；供给不足平台自营兜底 | 运营默认模板待落表单；开放跨区另行拍板 |
| R-09 | 营销补贴承担与上限 | **已拍板（2027-01-01 D-A：按默认假设实施，见 §1）**：平台/合作方分设预算池；活动/月/券种/单用户/单日/总补贴上限；预算耗尽自动熔断；退单回冲；下单时归因；反刷单；入台账与对账单 | 默认值由运营/财务给模板；P0 不验收补贴（归 P1） |
| R-10 | 同城多合作方路由 | **已拍板（2027-01-01 D-A：按默认假设实施，见 §1）**：服务端顺序：分区匹配（精确区县/街道码→城市默认区，重叠校验拒绝）→场景白名单→绑定 active/配额未满/资质有效→`priority` 降序→同优先级 `weight` 份额/轮转（cursor/seed 确定性）→无可用走平台自营池（`ORG_PLATFORM_SELF`）或拒绝 `REGION_NO_PARTNER`；`routing_mode`（priority/weighted/manual）在 `region_config`；容量配额按 `quota_period`（默认自然月可配）CAS 扣减；运营改派走 `region_assignment_override`（申请+审批+审计），不改已支付/已结算订单；用户端不选合作方 | 默认路由模式/配额周期/分区映射表由运营在详细设计确认 |

## 3. 最终执行方案决策（D-1~D-10，用户 2026-12-31「接受上述建议」）

| 编号 | 决策 | 结果 | 备注 |
|---|---|---|---|
| D-1 | 执行路线 | 批准 Gate 0 → P0a → P0b → P1 → P2；先出版本 v1.3 与 P0 详细设计，不写业务代码 | 已记录 |
| D-2 | R-06 支付路径 | **改为默认假设（待最终拍板）**：主路径持牌直收+分账；平台直收分润作为法务确认后的备选；未确认前不开放真实资金 | 2026-12-31 用户指示 R-06 按默认假设；外部条件 |
| D-3 | R-11 环境隔离 | **已拍板（2027-01-01）：书面豁免**（十条草案确认生效，替代同日「恢复隔离」拍板）；P0a/P0b 写库在生产带约束进行，豁免于提审上线/真实用户数据前自动失效 | 用户 2027-01-01 确认豁免；G0-5 已关闭（豁免即关闭判据） |
| D-4 | R-10 路由默认值 | **改为默认假设（待最终拍板）**：分区→场景→绑定 active→priority→weight→平台兜底；默认用户不选合作方 | 2026-12-31 用户指示 R-10 按默认假设；配额周期/分区映射表在详细设计确认 |
| D-5 | 结算规则默认模板 | 由财务给模板（比例/周期/税费发票主体/冲抵）；P0 用演练模板 | 模板细则待财务确认 |
| D-6 | 数据策略默认 | 默认 `summary/masked_only/own_region_masked/export=false`；导出平台审批；红线不可配置 | 已记录 |
| D-7 | 合作方参数模板 | 执照/保险/保证金/培训认证必选；签约主体/售后赔付由法务定稿；保证金专户/存管 | 法务/财税定稿 |
| D-8 | 合规责任人 | 按角色指派：法务负责人（R-06/隐私告知同意与 DPA/保证金/特许经营）、财税负责人（税票）、业务负责人（默认参数/SLA）、技术负责人（技术前置实核） | 具名人员与截止日待用户指派（§4） |
| D-9 | 网关接入 | 首批区域后台 action 并入既有 `admin-action` 新增 `action_region_*.js`，不改 admin-web 网关；独立 `region-admin` 需改网关，另行批准 | 已记录 |
| D-10 | P0 详细设计立项 | 批准启动 P0 详细设计（仅设计/评审/只读核验，不改代码） | 已产出 [P0 详细设计 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-p0-detailed-design-v1.0.md) |
| D-11 | 数据库选型 | **延续文档型数据库**（与生产 `cloud1` 文档型一致），不迁移 PostgreSQL/关系型；区域联营拟增集合均按文档型集合设计 | 用户 2027-01-01 拍板「确认延续文档型，与当前系统保持一致」；背景：官方 2026-10-30 起新建环境仅 PG（见 D-3/R-11），存量文档型环境不受影响 |

## 4. Gate 0 合规/决策门禁台账（待指派具名责任人与截止日）

| 编号 | 门禁 | 建议责任角色 | 关闭判据（书面） | 截止日 | 状态 |
|---|---|---|---|---|---|
| G0-2 / R-06 | 真实支付与分账合规 | 用户本人（对接外部律所/财税/支付机构）+ AI（征询提纲底稿） | 法务/财税/支付机构书面意见：主路径/备选、二清边界、税务/发票/分账方案；不通过不开放 P1 真实资金 | 进行中·截止 2027-01-15 | AI 起草征询提纲（含 G0-4 定性问题合并委托） |
| G0-3 | 用户告知同意与 DPA | 用户本人（审定签署）+ AI（初稿起草） | 隐私政策改版含区域合作方接收方清单、单独同意链路、平台↔合作方 DPA 模板、字段最小必要清单；未签 DPA/未改版不开放区域用户数据 | 进行中·截止 2027-01-10 | AI 起草隐私告知 + DPA 初稿 |
| G0-4 | 保证金/特许经营/健康边界 | 用户本人（对接法务，与 G0-2 同所委托一次问清）+ AI（定性问题清单并入 G0-2 提纲） | 保证金法律性质与专户/存管结论；是否构成特许经营及备案/信息披露义务；陪诊/健康场景资质与 `region_data_policy` 硬拒规则 | 进行中·截止 2027-01-15 | 定性问题并入 G0-2 征询提纲 |
| G0-5 / R-11 | 环境隔离 | 用户 + 技术负责人 | **关闭判据（书面豁免路径，2027-01-01 用户确认十条草案生效）**：写库范围按 P0 详细设计批准版点名（未列明拒绝、存量字段语义禁改/存量数据禁删）、迁移批次 ≤500+dry-run 影响清单核对、每写库 PR 备份+回滚点+回读核验、夹具 §43 前缀+点名注册+清理回读、配额纪律不放宽、豁免于提审上线/真实用户数据前自动失效、违反即吊销。背景实测（2027-01-01）：IDE 云开发控制台 v2.0.5 新建环境固定 PostgreSQL（与生产文档型不等价，个人版 ¥19.9/月起）；官方公告 2026-10-30 起全渠道新建环境不再提供文档型选项，文档型 dev 入口不存在 | 已指派（用户本人确认） | **已关闭（书面豁免 2027-01-01 生效）** |
| G0-6 | 业务默认参数 | 用户本人（拍板）+ 财务/运营（口径提供）+ AI（模板初稿） | D-4/D-5/D-6/D-7 默认模板确认并录入详细设计 | 进行中·截止 2027-01-08 | AI 起草默认参数模板初稿 |
| G0-7 | 技术前置实核 | 技术负责人（用户 2027-01-01 授权 AI 执行） | ①结算真源（`settlement` 全量写入核对 vs `order_main.partner_income_fen`+`tip_total_fen`−`withdraw_record`）；②网关/函数超时现网复测；③费率注入点与 `@VERIFIED` 边界；④`partner_profile` 扩展字段与索引 | 已关闭 | [TP-0 实核报告 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-tp0-verification-v1.0.md)：仓库侧 5 项（settlement 无写入方落分支 A、5 处费率注入点行号确认、39=32+7 口径吻合）+ 云端 3 项（39/39 集合存在、幽灵候选=空集合未启用、S1 超时实测 15.6/17.6min 与 pay_expire 写点 30min 精确） |

## 5. 更新记录

| 日期 | 版本 | 变更 | 依据 |
|---|---|---|---|
| 2026-12-31 | v1.0 | 新建：记录 R-01~R-12 与 D-1~D-10 用户接受建议结果；登记 Gate 0 合规门禁（责任角色/判据/截止日待指派） | 用户 2026-12-31「接受上述建议」 |
| 2026-12-31 | v1.1 | 按用户指示将 R-06/R-08/R-09/R-10/R-11（对应 D-2/D-3/D-4）由「已按建议拍板」改为「默认假设（待最终拍板）」；R-01~R-05/R-07/R-12 已拍板不变；D-1 路线/D-9 接入选型/D-10 P0 详细设计立项保留；Gate 0 清单不变 | 用户 2026-12-31「改为默认假设」 |
| 2027-01-01 | v1.2 | 用户拍板 R-11=恢复 dev 环境隔离（移入 §1 已拍板，附条件 G0-5）；R-06/R-08/R-09/R-10 经用户确认暂不拍板，维持默认假设（待最终拍板）；D-3 状态同步；G0-5 标注方向已拍板、书面豁免路径作废 | 用户 2027-01-01 拍板（R-11=A 恢复隔离；其余暂不拍板） |
| 2027-01-01 | v1.3 | G0-5 增实测注记：用户授权经 IDE 云开发控制台 v2.0.5 尝试创建 dev 环境，实测「创建新环境」固定 PostgreSQL 数据库（与生产 cloud1 文档型不一致）、个人版 40,000 点/月、最低 ¥19.9/月自动续费；用户决策暂不创建不付费，恢复隔离路径待定（文档型入口核实或书面豁免）；台账状态与方案 §13.1 同步 | 用户 2027-01-01「先取消并回写台账」 |
| 2027-01-01 | v1.4 | 核实文档型 dev 入口不存在（官方公告 2026-10-30 起新建环境仅 PG；存量不受影响；安全规则 JSON 表达式仅存量环境提供）→ 用户拍板 R-11 改**书面豁免**（十条草案确认生效，替代「恢复隔离」）：dev 环境暂缓创建、P0a/P0b 写库在生产带约束（范围点名/批次≤500/dry-run/备份回滚/夹具 §43/回读），提审上线或真实用户数据前自动失效；G0-5 关闭；D-3/§1 R-11/§2 注记同步 | 用户 2027-01-01「确认生效」 |
| 2027-01-01 | v1.5 | 新增 **D-11 数据库选型**：延续文档型数据库（与生产 `cloud1` 一致），不迁移 PostgreSQL/关系型；区域联营拟增集合均按文档型集合设计；方案 §13.1 标注同步 | 用户 2027-01-01「确认延续文档型 与当前系统保持一致」 |
| 2027-01-01 | v1.6 | **G0-7 TP-0 仓库侧实核完成**：settlement 无写入方（真源=order_main+withdraw_record）、5 处费率注入点行号无漂移、超时窗口 S1=15min/S0=30min、partner_profile 查询形态与索引建议、集合 39=32+7 口径与代码吻合（运行时新增 7 个实名）；产出 [TP-0 实核报告 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-tp0-verification-v1.0.md)；云端 2 项（定时器日志复测/39 集合回读）待安排 | 用户 2027-01-01「启动 G0-7 技术前置实核」 |
| 2027-01-01 | v1.7 | **G0-7 关闭**：云端 3 项取证完成（用户安排时段）——39/39 集合云端存在、insurance_record/study_records 空集合未启用定性、S1 超时实测 15.6/17.6min 与 pay_expire 写点精确 30min、timer 延迟≈1 触发周期；报告升 v1.1，遗留仅 L3（@VERIFIED 区间精读，P0a 前做） | 用户 2027-01-01「安排云端只读核验时段，请协助执行」 |
| 2027-01-01 | v1.8 | **G0-2/3/4/6 指派落库**：责任人=用户本人（对接外部/审定签署/拍板）+ AI（底稿起草，限提纲/初稿/模板，不代出具正式书面意见）；截止日 G0-2=2027-01-15、G0-3=2027-01-10、G0-4=2027-01-15（并入 G0-2 同所委托）、G0-6=2027-01-08；G0-4 定性问题并入 G0-2 提纲 | 用户 2027-01-01「指派 G0-2/G0-3/G0-4/G0-6 的责任人和截止日」确认建议表 |
| 2027-01-01 | v1.9 | **D-C/D-A 批准落库**：D-C=L3 @VERIFIED 边界清单批准（路径 B：5 文件注入点改造、@VERIFIED 文件零触碰、快照不可变、TP-3 改动清单授权）；D-A=**R-08/R-09/R-10 按默认假设拍板**（移入 §1，§2 状态同步；R-06 仍待 G0-2）；方案升 v1.8 同步 | 用户 2027-01-01「批准上述事项」（D-C+D-A） |
| 2027-01-01 | v2.0 | **D-D 立项批准落库，P0a TP-3 开工**：用户明确指示 TP-3 先行（Gate 0 余项 G0-2/3/4/6 与 D-B 未过——TP-3 为零行为变更结构准备，全局 fallback 兜底现网行为不变）；蓝图=[TP-3 改动清单 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-tp3-change-list-draft-v1.0.md)（路径 B：`_shared/region.js` + 5 注入点，@VERIFIED 零触碰）；TP-1（云端建集合）等写库任务仍按 R-11 豁免节奏待 G0 收尾 | 用户 2027-01-01「D-D 立项已批准，按清单开始实施 TP-3 改动」 |
| 2027-01-01 | v2.1 | **TP-2 权限作用域落地（roadmap ☐→✅）**：用户指示「继续执行 TP-2 权限 admin_scope 改造」——[admin_scope.js](file:///c:/zhaoren/cloudfunctions/_shared/admin_scope.js) 规范源（resolveScope/assertScope/scopeFilter/applyDataPolicy + canScopeAccess/validateScopeAccount/canExport；fail-closed；红线七类恒强制）+ admin_accounts 双轨扩展（scope_role/org_id/region_ids，R_* 必绑范围）+ admin-action 身份链接线（旧链路零行为变更，fail-open 缺口顺带收口）+ SYNC_MAP/sync-admin_scope.ps1 SHA 门禁 + 越权单测 28/28 离线全绿 + admin-action 部署冷启动核验；P0 口径：SCOPE_ACTION_GRANTS 未声明=拒，「按授权/审批链」细粒度项与区域资源字段过滤随 TP-4+ 接线；无新决策点，TP-2 行为既定方案 §5.2/§6.2/§6.4 的落地 | 用户 2027-01-01「继续执行 TP-2 权限 admin_scope 改造」 |
| 2027-01-01 | v2.2 | **TP-4 存量回填落地，P0a 四任务包全 ✅**：用户「继续」（确认关口选项跳过=按推荐方案自主推进）——默认区域三件（region_default 成都 + config v1 + rule v1 **1000bp=现行全局等价** + ORG_PLATFORM_SELF 哨兵）+ 27 批点名回填（demand 6016+order_main 282，不写版本字段保存量单恒全局守卫）+ R-11 条款③备份三件套 + 回读对账闭合 + 真机回归 ALL PASS（成都新单区域路径首次贯通、费率无感）；异常清单 395 条登记待人工映射（禁静默塞默认区域，方案 §5.3.2）；[批次报告 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-tp4-backfill-report-v1.0.md)；下一步 Gate P0a 报告→用户签 | 用户 2027-01-01「继续」 |
| 2027-01-02 | v2.3 | **TP-4 补录批次 TP4-BF-20270102-SUP1（「川省成都」7 条回填）+ 异常清单取证定处置**：用户 2027-01-02「继续执行 TP-4 存量回填」——云端复核主批次无误后对异常清单只读取证（坐标框+创建时间+地点名）：川省成都 7 条坐标成都锦江区盐道街（手误串、零订单）；`??` 225 条全 2026-10-17 单日批量、地点名多乱码、坐标簇成都双流（疑似脏数据）；重庆市 48/48 在重庆框；订单失联 112 无 demand。用户确认**仅回填「川省成都」7 条**（选项「仅回填川省成都 7 条（推荐）」）→单批 `$set` 回填 n=7/nModified=7→回读 demand region_default 6016→6023、未回填 280→273、`??` 组 0 未触碰；异常清单 395→388（`??` 226 登记待数据治理，重庆 50 待重庆区域，失联 112 随单处置）；批次凭证 `demand_supplement01_20270102.json`+deploy-log 批次行；报告 §九；下一步 Gate P0a 报告→用户签 | 用户 2027-01-02「继续执行 TP-4 存量回填」+ 选项确认 |
| 2027-01-02 | v2.4 | **Gate P0a 报告 v1.0 已出，待用户签核**：用户指示「起草 Gate P0a 报告供我签核」——[报告 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-gate-p0a-report-v1.0.md)（快照 `5dcc6e74`）：四项门槛（夹具隔离/verify:offline+双端真机/数据策略与导出拒绝/迁移 dry-run）AI 核验全过+越权全拒专项（离线 28/28+身份链结构+线上越权面未激活）+豁免遗留透明列出（G0 余项/D-B 归 P1/异常清单 388/enforcement 归 P1）+AI 结论=建议放行 P0b；**Gate 状态=⏳ 待用户签核（签核区留白），签核前 P0b 不开工** | 用户 2027-01-02「起草 Gate P0a 报告供我签核」 |
| 2027-01-02 | v2.5 | **✅ Gate P0a 签核通过，P0b 放行**：用户会话内签核「通过，放行 P0b」（原文，AI 代录进[报告 §六](file:///c:/zhaoren/docs/specs/region-joint-operation-gate-p0a-report-v1.0.md)签核区，push 三方核 SHA 为凭）——P0a 全闭环（TP-1/2/3/4+Gate），P0b 开工解锁：TP-5 虚拟台账（幂等键 `order_id+biz_type+ref_id` 只追加；真源=order_main+withdraw_record，settlement 遗留只读）→ TP-6 合作方模块 → TP-7 看板/导出/工单（**G0-3 签署前导出不开放**）→ TP-8 region-timer → Gate P0b；约束不变：D-B/G0-2 为 P1 TP-9 硬门禁，region enforcement 影子→强制归 P1 | 用户 2027-01-02「通过，放行 P0b」 |
| 2027-01-02 | v2.7 | **TP-6 合作方管理独立后台模块落地（P0b 第二任务包 ✅）**：用户「继续执行 TP-6 合作方模块」——`_shared/partner_org_rules.js` 纯规则规范源（状态机/CAS 迁移/资质到期 `QUALIFICATION_EXPIRED`/DPA 门控 `canViewUserData`/配置合同版本单调+快照+回滚/保证金双人复核 `DEPOSIT_DUAL_REVIEW_REQUIRED`/终止 SOP 五步有序+冻结期 `TERMINATION_FREEZE_ACTIVE` 与演练 `drill=true`；敏感字段 AES-256-GCM `_enc`+`_mask` 输出永不回明文；sync 副本+SYNC_MAP）+ `admin-action/action_region_partner.js` 13 actions（partner_org_list/get/apply/review/set_status/terminate_sop、partner_qualification_submit/review/expire_scan、partner_manage_config_set/rollback、partner_contract_set/rollback；SCOPE_ACTION_GRANTS 按方案 §6.2：P_OPS 写/审/状态/终止/配置合同、P_AUDIT 读+审、R_ADMIN 区域提交+本合作方只读审、R_REVIEW 只读审、P_FINANCE 无；到期扫描仅平台）+ 铁律（状态 CAS `ORG_STATUS_CONFLICT`；终止只走 SOP `ORG_TERMINATE_USE_SOP` 启动即停新单+级联绑定停用、finalize 级联 `terminated`；暂停/待续期/终止级联绑定 `suspended_by_org` 可逆；配置/合同原因必填+版本快照+回滚追加新版本 `rolled_back_from`+审计 P2 变更前后；`user_data_visible` 随 DPA 切换）+ 资质到期扫描 active→pending_renewal `qualification_expired`（限新单不追溯）；测试 21 纯规则+9 入口全绿、verify:offline EXIT=0（A/B 503/1417 用例/146 known）、admin-action 已部署+冷启动 2/2 `admin_no_openid`+回读 4 文件 SHA 一致；无新决策点（严格按 P0 详细设计 §2.1/§5.2、方案 §5.1/§10、G0-6 占位默认落地，G0-4/G0-6 未决项维持占位可配+审计）；下一步 TP-7 看板/导出/工单（G0-3 签署前导出维持不开放） | 用户 2027-01-02「继续执行 TP-6 合作方模块」 |
| 2027-01-02 | v2.8 | **TP-7 看板/导出/工单落地（P0b 第三任务包 ✅）**：用户「继续执行 TP-7 看板/导出/工单」——`_shared/region_ops_rules.js` 纯规则规范源（看板 filters 校验+聚合指标 26 行/红线字段七类导出拒绝+字段白名单投影/数据策略默认导出关+枚举校验+版本合并/审批链 P_OPS→P_FINANCE 逐级+防自批+防同人连批/频控 2·3·5/令牌下载+过期/取消/SLA 默认 2/24/48/72h 可配+状态判定/工单路由+升级链 R_CS→R_ADMIN→P_OPS+操作校验+openid 脱敏；sync 副本+SYNC_MAP）+ `admin-action/action_region_ops.js` 15 actions（region_dashboard、dashboard_export_async、data_policy_get/set/rollback、export_task_create/list/poll、export_approve、export_task_download、export_task_cancel、ticket_route、ticket_list、ticket_sla_get、ticket_sla_set；HANDLERS 注册+SCOPE_ACTION_GRANTS 矩阵）+ 铁律（**导出默认关** `export_allowed=false`、非平台未签 DPA `EXPORT_DPA_REQUIRED`、红线字段拒绝 `EXPORT_FORBIDDEN_FIELD`、未批不可导出 `EXPORT_NOT_APPROVED`、审批 CAS `EXPORT_TASK_CONFLICT`+`EXPORT_SELF_APPROVAL`、频控 `EXPORT_PENDING_LIMIT`、令牌 `EXPORT_TOKEN_INVALID`+过期 `EXPORT_TASK_EXPIRED`+水印/simulate_flag；数据策略版本单调旧版归档+回滚追加新版本 `rolled_back_from`+原因必填+审计 P2；工单作用域隔离+脱敏投影+SLA 模板版本 CAS+历史 cap20+审计 P2）+ `export_task` 云端集合+2 索引建成+集合名单 51×5 同步+init-db 登记 + 测试 15 纯规则+8 入口全绿、verify:offline EXIT=0（A/B 518/1440 用例/161 known）、admin-action 已部署+冷启动 2/2 `admin_no_openid`+回读 6 文件 SHA 一致；无新决策点（严格按 P0 详细设计 §2.1/§5.2、方案 §11/§12.2、G0-6 占位默认落地，G0-3 签署前导出维持默认不开放）；下一步 TP-8 region-timer 与 Gate P0b | 用户 2027-01-02「继续执行 TP-7 看板/导出/工单」 |
| 2027-01-02 | v2.6 | **TP-5 虚拟台账落地（P0b 首个任务包 ✅）**：用户「继续执行 TP-5 虚拟台账改造」——`_shared/settlement_rules.js` 纯规则规范源（20 导出：规则平衡 `SETTLEMENT_RULE_UNBALANCED`/生效窗重叠 `SETTLEMENT_RULE_OVERLAP`/版本单调/幂等键 `order_id+biz_type+ref_id`/分摊舍入余数归属/退款反向冲抵/台账汇总/状态机/对账清单+差异队列；与 `splitOrderAmount` 逐分等价单测；sync 副本+SYNC_MAP）+ `admin-action/action_region_settlement.js` 15 actions（规则配置中心 get/set/publish/rollback、ledger_list、对账单 generate_async/poll/get/list/confirm/dispute/simulate_pay/close、调整单 request/approve；SCOPE_ACTION_GRANTS 按方案 §6.2 矩阵：P_FINANCE 写/P_OPS 只读/R_ADMIN 只读/R_FINANCE 本区只读+调整单发起复核）+ 演练铁律（台账只追加幂等；退款 `refund_reverse` 反向分录不改原分录；状态机 `closed` 终态 `STATEMENT_CLOSED`、确认前强制台账=对账单 `STATEMENT_NOT_BALANCED`、`simulate_flag`/水印不可关、P0 无真实 `paid`；调整单 maker≠checker `ADJUSTMENT_SELF_REVIEW`；差异入 `settlement_adjustment` pending `system_reconcile`；真源=order_main+withdraw_record，settlement 遗留只读）+ 差异队列幂等；测试 20+14 全绿、verify:offline EXIT=0（A/B 490/1387 用例/133 known）、admin-action 已部署+冷启动 2/2+回读 4 文件 SHA 一致；无新决策点（严格按 P0 详细设计 §4/§5.2 与方案 §6.2 落地）；下一步 TP-6 合作方模块 | 用户 2027-01-02「继续执行 TP-5 虚拟台账改造」 |
| 2027-01-02 | v2.9 | **TP-8 region-timer 定时任务落地（P0b 第四任务包 ✅）**：用户「继续执行 TP-8 region-timer」——`_shared/region_timer_rules.js` 纯规则规范源（默认配置/归一/严格校验+补丁合并/灰度与四重任务与门/北京日界+对账周期/确定性幂等 ID/资质到期判定/工单 SLA 超时阶段/终止冻结期届满/导出过期清除与旧日志清理判定/配额饱和度与积压/重试指数退避+dead 队列；sync 副本+SYNC_MAP 增补 region-timer 消费方 `region_timer_rules.js`/`settlement_rules.js`）+ 新建独立轻量云函数 `region-timer`（Nodejs16.13/60s/256MB；入口鉴权=SCF 定时触发器 regionTimer 或管理员 admin_openids；配置 doc `admin_config.region_timer` 版本化+审计、状态 doc `region_timer_state` 心跳/retry_queue；**无新增集合**）+ 四任务（周期对账含退款 refund_reverse 核对+差异入队 settlement_adjustment pending system_reconcile+报告幂等+P1 diff 告警；到期提醒含资质过期级联 pending_renewal+绑定 suspended、临期提醒、工单 SLA 按日提醒、终止冻结期届满提醒；清理批次含过期导出归档、终态结果快照/令牌清除、旧定时器日志清理；配额告警含绑定饱和度/导出积压/日用量）+ 铁律（**区域灰度**白名单缺省空 fail-closed、region disabled/缺失跳过；**可停用** enabled=false skipped disabled；任务级/区域级双层与门；确定性 _id 幂等；异常入 retry_queue 指数退避+达上限 P1 task_dead；dry_run 零业务写入零告警；P1 告警写 platform_event 复用 order-timer error_scan 推送）+ 部署（tcb fn deploy region-timer --force 新建成功；fn trigger create regionTimer `0 */15 * * * * *` 成功；fn list/detail 核验 runtime Nodejs16.13/超时 60/触发器存在；冷启动 invoke 2/2 `rt_forbidden` 优雅返回；回读 5 文件 SHA 一致；默认白名单空上线即全停）+ 测试 15 纯规则+9 入口全绿、verify:offline EXIT=0（A/B 518/1464 用例/161 known）；无新决策点（严格按 P0 详细设计 §12.1 与 TP-8 口径落地，未新开集合、未触碰 @VERIFIED）；下一步 **Gate P0b**（P0b 四任务包全部完成） | 用户 2027-01-02「继续执行 TP-8 region-timer」 |
