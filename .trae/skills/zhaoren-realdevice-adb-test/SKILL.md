---
name: zhaoren-realdevice-adb-test
description: 找人帮忙小程序真机联合测试（PC 发布者 + USB Android 耍伴，adb 驱动）. Use when 需要真机回归订单/提现/安全求助/配置文案、断网错误态、切后台倒计时、双端竞态，且手机已 USB 连接可调试. Do not use for iOS 真机（adb 不可达）、纯模拟器自动化（走 miniprogram-automation-test）或云函数入口契约测试（走 cloud-entry-contract-test）.
---

# 真机联合测试：PC + USB Android（adb）

> 2026-12-06 首次实战沉淀：Android 16 / vivo V2241HA，完成 #262/#265/#274/#282/#285 真机验证与 #264/#273 缺陷定位。

## 0. 触发与边界

- **硬规则（2026-12-09 工行/证券误触事件）：点击/滑动必须与前台校验写在同一条 adb shell：`dumpsys window | grep mCurrentFocus | grep -q 'com.tencent.mm.*AppBrand' && input tap X Y`（原子校验，禁分两步）；非微信/小程序立即中止并报告。禁止离线盲点按；恢复小程序优先人工或任务栈，禁点第三方 App 界面。**
- **校验写法禁止用 `grep -q AppBrand`**（2026-12-09 实测漏洞）：`dumpsys window` 全量输出含后台残留的 AppBrand 窗口，前台为证券直播时仍判定通过并截图/点击。必须匹配 `mCurrentFocus` 行且同时含 `com.tencent.mm` 与 `AppBrand`。截图取证也要加此校验，不能只 `grep AppBrand`。
- 触发：用户授权「通过 USB 连接的 Android 手机」执行真机回归；或需要「PC 发布者 + 手机耍伴」双端竞态。
- 边界：adb 只能驱动 Android；iOS 必须人工。模拟器自动化仍走 `miniprogram-automation-test`。
- 安全：点「紧急求助」会真实写 `platform_event(P0 safety_sos)`，测前须向用户说明；拨打面板点「取消」，不要真拨。

## 1. 前置：adb 与设备

```powershell
$adb='C:\Program Files (x86)\Tencent\微信web开发者工具\resources\app.asar.unpacked\bin\adb-win\adb.exe'
& $adb start-server
& $adb devices -l          # 期望 device，不是 unauthorized
& $adb shell getprop ro.product.model
& $adb shell getprop ro.build.version.release
& $adb shell wm size       # 本机 1080x2400
```

- `adb` 不在 PATH：优先用开发者工具自带路径（上）。不要花时间全盘搜索。
- `unauthorized`：让用户在手机上允许 USB 调试（勾「一律允许」）；必要时开发者选项里撤销授权后重插。
- **版本前置**：手机必须已在 mp 后台选为目标体验版，启动页版本号与 `docs/deploy-log.md` 最后一条一致；`adb devices` 为空时等待用户接回，禁用旧桌面坐标脚本兜底（窗口句柄已失效，见 E-6.87）。

## 2. 账号与夹具绑定（最容易踩的坑）

- PC 端自动调试 = 发布者账号（本地代码）；手机 = 耍伴账号（体验版）。
- **夹具的 `partner_openid` 必须是手机真号**，不能用 `test_partner_001`，否则手机「我接的单」看不到。
- 手机 openid 查询（只读）：

```js
// .tmp-find-partner.js + node 跑，跑完即删
const { execTcbCommands } = require('./scripts/tcb-exec');
find user_account：projection {openid,nickname,partner_credit_score}，
按 updated_at desc limit 30，取 partner_credit_score 匹配的那条
```

- 把夹具 `order_main.partner_openid` 批量改成手机 openid，再让手机下拉/重进列表。
- 时效：S2_6=15 分钟、S3_6=30 分钟、S0=30 分钟；order-timer 每 5 分钟扫描，很容易过期。
  - UI 验证前临时拉长：`start_apply_timeout_min=120`、`finish_confirm_timeout_min=120`、`s0_timeout_min=45`；
  - **验毕必须回改** `15 / 30 / 30 / interrupt=24` 并回读。

