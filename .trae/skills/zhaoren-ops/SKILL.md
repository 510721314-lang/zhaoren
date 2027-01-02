---
name: zhaoren-ops
description: 找人帮忙小程序运维与提审前补丁. Use when the user asks for 云函数部署、openid 映射、身份双角色（user+partner）适配、支付确认页权限、system_notice 通知补全、order_id 支持 ORD 单号、init-db quick_check/lookup、待支付/待履约按钮按 role 过滤、身份粘性存储、控制台云端测试 mock_openid、cloudbase aggregate 链式坑、init-db seed/env 隔离. Do not use for 真实微信支付接入 / SMS SDK / 订阅消息（需资质）.
---

# 找人小程序运维 & 提审前补丁

冻结根 `<workspaceFolder>`. env `cloud1-d9gkefwcp5c777088`. AppID `wxbc4a4afacdf234f5`.

## 核心身份

- A（发单人主测）：`oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c`
- B（耍伴测试）：`test_partner_001` → 对应 openid 用 init-db lookup 查
- init-db lookup 脚本：`{"action":"lookup","nicknames":["昵称1","昵称2"]}`

## 可执行脚本

### deploy.ps1 — 部署云函数
```powershell
& "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat" cloud functions deploy `
  --env cloud1-d9gkefwcp5c777088 --names <fn1,fn2,...> `
  --project c:\zhaoren --remote-npm-install
```

### syntax-check.ps1 — 全量语法校验
```powershell
$files = Get-ChildItem -Recurse cloudfunctions -Filter "index.js"
foreach ($f in $files) { node --check $f.FullName }
```

### git-push.ps1 — 带重试 push
```powershell
for ($i=0; $i -lt 5; $i++) {
  git push origin master 2>$null; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep 5
}
```

### tcb CLI 速查（2026-11-16 实证）
```powershell
$tcb = "C:\Users\DC\AppData\Roaming\npm\node_modules\@cloudbase\cli\bin\tcb"
$env = "cloud1-d9gkefwcp5c777088"

# 登录（推荐 API 密钥，device/web 流程轮询 tcb_refresh 会超时）
node $tcb login --apiKeyId <SecretId> --apiKey <SecretKey>

# 部署云函数（必须有 package.json 声明依赖；--install-dependency true 云端装依赖）
"y" | node $tcb fn deploy <fn> --env-id $env --force --install-dependency true --runtime Nodejs16.13

# 调用云函数
node $tcb fn invoke <fn> --env-id $env

# 查看函数详情/日志
node $tcb fn detail <fn> --env-id $env
node $tcb fn log <fn> --env-id $env
```
> 注意：`tcb fn deploy` 交互确认用 `"y" |` 管道自动应答；`cloud.openapi.*` 类函数 CLI 调用必返 -501001（无小程序上下文），需小程序端触发才能验通道。
> 环境参数各子命令**不统一**：`fn deploy/invoke/detail/log` 用 `--env-id`，`fn list` 仅认 `-e`（`--env` 报 `unknown option`，2026-11-16 实证）——报 unknown option 时先 `tcb <子命令> -h` 核对参数名。

## 后端坑位（必记）

