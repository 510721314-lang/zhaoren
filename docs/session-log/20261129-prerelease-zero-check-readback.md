# 会话存档：提审前清零任务清单 + 云端真值回读核对

- 日期：2026-11-29
- 类型：咨询 / 只读核对（无代码改动）
- 触发：用户问"给出提申请需要清零的任务清单"→ 要求回读核对当前真值 → 落盘存档

---

## 一、目标

1. 汇总"提审（提交审核）前必须清零"的任务清单（区分硬阻塞 / 当轮必做 / 待决策 / 已清零）。
2. 回读云端 `admin_config.global` 当前真值，与台账（release-zero-checklist / pre-release-filing-checklist / HANDOFF）对账，确认无漂移。

## 二、结论

1. **提审唯一硬阻塞 = T-7.3 人脸类目资质链**（未解除），含 3 项：A1 人脸类目资质申请 → A2 隐私指引 11 项重填 → A3 实名 mock→wx 切换（A3 依赖 A1，未获资质前禁止开工）。
2. **`admin_config.global` 回读 11 项配置全部与台账一致，零漂移**——D 区（台账记录已清零的配置项）无需重配。
3. **提审候选版本确认为 v1.6.33**（deploy-log 文件尾，2026-11-27 上传，真机验收通过，基线 commit `05bec716`）。`release-zero-checklist.md` 基线里的 v1.6.95/98/99 是 11-06 更早版本，**已过时**，以 v1.6.33 为准。
4. AI 只能回读云端数据库配置；**mp 后台侧配置（人脸资质 / 隐私指引状态 / 位置接口 / request 域名 / 配额用量）tcb 查不到，需用户人工后台核对**。
5. 一个时序盲点（非漂移）：`miniprogram_state` 三键当前全为 `formal`（11-07 拍板切换），但订阅消息真机验证记录停留在 11-06（当时还是 trial），formal 切换后体验版推送是否正常无 11-07 后记录，建议提审前确认。

## 三、证据（命令与实测值）

### 3.1 版本号真值
```
Get-Content docs\deploy-log.md -Tail 25
→ 文件尾（L534）最新体验版行 = v1.6.33（2026-11-27，commit 05bec716，TOTAL 891.8KB，真机验收通过）
```
与 HANDOFF-20261128「提审候选 v1.6.33」一致。

### 3.2 admin_config.global 回读（临时脚本已删，不进仓库）
- 通道：`scripts/tcb-exec.js` 的 `execTcbCommands`，envId 自动发现自 `miniprogram/envList.js`（cloud1-d9gkefwcp5c777088），5 次鉴权重试。
- 命令：`find admin_config filter {_id:global} limit 1`
- 实测输出（exit 0，tcb 通道通）：

| 字段 | 回读真值（11-29） | 台账记录 | 对账 |
|---|---|---|---|
| `realname_face_mode` | `mock` | release-zero §4.5 已拍板保持 mock | ✅ 一致 |
| `mock_payment_enabled` | `true` | §4.6 已拍板开启 | ✅ 一致 |
| `env` | `prod` | §4.4 prod | ✅ 一致 |
| `dev_bypass` | `undefined`（无值） | §4.4 "dev_bypass 无值" | ✅ 一致（生产安全） |
| `auto_approve_partner` | `false` | §4.3 false | ✅ 一致 |
| `audit_prune_dry_run` | `false` | §4.7 false | ✅ 一致 |
| `admin_openids` | 2 条（`oLDJ73***`×2） | F5 非空 2 条 | ✅ 一致 |
| `admin_web_key` | `AWK-` 前缀 / len=68 | F5 AWK-+64hex | ✅ 一致 |
| `sub_msg` 三键 tmpl_id | `x1TfKgMB…` / `-JfmHqHs…` / `9j-D9hF_…` | F3 已写入（前缀一致） | ✅ 一致 |
| `miniprogram_state`（三键） | 全 `formal` | §4.1 11-07 已切 formal | ✅ 一致 |
| `sub_msg_https` | 已配置 | F3 已配 | ✅ 一致 |

