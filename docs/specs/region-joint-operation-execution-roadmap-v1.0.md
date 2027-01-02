# 区域联营 · 执行规划（调度视图）v1.0

| 版本/状态 | v1.0 / 2027-01-01 / **调度视图**：里程碑与触发条件随台账动态回写；决策以 [决策台账 v1.8](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md) 为准，任务定义以 [最终执行方案](file:///c:/zhaoren/docs/specs/region-joint-operation-final-execution-plan-v1.0.md) 为准，技术实证以 [TP-0 报告 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-tp0-verification-v1.0.md) 为准 |
|---|---|
| 原则 | **门槛控制不承诺工期**；每个 Gate/决策点未过即冻结不跳步 |
| 基线 | 本地=origin=mirror=Gate P0b 签核批次（2027-01-02）；P0a 全闭环：TP-1 `036c24db`/TP-2 `bb358f4b`/TP-3 `0f27ef6f`/TP-4 `a84d74d5`~`5dcc6e74`/Gate P0a ✅ 签核（2027-01-02）；TP-5 虚拟台账 ✅（code `ee8ca10b`/tech-debt `6b684133`/docs `80e8d528`）；TP-6 合作方模块 ✅（code `dfec3d99`/tech-debt `f6bdd1c8`/docs `4c590b05`）；TP-7 看板/导出/工单 ✅（code `00d1a1d0`/tech-debt `8bbed2c3`/docs `8726e80f`）；TP-8 region-timer ✅（code `9747156a`/tech-debt `46b858dd`/docs `007d781c`）；**Gate P0b ✅ 用户签核通过（2027-01-02，放行 P0 试点内部演练，不对外真实结算；docs 本批）**；**用户 2027-01-02 明确「目前只能采取模拟支付」**：TP-9 真实支付暂缓（仍须 G0-2+D-B 硬门禁），P0 试点内部演练继续走模拟支付/虚拟台账（`simulate_flag:true`、`paid_simulated`），不接真实资金；G0-3 签署前导出维持不开放 |

## 一、当前态（2027-01-01）

- **Gate 0**：G0-1/G0-5/G0-7/G0-8 已关 ✓；G0-2（截止 01-15）/G0-3（01-10）/G0-4（01-15）/G0-6（01-08）进行中（责任人=用户本人 + AI 底稿已入库）。
- **决策**：R-01~R-05/R-07/R-12 已拍板；R-11=书面豁免（十条生效）；D-11=延续文档型；R-06 待 G0-2；R-08/09/10 默认假设待确认。
- **技术底座**：sax 锁定已随 TP-3 批次部署生效（order-create/order-action/payment-mock 冷启动核验无 sax 异常）；tcb 只读核验通道打通；代理 fallback 已沉淀；CLS 日志核验通道=`tcb logs search`（`tcb fn log` 子命令为 CLI 3.8.5 缺陷恒空，索引配置无问题，2027-01-01 排查订正）。

## 二、阶段 0 · G0 收尾

| 步 | 动作 | 责任 | 截止 | 关闭凭证 | 状态 |
|---|---|---|---|---|---|
| 0.1 | [征询提纲](file:///c:/zhaoren/docs/specs/region-joint-operation-g0-consult-outline-v1.0.md) 转发律所/财税/支付 | 用户 | **立即可发** | 外部书面意见原件 | ☐ |
| 0.2 | [G0-6 四表](file:///c:/zhaoren/docs/specs/region-joint-operation-g0-default-params-draft-v1.0.md) 确认：财务表一/运营表二/法务表三四 → 非占位项先行确认即部分关闭（占位项：保证金/保险/发票主体随 G0-2） | 用户+财务+运营 | 01-08 | 模板升「已确认」 | ☐ |
| 0.3 | [G0-3 Part C 五项](file:///c:/zhaoren/docs/specs/region-joint-operation-g0-privacy-dpa-draft-v1.0.md) 内部定稿（**虚拟号/中转方案是 P0a 字段设计输入**，P0 不做则 A1 括注删除）→ 法务审 → DPA 签署 | 用户→法务 | 01-10 | 隐私改版稿 + 签署版 DPA | ☐ |
| 0.4 | G0-2/G0-4 书面意见回收 → AI 落台账关闭 + 要点摘要（原件脱敏归档或本地留痕） | 用户→AI | 01-15 | 台账 §4 转已关闭 | ☐ |

## 三、决策点（顺序严格，未过即冻结）

| # | 决策 | 依赖 | 拍板人 | 状态 |
|---|---|---|---|---|
| D-A | R-08/09/10 按默认假设实施确认（改则方案升版） | 随 G0 收尾 | 用户 | ✅ 已批准（2027-01-01，台账 v1.9 / 方案 v1.8） |
| D-B | R-06 支付分账路径拍板（持牌直收+分账 vs 备选；二清红线不变） | G0-2 书面意见 | 用户 | ☐ |
| D-C | L3 @VERIFIED 区间精读清单批准（5 处注入点边界，P0a 动手前必过） | [审批件 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-l3-verified-boundaries-v1.0.md)（路径 B） | 用户 | ✅ 已批准（2027-01-01，路径 B+快照不可变+TP-3 授权） |
| D-D | 立项批准（P0a 开工令） | Gate 0 全关 + D-A/B | 用户 | ✅ 已批准（2027-01-01，用户明确指示 TP-3 先行；Gate 0 余项 G0-2/3/4/6 与 D-B 未过——TP-3 零行为变更可安全先行，其余继续推进中） |

## 四、阶段 1 · P0a（主数据+权限+迁移+回归）

开工顺序（freeze 规则）：读规则 → 读台账 → 读方案 → T-0 逐条回执。生产 cloud1 带豁免约束。

| 任务包 | 内容 | 实证参数注入 | 出口验证 | 状态 |
|---|---|---|---|---|
| 前置 | L3 精读→边界清单审批（D-C） | 5 处注入点 take:410/pay:400/confirm:196/change:110/316 | [边界清单 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-l3-verified-boundaries-v1.0.md) ✅ 已批准（路径 B：@VERIFIED 文件零触碰） | ✅ 已批准 |
| TP-1 | 主数据：11 新集合+索引云端建（region/partner_org/region_settlement_rule 等）+ init-db 声明扩展 + 夹具 §43 注册 | 索引建议 `{status,accept_scenes,credit_score}`；SDK 已锁 ^4.0.3 | 云端回读索引 | ✅ 已落地（2027-01-01，用户指示先行；11 集合 seed 创建+22 索引 createIndexes 建成+回读核验 73/73+集合名单 6 处同步 50 项+夹具 10 文档注册 [登记台账](file:///c:/zhaoren/docs/specs/region-joint-operation-tp1-fixture-registry-v1.0.md)+夹具费率补测 ALL PASS 闭环门禁⑤ REGION_TEST_A/B；export_task 归 TP-7） |
| TP-2 | `_shared/admin_scope.js`（resolveScope/assertScope/scopeFilter/applyDataPolicy）+ admin_accounts 扩展 + sync SHA 门禁 | fail-closed；红线七类硬拒 | 越权单测 | ✅ 已实施+已部署（2027-01-01，commit `bb358f4b`：[admin_scope.js](file:///c:/zhaoren/cloudfunctions/_shared/admin_scope.js) 规范源——4 导出+canScopeAccess（SCOPE_ACTION_GRANTS 未声明=拒）/validateScopeAccount/canExport；fail-closed=旧 role 缺失/非法与区域级缺 org_id/region_ids 一律拒（顺带收口旧代码 role 缺失回退 R1 的 fail-open 缺口）；scope_role 优先+旧 R1/R2/R3→平台级映射兼容（旧链路 canAccess 行为零变更，云端 5 账号实勘全合法 role）；红线七类 applyDataPolicy 恒强制（策略不可放宽+phone_hash/enc 技术字段豁免+summary 投影审计命中）；[越权单测 28/28](file:///c:/zhaoren/cloudfunctions/_shared/admin_scope.test.js) 离线全绿（A 区读写导出 B 区全拒/平台跨区/缺 scope fail-closed/R1R2R3 映射/红线七类）；admin-action 身份链接线+账号双轨扩展（scope_role/org_id/region_ids）+SYNC_MAP/sync-admin_scope.ps1 SHA 门禁；已部署+冷启动核验 `admin_no_openid` 优雅返回；区域资源字段过滤/逐 action 数据策略接线随 TP-4） |
| TP-3 | `_shared/region.js`（4 导出）+ 5 注入点改造 + 订单快照字段（可空、旧读路径不可见） | [改动清单 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-tp3-change-list-draft-v1.0.md) ✅ 已实施（commit `0f27ef6f`：路径 B，@VERIFIED 零触碰；区域未启用路径永不抛错=集合未建时恒等价现行全局费率） | verify:offline 全绿（A/B 475+npm test）✅；3 函数（order-create/order-action/payment-mock）已部署+回读 7 文件 SHA 一致+冷启动 3/3 优雅返回 ✅；真机回归 ✅（2027-01-01 晚，[flow-tp3-regression.js](file:///c:/zhaoren/tests/e2e/flow-tp3-regression.js) ALL PASS：成都旧链路 S1→(change fee)→S0→S2→S2_6→S3→S3_6→S5→S8 全流转+创建快照全 null+全局 10% 拆分+变更重算一致+补付闸门/休眠链不可达）；REGION_TEST_A/B 夹具费率用例 ✅（2027-01-01 深夜 TP-1 建集合后，[flow-tp3-region-fixture.js](file:///c:/zhaoren/tests/e2e/flow-tp3-region-fixture.js) ALL PASS：A 区 800/900bp 演化隔离+B 区 1200bp+快照不可变贯穿支付） | ✅ 已实施+已部署+真机回归 ✅（全闭环） |
| TP-4 | 存量回填：默认区 region_default（成都）→ dry-run 异常清单 → 批次≤500 → 回读 | R-11 条款③：PR 前备份三件套（bundle+raw-export+deploy-log） | 回读对账 | ✅ 已落地（2027-01-01，[批次报告 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-tp4-backfill-report-v1.0.md)：备份三件套✓（bundle+加密 raw 6693 docs+deploy-log 批次凭证行）；region_default 三件（含 rule v1 1000bp=全局等价 ORG_PLATFORM_SELF）；dry-run 全量本地分类→27 批点名回填（demand 6016+order_main 282，不写版本字段保存量单恒全局守卫）；回读对账闭合+异常清单 395 条登记待人工映射（重庆 50/?? 226/川省成都 7/失联 112）；真机回归 ALL PASS（成都新单 region_default 快照 5 字段+费率 10% 等价拆分+S1→S8 全流转）；本批无云函数代码变更；**2027-01-02 补录批次 TP4-BF-20270102-SUP1**：异常清单坐标取证→用户确认仅回填「川省成都」7 条（坐标成都锦江区盐道街手误串）→回读 demand region_default 6016→6023、未回填 280→273（`??` 225 条取证为 2026-10-17 单日批量疑似脏数据→不回填登记待数据治理；异常清单 395→388）；报告 §九） |
| **Gate P0a** | 跨区越权全拒 + A/B 475 全绿 + 旧链路（发布→接单→四确认→mock 支付→履约→提现）真机回归 | — | AI 出 Gate 报告→用户签 | ✅ **已签核通过（2027-01-02）**：[Gate P0a 报告 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-gate-p0a-report-v1.0.md)（快照 `5dcc6e74`，四项门槛 AI 核验全过）→ 用户会话内签核「通过，放行 P0b」（报告 §六）→ **P0b 放行**（TP-5 起步；G0-3 签署前 TP-7 导出维持不开放；D-B/G0-2 为 P1 TP-9 硬门禁不变） |

## 五、阶段 2 · P0b（演练对账+合作方+运营）

**TP-5 虚拟台账 ✅ 已落地+已部署（2027-01-02，commit `ee8ca10b`/docs 本批）**：`_shared/settlement_rules.js` 纯规则规范源（规则平衡校验/生效窗重叠/版本单调/幂等键 `order_id+biz_type+ref_id`/分摊舍入余数归属/退款反向冲抵/对账单状态机/对账清单+差异队列，sync 副本+SYNC_MAP 门禁）+ `admin-action/action_region_settlement.js` 15 actions（settlement_rule_get/set/publish/rollback、ledger_list、statement_generate_async/poll/get/list/confirm/dispute/simulate_pay/close、adjustment_request/approve；HANDLERS 注册+SCOPE_ACTION_GRANTS 矩阵放行表）+ 铁律落地（台账只追加+唯一幂等键重放不双记；退款走 `refund_reverse` 反向分录不改原分录；对账单 `draft→confirmed→(disputed→confirmed)*→paid_simulated→closed`、closed 不可重算 `STATEMENT_CLOSED`、确认前强制「台账汇总=对账单」`STATEMENT_NOT_BALANCED`、`simulate_flag`/水印不可关闭、P0 不开放真实 `paid`；调整单 maker≠checker；差异入 `settlement_adjustment` pending `system_reconcile`；真源=order_main+withdraw_record，**settlement 遗留只读**）——单测 20 例+入口契约 14 例全绿；verify:offline EXIT=0（A/B 490 EQUIVALENT/1387 用例/133 known）；admin-action 已部署（bundle `tp5-20270102`+deploy-log 行）+冷启动核验 2/2 `admin_no_openid` 优雅返回+代码回读 4 文件 SHA 一致；@VERIFIED 零触碰。

**TP-6 合作方管理 ✅ 已落地+已部署（2027-01-02，commit `dfec3d99`/docs 本批）**：`_shared/partner_org_rules.js` 纯规则规范源（状态机 applied→reviewing→approved→active→pending_renewal/suspended/terminated + rejected 申请驳回终态；资质到期 `QUALIFICATION_EXPIRED`/缺待审 `QUALIFICATION_MISSING`；DPA 门控 `canViewUserData`（未签 DPA 不可见用户数据）；配置/合同版本单调+快照历史+回滚追加新版本（`rolled_back_from`）；保证金双人复核 maker≠checker/`DEPOSIT_DUAL_REVIEW_REQUIRED`；终止 SOP 五步有序（在途→冻结→保证金→发票结清→数据交还，冻结默认 30 天 `TERMINATION_FREEZE_ACTIVE` 演练 `drill=true` 留痕）；敏感字段 AES-256-GCM `_enc`+`_mask`、密钥缺失 fail-closed、输出永不回明文/密文；sync 副本+SYNC_MAP 门禁）+ `admin-action/action_region_partner.js` 13 actions（partner_org_list/get/apply/review/set_status/terminate_sop、partner_qualification_submit/review/expire_scan、partner_manage_config_set/rollback、partner_contract_set/rollback；HANDLERS 注册+SCOPE_ACTION_GRANTS 矩阵 P_OPS 写/审/状态/终止/配置合同、P_AUDIT 读+审、R_ADMIN 区域提交+本合作方只读审、R_REVIEW 只读审、P_FINANCE 无；到期扫描仅平台）+ 铁律落地（状态迁移 CAS（`ORG_STATUS_CONFLICT`）、终止只走 SOP（`ORG_TERMINATE_USE_SOP`）启动即停新单+级联 `region_org_binding` 停用、finalize 级联 `terminated`、`pending_renewal` 限新单不追溯、资质到期扫描 active→pending_renewal、参数/合同变更须原因+版本快照+回滚追加新版本+审计 P2 变更前后、`user_data_visible` 随 DPA 签署/回滚/终止切换）——单测 21 例+入口契约 9 例全绿；verify:offline EXIT=0（A/B 503 EQUIVALENT/1417 用例/146 known）；admin-action 已部署（bundle `tp6-20270102`+deploy-log 行）+冷启动核验 2/2 `admin_no_openid` 优雅返回+代码回读 4 文件 SHA 一致；@VERIFIED 零触碰 → TP-7 看板/导出/工单 ✅（见下）→ TP-8 region-timer（对账生成/资质到期提醒，可复用 partner_qualification_expire_scan）→ **Gate P0b**：对账 P0 可核对项平衡 + `simulate_flag` 水印核验 + 终止 SOP 演练（TP-6 已提供五步终止 SOP 演练能力）。

**TP-7 看板/导出/工单 ✅ 已落地+已部署（2027-01-02，commit `00d1a1d0`/docs 本批）**：`_shared/region_ops_rules.js` 纯规则规范源（看板 filters 校验+聚合指标 26 行/红线字段七类导出拒绝/字段投影/数据策略枚举+版本合并+按 org·role 取值/审批链逐级 P_OPS→P_FINANCE+防自批+防同人连批/频控 并发 2·每小时 3·每日 5/任务过期+令牌下载+取消/工单路由+SLA 默认模板 首响 2h·受理 24h·升级 48h·结单 72h 可配/升级序列 R_CS→R_ADMIN→P_OPS/工单操作校验+脱敏投影，sync 副本+SYNC_MAP 门禁）+ `admin-action/action_region_ops.js` 15 actions（region_dashboard、dashboard_export_async、data_policy_get/set/rollback、export_task_create/list/poll、export_approve、export_task_download、export_task_cancel、ticket_route、ticket_list、ticket_sla_get、ticket_sla_set；HANDLERS 注册+SCOPE_ACTION_GRANTS 矩阵） + 铁律落地（**导出默认关** `export_allowed=false`+非平台须签 DPA `EXPORT_DPA_REQUIRED`+红线字段拒绝 `EXPORT_FORBIDDEN_FIELD`；异步创建返回 task_id+轮询、未批不可导出 `EXPORT_NOT_APPROVED`、审批逐级 CAS+`EXPORT_SELF_APPROVAL`；频控 `EXPORT_PENDING_LIMIT`；下载令牌校验 `EXPORT_TOKEN_INVALID`+过期 `EXPORT_TASK_EXPIRED`+水印/模拟标记；数据策略版本单调+归档旧版+回滚追加新版本+审计 P2 变更前后；工单区域路由作用域隔离+超时判定 on_track/overdue/met/breached+工单脱敏永不回明文 openid；`export_task` 集合+2 索引云端 createIndexes 建成+集合名单 6 处同步 51 项+init-db 声明）+ 测试 15 纯规则例+8 入口契约例全绿；verify:offline EXIT=0（A/B 518 EQUIVALENT/1440 用例/161 known）；admin-action 已部署（bundle `tp7-20270102`+deploy-log 行）+冷启动核验 2/2 `admin_no_openid` 优雅返回+代码回读 6 文件 SHA 一致；@VERIFIED 零触碰；**G0-3 签署前导出维持默认不开放（按角色+数据策略显式开启）** → TP-8 region-timer ✅（见下）→ **Gate P0b**。

**TP-8 region-timer ✅ 已落地+已部署（2027-01-02，commit `9747156a`/docs 本批）**：`_shared/region_timer_rules.js` 纯规则规范源（默认配置/宽松归一/严格校验 RT_CONFIG_BAD_FIELD/补丁合并 regions 按 key 合并+null 移除/灰度白名单 fail-closed+四重任务与门/北京日界+对账周期/确定性幂等 ID（对账报告 rt_rec_*、调整单 adj_rt_*、告警 rt_*_*）/资质到期 expired·expiring·ok/工单 SLA 超时阶段/终止冻结期届满/导出过期归档+终态清除+旧日志清理判定/配额饱和度 bp+积压+日用量/重试队列指数退避+dead 出队；sync-region_timer_rules.ps1 副本+SYNC_MAP `region_timer_rules.js`/`settlement_rules.js` 增补 region-timer 消费方）+ 新建独立轻量云函数 `region-timer`（Nodejs16.13/60s/256MB，入口鉴权 SCF 定时触发器 `regionTimer` 或管理员 admin_openids，云端测试 mock_openid；`admin_config` 文档 `region_timer` 配置版本化+审计、`region_timer_state` 心跳/retry_queue 落库，**无新增集合**）+ 四任务（①周期对账 reconcile：按北京昨日窗口逐合作方核对订单实付/台账汇总/对账单平衡/退款反向分录 `refund_reverse`，确定性 _id 报告 `platform_event.region_timer_reconcile`，差异入队 `settlement_adjustment` pending `system_reconcile` 来源 `reconcile_auto` 且 P1 `region_timer_reconcile_diff` 告警；②到期提醒 expire_remind：资质过期自动 `expired`+合作方 `pending_renewal`+绑定 `suspended` 级联、临期 P2 提醒、工单 SLA 超时按日幂等 P2、终止冻结期届满 P2 提醒；③清理批次 cleanup：过期导出 `success→expired`、终态超保留期清除 result_preview/file_ref/download_token、清理超期 `region_timer_*` 旧日志；④配额告警 quota_alert：供给绑定饱和度≥阈值 P1、导出 pending/running 超时积压 P1、区域单日导出量超阈值 P1；全部状态与告警写入幂等跳过，P1 告警由既有 order-timer error_scan 巡检推送管理员）+ 铁律落地（**区域灰度**：区域白名单缺省为空 fail-closed，未在 `regions` 启用或 region 文档 disabled/缺失一律不处理；**可停用**：`enabled=false` 总开关 skipped:'disabled'；任务级/区域级开关双层与门；dry_run 只统计不写业务/告警；重试队列指数退避+达上限 P1 task_dead 出队）+ 测试 15 纯规则例+9 入口契约例全绿（覆盖退款/终止/到期场景演练、幂等重跑、重试恢复/dead、dry-run、灰度/停用）；verify:offline EXIT=0（A/B 518/1464 用例/161 known）；云端已部署+触发器 `regionTimer` `0 */15 * * * * *` 创建成功（fn list/detail 核验 Nodejs16.13/超时 60/触发器 regionTimer）+冷启动核验 2/2 `rt_forbidden` 优雅返回+回读 5 文件 SHA 一致；默认配置区域白名单空=上线即全停不触碰数据；@VERIFIED 零触碰 → **2027-01-02 按区域灰度开启**：管理员 `config_set` 写入 `admin_config.region_timer` v1，仅 `REGION_TEST_A`（夹具区域A）启用（REGION_TEST_B/region_default 保持关闭），手动 run 验证 regions_processed 1 / 对账 1 合作方 0 差异 / 全任务 0 告警 / errors 0；**2027-01-02 扩大灰度加入 `REGION_TEST_B`**（version 1→2，灰度 A+B，region_default 仍关闭），手动 run 验证 regions_processed 2 / A 幂等跳过 / B 对账 1 合作方 0 差异 / 全任务 0 告警 / errors 0，报告 `rt_rec_b5af15e9b35e27760c4ebc11`；心跳与两次 config_set 审计事件落库（deploy-log 配置变更行）→ **Gate P0b ✅ 已签核通过（2027-01-02，用户原文「通过，放行 P0b」；放行 P0 试点内部演练，不对外真实结算；见 [Gate P0b 报告 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-gate-p0b-report-v1.0.md) §六）** → 下一步 P1（TP-9 真实支付，硬门禁 G0-2+D-B；G0-3 签署前导出维持 `export_allowed=false`，`region-timer` 默认白名单空 fail-closed 需显式灰度开启）。

## 六、阶段 3 · P1 / P2

- **P1**：TP-9 真实支付（**硬门禁=G0-2+D-B**；沙箱→小额实单→灰度；`region_enforcement` 影子→强制）——**⏸ 暂缓：用户 2027-01-02 明确「目前只能采取模拟支付」，不启动真实支付/真实结算，P0 试点内部演练维持模拟支付+虚拟台账 `simulate_flag:true`** → TP-10 多区复制/补贴 → **Gate P1**（真实对账通过）。
- **P2**：规模化（自助门户/自动对账/BI）。
- **独立立项**（不并入）：Node 运行时 16→18/20/22 升级（新建函数替换）；`region-admin` 独立网关（若启用，另行批准）。

## 七、横切纪律（每批次强制）

①`verify:offline` 全绿 → ②docs/code 分开提交 → ③push + `ls-remote` 三方核对 → ④云端操作走 R-11 十条豁免（写库点名、≤500 批次、备份回滚、实施后回读、配额纪律）→ ⑤部署后 sax checklist（冷启动日志核验，见 skill: zhaoren-frequent-flows）→ ⑥台账/CHANGELOG 同步。

## 八、更新机制

各节点完成后本表「状态」列由 AI 回写 ☐→✅（附日期）；里程碑节点（G0 全关/各 Gate）本文件升版（v1.1/v1.2…）并在 §版本记录追加；本文件不含决策内容——决策变更一律走台账。