## 3. 截图（唯一可靠的可视通道）

```powershell
& $adb shell screencap -p /sdcard/_zr.png
& $adb pull /sdcard/_zr.png c:\zhaoren\.tmp-phone.png
& $adb shell rm /sdcard/_zr.png
```

- **禁止** PowerShell `>` 重定向二进制（会损坏 PNG）。
- 截图显示 460×1024，实际 1080×2400，换算比例 ≈2.347：`实际x=显示x*2.347`。
- **坐标必须现场校准，禁盲算（2026-12-10 实证）**：AppBrand 视口存在**动态 y 偏移**（实测一轮会话内出现过 y 方向偏移 209px：`实际y=显示y*2.347+209`），x 方向仍 ≈2.347。盲算 ×2.347 会导致 tap 落在错误元素上（如想点 tabBar 却触发上方卡片）。校准法：①先 tap 一个**已知显示坐标**的小元素，截图看实际触发了哪个元素；②由「预期显示坐标 vs 实际触发显示坐标」反推偏移量；③之后所有 tap 按修正公式换算；④HOME/am start/重进小程序后偏移可能变化，需重校准。
- 列表会滚动/回弹，**每次点击前先截图重新定位**，不要复用旧坐标。
- **连续截帧取证（抓"瞬间逐秒"类画面，2026-12-09 实证）**：宿主机 for 循环逐次 `adb shell screencap -p /sdcard/f_$i.png` + `Start-Sleep -Milliseconds 350`，60 帧约 21s；不要在设备 shell 内写 `$((i+1))`（会被 PowerShell 提前展开报 `unexpected operator`）。适用：静默求助倒计时逐秒、Toast 闪现、状态瞬时切换。拉帧用 `adb pull` 后逐帧 Read 读数字，不必分析全部帧。
- **校验写法（2026-12-09 修正）**：截图/点击的前台校验必须 `dumpsys window | grep mCurrentFocus | grep -q 'com.tencent.mm.*AppBrand'`；**仅 `grep -q AppBrand` 会命中后台残留窗口**，实测前台为证券直播仍放行（误截误点）。

## 4. 交互命令

| 动作 | 命令 |
|---|---|
| 点击 | `adb shell input tap <x> <y>` |
| 滑动/滚动 | `adb shell input swipe x1 y1 x2 y2 400` |
| 输入 | `adb shell input text 20000`（仅 ASCII/数字） |
| 删除 | `adb shell input keyevent 67`（可循环） |
| 光标到末尾 | `adb shell input keyevent 123` |
| 隐藏键盘 | `adb shell input keyevent 4` |
| 返回 | `adb shell input keyevent 4`（键盘弹出时第一次只收键盘） |
| HOME | `adb shell input keyevent 3` |
| 任务切换器 | `adb shell input keyevent 187` |

- 数字输入：输入后先 `keyevent 4` 收键盘，再点「确认」，否则会点到键盘。
- Toast 抓取：点击后 **600–800ms** 内截图，晚了就消失。
- `wx.showModal` 是系统弹窗，adb 可直接点（与 automator 不同）。
- **custom-tab-bar 独立渲染层 tap 无效（2026-12-10 实证）**：底部自定义 tabBar（含中央发布钮）是独立渲染层，`input tap` 注入事件只到达页面层——5 次实测全部穿透到下层页面卡片（想点「发布/切换 tab」却打开详情页）。tabBar 页切换与发布钮**需用户手动点击**或改走页面内跳转入口（如广场页引导卡）；`wx.showModal` 类系统弹窗不受影响。
- **连点测试必须真并行**：串行 `input tap` 每次约 1.8s，不算「<0.5s 连点」；用一条 shell 内并发：
  `adb shell "input tap x y & input tap x y & input tap x y & wait"`。
- **前台被抢**（股票/短视频/通话）时先用 `dumpsys window | grep mCurrentFocus` 判 `u0/u999`；恢复微信 = `am start -n com.tencent.mm/.ui.LauncherUI` → 双开选择器点「微信」(298,1973)；小程序入口用「发现→小程序→最近使用→体验版」。返回健用 `keyevent 4` 比点坐标稳。

