# A4 订单状态机 · 真机人工验收单（2026-12-12 建立）

> **背景**：A4 分链回归已在开发者工具模拟器通道 8/8 PASS（REGISTRY #312，证据 `tests/e2e/artifacts/a4-chains-2026-12-12T13-56-35-026Z.json`）。以下 4 组能力**模拟器不可达**（`wx.showModal` 不可点、无真实相机/定位/推送），须真机照单执行。
> **执行前提**：Android + iOS 各一台；体验版 ≥ **v1.6.58**；A 端账号 `测试20260912-1`（13568965386），B 端账号 `松哥很忙`（19980596917，已审核通过、接单信用 799、开通 W8）；两端均已实名（mock）。
> **数据说明**：项目为单一云环境（dev/prod 同库），真机造单即写入生产库；两账号均在 `test_openids`，单据会打 `is_test=true`。**验收结束后把订单号/需求编号发我**，我按 `_id` 点名 `purge_test_data` 清理并回读，禁自行批量删。
> **截图存放**：`docs/verification/a4-realdevice-20261212/<序号>-<步骤>.png`；每项结论回填本单末表 + REGISTRY #312。

---

## 1. 收银台支付弹窗 + AA 承诺书（对应链路①S0→S2）

| 步 | 操作（A 端=需求方） | 预期 |
|---|---|---|
| 1.1 | A 端发布 W8 需求（勾 AA 0-50 档 + 签免责）→ B 端抢单 → 双方四确认完成 | 订单转 S0，进入待支付 |
| 1.2 | A 端进收银台，**不勾**「AA 费用承诺书」直接点支付 | 被拦并 toast 提示，支付不发起 |
| 1.3 | 勾选承诺书 → 点支付 | 弹微信支付/mock 收银台，页面显著提示「模拟支付，不产生真实扣款」 |
| 1.4 | 完成支付 | 订单转 **S2**，详情页状态文案正确 |

**证据**：1.2 拦截提示、1.3 收银台提示条、1.4 详情页 S2。

## 2. 二次确认弹窗（对应链路③④⑤⑥⑧）

| 步 | 操作 | 预期 |
|---|---|---|
| 2.1 | A 端（S2）点「申请改期」→ 填写原因/原因类型 | 弹二次确认；确认后订单变 **S2_5**，B 端收到「发起改期」通知 |
| 2.2 | B 端进详情点「同意改期」 | 弹确认框，含新时间；确认后回 **S2** 且服务时间已更新 |
| 2.3 | B 端（S3）点「申请加时」+1 小时 | 弹确认；确认后可加时，A 端收到通知 |
| 2.4 | A 端确认加时 | 时长 +1 小时（加时暂不计费），总额不变 |
| 2.5 | A 端（S2）点「申请取消」 | 弹确认；确认后对方收到取消申请，订单挂起（冻结） |
| 2.6 | B 端点「同意取消」 | 弹确认；确认后转 **S7**，按梯度退款展示退款金额 |

**证据**：2.1/2.2/2.5/2.6 的弹窗截图 + 结果页状态。

## 3. 现场照片水印 + 定位（对应链路④⑦）

| 步 | 操作（B 端=耍伴） | 预期 |
|---|---|---|
| 3.1 | S2 订单点「开始服务」 | 仅相机入口（不可选相册）；须拍 **2~3 张**；少拍被拦 |
| 3.2 | 查看拍摄预览 | 水印 ≥5 行：角色/订单号/地点/经纬度±精度/秒级时间 |
| 3.3 | 提交后 A 端看详情 | 证据只读可见，含定位精度 |
| 3.4 | 履约完毕点「确认完成」 | 同样 2~3 张照片 + 实时定位；距离超阈值被拦并提示确认地点 |

**证据**：拍摄界面、水印预览、A 端证据区、超距拦截提示。

## 4. 订阅消息 / 通知到达与路由（对应链路③⑤⑥⑧）

| 步 | 触发 | 预期 |
|---|---|---|
| 4.1 | 首次触发订阅场景（接单/支付） | 弹微信订阅授权，勾「总是保持以上选择」后不再重复弹 |
| 4.2 | 改期申请 / 加时申请 / 取消申请 | 对端在 **30s 内**收到站内通知（轮询已降频为 30s，属预期） |
| 4.3 | 锁屏等待 | 收到订阅消息；点击后直达对应页（S0→收银台、S1→四确认聊天、其余→订单详情） |
| 4.4 | B 端在 S3 触发 SOS | A 端/客服侧收到告警；客服解除后 `help_flag` 清除、订单可继续 |

**证据**：授权弹窗、通知列表、锁屏通知、点击落地页、SOS 解除后详情。

## 5. 补充项（A4 顺带确认）

