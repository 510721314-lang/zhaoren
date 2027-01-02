# 找人帮忙项目技术负债清单（现行台账 · 2026-11-23 建立，2026-11-26 订正）

> **盘点日期**：2026-11-23（HEAD `f126bb76`，verify:offline EXIT=0）；计数 2026-11-26 就地刷新
> **现行唯一台账**：本文件（tech-debt-inventory-20261123.md，真值所在）；[tech-debt-inventory-20261105.md](tech-debt-inventory-20261105.md) 已降为历史归档（内容已过时 P3-1=200/P3-38=549，勿以其为真值）
> **本文件性质**：现行唯一台账（未闭合项全貌 + 关键计数 + 真值所在）

---

## 关键计数（2026-11-26 实测）

| 项 | 值 |
|---|---|
| `verify:offline` | EXIT=0 / A/B **534 EQUIVALENT** / **1516** 用例 0 fail / **178** known-evolution（2027-01-02 P0-L9 健康卡异常项明细：`health.ok=false` 时前端按 7 项 checks 映射中文异常原因（心跳超时/漂移/状态非 ok/errors>0/重试队列非空/死信/丢弃）展示，便于运营直接定位；用例 1516/A/B 534/known 178 不变；2027-01-02 P0-L9 健康提示对齐：`region_timer_status` health 增 `warnings`（`retries.requeued>0` 时提示 `retries_requeued:N`，不判失败，与 CLI WARN 一致），看板健康卡有提示时显示黄色「健康（有提示）」与待复核明细；用例 1516/A/B 534/known 178 不变；2027-01-02 P0-L9 心跳漂移补强：`region_timer_status` 健康判定补 `no_run_drift`（`last_run_at` 须等于 `heartbeat_at`），checks 6→7 项与 CLI 自检完全对齐，规范文档清零待办引用 v1.5→v1.6；用例数 1516/A/B 534/known 178 不变；2027-01-02 P0-L9 健康判定服务端化：`region_timer_status` 返回服务端计算的 `health{ok,heartbeat_age_ms,checks(7)}`（与 `scripts/check-region-timer.js` 同口径，消除浏览器时钟偏差），看板健康卡改用 `health.ok`/`heartbeat_age_ms` 并增「仅本作用域区域」提示与刷新按钮，+1 异常分支用例（1515→1516），A/B 534/known 178 不变；2027-01-02 P0-L9 运营后台可观测：新增 `admin-action.region_timer_status` 只读健康巡检（配置版本/启用区域/心跳/上轮摘要/待重试队列，无 PII、scope fail-closed、非看板角色拒绝、零写库），admin_scope 6 个看板角色放行（P_OPS/P_AUDIT/R_ADMIN/R_OPS/R_REVIEW/R_FINANCE），admin-web RegionOpsCenter 看板顶部新增只读健康卡并 504 安全重试；并补作用域隔离：非平台角色仅见 scope 内启用区域（`gray_regions` 过滤 + `scope_limited=true`，无交集 fail-closed 空集），平台角色见全部启用区域，+1 用例（1514→1515）/known-evolution 177→178（`auto_admin_region_timer_status`），A/B 534 EQUIVALENT（新增枚举 action 转 KNOWN）；2027-01-02 P0-L9 剩余收尾六批：自检补强 D3/C5 业务集合零写入断言（`region_default` 的 settlement_statement/settlement_ledger/settlement_adjustment/export_task 计数须全 0），并将对账报告查询改为 `payload.region_id` 点路径过滤防未来报告 >200 漏检，+1 单测（1513→1514），A/B 533/known 177 不变；2027-01-02 P0-L9 剩余收尾五批：自检补强重试健康/心跳漂移/对账报告子检查——`last_run_at=heartbeat_at`、`retries.dead/dropped=0`（`requeued` 仅 WARN）、报告 `org_id` 与 mock 绑定一致且非 informational 子检查全部 ok，+2 单测（1511→1513），A/B 533/known 177 不变；2027-01-02 P0-L9 剩余收尾四批：扩展 `--expect-p0l9` 校验 B3/B4 夹具语义（合作方 active+DPA 已签、资质 approved 且在有效期且 org_id 一致、绑定 active+region_default+capacity_quota>0+quota_used 未越界+饱和度<90%），+2 单测（1509→1511），A/B 533/known 177 不变；2027-01-02 P0-L9 剩余收尾三批：扩展 `--expect-p0l9` 覆盖 B1 `region_default` 文档 active、B2 唯一生效 active 结算规则（生效窗/严禁多条 active）、B7 四任务与确认阈值一致性、D3/D4 `region_default` 对账报告存在/健康/同 org+period_key 幂等去重，+3 单测（1506→1509），A/B 533/known 177 不变；2027-01-02 P0-L9 剩余收尾二批：新增 `scripts/check-region-timer.js`（region_timer 心跳/状态与 P0-L9 显式配置就绪自检，接入 `verify`/`verify:offline`，云端 `--expect-p0l9` 实测 PASS）+ `scripts/check-region-timer.test.js` 10 例单测，1496→1506，A/B 533 与 known 177 不变；2027-01-02 核心交易与售后全链路完善二批：评价保留既有实付/事务补偿恢复 eval_state+fund 3 例 + admin 争议退款流水 refund_fen/补偿全量回滚 2 例 + 取消确认补偿残留字段断言增强；1491→1496、A/B 533 与 known 177 不变；2027-01-02 核心交易与售后全链路完善：自动评价 S9→S8(修正断言+入口断言增强) + mock_refund 1 例 + 取消确认退款摘要断言增强 + admin 纠纷列表/详情可退口径 1 例；dispute_detail 新增实付/已退/可退字段登记 known-evolution → 1489→1491、176→177，A/B 533 不变；2027-01-02 P0 技术遗留补齐 L7：导出 CSV 生成/路径纯规则 1 例 + 云存储适配器入口 1 例 → 1487→1489，A/B/known 不变；2027-01-02 P0 技术遗留补齐 L5：region_enforcement 影子/强制开关单测 6 例 → 1481→1487，A/B/known 不变；2027-01-02 P0 技术遗留补齐 L1~L4：区域主数据/绑定/配置中心/改派审批 region_admin_rules 纯规则 11 例 + admin-action-region-admin 入口 6 例 → 1464→1481；同批新增 15 个 admin action 登记 known-evolution → 161→176、A/B 518→533；2027-01-02 TP-8 region-timer region_timer_rules 纯规则 15 例 + region-timer 入口契约 9 例 → 1440→1464；无新增 admin action → A/B 维持 518、known 维持 161；2027-01-02 TP-7 看板/导出/工单 region_ops_rules 纯规则 15 例 + admin-action-region-ops 入口 8 例 → 1440；同批新增 15 个 admin action 登记 known-evolution → 146→161、A/B 503→518；2027-01-02 TP-6 合作方管理 partner_org_rules 纯规则 21 例 + admin-action-region-partner 入口 9 例 → 1417；同批新增 13 个 admin action 登记 known-evolution → 133→146、A/B 490→503；2027-01-02 TP-5 虚拟台账 settlement_rules 纯规则 20 例 + admin-action-region-settlement 入口 14 例 → 1387；同批新增 15 个 admin action 登记 known-evolution → 118→133、A/B 475→490；2027-01-01 TP-2 admin_scope 越权单测 +28 → 1353；2026-12-15 合规纠偏 mock_ins 停用 → known 115→118；2026-12-13 P3-72 阶段3：detail `pending_extend_pay` 存在性两态用例 +2 → 1325；同日阶段2 extend_pay 原子补付/幂等 + extend_confirm 待补付 +2；阶段1 脚手架 A/B +1(auto_pm_extend_pay 入 known)、用例 +3；同日订阅消息额度池缺陷修复 sub_msg 用例 +2；2026-12-12 P0-4 新增 admin `pilot_status` 只读 action → A/B +1 并登记 known-evolution；2026-12-12 P0-4 平台日订单闸门 `daily_order_cap` 用例 +1；2026-12-09 P3-58 履约阈值可配 +5；2026-12-09 E-6.66 链外探针用例 +5；2026-12-09 P3-51 导出上限用例 +2；2026-12-07 T-31.0 update_item 入口下线 +3（显式 2 + 自动 1）；2026-12-06 规则准入 [ITEM-CAP] 用例 N21/N22 +2、P3-50 心跳判据 +5、T-27.5 Buffer+base64 body 用例 +2；原 1288 系 2026-12-04 C-P2-9 +4 刷新） |
| verify 凭证（E-6.66） | `.verify-offline-status.json`（链尾生成、gitignored）；`npm run verify:attest` 链外校验 exitCode=0 / HEAD 一致 / 24h 内，不一致即 FAIL |
| `_shared` 同步门禁 | ALL OK |
| 空 catch 基线 | **190 处**（2026-12-08 P3-1 剩余 B 类 5 处补 log/console.warn 后刷新 `check-silent-catch --write`，195→190；baseline generated_at=2026-12-08；余下 190 处为 C 类有意容错） |
| 体验版 | **v1.6.83**（2026-12-27 上传，TOTAL 924.9KB（947,106B）；P3-73 阶段3 3e：客服页 `im_message` watch 信号式前端；上传时 HEAD `8448905f`。上一版 v1.6.82 为 3c/3d 前端，923.6KB/945,734B/HEAD `2bdb3b08`） | | | | |
| 规则配额 | inject **18857B / 余量 599B** / max§ 48（check-rules-size 实测；targetBytes 19456，P3-47 三期门禁守护；**2026-12-12 按 `docs/bug-scan-report-20261211.md` 评审阶段 D 压缩 core §47（398B）/§48（377B）至均 ≤300B**——正文仍在归档§47/§48+技能，属压缩非下沉，落点不变——inject 19054→18857B、余量 402→599B，`[ITEM-WARN]`×2 与 `[L0-HEADROOM]` 双解除；同批校准 baseline.injectBytes 18672→18857 修 12-06 后漂移；新增规则仍须先下沉旧条） |