## 5. 断网（#274/#277/#244 类）

```powershell
& $adb shell cmd connectivity airplane-mode enable
& $adb shell svc wifi disable
& $adb shell svc data disable
& $adb shell settings get global airplane_mode_on   # 应为 1
& $adb shell ping -c 1 -W 2 www.baidu.com           # 必须失败
```

- **只开飞行模式不够**：实测仍能 ping 通（Wi-Fi 保持连接）；必须再关 Wi-Fi + 移动数据，并用 ping 验证。
- 恢复：`cmd connectivity airplane-mode disable` + `svc wifi enable` + `svc data enable`，等 3–4 秒。
- 页面已缓存时切分类不会发请求；**必须「⋯ → 重新进入小程序」冷启**才会走失败分支。
- 服务页错误态实测约 **35 秒**才出现（「加载失败/网络异常，请重试」），不要 10 秒就判失败。

## 6. 切后台与恢复（#273/#250 类）

- 切后台：`input keyevent 3`（HOME）。
- 恢复小程序（实测最稳）：
  1. `input keyevent 187` 打开任务切换器；
  2. 点「找个人帮忙」小程序卡片；
  3. 若落在体验版启动页，点「前往体验版」。
- `monkey -p com.tencent.mm 1` 只会回微信聊天列表，不能直接回小程序；微信「发现→小程序→最近使用」也可能被广告/其他小程序干扰。优先用任务切换器。
- 体验版启动页会显示 **版本号/提交时间/描述**，这是确认手机是否真的在跑新版本的可靠证据。

## 7. 配置随动验证（#282/#285 类）

- 改配置：`scripts/tcb-exec.js` 更新 `admin_config(_id=global)`，必须回读。
- 客户端 `config_public` 只在 **小程序启动（bootstrap）** 拉取；改完必须「⋯ → 重新进入小程序」。
- `enums` 里的静态 `timeoutText` 不会自动跟随：S2_5/S2_6/S3_6/S3_5/S0 需在 `bootstrap.syncStatusText()` 重算（#282 已补 S0）。
- 验证顺序：改配置 → 重启小程序 → 打开目标页 → 截图对比 → 回改默认 → 再回读。

## 8. 证据回读（DB 侧）

```js
// scripts/tcb-exec.js
platform_event: { order_id/created_at } → 期望 type=safety_sos, level=P0
withdraw_record: { openid } sort created_at desc → 期望 status=processing
system_notice count: { to_openid: P, is_read: false } → 期望 0
```

- `system_notice` 已读字段名是 `read`（布尔），不是 `is_read`；count 用 `{ to_openid, is_read:false }` 会得到 0 的假象，先 `find` 一条看真实字段。
- 事件/记录查不到时，先放宽为「最近 20 分钟全表」再核对类型，不要立刻判失败。

## 8.5 支付 / 退款 / 评价激励回归（B1/B2 类，2026-12-08 实证）

- **支付是两级确认**：订单详情 `goPay` 弹窗（确认支付）→ 支付确认页 →「模拟支付」→「确认下单」弹窗（真正扣款）。连点测试要打在最后一级「确认支付」；AA 场景先勾选「AA费用承诺书」，否则 toast「请先勾选AA承诺书」。
- **B2 判据**：`pay_transaction` 仅 1 条 `type='pay'`（`PAY` 前缀）、`order_status_log` 仅 1 条 `mock_pay`、订单仅 S0→S2 一次；支付后详情页 S2 无「去支付」入口。
- **评价激励 fail-closed**：`admin_config` 四个 `eval_reward_*` 全 0 时 `grantEvalRewards` 直接 `disabled`，不发流水（页面仍显示评价成功）。验证前临时设 `eval_reward_user_fen/eval_reward_partner_fen=100`（信用分置 0），验后恢复 0。
- **流水前缀别混**：支付 `PAY`、评价奖励 `REW`、打赏 `TIP`、自助全退/后台争议裁决 `REF`、**取消协商 `cancel_confirm` 是 `RF` 不是 `REF`**。
- **种子造数**：克隆订单必须换 `order_no` 与 `pay_no`（两者均有唯一索引）；云库 `update` 是单文档语义，多 `_id` 批量软删要写 per-id `updates`，`$in` 一条只会改第一条。
- **取消协商时效**：`cancel_request.deadline = now + windowMin(默认 30 分钟)`；过期后 `cancel_confirm` 回 `oa_cancel_expired`，需先重设 `deadline` 再测。

