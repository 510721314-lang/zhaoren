---
name: zhaoren-frequent-flows
description: 找人帮忙项目高频开发运维流程固化。Use when 需要门禁验证、体验版上传、nosql 查询/更新、Git push 绕代理、admin_config 配置变更、提审冻结期切换、或 admin-web 构建发布与后台登录 401 排障。Do not use for 云函数部署（wx-cloud-deploy）、提审审计（zhaoren-audit/mp-pre-release-audit）、经验沉淀（zhaoren-experience-sedimentation）。
---

# Zhaoren 高频流程固化

找人帮忙项目日常开发运维反复执行的 7 条高频链路。每条含触发时机、可复制命令、前置条件、验证方法、踩过的坑。

## 全局常量（勿再探测）

| 常量 | 值 |
|---|---|
| 项目根 | `C:\zhaoren` |
| 工作目录 | `C:\zhaoren`（cwd 默认） |
| 云环境 ID | `cloud1-d9gkefwcp5c777088` |
| AppID | `wxbc4a4afacdf234f5` |
| 开发者工具 CLI（主用） | `C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat`（2026-10-26 实测；桌面旧路径已失效） |
| 云开发 CLI | `C:\Users\DC\AppData\Roaming\npm\cloudbase.cmd`（2026-10-26 实测；`Administrator` 旧路径已不存在） |
| 当前 HEAD | 实跑 `git -C C:\zhaoren rev-parse HEAD` |
| origin/master | 实跑 `git -C C:\zhaoren rev-parse origin/master` |
| 工作区状态 | 实跑 `git -C C:\zhaoren status --short` |
| 提审冻结期（T0.8） | 体验版 v1.6.42 已上传 → 提审选 1.6.42（下一版 1.6.43）；冻结 miniprogram/+cloudfunctions/ 业务代码 |

---

## 流程 1：门禁验证全链（每次 commit 前必跑）

### 触发时机

- 业务代码改动后
- docs-only commit 后（可选，门禁通常不敏感）
- 部署云函数前
- 体验版上传前

### 命令（一键跑）

```powershell
cd C:\zhaoren
npm.cmd test                       # node --test cloudfunctions/_shared/*.test.js + ab_equivalence.js
node scripts/check-syntax.js       # 语法检查（约 250 files）
node scripts/check-ssot.js         # 硬编码检查（期望 0）
node scripts/check-shared-sync.js  # 场景配置跨端一致性
```

### 验证口径

```
tests 581 / pass 581 / fail 0      ← 基线取实跑，不取 HANDOFF 里可能的旧数字
A/B EQUIVALENT: 439 cases
SYNTAX ALL OK
SSOT 硬编码 0
SHARED SYNC ALL OK
```

### 全链与凭证（E-6.66，2026-12-09）

```powershell
npm.cmd run verify:offline   # 唯一真值：24 道门禁 + 场景自测 + npm test，看 EXIT
npm.cmd run verify:attest    # 秒级：核验上次全链绿的凭证（exitCode=0 / HEAD 一致 / 24h 内）
```

- 宣称「全链绿」前两条都要过：`verify:offline` 给 EXIT，`verify:attest` 给凭证背书（凭证文件 `.verify-offline-status.json` 为 gitignored，HEAD 变化即失效）。
- `verify:attest` FAIL 的三种典型：凭证不存在（没跑过）、HEAD 不一致（改完没重跑）、超过 24h（陈旧）。
- 单段门禁绿、台账头部写 EXIT=0、助手记忆都不算真值（core §46 R1）。

### 踩过的坑

- `npm` 在 PowerShell 5 里默认 alias 到 `npm.cmd` 不可靠 → **用 `npm.cmd`**
- HANDOFF 里记的 pass 数字可能是子集（v8 写 44 实际全量 521；本次 581）→ **每次实跑**
- SSOT 若报新增硬编码 → 定位文件 + 改为引用 config/index.js

---

## 流程 2：体验版上传 vX.Y.Z

### 触发时机

- 代码冻结、门禁全绿、准备上传体验版
- 用户批准版本号递增

### 前置条件

- 门禁全绿（流程 1 刚跑完）
- 版本号经用户确认（T0.8）
- 开发者工具 CLI 已登录、IDE 可启动

### 命令

```powershell
& "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat" `
  upload --project "C:\zhaoren" `
  -v X.Y.Z `
  -d "上传描述文本"
