# 区域联营 G0-6 业务默认参数模板（初稿）v1.0

| 版本/状态 | v1.1 / 2027-01-02 / **部分确认**（AI 起草初稿；2027-01-02 用户确认 P0-L9/timer 相关非占位默认参数：SLA 2/24/48/72h+penalty 5、quota 90%/30min/200、cleanup/事件日志 30d/批次 200、reconcile 1d/50、remind 30d、`region_data_policy` 默认安全档；保证金/保险/发票主体等占位项仍待 G0-2/财务/运营，G0-6 全量关闭待补齐） |
|---|---|
| 服务门禁 | G0-6（业务默认参数，截止 2027-01-08）：D-4/D-5/D-6/D-7 默认模板确认 |
| 依据 | [决策台账 v1.8](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md) §3 D-4~D-7；[方案 v1.7](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec.md) §7/§9/§10；P0 详细设计 §数据模型 |
| 纪律 | 现网实收口径（`platform_fee_rate_fen` 默认 1000=10%，万分比整数，`Math.round` 余数归平台）为基线，**区域模板不得与现网服务者应得口径冲突** |

## 一、`region_settlement_rule` 默认模板（D-5 · 财务口径待确认）

| 参数 | 拟默认值 | 说明/依据 | 状态 |
|---|---|---|---|
| `platform_share_bp` | 1000（10%） | 与现网 `platform_fee_rate_fen=1000` 一致（万分比） | 待财务确认 |
| `partner_share_bp` | 0（P0=0） | P0 无真实合作方分润；P1 由合同定（建议区间 1000~3000） | 待财务+合同 |
| `provider_share_bp` | 9000（90%） | = 10000 − 1000 − 0，服务者应得口径与现网一致 | 平衡校验必过 |
| 舍入余数归属 | 平台（沿用 `Math.round` 余数归平台） | money_rules.js 现行为 | 沿用待确认 |
| 结算周期 `settle_cycle` | 月结 · T+7 划付 | R-05 并入后台可配；P0 为 `paid_simulated` 演练 | 待财务确认 |
| 冲抵规则 | 取消已支付：违约金 = min(订单 10%, 2000 分)；爽约：服务者侧扣罚入台账反向分录 | 方案 §9 场景分录清单 | 待财务确认 |
| 税费/发票主体 | 占位：平台向用户开票，合作方就分润向平台开票 | 依 G0-2 财税意见（T1~T5）定稿 | 待 G0-2 |
| 生效期 | 模板发布即生效，改则新版本，旧单按快照 | 版本单调+不重叠校验（`SETTLEMENT_RULE_UNBALANCED`） | 已定（方案 §9） |

## 二、`region_config` 默认值（D-4 · 运营口径待确认）

| 参数 | 拟默认值 | 说明/依据 | 状态 |
|---|---|---|---|
| `routing_mode` | `region_default`（分区→场景→绑定→priority→weight→平台兜底） | R-10 顺序固化 | 待用户拍板 R-10 后对齐 |
| 跨区接单 | 默认拒绝（`CROSS_REGION_FORBIDDEN`） | R-08 跨区默认关闭 | 待 R-08 拍板 |
| 场景白名单 | 空（=该区未开放任何场景，试点区显式配置） | fail-closed | 待运营确认 |
| 配额周期 `quota_period` | 月 | R-08 供给配额 CAS 扣减 | 待运营确认 |
| 超时覆盖（s1/s0_timeout_min） | 不覆盖（沿用全局 15/30min） | TP-0.2 实证全局值有效 | 待运营确认 |
| `district_mapping` | 空（城市默认区=全市） | 存量兼容（成都单区过渡） | 已定（方案 §5） |

## 三、`region_data_policy` 默认值（D-6 · 合规默认）

| 字段类 | 默认可见性 | 导出 |
|---|---|---|
| 订单摘要（金额/状态/时间） | `summary` | `export_allowed=false`（审批后可开） |
| 用户联系方式 | `masked_only`（脱敏展示；派单经中转） | 永久禁止 |
| 身份证/证件照/支付凭证/健康医疗/生物特征/未成年人原始数据 | **硬拒（不可配置）** | 永久禁止 |
| 他区/他合作方数据 | `own_region_masked` 之外一律不可见 | 永久禁止 |
| 导出频控 | 每账号每日 ≤5 次 | 审批链（D-8） |

依据方案 §6 红线清单——红线项**不因任何配置放宽**；本表待法务（G0-3 审定后）复核一次。**2027-01-02 用户确认按默认安全档**：`order_detail_level=summary`、`user_info_level=masked_only`、`complaint_visibility=own_region_masked`、`export_allowed=false`、审批链 `P_OPS→P_FINANCE`、保留期 7 天；云端 `region_data_policy` 仍 0 条（回退默认），显式策略文档与导出限制待扩灰度前/G0-3 签署后再落库。

## 四、`partner_org` 入驻与治理默认参数（D-7 · 法务先审，财务口径待确认）

| 参数 | 拟默认值 | 说明/依据 | 状态 |
|---|---|---|---|
| 必选资质清单 | 营业执照、法人身份证、对公账户、培训认证记录 | R-07 | 待法务（G0-2 L6） |
| 保证金金额 | 占位 20000 元/区 | 专户/存管方式依 G0-2 L3 结论 | 待 G0-2 |
| 保险要求 | 占位：履约责任险，保额 ≥50 万/年 | 待法务确认必要性 | 待 G0-2 |
| SLA 默认 | 首响≤2h / 受理≤24h / 升级≤48h / 结单≤72h | 方案 §11；后台可配 | 用户确认采用默认（2027-01-02）；财务/运营后补如有调整走变更 |
| 扣罚上限 | 单笔违约金 ≤ 订单 10% 且 ≤2000 分；月累计 ≤ 保证金 20% | 与冲抵规则对齐 | 待法务+财务 |
| 终止冻结期 | 30 天（结算冻结期，保证金退还前置） | 方案 §10 终止 SOP | 待法务（G0-2 L6） |

## 五、确认流程

1. 财务确认第一表（结算/周期/冲抵/发票主体）→ 运营确认第二表（路由/场景/配额/SLA）→ 法务复核第三表 + 第四表资质/扣罚/终止 → 用户终审拍板。
2. 全部确认后：本文件状态升「已确认」，参数录入 [P0 详细设计](file:///c:/zhaoren/docs/specs/region-joint-operation-p0-detailed-design-v1.0.md) 数据模型草案，台账 G0-6 转关闭。
3. 占位值（保证金/保险/发票主体）依赖 G0-2 外部意见，允许 G0-6 先以"除占位项外确认"部分关闭。
4. **2027-01-02 用户确认（P0-L9 timer 相关）**：SLA 默认 2/24/48/72h + `penalty_score=5`；region-timer 阈值 `quota.saturation_pct=90`、`export_pending_max_age_min=30`、`export_daily_max=200`、`cleanup.export_purge_days=30/run_log_days=30/batch=200`、`reconcile.window_days=1/max_orgs=50/alert_on_diff=true`、`remind.qualification_days=30`；`region_data_policy` 默认安全档且 `export_allowed=false`。以上作为门禁 A2/B6/B7/B5 的确认依据；保证金/保险/发票主体等占位项与财务/运营/法务会签仍待补齐，G0-6 全量关闭以补齐为准。