旧值（2026-11-05 已过时）：A/B 456 / 79 known / 67/67 / 155 处空 catch。

---

## 未闭合 4 项全貌（2026-12-22 **P3-77 与 P3-76 均真机 PASS 移闭环**（v1.6.79：客服进入即底部 + 新消息 ≤22s 自动滚底 + 输入框回屏内；通知列表软删 `LAT3_FILTER_1` 真机确认不显示）；2026-12-21 真机实测新增 P3-76/P3-77 两项：通知列表软删未过滤、客服页不自动滚底，均已当批修复并复验通过；同批 P3-74/P3-75 当日修复真机 PASS 已移闭环；2026-12-20 **P3-73 watch 实时化立项**（用户批准，规模化前置，见未闭合表）；2026-12-13 P3-72 立项：真实支付前加时资金位按「pay_transaction 唯一真值」收敛，设计稿 [specs/real-pay-extend-funding-spec.md](specs/real-pay-extend-funding-spec.md)（mock 阶段不动代码）；同日 P3-70 真机验证通过移闭环（修复已生效：一键路径授权 accept，DB 额度 7→11/5→9）；P3-71 同日真机 PASS 移闭环；2026-12-11 P3-68 附近陪伴师真机验收通过移闭环（用户确认「测试通过」）；同日 P3-69 悬空类门禁立项并当日闭环（见已闭环）；P3-67 真机验收通过移闭环；2026-12-10 P3-54/P3-63/P3-65/P3-66 四项真机验收通过移闭环（用户确认「测试通过」）；此前同日 P3-53/P3-64 定性关闭、P3-65/P3-66/P3-54/P3-63 修复批次+ P3-53/P3-64 定性关闭移闭环；此前同日 P3-61/P3-62 真机验收、P3-52 CDP 复验、P3-55/56/57 真机、OBS-01 均已关闭，见下方已闭环）