## 9. 已知坑清单

1. adb 路径：用开发者工具自带；`unauthorized` 先让用户点允许。
2. PowerShell 会把 adb stderr（daemon starting）当错误显示，退出码仍可能是 0。
3. 截图坐标换算 460→1080（×2.347）；页面滚动后必须重新定位。
4. 提现输入：先 `keyevent 123` + 多次 `67` 清空，再 `input text`。
5. 飞行模式不等于断网（见 §5）。
6. 体验版是否更新，看启动页版本号，不看后台「上传成功」。
7. 夹具 15 分钟会过期；先拉长配置再测，验后回改。
8. 手机真号 openid ≠ `test_partner_001`；夹具要改 `partner_openid`。
9. 消息页未读角标：#264 已修（`6355ced9`，v1.6.39 起）——通知页标记已读返回后角标应即时 −1/归零；若仍 stale（需切 tab）按回归缺陷登记。
10. 即时 SOS 会真实落 P0；静默求助倒计时需切后台 ≥10 秒再回。
11. **造数必须显式指定 32 位字符串 `_id`**：`{ insert }` 不带 `_id` 会生成 ObjectId，而全链路按字符串 `_id` 查（`_id: {$in:[hex]}`），详情页会报「网络异常」且上架列表点进去空白。用 `crypto.randomBytes(16).toString('hex')`；`order_no`/`pay_no` 有唯一索引，克隆必换。
12. **评价页滚动会误提交**：底部「提交评价」占满屏宽，`input swipe` 起点落在按钮上会被吞成点击（真机实测误提交 5 星）。滚动一律从页面中部（y≈1200）起手，且提交后立即回读 `evaluation`/订单状态确认。
13. **`am start` 冷启动丢页面栈**：体验版经 `am start AppBrandUI00` + 双开选择器进入会回到首页，不能用于验证 onShow 恢复；任务切换器恢复才是保栈路径，但第三方 App（证券/头条直播）会抢前台，需先 `am force-stop` 再抢时间窗。
14. **chooseMedia 上传窗口 <2s**：完毕确认的「上传中」乐观态只在系统选择器弹出到返回小程序之间，截帧难命中；用「提交后按钮消失 + `finish_apply` 流水唯一」等价证明，并在台账标注瞬时态未直采。
11. **静默求助测试是真实触发而非纯 UI**（2026-12-09 实证）：倒计时归零会自动写 `platform_event(P0 safety_sos, sub_type=silent)` + `safety_report(status=active)` + 订单 S3→S3.5 + `help_flag=true`。测前向用户说明；测后清理：业务接口 `safety-report resolve` 只允许**发起人本人**（发起人≠当前 OPENID 时返回 `sr_resolve_not_reporter`），此时按测试清理直改库——订单复位 S3、清 `help_flag`/`interrupted_*`，P0 事件与 safety_report 按 `_id` 点名软删，回读 `status=active` 应为 0。
12. **第三方 App 抢前台**（今日头条直播/银河/工行）：`am force-stop <包名>` 逐个清，清完立即复查 `mCurrentFocus`，可能连续多个 App 接力抢前台。
13. `platform_event` 的 `order_id` 在**顶层不存在**（在 `payload.order_id` 里），按顶层 `order_id` 过滤会得到空数组——查事件用 `type` + 时间窗，或查 `payload.order_id`。
14. **锁屏/休眠会静默吞掉 adb 操作**（2026-12-09 实证）：先 `dumpsys power | grep mWakefulness`、`dumpsys window | grep mCurrentFocus`；`KEYCODE_WAKEUP` + `wm dismiss-keyguard` 无效则请用户解锁，禁猜密码；冷启后可能回到上次页面（如发布需求），需 back→我的→订单动态→查看→进行中→目标单。
15. **双开微信冷启路径**（vivo V2241HA）：`am start -n com.tencent.mm/.plugin.appbrand.ui.AppBrandUI00` → 分身选择器（左 u0 主微信=测试20260912-1，右 u999 Ⅱ·微信=耍伴测试20260912-1；右选项点击约 device(751,2052)）；也可点桌面「Ⅱ·微信」图标(约 655,816) 再 发现→小程序→体验版图标→keyevent 4 回启动页→「前往体验版」。
16. **后台改配的真机取证**：配置类改动需新版体验版（旧包缺 CLOUD_MAP）；回归用“阈值之间”偏移点位（S2 单临时改 location 至 200m<距离<新阈值），冷启动后看按钮态；验后恢复 admin_config 与订单原地点并回读（详见技能 `zhaoren-frequent-flows` 流程 11）。

