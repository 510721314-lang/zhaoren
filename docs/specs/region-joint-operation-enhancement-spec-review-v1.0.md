# 《区域联营支撑能力增强技术方案 v1.0》双专家审核报告

| 项 | 内容 |
|---|---|
| 评审日期 | 2026-12-31 |
| 评审对象 | [region-joint-operation-enhancement-spec.md](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec.md) v1.0（设计稿·未实施） |
| 仓库快照 | HEAD `116c7f32` |
| 评审方式 | 按 `zhaoren-tech-review` 并行两位只读专家（general-purpose）：专家 A 事实核验 + 技术可行性；专家 B 完整性/偏离/合规/商务 |
| 处置规则 | 2/2 双确认 → 立项修订；1/1 但主对话可低成本核验 → 主对话核验采纳；1/1 低置信 → 登记 |
| 状态 | **审核完成；方案已按用户 2026-12-31 拍板与全部修订项升级至 v1.1**（见 §8 修订执行记录） |

## 1. 评审结论

- **方案方向可行**：区域域模型、作用域 RBAC、配置/规则快照、虚拟台账→持牌分账的分期边界、合作方治理与区域运营台的骨架成立；方案中现状引用与实测数字基本准确。
- **当前 v1.0 不宜直接进入 P0 详细设计/实施**：两位专家共同确认存在 **3 项 2/2 问题**（新旧结算双轨、环境隔离前置与既有裁定冲突、P0 mock 对账验收表述失真），另有 17 项经主对话核验采纳的 1/1 修正（含 6 项高优先）。
- **进入详细设计前的最低修订**：统一既有 `settlement/withdraw_record` 与新台账/提现/对账口径；纠正「平台直收」表述为持牌机构直收直付/分账并消除二清歧义；把环境隔离改为「商务确认后恢复（待拍板）」而非既定前置；将 P0 对账明确为演练口径并标 `paid_simulated`；补齐分润规则单一真源、状态枚举统一、3s 异步任务模型与终止处置 SOP；法务/财税/支付评审升为带责任人与时限的硬门禁。

## 2. 2/2 双确认问题（专家 A + B 均命中）