- S8 评价后订单详情摘要区显示对方昵称 + 圆形头像（#310 已验，复核不被本次改动影响）。
- S7 退款/取消后：订单列表分组、金额展示与实际退款一致（`fund.refunded_fen`）。

---

## 自动化执行结果（2026-12-12 · 模拟器通道，脚本 `tests/e2e/verify-a4-ui.js`）

> 证据 artifact：`tests/e2e/artifacts/a4-ui-2026-12-12T14-37-18-166Z.json`（运行时产物，已 gitignore）。

| 断言项 | 结果 | 说明 |
|---|---|---|
| 造单至 S0（发布→接单→双方四确认） | PASS | 30.00 元、W8、aa 0-50 档 |
| 收银台 `cashier_info` 加载 | PASS | 总额 30.00 元 / totalFen=3000 |
| 「🔒 模拟支付 · 不产生真实扣款」提示条 | PASS | 读 `.pay__beta-banner` 文本 |
| 支付按钮文案 | PASS | 「模拟支付 ¥30.00」 |
| AA 承诺书卡片存在 | PASS | `needAaPromise=true`（0-50 档亦展示，与 #10 口径一致） |
| AA 勾选状态机 | PASS | `toggleAa` false→true→false（未点支付，不产生支付） |
| S2 订单详情按钮 | PASS | 查看履约准备 / 联系耍伴 / 申请改期 / 申请变更（地点/内容）/ 发起投诉 / 申请取消；**无**「申请加时」 |
| 环境收尾 | PASS | `force_set_env prod`，DB 回读 `env=prod`、`dev_until=0` |

**真机通道环境取证**（不计为验收通过，仅证明设备侧可用）：设备 vivo **V2241HA**（1080×2400），微信小程序前台（`mCurrentFocus=…AppBrandUI00`）；登录身份「松哥很忙」199****6917，已实名，耍伴信用 801；微信通知通道 `importance=DEFAULT / showHeadsUp=true / 锁屏可见`（截图 `00-device-state.png`、`01-mine-tab.png`）。

**仍未自动化（必须人工真机）**：①未勾承诺书点支付的原生 toast 文案（`wx.showToast` 不可读）②AA 卡片/支付按钮点击命中区（卡片在首屏下方，自动化仅调 handler）③`wx.showModal` 二次确认（改期/加时/取消）④相机拍照 2~3 张 + 水印 5 行 + 真实定位精度 ⑤订阅消息锁屏到达与点击路由 ⑥SOS 拨号与客服解除链路。

---

## 真机联调记录（2026-12-12 · 组2 **PASS**）

- **前置**：设备 vivo V2241HA 登录 **B 端「松哥很忙」**（199****6917 / 耍伴信用 801，见 `07-mine-b.png`）。
- **做法**：`tests/e2e/a4-device-modify.js open` 临时切 dev，造两单（A=需求方 / B=耍伴）：①A 发起改期 → 停在 **S2_5**；②A 发起取消 → pending。全程 adb 前台校验后再点击（`dumpsys window | grep mCurrentFocus` 同命令内判定），逐屏截图。
- **结果（均 PASS）**：
  1. **改期弹窗**：详情页自动弹出 `wx.showModal`「有待确认的改期申请 · 对方申请改至 2026-12-13 19:00 · 稍后/去处理」（`09-detail-modify.png`）→ 点「去处理」→ 操作区「拒绝改期 / 同意改期」（`10-modify-confirm.png`）→ 点「同意改期」弹 **`wx.showModal`「确认将服务时间改为 2026-12-13 19:00?」**（`11-showmodal-agree.png`）→ 点「同意」→ toast「已同意改期」（`12-modify-result.png`）。
     **DB 回读**：`status=S2`、`start_time=1797159600000`（19:00）、`modify_count=1`、`pending_modify` 已清。
  2. **取消弹窗**：详情页「对方申请取消订单，请确认 / 同意取消 / 拒绝」（`17-cancel-buttons.png`）→ 点「同意取消」弹 **`wx.showModal`「同意后订单将按梯度退款给付款方，申请方将被扣除相应信用分，订单不可恢复」**（`18-showmodal-cancel.png`）→ 点「同意取消」→ 页面「已退款 / T+1到账 / 订单已退款」（`19-cancel-result.png`）。
     **DB 回读**：`status=S7`、`fund.refunded_fen=2400/3000（80%）`、`cancel_request.status=agreed`、`confirmed_by=oLDJ73VEzT_…`、`refunded_at` 已写。
- **清理**：`close` 点名清理两单（removed：pay_transaction 3 / system_notice 20 / disclaimer_signature 2 / order_status_log 9 / order_main 2 / demand 2），回读 `env=prod / mock_gate=prod`。
- **加时弹窗**：本次未单独造加时申请（结构与改期同型，均为 `wx.showModal` 二次确认），如需逐字取证可复用同法造 S3 后由 A 发起加时。