| # | 坑 | 根因 | 修 |
|---|---|---|---|
| 1 | CloudBase 不支持 `.where(cond).aggregate()` | SDK 链式调用返回 null | 改 `.aggregate().match(cond)` |
| 2 | openid.js 不进函数 zip | 函数独立打包，_shared 不打包 | 复制进每个函数目录 + `require('./openid')` |
| 3 | admin 后门 prod 下失效 | `config.env===prod` 时强制忽略 mock_openid | 加条件 `!!mock_openid \|\| config.env!=='prod'` |
| 4 | system_notice 通知需对双方都写 | 通知只写发起人一侧 | 支付/退款写双方；评价只写 B；催促只写 partner |
| 5 | ORDER_ID_ACTIONS 需同步加 | 新 action 没进列表会被正则拦截 | 加 action 时同步更新列表 |
| 6 | order_id 格式校验 | 云函数只认 32 位 hex，用户易贴 ORD 单号 | 统一 resolveOrderId：先验 hex，否则查 order_no 反查 |
| 7 | init-db seed 幂等 | 重复跑会覆盖 | seed 加 `env:"dev"` 过滤只补不覆盖 |
| 8 | config_set 扩展事件键无 A/B 风险 | 自动种子按 action 粒度生成 | 新增事件键（如 scene_reorder/scene_option_reorder）不产生新 diff，可放心扩展（2026-10-13 实证） |
| 9 | 一次性云端数据操作无 CLI 通道 | CLI 不能远程调云函数 | 经 admin-web 网关（X-Admin-Key，check-heartbeat 同款）逐次调用管理动作；脚本每步后重读实际状态重算（自愈），兼容 gateway_timeout（写可能已生效）；示例 `.tmp-tcb/scene-order-migrate.ps1`（2026-10-13 场景顺序迁移 15 次实证） |
| 10 | 云函数超时改不动 / 网关先超时（2026-11-07 实证） | ① CLI `cloud functions deploy` **不应用** `config.json` 的 `timeout`（部署后 `tcb fn detail` 仍显示平台默认 3s）；② admin-web 网关 `GATEWAY_HARD_TIMEOUT_MS=3000 / PROXY_TIMEOUT_MS=2500`，经网关调用 >2.5s 必回 504（写可能已完成，前端只见超时） | ①改超时：`config.json` 加 `"timeout"` **且** 在 `cloudbaserc.json` 登记同名条目（`timeout/runtime/handler`），再 `tcb config update fn <name> -e <env>` 推送，最后 `tcb fn detail` 回读「超时时间(S)」实证；②大批量造数（如 `zz-seed-orders` `per=100` 满批）**走微信开发者工具「云端测试」面板**，不经网关 |
| 11 | tcb CLI device/web 登录轮询 `tcb_refresh` 超时（2026-11-16 实证） | device 流程能生成授权链接+用户码，但后续轮询 `https://iaas.cloud.tencent.com/tcb_refresh` 超时（即使 Node.js fetch/Invoke-WebRequest 直连该端点返回 200，tcb CLI 内部 HTTP 客户端仍超时）；web 流程同理无输出 | **直接用 API 密钥登录**：`tcb login --apiKeyId <SecretId> --apiKey <SecretKey>`（密钥从 console.cloud.tencent.com/cam/capi 获取），一步到位不依赖浏览器授权和轮询 |
| 12 | `cloud.openapi.*` 通道诊断必须小程序端触发（2026-11-16 实证） | CLI/控制台调用含 `cloud.openapi` 的云函数返回 `-501001 invalid wx openapi access_token`，**不是通道问题**——`cloud.openapi.*` 仅在小程序端 `wx.cloud.callFunction` 触发的云函数中鉴权成功，CLI/控制台/定时器触发无小程序用户上下文必报 -501001 | 诊断通道状态必须**从小程序端触发**（模拟器 Console 执行 `wx.cloud.callFunction({name:'探针'})` 或 miniprogram-automator）；`-501001`（鉴权层）≠ `-604101`（通道层），请求到达 access_token 校验环节说明通道已通 |
| 13 | 新云函数部署缺 `package.json` 致 `Cannot find module 'wx-server-sdk'`（2026-11-16 实证） | 云函数目录无 `package.json` 时，`--install-dependency true` 不知装什么依赖，云端无 `wx-server-sdk` | 每个云函数目录必须有 `package.json` 声明 `"dependencies": {"wx-server-sdk": "latest"}`；部署参数是 `--install-dependency true`（**不是** `--remote-npm-install`）；Node22+ 不支持云端安装需本地装好随包上传 |
| 14 | **tcb CLI 部署不上报 `config.json` 的 `permissions.openapi` 给微信后台**（2026-11-17 实证，-604101 根因） | `tcb fn deploy --install-dependency` 只上传代码文件，不触发微信后台的 openapi 权限登记；`security.msgSecCheck` 因默认放行侥幸通过，`subscribeMessage.send` / `phonenumber.getPhoneNumber` 等非默认放行接口返 `-604101 function has no permission` | **凡用 `cloud.openapi.*` 的云函数，部署通道必须是微信开发者工具 CLI**（`--remote-npm-install`），禁用 `tcb fn deploy`。部署后从小程序端调探针验 `errCode===0`；`msgSecCheck` 通≠通道全通，必须验目标接口本身 |
| 16 | **数据库安全规则不支持 `auth.openid in doc.<数组字段>` 查询子集判定**（2026-12-22 P3-73 实证） | 小程序端引擎对 `participants` 数组规则 4 种查询形态全 `Permission denied`（无过滤 / 实值 / `'{openid}'` / `_.in(['{openid}'])`）；CloudBase security-rules 文档为 database_v2 语境，小程序端不适用 | 改**标量双字段**：写入时冗余 `p0/p1`（双方 openid），规则 `doc.p0 == auth.openid \|\| doc.p1 == auth.openid`，查询 `_.and([{conv_id,is_deleted:false}, _.or([{p0:'{openid}'},{p1:'{openid}'}])])`——get/watch init/`_.or` 推送均实证通过（watch 支持 `_.or`+`_.and` 组合）；存量须脚本回填，写入点全部补齐（含 `send_kefu`/`kefu_conv_reply`） |
| 17 | **admin-action `getConfig` 进程内 5min 缓存**（2026-12-22 实证） | 直接改 DB 后管理端/云函数仍读旧值 5 分钟，表现为「配置不生效」 | 临时开闸（如 `watch_enabled=1`）后需等 TTL 或重启小程序；验证口径写明「重启生效」，勿宣称热更新 |
| 15 | **tcb 登录态恢复口径 + KEY 文件路径迁移**（2026-11-17 实证） | 网页授权设备码有效期短（授权慢一拍即「设备码已过期」）；KEY 文件随机器/用户迁移换路径（旧 `C:\Users\Administrator\Desktop\项目备份文件\zhaoren-bak\KEY\admin-key-20261009.txt` 已失效；现 tcb CLI 密钥登录 KEY＝`C:\zhaoren_key\KEY\腾讯云 API 密钥登录.txt`，仅记路径不读内容）；CLI 提示「您已登录，无需再次登录」会短路 `login --key` | 恢复顺序：①网页授权 `tcb login`（弹出后尽快确认）→②切密钥登录先 `tcb.cmd logout` 再 `tcb.cmd login --key` 交互粘贴（禁命令行传参，见 powershell-windows-traps 陷阱 13）；核验用只读 `tcb env list`；溯源「是否本人操作」＝audit_log `device` 字段（真机型号指纹）+ config_history 留痕链（直写 DB 无留痕） |