```

> **⚠️ `--project` 必须用仓库根 `C:\zhaoren`（2026-12-10 实证）**：误传 `C:\zhaoren\miniprogram`（代码子目录）会报 `Using AppID: undefined` + `请检查 project.config.json 是否存在及是否有效 (code 10)`——project.config.json 在仓库根（内含 miniprogramRoot 指向子目录）。

### 验证口径

```
✔ IDE server has started
✔ Using AppID: wxbc4a4afacdf234f5
✔ upload
TOTAL XXX.X KB (main XXX.X KB / admin / agreement / pkg-low / privacy)
```

### 登记（docs-only commit + push）

在 `docs/deploy-log.md` 追加一行：

```markdown
| YYYY-MM-DD | 小程序（体验版上传） | `<前一HEAD>` | `<当前HEAD>` | 未归档 | `<当前HEAD>` | 体验版 **vX.Y.Z** 上传：CLI EXIT=0 / ✔ upload / TOTAL XXX.X KB；描述「xxx」；门禁 EXIT=0（tests N/0, A/B N EQUIVALENT） |
```

然后：
```powershell
git -C C:\zhaoren add docs/deploy-log.md
git -C C:\zhaoren commit -m "docs: deploy-log 追加 vX.Y.Z 体验版上传记录"
git -C C:\zhaoren -c http.proxy= -c https.proxy= push origin master
```

### 踩过的坑

- `project.config.json` **没有** version 字段——上传版本号由 CLI `-v` 参数控制，不要去改受保护文件
- v1.6.31/1.6.32 曾出现同号冲突——CLI 上传成功后用户手动上传规避同号，版本号必须每次递增
- CLI upload 前必须先登录（`cli login`），否则报 credential 失效
- 台账（deploy-log / CHANGELOG / FUNCTION-REGISTRY）一律**末尾追加**：文件顶部是历史旧条目（如顶部看到 v1.6.44 是旧的，最新在底部），追加前用 Grep 工具定位最后一行行号 + Read 工具读尾部确认末尾内容；版本号递增真相用 `git show <上一 commit>` diff 实证已上传的版本，**不凭顶部行号判断**（2026-11-22 实证：差点把 v1.6.10 误写成 v1.6.45）

---

## 流程 3：nosql execute 正确姿势（查 / 改 集合）

### 触发时机

- 查 admin_config.global 最新值
- 验证集合索引 / 文档存在性
- 批量数据修复 / 迁移

### 绝对铁律

**PowerShell 引号无法可靠包裹双层 JSON**。必须用 `.cjs` 脚本 `spawnSync(cliPath, argsArray, {shell:true})`。

### 模板脚本（存 C:\zhaoren\.tmp-tcb\_action.cjs）

```js
const { spawnSync } = require('child_process');
const cli = 'C:\\Users\\Administrator\\AppData\\Roaming\\npm\\cloudbase.cmd';
const envId = 'cloud1-d9gkefwcp5c777088';

// ===== 按需改这一段 =====
const cmd = JSON.stringify([{
  TableName: 'admin_config',
  CommandType: 'QUERY',
  Command: JSON.stringify({ find: 'admin_config', filter: { _id: 'global' }, limit: 1 })
}]);
// =========================