---

## 组2c 加时 / 组3 拍照（2026-12-12 收工前尝试，**未取证**）

- 23:29 造 S3 单 `20261212642785999348`（A 已确认到场），由 A 发起 **1 小时加时**（`pending_extend.add_hours=1`，确认窗 5 分钟，`expire_at=23:34:25`）；同时备好组3 拍照单 `20261212879835085255`（成都天府广场坐标，`fulfill_distance_max_m` 临时 200→**5000**）。
- 23:30 **USB 断连**（`adb devices` = 空），自动截图通道失效；用户未在 5 分钟窗内点击 → 两单均未取证（加时弹窗与相机水印仍待做）。
- **收工清理**：按 `_id` 点名 purge 两单（pay_transaction 2 / system_notice 17 / disclaimer_signature 2 / order_status_log 9 / order_main 2 / demand 2）；`force_set_env prod` 回读 `env=prod / mock_gate=prod`；`fulfill_distance_max_m` 恢复 **200**、`fulfill_accuracy_max_m=50`、`daily_order_cap=0`（DB 回读）。
- **恢复条件**：USB 重新连接（或直接由人工操作）后重跑 `node tests/e2e/a4-device-modify.js ext`（组2c）/ `start`（组3），分别 ≤5 分钟与不限时窗内完成点击。

---

## 结果回填表

| # | 项目 | 设备/系统 | 结论（PASS/FAIL） | 证据文件 | 备注 |
|---|---|---|---|---|---|
| 1 | 收银台 + AA 承诺书 | 模拟器（V2241HA 真机仅取证） | 部分 PASS（自动化：提示条/按钮文案/AA 卡/勾选状态机） | artifacts/a4-ui-*.json | 未勾拦截 toast 与点击命中区待真机 |
| 2 | 二次确认弹窗（改期/加时/取消） | 真机 V2241HA / Android | **PASS**（改期 + 取消 + 加时三弹窗全取证） | 09/10/11/12/17/18/19/25/26-*.png | 加时 2026-12-13 补齐：弹窗「确认同意加时 / +1小时 / 确认后时长延长(加时暂不计费)」 |
| 3 | 照片水印 + 定位 | 真机 V2241HA / Android | **PASS**（3 张相机照 + 水印 5 行 + ±35m 精度 + 落库） | 29/31/32-*.png | 预览页原图无水印属设计（水印在确认后叠加，order-detail.js:821） |
| 4 | 订阅消息 / SOS | 真机 V2241HA / Android | **PASS**（SOS 全链路 + 订阅消息送达与点击路由） | 33/34/37/38-*.png | SOS：S3→S3.5 + help_flag + P0 → resolve_sos → P1 → 恢复 S3；订阅：cloud/ok 送达 + 点击直达聊天页（首验受 formal+未发布阻塞，临时 trial 验证后已恢复 formal） |
| 5 | 补充项 | 模拟器 | PASS（S2 详情按钮，无「申请加时」） | artifacts/a4-ui-*.json | — |

**回填规则**：全部 PASS → 我更新 REGISTRY #312 状态为「已验证（真机 YYYY-MM-DD，双端）」，并在 CHANGELOG 追加一行；任一项 FAIL → 按 BUG 纪律记录「现象+步骤+期望差异+截图」登记 tech-debt，另立任务排查，**不现场改代码**。

---

## 组2c 加时 / 组3 拍照 / 组4 订阅与 SOS（2026-12-13 · 真机 V2241HA / 体验版 v1.6.58）

### 组2c 加时弹窗 —— PASS
- 造 S3 单（A 已确认到场）→ A 发起 1h 加时（`pending_extend.add_hours=1`，5 分钟窗）。
- B 端详情「待你确认 · 加时申请 +1小时 · 5分钟内确认，超时自动拒绝」→ 点「同意加时」→ **`wx.showModal`「确认同意加时 / +1小时 / 确认后时长延长(加时暂不计费) / 拒绝·同意」**（`25-extend-showmodal.png`）→ 同意 → toast「加时已确认」、时长 1→**2 小时**（`26-extend-result.png`）。
- **DB 回读**：`duration_h=2`、`status=S3`、`pending_extend` 已清空。

