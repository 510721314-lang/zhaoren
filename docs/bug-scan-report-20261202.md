# 找人帮忙 · 全量 BUG 扫描报告（小程序端 + 云函数与后台）

**扫描日期：** 2026-12-02（Asia/Shanghai）
**扫描对象：**
- **第一部分 小程序端：** `c:\zhaoren\miniprogram`（主包 + `pages-v2/pkg-low` 等全部分包、组件、utils、config、custom-tab-bar）
- **第二部分 云函数与后台：** `cloudfunctions/`（全部业务云函数 + `_shared` 规范源）、`admin-web-frontend/`、`cloudfunctions/admin-web/` HTTP 网关
**代码基线：** HEAD `10a7d7a3`；扫描时工作区对 `miniprogram/` 无改动
**扫描方式：** 两位独立审计代理并行只读扫描（小程序线：交易/订单/发布/聊天主链 + 用户中心/分包/组件/基础 utils；云函数与后台线：状态机/权限/金额/并发/幂等/校验/错误/审计 + 后台网关与前后端契约）+ 主控对高优条目二次复核
**边界：** 纯静态代码核对。未运行微信开发者工具编译、未做真机验证、未回读云端接口真实返回；涉及服务端返回结构的条目标注「待确认」。第二部分另附 `verify:offline` 基线实测回执。

---

## 目录

