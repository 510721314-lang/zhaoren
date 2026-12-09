# 技术债全量重审（2026-12-07）

## 目标

按用户 2026-12-07 指令，对 `docs/tech-debt-inventory-20261123.md` 内 5 项未闭合技术债（P3-1 / P3-14b / P3-38 / P3-45 / P3-46）做全量重审，逐项给出证据化结论，并执行可修项。

## 结论

| 项 | 重审结论 | 处置 |
|---|---|---|
| P3-1 | 全量扫描 200 处空 catch：A 类 0、B 类 5、C 类 190；原「B 剩余 9/10」清单已过时 | B 类 5 处补 `log.w`（3 文件/5 行）；基线刷新 200→195；剩余 5 处 B 记入台账「触碰时顺带修」 |
| P3-14b | take 链 `navigateTo` 已补 `fail: () => wx.showToast(...)`（bootstrap.js:405），无静默分支 | **关闭**（原零代码豁免不再需要） |
| P3-38 | `confirm-flow.js` 总 566 行 / 545 非空，与 2026-11-25 持平，距 700 行触发线 155 行 | **维持不拆**，转入已闭环（禁重开） |
| P3-45 | 下沉登记表 6 条落点与 3 个门禁脚本全部存在，门禁绿 | **复核有效**，转常驻机制并移入已闭环 |
| P3-46 | 无 iOS 设备；云端发送成功不等于 iOS 展示，无替代真机证据 | **环境阻塞**，保留挂账 |

重审后未闭合由 5 项降为 2 项：P3-1（分级维持，B 剩余 5 处）+ P3-46（环境阻塞）。

## 证据（命令与实测值）

- 空 catch 全量扫描：临时脚本遍历 `miniprogram/` + `cloudfunctions/` → `TOTAL=200 FILES=81`。
- 分类依据：逐条检查 200 处上下文；A 类 0（无资金/状态机/鉴权关键路径静默吞错）；B 类 5（提现锁 3、W11 红线事件 1、评价补偿 1）；其余 190 为存储/UI/审计日志内层守卫/heal 尽力而为/seed 脚本/vendor。
- 修复后刷新：`node scripts/check-silent-catch.js --write` → `SILENT-CATCH BASELINE WRITTEN: 195 处 / 80 文件`；`check-silent-catch` → `195 处 / 80 文件（基线 195，未新增）`。
- P3-38：`confirm-flow.js` → `total=566 nonEmpty=545`；18 个顶层函数。
- P3-45：`Test-Path` 全部 True（archive §37/§44/§46/§47 载体、`zhaoren-desktop-control` / `powershell-windows-traps` / `zhaoren-frequent-flows` / `miniprogram-automation-test`、3 个门禁脚本）。
- P3-46：`REGISTRY #171` 支付提醒链存在；当前无 iOS 设备（Android `adb devices` 亦为空）。
- 门禁：`npm run verify:offline` **EXIT=0**（SUMMARY 49/49；A/B 473 / 113 known；1303 例；TECH-DEBT-HEADER OK；TEST-MANIFEST 91/1303）。

## 改动与提交

- 代码：`cloudfunctions/payment-mock/index.js`（提现锁 3 处）、`cloudfunctions/im-send/index.js`（W11 红线事件）、`cloudfunctions/evaluation-submit/index.js`（补偿回写）补 `log.w`；`scripts/silent-catch-baseline.json` 200→195。
- 代码 commit：`d5d29db5`。
- 部署：DevTools CLI 串行部署 `im-send`（7 files/12.0KB）、`evaluation-submit`（8 files/13.7KB）、`payment-mock`（14 files/33.3KB）均 success；回读 Active / Nodejs16.13；timeout 20/8/10 未变。
- 台账：tech-debt 未闭合 5→2；REGISTRY #289；CHANGELOG；deploy-log 3 行。

## 未决项

1. **P3-1 剩余 5 处 B 类**：`custom-tab-bar/index.js:32`（gateOnboard 抛错时 fail-open）、`accept-config.js:534`（二次订阅失败静默）、`partner-action/action_public.js:23/32/44`（资料统计读取失败显示空）；均在触碰对应函数时顺带修。
2. **P3-46**：待 iOS 测试设备补验锁屏通知与点击路由。