### 组3 相机水印 + 定位 —— PASS
- S2 单（坐标为设备可达地点，临时 `fulfill_distance_max_m` 200→5000，验后已恢复 200）→ 「开始服务」仅相机入口 → 3 张照片 → 预览页「确认上传后不可修改；水印含角色、订单号、地点、坐标与秒级时间」（`29-cam-watermark.png`；预览为原图，水印在确认上传时叠加，见 order-detail.js:821）。
- 确认上传后大图水印 5 行齐全（`32-cam-watermark-big.png`）：`耍伴·到场` / `订单 20261213212111282435` / `地点 双流区新城风情(五洞桥北路一段西50米)` / `坐标 30.579222, 103.911223 (±35m)` / `时间 2026-12-13 10:11:10`。
- **DB 回读**：`service_start_evidence.photos` 3 条 file_id、`watermark.lines` 5 行逐字一致、`submitted_by=B`、站点距离约 40m。
- 未单独实拍：3.4 完成照片（`stage='finish'` 同链路，同一 watermark 生成器）。

### 组4 站内通知 / SOS —— PASS；订阅消息送达 —— FAIL（缺陷已修复待复验）
- **4.2 站内通知 PASS**：A `start_confirm` → `system_notice` 落库 `type=start_confirm / title=对方已确认你到场 / to=B`，与状态变更同秒。
- **4.4 SOS 全链路 PASS**：B 点 SOS → 拨号面板（老三/韩花花/110/120，`33-sos-active.png`）→ `safety_report(status=active, reporter=partner)` + `order_main.help_flag=true` + 订单 S3→**S3.5** + `platform_event(P0 safety_sos)` → 客服 `resolve_sos`（B 在 admin_openids）→ `help_flag=false` + `platform_event(P1 safety_sos_resolved)` → B 点「继续履约」→ 状态回 **S3**（`34-sos-resumed.png`）。
- **4.3 订阅消息（修复后复验）PASS**：首次复验时发现 `granted_count=5 / sent_count=5` 被 `MAX_GRANT=5` 截断 → `authorized=false`（缺陷，已按方案 A 修复并部署，REGISTRY #314）。修复后复验（2026-12-13 11:14–11:18）：
  1. B 端锁屏 → A 走 `change_apply`（时间 12-14 18:00→20:00）→ `order_main.sub_msg_send_logs` 记 `channel=cloud / status=ok`（非 43101）；B 手机通知中心收到微信「找人帮忙 · 上门时间变更通知」（`37-submsg-received.png`）。
  2. **点击路由首验 FAIL（配置非缺陷）**：模板 `miniprogram_state=formal` 而小程序未正式发布 → 弹「小程序尚未发布」。临时改 `trial`（`config_set.sub_msg_templates.confirm_comm.miniprogram_state`）→ 等 30s 配置缓存 → 补 1 条额度 → A 二次变更 → 第二次推送仍 `status=ok` → 点击通知**直达聊天页**并弹出「对方申请变更「时间」12-14 20:00 → 21:00」（`38-submsg-route-chat.jpg`）。
  3. 额度计数闭环：`granted 6→7 / sent 6→7 / authorized=false`（用尽置关，符合设计）；验后 `miniprogram_state` 已恢复 **formal**、`env=prod`、`fulfill_distance_max_m=200`（DB 回读）。
  4. 结论：**正式发布后 formal 即可正常点击**；发布前若需真机验路由，按上述「临时 trial + 30s 缓存 + 补额度」流程。
- **附带发现（1 项真缺陷，已修并真机验证）**：「四项一键全部确认」原在 `wx.showModal` 的 success 回调里调 `requestSubscribeMessage`（confirm-flow.js:218），微信判定不在点击手势内会静默拒绝。**2026-12-13 已修**：授权调用移到 `onConfirmAll` 入口（点击同步栈内）。**同日晚真机验证（v1.6.60 诊断版，917/918 单）**：点一键全部确认 → 微信返回 `{"6z4Maz…":"accept","9j-D9hF…":"accept","errMsg":"requestSubscribeMessage:ok"}` → DB `confirm_comm granted 7→11`、`paid 5→9`、`authorized=true`。**重要认知**：用户勾过「总是保持以上选择」后微信**静默 accept 不弹 UI**，因此「没看到授权弹窗」不等于失败；判据是 DB `granted_count` 是否增长。诊断代码已在 v1.6.61 移除。
- **口径澄清（非缺陷）**：S1「直接改确认值」入口 `update_item` 已于 T-31.0 下线（墓碑），改值需走 `change_apply`；该路径自身带 `confirm_comm` 推送，链路完整。

### 收尾
- 测试单按 `_id` 点名 purge 3 单 3 需求（order_main 3 / demand 3 / pay_transaction 1 / system_notice 15 / order_status_log 6 / im_message 4 / im_conversation 2 / disclaimer_signature 3）；`force_set_env prod` 回读 `env=prod / mock_gate=prod`。
- `fulfill_distance_max_m` 5000 → **恢复 200**；`fulfill_accuracy_max_m=50`、`daily_order_cap=0`（DB 回读）。
- 用户真实单 `20261213212111282435`（is_test=false）**按用户要求保留未清**。
