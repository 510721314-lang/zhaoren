# mp 后台提审核对表（B 组 · 2026-12-27）

> 用途：处理提审前清零清单里的「B1/B2/B4 后台核对」——把**能由 AI 只读自证**的部分先跑完，把**只能在 mp 后台/云开发控制台看**的部分做成可勾选表交你执行。
> 事实来源：①云端只读回读（`scripts/tcb-exec.js` QUERY `admin_config`，2026-12-27）；②仓库代码扫描（`miniprogram/app.json`、`pages-v2/privacy/privacy.wxml`、`miniprogram/**/*.js`）；③既有台账（[pre-release-filing-checklist.md](pre-release-filing-checklist.md) F1~F5、[release-zero-checklist.md](release-zero-checklist.md) §4）。
> **编号口径说明**：B1/B2/B4 的原始定义在 2026-12-23 会话中未落盘（见 [20261227 session-log](../session-log/20261227-ledger-truth-correction.md) §五-1）。本表按「B 组=后台核对、B5=密钥轮换（已确证）」推断 **B1↔隐私指引、B2↔接口权限、B4↔服务器域名**；若你的原定义不同，按 F 编号执行即可，结论不变。

## 一、AI 已自证（2026-12-27 实测，无需你操作）

| # | 项 | 实测值 | 判据/命令 |
|---|---|---|---|
| 1 | 环境 | `env=prod` | `admin_config._id=global` 只读回读 |
| 2 | 模拟支付开关 | `mock_payment_enabled=true` | 同上（A1 已拍板保持，见 CHANGELOG 12-27 续） |
| 3 | 实名模式 | `realname_face_mode=mock` | 同上；与隐私政策 2.6「不采集人脸」一致 |
| 4 | 订阅模板键（4 个） | `demand_grab` / `demand_urge` / `confirm_comm` / **`paid`** 均有 `tmpl_id` | 同上；4 键 `miniprogram_state` **均为 `formal`** |
| 5 | 模板字段映射 | `demand_grab`：`thing2=subject`/`time22=start_time`；`demand_urge`：`thing4=urge_content`/`time3=urge_time`；`confirm_comm`：`date3=comm_time`/`thing6=comm_scene`/`thing7=comm_item`；`paid`：`phrase4=支付成功`/`character_string1=paid_order_no`/`time5=paid_time` | 同上；空串键为模板占位未用，不下发 |
| 6 | 管理员白名单 | `admin_openids` **2 条**（非空，非 bootstrap 开放态） | 同上（脱敏：`oLDJ***Tw9c`/`oLDJ***LPA4`） |
| 7 | 场景白名单 | `scene_list` **10 个**（W 码） | 同上；与附录A#11 一致 |
| 8 | 隐私声明与接口声明一致 | `app.json`：`requiredPrivateInfos=["getLocation","chooseLocation"]`、`__usePrivacyCheck__=true` | 代码扫描 app.json L100-113 |
| 9 | 端内隐私政策覆盖 11 类 | `privacy.wxml` 2.1 openid / 2.2 手机号 / 2.3 位置 / 2.4 紧急联系人 / 2.5 身份证 / 2.7 通讯内容 / 2.8 设备与日志 / 2.9 相册照片 / 订单与发布内容（3.x 段） | 代码扫描 |
| 10 | 外部请求域名唯一 | 仅 `https://apis.map.qq.com`（`utils/geo-wx.js` L58/L77、`pkg-low/safety/safety.js` L223） | 全量 grep `miniprogram/**/*.js`，无其它外部域名 |

## 二、需你在 mp 后台/控制台核对（勾选表）

### B1（对应 F1）用户隐私保护指引 —— **已知未闭环项，优先级最高**

位置：mp 后台 → 设置 → 服务内容声明 → 用户隐私保护指引。

| 勾 | 核对内容 | 期望值 | 判据 |
|---|---|---|---|
| ☐ | 指引状态 | **「已通过」**（不是「审核中/未提交」） | 状态页截图 |
| ☐ | 勾选信息类型 | **11 项**：位置信息、选择的位置信息、选中的照片或视频、身份证号码、手机号（**标准项**）、设备信息（**标准项**）、操作日志、发布内容、订单信息、通讯内容（自定义）、紧急联系人信息（自定义） | 勾选页截图 |
| ☐ | 不应出现 | 人脸、通讯录、剪切板（代码未采集，多勾会增加驳回面） | 同上 |
| ☐ | 每条用途描述 | 与 [pre-release-filing-checklist.md](pre-release-filing-checklist.md) §F1 文案一致（位置=附近需求/距离/安全报备；照片=头像/履约凭证等） | 同上 |