- **第一部分：小程序端**
  - [一、结论](#一结论)｜[二、扫描覆盖](#二扫描覆盖)｜[三、P2 问题明细](#三p2-问题明细)｜[四、P3 问题明细](#四p3-问题明细)｜[五、建议修复顺序](#五建议修复顺序)｜[六、待确认与验证边界](#六待确认与验证边界)｜[七、条目索引](#七条目索引)
- **第二部分：云函数与后台**
  - [一、结论摘要](#第二部分一结论摘要)｜[二、严重度定义](#第二部分二严重度定义)｜[三、P0 严重](#第二部分三p0-严重)｜[四、P1 高](#第二部分四p1-高)｜[五、P2 中](#第二部分五p2-中)｜[六、P3 低](#第二部分六p3-低)｜[七、已核查未发现问题](#第二部分七已核查未发现问题)｜[八、覆盖边界与未验证项](#第二部分八覆盖边界与未验证项)｜[九、建议修复顺序与条目索引](#第二部分九建议修复顺序与条目索引)｜[十、基线门禁附注](#第二部分十基线门禁附注)

---

# 第一部分：小程序端

## 一、结论

| 级别 | 数量 | 含义 |
|---|---|---|
| P0 | 0 | 资金损失、订单状态机破坏、崩溃、数据丢失（本轮未确认） |
| P1 | 0 | 主流程不可用或结果明显错误（本轮未确认） |
| P2 | 12 | 特定条件下功能异常、并发/重复提交、登录态或账号态错误、展示失真 |
| P3 | 20 | 低危健壮性、边界兜底、体验问题（其中 3 条待后端契约确认） |

**核心风险集中在三处：**

1. **写操作防连点/互斥存在缺口**：发布页（P2-01）、订单刷新会强制释放操作锁（P2-02）、完毕确认乐观态被刷新重置（P2-03）、聊天模板卡无在途锁（P2-04）。服务端 CAS/幂等是最后防线，但前端可能产生重复弹窗、重复请求报错、矛盾 UI。
2. **登录态/账号态判断不统一**：入驻成功清掉 `v2_login_ok`（P2-07）、profile 把游客/冻结账号当"登录失败"（P2-06）、冻结账号访问附近地图直接抛异常卡死（P2-08）。
3. **服务端失败被渲染成空态/旧态**：我的订单 `ok:false` 显示"暂无订单"（P2-05）、支付页返回后不校验订单是否已取消（P3-02）。

本轮未发现需要立即停止发版的 P0/P1，但上述 P2 建议在下次提审/体验版前修复。

---

## 二、扫描覆盖

| 范围 | 覆盖内容 |
|---|---|
| 页面 | 主包 20 页 + `pkgAgreement`/`pkgPrivacy` 2 页 + `pkgLow` 17 页 = 39 个路由 |
| JS | 103 个文件、约 15,746 行（含 app.js） |
| WXML/WXSS/JSON | 67 / 66 / 69 个文件，关键页面做了 JS↔WXML 绑定交叉核对 |
| 组件 | 26 个 `components/*` + `custom-tab-bar` |
| utils/config | 29 个 utils + `config/index.js`、`config/enums.js` |
| 专项维度 | 逻辑错误、空态边界、并发竞态、异步回调、数据校验、内存性能、兼容性、状态与缓存一致性 |

---

## 三、P2 问题明细

### P2-01｜发布页 AA 确认弹窗无锁，连点可弹出多个弹窗并重复提交
- **文件**：[publish.js:907-946](../miniprogram/pages-v2/publish/publish.js#L907-L946)（`onPublish` / `_continuePublish`）、[publish.js:969-1030](../miniprogram/pages-v2/publish/publish.js#L969-L1030)（`confirmPublish`）
- **代码**：`onPublish(){ if (this.data.publishing) return; ... this._continuePublish(); }`，而 `publishing` 直到 `confirmPublish()` 内部才置 `true`
- **复现**：在发布页快速连点两次「发布需求」→ 弹出两个 AA 费用确认弹窗 → 分别确认后各执行一次 `confirmPublish/_doPublish`
- **影响**：双弹窗；重复建需求仅靠 `_clientRequestId`（约 1113 行）由服务端去重，若服务端去重不严格会生成重复需求
- **修复建议**：`onPublish` 入口即加独立锁（如 `this.__publishLock`），`_continuePublish`/`confirmPublish` 入口再判一次，取消或失败时复位

### P2-02｜订单任意刷新都会通过 `startCountdown → clearTimers` 强制释放操作互斥锁 `_acting`
- **文件**：[order-poll.js:14-21](../miniprogram/utils/order-poll.js#L14-L21)（`clearTimers` 复位 `_acting`）、[order-poll.js:120-127](../miniprogram/utils/order-poll.js#L120-L127)（`startCountdown` 调 `clearTimers`）、[order-detail.js:140-142](../miniprogram/pages-v2/order-detail/order-detail.js#L140-L142)（`fetchData` 调 `startCountdown`）
- **代码**：`if (page.__actingTimer) {...} page._acting = false;` 被 `startCountdown()` 每次刷新无条件调用
- **复现**：在订单详情触发加时/改期/取消/完毕确认（写操作 Promise 在途）时，恰好发生 15s 通知轮询静默刷新或切后台回前台 `onShow` → `_acting` 被置回 false，可再点第二个写操作
- **影响**：页级防连点锁被意外释放，可能对同一订单并发发起两个写操作；服务端状态机会拒绝其一，但用户会看到失败弹窗与矛盾状态
- **修复建议**：拆成「清定时器」与「释放操作锁」两个函数；刷新路径只清定时器，不放锁

### P2-03｜完毕确认的 `finishingService` 乐观态被静默刷新覆盖，上传凭证期间可重复点击
- **文件**：[order-view.js:414-428](../miniprogram/utils/order-view.js#L414-L428)（`buildOrderView` 中 `finishingService: false`）、[order-detail.js:1118-1119](../miniprogram/pages-v2/order-detail/order-detail.js#L1118-L1119)
- **代码**：用户点击后 `setData({ finishingService: true })`，但任意 `refreshOrder` 都会用 `buildOrderView` 的 patch 把它重置为 `false`
- **复现**：耍伴在 S3 点「发起履约完毕确认」→ 进入拍照/上传（数秒）→ 期间拉取到新通知触发静默刷新或 `onShow` 刷新 → 「完成」「加时」按钮重新可点
- **影响**：上传凭证中途可重复触发 `finish_apply`；服务端 CAS 会拒绝第二次，但出现报错与 UI 抖动
- **修复建议**：`finishingService` 改为页面实例态（如 `this.__finishing`），不随 `buildOrderView` patch；成功/失败后显式复位

### P2-04｜聊天发送模板卡无在途锁，快速连点会重复发送同一确认卡
- **文件**：[chat.js:529-549](../miniprogram/pages-v2/chat/chat.js#L529-L549)（`onQuickKey`）、[chat.js:551-577](../miniprogram/pages-v2/chat/chat.js#L551-L577)（`sendTemplate`）
- **代码**：每次点击直接 `callCloud('im-send', { action:'send_template', ... })`，无在途标记、无按钮 loading
- **复现**：在快捷模板行快速连点同一项（如「时间」）两次
- **影响**：消息流出现重复确认卡；`send_template` 未携带幂等键，服务端不会自动去重，可能干扰对方四确认
- **修复建议**：增加 `this.__sendingTm` 在途标记或按钮 loading，结算后释放；服务端可按 `order_id + template_id + 窗口` 幂等

### P2-05｜我的订单在服务端 `ok:false` 时被当作空列表，无错误态与重试
- **文件**：[orders.js:111-124](../miniprogram/pages-v2/orders/orders.js#L111-L124)
- **代码**：`const list = (r.ok && r.data && r.data.list) || [];`，随后直接 `loaded:true`
- **复现**：`my_orders` 返回 `{ok:false, code:'oa_list_fail'}`（服务端查询失败）时，`.catch` 不触发，页面进入空态
- **影响**：服务故障被显示为「暂无相关订单」，用户看不到错误提示与重试入口（错误态只在 `!loading && !loaded` 生效）
- **修复建议**：`!r.ok` 时置 `loadError=true` 并给重试按钮，不要落成空列表

### P2-06｜profile 页把游客与冻结/封禁账号一律提示"登录失败"
- **文件**：[profile.js:136-142](../miniprogram/pages-v2/profile/profile.js#L136-L142)
- **代码**：`if (!r.ok || !r.data || !r.data.user) { wx.showToast({ title: r.msg || '登录失败' ... }) }`
- **服务端契约**：游客返回 `{ok:true, data:{found:false}}`；冻结/封禁返回 `{ok:true, data:{found:true, frozen/banned/closed:true, msg:'账号已冻结'}}`，两种情况都没有 `user`
- **复现**：①未登录访客点「我的」tab → 弹「登录失败」；②冻结/封禁账号进入「我的」→ 只看到「登录失败」，看不到真实状态
- **影响**：游客主 tab 出现错误提示；封禁用户拿不到正确文案
- **修复建议**：先判 `r.data.found`：`false` 静默走游客态；`frozen/banned/closed` 展示 `r.data.msg`；仅网络异常才提示登录失败

### P2-07｜耍伴入驻成功后清除 `v2_login_ok`，导致登录态双通道不一致
- **文件**：[partner-apply.js:113-116](../miniprogram/pages-v2/pkg-low/partner-apply/partner-apply.js#L113-L116)
- **代码**：`try { await callCloud('user-login', { action: 'peek_login' }); } catch (_) {}` 后执行 `wx.removeStorageSync('v2_login_ok');`
- **复现**：登录后提交耍伴入驻 → 申请成功 → 进入动态广场发布/评论 → 被判「需先登录」（实际已登录，需重走登录）
- **影响**：`v2_login_ok` 是 blog 发布/评论等入口的登录门；清除后与 profile 页 `isLoggedIn`（读 `userInfo.openid`）判断矛盾
- **修复建议**：删除该行；需要刷新用户态时用 `peek_login` 结果 `app.setLoginUser(user)`，不要移除登录标志

### P2-08｜附近地图页对冻结/封禁账号读 `mine.allow_map_share` 空引用，页面卡死
- **文件**：[nearby-map.js:29-39](../miniprogram/pages-v2/nearby-map/nearby-map.js#L29-L39)
- **代码**：`if (peek.ok && peek.data && peek.data.found) { const mine = peek.data.user; const shareOn = mine.allow_map_share === true; ... }`
- **复现**：用 `status=frozen` 的账号进入「附近地图」→ `mine` 为 `undefined` → 抛 `Cannot read property 'allow_map_share' of undefined`，后续 `loadNearby` 与 `loading:false` 不执行
- **影响**：整页永久停在 loading 骨架，功能不可用
- **修复建议**：判 `peek.data.user` 存在再读字段；冻结/封禁按不可用分支处理，`finally` 里兜底关闭 loading

### P2-09｜`demand-card` 的 `certified` 三处传值矛盾：首页/附近恒禁用、广场恒放行
- **文件**：[index.wxml:159-164](../miniprogram/pages-v2/index/index.wxml#L159-L164)、[nearby-list.wxml:12-17](../miniprogram/pages-v2/nearby-list/nearby-list.wxml#L12-L17)、[square.wxml:51-57](../miniprogram/pages-v2/square/square.wxml#L51-L57)、[demand-card/index.js:10](../miniprogram/components/demand-card/index.js#L10)、[demand-card/index.wxml:40](../miniprogram/components/demand-card/index.wxml#L40)
- **代码**：组件 `certified` 默认 `false`；index/nearby-list 未传；square 硬编码 `certified="{{true}}"`
- **复现**：已认证耍伴在首页「附近可接」与附近列表看到每张卡按钮都是灰色「需XX认证」；切到广场同一需求却是可点的「⚡ 抢单」
- **影响**：首页/附近列表的抢单主按钮对所有耍伴恒禁用（只能点卡片进详情再抢）；广场对未认证用户恒放行，点击后才被服务端拒绝
- **修复建议**：由页面按当前用户对该 scene 的认证状态传入 `certified`，或把判断下沉到 `demand-card` 内部统一计算

### P2-10｜发布/编辑/恢复草稿时「自定义时长」输入框不回填
- **文件**：[publish.wxml:99](../miniprogram/pages-v2/publish/publish.wxml#L99)
- **代码**：`<input ... wx:if="{{form.duration_hours === 0}}" ... bindinput="onDurationCustomInput" />`，缺少 `value="{{form.duration_custom}}"`
- **复现**：编辑自定义时长需求（`duration_hours=0`、`duration_custom=实际值`）或恢复含自定义时长的草稿 → 输入框显示空白
- **影响**：`data` 有值但界面为空，用户误以为未填而重填；不重填直接提交时仍用旧值，回填失真
- **修复建议**：补 `value="{{form.duration_custom}}"`，与其它表单项一致

### P2-11｜评价页倒计时固定 48 小时，且切后台后停止走动
- **文件**：[evaluate.js:26](../miniprogram/pages-v2/pkg-low/evaluate/evaluate.js#L26)、[evaluate.js:73-74](../miniprogram/pages-v2/pkg-low/evaluate/evaluate.js#L73-L74)、[evaluate.js:82-87](../miniprogram/pages-v2/pkg-low/evaluate/evaluate.js#L82-L87)、[evaluate.js:93-111](../miniprogram/pages-v2/pkg-low/evaluate/evaluate.js#L93-L111)
- **代码**：`countdownSec: CONFIG.ORDER.evalWindowH * 3600` 固定初始化；`onShow` 只更新红线态，不重启计时；`onHide` 清空定时器；`startCountdown` 无幂等清理
- **复现**：①打开一个早已完成、评价窗口临近/已过期的订单再进评价页 → 仍显示接近「47时…」；②页面停留时切后台再回来 → 倒计时停在切走前
- **影响**：剩余时间展示失真，误导用户判断是否还来得及评价；切后台回来计时冻结；重复调用可能叠加定时器
- **修复建议**：用订单完成时间 + `evalWindowH` 计算真实剩余秒数；`onShow` 重启倒计时；`startCountdown` 开头先 `clearTimers()`

### P2-12｜耍伴入驻页场景图标字段名写错，9 个场景图标全空白
- **文件**：[partner-apply.js:37-42](../miniprogram/pages-v2/pkg-low/partner-apply/partner-apply.js#L37-L42)、[partner-apply.wxml:45](../miniprogram/pages-v2/pkg-low/partner-apply/partner-apply.wxml#L45)、[enums.js:13](../miniprogram/config/enums.js#L13)
- **代码**：`SCENES.map(s => ({ ..., emoji: s.emoji }))`，但 `SCENES` 字段名是 `icon`
- **复现**：进入《耍伴入驻》页 → 「可接场景」每个场景左侧图标区为空
- **影响**：页面视觉残缺，场景辨识度下降
- **修复建议**：改为 `emoji: s.icon`，或 WXML 改用 `{{item.icon}}`

---

## 四、P3 问题明细

### P3-01｜我的发布在服务端 `ok:false` 时同样被当作空列表
- **文件**：[my-demands.js:50-72](../miniprogram/pages-v2/my-demands/my-demands.js#L50-L72)
- **复现**：`demand-publish my_demands` 返回 `{ok:false}` → 列表变空、`loaded=true`
- **影响**：服务故障显示为「还没有发布需求」，无错误提示与重试
- **修复建议**：同 P2-05，`!r.ok` 进入错误态

### P3-02｜支付页 `onShow` 不刷新收银台，订单已取消/超时仍显示可支付
- **文件**：[pay.js:107-109](../miniprogram/pages-v2/pay/pay.js#L107-L109)
- **复现**：进入支付页后离开超过待支付 30 分钟，订单被自动取消；返回支付页仍是旧状态
- **影响**：用户点支付后被服务端拒绝，表现为「点了报错」
- **修复建议**：非首次 `onShow` 重新拉 `cashier_info`，按最新状态渲染

### P3-03｜订单详情部分写操作使用裸 `wx.showModal`，未走 `_modal` 互斥
- **文件**：[order-detail.js:736-766](../miniprogram/pages-v2/order-detail/order-detail.js#L736-L766)（`onUserConfirm`）、[811-836](../miniprogram/pages-v2/order-detail/order-detail.js#L811-L836)（`onSos`）、[1201-1210](../miniprogram/pages-v2/order-detail/order-detail.js#L1201-L1210)（`onResumeService`）、[1211-1228](../miniprogram/pages-v2/order-detail/order-detail.js#L1211-L1228)（`onToPartial`）、[1231-1248](../miniprogram/pages-v2/order-detail/order-detail.js#L1231-L1248)（`onRatioConfirm`）
- **复现**：快速连点「确认到场」「转部分完成」等按钮
- **影响**：未复用页级 `_acting` 锁，可能重复弹窗/并发请求；服务端通常兜底
- **修复建议**：统一改走 `this._modal(...)`

### P3-04｜取消订单弹窗对 `tier` 缺少空值保护（同函数其他分支却有）
- **文件**：[order-submit.js:186-192](../miniprogram/utils/order-submit.js#L186-L192)
- **代码**：`const tier = page.data.cancelTiers[page.data.currentCancelIdx];` 后直接 `${tier.label}`；202/209 行却用了 `tier ? ...`
- **复现**：`CONFIG.CANCEL_REFUND` 少于 3 项或 `currentCancelIdx` 越界
- **影响**：弹窗文案拼接抛 TypeError，取消入口无反应
- **修复建议**：`tier ? tier.label : '—'` 兜底

### P3-05｜发布校验对 proxy 字段直接 `.trim()`，字段缺失会抛错
- **文件**：[publish-validate.js:117-123](../miniprogram/utils/publish-validate.js#L117-L123)
- **代码**：`ctx.proxyName.trim()`、`ctx.proxyRelationNote.trim()`、`ctx.proxyPhone.trim()`
- **复现**：`publishType==='proxy'` 且任一字段为 `undefined/null`（异常回填/旧草稿）
- **影响**：校验阶段抛 TypeError，发布无反应（页面默认值通常可规避）
- **修复建议**：`String(ctx.proxyName || '').trim()`

### P3-06｜聊天页频控定时器与滚动定时器在隐藏/销毁时未清理
- **文件**：[chat.js:113-114](../miniprogram/pages-v2/chat/chat.js#L113-L114)、[chat.js:716-721](../miniprogram/pages-v2/chat/chat.js#L716-L721)
- **复现**：文字发送命中频控进入 1s 倒计时后立即离开页面；或频繁刷新后快速离开
- **影响**：`_rateTimer` 后台每秒 `setData`；`scrollBottom` 的 `setTimeout` 未跟踪，页面销毁后可能 `setData` 告警
- **修复建议**：`onHide` 清理频控定时器；记录滚动 timeout 句柄并在 `onHide/onUnload` 清理

### P3-07｜消息列表时间显示为完整 ISO 8601 字符串
- **文件**：[message.js:115](../miniprogram/pages-v2/message/message.js#L115)、[message.js:138-156](../miniprogram/pages-v2/message/message.js#L138-L156)、[message.wxml:82](../miniprogram/pages-v2/message/message.wxml#L82)
- **代码**：`formatTime` 返回 `${y}-${mo}-${day}T${h}:${mi}:${s}${oz}`，直接用于列表
- **复现**：打开消息页会话列表，右侧显示「2026-12-02T10:30:00+08:00」
- **影响**：时间不人性化、易溢出，与订单/需求列表口径不一致
- **修复建议**：列表场景改为「今天 HH:mm / 昨天 / MM-DD」

### P3-08｜发布成功但跳转失败时 `publishing` 不复位，按钮永久禁用
- **文件**：[publish.js:1119-1169](../miniprogram/pages-v2/publish/publish.js#L1119-L1169)
- **代码**：成功分支只在 `redirectTo/switchTab` 失败兜底之外复位；仅在错误分支（1168）与 catch（1173）复位
- **复现**：发布成功但 `redirectTo` 与兜底 `switchTab` 均失败（路由/页面栈异常），停留在发布页
- **影响**：发布按钮永久置灰，需退出重进
- **修复建议**：跳转兜底里同时 `setData({ publishing:false })`

### P3-09｜需求详情「取消需求」后 `navigateBack` 无失败兜底
- **文件**：[demand-detail.js:298-316](../miniprogram/pages-v2/demand-detail/demand-detail.js#L298-L316)
- **代码**：`setTimeout(() => wx.navigateBack(), 800);`
- **复现**：从分享/扫码直接打开需求详情（页面栈仅 1 层）后取消需求
- **影响**：`navigateBack` 失败且无兜底，停留在已取消需求的详情页
- **修复建议**：补 `fail: () => wx.switchTab({ url: '/pages-v2/square/square', fail: () => {} })`

### P3-10｜工作台 `fetchNearby` 异步无 `catch`，可能产生未处理 Promise 拒绝
- **文件**：[workbench.js:320-334](../miniprogram/pages-v2/workbench/workbench.js#L320-L334)
- **复现**：`app.cloudCall` 返回拒绝态（如 `cloudReady` 拒绝）时 `await` 抛错，无 `catch`
- **影响**：走全局 `onUnhandledRejection` 上报，本次附近列表不刷新
- **修复建议**：增加 `catch` 静默处理，`finally` 复位 `__nearbyFetching`

### P3-11｜订单 `start_time` 缺失时取消梯度档位被算成最低档
- **文件**：[order-view.js:407-413](../miniprogram/utils/order-view.js#L407-L413)
- **代码**：`new Date(st)`（`st=0` 时为 1970）→ `hoursLeft` 巨大负数 → `currentCancelIdx = 2`
- **复现**：订单 `start_time` 为 0/缺失（异常或存量数据），进详情点取消
- **影响**：取消弹窗展示错误的梯度退款比例（S0 未支付也会展示退款比例）
- **修复建议**：`st<=0` 单独处理，按状态给默认档，不用 1970 计算

### P3-12（待确认）｜聊天页直接使用云端 `order.status`，未经 `normalizeStatus` 归一
- **文件**：[chat.js:143](../miniprogram/pages-v2/chat/chat.js#L143)、[chat.js:279-281](../miniprogram/pages-v2/chat/chat.js#L279-L281)；对照 [enums.js:187-188](../miniprogram/config/enums.js#L187-L188)
- **复现**：从 `im-conv open` / `get_confirmation` / `chat_poll` 拿到点号状态（`S3.5`/`S10.5`）
- **影响**：当前分支只判断 S0/S1/S2，暂无实际命中；但违反归一化契约，后续新增点号状态分支会失效
- **待确认**：云端各状态落库格式混用（下划线/点号），需确认聊天接口实际返回格式
- **修复建议**：统一 `orderStatus: normalizeStatus(d.status)`

### P3-13｜安全页计时器/定位可能被重复启动（竞态）
- **文件**：[safety.js:105-109](../miniprogram/pages-v2/pkg-low/safety/safety.js#L105-L109)、[117-125](../miniprogram/pages-v2/pkg-low/safety/safety.js#L117-L125)、[243-256](../miniprogram/pages-v2/pkg-low/safety/safety.js#L243-L256)
- **复现**：首屏 `fetchData` 回包早于 `onShow` 时，`onShow` 见 `_checkinStarted===true` 再次启动计时器与定位
- **影响**：已报备时长与下次打卡倒计时可能 2 倍速递减，GPS 回调重复触发
- **修复建议**：启动函数入口先清理或加幂等标志

### P3-14｜通知中心点击已读通知仍递减未读数
- **文件**：[notices.js:132-135](../miniprogram/pages-v2/pkg-low/notices/notices.js#L132-L135)
- **代码**：`unread: Math.max(0, this.data.unread - 1)` 未判断 `n.read`
- **复现**：反复点击同一条已读通知，本地未读数持续 -1
- **影响**：未读角标短期失真（轮询后回写纠正，但会闪动）
- **修复建议**：仅 `n.read === false` 时递减

### P3-15｜钱包提现缺少前端「不超过可提现余额」校验
- **文件**：[wallet.js:259-271](../miniprogram/pages-v2/pkg-low/wallet/wallet.js#L259-L271)
- **复现**：可提现 10 元时输入 100 元提交，直接发起云调用后才被服务端拒绝
- **影响**：无效请求与差体验；资金安全仍由服务端兜底
- **修复建议**：提交前增加 `amt > balanceYuan` 拦截

### P3-16｜登录页 `peekExistingUser` 对冻结/封禁账号空引用
- **文件**：[login.js:45-51](../miniprogram/pages-v2/login/login.js#L45-L51)
- **代码**：`const u = r.data.user; this.setData({ age: u.age || null })`，冻结/封禁时 `user` 不存在
- **复现**：冻结/封禁账号进入登录页
- **影响**：未捕获 TypeError，年龄预填失败（不阻断主流程）
- **修复建议**：`if (!r.data.user) return;`

### P3-17｜服务 tab 的 `onShow` 存在无操作死分支，返回不刷新列表
- **文件**：[service.js:43-51](../miniprogram/pages-v2/service/service.js#L43-L51)
- **代码**：`if (this.__skipNextShow) { ...; return; }` 之后无任何逻辑
- **复现**：首次进入服务 tab 后离开再切回，列表不刷新
- **影响**：服务项/搜索结果变化后返回仍显示旧数据
- **修复建议**：明确意图；若需刷新则调用 `this.fetchList(this.data.activeChip)`，否则删除死分支

### P3-18（待确认）｜资料编辑页资质回显对 `{}` 待审对象会抛错
- **文件**：[partner-profile-edit.js:78-82](../miniprogram/pages-v2/pkg-low/partner-profile-edit/partner-profile-edit.js#L78-L82)
- **代码**：`const p = pending || { titles: [], photos: [] }; return (p.titles.length > 0 || p.photos.length > 0) ? p : s;`
- **复现**：`my_profile` 返回 `qualifications_pending: {}`（truthy 但无字段）
- **影响**：`p.titles.length` 抛 TypeError，资质/荣誉回显中断
- **待确认**：`partner-action my_profile` 是否恒返回 `{titles:[],photos:[]}`
- **修复建议**：`(p.titles || []).length` / `(p.photos || []).length` 兜底

### P3-19（待确认）｜需求卡金额疑似直接输出 `budget`（单位可能为分）
- **文件**：[demand-card/index.wxml:23-28](../miniprogram/components/demand-card/index.wxml#L23-L28)
- **代码**：`¥{{demand.budget_text || demand.budget}}`
- **复现**：若列表接口只返回 `budget`（按项目规则金额用分）而无 `budget_text`，会把分当元展示（放大 100 倍）
- **影响**：金额展示错误（若命中）
- **待确认**：`home-action nearby` / 广场接口是否恒带 `budget_text`，以及 `budget` 单位
- **修复建议**：确认后统一按分换算或强制使用 `budget_text`

### P3-20｜附近列表「下拉刷新」与「加载更多」并发可能丢第一页
- **文件**：[nearby-list.js:42-72](../miniprogram/pages-v2/nearby-list/nearby-list.js#L42-L72)
- **代码**：`resetLoadMore` 清空 list 后调 `loadMore`；若 `loading` 仍为 true，`loadMore` 直接 return；在途第 2 页回包把旧页 concat 到空 list 并写 `page=2`
- **复现**：触底加载第 2 页进行中时快速下拉刷新
- **影响**：刷新后列表从第 2 页开始、缺失第一页，后续从第 3 页继续
- **修复建议**：引入请求序号，回包时校验代次并丢弃过期响应；或 reset 时重置 loading

---

## 五、建议修复顺序

**第一批（防重复写/状态一致性，建议下个体验版前）：**
P2-01 发布重复提交、P2-02 操作锁被释放、P2-03 完毕确认可重复、P2-04 模板卡重复发送、P2-05 订单失败态。

**第二批（登录态/账号态/主路径）：**
P2-06 profile 误报登录失败、P2-07 `v2_login_ok` 被清除、P2-08 附近地图卡死、P2-09 抢单按钮认证态矛盾。

**第三批（展示与回填）：**
P2-10 自定义时长回填、P2-11 评价倒计时、P2-12 场景图标。

**P3 随版本修：** 优先 P3-02（支付页旧状态）、P3-08（按钮永久禁用）、P3-09（返回兜底）、P3-20（分页丢页），其余按模块合并处理。

---

## 六、待确认与验证边界

**待确认（需后端契约或真机佐证）：**

| 编号 | 需确认内容 |
|---|---|
| P3-12 | 聊天接口返回的 `order.status` 是否为点号格式 |
| P3-18 | `partner-action my_profile` 的 `qualifications_pending` 结构 |
| P3-19 | 需求列表接口是否恒返回 `budget_text`；`budget` 单位 |

**本轮未覆盖：**

- 微信开发者工具编译与 WXML/WXSS 渲染校验（静态扫描不能替代编译）
- 真机 iOS/Android 的登录、支付、定位、上传、订阅消息链路
- 云端接口真实返回、权限与状态机服务端兜底逻辑
- admin-web、云函数内部实现（**本部分未覆盖，云函数与后台完整扫描见第二部分**）

---

## 七、条目索引

| 编号 | 严重度 | 标题 | 文件:行 |
|---|---|---|---|
| P2-01 | P2 | 发布页 AA 弹窗无锁，连点重复提交 | publish.js:907-946, 969-1030 |
| P2-02 | P2 | 刷新经 startCountdown→clearTimers 释放 _acting | order-poll.js:14-21, 120-127；order-detail.js:140-142 |
| P2-03 | P2 | finishingService 乐观态被刷新覆盖 | order-view.js:414-428；order-detail.js:1118-1119 |
| P2-04 | P2 | 聊天模板卡无在途锁，连点重复发送 | chat.js:529-549, 551-577 |
| P2-05 | P2 | 我的订单 ok:false 被当空列表 | orders.js:111-124 |
| P2-06 | P2 | profile 对游客/冻结账号误弹登录失败 | profile.js:136-142 |
| P2-07 | P2 | 入驻成功清除 v2_login_ok | partner-apply.js:113-116 |
| P2-08 | P2 | 附近地图对冻结账号空引用卡死 | nearby-map.js:29-39 |
| P2-09 | P2 | demand-card certified 传值矛盾 | index.wxml:159-164；nearby-list.wxml:12-17；square.wxml:51-57；demand-card/index.js:10, index.wxml:40 |
| P2-10 | P2 | 自定义时长输入框不回填 | publish.wxml:99 |
| P2-11 | P2 | 评价倒计时固定 48h 且切后台冻结 | evaluate.js:26, 73-111 |
| P2-12 | P2 | 入驻页场景图标字段名错误 | partner-apply.js:37-42；partner-apply.wxml:45；enums.js:13 |
| P3-01 | P3 | 我的发布 ok:false 被当空列表 | my-demands.js:50-72 |
| P3-02 | P3 | 支付页 onShow 不刷新收银台 | pay.js:107-109 |
| P3-03 | P3 | 部分写操作未走 _modal 互斥 | order-detail.js:736-766, 811-836, 1201-1248 |
| P3-04 | P3 | 取消弹窗 tier 缺空值保护 | order-submit.js:186-192 |
| P3-05 | P3 | proxy 字段直接 trim 可能抛错 | publish-validate.js:117-123 |
| P3-06 | P3 | 聊天频控/滚动定时器未清理 | chat.js:113-114, 716-721 |
| P3-07 | P3 | 消息列表时间显示完整 ISO 串 | message.js:115, 138-156；message.wxml:82 |
| P3-08 | P3 | 发布成功跳转失败 publishing 不复位 | publish.js:1119-1169 |
| P3-09 | P3 | 取消需求 navigateBack 无兜底 | demand-detail.js:298-316 |
| P3-10 | P3 | workbench fetchNearby 无 catch | workbench.js:320-334 |
| P3-11 | P3 | start_time=0 时取消梯度档位错误 | order-view.js:407-413 |
| P3-12 | P3（待确认） | chat 直接用点号 order.status 未归一 | chat.js:143, 279-281；enums.js:187-188 |
| P3-13 | P3 | 安全页计时器/定位重复启动 | safety.js:105-109, 117-125, 243-256 |
| P3-14 | P3 | 通知中心点已读仍递减未读 | notices.js:132-135 |
| P3-15 | P3 | 钱包提现缺余额上限校验 | wallet.js:259-271 |
| P3-16 | P3 | 登录页 peek 对冻结账号空引用 | login.js:45-51 |
| P3-17 | P3 | 服务 tab onShow 死分支不刷新 | service.js:43-51 |
| P3-18 | P3（待确认） | 资质回显对 {} 抛错 | partner-profile-edit.js:78-82 |
| P3-19 | P3（待确认） | 需求卡金额疑似按分直出 | demand-card/index.wxml:23-28 |
| P3-20 | P3 | 附近列表刷新与加载更多并发丢页 | nearby-list.js:42-72 |

> 第二部分（云函数与后台，共 20 条 + 1 条基线附注）的条目索引见 [§9.2 条目索引（第二部分）](#第二部分九建议修复顺序与条目索引)。

---

> 本报告仅做静态扫描与分级，未修改任何业务代码，未执行提交/部署。修复前建议按条目复现路径在开发者工具或真机确认，待确认项需先取证再改。

---

# 第二部分：云函数与后台

**扫描对象：** `cloudfunctions/`（order-action / order-create / order-timer / payment-mock / demand-publish / demand-match / home-action / user-login / partner-action / partner-apply / admin-action / admin-web / blog-action / evaluation-submit / im-conv / im-send / safety-report / init-db / zz-* 及 `_shared` 规范源）；`admin-web-frontend/src`；`cloudfunctions/admin-web` 网关。
**扫描方式：** 两个独立审计代理分线静态审计（云函数线 / 后台与网关线），主控对全部高危结论回读源码逐条复核行号。
**边界：** 未部署、未改代码、未做真机与线上回读。标注“未验证”的条目需运行时或线上环境定性。

<a id="第二部分一结论摘要"></a>
## 一、结论摘要

| 级别 | 数量 | 核心问题 |
|---|---|---|
| P0 严重 | 2 | 后台网关把“会话有效”当成“角色有效”，任意低权后台账号可提权为 R1；网关本地直调分支完全绕过 RBAC，可轮换超级密钥、切 dev 开启 mock 身份、跑种子/迁移/探活 |
| P1 高 | 3 | 需求下架因字段名不一致永久失败；探活接口对象级越权；会话过期后前端 401 重定向死循环 |
| P2 中 | 9 | 取消拒绝/四确认存在 TOCTOU；改确认项重置口径与文档不符；首建密钥链路死锁；评价激励非事务；评论/举报页静默失败；密码 trim 口径不一致；写操作超时无幂等 |
| P3 低 | 6 | 订单详情泄露对方 openid；钱包列表入参校验不足；提现审批可连点；CORS/凭据存储加固项；限频可被 XFF 伪造；静态资源统一 UTF-8 读取 |

**总体判断**：订单状态机与金额计算的纯逻辑层整体自洽，未发现“客户端注入金额”“CAS 失败被当成功”这类底层缺陷；本轮最严重风险集中在**管理后台的鉴权边界**，属于上线前必须修复的阻塞项。后台前端存在 3 处“页面能打开但功能静默失败”的契约错位，会直接误导运营。

> **基线门禁附注（不属于本部分扫描范围，但影响“全链绿”判定）**：本次复跑 `npm run verify:offline` 在 `check-collections-consistency` 阶段 **EXIT=1**，原因是 `.predeploy/manual-backup.ps1` 的集合清单与规范源不一致（缺 9、多 10），后续检查与 `npm test` 未执行。详见 §十 OBS-C-01。

<a id="第二部分二严重度定义"></a>
## 二、严重度定义

- **P0 严重**：可导致权限提升、超级凭据泄露、全局环境被切换、线上数据被越权改写，必须上线前修复。
- **P1 高**：核心管理功能不可用、对象级越权、管理员被锁死，必须上线前修复。
- **P2 中**：特定并发/时序/异常下产生脏数据或错误状态，或页面关键功能静默失败，应排期修复。
- **P3 低**：信息暴露、健壮性、加固项，不阻塞上线但建议修复。

<a id="第二部分三p0-严重"></a>
## 三、P0 严重

### C-P0-1｜后台网关只验“会话存在”，admin-action 缺省按 R1 处理：任意低权账号可提权为超管

**文件:行号（已回读）**
- `cloudfunctions/admin-web/index.js:261-281`：鉴权块仅用 `sessionValid(sess)` 判断令牌有效（`:150-152` 只校验未删除/未过期，**不校验角色**），`authOk=true` 后放行。
- `cloudfunctions/admin-web/index.js:284`、`:517-519`：转发时把操作者身份固定为 `admin_openids[0]`，并附上真实 `admin_web_key`。
- `cloudfunctions/admin-action/index.js:57-65`：代理密钥匹配即采信网关声明的 openid。
- `cloudfunctions/admin-action/index.js:396-412`：**只有 body 内带 `__admin_token` 时才解析账号角色；不带则 `operatorRole` 保持默认 `'R1'`**。
- `cloudfunctions/admin-action/index.js:415`：`canAccess(action,'R1')` 恒真，全部 action 放行。

**问题**：网关校验的是请求头 `X-Admin-Token`，但下游 RBAC 读的是请求体 `__admin_token`。攻击者只要持有任意有效会话（哪怕 R3），手工构造请求时**省略 body 里的 `__admin_token`**，即可让 admin-action 落到 `operatorRole='R1'` 分支。正常前端会自动注入该字段，因此日常使用看不出来，但服务端没有任何机制强制二者一致。

**触发条件**：任一 R2/R3 账号登录取得 token → 直接 `POST /api`，头带 `X-Admin-Token: <自己的token>`，body 仅写 `{"action":"config_set", ...}`（不含 `__admin_token`）。

**影响**：R2/R3 获得 R1 全部权限：改运营配置、创建 R1 账号、导出敏感数据、强制取消订单、提现审批、切换环境等。RBAC 形同虚设。

**修复建议**：
1. 网关解析会话后把 `role/account` 作为不可伪造字段下传；admin-action 只认该字段，不再从 body 读角色。
2. admin-action 在“无 `__admin_token`”时默认拒绝（仅静态 `X-Admin-Key` 模式可显式标识为 R1），而不是默认 R1。
3. 网关校验 `body.__admin_token === header X-Admin-Token`，不一致直接 401。

**置信度**：高（两端代码链路完整）。

### C-P0-2｜网关本地直调分支完全绕过 admin-action RBAC：可轮换超级密钥、切 dev、跑种子/迁移/探活

**文件:行号（已回读）**
- `cloudfunctions/admin-web/index.js:315-323`：`generate_admin_web_key` 直调 init-db，并把新密钥明文回传前端。
- `cloudfunctions/admin-web/index.js:328-336`：`init_db` 通用代理（可传 `__init_db_action=force_set_env` 等）。
- `cloudfunctions/admin-web/index.js:340-387`：`seed_*` 系列直调 zz-seed-orders。
- `cloudfunctions/admin-web/index.js:442-476`：`fn_migrate_tip_partner` 直改 `pay_transaction.partner_openid/scene`。
- `cloudfunctions/init-db/action_key.js:14-18`、`:31-35`：凭“网关代理身份”写新 `admin_web_key` 并返回明文。
- `cloudfunctions/init-db/action_env.js:39-69`：`force_set_env` 写 `env=dev` + `dev_until`（4 小时），仅要求身份在白名单。

**问题**：上述分支在网关内直接 `cloud.callFunction`，**不经过 admin-action 的 `canAccess`**；鉴权只到“token 有效”为止，且代理身份恒为 `admin_openids[0]`（天然在白名单内）。因此任意有效会话都能执行 R1 级运维动作。

**触发条件**：任一 R2/R3 会话 token 调用：
- `generate_admin_web_key`（带任意 reason）→ 响应体直接返回新的 `AWK-...` 超级静态密钥；
- `init_db` + `force_set_env`（`env=dev`、`confirm:true`、任意 reason）→ 全局切 dev；
- `seed_cleanup`/`seed_cleanup_seed_orders` → 删除种子数据；
- `fn_migrate_tip_partner` → 改写打赏资金归属；
- `order_probe_tip` / `fn_probe_tip_list` / `home_probe_*` → 读取任意用户订单、打赏、通知与审计摘要。

**影响**：低权账号可直接升级为静态密钥超管；切 dev 后全部业务函数在 4 小时内接受 `mock_openid`，可冒充任意用户下单/支付/审批；种子清理与迁移可造成线上数据不可逆变更；探活接口构成对象级隐私泄露。

**修复建议**：
1. 网关本地分支执行前必须解析会话角色并强制 R1；高危动作再加二次确认与 `writeAudit`。
2. 运维类动作（seed/init_db/force_set_env/migrate）移出公网网关，或加独立运维口令并默认关闭。
3. 探活接口生产环境一律关闭，`fn_probe_tip_list` 禁止外部指定 `mock_openid`。

**置信度**：高。

<a id="第二部分四p1-高"></a>
## 四、P1 高

### C-P1-1｜“需求广场-下架”永久失败：前端传 `target._id`，后端列表只返回 `demand_id`

**文件:行号（已回读）**
- `admin-web-frontend/src/views/Demand.vue:117`：`call('demand_offline', { demand_id: target._id, ... })`
- `admin-web-frontend/src/views/Demand.vue:39`：行内 loading 判断同样用 `row._id`。
- `cloudfunctions/admin-action/action_demand_order_views.js:29-30`：列表项字段为 `demand_id: d._id`，**不返回 `_id`**。

**触发条件**：在需求广场对任一 `matching` 需求点“下架”并确认。

**影响**：`target._id` 为 `undefined`，后端 `isDocId` 校验失败返回 `demand_bad_id`，**任何需求都无法下架**；行内 loading 也永远不亮。运营会误判为“系统坏了”。

**修复建议**：改为 `demand_id: target.demand_id`，loading 同步改用 `row.demand_id`。

**置信度**：高。

### C-P1-2｜探活接口仅验 token、不验角色与对象归属，低权账号可枚举任意用户订单/打赏/通知/审计

**文件:行号（已回读）**
- `cloudfunctions/admin-web/index.js:390-422`：`order_probe_tip` 返回完整 `user_openid/partner_openid` 与打赏明细。
- `cloudfunctions/admin-web/index.js:425-439`：`fn_probe_tip_list` 允许调用方自传任意 `mock_openid`。
- `cloudfunctions/admin-web/index.js:480-514`：`home_probe_system_notice` / `home_probe_modify_audit` 直查 `system_notice`/`audit_log`。

**触发条件**：任一 R2/R3 会话直接调用上述 action，不需要角色、不需要对象归属校验、不写审计。

**影响**：对象级越权与隐私泄露；`fn_probe_tip_list` 在 dev 环境可冒充他人身份拉取打赏列表。

**修复建议**：生产关闭这些探活分支；如保留，限 R1 + 独立运维口令 + 全量审计；移除任意 `mock_openid` 入参。

**置信度**：高（代码路径）；`fn_probe_tip_list` 在 prod 的实际后果受 payment-mock 身份门控影响，未运行验证。

### C-P1-3｜会话过期后前端进入“登录↔工作台”重定向死循环，管理员被锁在后台外

**文件:行号（已回读）**
- `admin-web-frontend/src/api/admin.js:121-124`：HTTP 401 只移除 `admin_web_key`，**不移除 `admin_token`**。
- `admin-web-frontend/src/api/admin.js:84-92`：`bad_token` 清理分支存在，但网关过期时返回的是 401 `missing_key/bad_key`，走不到该分支。
- `cloudfunctions/admin-web/index.js:265-272`：token 失效 → 回退 key 校验 → 401。
- `admin-web-frontend/src/router/index.js:60-68`：`authed = 有 key || 有 token`；已登录访问 `/login` 强制回 `/dashboard`。

**触发条件**：账号登录后 12h 会话过期，或后端清空会话后刷新页面。

**影响**：路由守卫认为仍已登录，访问登录页被弹回工作台；工作台请求再次 401，但只清 key 不清 token，循环无法退出，只能手动清 localStorage。

**修复建议**：任何 401 一律同时清除 `admin_token/admin_role/admin_account/admin_web_key`；或网关注入明确 `bad_token` 让现有分支生效。

**置信度**：高。

<a id="第二部分五p2-中"></a>
## 五、P2 中

### C-P2-1｜取消拒绝的 CAS 缺少“申请仍为 pending”条件，可与撤回竞态把已撤回申请判为拒绝

**文件:行号（已回读）**
- `cloudfunctions/order-action/action_cancel.js:242`：读取时校验 `cr.status==='pending'`。
- `cloudfunctions/order-action/action_cancel.js:253-262`：写入 CAS 的 where 仅为 `status ∈ [S2,S2_6]`，`cancel_request.status='rejected'` 只是 patch。
- 对照 `cloudfunctions/order-action/action_cancel.js:293-296`：撤回的 CAS 正确带上了 `'cancel_request.status':'pending'` 与 `by_openid`。

**触发条件**：发起方撤回（置 `withdrawn`，订单仍在 S2）与对端拒绝在“读取(242) → CAS(253)”之间并发。

**影响**：已撤回的申请仍被“拒绝”成功，订单错误进入 S10.5（争议中、frozen），并给对方发“被拒绝”通知、写冷却。

**修复建议**：拒绝的 CAS 增加 `'cancel_request.status':'pending'`（可再加发起方），或改为带条件的定向 update。

**置信度**：高（代码事实）；实际并发窗口较小。

### C-P2-2｜四确认单点/一键确认写入无版本守卫，可与“改确认项”并发，把确认套用到未审阅的新值

**文件:行号（已回读）**
- `cloudfunctions/order-action/action_confirm.js:343-347`：`confirm_item` 直接 `items.X.ok=true` + `version: _.inc(1)`，**无 `version` 条件**。
- `cloudfunctions/order-action/action_confirm.js:447-450`：`confirm_all` 同样无版本条件。
- 对照 `cloudfunctions/order-action/action_confirm.js:227-231`：`update_item` 用 `version: v` 做 OCC，并重置确认位。

**触发条件**：一方点确认的“读取 → 写入”之间，另一方调用 `update_item` 修改字段并重置确认位。

**影响**：用户的“确认”被套用到更新后、自己未审阅的新值上，破坏四确认一致性，可能把订单推进到待支付。

**修复建议**：confirm 写入增加 `version === conf.version` 条件，冲突时返回 `oa_conflict` 让前端刷新。

**置信度**：中（代码事实确定，触发依赖并发）。

### C-P2-3｜`update_item` 实际重置全部 8 个确认位，与函数 JSDoc 和 2026-11-22 口径不符

**文件:行号（已回读）**
- `cloudfunctions/order-action/action_confirm.js:133-134`：JSDoc 写明“会重置该项双方确认位，其余三项确认位保持原状——2026-11-22 口径”。
- `cloudfunctions/order-action/action_confirm.js:215-222`：实际对 `CONFIRM_FIELDS` 全部置 `user_ok/partner_ok=false`。

**触发条件**：调用 `update_item` 修改任一项。代码注释称“前端无入口”，但云函数入口仍可被直接调用。

**影响**：若入口被启用，会把其余三项已确认作废，违背既有裁定并延长流程；当前至少构成文档与实现不一致，后续接入口时易复发。

**修复建议**：按新口径只重置被改项；若确认该链路废弃，删除死路径或显式返回禁用，并修正 JSDoc。

**置信度**：高（行为确定）；影响取决于入口是否启用。

### C-P2-4｜首次建钥链路死锁：`admin_web_key` 为空时，经网关的 `generate_admin_web_key` 恒失败

**文件:行号（已回读）**
- `cloudfunctions/admin-web/index.js:136`：`admin_web_key` 为空 → `bootstrap:true`。
- `cloudfunctions/admin-web/index.js:276`：bootstrap 仅放行 `generate_admin_web_key`。
- `cloudfunctions/admin-web/index.js:318`：转发 `_admin_web_proxy_key: cfg.admin_web_key || ''`（空串）。
- `cloudfunctions/init-db/index.js:213-221`：代理身份校验要求“存储密钥非空且相等”，空值直接 `return null`。
- `cloudfunctions/init-db/action_key.js:14-15`：拿不到管理员身份即拒绝。

**触发条件**：首次部署、`admin_config` 尚无 `admin_web_key` 时，从后台网页调用建钥。

**影响**：网页自举建钥永远失败，只能改从开发者工具控制台直调 init-db（真实 OPENID 路径可 bootstrap），运维受限。

**修复建议**：bootstrap 分支走“首次建钥专用受控入口”，不依赖代理密钥；或在 init-db 对“空密钥 + 白名单为空 + 首次部署”做一次性事务 CAS。

**置信度**：中（代码事实；需确认首次部署是否另有控制台 SOP）。

### C-P2-5｜评价激励发放非事务：流水/信用分单侧失败后标记不写，但后续不会重试

**文件:行号（已回读）**
- `cloudfunctions/evaluation-submit/index.js:88-114`：`grantOne` 内部先写 `pay_transaction`，再更新信用分并写 `credit_score_log`；任一步异常整体返回 `false`，已写流水不回滚。
- `cloudfunctions/evaluation-submit/index.js:142-148`：仅 `okUser && okPartner` 才写 `eval_reward_at` 幂等标记。
- `cloudfunctions/evaluation-submit/index.js:84-85`：有标记直接幂等返回。

**触发条件**：发放过程中数据库异常/超时（尤其流水写成功、信用分写失败）。

**影响**：出现“有奖励流水但无信用分”或“有信用分但无流水”，且因订单已 S8、再次评价被阻断，无法自愈。

**修复建议**：两侧写入并入 `runTransaction`；或失败时回滚已写流水，并写 `reward_pending` 供定时补偿。

**置信度**：中（静态代码事实；概率取决于运行时异常）。

### C-P2-6｜评论管理页默认空白且分页总数失效：后端强制要求 `post_id`，且只返回 `has_more`

**文件:行号（已回读）**
- `admin-web-frontend/src/views/Comment.vue:6`：UI 标注“按博客 ID 筛选（可选）”。
- `admin-web-frontend/src/views/Comment.vue:86-92`：不填 blogId 时不发 `post_id`；且仅在 `r.ok` 时更新列表，失败无提示。
- `cloudfunctions/admin-action/action_blog.js:63-64`：`post_id` 不合法直接 `blog_bad_id`。
- `cloudfunctions/admin-action/action_blog.js:74`：返回 `has_more`，无 `total`。

**触发条件**：直接打开评论管理页，或翻页。

**影响**：页面看似“没有评论”，实际请求被拒；`total` 恒为 `undefined`，分页异常。

**修复建议**：失败时 `ElMessage.error`；后端补 `total` 或前端改用 `has_more`；如确需全局评论列表，后端允许 `post_id` 为空。

**置信度**：高。

### C-P2-7｜举报处理“待处理”筛选恒为空、状态列显示英文 `active`

**文件:行号（已回读）**
- `admin-web-frontend/src/views/Report.vue:7-9`：筛选项值为 `pending/resolved/ignored`。
- `admin-web-frontend/src/views/Report.vue:83-90`：状态文案映射同样缺 `active`。
- `cloudfunctions/safety-report/index.js:197`、`:309`、`:400`：举报/求助初始状态实际写 `active`。
- `cloudfunctions/admin-action/action_lists.js:23`：`status` 原样作为查询条件。

**触发条件**：选择“待处理”筛选，或查看状态列。

**影响**：筛选结果永远为空；待处理记录状态列显示英文 `active`。

**修复建议**：前端筛选值与文案统一改为 `active`（保留 `resolved`），或后端统一为 `pending`；两端同源维护。

**置信度**：高。

### C-P2-8｜创建后台账号按原始密码哈希、登录却先 trim：带首尾空格的密码永远登录不上

**文件:行号（已回读）**
- `admin-web-frontend/src/views/Login.vue:51`：`password.value.trim()` 后提交。
- `cloudfunctions/admin-action/action_admin_account.js:24`：`hashAdminPassword(password, salt)` 使用原始值，不 trim。
- `cloudfunctions/admin-login.js:19`：登录侧同样使用原始 `event.password`（不 trim，依赖前端已 trim）。

**触发条件**：创建账号时密码首尾带入空格（粘贴、输入法残留），之后登录。

**影响**：账号永久无法登录，且只报“账号或密码错误”，难以定位。

**修复建议**：创建与登录统一口径（统一在前端或后端 trim，或创建时显式拒绝首尾空格并提示）。

**置信度**：高。

### C-P2-9｜写操作超过网关超时后无幂等键：后端可能已落库，用户重试会重复执行

**文件:行号（已回读）**
- `cloudfunctions/admin-web/index.js:27-29`、`:516-530`：14.5s 超时返回 504；`withTimeout` 只 race，不取消底层调用。
- `admin-web-frontend/src/api/admin.js:15-29`、`:107-120`：仅读类 action 自动重试，写类不重试，但也没有 `request_id` 幂等键可供人工重试去重。

**触发条件**：后端慢查询/冷启动导致写请求超过 14.5s（历史已发生配置保存 504 但实际落库）。

**影响**：用户看到失败后手动重试，可能重复扣信用分、重复配置、重复退款/审批等。

**修复建议**：写操作引入客户端 `request_id`，后端按 key 去重；或返回“处理中”状态供前端轮询。

**置信度**：中（代码事实；是否重复取决于各 handler 自身幂等，未逐条验证）。

<a id="第二部分六p3-低"></a>
## 六、P3 低

### C-P3-1｜订单详情把 `pending_modify/pending_extend/cancel_request.by_openid` 原样下发，泄露对方 openid

**文件:行号（已回读）**
- `cloudfunctions/order-action/action_query.js:203`：`pending_modify: order.pending_modify || null`。
- `cloudfunctions/order-action/action_query.js:216`：`pending_extend: order.pending_extend || null`。
- `cloudfunctions/order-action/action_query.js:225-234`：`cancel_request.by_openid` 原样输出。
- 同文件其他字段采用 `by_role` 脱敏，口径不一致。

**触发条件**：任一订单参与方调用详情接口。

**影响**：交易对端可拿到对方 openid；虽为应用内标识，但与项目“详情不外传 openid”的约定冲突。

**修复建议**：对外统一改成 `by_role`/掩码，openid 只在服务端判断 `can_respond`。

**置信度**：高（事实）；影响低。

### C-P3-2｜钱包收益列表 `status/skip/limit/start_ts` 缺类型与范围校验

**文件:行号（已回读）**
- `cloudfunctions/payment-mock/action_account.js:75-82`：`limit = Math.min(event.limit || 20, 50)`（负数会原样下传）、`skip = event.skip || 0`、`event.status` 原样进入 where、`event.start_ts/end_ts` 未校验。

**触发条件**：构造负数 limit、对象型 status/skip/时间戳调用。

**影响**：查询异常 500 或行为不符合预期；CloudBase 对 command 对象解释有限，注入风险低。

**修复建议**：`status` 限枚举白名单；`limit` 钳到 1–50、`skip` 非负整数；时间戳做 `Number.isFinite` 校验。

**置信度**：中。

### C-P3-3｜提现审批按钮无 loading/禁用，可重复提交

**文件:行号（已回读）**
- `admin-web-frontend/src/views/Finance.vue:187-200`：`reviewWd` 期间无 `busy` 状态，按钮未 `:disabled`。

**触发条件**：网络慢时连续点击“通过/驳回”。

**影响**：并发多次审批请求；实际后果取决于后端 `withdraw_review` 幂等性（未验证）。

**修复建议**：按行维护 `busy`，请求期间禁用操作按钮。

**置信度**：高（前端事实）；落库后果未验证。

### C-P3-4｜CORS 通配 `*` + 长期凭据存 localStorage + token 复制进 body（加固项）

**文件:行号（已回读）**
- `cloudfunctions/admin-web/index.js:18-22`：`Access-Control-Allow-Origin: *`。
- `admin-web-frontend/src/api/admin.js:56-72`：`admin_token`/`admin_web_key` 存 localStorage，且 token 同步写入 `body.__admin_token`。

**触发条件**：任意 XSS 或恶意源（若已持有凭据）。

**影响**：凭据窃取面放大；token 进入请求体可能被访问日志记录。本轮未发现可用 XSS，属加固项。

**修复建议**：CORS 收敛到后台域名白名单；token 走 `Authorization` 头；评估 HttpOnly Cookie 或缩短有效期。

**置信度**：高（现状）。

### C-P3-5｜留痕限频依赖 `x-forwarded-for` 首段，可伪造绕过并放大用量

**文件:行号（已回读）**
- `cloudfunctions/admin-web/index.js:221-226`：`clientIpOf` 直接取 `x-forwarded-for` 首段作为限频 key。
- `cloudfunctions/admin-web/index.js:209-222`：内存限频 `badKeyLimited`/`loginFailLimited`。

**触发条件**：每次请求更换 `X-Forwarded-For`。

**影响**：限频失效，`platform_event` 可被刷量（用量/成本放大）。

**修复建议**：取网关注入的可信来源 IP（如 `x-real-ip`/`requestContext`），并对全局总量做限频。

**置信度**：高（代码）；网关是否覆盖该头未验证。

### C-P3-6｜静态文件一律按 UTF-8 读取，未来加入二进制资源会损坏

**文件:行号（已回读）**
- `cloudfunctions/admin-web/index.js:86-90`：所有 MIME 类型均 `fs.readFileSync(abs, 'utf-8')`。

**触发条件**：构建产物引入 png/ico/woff 等二进制资源。

**影响**：二进制资源乱码/无法加载。当前 `public` 仅文本文件，暂无实际触发。

**修复建议**：按 MIME 区分读取，文本用 utf-8，其余返回 Buffer。

**置信度**：高（代码），当前无实际触发。

<a id="第二部分七已核查未发现问题"></a>
## 七、已核查未发现问题

- **共享模块副本一致性**：`_shared` 与各函数目录同名模块共 **109 对**副本，SHA256 全量比对 **0 差异**，不存在“规范源已修、线上副本未同步”的漂移。
- `_shared/order_state.js`：CAS 与迁移白名单语义与调用方一致，未发现“CAS 失败被当成功”。
- `_shared/openid.js`：`mock_openid` 在 prod 强制失效、dev 需 `dev_until` 生效，实现与声明一致。
- `_shared/money_rules.js`：金额均以分、整数校验、抽成与退款上限口径清晰，未发现浮点金额。
- `payment-mock`（主入口/支付/提现）：支付 S0→S2 有 CAS 防重复；提现按 openid 串行锁 + 余额校验；prod 下 mock 资金动作默认关闭。
- `order-create/action_take.js`：订单金额与抽成由服务端从需求推导，不信任客户端总额/抽成；抢单有 CAS。
- `order-timer/action_timeout.js`：各超时从指定状态 CAS 迁移，重复扫描不重复处理。
- 后台 XSS 面：全仓仅 `exam/MarkdownBody.vue` 使用 `v-html`，其 `esc()` 先转义 `<>&"` 再拼装；其余视图均为文本插值，未发现可利用 XSS。
- 网关静态文件路径穿越：`serveStatic` 通过 `STATIC_MAP` 精确键查找，`../../` 不会被拼进路径。
- 网关错误信息：`failJson` 只回通用文案，堆栈仅进 `console.error`。

<a id="第二部分八覆盖边界与未验证项"></a>
## 八、覆盖边界与未验证项

**已覆盖**
- 云函数：`order-action`（index/confirm/cancel/lifecycle/dispute/change/query/modify）、`order-create`、`order-timer`、`payment-mock`、`admin-action`（index/authz/admin-login/account/demand-order-views/blog/lists/export）、`admin-web`（index/admin-login）、`evaluation-submit`、`init-db`（index/action_key/action_env）、`home-action`、`im-send`（发送门控）、`safety-report`（状态写入点）。
- 后台：`admin-web-frontend/src` 全部视图、`api/admin.js`、`router/index.js`；网关 `index.js/admin-login.js/security_policy.js/audit.js`。

**未逐行审计（需后续专审）**
- `user-login`（登录/绑定/SMS）、`demand-publish`、`demand-match`、`im-conv`、`safety-report` 其余分支、`partner-action/partner-apply`、`blog-action` 剩余分支、`admin-action` 的 `action_config_set/action_finance/action_user_ops/action_import`、`order-action` 的 `action_modify_extend/action_dispute` 细节、`order-create` 其余 action、`zz-seed-orders/zz-warmup/zz-openapi-probe`。
- 这些模块本轮未发现新问题不等于无问题，建议按“钱 / 权限”两线补第二轮专审。

**未验证（需运行时或线上）**
- 唯一索引是否真实存在（如 `pay_transaction.uk_pay_no`），代码侧仅“先查后 CAS”，索引缺失时极端并发仍可能重复。
- `withdraw_review`、`order_force_cancel` 等写操作的真实幂等性。
- `payment-mock` 在 prod 下 `mock_openid` 的实际失效效果。
- 网关是否覆盖/清洗 `X-Forwarded-For`。
- `admin-web/public/assets` 构建产物与当前 `src` 是否逐字节一致。
- 真机、IDE 编译、云端部署版本与网关动态行为均未验证。

<a id="第二部分九建议修复顺序与条目索引"></a>
## 九、建议修复顺序与条目索引

### 9.1 建议修复顺序

| 顺序 | 项 | 验收标准 |
|---|---|---|
| 1 | C-P0-1、C-P0-2 | 低权 token 省略 `__admin_token` 调 R1 action 返回 `role_forbidden`；网关本地分支对 R2/R3 全部拒绝并留痕 |
| 2 | C-P1-1、C-P1-2、C-P1-3 | 需求可正常下架；探活接口生产不可达；401 后能正常回登录页重新登录 |
| 3 | C-P2-1~C-P2-3 | 取消拒绝/确认/改值并发用例通过，状态与确认位不分叉 |
| 4 | C-P2-4~C-P2-9 | 首建密钥可用；评价激励账实一致；评论/举报页无静默失败；密码口径统一；写操作有幂等键 |
| 5 | C-P3-1~C-P3-6 | 加固项按排期修复，不阻塞上线 |

### 9.2 条目索引（第二部分）

| 编号 | 严重度 | 标题 | 文件:行 |
|---|---|---|---|
| C-P0-1 | P0 | 网关只验会话、admin-action 缺省 R1，低权可提权 | admin-web/index.js:261-281, 284, 517-519；admin-action/index.js:396-412, 415 |
| C-P0-2 | P0 | 网关本地分支绕过 RBAC（密钥/dev/seed/迁移/探活） | admin-web/index.js:315-323, 328-336, 340-387, 442-476；init-db/action_key.js:14-35；init-db/action_env.js:39-69 |
| C-P1-1 | P1 | 需求下架字段错位，永久失败 | Demand.vue:117, 39；action_demand_order_views.js:29-30 |
| C-P1-2 | P1 | 探活接口对象级越权、不写审计 | admin-web/index.js:390-422, 425-439, 480-514 |
| C-P1-3 | P1 | 会话过期 401 重定向死循环 | admin.js:121-124, 84-92；router/index.js:60-68；admin-web/index.js:265-272 |
| C-P2-1 | P2 | cancel_reject CAS 缺 pending 条件，撤回/拒绝竞态 | action_cancel.js:242, 253-262, 293-296 |
| C-P2-2 | P2 | 四确认写入无版本守卫，可套用未审阅新值 | action_confirm.js:343-347, 447-450, 227-231 |
| C-P2-3 | P2 | update_item 实际重置全部 8 位，与 JSDoc 不符 | action_confirm.js:133-134, 215-222 |
| C-P2-4 | P2 | 首次建钥链路空密钥死锁 | admin-web/index.js:136, 276, 318；init-db/index.js:213-221；action_key.js:14-15 |
| C-P2-5 | P2 | 评价激励非事务、单侧失败无补偿 | evaluation-submit/index.js:88-114, 142-148, 84-85 |
| C-P2-6 | P2 | 评论管理默认空白、分页总数失效 | Comment.vue:6, 86-92；action_blog.js:63-64, 74 |
| C-P2-7 | P2 | 举报“待处理”筛选恒空、状态显示 active | Report.vue:7-9, 83-90；safety-report/index.js:197, 309, 400；action_lists.js:23 |
| C-P2-8 | P2 | 建号不 trim、登录 trim，密码永不对 | Login.vue:51；action_admin_account.js:24；admin-login.js:19 |
| C-P2-9 | P2 | 写操作超时已落库、重试无幂等键 | admin-web/index.js:27-29, 516-530；api/admin.js:15-29, 107-120 |
| C-P3-1 | P3 | 订单详情下发对方 openid | action_query.js:203, 216, 225-234 |
| C-P3-2 | P3 | 钱包列表入参缺类型/范围校验 | action_account.js:75-82 |
| C-P3-3 | P3 | 提现审批可连点 | Finance.vue:187-200 |
| C-P3-4 | P3 | CORS `*` + 凭据 localStorage + token 入 body | admin-web/index.js:18-22；api/admin.js:56-72 |
| C-P3-5 | P3 | 限频依赖可伪造的 X-Forwarded-For | admin-web/index.js:221-226, 209-222 |
| C-P3-6 | P3 | 静态资源统一 UTF-8 读取 | admin-web/index.js:86-90 |
| OBS-C-01 | 附注 | manual-backup.ps1 集合清单漂移，阻断 verify | .predeploy/manual-backup.ps1:10-31 |

<a id="第二部分十基线门禁附注"></a>
## 十、基线门禁附注（范围外，但阻断 verify）

### OBS-C-01｜`.predeploy/manual-backup.ps1` 集合清单与规范源漂移，`verify:offline` 在集合一致性门禁处失败

**文件:行号（已回读）**
- `.predeploy/manual-backup.ps1:10-31`：`$COLLECTIONS` 为 39 项；`:11-13` 注释写明“2026-12-02 重建”，并声明删除 9 个“幽灵集合”、补 10 个缺失集合。
- `scripts/check-collections-consistency.js` 读取的规范源（`scripts/collections-canonical.json`）仍为 38 项。

**实测输出**：`FAIL [manual-backup.ps1] 与规范源不一致`；缺失 9 项：`user_profile, partner_exam, partner_apply, dispute, withdraw_request, credit_log, report, sms_log, device_bind`；多余 10 项：`pay_transaction, settlement, admin_accounts, withdraw_lock, questions, exam_sessions, certificates, study_records, study_content, service_sop`。随后命令 `EXIT=1`，**后续门禁与 `npm test` 均未执行**（已通过的仅限：云函数与小程序语法 315+103 文件、SSOT 硬编码审计、场景一致性）。

**影响**：当前工作区无法宣称“`verify:offline` 全绿”；若直接提交/部署，门禁会持续红。另需确认这 9/10 项的增删是否为有意变更——若是，应同步更新规范源与其余四处清单；若不是，应回退该脚本改动。

**修复建议**：先由该脚本改动方确认集合真值，再统一 `scripts/collections-canonical.json` 与五处派生清单，重跑 `npm run verify:offline` 直至 EXIT=0。

**置信度**：高（有命令回执）。

---

> 第二部分仅做静态扫描与分级，未修改任何业务代码，未执行提交/部署。所有行号为本报告生成时实际源码行号；修复前建议先在开发者工具/测试环境按触发条件复现，标注“未验证”的条目需补运行时或云端取证。