const r = spawnSync(cli, ['db', 'nosql', 'execute', '--env-id', envId, '--command', cmd, '--json'], {
  encoding: 'utf8',
  shell: true,
  timeout: 30000
});
if (r.stdout) process.stdout.write(r.stdout);
if (r.stderr) process.stderr.write(r.stderr);
process.exit(r.status ?? 0);
```

```bash
node C:\zhaoren\.tmp-tcb\_action.cjs
```

### QUERY / UPDATE / COMMAND 模板（照抄）

#### 查单文档

```js
Command: JSON.stringify({ find: 'admin_config', filter: { _id: 'global' }, limit: 1 })
```

#### 更新（update 必须带 q，禁止 q:{} 全量匹配）

```js
Command: JSON.stringify({ update: 'admin_config', updates: [{
  q: { _id: 'global' },
  u: { '$set': { realname_face_mode: 'wx', updated_at: Date.now() } }
}]})
```

#### 尝试 MongoDB 原生命令（如 listIndexes）

```js
CommandType: 'COMMAND',
Command: JSON.stringify({ listIndexes: 'order_main' })
// 注意：CLI 可能不支持，返回 CommandNotFound 属正常
```

### 替代方案：dump + 本地解析（更稳）

```powershell
& cloudbase.cmd db nosql dump --env-id cloud1-d9gkefwcp5c777088 admin_config --output-dir C:\zhaoren\.tmp-tcb --json
# 下载 NDJSON，按 \n split 逐行 parse
```

### 踩过的坑（P6/P7/P18 + 2026-11-12 补 2 条）

- `cloudbase.cmd` + PowerShell 引号 → **必炸**（嵌套 JSON 引号被 PowerShell 吃掉）
- `shell:false` → cloudbase.cmd 报 `EINVAL`；**必须 `shell:true`**
- nosql execute 报错 `INVALID_PARAM ... Expected property name or '}'` → 99% 是引号被 PowerShell 破坏了，改用 .cjs
- dump 返回 **NDJSON**（每行一个 JSON），不能 `JSON.parse(content)`，必须按 `\n` split 逐行 parse
- wx-server-sdk 本地无凭据，不能直接在 js 里 require；**必须用 CLI**
- **查「最新记录」必须 `sort created_at:-1`，禁止 `sort _id:-1`**：本项目 `_id` 是自定义 32-hex（如 `e5db50eb…`/`fbcb42f5…`），**不按时间序**——`sort _id:-1` 曾致「audit 留痕断 4 天」重大误判（2026-11-12 实证，实际留痕完好，差点误导处置方向）
- **时间戳换算禁口算**：一律 `[DateTimeOffset]::FromUnixTimeMilliseconds($ms).ToLocalTime()`；epoch 基准口算错误曾把 16:38 写成 22:38 入台账（同日实证）。epoch 基准：2026-11-12 00:00 UTC = 1794441600
- **`db nosql execute` 单次调用自带 5~7s 耗时，禁作时延基准（2026-12-22 P3-73 实证）**：回执 `insertCostMs=6263ms`；若以 CLI 启动前时刻为 t0，会把「秒级到达」误判成 6~9s。时延取证一律以 **CLI 返回时刻**或**真机/模拟器帧时间戳**为基准（隔离实测 watch 推送/渲染 ≈0.1s）
- **`db nosql execute` 的 find 大结果集不可信（2026-12-20 重大实证，dump 才是真值）**：同一天三次互相矛盾——`find platform_event {level:'P1'}` sort+limit 200 返回 1 条、无 sort 返回另 1 条不同文档、`{_id:{$in:[26个]}}` limit 50 只返回 1 条；而 `db nosql dump` 实导 platform_event 35,296 条 / order_main 397 条（recordSuccess 计数可信）。机理未明（疑似 CLI execute 对 sort/skip/$in 组合的分页缺陷），**纪律：execute 只信「单文档/小结果集的 QUERY 与 UPDATE（回执 nModified）」；任何「全量/分组/按条件批量 find」统计必须走 dump + 本地解析**（NDJSON 按 `\n` split + BSON 解码）。判别方法：find 返回数与预期不符（如 $in 26 返 1）即通道失真，禁用该结果下任何结论
- **`delete` 带 `$in`/`$regex` 条件返回 status=0 也可能没删（2026-12-25 C2 清理实证）**：`{q:{order_id:{$in:[...]}, body:{$regex:'^L0_'}}}` 与按 `_id` 删均回执成功，但回读仍剩 2 条；改用**精确 `body` 逐条删**后回读 `count=0`。纪律：删除后必须再 QUERY 回读确认；条件尽量用精确等值（`body`/`_id`），批量前先 `dump` 本地分析出精确名单；`dump` 文件含敏感字段（openid/密钥）**用完立即删除**

---

## 流程 4：Git push 双通道判读与推送（每次 commit 后）

### 触发时机

- commit 完成需要推送
- HANDOFF 或 deploy-log 更新后推送

### 通道资产（2026-11-02 §35 R1 固化，global + repo 两级 git config 生效）

```
http.sslbackend=openssl      ← 根治 schannel TLS 握手失败（协议层，代理/直连都受益）
http.version=HTTP/1.1        ← 规避中间设备 h2 缺陷
http.proxy=127.0.0.1:7890    ← 默认走代理
```

### 部署依赖锁定（2027-01-01，sax 事件规避，方案 1 已落地）

- 背景：官方公告 2026-12-18 `sax@2.0.0`（要求 Node≥22）经 `xml2js`（声明 `sax>=0.6.0` 无上限）间接引入，Node 16 函数云端重装依赖后冷启动失败（Status 443/145）；本项目 22 函数全为 **Nodejs16.13**，曾 17 个 `wx-server-sdk: "latest"` 无锁。
- 已落地（勿回退）：19 个函数 `wx-server-sdk` 改 `^4.0.3`（官方修复线）；21 个函数显式 `"sax": "1.8.1"` 兜底（含 2 个保留 `~2.6.3` 的旧版函数 zz-seed-orders/admin-web，避免跨大版本）；根 devDeps `^4.0.3`；admin-action/admin-web lock 已刷新。
- **部署前 checklist**：①新建云函数 package.json 必须显式含 `"sax": "1.8.1"`，禁止 `wx-server-sdk: "latest"`；②部署后首个冷启动日志确认无 `Status: 443 / 145 exit unexpected`；③SDK 大版本升级（如 4.x→5.x）属独立事项须评估立项；④Node 运行时升级（16→18/20/22）须新建函数替换，另立项。

### 端口实测增补（2027-01-01，Clash Verge 2.x）

- **7890 已非默认在听端口**：Clash Verge 实际监听 **33331 / 7897**（取证：`Get-NetTCPConnection -OwningProcess <ClashVerge进程PID> | Select-Object -ExpandProperty LocalPort`）。四象限探测 7890 前先探测真实监听端口，再判读。
- **直连 443 不稳窗口实证**（2027-01-01）：push 报 `SSL unexpected eof while reading`（OpenSSL 3.5.7）时，显式 7897 一次成功：

```powershell
git -C C:\zhaoren -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push origin master
git -C C:\zhaoren -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 ls-remote origin master   # 同通道核对 SHA
```

- mirror 走 SSH key 不受此影响（C-5.4）。

### 双通道四象限判读（push 前一次取证，选通道不盲试）

```powershell
$proxyAlive = Test-NetConnection 127.0.0.1 -Port 7890 -InformationLevel Quiet
try { $direct = (Invoke-WebRequest -Uri https://github.com -UseBasicParsing -TimeoutSec 10 -Proxy $null).StatusCode } catch { $direct = "DIRECT_FAIL" }
"proxy7890=$proxyAlive direct=$direct"
Resolve-DnsName github.com -Type A   # 解析到 198.18.x.x = fake-IP 被 TUN 接管 → 换节点/关 TUN，禁试错
```

| 7890 在听 | 直连 443 | 用法 |
|---|---|---|
| ✓ | ✓ | 双通道可用，默认 push 或绕代理均可 |
| ✓ | ✗ | 走默认（代理） |
| ✗ | ✓ | 绕代理（下方模板的适用场景） |
| ✗ | ✗ | 双断：查 DNS 是否 198.18.x.x（§35 R2）→ 是则 TUN 接管须换节点；否则等窗口，禁反复重试 |

### 命令

```powershell
# 直连通道（四象限第 3 行时用）
git -C C:\zhaoren -c http.proxy= -c https.proxy= push origin master
# 代理通道（第 2 行时用）
git -C C:\zhaoren push origin master
```

### 验证（推送前后都要跑）

> ⚠️ **判定 push 是否成功的唯一准据（core §44，2026-11-19 实证）**：禁仅凭 push 的 exit code / 空输出 / 本地 `origin/master` 下结论——本地 `rev-parse origin/master` 是**本地缓存**，远程实际可能未更新（假成功）。必须用 `ls-remote` **直连远程**核对 SHA；且 ls-remote 须带与 push **相同的代理覆盖**（否则走失效代理报 `Connection reset` 假失败）。声明「已推送」必须附 ls-remote 实证值。

```powershell
git -C C:\zhaoren rev-parse HEAD              # 当前本地 HEAD

# 直连远程核对（与 push 同通道：直连 push 就加 -c 覆盖，代理 push 就不加）
git -C C:\zhaoren -c http.proxy= -c https.proxy= ls-remote origin master
# 输出的 SHA 必须 == 上面 rev-parse HEAD；不等 = 未推送成功，禁声称已推送

git -C C:\zhaoren rev-parse origin/master     # 本地缓存，仅旁证，不作准
git -C C:\zhaoren rev-list --count origin/master..HEAD   # 应 = 0
```

### GitHub 断连排障（P17）

```powershell
# 测连通性
try { (Invoke-WebRequest -Uri https://github.com -UseBasicParsing -TimeoutSec 10).StatusCode } catch { "NET_FAIL" }
# → 失败 = 网络问题，不是代理/凭据；按四象限判读换通道，等几秒再试 1 次
```

### 踩过的坑

- ~~「本机默认代理死在 7890，每次必须绕开」~~（**11-08 记载已过时，2026-11-12 订正**）：7890 是否在听随代理客户端启停波动——11-12 实测在听且代理通道 ls-remote exit=0 可用。**绕代理模板不是万能**：11-03 直连被 TUN fake-IP 接管时绕代理反而全断，走代理换节点才一次成功。按四象限选通道，不死守单一模板
- push 是 `[git.exe]` 子进程，不继承 PowerShell 会话里的代理变量，显式切换须 `-c` 参数传
- **「连续几天稳定」是协议层固化资产 + 环境可达窗口的叠加，不代表永久稳定**（2026-11-12 分析实证）：openssl+HTTP/1.1 两级固化是持久层；DNS 无接管 / 7890 在听 / 直连不重置是波动层。每次 push 前判读不省略；每轮只试 1 次，失败即停，不反复重试

### 流程 4.1：IDE 云开发面板代理报错（qbase/GetQbaseInfo｜GetCurrentUserInfo）

症状：IDE 云开发「概览」白屏，提示 `获取账号信息失败 [qbase/GetCurrentUserInfo][UNKNOWN_ERROR] Error: tunneling socket could not be established, cause=connect ECONNREFUSED 127.0.0.1:52xxx`。

判定链（只读，一条命令取证）：

```powershell
$ie = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings'
"ProxyEnable=$($ie.ProxyEnable) ProxyServer=$($ie.ProxyServer)"
Test-NetConnection 127.0.0.1 -Port 52375 -InformationLevel Quiet
```

- `ProxyEnable=0` 但 `ProxyServer` 残留旧端口 + 该端口无监听 ⇒ IDE 面板仍用废弃代理（面板 webview 读的是自己的代理设置，不受系统开关影响）
- 处置：IDE **设置 → 代理设置 → 「不使用任何代理」→ 完全退出并重启 IDE** → 面板点「刷新重试」
- **不影响** CLI 链路：`cloud functions deploy` / `tcb fn code download` / nosql 只读都走 IDE 主进程直连，面板打不开不阻塞部署与核验（2026-11-08 实例：52375 死端口期间部署与 SHA256 回读全部成功）

---

## 流程 5：admin_config 配置变更链

### 触发时机

- 提审期临时开闸：`realname_face_mode` → `mock`（审核员走通全链）
- 提审通过后关闸：`realname_face_mode` → `wx`
- 支付 mock 开关：`mock_payment_enabled`
- 自动审核开关：`auto_approve_partner`

### 五步链（不能跳步）

```
① dump 读当前值   →  留底
② execute 改值    →  用 update 带 q: { _id: 'global' }
③ dump 重读       →  验证变更已生效
④ config_history  →  确认有审计记录
⑤ docs-only commit →  deploy-log + HANDOFF 同步
```

### dump 读当前值（流程 3 模板）

```js
// QUERY 模板查 admin_config.global
```

### execute 改值（流程 3 模板，update 带 q）

```js
Command: JSON.stringify({ update: 'admin_config', updates: [{
  q: { _id: 'global' },
  u: { '$set': { realname_face_mode: 'wx', updated_at: Date.now() } }
}]})
```

### config_history 验证（QUERY 模板）

```js
Command: JSON.stringify({ find: 'config_history', filter: { key: 'realname_face_mode' }, limit: 5, sort: { _id: -1 } })
```

### 配置速查（当前正常值）

| 键 | 提审期值 | 提审通过后 | 说明 |
|---|---|---|---|
| `env` | `prod` | 不变 | |
| `realname_face_mode` | `wx`（审核员需走通全链） | 不变 | |
| `mock_payment_enabled` | `true`（真实支付未上线） | **立项时改 `false`** | P1-6 关闸 |
| `auto_approve_partner` | `true`（审核员自助入驻即可通过） | **提审通过后回 `false` + 清理自动通过档案** | P1-7 关闸 |
| `admin_openids` | 2 个管理员 openid | 不变 | |

---

## 流程 6：提审冻结期纪律切换

### 冻结期红线（R4 · 用户硬约束）

冻结期 = 提审前代码零改动，以下动作**禁止**：

1. **miniprogram/** 业务代码改动 → 禁止
2. **cloudfunctions/** 业务代码改动 → 禁止（已部署函数）
3. 点击 mp 后台「提交审核」→ 禁止（用户手动操作）
4. 真实微信支付接入 / SMS SDK → 禁止（需资质）
5. 删业务代码 → 禁止

### 冻结期**允许**的动作

1. docs-only commit（CHANGELOG / deploy-log / HANDOFF / tech-debt）
2. admin_config 运营配置变更（realname_face_mode / mock_payment_enabled）
3. tcb CLI 索引只读查询（listIndexes）
4. 门禁验证（不改代码，只跑）
5. Git push / pull / rebase
6. 新增测试文件 / 测试 mock（不改变业务逻辑）
7. MCP / Jest / E2E 测试基础设施完善

### 冻结期切解冻触发条件

- mp 后台审核驳回（驳回即解冻，需重新立项）
- 用户手动批准解冻（书面授权 + 递增版本号）

### 冻结期 checklist（开工前跑一遍）

```powershell
git -C C:\zhaoren status --short          # 必须 0 M；?? 仅为 5 份用户 SOP
git -C C:\zhaoren rev-list --count origin/master..HEAD   # 应 = 0（完全同步）
npm.cmd test 2>&1 | Select-String "pass|fail"   # 全绿
node scripts/check-syntax.js              # ALL OK
node scripts/check-ssot.js                # 硬编码 0
```

---

## 流程 7：后台（admin-web）构建发布与登录排障

### 触发时机

- 改完 `admin-web-frontend/` 后要让真实地址生效
- 后台登录报 401 / 页面看不到新改动

### 两个域名别混用

| 用途 | 地址 |
|---|---|
| **静态托管（SPA，测试/使用走这个）** | `https://cloud1-d9gkefwcp5c777088-1482004365.tcloudbaseapp.com/` |
| **HTTP 网关（云函数 /api）** | `https://cloud1-d9gkefwcp5c777088-1482004365.ap-shanghai.app.tcloudbase.com/api` |

网关域的 `/` 也返回 SPA HTML，但**走 CDN 缓存**，部署后仍是旧构建（实测托管域 `index-CNRxHc88.js` vs 网关域 `index-DG37DiD9.js`）。

### 命令

```powershell
# 构建 + 发布（默认单行写法：先 build 再 deploy）
npm.cmd run build
& "C:\Users\DC\AppData\Roaming\npm\cloudbase.cmd" hosting deploy ./dist -e cloud1-d9gkefwcp5c777088 --safe
# 验证生效（比对 assets/index-*.js 哈希）
(Invoke-WebRequest "https://cloud1-d9gkefwcp5c777088-1482004365.tcloudbaseapp.com/?v=$((Get-Random))" -Headers @{'Cache-Control'='no-cache'} -UseBasicParsing).Content -match 'assets/index-[A-Za-z0-9_\-]+\.js'
```

### 纪律

- **禁用 `--prune`**：会删除云端既有 `__auth/*`、`cloud-admin/index.html`
- 回滚口径 = 按指定 commit 重建 dist 再发布（dist 可由源码重建，不单独备份）
- 登录 401 排查顺序：先看 `platform_event` 是否有 `gateway_bad_key`（有 = 密钥值不符；`admin_login` 免 key 不产生该事件，可据此排除账号密码错）

```powershell
# 取证：带有效 key 读最近事件
Invoke-RestMethod -Uri ".../api" -Method Post -Headers @{'X-Admin-Key'=$k;'Content-Type'='application/json'} -Body '{"action":"event_list","limit":15}'
```

- 密钥文件 `C:\zhaoren-bak\admin-key-*.txt` 首行是 `AWK_KEY=<68位>`。**实测口径**（2026-10-25）：整行粘贴 `AWK_KEY=<key>` → **HTTP 401 `bad_key`**（真凶）；`key+' '` 或 `'\t'+key` → **200**（首尾半角空白被 HTTP 头剥离）；全角空格 U+3000 → 浏览器抛非法头字符异常。已实现 `normalizeKey`（trim + 剥离 `AWK_KEY=` 前缀），整行粘贴也能登录；仍建议只填本体。

---

## 流程 8：CLI 直连库的流程测试纪律（规则 §38 细则下沉，2026-11-11）

> 背景：REGISTRY #144 在无真机、无 invoke 通道下用 `cloudbase db nosql execute` 直连线上库跑通 16 项断言。细则原文见 `.trae/documents/project-rules-full-20261029.md` §38；常驻规则仅留指针。

**R1 通道边界诚实声明**：CLI `db nosql execute` 只能 CRUD，**没有 invoke 云函数的能力**；`admin-web` 网关只转发 `admin-action`。CLI 只能自证「落库语义 + 前端视图映射」，**云函数内部分支与真机 UI 不可自证**——禁止以「CLI 测试通过」写「已验证」，台账状态仍为「待验证（真机）」。
**R2 JSON 入参禁经 PowerShell 拼接**：与流程 3 同源——`.cjs` 内 `spawnSync(process.execPath, [CLI js 入口, 'db','nosql','execute','--env-id',ENV,'--command',JSON.stringify(cmd),'--json'], { shell:false })`（node 直启 js 入口可 shell:false；若 spawn 的是 `cloudbase.cmd` 则按流程 3 用 `shell:true`）。两种写法都禁止手拼 JSON 字符串。
**R3 回读先解码 BSON**：`$numberLong/$numberInt/$numberDouble/$date` 必须先统一解码为 JS 值再断言；直接比对裸对象会把「字段存在」误判成「值正确」。
**R4 断言用线上同源视图函数**：`require` 仓库内真实 `miniprogram/utils/order-view.js`，不自造预期；`buildOrderView` 返回 `{ order, scene, statusInfo, ... }`，视图字段在 `view.order.*`，WXML 绑定路径必须与之一致。断言路径写错会制造假缺陷——**禁止据假缺陷改生产代码**。
**R5 写测试的隔离与清理**：只用 `is_test:true` 造单（克隆真实单改状态），禁止碰真实业务单；测后软删（`is_deleted:true`）并回读「剩余未软删测试单 = 0」；一次性脚本放 `.tmp-tcb/`（gitignore，不入库）。
**R6 S1 造单有时效**：S1 单 15 分钟内被定时器自动转 S6（实测 `created_at→updated_at` 约 1933s）。测前必须重造、测中核对 `status/created_at/updated_at`，避免把「超时取消」误读为「新功能生效」。

---

## 错误速查表

| 现象 | 根因 | 正确姿势 |
|---|---|---|
| push 超时 21s | 本机默认代理 7890 死端口 | `-c http.proxy= -c https.proxy= push` |
| push 报 `SSL unexpected eof while reading`（OpenSSL 3.5.7） | 直连 443 不稳窗口（2027-01-01 实证） | 显式 7897：`-c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push`，ls-remote 同代理核对；7890 不在听时先探测 Clash Verge 真实端口（33331/7897） |
| nosql execute 报 `INVALID_PARAM ... Expected property name` | PowerShell 引号破坏 JSON | .cjs + spawnSync + shell:true |
| nosql execute 报 `EINVAL` | cloudbase.cmd 在 spawnSync 里 shell:false | 改 `shell: true` |
| dump 后 JSON.parse 报 Unexpected token | dump 返回 NDJSON | 按 `\n` split 逐行 parse |
| CLI upload 报 `credential invalid` | 开发者工具登录态过期 | `cli login -f image` 扫码重新登录 |
| npm 报 CommandNotFoundException | PowerShell 默认 alias 指向 `.cmd` 但 exit code 传递不稳 | 显式 `npm.cmd test` |
| GitHub 测连通 `NET_FAIL` | 网络层断连，不是代理/凭据 | 等几秒重测，勿改代码 |
| push 报 `Connection was reset` 且代理端口 7890 在监听 | 代理端口活着但**路由不通**（与「死端口」不同形态） | 仍用 `-c http.proxy= -c https.proxy=` 直连重试；先 `Test-NetConnection github.com -Port 443/22` 判层 |
| 直连 / HTTP1.1 / 代理三种方式都 `Connection was reset` | **443 被中间网络重置**，并非全断网（2026-11-08 实测：`ssh -T git@github.com` 返回 `Permission denied (publickey)` ⇒ 22 端口可达） | 先 `Test-Path ~/.ssh/id_*`：本机无密钥时 SSH 通道不可用，只能 a) 起 7890 代理 b) 新建密钥并在 GitHub 添加 c) 换网；**禁止继续盲试同一通道**（§35「失败即停」） |
| 后台登录 `401 Request failed with status code 401` | **整行粘贴带 `AWK_KEY=` 前缀**（实测必 401；半角首尾空白会被 HTTP 剥离、不是真凶；全角空格会在浏览器抛非法头异常） | 已实现 `normalizeKey` 自动剥前缀+trim；仍失败则查 `gateway_bad_key` 事件 |
| 后台页面看不到新改动 | 开的是网关域（CDN 旧构建） | 换托管域 `tcloudbaseapp.com` + Ctrl+F5 |
| `Invoke-WebRequest` 直连 github 返回 200，但 `git push` 直连报 `Connection was reset`（exit 128） | git 的 TLS 握手层（openssl+HTTP/1.1 固化）与浏览器不同：中间网络对 git 协议 reset 但放过浏览器 HTTPS；四象限判读用的 `Invoke-WebRequest -Proxy $null` 200 只证明**浏览器层**可达，不证明 git 直连可用（2026-11-29 实证：直连 IWR 200，git 直连 reset；git config 默认 `http.proxy=127.0.0.1:7897` 代理一次成功） | 走**默认代理通道**（不加 `-c` 覆盖，用 git config 已配的代理端口）；push 与 `ls-remote` 必须同通道（§44）；直连 reset 即换代理，不反复试直连（§35 失败即停） |

## 流程 9：测试用例增删与用例清单门（2026-11-13 误删实证）

### 触发时机
- 新增 / 删除 / 改名任何 `*.test.js` 用例（补分支断言、重构测试、退役旧用例）
- 门禁报 `[TEST-LOST]` / `[TEST-FILE-LOST]` / `[TEST-UNREGISTERED]`

### 命令
```powershell
node scripts/check-test-manifest.js            # 核对清单 vs 现有用例
node scripts/check-test-manifest.js --update   # 合法增删后刷新基线（必须紧接着 review diff）
npm test                                       # 只证明「跑到的用例都过」，不证明「用例没少」
```

### 验证口径
- 清单 `scripts/test-manifest.json` 按「文件::标题」锁定全量用例。
- `--update` 后 `git diff scripts/test-manifest.json`：只允许出现「本次新增标题」与「本次有意删改标题」；出现非意图删除行 → 立即停止并恢复被删用例（规则 §20-M8）。
- 门禁属 VERIFY_ONLY：已同批挂 `verify` + `verify:offline`，并在 `check-gate-mounts.js` 登记（当前 28 门）。

### 踩过的坑
| 现象 | 根因 | 对策 |
|---|---|---|
| 补新用例后全量仍绿，但总数比预期少 1 | Edit 整块替换把相邻旧用例一起替换掉 | 改后跑清单门；`--update` 前先数 `test(` 增删 |
| `--update` 一次性接受大段删除 | 未 review manifest diff | 基线 diff 只允许本次意图内增删 |
| `RULES_ROOT` 与真实仓库混用导致误报 | 自测夹具环境变量泄漏 | 自测只在 `scripts/check-test-manifest.test.js` 内设置，不导出手工命令 |

## 流程 10：计量/配额类门禁的新增与加固（2026-11-13 配额制评估实证）

### 触发时机
- 要给「按字节/按条数/按数量计」的门禁加判据（规则体积、包体、用例数、配置项数）
- 门禁长期全绿但余量已接近上限，怀疑「满额无预警」
- 有人提议给门禁做结构性升级（分节预算、多级配额、自动定标）

### 落地四步
1. **先量再说**：实跑门禁取「实测 / targetBytes / 硬顶」三值，别用基线字段代替实测（基线可滞后）。
2. **只补有实际后果的旁路**（规则 §22-G8.4 四问）。无实际后果 → 记技术债 + 触发条件，不写代码。
3. **按 G8.1–G8.3 实现**：OK 行打印 `实测/target（硬顶 N）`；近限 WARN 独立于 FAIL；计量参数加上界常量。
4. **自测夹具用生产字段全集**（§22-G9），新增判据后跑 `node scripts/check-test-manifest.js` 刷新用例基线。

### 判据口径（本项目现行）
```powershell
node scripts/check-rules-size.js    # inject 16383/16384B（硬顶 30720）；余量<512B 出 [L0-HEADROOM]
```
- `inject > targetBytes && 净增 > 0` → `[QUOTA]` FAIL（满额后任何净增都拦）；余量不足时**先淘汰/下沉等量旧条**，再 `--update` 类操作。
- 改 `scripts/rules-size-baseline.json` = 显式评审动作：单独 commit + 写明「改了什么/为何必须/谁批」。

### 踩过的坑
| 现象 | 根因 | 对策 |
|---|---|---|
| 门禁显示 `16383B/30720B`，误以为还剩 14KB | OK 行只打印硬顶，未打印目标位 | 按 G8.1 改为 `实测/target（硬顶）` |
| 余量只剩 1B 却全绿零提示 | 「>target」WARN 被 `[QUOTA]` FAIL 分支覆盖 | 按 G8.2 单列余量 WARN |
| 新判据自测首跑假红 | 夹具 baseline 只有 4 个字段，被既有判据误伤 | 按 G9 复用生产字段全集 |
| 新门禁判据拍脑袋上线即红 | 未先 dry-run 摸底存量分布，FAIL 条件误伤大批存量文件 | 定 FAIL 条件前先全仓扫描分布（P3-48 实证：「缺 BOM 即 FAIL」会红 21 个，摸底后定「缺 BOM 且含非 ASCII 才 FAIL」0 误报）；挂载纪律见归档 §22-G1.1（三同步含 test 基线数组） |

## 流程 11：后台配置类改动的真机生效与验证（2026-12-09 P3-58 实证）

### 触发时机
- 新增/修改 `admin_config` 键并通过 `config_public` 下发到客户端（阈值、时限、文案、开关）
- 需要证明「后台改配 → 客户端行为变化 → 恢复默认」整条链

### 标准动作
1. **先分清两端生效路径**：服务端读 `getConfig()`（order-action 30s 进程缓存）；客户端只在 `bootstrap()` 冷启动时拉 `config_public` 并按 `CLOUD_MAP` 映射 → **后台改配后客户端必须重启小程序**（重新冷启动）才生效。
2. **客户端改动必须上传新体验版**：旧体验版不含新 `CLOUD_MAP` 键，真机永远按旧默认值走；验证前先看启动页版本号（P3-58 实证：v1.6.40 上 3000 不生效，v1.6.41 立即生效）。
3. **`admin-action config_public` 有进程内 TTL 缓存（约 5 分钟）**：`config_set` 后立即回读可能仍是旧值 → 要即时验证就**重部署 admin-action 清缓存**，并以「DB 回读 + config_public」双证据。
4. **真机回归用“阈值之间”测试单**：S2 单临时改 `location` 与 `confirm.items.location.value` 到 200m<距离<新阈值 的点位（如 lat+0.012≈1.3km），冷启动后看「发起履约申请」按钮；完成后**恢复 admin_config 与订单地点并回读**。
5. 验收四连：默认值 → 改大 → 改小/非法（0 值拒绝）→ 恢复默认；每步都留云端回读值。

### 踩过的坑
| 现象 | 根因 | 对策 |
|---|---|---|
| 后台改配成功，真机按钮仍按旧阈值判断 | 手机跑的是旧体验版，不含新 CLOUD_MAP 映射 | 上传新体验版并确认启动页版本号后再验 |
| `config_set` 返回 updated，`config_public` 仍是旧值 | admin-action 进程内配置 TTL 缓存 | 重部署 admin-action（或等 TTL）后双证回读 |
| 用“重合点位”做改配回归，看不出差异 | 距离 < 原阈值，改配前后都可点 | 选 200m<距离<新阈值 的偏移点位；验后恢复 |
| 真机验证后忘记恢复配置/地点 | 只关注按钮变化 | 收尾清单加「admin_config 200/50 + 订单原地点 + status 不变」三项回读 |

## 流程 12 · 新增/改造云函数 action 的四件套（2026-12-13 P3-72 实证）
1. A/B 自动用例：HANDLERS 新增 action 会自动生成 `auto_<fn>_<action>` 用例并与基线对比（基线 unknown → 现网实现必 diff），必须在 `cloudfunctions/_shared/ab_equivalence.js` 的 known-evolution 数组登记一行并写原因（本会话：`auto_pm_extend_pay`）。
2. 用例清单：`node scripts/check-test-manifest.js --update`，review diff 只含新增用例。
3. 台账计数三处同步：`docs/tech-debt-inventory-20261123.md` 头部「A/B 总数 / known / 用例数」三值，否则 `check-tech-debt-header` 报 `[COUNT-DRIFT]`；自动用例会让 A/B 总数 +1。
4. 空 catch：新增 `catch (e) {}` 会触发 `[NEW-SILENT-CATCH]` FAIL，补 `log.d(...)` 后重跑。
部署与回读：先 commit 再 deploy；串行 CLI；`tcb fn code download` 逐文件 SHA 比对；`tcb fn detail` 核对 Nodejs16.13/超时/触发器未变。