> 依据：[release-zero-checklist.md](release-zero-checklist.md) §4.2 至今仍是「**待你后台填报**（2026-11-08）」——这是 B 组里唯一有明确未闭环证据的项，且隐私指引未通过**直接阻塞提审**。

### B2（对应 F2）位置接口权限

位置：mp 后台 → 开发 → 开发管理 → 接口设置 → 位置接口。

| 勾 | 核对内容 | 期望值 | 判据 |
|---|---|---|---|
| ☐ | `getLocation` / `chooseLocation` 权限 | **「已开通」** | 接口设置页截图 |
| ☐ | 若显示「未开通/审核中」 | 立即按 §F2 申请（理由模板+3 张功能截图），审核 1~3 工作日 | 申请页截图 |

### B4（对应 F4）服务器域名

位置：mp 后台 → 开发 → 开发管理 → 服务器域名。

| 勾 | 核对内容 | 期望值 | 判据 |
|---|---|---|---|
| ☐ | request 合法域名 | 含 `https://apis.map.qq.com`（当前代码唯一外部域名） | 域名页截图 |
| ☐ | uploadFile / downloadFile / socket / 业务域名 | 均为空（走云开发 fileID 通道，无 socket/webview） | 同上 |
| ☐ | 腾讯位置服务 key 白名单 | 腾讯位置服务控制台已把本小程序 AppID 加入 key 白名单（否则 `INVALID_REQUEST`） | 控制台截图 |
| ☐ | 真机域名自测 | 开发者工具「不校验合法域名」**关闭**后，真机走一次位置解析/附近列表无 `url not in domain list` | 真机截图/日志 |

### 附：B3/订阅消息与 F5 网关（不属 B1/B2/B4，但同组核对顺带确认）

| 勾 | 核对内容 | 期望值 | 判据 |
|---|---|---|---|
| ☐ | 功能 → 订阅消息 → 我的模板 | **4 个**都在：抢单（demand_grab）、催单（demand_urge）、确认/沟通（confirm_comm）、**订单支付结果通知（paid，tid=78162）** | 我的模板列表截图 |
| ☐ | 模板字段 | 与 §一-5 的映射键名一一对应（`thing2/thing4/time3/phrase4` 等），错位会 `47003` | 模板详情截图 |
| ☐ | 云开发控制台 → HTTP 访问服务 | 已开启且 `/api` 绑定 `admin-web` | 控制台截图 |
| ☐ | 服务类目（设置 → 基本设置） | 与本项目实际业务一致（生活服务/到家类）；确认是否需要补充资质类目 | 类目页截图 |

## 三、结论

1. **AI 侧无异常**：配置键、模板 4 键、白名单、场景、接口声明、外部域名全部符合预期；`formal` 状态与「支付提醒」模板的存在说明现网比 F3 旧文档（3 模板 / trial）更新，文档口径以本表为准。
2. **B 组真正待办只剩后台人工确认**：B1 隐私指引 11 项（有未闭环证据，阻塞提审）→ B2 位置接口状态 → B4 域名+key 白名单+真机自测。
3. 你把第二节截图回传（或口头确认「全 ✅」并指出差异项），我回填本表与 [HANDOFF-20261227.md](../HANDOFF-20261227.md) H-Z-3.2、在 CHANGELOG 记一行，B 组即可结案。

## 四、风险提示

- **隐私指引未通过即提审必驳回**，且指引更新有 5~30 分钟生效延迟，提交后不要立刻上传提审包。
- **不要为了「看起来完整」多勾人脸/通讯录**：代码未采集，勾了要提交采集证据，反而增加驳回面。
- **`admin_web_key` 本轮未打印明文**（回读结果含该字段，已即时删除临时文件）；轮换仍按 B5 单独排期。
- 本表为只读核对，未改任何代码/配置/数据库。