17. **adb 盲点命中率低时立即停手交用户**（2026-12-13 实证）：小程序列表滚动位置与截图存在不同步，按比例换算的 tap 坐标连续 2 次落到相邻卡片（点进无关老订单）。纪律：连续 2 次点错即停止盲点，改为「请用户手动点 + 我负责截图与 DB 取证」；前台校验仍须与 tap 写在同一命令。
18. **拍摄预览页原图无水印属设计**（2026-12-13 实证）：水印在「确认上传」时才 canvas 叠加（order-detail.js「确认上传: 叠水印(失败禁传) → 上传」）。核水印要等确认上传后在详情「履约留痕」点开大图，或回读 `service_start_evidence.watermark.lines`（应 5 行：角色 / 订单号 / 地点 / 坐标±精度 / 秒级时间）。
20. **时延类真机取证**（2026-12-22 P3-73 实证）：①基准禁取 `tcb nosql execute` 启动前——CLI 单次调用自带 5~7s（`insertCostMs=6263ms`），会把秒级到达误判为 6~9s；用 CLI 返回时刻或帧时间戳对照，隔离实测 watch 推送/渲染 ≈0.1s。②AppBrand 无 uiautomator 文本树，文本取证只能截图读图（或 DB 回读）。③手机来电/第三方 App 会抢前台致误触——测时延/实时类项目把手机操作交用户手动，AI 只做只读截屏 + DB 取证，不盲点。
19. **订阅授权弹窗只在单项确认点击时弹**（2026-12-13 实证）：进聊天页不会自动弹；挂载点 `miniprogram/utils/confirm-flow.js:151`（confirmItem）。「四项一键全部确认」在 showModal 回调内调授权，微信会静默拒绝。真机验授权请让用户点四确认清单里**某一行的「确认」**。

## 10. 收尾清单

- 回改配置：`s0_timeout_min=30`、`start_apply_timeout_min=15`、`finish_confirm_timeout_min=30`、`interrupt_timeout_h=24`，回读确认。
- 回改信用分（若临时调低）。
- 回改评价激励（`eval_reward_user_fen/user_credit/partner_fen/partner_credit` 全部归 0），回读确认。
- 夹具清理：按 `_id` 点名软删（每条 update 对应一个 `_id`），回读 `is_deleted=true`。
- `node scripts/test-order-tool.js cleanup` → 回读 `remaining=0`。
- REGISTRY 回填状态（已验证/未通过/部分验证）+ 证据 + 日期；CHANGELOG 追加；docs commit。
- 删除工作区 `.tmp-phone.png` 与 `.tmp-*.js`。

