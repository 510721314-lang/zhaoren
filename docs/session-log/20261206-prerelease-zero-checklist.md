# 会话存档：提审前清零事项清单（2026-12-06 现行版）

- 日期：2026-12-06
- 类型：咨询 / 只读核对（无业务代码改动）
- 触发：用户要求「提审前清零事项清单」
- 真值基线：HEAD `11ff2702`；体验版 **v1.6.37**（`705c8b76`，2026-12-06 上传）；`verify:offline` EXIT=0

---

## 一、目标

汇总当前时点「提交审核前必须清零」的事项，按**必须清零 / 必须真机 / 可延期 / 已清零**四级输出，每项附台账证据与责任人，避免把已完成项重做、把可延期项误当阻断。

## 二、结论（四级清单）

### A. 必须清零（不清零 = 不可提审）

| # | 事项 | 状态 | 谁做 | 证据/来源 |
|---|---|---|---|---|
| A1 | **人脸类目资质（T-7.3）** | ❌ 未解除 | 你（mp 后台） | HANDOFF-20261206 §7「提审唯一硬阻塞」；`config_schema.js:99` 注释 |
| A2 | **隐私保护指引按 11 项重填且状态「已通过」** | ⏸ 待你后台填报 | 你（后台） | `release-zero-checklist.md` §4.2；端内 `privacy.wxml` 已改 ✅。口径待确认：若本次保持 `realname_face_mode=mock`，可先按现有 11 项填报，不必等 A1 |
| A3 | **实名 mock→wx 切换（T-19.1）** | ⛔ 未获资质前禁止开工 | AI 改 + 你真机 | 依赖 A1；1122-b §7 明确 |
| A4 | **模拟支付口径定案** | ⚠️ 台账冲突，须你拍板 | 你 | 云端回读 `mock_payment_enabled=true`；`release-zero-checklist.md` §4.6「已拍板保持开启 + 提审说明如实写模拟支付」；但 CHANGELOG 2026-12-06 行含「prod mock_payment_enabled=true 上线前须置 false」——两处口径冲突，需明确「提审阶段保持 true」还是「提审前置 false」 |
| A5 | **测试数据清零（T-24.1）** | ⬜ 待触发 | 你说「cleanup」→ AI 执行 | `node scripts/test-order-tool.js cleanup`（软删 `TEST840710820` 前缀 10 条）；历史 2026-11-06 `cleaned=31 remaining=0` |
| A6 | **可提审包 + 真机回归** | ⬜ 部分 | 你（真机） | v1.6.37 已上传；T-27.9 全绿才算清零，其中 **safety 紧急求助链、P3-15 提现涉资金必验** |
| A7 | **提审当轮表单**：F6 说明粘贴 + F1~F6 与后台填报一致 | ⬜ | 你 | `runbooks/pre-release-filing-checklist.md`；F6 草稿已备（`release-zero-checklist.md` §2） |
| A8 | **订阅消息 formal 后真机确认**（时序盲点） | ⬜ | 你 | 云端回读 3 个模板均 `miniprogram_state=formal`；11-06 真机验证时仍为 trial，formal 后无推送实证 |

### B. 必须真机清零（随 v1.6.37 功能面，automator 不可达）

| # | 范围 | 数量/编号 | 说明 |
|---|---|---|---|
| B1 | FUNCTION-REGISTRY 前缀「待验证」 | **36 项**：序号 150, 182, 183, 227~237, 240~251, 261~266, 268~271 | 严格 `\| 待验证 \|` = 0；前缀带说明的 36 项均需真机/人工 |
| B2 | 全量深扫第二批/第三批 | #273~#277、#281~#283 待真机；#272 行为待回归 | #273 safety 静默求助切后台（**必验**）、#274 断网错误态、#275 聊天连点、#276 发布防重、#277 blog 错误态；#281 低信用分弹窗、#282 待支付时限随动、#283 取消返回 |
| B3 | 遗留三项补验 | #284~#286 | #284 网关 Buffer body（后台常规操作）、#285 三态文案随动（后台改 15/30/24 验毕回改）、#286 财务页加载失败提示（浏览器断网） |
| B4 | P3 第三/四批 | #261~#271（11 条） | 已随 v1.6.36/v1.6.37；逐条见 REGISTRY |

### C. 可延期（登记即可，不阻断本次提审）

| # | 事项 | 现状 | 备注 |
|---|---|---|---|
| C1 | T-26.4 健康资讯 CMS 4 项决策 | 未决策 | CMS 不随本次提审；若上线另需 `待解决问题清单.md` §五 L1~L9（法务/类目/隐私） |
| C2 | T-28.0 继承未闭合 40+ 项 | 未认领 | 正文见 1122-b §7，建议分 3~4 批 |
| C3 | P3-1 前端空 catch 批 4（~190 处） | 已裁定不修 | 2026-11-17 用户裁定 |
| C4 | P3-14b / P3-38 / P3-46 | 豁免/登记/待 iOS | 零代码豁免、巨页登记不动作、iOS 支付提醒补验 |
| C5 | #10 购险功能验证 | 延后 | 你拍板「上线前最后批次」——若提审即上线前，须补 |
| C6 | 通知时效系统化（批1/2/3） | 延后 | 你拍板至提审前最后环节；前置依赖配额套餐升级 |
| C7 | 后台安全债：登录 IP 级限流缺失、16 个网关直查/直写 action 零测试 | 未修 | 不属小程序审核面，内部安全债 |
| C8 | 云开发用量核对 | 待人工 | CLI 不可读；控制台查云函数调用/DB 读/存储，用于配额门控 |
| C9 | 规则配额余量 784B | 监控 | `check-rules-size` 余量偏小，工程治理项 |