## 续：2026-12-08 剩余 B 类收口

- 修复 5 处：`partner-action/action_public.js` 3 处（耍伴详情资料/订单统计/评价读取失败补 `log.w`）、`custom-tab-bar/index.js`（`gateOnboard` 异常 fail-closed，toast + return）、`accept-config.js`（二次订阅失败补 `console.warn`）。
- 基线：**190 处 / 78 文件**（`generated_at=2026-12-08`）。
- 部署：`partner-action` DevTools CLI success（17 files / 43.2KB）；回读 Active / Nodejs16.13 / timeout 8。
- 门禁：`verify:offline` **EXIT=0**（SUMMARY 49/49；A/B 473/113；1303；SILENT-CATCH 190）。
- 残余：前端 2 处需下一次体验版上传后生效；真机烟测待设备。
- 台账：P3-1 移入已闭环，未闭合仅 P3-46。

### 2026-12-08 模拟器烟测（未上传体验版，直接测本地代码）

- P0 页面冒烟：`npm run test:e2e` → **37/37 PASS, 0 FAIL**（含 `accept-config`、`partner-detail` 页面可打开）。
- 定向烟测（`%TEMP%\smoke-p31-targeted.js`）→ **4/4 PASS**：
  1. `partner-action detail` 返回 ok，含 partner/stats/evaluations（改动函数正常路径）；
  2. 首页自定义 tabBar 可获取（`hasTabBar=true`）；
  3. 发布守卫正常路径：`goPublish` 从 index → publish（无异常）；
  4. `accept-config` 页面可打开并取到 data。
- 边界：订阅授权原生弹窗、tabBar 守卫抛异常的 fail-closed 分支无法由 automator 驱动，标「真机必验 / 代码级」。
- 环境备注：首次 `npm run test:e2e` 因 `.env` 的 `WX_SERVICE_PORT=28023` 与本机实际 IDE 端口 33306 不一致，出现 `0/37` 且 exit 0 的假通过；以 `WX_SERVICE_PORT=33306` 复跑后真实通过。**2026-12-08 已修**：`devtools-launcher` 端口候选并入 33306；`smoke-pages` 启动失败/0 用例 exit 1；`run-all` 进程失败或无 SUMMARY 判败。验证：端口探测日志命中 33306；未就绪时 exit 1（假通过消除）；**2026-12-08 全量复跑 37/37 PASS**。冷启动问题已内置修复：launcher 在 `cli auto` 前先跑 `cli open`，并将端口等待放宽到 60s（冷启动实测可连接编译；单页 demand-detail 偶发瞬时超时，暖跑 37/37）。
- 上传：2026-12-08 体验版 **v1.6.40** 已上传（TOTAL 896.3KB / main 683.9KB；承载 `a4ec93ee`；上传前 `verify:offline` EXIT=0；待真机烟测订阅弹窗/守卫异常分支）。

### 2026-12-08 真机烟测（Android vivo V2241HA / v1.6.40）

- 版本前置：体验版启动页实测 **版本号 1.6.40 / 提交时间 2026-12-8 08:39:24 / 描述 v1.6.40 - P3-1 收口**，确认手机在跑新包（E-6.85）。
- 发布入口：首页中央「发布」→ **发布需求页正常打开**（PASS）。
- 耍伴详情：真实加载昵称/信用分/累计订单 18/已完成 3/技能/评价区（partner-action detail 改动正常路径 PASS）。
- 接单配置：我的→我是耍伴→接单配置 → **页面完整渲染**（接单开关/日常位置/考试/场景时薪/每周时段/保存配置，PASS）。
- 未覆盖：订阅授权原生弹窗未在本页出现（无订阅开关），仍按「真机必验」；tabBar 守卫抛异常的 fail-closed 分支仍为代码级。
- 设备：`adb devices` = `10AD8K175D001Z0`（V2241HA）；未改配置/未造数据/未触发资金或求助链路。

### 2026-12-08 A 组真机项执行（部分完成）

