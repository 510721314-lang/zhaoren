---
name: zhaoren-watch-realtime
description: 用 CloudBase db.watch 给找人帮忙小程序做消息/通知/需求的实时化（信号式为主、数据式为辅），含四层配置链、兜底降档、灰度开闸与真机验收。Use when 用户要求「消息实时到达/不用等轮询/降低轮询调用量/上 watch 实时化」，或需要为 P3-73 类改动（chat/notices/demand/kefu）接线与验收。Do not use for 单纯调轮询周期（走 zhaoren-notice-latency）或支付/订阅消息额度问题。
---

# watch 实时化接线与验收（zhaoren 专用）

## 触发信号

- 「对方发消息要等十几秒才显示」「消息中心不刷新」
- 「轮询调用量太高」「想用 db.watch 省配额」
- 需要给新页面接实时刷新，或给灰度开关键加一层

## 第一原则：信号式优先，数据式为辅

| 模式 | 适用 | 做法 |
|---|---|---|
| **信号式（默认）** | 文档体量大 / 含隐私字段（`order_main`/`demand`/`system_notice`） | watch 只当**触发器**：`onChange` 里 300ms 防抖 → 调**既有**拉取函数（`refreshMessages()` / `pollNoticeOnce()` / `__pollOwnerLight()`）。业务渲染/去重/未读清零逻辑零改 |
| **数据式** | 消息类、文档小且已授权（`im_message` 客服会话） | watch 结果直接喂既有渲染函数，签名不变 |

watch **无字段投影**，客户端会拿到整份文档 → 含 `fund`/`service_address`/联系人的集合一律走信号式，避免隐私面扩大（spec §11.2）。

## 五步接线模板

1. **查询条件必须落在安全规则子集内**。规则定了客户端能读到什么，查询条件要与之同构：
   - `im_message`：`_.and([{conv_id, is_deleted:false}, _.or([{p0:'{openid}'},{p1:'{openid}'}])])`（规则 `doc.p0==auth.openid||doc.p1==auth.openid`）
   - `system_notice`：`{to_openid:'{openid}'}` + `orderBy created_at desc` + `limit 1`
   - `demand`：`{_id, creator_openid:'{openid}'}`（仅发布者）
2. **只作触发器**：`onChange` 里 `clearTimeout` + `setTimeout(...,300)` → 调既有函数；`init` 快照**不要**直接渲染（首屏由既有首拉负责，避免双拉）。
3. **兜底降档**：watch 生效期把轮询降为 `CONFIG.WATCH.fallbackPollSec`（默认 60s），按 tick 取模：
   ```js
   const tickSec = CONFIG.POLL.<page> || 10;
   const fbMod = Math.max(1, Math.round((CONFIG.WATCH.fallbackPollSec || 60) / tickSec));
   if (this.__xxxWatchActive && this.__xxxTick % fbMod !== 1) return;
   ```
4. **异常回原点位档**：`onError`（及初始化 `catch`）→ `__xxxWatchActive=false` + `__stopXxxWatch()`，轮询自然回到原周期；**禁止**空 catch（`[NEW-SILENT-CATCH]` 门禁）。
5. **生命周期成对**：`onShow` 重建 watcher，`onHide/onUnload`（或页面的 `stopPoll`）关闭；`openConv` 这类「convId 后到」的场景要在拿到 id 后补建（首屏 `onShow` 早于接口返回）。

## 配置四层链（缺一层就不生效）

`admin_config.global.<key>` → `admin-action/config_schema.js`（登记可配）→ `admin-action/action_config_public.js`（下发，缺键/非法一律 0）→ `miniprogram/utils/bootstrap.js` CLOUD_MAP 映射 → `miniprogram/config/index.js` 兜底默认。

- 现有键：`watch_enabled`（聊天）、`watch_notices_enabled`、`watch_demand_enabled`、`watch_kefu_enabled`、`watch_fallback_poll_sec`（默认 60）。
- **fail-closed**：任何缺失/非法值都按 0（关闭）处理，保证旧包/旧配置零影响。
- **生效口径**：`admin-action` `getConfig` 进程内 **5min TTL** + 客户端启动读取 → 改完必须**重启小程序**；改完立刻点按钮读旧值属缓存，不是缺陷。

## 灰度开闸/回滚（三段留痕）

1. BEFORE 回读（键不存在也要记录「无键」）→ 2. `$set` 写入并留 `nModified`/opTime → 3. AFTER 回读目标值。
- 末态必须回 **0**（`spec §11.6` 默认末态）；回滚同理三段留痕，不能只口头「已关」。
- 并行触发部署/触发器变更在配额余量 <1 万时禁止（只读核查可并行）。

## 真机验收清单（缺一项不算闭环）

| # | 场景 | 判据 |
|---|---|---|
| ① | 新事件到达 | 首帧出现时间（≤2s 为达标，信号式） |
| ② | 键回 0 | 回到原轮询档（如 20s 档 17~21.7s 到达） |
| ③ | 幂等/不重复 | 同会话二次写入不重复弹窗/不重复渲染（`once:` 持久锚） |
| ④ | 断网 30s 恢复 | 恢复后数秒内到达，页面不卡死 |
| ⑤ | 切后台回前台 | watcher 重建后 ≤2s 到达 |
| ⑥ | 高位复测（可选） | 上翻历史期间轮询刷新不改变滚动位置 |

- **时延基准**：以 **CLI/写库返回时刻 T1** 为基准；`tcb nosql execute` 单次自带 5~7s，用启动前时刻会把秒级误判成 6~9s。
- **抓帧必须先启动再写库**；抓帧晚于写入只能给上界，须重做一次得干净区间。
- 详见 `zhaoren-realdevice-adb-test` §12（抓帧法/坑）与 §11（getConfig 缓存）。

## 已知坑

1. 安全规则**不支持** `auth.openid in doc.<数组字段>` → `im_message` 用**标量双字段 `p0/p1`** + `_.or` 组合（B' 方案）。
2. `watch` 初始化偶发索引慢（init 1.2s 级），不代表失败；以 `onChange` 是否触发为准。
3. `AppBrand` 无 uiautomator 文本树，真机文本取证只能截图读图或 DB 回读。
4. 页面身份不要听口述：需求详情看底部「修改需求/取消需求」，订单详情看「紧急求助/安全报备」，不符即当轮作废。
5. 兜底降档四个落点要逐一核：chat.js / notices.js / demand-detail.js / kefu.js；漏一个就有一页仍在高位轮询。

## 台账落点

- spec：`docs/specs/realtime-watch-design.md` §11（范围/规则/开关/批次/红线）
- 功能：`docs/FUNCTION-REGISTRY.md`（#330 P3-73）
- 变更：`docs/CHANGELOG.md`（部署/体验版/真机 PASS 分三段写清）
- 部署：`docs/deploy-log.md`；交接：`docs/HANDOFF-*.md` H-Z-1.x