| # | 负债 | 分类 | 证据 | 影响 | 状态 | 触发条件 |
|---|---|---|---|---|---|---|
| **P3-46** | 「支付提醒」订阅链仅 Android 单端真机验证 | 真机补验 | REGISTRY #171 | iOS 锁屏通知/点击路由未实证 | 环境阻塞（无 iOS 设备；云端发送成功≠iOS 展示） | **人工验收单就绪**（2026-12-10：`docs/runbooks/ios-device-acceptance.md` 四项含拍摄凭证/编辑资料/P3-58，持 iOS 设备者照单执行回填） | 待 iOS 测试设备执行验收单 |
| **P3-60** | dev/prod 共用单一 CloudBase 环境（`cloud1-d9gkefwcp5c777088`），测试写操作直落生产数据 | 架构/结构性（二期立项） | P7 §1–§3；专家评审 `docs/session-log/20261209-project-review.md` §3「重要结构性风险」；用户 2026-12-10 批准立项二期 | 测试身份误用、误调 seed/purge、误配置/误部署直接影响生产数据；`mock_openid` fail-closed 不消除共库运维风险 | 已立项二期；**阶段1 设计定稿**（`docs/specs/env-isolation-spec.md`）；**阶段3 准备项已落地（2026-12-13）**：①`envList.js` 本地覆盖 + `.gitignore`（12-10 已做）②`scripts/tcb-exec.js` `findEnvId(target)` 支持 `--target dev`（dev 必须显式 `DEV_ENV_ID`，缺失即拒）③新增 `scripts/config-clone.js`（单向 prod→dev、敏感键跳过、默认 dry-run、写入后逐键回读；dry-run 实测 prod 114 键/敏感跳 7）；**2026-12-13 用户裁定：阶段2 暂缓**（dev 环境创建涉及计费/商务决策）；**恢复条件=商务确认后创建 dev 环境并给 `DEV_ENV_ID`**，恢复后直接执行阶段3 步骤4/6/7/8（21 函数双部署+SHA 双回读、索引镜像、config-clone --apply、触发器降频、造数→清理→回读0 演练）；暂缓期间一期缓解继续生效（只读优先+写库四件套+`_id` 点名+env 切换独立回读） | 任何测试写库/造数/清理/部署 |
| **P3-72** | 真实支付前：加时资金位按「`pay_transaction` 唯一真值」收敛（`extend_confirm` 只改 `total_fen` 不写流水；退款/结算按 `total_fen` → 接真实支付后多退/资损） | 架构/资金口径（真实支付前置阻断） | `docs/API.md` §5.11/§5.12；[action_modify_extend.js](../cloudfunctions/order-action/action_modify_extend.js#L340-L371)；[action_pay.js](../cloudfunctions/payment-mock/action_pay.js#L213)；[action_lifecycle.js](../cloudfunctions/order-timer/action_lifecycle.js#L153)；用户 2026-12-13 裁定「mock 阶段不动，接真实支付前按 B 立项出设计」 | 接真实支付后：加时差额未实收，却按 `total_fen` 退款/结算 → 平台垫付资损 | **阶段1+2 服务端已落地并部署（2026-12-13）**：`real_pay_enabled` 总闸（默认 0）+ `extend_pay` 原子补付/幂等/分账（`splitOrderAmount` 重算 + `paid_fen` 累加 + `extend_pay` 流水）+ `extend_confirm` 登记 `pending_extend_pay`（金额仍冻结）+ order-timer 不再用 `total_fen` 覆盖 `paid_fen`；退款口径早已按 `paid_fen`；三函数部署 SHA 4/4 MATCH；**对账脚本 `scripts/reconcile-funds.js` + legacy dry-run `scripts/flag-legacy-extend-unpaid.js` 已落地**（首跑 181 单：refund/total mismatch 0；**legacy 候选 3 条已于 2026-12-13 按白名单标记，回读 `legacy_extend_unpaid=true`，候选归 0**；**paid_mismatch 8 条均为 2026-09/10 历史 seed 单，按「只登记不修数」处理**）；**阶段3 补付入口（REGISTRY #317）已真机验证（2026-12-13，v1.6.65）：待补付卡片→去补付→金额/分账/流水同步、卡片消失**；**剩余：真实支付通道切换（资质/商户号）+ 接真实支付前 `reconcile:funds --strict` 复核 8 条历史 mismatch** ；**并列入「提审前清零事项」（2026-12-13 用户裁定）**：正式支付测试须在提审前完成并清零（**该裁定已于 2026-12-27 被 A1 拍板取代**：本期保持模拟支付 + 提审说明如实披露，真实支付通道切换推迟到接入真实支付前） | 接入真实微信支付前（阻断项）；**已移出「提审前清零」，不得据此判提审阻断（2026-12-27 A1 拍板）** |
| **P3-73** | 客户端「停页轮询」架构实时化：聊天/订单详情/需求详情/消息中心/客服 5 处 `setInterval` 轮询，体验上限受轮询粒度限制（2026-12-20 折中案后聊天已达 5s 准实时档），调用量随活跃时长线性增长 | 架构/体验专项（规模化前置） | 5 处轮询点（chat.js startPolling / order-poll.js startTipPoll / demand-detail.js __scheduleOwnerWatch / notices.js startNoticePoll / kefu.js startPoll）；2026-12-20 调参史（CHANGELOG 同日 5 行：三批降档→恢复→折中案聊天 5s）；模型：聊天 5s 档 30 日活×20 分钟 ≈70 万/月 | 体验天花板（秒级到达做不到，5s 已近物理上限）；聊天 5s 档 30 日活击穿 60 万预算 | **立项（2026-12-20 用户批准）+ 触发线提前（2026-12-20 折中案）**：方向=云开发实时数据推送（db.watch 长连接不计调用次数，秒级到达，轮询量降 80%+）+ 订阅消息兜底（demand_grab 模板基建已在）；**设计稿已落盘（2026-12-20）**：[specs/realtime-watch-design.md](specs/realtime-watch-design.md)（混合方案 C：watch 主通道+轮询兜底+watch_enabled 总闸默认 0）；**阶段0 POC 已完成（2026-12-20，模拟器实证）**：watch 机制本身正常（建立 0.8s/init 快照/self-add add 事件秒级推送/close 干净，探针 tests/e2e/poc-watch-probe2.js、poc-watch-probe3.js），**唯一阻塞=集合权限「仅创建者可读写」——他人写入对客户端 watch 与 get 均不可见**（im_message get() 直读库内 3 条返回 0、他人 add 事件 60s 零到达）；解锁须改集合权限（「所有用户可读」或自定义安全规则 auth.openid 限定参与者）→ **core §3 高危，待用户单独请示批准后再立项阶段1**；POC 数据已四件套软删回读 0 残留 | **日活 ≥25 或月用量达 45 万（75%）即启动设计评审**（聊天 5s 档位下较原触发线收紧）→ 触发线已达成，POC 已做；**2026-12-22 阶段1 已落地**：im-send/admin-action 写入 `participants` + 回填 281 会话（residual=0）已部署；**探针#1 复跑两轮 = NO-GO**：自定义规则 `auth.openid in doc.participants` 生效后（显式 Permission denied），客户端 4 种查询形态全被拒（无过滤 / participants 实值 / `'{openid}'` 等值 / `_.in(['{openid}'])` 官方协作系统形态）→ **微信小程序端引擎不支持 `in doc.<数组字段>` 的查询子集判定**（CloudBase security-rules 文档为 database_v2 语境，区分性实验 q1/q2/q3 实证）；**生产无回归**（chat/kefu 读走云函数，服务端绕规则）；**2026-12-22 阶段1 已落地**：im-send/admin-action 写入 `participants` + 回填 281 会话（residual=0）已部署；探针#1 两轮 NO-GO 后转 **B' 方案（标量双字段 p0/p1）验证 = GO（2026-12-22）**：规则切 `doc.p0==auth.openid||doc.p1==auth.openid` 后，`_.or([{p0:'{openid}'},{p1:'{openid}'}])` 三证据全过——get 可见 2 正控滤负控、**watch 接受 _.or 查询**（init 5.5s 快照 2 条）、他人写入 add 事件秒级到达（docsLen 2→3）；**阶段1' 已落地（2026-12-22）**：im-send（appendMessage/send_kefu）+ admin-action（kefu_conv_reply）3 处写入补标量双字段 `p0/p1`，已部署（DevTools CLI：im-send 7 files/12.3KB、admin-action 55 files/142.2KB，runtime 回读 Nodejs16.13）；新增 `scripts/backfill-im-p0p1.js` 回填存量 1,354 条（round1 1000 + round2 354，unmapped 0）；残留 4 条为已软删 POC 夹具（`poc_probe2_conv`）已点名硬删，复核 `missing_docs=0`；**阶段2 chat 单点 watch 已落地（2026-12-22，代码+配置链+admin-action 部署，默认 watch_enabled=0 零变化）**：chat.js 挂 `_.and([{conv_id,is_deleted:false}, _.or([{p0:'{openid}'},{p1:'{openid}'}])])` watch + onError 回退 5s 轮询 + 兜底轮询档 60s；组合查询探针 get/watch init 均 ok。**真机验证已通过（2026-12-22，v1.6.80 体验版 + watch_enabled=1）**：①到达时延 ≤1s（POC_WATCH_T4：CLI 返回前 0.13s 帧已见气泡；「6~9s」系 CLI 写入耗时污染基准的测量误差）；②断网期间插 T5、恢复网络 15s 内显示（不丢）；③未读 1→0（70s 内，60s 兜底轮询兼清）；测试消息 8 条点名软删残留 0。**剩余=阶段3**：其余 4 点（order_main/demand_detail/notices/kefu）推广 + 兜底轮询降档 + 水位复测；**watch_enabled 已回改 0（2026-12-22 验证收尾：BEFORE=$numberInt 1 → UPDATE nModified=1 → AFTER=$numberInt 0）**——现网行为=纯 5s 轮询现状；再开灰度把该键改 1 + 重启小程序即可。**阶段3 已立项批准（2026-12-27 用户批准）**：方案 = **信号式为主**（`order_main`/`system_notice`/`demand` 只作触发器，数据仍走云函数；`kefu` 复用 `im_message` 数据式）+ 4 个点级开关键（`watch_order_enabled`/`watch_notices_enabled`/`watch_demand_enabled`/`watch_kefu_enabled`，默认 0）+ 兜底降档；三条集合读规则原则批准，**控制台改动仍由用户执行并截图（AI 不代改）**；第一批 3a = 计费与用量基线实测（go/no-go：计费高于节省即叫停），详见 [specs/realtime-watch-design.md](specs/realtime-watch-design.md) §11。**2026-12-27 真机进展：3c `system_notice` + 3d `demand` + 3e `im_message`(客服) 均 PASS**（3c 上榜 t1+1.53s；3d 弹窗 T1+1.31s、同会话/跨页重进均不重复弹；3e 到达 ≤0.89s、上翻不拉回、切后台重建 T1+1.18s、断网恢复 T+8.38s、关回 0 后 T1+17~21.7s 轮询档；夹具全部按 `_id` 清理回读 0）；3f 兜底降档 4 点全覆盖（chat/notices/demand/kefu）；水位复测按用户 2026-12-27 裁定「调用量按需调整」不作阻断；灰度末态 `watch_kefu_enabled` 已回 0，其余三键待 2026-12-28 17:25 CST 回 0 并复跑 notices/demand 验收②；`order_main` 点按用户拍板跳过 |

## 已闭环（保留索引，禁重开，2026-12-06 台账清理）

- **P3-76** ✅ 2026-12-22 真机验证通过关闭：通知列表 `notice_list` 未过滤 `is_deleted`，软删通知仍下发客户端——修复=[action_query.js L444-451](../cloudfunctions/order-action/action_query.js#L444-L451) list 与 unread 两条查询均补 `is_deleted: _.neq(true)`（neq 兼容历史无该字段文档，仓库既有 15 处同口径）；order-action 已部署（SHA256 云端==本地）。**真机 PASS**：造 `LAT3_FILTER_1` 并软删（DB 回读 `is_deleted=true` flagged=1）→ A 号通知列表截图确认 `LAT3_*` 全部不显示、正常通知照常展示；测试数据已硬删（residual=0）。commit `858dd1f1`。禁重开。
- **P3-77** ✅ 2026-12-22 真机验证通过关闭（v1.6.79）：客服会话页不自动滚底——递进排查 v1.6.75（同批 setData）/v1.6.76（渲染回调设锚点）/v1.6.77（scroll-top）三版均停在顶部，v1.6.78（根容器 `min-height:100vh`→`height:100vh`）后变「整页不可滑动、输入框被裁」；**真根因**=flex 子项默认 `min-height:auto`（=内容高度）无法压缩，scroll-view 撑高顶出输入框并被 `overflow:hidden` 裁切，且缺 `enhanced`/`overflow-y`。修复=[kefu.wxml L19](../miniprogram/pages-v2/pkg-low/kefu/kefu.wxml#L19) 补 `enhanced`、[kefu.wxss L13](../miniprogram/pages-v2/pkg-low/kefu/kefu.wxss#L13) 补 `min-height:0; overflow-y:auto`、[kefu.wxss L1](../miniprogram/pages-v2/pkg-low/kefu/kefu.wxss#L1) `height:100vh;overflow:hidden`，与聊天页（chat.wxml L113 / chat.wxss L56-59）对齐；滚底用 `scroll-top` 超大递增值 + `__lastKefuId` 新消息门禁。**真机 PASS（Android，v1.6.79）**：进入停在底部（末条可见）+ 输入框在屏内 + 标题栏固定 + 插消息后 ≤22s 自动滚底。commit `a35d75b8`；iOS 未验（需另测）。禁重开。

- **P3-74** ✅ 2026-12-21 真机验证通过关闭：聊天页新消息不自动滚到底——根因=消息节点 `id="{{item._id}}"` 为 ObjectId 十六进制（以数字开头），而 `scroll-into-view` 要求目标 id 不能以数字开头，真机（Android）不滚（模拟器宽容故未暴露，也解释 #317 模拟器 PASS 而真机体感异常）；修复=id 前缀 `msg-` + scrollToView 同步前缀（`chat.wxml:114` / `chat.js` scrollBottom，commit `9b531ccd`）；真机 PASS：进入停最新 + 新消息 ≤5s 自动滚底；代码已加 @VERIFIED。禁重开。
- **P3-75** ✅ 2026-12-21 真机验证通过关闭：首拉/轮询失败静默无感（曾出现「消息空 + 四确认 0/4」假象而 DB 正常）——修复=首拉失败聚合置 `msgFail` + 轮询失败置位/成功复位 + `.catch` 落 warn + 失败条「⚠ 消息加载异常，点此重试」（bindtap=reload），commit `9b531ccd`；真机 PASS：失败提示可见、恢复后自动消失；代码已加 @VERIFIED。禁重开。

- **P3-70** ✅ 2026-12-13 真机验证通过关闭：「四项一键全部确认」的订阅授权原在 `wx.showModal` success 回调内调 `requestSubscribeMessage`，微信判非手势 → 静默拒绝。修复=`confirm-flow.js` 把调用移到 `onConfirmAll` 入口（点击同步栈内，+3/-1 行，commit `78acb7b1`）。**真机实证（v1.6.60 诊断版，917/918 单）**：点一键全部确认 → 微信返回 `{"6z4Maz…":"accept","9j-D9hF…":"accept","errMsg":"requestSubscribeMessage:ok"}` → `partner_profile.sub_msgs` 落库 `confirm_comm granted 7→11`、`paid 5→9`、`authorized=true`。**关键判据**：用户勾过「总是保持以上选择」后微信**静默 accept 不弹 UI**，「没弹窗」≠「授权失败」，须以 DB `granted_count` 增长为准。诊断代码已于 v1.6.61 移除。禁重开。

- **P3-71** ✅ 2026-12-13 真机 PASS 关闭：订阅消息送达 + 点击路由（#314 修复后复验）——`change_apply` → `sub_msg_send_logs=cloud/ok`（非 43101）→ B 锁屏收到「上门时间变更通知」→ 首验因 `miniprogram_state=formal` + 未正式发布弹「小程序尚未发布」（非缺陷）→ 临时 `trial` + 30s 缓存 + 补额度 → 二次推送 `ok` → 点击**直达聊天页**并弹变更确认；额度 `granted 6→7 / sent 6→7 / authorized=false` 闭环；验后 formal/env/distance 全部回读复位。证据：验收单 2026-12-13 组4 段 + `37-submsg-received.png` / `38-submsg-route-chat.jpg`。禁重开。

- **P4-01** ⏸ 2026-12-12 评审定性 P4 并**登记不修**（禁重复立项为 P3）：`scripts/check-doc-links.test.js:45` 夹具用字符串拼 `file:///`、`scripts/check-doc-links.js:48` 先 `split('#')` 再解码，未用 `pathToFileURL`/`fileURLToPath`；仅当 TEMP/夹具路径含 `#` 时 `#` 后路径被当 fragment 丢弃致「目标不存在应 FAIL」误判。实测默认环境 7/7 PASS、`npm test` 1315/1315，属环境限定。触发面极窄 + 改动触碰已验证门禁（core §1/§22 三同步），收益不成比例；真遇到含 `#` 路径环境再立项。来源：双代理交叉评审（`docs/bug-scan-report-20261211.md` §3.5/§7）。

- **P3-67** ✅ 2026-12-11 真机验收通过关闭（v1.6.53）：附近可接首进骨架悬挂——根因 `__loadToken` 未初始化致首屏响应被判过期丢弃且 loading 不复位；修复=onLoad 初始化 + 过期分支兜底复位（commit `4c166150`，2 处）；模拟器 6/6 PASS + 用户真机确认测试通过；REGISTRY #304；代码已加 @VERIFIED 标记。禁重开。
- **P3-68** ✅ 2026-12-11 真机验收通过关闭：广场/附近可接「附近陪伴师」横滑模块（v1.6.54 起多版在用，用户确认「测试通过」）——数据源 square→active_partners 零云端改动、附近页 `square limit:1` 轻调用（commit `140ad713`）；模拟器 8/8 PASS + 真机确认；REGISTRY #305；square.js/nearby-list.js 已加 @VERIFIED 标记。禁重开。
- **P3-69** ✅ 2026-12-11 立项并当日闭环（静态门禁，无需真机）：悬空类检查 `scripts/check-dangling-wxss-class.js`——WXML class/hover-class 引用必须在 wxss/JS '.foo' 选择器/externalClasses 声明中有定义；三分法解析（静态 token 必查 / 三元结果侧字面量必查 / 数据绑定+动态前缀豁免）；**存量基线禁新增口径**（同 check-silent-catch：`dangling-class-baseline.json` 27 项键=文件::类名，行号漂移免疫，`--update` 刷新须 review）；验证=种坏样例 `pd__gate-poison` FAIL 带行号→还原回绿、首轮基线 81→修解析 bug（{{}} 含空格跨 token/比较字面量误判）后收敛 31→30 入基线；check-gate-mounts 三同步（verify-only 22 项）；verify/verify:offline 双挂 EXIT=0（A/B 473）。源头事故=pd__avatar-img 悬空（REGISTRY #306）。禁重开。
- **P3-26** 单号/流水号 UTC 前缀：✅ 已修并部署（2026-11-09）；2026-11-25 云端复测凌晨建单 5/5 前缀匹配北京时间。
- **P3-44** 规则单节字节预算门禁：✅ 已实现（2026-11-25）；当前最大节 §9=7504B < 水位 8704B。
- **P3-47** 台账头部指针/计数门禁：✅ 已实现（2026-11-26，三期）；9 项自测全过，verify:offline 全链绿。
- **P3-49** 评价激励补偿层2：✅ 层1（2026-12-03）/层2（2026-12-04）已修部署；2026-12-06 实跑 `reward_compensate {scanned:0}`，心跳恢复；error_scan 仍兜底人工复审。
- **P3-50** 定时器心跳日检：✅ 已实现（2026-12-06）；`check-timer-heartbeat.js` + 5 用例 + verify/verify:offline/门禁挂载三同步，test-manifest 1295。
- **P3-48** .ps1 BOM 防复发：✅ 2026-12-06 收口——新增 `scripts/fix-ps1-bom.js`（幂等补 BOM / `--check` 只报告），全仓 41 个 .ps1 补 BOM 16 个（含 14 个生成型 sync-*.ps1）；`check-ps1-bom.js` 增强为 `_shared/sync-*.ps1` 即使纯 ASCII 也强制 BOM；负向自测（夹具无 BOM sync → FAIL，修补后 OK）通过。
- **P3-14b** ✅ 2026-12-07 全量重审关闭：`bootstrap.js` take 链 navigateTo 已补 `fail: () => wx.showToast(...)`（bootstrap.js:405），该链无静默分支；原「零代码豁免」不再需要。
- **P3-38** ✅ 2026-12-07 重审维持不拆：`confirm-flow.js` 总 566 行 / 545 非空（与 2026-11-25 持平），距 700 行触发线 155 行；继续拆分风险大于收益，禁重开。
- **P3-45** ✅ 2026-12-07 复核有效并转常驻机制：下沉登记表 6 条落点全部存在（archive §37/§44/§46/§47、4 个技能、3 个门禁脚本），`check-rules-size` / `check-gate-mounts` 均绿。
- **P3-1** ✅ 2026-12-08 收口：全量 200 处重分类 A 0 / B 10 已全部补痕（12-07 5 处 + 12-08 剩余 5 处：custom-tab-bar gate fail-closed、accept-config 二次订阅 console.warn、partner-action 资料统计 3 处 log.w）/ C 190 有意保留；基线 200→190；B 类清零。
- **P3-58** ✅ 2026-12-09 闭环：履约距离/精度阈值后台可配——`admin_config` 新增 `fulfill_distance_max_m`(50-5000, def200)/`fulfill_accuracy_max_m`(10-500, def50)，config_public 下发 fulfill，order-action start_apply/finish_apply 读 getConfig（30s 缓存，缺键/≤0 回退默认 fail-closed，threshold_used 记实值），客户端 bootstrap CLOUD_MAP 映射；单测 +5；admin-action/order-action 已部署；体验版 v1.6.41；真机 Android 200m 置灰→3000 可点→恢复后正常；iOS 待补验。
- **P3-51** ✅ 2026-12-09 修复并实证：单集合导出上限 10000→**100000**（`admin-action/action_export.js` 新增 `EXPORT_MAX`），`manual-backup.ps1`/`backup.ps1` 翻页硬停 100→1010 页；已部署 admin-action（success / 55 files / 138.9KB）；部署后实测全量导出 `platform_event` **30352/30352**、`audit_log` **33517/33517**、`order_main` 415/415，均 `truncated=false`；新增 2 例入口契约（总量 50000 不截断 / 100001 truncated），用例 1303→1305。
- **P3-57** ✅ 2026-12-10 真机闭环：弹窗停留≥10s 倒计时**冻结**不触发，两次复测一致（v1.6.45 / u999 B 端 / 订单 `20261125390805150726` S3）；旧包对照首次实测继续递减并真实触发（佐证修复有效，触发已按 `_id` 清理回读 0）；REGISTRY #295；iOS 未验。
- **P3-56** ✅ 2026-12-10 真机闭环（口径=补偿分支代码级）：adb 设备侧时序链 cancel-wins 实测无云端记录；人工贴零窗口实测不可达（撤销按钮归零即消失+已发出弹窗遮挡，11:45:22 人工尝试触发赢且无撤销入口，遗留已清理）；`_sosSeq` 补偿逻辑单测覆盖 + 服务端 `getActiveSos` 幂等兜底（H-E-6.28）；REGISTRY #295；残余风险=旧包客户端弹窗期间仍可触发（旧包 UX 下取消可走补偿撤销）。
- **P3-55** ✅ 2026-12-10 真机未复现并降级关闭：B 端三步实测（上报 12:05:59 落库 active → UI 解除 12:08:08 服务端 resolved → 立即复查状态查询直读云端走再上报分支，无滞后）；冷却 fail-closed 正常拒绝（toast「上报失败，请直接拨打110」）；测试报告已软删；残余=跨端视角（对方/客服解除后本端显示）未测，待真实场景出现再立项。
- **P3-52** ✅ 2026-12-10 CDP 浏览器复验通过关闭：本地 dist + Edge CDP 断网（`Network.setBlockedURLs` 拦截网关域）——概览 error alert「网络异常，请检查网络后重试」+重试钮+统计卡消失；流水/提现 warning alert「…当前展示的是历史数据，可能非最新」+empty「加载失败」；toast 中文×2；恢复网络后重试/搜索回填（概览 stat=4 / 流水 15 行 / 提现 15 行）。18/18 PASS（exit 0）；截图 `docs/verification/finance-recheck-0~6-*.png`；REGISTRY #286 回填已验证。观察：Dashboard.vue 断网 toast 仍为英文原文案（P3-52 范围仅财务页，未改，如实记录）。技术细节：CDP `emulateNetworkConditions offline` 不拦已建立的 keep-alive 连接（首轮实测三 load 竞争性部分成功），改 `Network.setBlockedURLs` 按 URL 强制拦截后稳定复现。
- **P3-61** ✅ 2026-12-10 真机 v1.6.46 验收通过关闭（方案A 用户拍板）：u999 B 端订单 `TEST840710820A`（S3）安全报备页——静默倒计时归零触发 SOS → 红条「求助已发出」+ 右侧「撤销求助」钮渲染（p361-2-sosbar-retry.png）→ 点撤销弹二次确认「撤销求助/确认撤销/再想想」（p361-3）→ 点「再想想」红条仍在求助有效（p361-4，负向）→ 确认撤销 → 红条消失+圆环复位（p361-6-after-resolve.png）；DB 回读：`safety_report` active→**resolved**（resolved_by=发起人本人 openid）、`order_main` help_flag=false、S3→S3.5 联动正常、platform_event P0+safety_sos / P1+safety_sos_resolved 双写；测试痕迹（report×1 + event×4 含 D5 残留）按 `_id` 软删回读 0、订单复位 S3/interrupted_at=null。REGISTRY #297。观察：红条 sticky 在页面滚动后不吸顶（既有行为非本次引入）；profile onFreeSos 的「已通知客服」toast（L490）先于异步上报结果弹出，失败时同样显示成功文案——同类文案问题登记为观察不扩范围。
- **P3-53** ✅ 2026-12-10 未复现降级关闭（P3-55 同款口径）：adb 控制变量复现实验（u999/v1.6.46/飞行模式+关WiFi+关数据+ping 验证）——实例重建路径断网冷启首页**完整正常**（宫格/tabBar/身份/定位，截图 p353-1）；原始观察（H-T-7.5①）在 HANDOFF-20261207-b.md L149 与全部 session-log 中**均无条件记录**（设备/账号/缓存态/页面），不可复考；断网族真实缺陷已由 P3-64 定性承接（微信侧）。禁重开。
- **P3-64** ✅ 2026-12-10 定性关闭（微信侧容器缺陷，代码不可修）：adb 实测断网点人气陪陪伴师→详情骨架屏永久空白+页面无响应（tap×3/返回键/原生胶囊全失效，进程活 CPU 7.4%）；**代码层核查兜底链 100% 齐**：callCloud 12s 超时收敛（app.cloudCall）→ catch → loadError（partner-detail.js L110-113）→ WXML 三态错误+重试（partner-detail.wxml L5-11）；原生胶囊无响应=AppBrand 容器层挂起铁证，setData/事件全冻结，代码层无法修复（加 setTimeout 类兜底属假修复，纪律禁止）；断网简介页「前往体验版」无响应同为微信侧（体验版校验，恢复网络秒进）并入本条记录。断网 UX 可修部分已确认在既有代码完备，无需改动。禁重开。
- **P3-54** ✅ 2026-12-10 真机验收通过关闭（v2 方案，v1.6.51 复验）：vivo V2241HA 遮挡实锤（p354-1）→ v1 动态 margin 复验无效（入口与居中标题物理重叠，p354-2，用户确认现象 A）→ **v2 入口移出胶囊行→页面区顶部「📋 草稿箱(n) ›」右对齐横条**（publish.wxml L2-9 + wxss pub__draft-row，3 文件约 22 行）→ 用户真机验收通过；openDraftBox 链路零改动。REGISTRY #299。禁重开。
- **P3-63** ✅ 2026-12-10 真机验收通过关闭（v1.6.51 复验）：free-sos.js L42 透传 `x.msg`（缺失回落原文案），服务端冷却 msg「求助刚解除,请10分钟后再试」14 字 toast 合规；profile 安抚 toast 改结果驱动（P3-66 批）；用户真机验收冷却期重试透传文案显示正常。REGISTRY #296/#297。禁重开。
- **P3-65** ✅ 2026-12-10 真机验收通过关闭（v1.6.51 复验，含 badge 分离补充）：首页导航右上「城市+铃铛」动态 margin 避让胶囊（index.js/wxml，2 文件 6 行）+ 55 徽标外移(top/right -16rpx)+白描边与铃铛图标分离（index.wxss，用户复验反馈后补充）；用户真机验收三者互不遮挡。REGISTRY #300。禁重开。
- **P3-66** ✅ 2026-12-10 真机验收通过关闭（v1.6.50 上线，v1.6.51 复验）：profile「求助解除」两态按钮（用户四条规格）——紧急求助行内右侧 catchtap 按钮；激活=红底突出可点（二次确认→free_sos_resolve→复位灰）/未激活=灰色禁用（视觉+handler 双保险）；onShow 静默查 free_sos_status 刷新；云端 action 现成零改动；free-sos.js +getFreeSosStatus/+resolveFreeSos（startFreeSos 零改动）。REGISTRY #301。禁重开。
- **P3-62** ✅ 2026-12-10 真机 v1.6.46 验收通过关闭：free_sos 全链实测——profile「紧急求助」→ 仅上报（P0 写入 active，DB 实证）→ 再报 → 解除询问弹窗「已有进行中的求助」→ 解除成功（toast「已解除求助」）→ **冷却期内立即重试 toast「求助刚解除,请10分钟后再试」**（p362-3-cooldown-toast-f0.png，服务端 `sr_free_cooldown` msg 完整透传，修复前为固定「上报失败, 请直接拨打110」）；测试痕迹（report×2 + event×3）按 `_id` 软删回读 0。REGISTRY #296。
- **P3-59** ✅ 2026-12-10 归档移闭环：注释已按云端 cron 更正（2026-12-09）；2026-12-10 云端核验实证云端 index.js 与本地**仅 L2 注释差异**（行为代码零差异，SHA 差异源于注释），下次部署 order-timer 时自然同步，无需单独部署。

### P3-45 规则下沉登记表（配额腾挪可审计，2026-11-25 建立）

> 配额腾挪 SOP 允许将规则细则「下沉」到技能/项目记忆/归档（不占 INJECT 注入桶），但**必须登记**：core 留指针、归档正文被引用（防 `[ORPHAN]`）、配专项门禁。未登记的下沉视为规避配额。

| 规则章节 | 核心摘要（占注入桶） | 正文/细则落点（不计量） | 专项门禁 | 登记日 |
|---|---|---|---|---|
| §37 桌面控制纪律 | core 仅留指针 | archive `project-rules-full-20261029.md` §37 + 技能 `zhaoren-desktop-control` | `check-no-desktop-injection.js`（verify + verify:offline 双挂载） | 2026-11-02 |
| admin-web 前端上线闭环四件套（E-6.63） | core 不进（inject 余量 3B，零净增） | HANDOFF-20261125 §6 E-6.63 + project_memory「admin-web 部署闭环四件套」+ 技能 `powershell-windows-traps` 陷阱 17/20 | `check-admin-web-live.js`（TOOL 类，check-gate-mounts 已登记，部署后手动跑，不进 verify/offline/predeploy 链） | 2026-11-25 |
| §44 push 判据 | core 保留一句判决 + 归档指针（原 331B 压缩） | archive `project-rules-full-20261029.md` §44 + 技能 `zhaoren-frequent-flows` 流程4 | 无专项（ls-remote 判据在技能内同文） | 2026-12-06 |
| §46 verify 真值 | core 保留一句判决 + 归档指针（原 387B 压缩） | archive §46 | 无专项（verify 链自身即判据） | 2026-12-06 |
| §47 Audits/automator 诊断 | core 保留一句判决 + 归档指针（原 573B 压缩） | archive §47 + 技能 `miniprogram-automation-test` L105-106 | 无专项 | 2026-12-06 |
| §9 新规则准入（2026-12-06） | core 一条准入纪律（单条 ≤400B；归档/技能优先；附录A 并入声明；下沉登记本表） | 本表 + `check-rules-size.js` `[ITEM-CAP]`（>400B FAIL / >300B WARN）+ 用例 N21/N22 | `check-rules-size.js`（DEPLOY_CRITICAL 三向已挂） | 2026-12-06 |

---

## 已决策/有意保留（不属技术债）

| 分类 | 项数 | 关键 |
|---|---|---|
| P1 有意保留 | 3 | P1-3 `start_photo`（零调用）、P1-4 `hall_list`（下线留提审后）、P1-5 MVP 禁做项（短信/人脸/mock 现金 → 2026-11-15 移入后期） |
| P1 决策保持 | 1 | P1-6 `realname_face_mode=mock`（提审期临时放宽，真实核身提审后立项） |
| P2 决策关闭不拆 | 2 | P2-4 `_shared` 多副本（门禁已守）、P2-14 三大巨页（1386/1081/1078，2026-11-08 用户裁定） |
| M 区登记不修 | 7 | M7 admin-action 裸浮点 total_yuan（无实害）、M8 baseline 冻结旧 Math.round（禁止据此回滚）、M9~M13 P3-47 三期评审 P4 项（2026-11-26 双代理，详见 `docs/session-log/20261126-p3-47-phase3-review.md` 第八节，默认不修） |
| B 备份有意接受 | 3 | B-1 加固后未实跑、B-2 lark 异地、B-4 飞书远端清理人工月度 |

---

## 已偿还/已结案（清零计数）

| 分类 | 项数 |
|---|---|
| P0 提审阻断类 | 5 全部结案（P0-3 触发器额度 112 次/24h，2026-11-06） |
| P1 | 4 已偿还/核实 |
| P2 | 12 已偿还/自动化 |
| P3 | **60/63 已结案/已偿还**（A 类高危 4 + B 类批 1/2/3 共 50 空 catch；P3-3 手机号加密三批次；P3-8 系统超时补 complaint；P3-26~36/B 扫描全修；P3-51~63 全仓扫描 11 项全修；金额 M1~M5 已修；2026-12-07 重审关闭 P3-14b/P3-38/P3-45；2026-12-08 P3-1 B 类清零收口） |
| N 本会话 | 5 全偿还 |
| C/D/F 专家核验 | 11 已修/已裁 |

---

## 与 HANDOFF §7 待办对应

| 技术债 | HANDOFF | 说明 |
|---|---|---|
| P3-1 前端批 4 不修 | T-9.7 | 空 catch 分类治理（提审后建议） |
| P3-26 / P3-46 | T-14.2 | iOS 真机补验挂账 |
| P3-38 | T-9.12 | 真实支付上线前 extend_confirm 资金位 |
| P3-44/45 | X-14/X-15（已关闭） | 规则配额余量见头部「关键计数」表（P3-47 三期已守护，单一真值源，本处不再重复声明数值；targetBytes 已上调 17408→19456，原 3B 告警已消除） |
| P1-6 | T-19.1 | 实名 mock→wx 切换（依赖 T-7.3 资质） |
| P1-5 青少年限额 age 缺失 | T-7.3 | 随真实核身回填 age 一并处理 |

---

## 台账维护纪律

- **现行唯一**：`tech-debt-inventory-20261123.md`（本文件），头部计数就地刷新
- **历史归档**：`tech-debt-inventory-20261015.md`、`tech-debt-inventory-20261105.md`（口径已过时，勿作真值）
- **快照归档**：无（本文件即现行台账，不再另设快照）
- **真值优先级**：云端回读 > 现行台账 > CHANGELOG > 助手记忆
- **处置后**：更新现行台账状态 + 日期 + 证据，同步 CHANGELOG / REGISTRY / deploy-log
- **新增编号前**：grep 现行台账全文防复用（2026-11-17 曾复用 P3-37/38/39 致歧义）