## 前端坑位（必记）

| # | 坑 | 根因 | 修 |
|---|---|---|---|
| 1 | identity 被 fetchUser 重置 | fetchUser 没读 storage 缓存 | `wx.getStorageSync('current_identity')` 优先 |
| 2 | "去支付"按钮全显 | S0/S2/S3/S5 操作区没按 role 过滤 | wxml 加 `wx:if="{{role === 'user'}}"` / `wx:if="{{role === 'partner'}}"` |
| 3 | 概览卡片跳错页 | item_type 没区分 order / demand | item_type 路由：order→order-detail，demand→demand-detail |
| 4 | 已终态订单进概览 | 没过滤 S6/S7/S10.5 | 概览只保留活跃状态（S0/S1/S2/S2_5/S3/S3.5/S4/S5） |
| 5 | bottom-sheet 已替换 wx.showModal | 但还有其他弹窗残留 | 全局搜 `showModal` + 4 字符 confirmText 兜底 |

## system_notice 通知覆盖（14 个状态转移点）

| # | 触发 | 写 cloud function | → 谁 |
|---|------|-------------------|------|
| 1 | 抢单 accept | order-create | → A（用户） |
| 2 | 支付成功 S0→S2 | payment-mock | → B |
| 3 | 开始履约 S2→S3 | order-action | → A |
| 4 | 提交里程碑 | order-action | → A |
| 5 | 履约完成 S3→S5 | order-action | → A |
| 6 | 部分确认 S3.5→S4 | order-action | → 对方 |
| 7 | 比例确认 S4→S5 | order-action | → 对方 |
| 8 | 发起改期 | order-action | → 对方 |
| 9 | 确认改期 | order-action | → 发起人 |
| 10 | 拒绝改期 | order-action | → 发起人 |
| 11 | 恢复履约 S3.5→S3 | order-action | → 对方 |
| 12 | 取消订单 | order-action | → 对方 |
| 13 | 退款 | payment-mock | → 双方 |
| 14 | 评价 S5→S8 | evaluation-submit | → B |
| 15 | 催促 nudge_partner | order-action | → B（10min 频控） |
| 16 | 定时器超时改期拒绝 | order-timer | → 双方（还没加） |