| 编号 | 问题 | 证据 | 严重度 | 建议处置 |
|---|---|---|---|---|
| RR-01 | 新旧结算双轨未对齐：方案称「无结算集合」，但仓库已有 `settlement`（按单结算：`base_fen/fee_fen/net_fen/state`）与 `withdraw_record` 提现链；拟增 `settlement_ledger/statement` 与之关系、去留、映射、提现纳入对账均未定义，存在重复记账/口径冲突风险 | [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L14)（`settlement` 在集合清单）、[init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L65-L66)（`settlement.idx_order_id`、`withdraw_record.idx_openid_created`）；[DATA_MODEL.md](file:///c:/zhaoren/docs/DATA_MODEL.md#L100)；方案 §2/§5/§9 | 高 | 方案 §2 改事实描述；§5/§9 明确旧 `settlement` 保留/映射/下线方案，台账与提现、`settlement` 的对账关系与唯一真源；提现纳入对账范围 |
| RR-02 | 环境隔离与既有用户裁定冲突：方案将「开发/生产环境隔离」列为 P0 必须前置；但 [env-isolation-spec.md](file:///c:/zhaoren/docs/specs/env-isolation-spec.md#L3) 记载阶段 2 于 2026-12-13 因计费/商务决策**暂缓**，恢复条件=商务确认后创建 dev 环境并给 `DEV_ENV_ID`；方案未引用该 spec 与 `real-pay-extend-funding-spec.md` | [env-isolation-spec.md](file:///c:/zhaoren/docs/specs/env-isolation-spec.md#L3)、[tech-debt-inventory-20261123.md](file:///c:/zhaoren/docs/tech-debt-inventory-20261123.md#L29)；方案 §13/§15/§16 | 高 | 改为「P0 前置但依赖用户恢复环境隔离决议；若继续暂缓须书面豁免并采用只读/写库四件套缓解」；引用两份既有 spec 并说明不重复立项 |
| RR-03 | P0 全 mock 下「四方差异为 0」与对账单 `paid` 状态易被误读为可对外真实结算；专家 A 另指台账/对账单状态枚举两套（9.1 `draft→confirmed→paid`，9.3 增 `disputed`） | 方案 §1/§9/§14（验收标准与对账单状态）；[release-zero-checklist.md](file:///c:/zhaoren/docs/runbooks/release-zero-checklist.md)（4.5/4.6 保持 mock）；PRD 模拟支付 | 中高 | 明确 P0 为「演练口径」，对账单状态用 `paid_simulated`（或 `settled_mock`），不得作为对外结算凭据；统一状态流转（draft/confirmed/disputed/paid_simulated/closed）并写不可逆规则 |

## 3. 1/1 主对话核验采纳问题（已核验，建议一并修订）

### 3.1 高优先（进入 P0 详细设计前必须修）

| 编号 | 问题 | 核验证据 | 建议处置 |
|---|---|---|---|
| RA-01 | 「平台直收」与「平台不归集资金」并列，直收口径容易被判二清 | 方案 §3/§9；合规常识与二清红线 | 统一改为「持牌支付机构直收直付/分账，平台只做订单/台账/对账，不归集资金」 |
| RA-02 | 平台费率有两个来源：全局 `admin_config.platform_fee_rate_fen` 与 `region_settlement_rule.platform_fee_rate_bp`，未定义唯一真源/优先级 | [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L115)、[init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L148-L151) | 指定唯一真源与兼容派生方向（建议全局默认作为缺省，结算规则为合同级生效真源；订单快照固定） |
| RA-03 | 合作方状态机两套枚举：5.1 `applied/reviewing/active/suspended/terminated` 与 §10 `approved/pending_renewal` | 方案 §5.1/§10 | 统一枚举并给状态流转表（含 `approved`、`pending_renewal` 的合法迁移） |
| RA-04 | 3s HTTP 网关硬限只对「并入 admin-action」备选提及；新 `region-admin` 仍经网关，导出/看板/对账生成/批量任务可能超时 | 方案 §12；现有网关代理超时口径 | 统一异步任务模型（`export_task`/`statement_generate` 异步轮询），同步接口仅做轻量查询/校验 |
| RA-05 | 合作方终止/资质过期/暂停后的在途订单、未结台账、保证金退还与扣罚、数据交还/删除无处置规则 | 方案 §10/§16 | 补终止处置 SOP：新单停止、在途订单走完、结算冻结期、保证金退还/扣罚顺序、数据交还与删除时限（依 DPA） |
| RA-06 | 法务/财税/支付评审仍是「默认假设·待拍板」，无责任人、时限、不决策后果，且未升为硬门禁 | 方案 §3/§17；`compliance` 类前置原则 | 设为 P1 硬门禁：责任人、完成判据、逾期不立项/不开放真实运营；列入待拍板项说明 |

### 3.2 中优先

| 编号 | 问题 | 核验证据 | 建议处置 |
|---|---|---|---|
| RB-01 | `supply_partner_region` 在 §8 使用，但 §5.1 拟增集合清单缺失 | 方案 §5.1 对比 §8 | 补集合定义或明确复用现有 `partner_profile` 加区域字段 |
| RB-02 | 导出审批/异步任务、区域工单路由无对应集合/任务模型 | 方案 §11/§12 | 补 `export_task`/审批单或复用现有任务集合的方案 |
| RB-03 | 新增 `_shared/admin_scope.js`、`_shared/region.js` 未写同步与 SHA 校验交付步骤；与 `_shared` 多副本机制不衔接 | `cloudfunctions/_shared` 多副本 + `sync-*.ps1` + `check-shared-sync` | 补充同步脚本/一致性门禁/交付步骤 |
| RB-04 | 旧 `role` 与新 `scope_role` 优先级、登录鉴权读取顺序未定义 | [admin-action/index.js](file:///c:/zhaoren/cloudfunctions/admin-action/index.js) 现有角色读取 | 明确 `scope_role` 优先、旧 role 默认平台级兼容、异常 fail-closed |
| RB-05 | 配置白名单键名与实现不一致：方案写 `rate_min/max`、`scene_default_rate`，实际为 `rate_min_fen/rate_max_fen/scene_default_rate_fen` | [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L148-L151) | 改为实际键名并加入配置门禁校验 |
| RB-06 | `city_enabled` 由区域派生后写回与缓存失效未定义（存在旧配置缓存滞后） | [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L116) | 补派生写回时机、缓存失效与旧客户端兼容说明 |
| RB-07 | 9.2 平衡式遗漏平台佣金/优惠/部分退款等场景，9.1 又写反向分录，缺场景分录对照表 | 方案 §9.1/§9.2 | 补齐平衡等式与「完成/取消/退款/部分退款/违约金/补贴」分录对照表 |
| RB-08 | P0 仅成都默认区域、无第二 org，无法验证「跨区零泄漏」；迁移仅按 city 回填，缺异常清单与回滚判据 | 方案 §5.3/§14/§15 | 补测试区域/测试 org 造数方案、回填失败异常清单与回滚判定标准 |
| RB-09 | 区域客服/争议 SLA 无量化指标（首响、裁决时限、升级触发、考核扣罚） | 方案 §11.2 | 补 SLA 数值表与超时升级/扣罚规则（可配置） |
| RB-10 | 未落实附录 A#10 青少年 200 元上限在区域可见/导出中的执行；陪诊/健康敏感信息仅一句「另行确认」 | [project-rules-core.md](file:///c:/zhaoren/.trae/rules/project-rules-core.md) 附录 A#10 | 补区域角色字段白名单、敏感/未成年人信息禁导出/脱敏规则 |
| RB-11 | 发票/税务主体、税负承担、保证金监管与退还、扣罚上限、争议仲裁缺失 | 方案 §5/§10/§16 | 由财税/法务出合同与开票口径后写入规则字段与风险台账 |
| RB-12 | 特许经营仅列「中」风险，未定性是否需备案与信息披露义务 | 方案 §16 | 法务出具模式定性意见后再锁定 R-01/R-02；合同中加风险提示 |
| RB-13 | 无工作量/成本/配额评估，P0 七项交付无依赖与排期；频控/反刷单仅列 P1 | 方案 §11/§15 | 补工作量/配额估算（标待实测）；P0 看板/导出先加频控与限流 |

## 4. 已验证属实的声明

- 39 集合（`init-db` 声明 32 + 运行时 7）、22 云函数目录、35 个 `action_*.js`、39 页/5 tabBar、后台 `R1/R2/R3`（[authz.js](file:///c:/zhaoren/cloudfunctions/admin-action/authz.js#L5-L9)）、全局 `platform_fee_rate_fen` 与 `city_enabled:['成都']`（[init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js#L115-L116)）、发布城市校验（[action_publish.js](file:///c:/zhaoren/cloudfunctions/demand-publish/action_publish.js#L306-L316)）——与实测一致。
- 方案「不做代码实施、不改现有核心状态机、P0 不涉真实资金」的方向成立；需按 RR/RA 条目补齐前置与口径。

## 5. 验证者修正/核验记录

- 专家 A 指「方案称无结算集合、实际已有 `settlement`」：主对话已核验 `init-db/index.js:14,65-66` 与 `DATA_MODEL.md:100`，确认属实，纳入 RR-01。
- 专家 A/B 关于环境隔离暂缓的指正：主对话已核验 [env-isolation-spec.md](file:///c:/zhaoren/docs/specs/env-isolation-spec.md#L3)（2026-12-13 用户裁定阶段 2 暂缓），确认方案 P0 既定前置与既有裁定冲突，纳入 RR-02。
- 专家 A 指配置键名不一致：主对话已核验 `init-db/index.js:148-151` 为 `_fen` 后缀，采用 RB-05。
- 未发现方案存在凭据/密钥明文；未做任何生产/云端写入。

## 6. 处置选项（待用户选择后再改方案）

- **A（推荐）**：按本报告 §2 + §3（全部 3 项 2/2 + 17 项核验采纳项）修订方案至 v1.1，重跑 `check-doc-links` 与 `verify:offline`，并更新 CHANGELOG。
- **B**：只修订 2/2 问题（RR-01~RR-03）与高优先项（RA-01~RA-06），中优先项 RB-01~RB-13 仅登记。
- **C**：仅记录本审核报告，不改方案（不推荐，2/2 问题未消除前不进入 P0 详细设计）。
- **E**：不处置（不推荐）。

## 7. 修订执行记录（2026-12-31）

- 用户拍板：R-01 平台直收后分润；R-02 城市内分区、一城多合作方；R-03 比例/结算周期/退款取消违约金冲抵/税费发票主体后台配置；R-04 数据可见与导出审批后台配置；R-05 并入 R-03；R-07 合作方主体（营业执照/保险/保证金/培训认证/签约与售后赔付）独立后台管理模块；R-12 先设计立项→批准→P0 实施。
- 方案升级为 v1.1：已吸收 RR-01~RR-03（与既有 `settlement`/`withdraw_record` 对齐、环境隔离改为 R-11 待拍板并引用 env-isolation-spec/real-pay-extend-funding-spec、P0 演练口径与 `paid_simulated`/disputed 状态统一）、RA-01~RA-06、RB-01~RB-13 全部条目；新增 R-10 同城多合作方路由（默认自动分配，待拍板）与 R-11 环境隔离恢复/豁免（待拍板）。
- 复核：方案 v1.1 已按实际键名 `rate_min_fen/rate_max_fen/scene_default_rate_fen` 修正；状态枚举统一为 `applied/reviewing/approved/active/pending_renewal/suspended/rejected/terminated`；补充 `region_org_binding/supply_partner_region/region_data_policy/export_task` 等集合；补充异步任务、`_shared` 同步、终止 SOP、SLA、合规红线与夹具测试。

## 8. 评审边界

- 两位专家均为只读评审；主对话仅写入本审核报告并核验引用；方案 v1.0 本身未改。
- 本轮未做云端访问、真实资金/支付机构沟通、法律意见出具；合规与商务建议需法务/财税最终确认。
- 本报告为设计阶段评审记录，不构成立项批准；P0 实施前仍需用户拍板 R-01~R-09 与法务/支付前置评审。