- **A1 #273 静默求助倒计时（部分通过）**：夹具 `TEST840710820A` 临时置 S3；A 用户端订单详情→安全报备→静默求助，1.5s 时截图显示 **9s**；HOME 3s 后回前台弹窗已显示「求助已发出」。回读 `safety_report` = active/type=sos/sub_type=silent/reporter=A，`platform_event` = **P0 safety_sos**（order=A/role=user）。结论：倒计时未冻结、后台期间继续并触发；**未捕获返回瞬间的剩余秒数**（返回时已触发），严格逐秒递减截图缺失。
- **A1 清理**：`safety_report` → cancelled，`order_main` A → S2/help_flag=false，补 P1 `safety_sos_cancelled`（DB 等价清理，UI 无触发后撤销入口）；已回读。
- **A2 #229 OCC 补测（接口级 PASS，2026-12-08 授权执行）**：夹具 `TEST840710820S`（S1），DevTools 模拟器身份 A（`peek_login` 实测 openid=A）。① 同项 `time` 并发两次：1 次成功 + 1 次 `idempotent=true`，`confirmed_count` 仍为 1，无双写；② 不同项 `location`/`content` 并发：1 次成功 + 1 次 `oa_conflict`（msg「确认信息刚被对方更新,请刷新后重试」），CAS 生效。夹具 R/S 均已 `is_deleted=true` 软删。手指级双击仍受手机前台抢占影响，未复测。
- **A3–A5（未开始）**：依赖稳定双端协同。
- **A6 订阅入口已定位（2026-12-08）**：我的→我是耍伴→接单配置，向下滚动至「抢单提醒」「催办提醒」（`accept-config.wxml#L189-L211`；`onSubToggle` 见 `accept-config.js#L497-L550`）。模拟器实测 `subMsgCfg.enabled=true`、`urgeSubMsgCfg.enabled=true`，两项当前均已授权；原生订阅弹窗需将开关关闭后再开启触发，automator 不能点原生弹窗，需真机确认。
- **A6 订阅开关链路（✅链路 PASS，2026-12-08）**：用户手指操作「抢单提醒」「催办提醒」多轮「关→开」。云端回读 `partner_profile.sub_msgs` 与 `audit_log`：11:32–11:33、12:09–12:10、12:14–12:15 三轮共 12 条 `partner_sub_authorize` 全部 result=ok，ON 分支 `authorized=true`；`onSubToggle` 中 ON 仅在 `requestSubscribeMessage` 返回 `accept` 时才写库（`accept-config.js#L522-L541`）。判读：开关→授权→云端落库链路成立；前两轮真机弹窗被微信侧「总是保持以上选择」静默抑制（该选择按 openid 存微信侧，本地关开关只清云端计数，清不掉）。
- **A6 原生弹窗补验（✅抢单模拟器 + 催办真机均 PASS，2026-12-08）**：① 抢单提醒：DevTools 模拟器 reLaunch `accept-config`（`grabEnabled=true`）后 `onSubToggle(demand_grab,true)` 出现微信订阅面板，人工点「允许」，`subAuthorized` false→true，云端 granted_count 1→2、`updated_at`=12:14:02；② 催办提醒：真机同一页面关→开（12:14:59 OFF → 12:15:16 ON，间隔 17s），**弹窗出现**并点「允许」，云端 `demand_urge` authorized=true、`updated_at`=12:15:16。结论：**A6 全面 PASS**——原生弹窗 UI、允许、accept→落库全链路在真机（催办）与模拟器（抢单）双环境验证通过。
- A6 环境备注：真机 adb 在 accept-config 页复现「滚动后点击失效」——页面顶部「接单开关」可点并弹 toast「有进行中订单,不可关闭接单」，但滚动到底部后开关/性别 chip 点击均无响应（返回与滚动正常）；叠加手机前台被股票/头条/通话反复抢占，故 A6 改由用户手指操作、以云端回读取证。

### 2026-12-08 A 组续测（A5/A3/A4，真机 v1.6.40）

