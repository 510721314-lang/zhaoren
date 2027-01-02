# 区域联合运营 · 尚未完结事项审计清单 v1.0（归档）

| 项目 | 内容 |
|---|---|
| 版本/状态 | v1.12 / 2027-01-02 / **归档审计清单**（只读盘点，不新增决策；后续以实际推进批次为准）；**2027-01-02 回写：P0-L1~L4 ✅（后端 15 actions，Step 1）、P0-L6 ✅（admin-web 三页前端接线，Step 2）、P0-L5 ✅（region_enforcement 影子/强制开关，Step 3）、P0-L7 ✅（真实导出存储适配器，Step 4；生产导出仍受 G0-3 与默认关闭门禁约束）、P0-L8 ✅（双端真机 P0b 复跑 ALL PASS，Step 5）已完成；P0-L9 完成 C3~C6 dry-run 空跑预演并修复 config_set 移除区域失效缺陷（code `c74c6246`），最终 version 6 恢复仅 A+B 灰度/dry_run=false；C1/C2 基线已核（282/238/昨日窗口0；异常388引用TP-4），B1/B2 ✅；2027-01-02 用户确认默认参数与安全策略→A2/B5/B6/B7 ✅（SLA 2/24/48/72h+penalty 5、quota 90%/30min/200、cleanup/retention 30d、reconcile 1d/50、remind 30d、data_policy 默认安全档 export_allowed=false）；A1/A3 与 B3/B4 仍未满足（用户选择维持关闭等待真实合作方）；2027-01-02 内部开发阶段已提供三份模拟资料（A1 隐私/DPA、A3 律所/财税/支付意见、B3/B4 合作方资质/绑定，均 `MOCK ONLY` 不关闭真实门禁、未入库）并登记 [提审前清零待办](file:///c:/zhaoren/docs/specs/region-joint-operation-pre-submission-cleanup-todo-v1.0.md)，提审前必须清零/替换真实材料；2027-01-02 完成 mock 绑定场景 dry-run 复验：临时写三条 `is_test:true` 夹具（org/资质/绑定）→ config version 7 加入 `region_default`+`dry_run=true` 手动 run：`regions_processed=3`、`region_default` reconcile `orgs_total=1/processed=1/diffs=0/alerts=0/errors=0`、零业务写入→version 8 恢复仅 A+B/dry_run=false（normalized 与 v6 等价）并按 ID 删除夹具回读残留 0；**D 组内部测试扩灰度（2027-01-02 用户授权）**：写入并保留三条 `is_test:true` mock 夹具，`config_set` version 9 加入 `region_default`（保留 A/B、`dry_run=false`）；手动 run 与自动触发（`heartbeat_at=1798867812927`，05:30:12.927Z）均 `regions_processed=3`/`alerts=0`/`errors=0`/`retry_queue=[]`，生成 1 条 mock 报告 `rt_rec_4a9fa45ff27f6a5bde4799b8`（P2、0 单/0 差异）且自动触发幂等无重复；**当前 config v9 保留内部测试灰度/夹具，真实 A1/A3/B3/B4 门禁未关闭，提审前按清零待办 v1.2 恢复仅 A/B 并删除夹具/报告** |
| 审计快照 | 代码/文档 HEAD `282b14d3`（本地=origin=mirror）；`verify:offline` EXIT=0（A/B 518 EQUIVALENT / 1464 用例 / 161 known） |
| 核对依据 | [技术方案 v1.7](file:///c:/zhaoren/docs/specs/region-joint-operation-enhancement-spec.md)、[最终执行方案 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-final-execution-plan-v1.0.md)、[P0 详细设计 v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-p0-detailed-design-v1.0.md)、[执行 roadmap v1.0](file:///c:/zhaoren/docs/specs/region-joint-operation-execution-roadmap-v1.0.md)、[Gate P0a 报告](file:///c:/zhaoren/docs/specs/region-joint-operation-gate-p0a-report-v1.0.md)、[Gate P0b 报告](file:///c:/zhaoren/docs/specs/region-joint-operation-gate-p0b-report-v1.0.md)、[TP-4 回填报告](file:///c:/zhaoren/docs/specs/region-joint-operation-tp4-backfill-report-v1.0.md)、[决策台账 v3.2](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md) |
| 总体结论 | **P0a/P0b 已落地并签核**：TP-1~TP-8 全部完成、Gate P0a/P0b 签核通过、`region-timer` 自动触发与演练闭环、演练临时数据残留 0（当前内部测试 mock 夹具为按授权保留，见清零待办 v1.2）。**P0 技术遗留进展**：L1~L4 后端 actions 已于 2027-01-02 补齐并部署（code `57efafe6`）；L6 admin-web 前端页面接线已补齐并部署（code `eb0628e9`）；L5 `region_enforcement` 影子/强制开关已实现并部署（code `4fcecfab`，默认 enforce 保持线上零变化，区域级 shadow 可灰度）；L7 真实导出存储适配器已实现并部署（code `bad6fc86`：cloud 可用时上传含水印 CSV + fileID 持久化 + 下载换短期签名 URL，失败自动降级 sim；生产导出仍维持默认关闭/DPA/审批门禁，G0-3 签署前不开放）；L8 双端真机 P0b 复跑已补齐（2027-01-02 执行 flow-tp3-regression.js ALL PASS，DevTools 自动化真实身份通道用户端+合作方端全链路，测试数据点名清理、env 恢复 prod）；**P0 技术遗留 9 项中 8 项 ✅；L9（region_default 扩灰度）已完成 C1~C6 基线与 dry-run 空跑预演并修复 config_set 移除区域失效缺陷（code `c74c6246`；C1 基线 282 原始/238 active/昨日窗口 0 可对账单、C2 引用 TP-4 388 条异常不纳入默认区对账）；2027-01-02 用户确认默认参数/安全策略（A2/B5/B6/B7 ✅、G0-6 草稿 v1.1 非占位项登记），A1/A3 与 B3/B4 仍未满足（真实门禁未关闭）；2027-01-02 内部开发阶段已提供三份模拟资料供测试（`MOCK ONLY`、不关闭真实门禁），并完成 **D 组内部测试扩灰度**：三条 `is_test:true` 夹具入库保留、`config_set` version 9 启用 A/B+`region_default`（`dry_run=false`），手动 run 与 05:30/06:00 自动触发均 `regions_processed=3`/`alerts=0`/`errors=0`/`retry_queue=[]`、mock 对账报告 1 条幂等无重复；**真实 A1/A3/B3/B4 门禁仍未关闭，mock 夹具/报告与测试灰度已列入 [提审前清零待办 v1.2](file:///c:/zhaoren/docs/specs/region-joint-operation-pre-submission-cleanup-todo-v1.0.md)，提审前必须清零并恢复仅 A/B，真实口径未扩灰度**。**其余未完结集中在**：Gate 0 合规/决策未关（外部输入）、P1/P2（TP-9/TP-10 冻结）、TP-4 存量数据治理、两项独立立项 |

---

## 一、Gate 0 合规/决策（外部推进，未关闭）

| 编号 | 事项 | 当前状态 | 截止/影响 | 责任/下一步 | 证据 |
|---|---|---|---|---|---|
| G0-2 / R-06 | 真实支付与分账合规（主路径：持牌直收+分账；备选：平台直收分润） | 进行中；法务/财税/支付机构书面意见未回收 | 01-15；不通过 TP-9 不启动 | 用户对接外部机构；AI 底稿已备（[征询提纲](file:///c:/zhaoren/docs/specs/region-joint-operation-g0-consult-outline-v1.0.md)）；回收后 AI 落台账关闭 | 决策台账 §4 |
| G0-3 | 用户告知同意与 DPA（隐私政策改版、单独同意链路、平台↔合作方 DPA、字段最小必要清单、Part C 五项） | 进行中；未定稿/未法务审/未签 | **01-10；签署前导出保持 `export_allowed=false`，不向合作方开放用户信息** | 用户→法务；Part C 五项内部定稿→法务审→DPA 签署；虚拟号/中转 C1 需定稿或删括注 | 决策台账 §4；[隐私/DPA 初稿](file:///c:/zhaoren/docs/specs/region-joint-operation-g0-privacy-dpa-draft-v1.0.md) |
| G0-4 | 保证金法律性质/存管、特许经营定性、陪诊/健康边界 | 进行中；法务定性未回（并入 G0-2 征询提纲） | 01-15 | 用户对接法务；AI 收口定性清单入台账 | 决策台账 §4 |
| G0-6 | 业务默认参数四表（财务表一/运营表二/法务表三四） | 进行中；待确认；保证金/保险/发票主体等占位项随 G0-2；场景白名单待运营确认 | 01-08；影响参数从占位默认转正式 | 用户+财务+运营；先确认非占位项即可部分关闭，模板升「已确认」 | [G0-6 默认参数模板](file:///c:/zhaoren/docs/specs/region-joint-operation-g0-default-params-draft-v1.0.md)；[readiness checklist](file:///c:/zhaoren/docs/specs/region-joint-operation-region-default-gray-readiness-checklist-v1.0.md) |
| D-B | R-06 支付分账路径拍板 | ☐ 未拍板 | 依赖 G0-2；P1 TP-9 硬门禁 | 用户拍板并入台账 | 决策台账 §3 |
| D-8 | 合规具名责任人与截止日（法务/财税/业务/技术负责人） | 待指派 | 不达标不推进 P1 | 用户指派并回写台账 §4 | 决策台账 §3/§4 |
| D-4/D-5/D-7 等 | R-10 配额周期/分区映射表、财务结算模板（比例/周期/税费发票主体/冲抵）、法务合同/售后赔付模板、R-08 供给运营模板、R-09 补贴预算默认值 | 默认假设/占位，待最终确认 | 随 G0-6 确认；P0 不验收补贴（归 P1） | 财务/运营/法务给出正式口径后升版详细设计/模板 | 决策台账 §2/§3 |

> 已关闭：G0-1、G0-5（R-11 书面豁免 2027-01-01 生效）、G0-7（TP-0 实核完成）、G0-8（P0 详细设计批准）。

## 二、P0 范围内技术遗留（已透明登记，不阻塞 Gate P0b，但未完结）

| 编号 | 事项 | 现状 | 归属/建议 | 证据 |
|---|---|---|---|---|
| P0-L1 | 区域主数据/状态管理员 actions：`region_list/create/update/set_status` | ✅ **已完成（2027-01-02 后端补齐）**：`action_region_admin.js` + `region_admin_rules.js`；状态机 draft/active/suspended/closed+CAS+原因+closed 终态；`city_enabled` 按受影响城市增量派生写回+缓存失效（无区域文档城市保留原值、排除 is_test 夹具）；P2 审计 | 后续批次/P1（前端接线见 P0-L6） | code `57efafe6`；[action_region_admin.js](file:///c:/zhaoren/cloudfunctions/admin-action/action_region_admin.js)；部署回读 SHA 一致；单测 11 例+入口 6 例 |
| P0-L2 | 分区绑定与路由配置 actions：`region_org_bind/unbind/set_status/routing_config_set` | ✅ **已完成（2027-01-02 后端补齐）**：一区多合作方；binding_id 主键+region/org 活跃唯一；active/suspended/terminated 状态机+CAS；priority/weight/scene_whitelist/capacity_quota/quota_used/quota_period/cursor/random_seed/effective 窗口校验；routing_config_set 仅 CAS 更新 active 配置路由字段并审计 | 后续批次/P1（前端接线见 P0-L6） | code `57efafe6`；同文件；入口测试覆盖唯一冲突/状态流转/解绑/终止不可逆 |
| P0-L3 | 改派审批：`region_assignment_override` 及对应 actions | ✅ **已完成（2027-01-02 后端补齐）**：新增 `region_override_request/approve/list`；申请（平台/区域本机构）→平台审批（防自批 maker≠checker）→通过校验目标 active 绑定+订单资金锁定并应用 order_main/demand org_id 改派；驳回原因必填；已支付/已结算硬拒 `ORDER_PAID_LOCKED`；重复 pending/并发 CAS/跨区拒绝；P2 审计 | 后续批次/P1（前端接线见 P0-L6） | code `57efafe6`；入口测试覆盖已支付锁定/防自批/审批应用/驳回/审批时资金变化锁定 |
| P0-L4 | 区域配置中心 actions：`region_config_get/set/publish/rollback` | ✅ **已完成（2027-01-02 后端补齐）**：追加式版本 `region_id+version`；set→draft（原因必填+overrides 白名单/大小/枚举校验+effective 窗口）；publish draft→active 归档旧 active（幂等）；rollback 生成新 active 版本+`rolled_back_from` 归档旧 active；区域配置写仅 P_SUPER（能力 `region.config.write`），读按作用域（跨区拒绝） | 后续批次/P1（前端接线见 P0-L6） | code `57efafe6`；入口测试覆盖版本化/发布归档/回滚/能力与跨区门控 |
| P0-L5 | `region_enforcement` 影子→强制开关 | ✅ **已完成（2027-01-02 Step 3）**：区域文档新增 `enforcement: 'shadow'|'enforce'`（缺省 enforce，保持线上既有区域零行为变化）；shadow=影子读（仍写快照字段、费率沿用全局=旧行为、不 fail-closed 阻断；订单后续环节凭 `region_enforcement='shadow'` 沿用全局费率），enforce=强制（现有 fail-closed 守卫+区域规则费率）；`region_create/update` 与 admin-web RegionAdmin 可配置/展示；`_shared/region.js` 同步 3 副本；新增 6 例单测（normalize、enforce、shadow、无规则/停用不抛错、enforce 回归、订单后续环节）；已部署 admin-action + order-create/order-action/payment-mock（运行时 Node16.13/超时 20/20/10 保持），冷启动 4 函数均优雅返回 no_openid，回读 6/6 SHA 一致 | 跨区强制过滤/合作方路由执行仍随 P1（TP-9/TP-10）扩展；开关本身已就绪 | code `4fcecfab`；[region.js](file:///c:/zhaoren/cloudfunctions/_shared/region.js)；[region_enforcement.test.js](file:///c:/zhaoren/cloudfunctions/_shared/region_enforcement.test.js)；Phase3 verify EXIT=0（A/B 533 / 用例 1487 / known 176） |
| P0-L6 | admin-web 前端页面接线：合作方管理模块、区域看板/导出审批/工单/SLA 配置页等 | ✅ **已完成（2027-01-02 前端接线 Step 2）**：新增 `RegionAdmin.vue`（区域主数据/绑定路由/配置中心/改派审批）、`PartnerAdmin.vue`（合作方列表/入驻申请/审核/状态/资质提交审核到期扫描/参数与合同版本化回滚/终止 SOP）、`RegionOpsCenter.vue`（区域看板/数据策略/异步导出任务与审批下载取消/工单路由与 SLA 配置）；路由 `/region-admin`、`/partner-admin`、`/region-ops` + 左侧「区域联营」菜单；前端调用 action 名称与后端 44 个 action 对齐（构建通过）；无登录态由既有 fail-closed 路由守卫跳转登录；后端作用域/能力门控仍为最终权限边界 | 后续批次（已完成前端接线） | code `eb0628e9`；`npm run build` 成功（3.46s，新 chunk `RegionAdmin`/`PartnerAdmin`/`RegionOpsCenter`）；`tcb hosting deploy ./dist --safe --verify --env-id cloud1-...` 成功 54 文件+发布前备份 `.cloudbase-backup/1798859491552/`；线上 index 资产 hash 与本地一致、3 个新 chunk HTTP 200 |
| P0-L7 | 真实导出文件存储 | ✅ **已完成（2027-01-02 Step 4，适配器就绪）**：`region_ops_rules.js` 新增 `csvCell`/`buildExportCsv`/`exportObjectPath`（UTF-8 BOM+首行水印+`# task_id=...; simulate_flag=true` 注释行+CSV 字段转义/对象序列化+UTC+8 日期分桶）；`action_region_ops.js` 轮询完成时若 `ctx.cloud.uploadFile` 可用则上传 CSV 至 `region_exports/YYYYMMDD/EXP_*.csv` 并以 fileID 为 `file_ref`、`storage='cloud'`；下载时 `ctx.cloud.getTempFileURL` 换取短期签名 URL（不落库）；上传失败/无云存储自动降级原 `export://p0-sim/...` 模拟引用（`storage='sim'`），原测试零回归；导出默认关闭/DPA/审批链/红线/频控门禁全部不变；新增纯规则 1 例+入口契约 1 例；已部署 `admin-action`、95s 冷启动 `admin_no_openid` 优雅返回、回读 3/3 SHA 一致 | **生产导出仍受 G0-3 未签署与 `export_allowed=false` 默认关闭约束，本轮未在云端开启真实导出/未做云端真实上传验证**；G0-3 签署并获明确放行后按门禁启用 | code `bad6fc86` / tech-debt `f987e9cc`；[region_ops_rules.js](file:///c:/zhaoren/cloudfunctions/_shared/region_ops_rules.js)；[action_region_ops.js](file:///c:/zhaoren/cloudfunctions/admin-action/action_region_ops.js)；verify EXIT=0（A/B 533 / 用例 1489 / known 176） |
| P0-L8 | 双端真机 P0b 复跑 | ✅ **已完成（2027-01-02 复跑，Step 5）**：DevTools 自动化真实身份通道（用户端+合作方端）执行 [flow-tp3-regression.js](file:///c:/zhaoren/tests/e2e/flow-tp3-regression.js) **ALL PASS**——`force_set_env→dev`（4h 自动切回；缓存等待后）→信用分 654≥门槛 600 无需调整→simulate_realname/sign_disclaimer→发布成都 W8 需求→合作方接单建单 S1→**A 创建快照** region_default 5 字段（`region_default/成都/ORG_PLATFORM_SELF/1/1`）+fee 300/3000 等价拆分→**E 休眠链墓碑** `update_item` 返回 `oa_legacy_retired`→change_apply fee 3500（合作方）→change_respond accept（用户）→**B 变更重算** 350/3500→confirm_all 双方→S0→mock_pay→S2→**C 补付闸门** `extend_pay` 返回 `real_pay_disabled`→start_apply/start_confirm→S3→milestone×3→finish_apply/finish_confirm→S5→评价→S8→**D 终态快照/金额一致**→`purge_test_data` 点名清理本次测试单/需求 PASS→`force_set_env→prod` PASS；`.last-testdata.json` 已清空；复跑采用既有权威脚本（非新增真机手工），补证已闭环 | 已闭环（无需后续补证）；**@VERIFIED 文件零触碰、无代码/部署/配置变更**；测试数据已清理、运行时 env 恢复 prod | [flow-tp3-regression.js](file:///c:/zhaoren/tests/e2e/flow-tp3-regression.js)；`node tests/e2e/flow-tp3-regression.js` EXIT=0；`verify:offline` EXIT=0（A/B 533 / 用例 1489 / known 176） |
| P0-L9 | `region_default` 扩灰度 | **保持关闭（2027-01-02 完成 C3~C6 dry-run 空跑预演 + 回滚缺陷修复，用户确认不扩灰度）**：A/B 门禁仍未满足（A1 G0-3 未签、A2 G0-6 未确认、A3 G0-2/G0-4 进行中；B3 active 合作方仅 `ORG_TEST_1/2` 两个 `is_test` 夹具且已审资质 0、B4 `region_org_binding(region_default)` 0、B5 默认数据策略 0；仅 B1/B2 满足）；**C3** 已备份配置/状态基线至 `C:\zhaoren-bak\p0-l9-20270102\`（version 2）；**C4/C5** 临时 `config_set` version 3 加入 `region_default` + `dry_run=true` 后手动 run 一轮：`regions_processed=3`、`region_default` 四任务全 0（`orgs_total=0` 无绑定空跑）、`alerts=0`/`errors=0`、业务集合零写入（`settlement_adjustment`/`export_task`/`partner_qualification` 均 0）；**C6/回滚修复**：恢复时实测发现 CloudBase `update` 对普通对象深层合并，`patch regions.region_default=null` 仅返回值/历史移除而顶层文档仍残留启用键（version 4 隐患）→ 立即 `$unset config.regions.region_default` 修正；根因修复 code `c74c6246`（`region-timer config_set` 改为 `config: _.set(v.fields)` 整对象替换 + 入口回归断言，已部署并回读 SHA 一致），部署后用不存在区域 `REGION_TEST_Z` 加白/移除烟测 version 5→6 验证真实移除生效；**最终 version 6**：`dry_run=false`、`gray_regions=[REGION_TEST_A,REGION_TEST_B]`、normalize 后配置与预演前完全等价、`region_timer_state` last_status=ok/regions_processed=2/alerts=0/errors=0/retry_queue=0、业务集合零写入（C1 ✅ 2027-01-02 只读基线：`order_main(region_default)` 原始 282/active 238/已删 44，状态 S4 3/S6 133/S9 20/S10 36/S2 29/S3 9/S7 4/S10.5 4，`org_id` 全为 `ORG_PLATFORM_SELF`，权属时间 2026-09-09~2026-12-26，北京昨日窗口 `2027-01-01_1d` 内订单 0/S8-S10 可对账 0，绑定 0 → orgs_total/processed/差异预期均 0，ledger/statement 0，基线存 `C:\zhaoren-bak\p0-l9-20270102\c1-baseline.json`；C2 ✅ 引用 TP-4 §五：异常 388=重庆 50〔demand 48+order 2〕+ city=`??` 226〔demand 225+order 1〕+ 失联 order 112，均不纳入默认区绑定对账、不会误判新增差异；B1/B2 ✅；B6 技术核验无 `ticket_sla` 自定义文档→默认 2/24/48/72h+`overdue_remind=true`+`penalty_score=5`，`region_default` 工单 0、存量 `complaint` 2 条均无 `region_id`，待运营确认模板；B7 技术缺省已核 `reconcile.window_days=1/max_orgs=50/alert_on_diff=true`、`quota.saturation_pct=90/export_pending_max_age_min=30/export_daily_max=200`、cleanup/remind 默认，待业务确认；A2/B5/B6/B7 经 2027-01-02 用户确认采用默认参数/安全策略 ✅〔G0-6 草稿 v1.1：SLA 2/24/48/72h+penalty5、quota 90%/30min/200、cleanup/日志 30d/批次 200、reconcile 1d/50、remind 30d；region_data_policy 默认安全档 summary/masked_only/own_region_masked/export_allowed=false/审批链 P_OPS→P_FINANCE/保留期 7d，云端策略文档仍 0 条回退默认〕；A1/A3（G0-3 DPA、G0-2/G0-4 书面意见）与 B3/B4（真实合规合作方/已审资质/有效绑定）仍未满足，用户选择维持关闭等待真实合作方；2027-01-02 内部开发阶段提供三份模拟资料（`docs/specs/test-fixtures/`：隐私/DPA、律所/财税/支付意见、合作方资质/绑定夹具，均 `MOCK ONLY`、未入库、不关闭真实门禁），已列入 [提审前清零待办](file:///c:/zhaoren/docs/specs/region-joint-operation-pre-submission-cleanup-todo-v1.0.md)，提审前必须清零/替换真实材料） | 保持 A/B 观察；C 组 6/6、B1/B2/A2/B5/B6/B7 ✅，回滚缺陷已修复，**未扩灰度**；真实 A1/A3、B3/B4 满足且用户明确指示 D1 后再执行 D；模拟资料仅供内部开发测试 | [region_default readiness checklist](file:///c:/zhaoren/docs/specs/region-joint-operation-region-default-gray-readiness-checklist-v1.0.md)；备份与回读证据 `C:\zhaoren-bak\p0-l9-20270102\` |

**已完结确认（无需重复处理）**：TP-1~TP-8 全落地并部署；Gate P0a/P0b 已签核；`region-timer` 自动触发已验证（`heartbeat_at=1798857016560`，北京时间 10:30:16，`last_status=ok`/2 区域/0 告警/0 错误）+工单 SLA/日导出量补演练通过；演练临时数据残留 0（当前内部测试 mock 夹具为按授权保留，非演练残留，见清零待办 v1.2）；`verify:offline` 全绿；`@VERIFIED` 零触碰。

## 三、P1 / P2 未开始（冻结/暂缓）

| 阶段 | 事项 | 状态/前置 |
|---|---|---|
| P1 · TP-9 | 真实支付与分账 ⏸ 暂缓：接入持牌直收+分账或平台直收分润；支付流水/分账单关联台账；真实 `paid` 对账；退款原路/分账冲正；发票/税务/保证金存管 | **用户约束「目前只能采取模拟支付」**；硬门禁 G0-2+G0-3+G0-4+D-B（及 R-11 恢复或豁免）；模拟支付/虚拟台账 `simulate_flag:true` 口径不变 |
| P1 · Gate P1 | 合规文件齐备（DPA、隐私、支付、保证金/特许经营定性）、真实资金对账通过、保险/资质有效、容量达标 | 通过后方可开放真实收费与区域分润 |
| P1 · TP-10 | 多分区/多合作方扩展：第二分区/合作方入驻、路由权重/容量配额（quota/cursor/改派单）、供给调度、区域营销归因/补贴预算池与反刷单（R-09）、区域监控告警、容量/配额评估 | 依赖 TP-9 与 G0-6 |
| P2 | 规模化运营：合作方自助门户、开放 API/SaaS、自动对账与异常预警、财务 BI、区域风控/反刷单模型、预算自动化、同城多合作方竞争机制（按 R-10 扩展并回归隔离/结算测试） | TP-9/TP-10 及试点数据后再定 |

## 四、TP-4 存量数据治理遗留

| 分组 | 数量 | 现状与处置 | 归属 |
|---|---|---|---|
| 重庆市 | 50（demand 48 / order_main 2） | 待重庆区域建立（`region` 重庆默认区+结算规则）后按同口径回填；之前恒全局费率 | 后续补录批次 |
| `??` 组 | 226（demand 225 / order_main 1） | demand 225 条经取证均为 2026-10-17 单日批量创建（scene W4/W8/W11，地点名多乱码/坐标成都双流一带），用户已确认不回填，登记待**数据治理决策** | 数据治理批次 |
| 失联 | 112（order_main 无对应 demand，多为历史测试残留单） | 随单各自处置（终态单无需回填，读取兼容 fallback 覆盖） | 随单处置 |
| 合计 | **388 条**（回填「川省成都」7 条后；2027-01-01 原 395） | 对应 demand 未回填 **273 条**（225 `??` + 48 重庆）；其余 115 为 order_main 异常 | 已登记，不阻塞 P0b 对账 |

> 口径说明：「`??` 225/226」「273/388」差异只是统计范围（demand 条数 vs 含 1 笔订单 / demand 未回填 vs 总异常条目），非数据丢失；明细点名清单见 TP-4 报告 §五（`C:\zhaoren-bak\tp4-backfill-20270101_2248\batches\exception-list.json`）。

## 五、独立立项（不并入 TP）

| 事项 | 说明 |
|---|---|
| Node 运行时 16→18/20/22 升级 | 独立立项，新建函数替换，不并入区域联营任务包 |
| `region-admin` 独立网关 | D-9 已选首批并入 `admin-action`；若后续启用独立网关需改 admin-web 网关，另行批准 |

## 六、建议推进顺序

1. **G0 收尾优先**：G0-6（01-08）→ G0-3（01-10）→ G0-2/G0-4（01-15），并补 D-8 具名责任人；决定导出开放与参数正式化。
2. **若继续完善 P0 内部演练闭环**：管理员区域主数据/绑定/配置/改派 actions → admin-web 页面接线 → 真实导出存储（须 G0-3 后）；`region_enforcement` 与 `region_default` 扩灰度按清单触发。
3. **TP-9/TP-10 保持冻结**：真实支付解除用户约束并过 G0-2+D-B（及 G0-3/G0-4 等）前不启动。
4. **存量数据治理单独排批**：重庆区域建立后回填 50 条；`??` 225 条 demand 脏数据治理决策；失联 112 条随单处置。

---

## 附：本清单维护说明

- 本清单为 **2027-01-02 快照归档**；后续完成事项时在本文件回写状态或在新版清单/roadmap 中更新，并同步 CHANGELOG。
- 本清单不构成新决策：所有边界（模拟支付、导出默认关闭、`region_default` 暂不扩灰度、`@VERIFIED` 零触碰）以 [决策台账](file:///c:/zhaoren/docs/specs/region-joint-operation-decisions.md) 与 [TP-8 通报 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-tp8-drill-notice-v1.0.md) 为准。