### D. 已清零（回读实证，勿重做）

| # | 事项 | 实证 |
|---|---|---|
| D1 | 云端核心配置 12 项 | 2026-12-06 19:4x 回读：`env=prod` / `dev_bypass=undefined` / `realname_face_mode=mock` / `mock_payment_enabled=true` / `auto_approve_partner=false` / `audit_prune_dry_run=false` / `scene_list=10`（含 W12）/ `start_apply_timeout_min=15` / `finish_confirm_timeout_min=30` / `interrupt_timeout_h=24` / `s0_timeout_min=30` / `s1_timeout_min=15`；`admin_openids=2`、`admin_web_key` AWK- len68 |
| D2 | 深扫 P0/P1 | C-P0-1 / C-P0-2（12-03 修复部署）；C-P1-1 / C-P1-3（12-03）；C-P1-2 由 C-P0-2 覆盖；C-P2-9（12-04）；C-P3-4 / C-P3-6（12-04） |
| D3 | 遗留三项 T-27.5/27.7/27.8 | 已部署 + 随 v1.6.37；REGISTRY #284~#286 |
| D4 | order-timer 存活 | 心跳 `error_scan_heartbeat_at` = 2026-12-06T11:45:03Z（北京 19:45:03），新鲜 |
| D5 | 云端全量备份 | `C:\zhaoren-bak\full\20261206-1829`（DB 39/39、函数 21/21、44.2MB） |
| D6 | B-1~B-4 后台硬阻断 | 旧版隐私指引已通过；位置接口已开通；request 域名 `apis.map.qq.com` 已配；可提审包 v1.6.37 已上传（后台侧建议再核对一次） |
| D7 | 场景白名单 | 云端 `scene_list` 10 个与附录A #11 一致 |

## 三、证据（命令与实测值）

```powershell
# 配置回读（临时脚本，跑完已删）
node .tmp-zero-readback.js
# → STATUS=0；env="prod"；dev_bypass=undefined；realname_face_mode="mock"；
#   mock_payment_enabled=true；auto_approve_partner=false；audit_prune_dry_run=false；
#   scene_list 10 项（W1/W2/W3/W4/W7/W8/W9/W10/W11/W12）；
#   start_apply_timeout_min=15；finish_confirm_timeout_min=30；interrupt_timeout_h=24；
#   s0_timeout_min=30；s1_timeout_min=15；error_scan_heartbeat_at=1796557503636
#   （= 2026-12-06T11:45:03Z / 北京 19:45:03）；sub_msg_templates 三键均 formal
```

```text
FUNCTION-REGISTRY 前缀「待验证」= 36 项（HANDOFF T-0.4 序号全集）
严格 | 待验证 | = 0
体验版真值 = v1.6.37（deploy-log 最后一条体验版行）
```

## 四、改动与提交

- 无业务代码改动；临时回读脚本 `.tmp-zero-readback.js` 已删除。
- 本文件为 §9 会话存档，单独 docs commit（不与代码混合）。

## 五、未决项

1. **A4 模拟支付口径冲突**：§4.6「保持开启 + 如实披露」 vs CHANGELOG 12-06「上线前须置 false」，需你定案后方可写进提审说明。
2. **A2 依赖口径**：11 项隐私指引是否可不等 A1 先填，需你确认。
3. `docs/runbooks/release-zero-checklist.md` 仍停留在 **v1.6.95 / 规则 16383B** 基线，已过时；建议下次按本清单刷新（本次未改，避免与存档双写）。
4. 云开发用量仍需控制台人工核对（CLI 不可读）。

## 六、真机夹具清单（2026-12-06 造，测完 cleanup）

| 后缀 | 订单号 | _id | 状态 | 用途 |
|---|---|---|---|---|
| A | TEST840710820A | d40de48fa5b7b7cfb91c3aab90b52627 | S2 | #229 四确认 / #241 写操作互斥 |
| B | TEST840710820B | 04e65e7737c6f7a03f468233a715a45a | S2_6 | #285 开始履约三态文案 |
| C | TEST840710820C | 9ee126d8fa6062967ea396dc062e5f6b | S3_6 | #285 完毕确认三态文案 |
| D | TEST840710820D | ac4206bccaa8d815c3abf316a0aa56e9 | S3.5 | #285 中断 24 小时文案 |
| E | TEST840710820E | 4e38f32a44a37c6aee208a37e807e67c | S3 | #242 完毕确认乐观态 |
| F | TEST840710820F | a29749e793a20b6f5bee260afa33b98f | S0 | #261 收银台 / #282 待支付文案 |

- 参与方：发布者 `oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c`，耍伴 `test_partner_001`（双端均可测）。
- 低信用分：`user_account` openid=`test_partner_001` 的 `partner_credit_score` 由 **814 → 500**（用于 #281）；**验毕必须改回 814**。
- S1 有 15 分钟活性窗口，不在预造范围，真机现场用 `--from-order <S2_id>` 现造。
- 收尾：`node scripts/test-order-tool.js cleanup`；回读 `remaining=0`。

## 七、下次入口

- 你完成 A1/A2 后台动作后 → 按 §3「先说后做」评估 A3（实名 wx 切换）。
- 真机回归 T-27.9 → 逐项回填 REGISTRY 状态与 `// @VERIFIED`，同步 CHANGELOG。
- 提审前 → 跑 `zhaoren-audit` / `miniprogram-audit` / `mp-pre-release-audit` 三道门禁，并复核本清单 A 区全 ✅。