## order-id 兼容 ORD 单号

统一 `resolveOrderId`：
```js
async function resolveOrderId(rawId) {
  if (/^[0-9a-f]{32}$/.test(rawId)) return rawId;
  // 订单号两种形态并存: 新=18 位纯数字(2026-10-21 起); 旧=ORD+yyyymmdd+hex
  if (/^\d{16,20}$/.test(rawId) || /^ORD\d+$/.test(rawId)) {
    const r = await col('order_main').where({ order_no: rawId }).limit(1).get();
    return r.data[0]?._id || null;
  }
  return null;
}
```

## init-db 运维查询

```json
{"action":"lookup","nicknames":["昵称"]}
{"action":"quick_check"}
{"action":"check_pp","openid":"xxx"}
{"action":""}   // 空事件 = 创建集合 + 索引 + seed
```

> 2026-10-22 起 `quick_check` 已纳入 `ADMIN_ACTIONS`：云端测试面板无登录身份会返 `idb_forbidden`，请改走 admin-web 网关 `init_db`（带 `X-Admin-Key`）或 `scripts/tcb-exec.js` 只读查库。

## 安全加固后的运维变更（2026-10-01）

1. **generate_admin_web_key bootstrap 已封死网关路径**：`admin_web_key` 为空时网关代理因 fail-closed 无法生成（防竞态抢注，属预期）。首次生成必须走**微信开发者工具云端测试面板**，身份为真实 OPENID 且 `admin_openids` 为空（bootstrap 语义：首位调用者自动成为管理员）。key 仅一次明文返回，不落日志——**立即复制保存**。
2. **force_set_env 需二次确认**：必须带 `confirm:true` + `reason`，且调用者为 `admin_openids` 白名单（或网关代理带 X-Admin-Key）。写 platform_event 留痕。4h 自动回滚 prod 保留。
3. **set_env 已补管理员白名单**：prod 禁切 dev 依旧，非管理员一律拒绝。
4. **password_login 防爆破**：连续 5 次密码错误锁定 10 分钟（`pwd_lock_until`），期间正确密码也拒绝；账号不存在与密码错误统一返回「账号或密码错误」防枚举。
5. **紧急联系人 30 天频控**：`user_account.emergency_changed_at` 起算，30 天内再次变更被拒（返回下次可改日期）；首次设置不受限。
6. **IM 内容安全降级消息补审**：`im_degraded_list`（admin-action，网关通用代理可达）列出 `sec_degraded:true` 消息供运营人工判定。
7. **实名 mock 通道锁死 dev**：`simulate_realname` / `submit_realname`(mock 人脸) 仅 dev 可用；prod 任意真实用户也不可模拟实名。真机演示实名需临时切 dev（force_set_env）。

## admin-web 部署关键坑（2026-10-01 踩坑记录）

**`cloud functions deploy` 全量部署不会上传 `public/` 静态资源！** 前端重新构建后必须两步：
```powershell
# 1. 全量部署代码(index.js 等)
cli.bat cloud functions deploy --env <env> --names admin-web --project C:\zhaoren --remote-npm-install
# 2. 增量补传 public(关键! 否则首页/资源全部 404)
cli.bat cloud functions inc-deploy -e <env> --path C:\zhaoren\cloudfunctions\admin-web --file public --project C:\zhaoren
```
验证：`GET https://<网关>/` 应返回 HTML（`<!doctype html>`），`GET /assets/index-*.js` 应 200 且体积正常。
症状：首页返回 `not found: /`（serveStatic 404）、所有 hash 资源 not found，但 `/api` 代理正常。
排查辅助：`cli.bat cloud functions download -e <env> -n admin-web -p <dir>` 可核对云端实际文件（需 IDE 正常）。