- 账号与环境：主微信 u0=「测试20260912-1」（A，`oLDJ73Yz…`），分身微信 u999=「耍伴测试20260912-1」（B，`oLDJ73VEz…`）——**分身已绑定 B，双实例均可用**；两实例小程序任务独立，可通过桌面「微信 / Ⅱ·微信」图标切换（切换有几秒开屏动画）。
- 夹具：`TEST840710820T`（S5，user=A，`service_completed_at=now-20h`）、`TEST840710820U`（S3，partner=A，后置 milestone.current=3），均 `is_test=true`；测后待清理（含 `TEST840710820A` 的 `created_at` 临时置顶）。
- **A5 #250 评价倒计时（✅PASS）**：① 首次进评价页显示「评价窗口剩余：27时49分28秒」（按 `service_completed_at` 实算，非固定 47/48h）；② HOME 约 5 分钟后回前台重进显示 27时46分00秒；③ 连续重进 2 次为 27时43分43秒 / 27时43分14秒；④ 以手机 `date +%s` 配对核算，三次显示值与「完成时间+48h−当前时间」逐秒吻合（如 99,881s↔27:44:41）；⑤ 10 秒采样递减 11 秒（正常速率，无双倍）。代码佐证：`evaluate.js` `startCountdown` 先 `clearTimers` 再按 `service_completed_at` 重算，`onHide/onUnload` 清定时器。
- **A3 #242 完毕确认乐观态（✅核心 PASS）**：点「发起履约完毕确认」→ 确认弹窗 →「继续」→ 拍照/相册 action sheet 期间，按钮已变「✓ 提交中…」置灰、加时申请按钮消失（乐观态生效）；选图上传后 `order_main.service_finish_evidence` 单条（photos=3、stage=finish、site=四川岷山饭店），`order_status_log` finish_apply 仅 1 条，状态 S3→S3_6，页面显示「履约完毕确认中／等待需求方确认」。未覆盖：上传期间下拉刷新+切后台 10s 未在窗口内执行（上传过快），标「代码级」。
- **A4 #227 取消竞态（✅PASS / 接口级 + 真机主链路）**：① 真机主链路：A 发起取消（`cancel_request=pending`，仍 S2）→ A 撤回（`status=withdrawn`，回 S2）。② 冲突分支（接口级，用户批准方案 B）：`init-db force_set_env` 临时切 dev（写入 `dev_until`、P1 `platform_event` 审计），以 `mock_openid` 并发调 `cancel_withdraw`(A) 与 `cancel_reject`(B)——撤回成功回 S2，拒绝返回 `oa_cancel_no_pending`（「无进行中的取消申请」），订单仍 S2、未进 S10.5，目标分支命中；③ 正向分支：`cancel_request`(A) → `cancel_reject`(B) → S10.5（`cancel_request=rejected`、frozen=true、dispute=open），随后 DB 复位。④ 已切回 prod：读回 `env=prod / dev_until=0 / force_expire_at=null`。单机 UI 无法复现「B 持过期横幅点拒绝」——order-detail `onShow→fetchData` 必然刷新，故冲突断言以接口级为准。
- **A 组夹具收尾（2026-12-08）**：`TEST840710820T`/`TEST840710820U` 已软删（`is_deleted=true`）；`TEST840710820A` 复位为 S2 / `cancel_request=withdrawn` / `frozen=false` / 冷却 0（其 `created_at` 曾临时置顶用于列表定位，未回滚，属测试单不影响业务）；U 单的 3 张完成照片仍留云端存储（测试资源，未删除）。

### 2026-12-08 B 组批1 真机执行（B1/B2，✅PASS）