二次确认：`dev_bypass = undefined`（JSON 输出未含该键 = 无值，正确）。

## 四、提审前需清零的任务清单（最终版）

### A. 硬阻塞（不清零 = 不可提审）— T-7.3 链
| # | 事项 | 状态 | 谁做 |
|---|---|---|---|
| A1 | 人脸类目资质申请（mp 后台 → 服务类目，提交资质材料） | ❌ 未解除 | 用户（后台） |
| A2 | 隐私指引按 11 项重新填报（后台；端内 privacy.wxml 已改 ✅） | ⏸ 暂缓（待 A1） | 用户（后台） |
| A3 | 实名 mock→wx 切换（T-19.1，代码改动） | ⛔ 未获资质前禁止开工 | AI 改 + 用户真机验 |

### B. 提审当轮必做（A 链解除后）
| # | 事项 | 状态 | 谁做 |
|---|---|---|---|
| B1 | 提交审核（mp 后台手动点，AI 不代点） | ⬜ | 用户 |
| B2 | 提审说明粘贴 F6 草稿（已备） | ✅ 草稿已备 | 用户粘贴 |
| B3 | 备案表 F1~F6 与后台填报一致核对 | ⬜ | 用户核对 |

### C. 待决策 / 待触发（不阻塞，需用户动作）
| # | 事项 | 状态 |
|---|---|---|
| C1 | 是否提审 v1.6.33 的决策（T-24.2） | 待决策（2026-11-04 已裁定不设冻结期） |
| C2 | cleanup 回收测试单（T-24.1）：用户说"cleanup"后 AI 执行 | 待触发 |
| C3 | Audits 体验评分截图（T-24.3） | 用户暂缓（11-27），留待手工 |

### D. 台账记录已清零（回读确认无漂移，勿重做）⚠️ formal 时序盲点除外
- §1 硬阻断 B-1~B-4：隐私指引旧版已通过、位置接口已开通、request 域名已配、可提审体验版包已上传（**mp 后台侧，建议用户再核对一次**）
- §3 真机清零 10/10（3.1~3.12）
- §4 配置：4.1 trial→formal 已切、4.3 auto_approve_partner=false、4.4 env=prod / dev_bypass 无值、4.5 face_mode=mock、4.6 mock_payment=true、4.7 审计真删保留、4.8 测试单已清
- **时序盲点**：§3.3/3.4 订阅消息真机验证在 11-06（trial），§4.1 在 11-07 切 formal，formal 后体验版推送是否正常无记录 → 建议提审前确认

## 五、未决项

1. A1 人脸类目资质（用户后台，硬阻塞）—— 是整条链的起点。
2. A2 隐私指引 11 项填报（用户后台，待 A1）。
3. A3 实名 mock→wx 切换（AI 代码，依赖 A1，1122-b L135 明确未获资质禁止开工）。
4. B 区后台配置核对：位置接口是否"已开通"、request 域名是否含 apis.map.qq.com 且"不校验合法域名"已关 —— 用户 mp 后台核对。
5. 配额 / 调用量当前值 —— tcb CLI 无直接命令，用户看云开发控制台（周期 11-06~12-05，12-06 重置）；提审审核不耗配额，但提审前部署会受限。
6. formal 切换后体验版订阅消息推送确认（时序盲点）。

## 六、下次入口

- **拿到人脸资质后** → A3 开工：先读 `docs/HANDOFF-20261122-b.md` §7 T-19.1 + `docs/runbooks/release-zero-checklist.md` §4.2/§4.5，按 §3 先说后做给方案，用户批准后改代码。
- **提审前** → 跑 `zhaoren-audit` + `miniprogram-audit` + `mp-pre-release-audit` 三道门禁，复核最新代码扫描报告。
- **配额** → 12-06 自动重置；若提审前需部署且配额不足，等重置或申请临时额度。
- **本存档** → 本文件为咨询核对记录，不涉及代码；待用户批准后单独 docs commit（不与代码混合）。