## 区域联营只读巡检与健康口径（2027-01-02 沉淀）

- **只读健康接口**：`admin-action.region_timer_status` 读取 `admin_config.region_timer` + `region_timer_state`，返回 `config(version/enabled/dry_run/gray_regions/scope_limited/tasks)`、`state(heartbeat_at/last_run_at/last_status/last_summary/retry_queue_len)`、`health(ok/heartbeat_age_ms/checks/warnings)`；无 PII、零写库。
- **权限与作用域缺一不可**：`admin_scope.js` 放行 6 个看板角色（P_OPS/P_AUDIT/R_ADMIN/R_OPS/R_REVIEW/R_FINANCE）；无 scope 返回 `scope_fail_closed`，非放行角色 `scope_forbidden`；平台角色返回全部启用区域（`scope_limited=false`），非平台角色仅返回 `adminScope.region_ids` 交集（`scope_limited=true`，无交集 fail-closed 空集）。只做角色放行不做数据作用域过滤＝跨区泄露。
- **服务端 health 7 项 checks**（与 `scripts/check-region-timer.js` 必须同口径）：`heartbeat_fresh`(≤30min)、`no_run_drift`(`last_run_at===heartbeat_at`)、`last_status_ok`、`no_errors`、`no_retry_queue`、`retries_no_dead`、`retries_no_dropped`；`retries.requeued>0` 只记 `warnings:['retries_requeued:N']` 不改变 `health.ok`。由服务端 `ctx.now` 计算，禁止前端用本机时钟判定健康。
- **前端健康卡**：`RegionOpsCenter.vue` 只用服务端 `health.ok/heartbeat_age_ms/warnings/checks`；展示作用域提示、刷新按钮、黄色「健康（有提示）」与异常项中文明细（7 项映射）；调用走 `api/admin.js` `READ_ONLY_ACTIONS`（504 安全重试）。
- **自检脚本**：`scripts/check-region-timer.js` 默认只读巡检 + `--expect-p0l9`（B1~B7/D3-D4、夹具语义、业务集合零写入 `settlement_statement/ledger/adjustment/export_task`、报告用 `payload.region_id` 点路径过滤）；新增/调整健康口径时同步改服务端 action、CLI 脚本与两边正常/异常单测。
- **测试与 A/B**：`admin-action-region-ops.entry.test.js` 至少覆盖无权限 fail-closed、两个区域角色隔离、平台角色全量、scope_limited、零写库、非看板角色拒绝、正常/异常健康判定；新增 admin-action 导致 A/B 枚举差异时在 `_shared/ab_equivalence.js` 登记 `auto_<action>` 为 KNOWN_EVOLUTION 并注释守护测试。

## 遗留（下一阶段）

1. order-timer 改期 2h 超时自动拒绝需通知双方
2. pause_service（S3→S3.5）中断需通知对方
3. 真实微信支付接入
4. SMS SDK 替换 user-login mock
5. 订阅消息（需微信资质）
6. privacy checkin（app.json __usePrivacyCheck__ + requiredPrivateInfos）
7. console.log 全量清理（prod 用 logger 门控）
8. admin_openids 确认真实 openid 已配置
9. 6 低频函数超时调 8s
10. 法律文档页面（用户协议/隐私政策）

## 真机验证路径

用户机（A）：发单 → 四确认 → 支付 → 改期/取消/评价
耍伴机（B）：抢单 → 开始履约 → 里程碑 → 履约完成 → 被评价
双方身份切换：进"我的"顶部身份卡，storage 粘住
消息中心：进"我的" → 🔔 消息通知；任何状态转移触发 toast + 红点