- 环境：手机主微信 u0 = A（测试20260912-1，具备 user 角色），体验版 v1.6.40；夹具为克隆测试单（`TEST840710820V/X/W`，`is_test=true`）。支付链路为「订单详情 goPay 弹窗 → 支付确认页 → 模拟支付 → 确认下单弹窗」。
- **B2 连点支付（✅PASS，两轮）**：① V 单顺序连点「确认支付」3 次（整段 5.6s）；② X 单在「确认下单」弹窗上 3 次并行 tap（`input tap ... & ... & wait`）。回读两单各 **1 条 `type='pay'` 流水**（`PAY20261208437bbff951e74a1f` / `PAY202612084019362b85d2d80d`，均 `PAY` 前缀）；`order_status_log` 各仅 1 条 `mock_pay`；订单各仅 S0→S2 一次。代码佐证：`pay.js#L120-L177` 入口 `paying` 重入锁 + `order.status!=='S0'` 守卫（非 S0 → toast「订单当前状态不可支付」）；支付后详情页 S2 已无「去支付」入口。未覆盖：退款 `REF` 前缀（本轮无退款单）；打赏 `TIP` 各单 1 条（T `TIP2026120889022b383cbf7faa` 2500 分、W `TIP202612087288c93577161156` 1200 分）。
- **B1 评价奖励流水（✅PASS，补齐「配置开启」分支）**：首轮 T 单评价成功但无流水，根因 `admin_config` 四项 `eval_reward_*` 全 0 → `grantEvalRewards` fail-closed 返回 `disabled`（配置关闭，非代码缺陷）。补验：临时设 `eval_reward_user_fen=eval_reward_partner_fen=100`（信用分 0）→ W 单 5 星评价 → 回读 **2 条 `type='eval_reward'`**：user A `REW179671013291925dc3742217ccff7`、partner B `REW17967101329194be572d0ddb85432`，各 100 分、`is_mock=true`；`evaluation` star=5；`order_main` S8 且 `eval_reward_at=1796710132919`；页面 toast「评价激励已发放」+「现金 ¥1.00」。判定 `pay_no` = `REW`+13 位毫秒+16 位 hex，符合 #123。
- **收尾**：`admin_config` 四项已恢复 0；V/X/W/T 四单按 `_id` 点名软删（`is_deleted=true`，复读确认）；`env` 回读仍 `prod`。后台财务页展示未登录复核（待人工），DB 侧流水已实证。

### 2026-12-08 退款三链路种子与实测（R1/R2/R3，✅PASS）

- 种子单（均 `is_test=true`、`fund.paid_fen=20000`、各 1 条 `mock_pay` PAY 流水）：R1 `TEST840710820R1`（S2 未冻结）、R2 `TEST840710820R2`（S10.5 争议 open）、R3 `TEST840710820R3`（S2 + 耍伴发起的 pending 取消申请）。
- **R1 自助全退（REF）✅**：DevTools 以 A 真实 OPENID 并行调 `payment-mock mock_refund` 两次 → 第 1 次成功 `REF20261208fe78a36374a3121b`（20000 分），第 2 次 `refund_status`「订单当前状态(S7)不可退款」；`pay_transaction` 仅 1 条 refund，`fund.refunded_fen=20000`，S2→S7 仅 1 条日志。
- **R2 后台裁决退款（REF）✅**：admin-web「纠纷处理」页对 R2 点「退款」（处置人=A，备注「测试」）→ 订单 S10.5→S7，`refund_no=REF20261208ac016cd84d08455e`（20000 分，`refund_source=dispute`），仅 1 条 refund 流水。浏览器自动化因 Edge 翻译扩展开启导致可访问性树/截图异常，未能独立完成金额与说明输入，结果以云端回读为准；随后以同一服务端入口（`admin-action dispute_handle`，A 真实 OPENID）连调 2 次均返回 `dispute_bad_transition`，确认无第二笔。
- **R3 取消协商退款（RF）✅**：真机 A 进 R3 详情 →「同意取消」→ 确认弹窗 → 页面显示「已退款 · T+1到账 · 退款 160 元原路返回」；回读 `pay_no=RFMXEBUHXZ881160`（16000 分，80% 档）、`cancel_request.status=agreed`、`confirmed_by=A`、S7、`fund.refunded_fen=16000`，仅 1 条 refund 流水。
- 备注：四条种子单（R1/R2/R3/R4）已按 `_id` 点名软删（2026-12-08 用户决定放弃后续测试），退款流水保留作对账记录。

### 2026-12-08 R2 后台链路 UI 复验（关闭 Edge 翻译后，✅PASS）

