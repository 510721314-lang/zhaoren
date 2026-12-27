# P3-73 · 客户端实时化设计稿（db.watch 长连接 + 轮询兜底混合方案）

> 状态：**已批准 + 阶段0 POC 完成（2026-12-20）**——watch 机制本身正常（建立 0.8s / init 快照 / self-add add 事件秒级推送 / close 干净）；**唯一阻塞=集合权限「仅创建者可读写」**：他人写入对客户端 watch 与 get 均不可见（IM 场景=对方写入），解锁须改集合权限（core §3 高危，待用户单独请示批准）后方可进入阶段1；探针留存 tests/e2e/poc-watch-probe2.js / poc-watch-probe3.js 可复跑；详见 CHANGELOG 2026-12-20 test(poc) 行与 tech-debt P3-73。
> 来源：H-U-3 AI 专项（HANDOFF-20261220 §7）；关联 tech-debt **P3-73**、REGISTRY **#328(轮询档位, L336)**（2026-12-27 编号订正：原写 #317，撞号后轮询档位改为 #328，见 HANDOFF-20261227 §2）
> 官方能力依据：微信开放文档《实时数据推送》 developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloud/guide/database/realtime.md（2026-12-20 抓取）
> 计费口径声明：文档不承诺计费免计，**一切计费结论以控制台用量 POC 实测为准**（H-C-3.5 真值优先级）。

## 1. 背景与触发线

- 5 处客户端轮询（chat / order-poll / demand-detail / notices / kefu）调用量随活跃时长线性增长；2026-12-20 折中案后聊天已达 5s 准实时档。
- 水位实测 **≈45.5 万/月**，触发线 **45 万/月（75%）已实质达成**（P3-73 台账）；聊天 5s 档模型上限 ≈70 万/月（30 日活 × 20 分钟）。
- 目标：秒级到达体验 + 月用量降至 **<15 万**；轮询链完整保留作兜底（零体验悬崖）。

## 2. 测量事实（2026-12-20 代码实测）

