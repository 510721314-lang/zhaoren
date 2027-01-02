# 区域联营 Gate P0a 报告 v1.0（供签核）

| 项 | 内容 |
|---|---|
| 版本/状态 | v1.0 / 2027-01-02 / **✅ 用户已签核通过（放行 P0b，2027-01-02，§六）** |
| Gate 定义 | [roadmap](file:///c:/zhaoren/docs/specs/region-joint-operation-execution-roadmap-v1.0.md) §四 Gate P0a 行：跨区越权全拒 + A/B 475 全绿 + 旧链路（发布→接单→四确认→mock 支付→履约→提现）真机回归；[最终执行方案](file:///c:/zhaoren/docs/specs/region-joint-operation-final-execution-plan-v1.0.md) 细化为 4 项：①夹具 REGION_TEST_A/B、ORG_TEST_1/2 隔离/越权测试 ②成都旧链路 verify:offline+双端真机 ③数据策略/导出拒绝测试 ④迁移 dry-run 通过；**通过后才允许进入 P0b；不通过停在 P0a，不影响现有线上** |
| 快照 | 代码/文档 HEAD=`5dcc6e74`（本地=origin=mirror，2027-01-02 三方核一致）；`verify:offline` attest head=`5dcc6e74` at=2027-01-02T00:00:17Z |
| 核验人 | AI（GLM 会话，2027-01-01~02 执行 TP-2/TP-4/补录批次全过程留痕于 CHANGELOG 二十三~二十五 + 决策台账 v2.1~v2.3） |
| 签核人 | 用户（§六签核区） |

## 一、门槛逐项核验

### 门槛① 夹具 REGION_TEST_A/B、ORG_TEST_1/2 隔离/越权测试 — ✅ 通过
- **夹具隔离**：10 个夹具文档全部 `is_test:true` + `fx_` 前缀点名（[TP-1 登记台账](file:///c:/zhaoren/docs/specs/region-joint-operation-tp1-fixture-registry-v1.0.md)），与真实城市（成都/重庆 region docs=0 于 TP-4 前）零交集；清理键 `_id` 点名，禁全量删（project-rules-core L122）。
- **费率隔离**：[flow-tp3-region-fixture.js](file:///c:/zhaoren/tests/e2e/flow-tp3-region-fixture.js) ALL PASS（2027-01-01 深夜，TP-1 建集合后）：A 区 800bp 创建快照 5 字段全非空 + change fee 按快照 v1 重算（280/3500）+ v2（900bp）演化只影响新单（新单 rule_v2/270）+ 老单快照贯穿支付不变（3500/280）+ B 区 1200bp 独立绑定（360/3000）——**A/B 区费率互不污染、快照不可变**。
- **越权隔离**：见门槛③/越权专项（夹具 org REGION_TEST_1/2 用于跨合作方断言，`assertScope` org_id 不匹配 → SCOPE_FORBIDDEN，单测覆盖）。

### 门槛② 成都旧链路 verify:offline + 双端真机 — ✅ 通过
- **verify:offline**：EXIT=0（快照 attest head=`5dcc6e74`）：A/B **475 EQUIVALENT**（237 explicit + 238 auto；118 known-evolution）+ npm test 93 文件 **1353 用例** 0 fail + 全部静态门禁（SHARED SYNC/INDEX LEDGER 73/73/COLLECTIONS 50×5/check-handlers 162 actions/doc-links/rule-refs）全绿。
- **双端真机**：[flow-tp3-regression.js](file:///c:/zhaoren/tests/e2e/flow-tp3-regression.js) ALL PASS（2027-01-01 23:12，DevTools 自动化真实身份通道，用户端+合作方端动作链）：发布→接单→四确认（S2→S2_6→S3→S3_6）→ change fee（3000→3500）→ mock 支付（S0）→ 履约（S5）→ 提现前置终态（S8）全流转；测试单/需求 purge 点名清理，env 切回 prod。
- **TP-4 新常态口径**（2027-01-01 升级后复跑）：创建快照 region_default 5 字段精确断言（region_id/city_code=成都/org_id=ORG_PLATFORM_SELF/config_version=1/settlement_rule_version=1）+ fee 300/3000 与 350/3500 全局等价拆分（rule v1 1000bp=全局 1000 数学恒等）+ 变更重算按快照 + S8 终态一致 + 补付闸门 real_pay_disabled/休眠链墓碑 oa_legacy_retired 不变。

### 门槛③ 数据策略/导出拒绝测试 — ✅ 通过
- [admin_scope.test.js](file:///c:/zhaoren/cloudfunctions/_shared/admin_scope.test.js) **28/28**（roadmap 验收=越权单测，纯离线）：A 区角色读写导出 B 区/别合作方全部拒绝（CROSS_REGION_FORBIDDEN/SCOPE_FORBIDDEN）；平台角色可跨区；缺 scope fail-closed（SCOPE_FAIL_CLOSED）；旧 R1/R2/R3 映射正确（R1→P_SUPER/R2→P_AUDIT/R3→P_OPS）；scope_role 优先。
- **红线七类硬拒**（方案 §6.3，策略不可放宽）：身份证/证件照、支付凭证、健康/医疗/生物特征、原始附件恒剥离；原始手机号只能脱敏（masked_only 掩码/no_contact·deny 剥离）；未满 18 整行剔除；`phone_hash`/`phone_enc` 技术字段豁免（查询键不破坏）；summary 投影白名单（仅金额/状态/时间）+ redline_hits 审计命中；「策略传宽松值也无法解除」反向用例通过。
- **导出拒绝**：canExport 默认 `export_allowed=false` → EXPORT_FORBIDDEN（D-6/G0-3 未签署不开放）；R_REVIEW/R_CS 无导出能力（SCOPE_FORBIDDEN）；区域角色导出还需平台审批链（后续批次落地）。

### 门槛④ 迁移 dry-run 通过 — ✅ 通过
- **dry-run**（2027-01-01）：备份副本解密全量本地分类 → demand 6016（成都）+ order_main 282 可回填；异常清单 395 条（禁静默塞默认区域，方案 §5.3.2）。
- **执行**：R-11 条款③备份三件套（bundle verify OK + 加密 raw 6693 docs + deploy-log 凭证行）→ region_default 三件（rule v1 1000bp=全局等价）→ 27 批 `_id` 点名回填（≤250/批，不写版本字段保存量单守卫恒全局）→ [回读对账闭合](file:///c:/zhaoren/docs/specs/region-joint-operation-tp4-backfill-report-v1.0.md)：6016+282 精确命中、总数不变。
- **补录批次**（2027-01-02，TP4-BF-20270102-SUP1）：异常清单取证后用户确认仅回填「川省成都」7 条（坐标成都锦江区盐道街）→ demand region_default **6023** / 未回填 **273**；`??` 225 条取证为 2026-10-17 单日批量疑似脏数据 → 不回填登记待数据治理。

## 二、越权全拒专项（roadmap 口径）

| 层 | 机制 | 证据 |
|---|---|---|
| 离线 | admin_scope 单测 28/28 | 跨区/跨 org/缺 scope/未声明 action 全拒；平台角色放行边界正确 |
| 结构 | admin-action 身份链（已部署） | token 账号 resolveScope→null 即 `scope_fail_closed`；scope 账号走 SCOPE_ACTION_GRANTS（未声明=拒）；旧链路 canAccess 零变更；冷启动核验 `admin_no_openid` 优雅返回 |
| 线上现状 | 现网 5 账号全为合法 R1/R3（旧链路） | 无 scope_role 账号=越权面未激活；区域账号创建（TP-6 入驻 SOP 落地后）即按 fail-closed 门控运行 |

## 三、P0a 任务包执行清单

| 任务包 | 状态 | commits | 核心产出 |
|---|---|---|---|
| TP-1 主数据 | ✅ | `036c24db`（+docs `a6e6dd57`） | 11 集合+22 索引（云端回读 73/73）+夹具 10 文档+名单 6 处同步 |
| TP-2 权限 | ✅ | `bb358f4b`（+docs `574a18cd`） | admin_scope 规范源+身份链接线+账号双轨+SYNC 门禁+越权单测 28/28+部署冷启动 |
| TP-3 注入点 | ✅ | `0f27ef6f` | region.js 4 导出+5 注入点（@VERIFIED 零触碰）+3 函数部署+真机回归+夹具费率隔离 |
| TP-4 迁移 | ✅ | `a84d74d5`+`2f4d88f5`+`5dcc6e74` | 备份三件套+region_default 三件+28 批点名回填（6023+282）+回读闭合+真机回归复跑 |

## 四、现网行为影响声明（Gate 视角）

1. **费率**：成都新单走 region_default（1000bp）与全局数学恒等，用户无感；存量单（无 settlement_rule_version）守卫恒全局；`??`/重庆市恒全局（城市未接入）。
2. **权限**：现网账号全走旧链路（零变更）；scope 链路结构就绪、未激活（无 scope 账号）。
3. **数据**：demand 6023/order_main 282 补 region 归属三字段（只增不改原值）；备份三件套在档可回滚。
4. **回滚**：数据级（批次 `$unset` 点名/raw 副本）、配置级（三件置 archived 即回全局）、代码级（@VERIFIED 零触碰+函数可按 deploy-log 回滚点重部署）。

## 五、豁免与遗留（透明列出，不阻塞本 Gate）

| 项 | 状态 | 归属 |
|---|---|---|
| R-11 书面豁免 | 在效（生产写库带约束：点名/≤250/备份/回读） | 全程 |
| Gate 0 余项 G0-2（01-15）/G0-3（01-10）/G0-4（01-15）/G0-6（01-08） | 用户侧进行中（AI 限底稿） | G0-3 影响 TP-7 导出开放；G0-6 影响 TP-5/6 参数细化；均不阻塞 P0b 开工 |
| D-B（R-06 支付分账路径拍板） | ☐ 依赖 G0-2 | **P1 TP-9 真实支付硬门禁**；P0b mock 支付不受影响 |
| 异常清单 388 条 | `??` 226 待数据治理决策；重庆 50 待重庆区域建立；失联 112 随单处置 | 后续补录批次 |
| region 状态变更 action（city_enabled 派生写回+缓存失效） | 未实施（§7.2） | TP-6+ |
| region enforcement 影子→强制 | 未开启 | P1（TP-9 阶段） |

## 六、Gate 结论与签核区

**AI 核验结论**：四项门槛全部通过，P0a 四任务包闭环、现网行为影响为「费率数学恒等+权限结构就绪未激活」——**建议 Gate P0a 通过，放行 P0b**（TP-5 虚拟台账 → TP-6 合作方模块 → TP-7 看板/导出/工单 → TP-8 region-timer → Gate P0b）。

| 签核项 | 内容 |
|---|---|
| 签核意见 | **☑ 通过，放行 P0b**　☐ 有条件通过　☐ 驳回 |
| 签字/日期 | 用户（会话内签核，2027-01-02，原文「通过，放行 P0b」；签核动作由 AI 会话代录，push 三方核 SHA 为凭） |
| 附加指令 | — |
| Gate 状态 | **✅ Gate P0a 通过（2027-01-02），P0b 放行**——TP-5 虚拟台账 → TP-6 合作方模块 → TP-7 看板/导出/工单 → TP-8 region-timer → Gate P0b；G0-3（01-10）签署前 TP-7 导出不开放（export_allowed=false 维持）；D-B/G0-2 为 P1 TP-9 硬门禁不变 |