- 前置：按用户要求关闭 Edge 翻译（`edge://settings/languages` 的「让我选择翻译…」置 off，页面恢复正常中文）；新建争议种子单 `TEST840710820R4`（`bf06367ca82e95c3ad69ca0dad017c5f`，S10.5、用户=A、已付 20000 分）。
- 环境障碍：原 Edge 窗口持续报 `WGC content size changed during capture`，截图与 UIA 深树均不可读（与翻译无关，为窗口捕获异常）；改为独立空配置 Edge + CDP 驱动（`--remote-debugging-port=9222`，注入 `admin_web_key` 登录态），人机同源页面操作。
- 实测：纠纷处理页「处理中」→ 对 R4 点「退款」→ 弹窗标题「裁决退款」、金额默认 200.00、说明填「自动化测试：争议裁决退款（R4）」→「确认」→ 顶部提示 **「已退款 ¥200.00 并通知双方」**，R4 行移出处理中。
- 云端回读：`refund_no=REF202612089dc109e59a09fbaa`（20000 分，`refund_source=dispute`）、`admin_note` 与输入一致、`dispute_handled_by=A`、S10.5→S7 仅 1 条 `dispute_refund` 日志、`fund.refunded_fen=20000`；`pay_transaction` 仅 1 条 refund。
- 证据：`%TEMP%\r4-before.png`（列表）、`r4-dialog.png`（弹窗与说明）、`r4-after.png`（成功提示「已退款 ¥200.00 并通知双方」+ R4 行消失）。
- 收尾：测试用独立 Edge 配置已丢弃，已恢复正常 Edge 供使用；R4 已与 R1/R2/R3 一并按 `_id` 软删（S7 状态保留在库，仅对列表隐藏）。

### 2026-12-09 #273 A1 静默求助「返回瞬间逐秒」取证（✅PASS）

- 环境：vivo V2241HA / Android 16（1080×2400），手机端 u999 微信（B 耍伴账号），订单 `TEST840710820A`（`d40de48fa5b7b7cfb91c3aab90b52627`）临时置 S3。
- 方法：用户手动进入安全报备页 → 点「静默求助」→ 立即 Home 切后台 → 数秒后切回；宿主机 `adb shell screencap` 每 350ms 连拍 60 帧（`.tmp` 脚本 `zqbyfputxh`，exit 0）。
- 结果：捕获逐秒递减 **7s（f_15）→ 6s（f_16）→ 5s（f_18）→ 3s（f_20）**，倒计时归零后自动弹出「求助已发出」并出现红色「已发出」环（f_30）。证据图：`docs/verification/a1-silent-sos-20261209/silent-7s.png` 等 5 张。
- 云端回读：`platform_event` 新增 1 条 `P0/safety_sos`（`d5dc6f816b18c103001018a405a835a3`，`sub_type=silent`、`role=partner`、openid=B）；`safety_report` 新增 1 条 `type=sos/sub_type=silent/status=active`（`d5dc6f816b18c1030010189f307a6083`）；订单 S3→S3.5、`help_flag=true`、`interrupted_at` 写入。
- 撤销与复位：业务接口 `safety-report resolve` 返回 `sr_resolve_not_reporter`（发起人为 B，DevTools 持 A 身份），改按测试清理：订单复位 S3 / `help_flag=false` / 清 `interrupted_*`；本轮 P0 事件与 safety_report 各按 `_id` 点名软删（`is_deleted=true`），回读 `ACTIVE_LEFT=[]`。
- 附带缺陷修正：原校验写法 `dumpsys window | grep -q AppBrand` 实测会匹配后台残留窗口（前台为证券直播仍判通过），已改为 `dumpsys window | grep mCurrentFocus | grep -q 'com.tencent.mm.*AppBrand'`，同步写入 `project-rules-core.md` §5 与 `zhaoren-realdevice-adb-test` §0。

### 2026-12-09 P3-26 单号 UTC 前缀真机抽样（✅PASS）

- 手机真机「我的订单 → 我接的单 → 已完成」列表直接展示真实单号，抽样 3 条：`20261205215845009775`（发布 12-05 21:24）、`20261125043330139030`（发布 11-25 18:07）、`20261101335070180519`（发布 11-01 21:01），前 8 位与北京时间日期逐条一致。
- 证据：`docs/verification/p3-26-order-no-20261209.png`。

### 2026-12-09 admin-web 财务页断网错误态（⚠️ 现状验证，登记 P3-52）