## 11. 支付/补付类真机验证（2026-12-13 P3-72 实证）
- 服务端配置缓存：`admin-action` / `payment-mock` 的 `getConfig` 进程内 **5 分钟 TTL**。临时打开总闸（如 `real_pay_enabled=1`）后立刻点按钮可能仍读旧值（表现为「模拟支付阶段不开放…」）→ **提前开闸**或等 TTL 再点；属缓存不是缺陷。
- 结果弹窗会挡住操作区：加时确认后 `chat-notice` 会弹「对方已同意加时」，此时点「去补付」无效 → 先点「知道了」关弹窗再操作；点击后不以 toast 为准，**必须 DB 回读**（订单金额/分账/`pending_extend_pay.status`/`pay_transaction` 新流水）。
- e2e 造数脚本坐标一致性：`tests/e2e/a4-device-modify.js` 的 `buildS2` 与 `ext` 阶段默认经纬度不同（北京 vs 成都），不同步会报 `oa_start_apply_too_far`；用 `ORDER_LAT/ORDER_LNG` 同时覆盖两处。
- e2e 打开详情页参数是 `?orderId=`（不是 `?id=`）；写错会静默 SKIP 且不报错。

## 12. Toast / 时延抓帧取证 + 同名夹具核对（2026-12-23 通知时效 L0 实证）

- **同步抓帧法**：宿主 PowerShell 后台循环 `adb shell screencap -p /sdcard/fN.png` + `adb pull`，每帧记录宿主 `Date.now()` 与帧序号（每帧约 0.6~1.5s，持续 30~40s）；**先启动抓帧，再用 CLI 写库**；结束后对相邻帧做像素差（>1% 记为变化帧）定位 toast 出现/消失，再 Read 变化帧读图确认文字。注意留足窗口：`CLI 写库时长(5~7s，偶发超时重试 25s) + 轮询周期(10s) + 余量`。
- **时基口径**：toast 延迟用「CLI 返回时刻 → 出现帧时间戳」表述，并注明写入落在 CLI 末段；`tcb nosql execute` 启动前时刻不可作基准。
- **同名夹具防误点（高频坑）**：两笔标题相同的测试单（如 `TEST…N1`/`TEST…N2`）在订单列表里极易点错——**插通知前必须 `adb screencap` 核对聊天页系统消息里的订单号**（聊天页灰字「订单已创建(<订单号>)…」是前端拼接的伪消息，不在 `im_message` 表里，DB 查不到）；用户口述「已在 N1 页」不可作为放行依据，以截图为准。若页不对，当轮作废并先删掉已插通知。
- **测试通知/夹具清理**：`system_notice` 按精确 `body`（或 `_id`）逐条删并回读 `count=0`；`tcb nosql execute` 的 QUERY 在大结果集/带 `$in`+`$regex` 过滤时不可靠（delete 返回 status=0 实际未删），批量分析改用 `cloudbase db nosql dump` 落本地 NDJSON 解析，再按精确 `_id` 删；**dump 文件含敏感字段（如密钥明文）用完立即删除**。夹具订单用 `node scripts/test-order-tool.js cleanup` 回读 `remaining=0`。
- **抓帧晚于写入只能给上界**（2026-12-27 P3-73 3d/3e 实证）：本轮两次因「先 `tcb nosql execute` 写库、后起抓帧」导致首帧已含结果，只能报「≤N s」的上界；须重做一次「先起抓帧 4s → 再写库」才能给出干净区间（3d 得 T1+0.69s 无 → T1+1.31s 有；3e 得 T1+0.23s 无 → T1+0.89s 有）。凡结论要写进台账的时延数字，必须来自「先帧后写」的干净区间。
- **并发写 `ts.log` 会报 IOException**（2026-12-27 实证）：后台抓帧脚本 `Add-Content ts.log` 与主进程读同文件冲突（`正由另一进程使用`），属无害噪声，脚本仍会跑完；排障时勿把它当抓帧失败。避免方式：抓帧脚本只写帧文件，帧→时间戳映射最后一次性落盘。
- **页面身份以页头 + 底部按钮特征核对，用户口述不作放行依据**（2026-12-27 实证，连续 3 次误判）：口述「已在需求详情页」实际抓到「订单详情」/「我的订单」列表 → 夹具操作全部作废。判别特征：**需求详情**页头「需求详情」+ 底部「修改需求 / 取消需求」；**订单详情**底部「紧急求助 / 安全报备」；列表页无上述按钮。不符合即当轮作废，先回退重进再抓帧。
