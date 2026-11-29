# 报名选单：耍伴被选定 → 强制弹窗 → 引导接单/四确认 实施方案

## 仓库调研结论

### 当前链路（已存在）
- 发布者在 `demand-detail` 选报名耍伴 → `onSelectApplicant` → 云函数 `demand-match.confirm_apply`。
- `confirm_apply`（[index.js L395-455](file:///c:/zhaoren/cloudfunctions/demand-match/index.js#L395-L455)）已做两件事：
  1. CAS 写 `demand.matched_openid / matched_confirm_at`；
  2. 给被选耍伴写一条 `system_notice`：`type='select_confirmed'`、`title='你被选中了'`、`action_key='jump_demand'`、`action_payload={demand_id}`、`read=false`。
- 后端 `notice_list`（[action_query.js L420](file:///c:/zhaoren/cloudfunctions/order-action/action_query.js#L420)）按 `to_openid` 全量返回通知（含 `select_confirmed`，其 `order_id` 为空）；`notice_read`（[L486](file:///c:/zhaoren/cloudfunctions/order-action/action_query.js#L486)）可按 `notice_id` 标已读。
- 耍伴端：`notice_list` 只在 `index/message/profile/notices` 页拉取展示为**文字列表/红点**，无任何页面会把它弹成窗。`notice_poll`（[L470](file:///c:/zhaoren/cloudfunctions/order-action/action_query.js#L470)）按 `order_id` 过滤，**拉不到** `select_confirmed`（order_id 为空），订单详情页轮询也感知不到。
- 耍伴被选中后，只有主动进「消息通知」点那条文字 → `jump_demand` → 跳 `demand-detail?id=`（[notices.js L178](file:///c:/zhaoren/miniprogram/pages-v2/pkg-low/notices/notices.js#L178)）→ 才看到「去接单」按钮（`demand.select_confirmed_me`，[demand-detail.wxml L94](file:///c:/zhaoren/miniprogram/pages-v2/demand-detail/demand-detail.wxml#L94)）→ 接单 → 建单 → 聊天页四确认。

### 缺口（本需求要补的）
耍伴停在任意页面时，被选定**完全无感知**，需求会卡住（代码注释已承认「此前确认后对方无感知, 需求会卡住」，目前只补了一条文字 notice，强度不够）。需在耍伴侧加**全局强制弹窗**。

## 设计要点（遵循经验 1529186）
- **云端 ack 驱动，不靠本地缓存**：弹窗是否显示 = 云端是否存在本人未读的 `select_confirmed` 通知；点「确定」必须回写云端 `notice_read` 标已读，跨设备一致、不重复弹。
- **强制交互**：复用与现有发布者侧「已有人接单」提示一致的 `wx.showModal`（`showCancel:false`，仅「确定」按钮，遮罩不可点关闭），全局可弹、不依赖具体页面。
- **最小增量**：不改动 `confirm_apply` 已写的通知，只新增一条「廉价轮询 + 弹窗」的消费链路；引导目标复用现有 `demand-detail?id=` 页面（其上已有「去接单」→ 四确认链路），不新做页面。

## 涉及文件与改动

### 后端（1 个云函数 + 测试）
1. `cloudfunctions/order-action/action_query.js`：新增 action `select_confirmed_poll`
   - 查询 `system_notice` where `to_openid=openid AND type='select_confirmed' AND read=false`，`orderBy created_at desc`，`limit 1`。
   - 返回 `{ ok:true, data:{ has:boolean, notice:{ id, title, body, demand_id } } }`（`demand_id` 取自 `action_payload.demand_id`）。
   - 不做订单/需求联表，保持廉价（供高频轮询）。
2. `cloudfunctions/order-action/action_query.js` 末尾 `module.exports` 导出新函数；`cloudfunctions/order-action/index.js` 路由分发 `case 'select_confirmed_poll'`。
3. 单测：`cloudfunctions/_shared/` 加一例（或扩展现有 entry 测试）：写入未读 `select_confirmed` 通知 → `select_confirmed_poll` 返回 has=true 且 demand_id 正确 → `notice_read` 标已读 → 再次 poll 返回 has=false。

### 前端（1 个新模块 + app.js 接线）
4. 新建 `miniprogram/utils/select-confirmed-alert.js`：
   - `start()`：若全局未在运行，`setInterval` 每 **20s** 调 `order-action.select_confirmed_poll`；命中未读通知且当前未在弹窗 → `wx.showModal({ title:'你被选定了', content: notice.body, showCancel:false, confirmText:'确定' })`。
   - 点确定：先 `callCloud('order-action',{action:'notice_read', notice_id})` 云端 ack → 关闭 → `wx.navigateTo({ url:'/pages-v2/demand-detail/demand-detail?id='+demand_id })`（复用现有引导链路，进入后可见「去接单」）。
   - 防抖：`getApp().globalData.__selectAlertShowing` 内存标记 + 云端 `read` 双保险，避免 ack 未完成前的轮询竞态重复弹；app 切后台（onHide）`stop()` 清定时器，回前台（onShow）`start()`。
5. `miniprogram/app.js`：`onShow` 调 `start()`，`onHide` 调 `stop()`（前台运行、后台暂停，控制用量）。

### 台账
6. `docs/CHANGELOG.md` / `docs/deploy-log.md` / `docs/FUNCTION-REGISTRY.md` 登记本次（order-action 新 action + 前端弹窗）。
7. `scripts/test-manifest.json`：`check-test-manifest.js --update` 登记新增测试用例。

## 实施步骤（依赖序）
1. 后端：`action_query.js` 加 `select_confirmed_poll` + 导出；`index.js` 加路由。
2. 单测：加用例 → `node scripts/check-test-manifest.js --update` → 跑该单测通过。
3. `verify:offline` 全量校验 EXIT=0、A/B 等价。
4. 前端：新建 `select-confirmed-alert.js`；`app.js` 接线 onShow/onHide。
5. 部署 `order-action` 云函数 → `tcb fn code download` 回读确认新 action 上云。
6. 真机验收（见下）。
7. 台账三文件 + commit/push（代码与 docs 分 commit，排除 `docs/老人居家…` 两个用户资产）。

## 依赖与注意事项
- `wx.showModal` 为全局 API，任意页面可弹；`showCancel:false` 时遮罩不可关闭，满足「不点确定不消失」。
- 轮询仅在前台运行；20s 间隔为新增云函数用量线，可接受（项目已有 order-detail/chat 15s 轮询先例）。若后续需降本，可拉长到 30s 或仅在耍伴身份时轮询。
- 不改 `confirm_apply` 现有通知写入与字段，向后兼容；已存在的未读 `select_confirmed` 老通知也会被新轮询捞起弹窗（预期行为）。
- 「引导四确认」不跳过耍伴接单同意：点确定后跳 demand-detail，由耍伴主动点「去接单」建单后才进入四确认（安全，不越权代确认）。

## 验证
- 后端单测：未读→has=true、已读→has=false。
- `verify:offline` EXIT=0，A/B 等价数不变。
- 真机：发布者在选单模式确认某报名耍伴 → 耍伴端停在任意页（如首页/消息页）≤20s 弹「你被选定了」→ 点确定 → 跳需求详情 → 可见「去接单」→ 接单 → 进入聊天四确认；点确定后不再重复弹；杀进程重进也不重复弹（云端已读）。
- 回归：fund 正常的取消同意、已有订单通知轮询不受影响。

## 风险
- **重复弹窗竞态**：20s 轮询在 ack 写库完成前可能再次命中 → 用 `globalData.__selectAlertShowing` 标记弹窗前置判断 + 云端 read 双保险处理。
- **用量增加**：全局前台轮询新增调用 → 限定前台运行 + 20s 间隔；必要时可调低频率。
- **耍伴未登录/游客**：`select_confirmed_poll` 以 `openid` 查询，游客无 openid 时返回 has=false，不弹（不影响）。