- 通道：vite dev server 在本机 OOM（JS heap out of memory，exit 134），改用 Node 静态服务托管 `admin-web-frontend/dist`（`127.0.0.1:5173`）+ 独立 Edge 配置 CDP（注入 `admin_web_key`），`Network.emulateNetworkConditions offline=true` 模拟断网。
- 在线基线：概览统计卡与日趋势正常（GMV ¥7,538.80 / 支付 28 / 退款 6 / 耍伴分账 ¥1,737.00）。
- 断网实测：① 概览点「刷新」→ 整块内容清空，**无内联空态/错误态/重试按钮**；② 交易流水点「搜索」→ 顶部 toast **「Network Error」**（英文，取自 axios `e.message`），旧列表数据保留且无失效标注。
- 结论：功能可感知失败但有体验缺陷，登记 **P3-52**（见 tech-debt）；本轮只验证不改码。

### 2026-12-09 E-6.66 盲区探针落地（✅ 已实现）

- 盲区：`check-tech-debt-header.js` 在 verify 链内，只能校验 4 项计数，**无法自证台账声明的「verify:offline EXIT=0」为真**（11-26 曾出现 9 个 `__baseline_tmp_*` 残留致全链红、台账仍写 EXIT=0）。
- 实现（采用 E-6.66 原文的「链外独立探针」对策）：新增 `scripts/verify-attest.js`——`--write` 由 `verify:offline` 链尾调用，写 `.verify-offline-status.json`（`exitCode/at/head`，gitignored）；默认模式为链外校验，要求 `exitCode=0` + `head===当前 HEAD` + `at` 在 24h 内，任一不满足即 FAIL。新增 `npm run verify:attest` 独立命令（不进任何门禁链，符合"门禁无法自证"的约束；脚本名不用 `check-*` 前缀以免被 `check-gate-mounts` 管辖）。
- 单测：`scripts/verify-attest.test.js` 5 例（写入后 PASS / exitCode≠0 / HEAD 不一致 / 超 24h / 文件缺失），全部以子进程退出码判胜负；用例 1305→1310 并登记 `test-manifest.json`。
- 实测：`npm run verify:offline` EXIT=0 且链尾输出 `ATTEST WRITE: exitCode=0 head=8e61faea`；`npm run verify:attest` 输出 `ATTEST OK`。未来若有人只在台账写 EXIT=0 而未真跑，`verify:attest` 会因凭证缺失/HEAD 不符/过期而 FAIL。

## 下次入口

- 若继续清 P3-1 剩余 5 处：按「单文件小改 + verify」逐批处理；`custom-tab-bar` 属 UI 门禁，改动需模拟器 + 真机双验。
- iOS 设备可用时优先做 P3-46，台本见 REGISTRY #171；P3-1 已于 2026-12-08 收口，后续新空 catch 由增量门守护。
- P3-52（财务页断网错误态）：如需修复，`Finance.vue` 概览区补 `<el-empty>`/`el-result` + 重试按钮，toast 文案改中文（如「网络异常，请稍后重试」），改后需人工浏览器复验。

## 2026-12-09 · H-T-7.3 真机三项回归

- 目标：验证 #242 完毕确认乐观态、#250 评价倒计时、#227 取消拒绝竞态。
- 结论：#242 ✅；#250 ①✅（真实倒计时 27时32分46秒→27时26分21秒），②③未测；#227 超时分支✅（14:35:06 自动转 S10.5），拒绝竞态未测。
- 证据：截图 4 张（提交中禁用态、等待确认操作区、评价页倒计时两帧）+ DB 回读（K1 status=S3_6、finish_apply 流水 1 条；K3 S10.5）。
- 阻塞：单台设备（vivo 双开切换打断并发时序）；体验版 `am start` 冷启动丢页面栈；银河证券/今日头条直播反复抢前台（均被原子校验拦截）。
- 夹具：K1/K2/K3 按 `_id` 软删，system_notice 4 条、order_status_log 3 条已清。
- 沉淀：造数必须显式字符串 `_id`；评价页滑动起点避开提交按钮；`am start` ≠ 保栈恢复。
- 下次入口：需第二台 Android 设备补 #227 拒绝竞态与 #250 onShow；否则先做 P3-52。