| 轮询点 | 位置 | 当前档（v1.6.73 兜底） | 配置键 |
|---|---|---|---|
| 聊天消息 tick | [chat.js:414](file:///c:/zhaoren/miniprogram/pages-v2/chat/chat.js#L414) | 5s；敏感态通知 10s（取模 2）/非敏感 120s（取模 24）[chat.js:432-433](file:///c:/zhaoren/miniprogram/pages-v2/chat/chat.js#L432-L433) | `poll_chat` |
| 订单详情通知 | [order-poll.js:132](file:///c:/zhaoren/miniprogram/utils/order-poll.js#L132) | 10s | `poll_order_detail` |
| 需求详情接单感知 | [demand-detail.js:166](file:///c:/zhaoren/miniprogram/pages-v2/demand-detail/demand-detail.js#L166) | 10s | `poll_demand_detail` |
| 消息中心 | [notices.js:61](file:///c:/zhaoren/miniprogram/pages-v2/pkg-low/notices/notices.js#L61) | 10s | `poll_notices` |
| 客服会话 | [kefu.js:80](file:///c:/zhaoren/miniprogram/pages-v2/pkg-low/kefu/kefu.js#L80) | 20s | `poll_kefu` |

兜底块 [config/index.js:152](file:///c:/zhaoren/miniprogram/config/index.js#L152)；附近陪伴 60s（[index.js:253](file:///c:/zhaoren/miniprogram/pages-v2/index/index.js#L253) / [workbench.js:350](file:///c:/zhaoren/miniprogram/pages-v2/workbench/workbench.js#L350)，**不在 5 处名单，保留不动**）。

## 3. db.watch 能力边界（官方文档口径）

| 项 | 结论 | 对本项目影响 |
|---|---|---|
| 基础库 | watch 需 2.8.1+；orderBy/limit 需 2.9.2+ | 项目 libVersion 3.4.10 ✓ |
| 查询语句 | 支持 where / orderBy / limit；**不支持 field 投影**；limit ≤ 200；orderBy ≤ 5 字段 | 监听必须 where 收窄 |
| 记录上限 | 单次监听 ≤ 5000 条，超出**抛错并终止监听** | im_message 按 order_id where 不超；system_notice 须 per-openid + limit |
| init 快照 | 首次 onChange 返回**全量**满足条件记录（无 20 条默认限制） | 必须 orderBy + limit（≤200）防首拉爆炸 |
| 权限 | **集合读权限对 watch 同样生效**：仅创建者可读 → 收不到他人写入 | 本项目集合权限为控制台手工配置、代码未声明 → **POC 探针 #1 必测（go/no-go 门禁）** |
| 断连 | 网络切换 SDK 自动重连（偶发 1-2s 延迟）；不可恢复错误经 onError **终止监听** | 业务侧必须实现 onError → 重建/回退轮询 |
| 节流 | 高频写入（每秒几十次）推送会合并 | IM 单会话低频，无碍 |
| 连接数 | 环境级最大连接数限制（控制台「环境配置→配额」可查） | POC 探针 #5 查实测值 |
| close | `watcher.close()` 主动关闭 | onUnload/ onHide 生命周期管理 |

## 4. 方案对比

| 维度 | A 纯降档 | B 纯 watch | **C 混合（推荐）** |
|---|---|---|---|
| 调用量 | 降 50-70%，仍线性增长 | 降 80%+ | 降 80%+（兜底仅低频） |
| 体验 | 回退 15-30s（12-20 已证用户对延迟敏感，曾批准 60 万预算换准实时） | 秒级（1-2s） | watch 生效时秒级 |
| 风险 | 低但治标 | 集中于权限/连接数/后台行为 | 风险分散，逐点灰度 |
| 回滚 | 改配置键即回 | 需开关 | **CONFIG 开关 + onError 自动回退轮询链** |

## 5. 推荐方案 C：watch 主通道 + 轮询兜底

### 5.1 映射表

| 轮询点 | watch 监听 | 取代效果 |
|---|---|---|
| chat 消息 | watch `im_message` where `order_id` + orderBy `created_at` desc + limit 50 | 5s tick 整体消失，消息秒级 |
| chat 四确认/状态/敏感态横幅 | watch `order_main` 单文档（where `_id`=orderId） | 敏感态 10s 取模消失；S1 倒计时由 watch update 事件驱动重算 |
| order-poll | watch `order_main` 单文档 | 10s 消失，履约通知秒级 |
| demand-detail | watch `demand_main` 单文档（owner 接单感知） | 10s 消失 |
| notices | watch `system_notice` where `to_openid`=me + orderBy desc + limit 20 | 10s 消失 |
| kefu | watch 会话消息（同 chat 映射，会话维度 where） | 20s 消失 |

### 5.2 兜底链（零体验悬崖）

1. watch 建立失败或 onError → 自动启动现有 setInterval 轮询链（**轮询代码完整保留**）。
2. 兜底档位 = 新增配置键（如 `watch_fallback_poll_sec`，默认 60s），复用 poll_* 后台可配模式（P3-58 / #328 先例）。
3. 总开关 `watch_enabled`（admin_config，默认 0）：关闭时行为与现状完全一致（纯轮询），**默认零变化**。
4. 生效口径：客户端重启生效（H-X-3.4，勿宣称热更新）。

### 5.3 生命周期管理

- onUnload / onHide（页面隐藏）→ `watcher.close()`；onShow → 重建 watch + 立即补拉一次（沿用 chat.js:105-110 现有「回前台立即补拉」口径）。
- 小程序切后台/锁屏由 watch 推送不可达（进程挂起）→ 回前台补拉覆盖；真机行为 POC 探针 #3 实测。

## 6. 分阶段（顺序，不含时间估计）

- **阶段0 POC（零代码改动）**：开发者工具模拟器 Console 执行 watch 代码片段（H-X-4.1 AppService evaluate 通道；不注册页面、不动 app.json）：
  1. **权限探针（go/no-go）**：模拟器登录态 watch `im_message` where 指定测试单；写入侧用 tcb `db nosql` 插入一条他人身份的测试消息（夹具前缀 + 测试单），验证 watch 能否收到「他人写入」——成败决定立项与否；
  2. init 快照量与首拉流量实测（limit 50 下的 docs 数与耗时）；
  3. 后台/锁屏/杀进程行为（模拟器可验部分；真机项标必验）；
  4. 计费：控制台用量对比（watch 期 vs 轮询期同场景，云函数调用与 DB 读双口径）；
  5. 连接数配额实测（控制台「环境配置→配额」）。
  - 测试数据纪律：夹具前缀 + 测试单（H-C-4.7 造单），测完 §43 四件套 `_id` 点名软删（H-X-3.2）。
- **阶段1**：chat 单点落地（含 onError 回退 + `watch_enabled` 开关）→ 真机验证。
- **阶段2**：其余 4 点推广 → 真机验证。
- **阶段3**：兜底轮询降档（10s/20s → 60s/120s 档）+ 水位复测 + 台账闭环（REGISTRY / CHANGELOG / tech-debt P3-73 更新）。

### 权限探针失败的分叉预案（届时单独请示，不在本稿授权范围）

- 若「仅创建者可读写」挡住 watch：可选①改集合读权限为「所有用户可读」（隐私风险：客户端可直读任意 im_message，须评估字段敏感性）；可选②自定义安全规则 `auth.openid in resource.participants`（精准但须验证微信云开发小程序端支持度）。两条路径均命中 core §3 高危（数据库集合权限），必须先说后做单独请示。

## 7. 风险与影响面（对照 FUNCTION-REGISTRY）

1. **@VERIFIED 冲突**：[chat.js:431](file:///c:/zhaoren/miniprogram/pages-v2/chat/chat.js#L431) 存在 @VERIFIED 标记且与 startPolling 改动区邻近——按 H-C-3.2 届时需书面批准 + 向后兼容方案（轮询链完整保留，watch 仅作前置加速层，旧配置键全部继续有效）。
2. **集合权限改动**（若探针失败走分叉）属 core §3 高危，单独请示。
3. 涉及聊天/通知能力链路 → 全部真机必验（H-C-3.8 / H-X-6.6：模拟器绿不替代真机栏）。
4. 回归影响面：REGISTRY **#8** 订单详情 / **#20** 客服 / **#22** 通知 / **#6** 需求详情 / **#31** order-timer（不涉及，仅客户端）/ S1 倒计时 / 横幅震动 / 角标乐观同步（H-E-6.16）/ SWR 缓存（#38 不涉及）。

## 8. 验收判据

| 判据 | 口径 |
|---|---|
| 到达时延 | watch 生效时 A 发 B 收 P95 ≤ 2s；网络切换容忍 1-2s（SDK 口径） |
| 兜底接管 | 杀 watch / onError 后轮询自动接管，消息不丢，延迟回兜底档 |
| 用量 | 阶段3 后月用量模型 < 15 万（自 45.5 万水位）；**以控制台实测为准** |
| 计费 | POC 探针 #4 实测双口径（云函数调用 / DB 读），禁凭文档断言 |
| 开关回滚 | `watch_enabled=0` 重启后行为与 v1.6.73 现状完全一致 |

## 9. 回归清单（阶段1-3 逐阶段执行，真机栏必验）

| 序 | 需回归功能 | 验证步骤 | 预期 | 谁验 |
|---|---|---|---|---|
| 1 | 聊天双向消息（#21/#8） | A 发 → B 停留聊天页 | watch 生效秒级收到；关开关回 5s 轮询 | 你·真机 |
| 2 | 四确认 8 位推进 | 双方各确认 4 项 | 每步 ≤2s 上屏（原敏感态 10s） | 你·真机 |
| 3 | S1 倒计时 | S1 单停留聊天页 | 倒计时随 watch update 重算，5s 粒度不劣化 | 你·真机 |
| 4 | 敏感态横幅+震动 | 对方改一项 | ≤2s 横幅（原 10s），不刷屏 | 你·真机 |
| 5 | 订单详情通知（#22） | 履约/取消/加时事件 | 秒级；点击路由不变 | 你·真机 |
| 6 | 需求详情接单感知 | 耍伴接单 → 发布者停留详情 | 秒级跳转/横幅 | 你·真机 |
| 7 | 消息中心（#22） | 云端写 system_notice | 秒级出现+未读徽标乐观同步（H-E-6.16） | 你·真机 |
| 8 | 客服会话（#20） | 双向消息 | 秒级；唯一占位逻辑不变 | 你·真机 |
| 9 | 兜底回退 | 手动触发 onError（断网恢复边界） | 轮询自动接管，无消息丢失窗口 | 你·真机 |
| 10 | 开关回滚 | 后台 `watch_enabled=0` → 重启 | 与 v1.6.73 行为一致 | 你 |
| 11 | 页面退出清理 | 进出聊天页多次 | 无 watcher 泄漏（close 生效）；Console 无报错 | AI·模拟器 |
| 12 | 模拟器自证 | CONFIG 下发/映射/缓存链（H-X-4.1） | 三链全绿 | AI·模拟器 |

## 10. 开放问题

1. 集合权限现状不可静态确认（代码无 ACL 声明）→ 阶段0 探针 #1 定论。
2. system_notice 量级与 to_openid 索引支撑（watch where 是否命中索引）→ 阶段0 一并核实（`tcb fn detail` / 索引台账 [init-db/index.js](file:///c:/zhaoren/cloudfunctions/init-db/index.js)）。
3. watch 推送对 im_message 大字段（图片消息）的传输量 → 阶段1 实测。

## 11. 阶段3 立项（2026-12-27 用户批准）

> 批准范围：①阶段3 立项，按 3a→3f 分批推进、每批可单独叫停；②**信号式为主**（order_main / system_notice / demand 不直读整文档，watch 只当触发器，数据仍走既有云函数）；③三条集合读规则**原则批准**——控制台实际改动仍由用户在 mp/云开发控制台执行并截图回读，**AI 不代改**（core §3 高危）。

### 11.1 范围（5 件）

1. `order_main` 接入 → 订单详情通知（现 10s）+ 聊天页订单状态/四确认/敏感态（现 10s~120s）；
2. `system_notice` 接入 → 消息中心列表（现 10s）+ 未读徽标；
3. `demand` 接入 → 需求详情发布者「被接单」感知（现 10s）；
4. `kefu`（`im_message` 会话维度）接入 → 客服会话（现 20s），复用聊天已验证模式；
5. 兜底轮询降档（watch 生效时 `poll_*` 走 60s 档）+ 控制台水位复测 + 台账闭环（REGISTRY / CHANGELOG / tech-debt P3-73）。

### 11.2 接入模式（两类）

| 轮询点 | 集合 | 模式 | watch 事件后动作 |
|---|---|---|---|
| 聊天消息（阶段2 已完成） | `im_message` | 数据式 | 直接渲染（字段集小，已验证） |
| 客服会话 | `im_message` | 数据式（复用聊天实现） | 直接渲染 |
| 订单详情 / 聊天页订单状态 | `order_main` | **信号式** | 300ms 防抖 → 既有 `fetchData` / `pollOrderChat` |
| 消息中心 | `system_notice` | **信号式** | 既有 `pollNoticeOnce()`（保留分页/首条重置/未读乐观同步） |
| 需求接单感知 | `demand` | **信号式** | 既有 `__pollOwnerLight()`（保留 90s 停轮询与 `once:owner_prompt` 幂等锚） |

**信号式理由**：watch 无字段投影 → 直读 `order_main` 会下发 `fund`/`pending_extend`/`pending_change`/`service_address`/审计位等内部字段；详情页展示依赖服务端派生字段（`contact_display`/`partner_contact` 掩码、`nextStep`），直读拿不到。信号式同时避开隐私面与派生逻辑重写。

### 11.3 集合读规则草案（用户控制台执行；字段实证在仓库）

| 集合 | 规则 | 字段实证 |
|---|---|---|
| `order_main` | `doc.user_openid == auth.openid \|\| doc.partner_openid == auth.openid` | `order-create/action_take.js` L416-417 |
| `system_notice` | `doc.to_openid == auth.openid` | `action_take.js` L592/L603 |
| `demand` | `doc.creator_openid == auth.openid` | `demand-publish/action_publish.js` L374 |
| `im_message` | `doc.p0 == auth.openid \|\| doc.p1 == auth.openid`（**已配**） | 2026-12-22 控制台截图确认 |

> 改完在控制台用只读探针验证：本人 get 可见 / 非参与者 get 返回空或 Permission denied；服务端（云函数）不受规则影响。

**执行记录（2026-12-27，用户在本轮消息中明确授权 AI 在控制台执行；原规则已在此登记以便回滚）**：

| 集合 | 变更前 | 变更后（现网） |
|---|---|---|
| `order_main` | `{"read":"doc._openid == auth.uid","write":"doc._openid == auth.uid"}` | `{"read":"doc.user_openid == auth.openid \|\| doc.partner_openid == auth.openid","write":false}` |
| `system_notice` | 同上默认（`doc._openid == auth.uid` 读写） | `{"read":"doc.to_openid == auth.openid","write":false}` |
| `demand` | 无自定义规则（基础权限 PRIVATE） | `{"read":"doc.creator_openid == auth.openid","write":false}` |

- 平台提示：**安全规则修改完成后 2 分钟生效**（2026-12-27 控制台原文）。
- 回滚方式：各集合「权限设置 → 切换到基础权限设置」改回「仅创建者可读写[PRIVATE]」，或把上表「变更前」原文粘回安全规则编辑器保存。
- 影响面：三集合此前客户端零直读（`grep wx.cloud.database()` 全仓仅 `chat.js` 一处，只读 `im_message`），故规则切换不影响现状功能；`write:false` 与之等价（原先无 `_openid` 字段亦等价拒绝）。
- 实测校验（客户端可见性）安排在 3b~3d 真机：本人可见 / 非参与者被拒，逐项留痕。

### 11.4 开关与兜底

- 新增 4 个点级键（`int 0/1`，默认 0，后台「调用与轮询」组）：`watch_order_enabled` / `watch_notices_enabled` / `watch_demand_enabled` / `watch_kefu_enabled`；`watch_enabled` 保留为聊天总闸；`watch_fallback_poll_sec`（默认 60）复用。
- watch 生效时 `poll_*` 取 `max(poll_*, watch_fallback_poll_sec)`；watch 异常自动回退原点位档。
- **倒计时解耦**：聊天页 S1 倒计时改用独立 1s 本地定时器（纯本地零调用），不再依赖轮询 tick 重算。
- 生命周期：`onHide`/`onUnload` → `watcher.close()`；`onShow` → 重建 + 立即补拉一次；单页最多 1 个 watcher。

### 11.5 批次与 go/no-go

| 批次 | 内容 | 前置 | 验收 |
|---|---|---|---|
| **3a 计费与基线** | 控制台用量基线 → 开 `watch_enabled=1`（聊天）24h → watch 期 vs 轮询期双口径对比 | 用户批准灰度 | **计费高于节省即叫停**（go/no-go） |
| 3b 订单信号式 | `order_main` 规则 + `watch_order_enabled` + order-poll/chat 接入 | 用户改规则并截图 | 状态/四确认/敏感态 ≤2s；弹窗不重复；关开关回 10s |
| 3c 消息中心信号式 | `system_notice` 规则 + `watch_notices_enabled` | 同上 | 新通知 ≤2s 上榜；未读徽标不反弹 |
| 3d 需求接单信号式 | `demand` 规则 + `watch_demand_enabled` | 同上 | 接单 ≤2s 弹「已有人接单」 |
| 3e 客服数据式 | 复用 `im_message` 规则 + `watch_kefu_enabled` | 无 | 双向秒级；滚动不被拉回 |
| 3f 降档 + 复测 + 台账 | 降档逻辑 + 控制台水位复测 + P3-73 闭环 | 3b~3e 全绿 | 月用量模型 <15 万；回归清单 12 项全过 |

### 11.6 红线（阶段3 专用）

1. 三条集合规则由用户在控制台执行并截图回读，AI 不代改；每改一条先在只读探针验「本人可见 / 他人被拒」。
2. 涉及 4 个 @VERIFIED 文件（`order-poll.js` / `notices.js` / `kefu.js` / `demand-detail.js`）：仅追加 watch 启动/关闭与触发调用，业务函数体零改；按 H-C-3.2 已获批准豁免，提交时注明。
3. 灰度默认 0，验毕回改 0 并三段留痕；改配置「重启生效」，禁称热更新。
4. 真机必验项：断网恢复、切后台回前台、modal 占用、iOS 与 Android 各一遍。
5. 计费结论只认控制台实测，禁以官方文档断言免计。

### 11.7 3a 计费估算（解析口径，2026-12-27 用户拍板「放弃实测，改按解析口径估算」）

> 前置事实：①2026-12-27 17:25 CST 已开 `watch_enabled=1`（三段留痕见 HANDOFF H-Z-1.11）；②控制台基线取到云函数侧（调用次数 Avg **11.3 次/5min**、运行时间 Avg **1071.57 ms**、错误/超时/内存超限 **全 0**），但**「套餐用量」页白屏、DB 读次数分项未取到**；③本环境**无真实用户聊天流量**，24h 自然观察产不出差异 → 经用户拍板放弃实测，按代码既有「用量账」解析估算。**本估算非实测值，不得当台账真值引用。**

**模型来源（代码自带用量账，[chat.js](file:///c:/zhaoren/miniprogram/pages-v2/chat/chat.js#L419-L422)）**：

| 轮询点 | 现状（`watch_enabled=0`） | watch 生效后（`=1`，兜底 60s） |
|---|---|---|
| 消息 `im-conv messages` | 1 次 / **5s** = **720 次/时** | 兜底 1 次 / 60s = **60 次/时**（推送由 watch 承担） |
| 四确认 + 通知 `order-action chat_poll`（敏感态 S0/S1/S2/S2_5/S2_6/S3_6） | 1 次 / 10s = **360 次/时** | **不变 360 次/时**（阶段3 尚未改此点） |
| 同上（非敏感态） | 1 次 / 120s = **30 次/时** | **不变 30 次/时** |
| **单会话合计** | **1,080 次/时**（敏感）/ **750 次/时**（非敏感） | **420 次/时** / **90 次/时** |
| **降幅** | — | **−61%** / **−88%** |

**月水位推算（沿用原口径比例缩放）**：原「敏感态 ≈45.5 万/月（76%）」按同一活跃度假设换算 → **≈17.7 万/月（−61%）**；非敏感为主场景 ≈ **5.5 万/月**。即 watch 对聊天点是**净收益**，方向与阶段2 设计一致。

**DB 读侧（结构性判断，不做数字断言）**：
- 轮询：每次 `messages` 走 `after_ts` 增量（命中 0~2 条）+ `chat_poll` 每次至少 2~3 次集合查询 → 读次数与调用次数同阶（**≥1:1**）。
- watch：**init 快照一次性 ≤50 文档** + 每次**变更推送**（新消息 1~2 条）+ 兜底 60s 查询；空闲会话读次数趋近 0。
- **反超条件（保守边界）**：只有当单会话**持续 > 12 条/分钟新消息**（720 条/时）时，watch 推送次数才追平轮询调用次数——业务上不成立。

**结论与残留风险**：3a 判 **go（解析口径）**，但须带三条限制——① 本结论未含 watch 连接数/推送的**具体计费单价**与并发连接上限，接真实用户前须以控制台「套餐用量」实测复核（该页白屏待修/换浏览器复取）；② `watch_fallback_poll_sec` 若被配成 <60 会削弱收益；③ 阶段3 3b~3e 的 `order_main`/`system_notice`/`demand` 为**信号式**（watch 仅触发器、数据仍走云函数），其调用量下降幅度取决于各点位轮询档（10s/10s/10s/20s），收益小于聊天点，需逐批单独复算。

