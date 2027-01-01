---
name: cloud-backup-restore
description: 找人帮忙云端全量备份与恢复（DB 导出 + 云函数代码 + admin_config）。Use when 用户要求执行云端全量备份到本地、备份/恢复 admin_config、用备份重新部署云函数、或核对备份链完整性。Do not use for 日常代码提交或小程序体验版上传。
---

# 云端全量备份与恢复（zhaoren 专用）

## 触发词

| 触发 | 动作 |
|------|------|
| "请执行云端全量备份到本地 [路径]" | 跑 `.predeploy/backup.ps1 -BackupDir [路径]` |
| "请备份 admin_config 到本地" | 只跑 L2：调 admin-action `export_admin_config` |
| "请从 [路径] 恢复到云端" | 跑 `.predeploy/restore.ps1 -BackupDir [路径] -Force`（先 dry-run 校验 SHA256） |
| "请用 [路径] 的云函数重新部署" | 逐函数 `cli cloud functions deploy` |

## 前置常量（每次必带）

- CloudBase env: `cloud1-d9gkefwcp5c777088`
- AppID: `wxbc4a4afacdf234f5`
- admin_web_key: `<不入库, 向管理员索取或 init-db generate_admin_web_key 生成; 脚本通过 -AdminKey 参数或环境变量 ADMIN_WEB_KEY 传入>`
- HTTP 网关: `https://cloud1-d9gkefwcp5c777088-1482004365.ap-shanghai.app.tcloudbase.com/api`
- CLI: 主用安装 `C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat`（2026-10-13 实测；原「桌面动态探测」已作废——桌面旧拷版移入 `Desktop\工具\微信WEB开发者工具`，manual-backup.ps1 的 L6 探测已同步修正）。**2026-11-18 更新：L6 云函数代码下载已从 cli.bat 改为 `tcb fn code download`**（cli.bat 依赖 DevTools 登录态，未登录时 `tcbGetEnvironments` 失败致 21 函数全败；tcb CLI 用 API 密钥认证，不依赖 DevTools）。tcb.cmd 路径：`C:\Users\DC\AppData\Roaming\npm\tcb.cmd`
- HEAD: `git log --oneline -1` 先确认版本

## 备份范围（四层，缺一不可）

### L1 代码三层（已有）
GitHub push → git bundle → robocopy hot backup（`.predeploy.ps1` + `.predeploy/backup.ps1` 独立于代码三层）

### L2 admin_config 快照（每次必做）
- 调 admin-action `export_admin_config`：POST 网关, X-Admin-Key, body=`{"action":"export_admin_config"}`
- 返回：`{ok:true, data:{config:{...}, exported_at, git_head, git_short}}`
- 脱敏：idcard_aes_key/admin_web_key 只返回存在性布尔 set 字段，不返回值
- 存：`backup/admin_config/YYYYMMDD-HH.json` + `.sha256`
- 完整性：SHA256 文件内容

### L3 DB 全量导出（20+ collection）
- 调 admin-action `export_collection`：`POST 网关 {"action":"export_collection","collection":"xxx","page":1,"page_size":100}`
- 白名单 **37 表**（服务端 `EXPORT_COLLECTIONS` 权威口径）：admin_config, admin_web_sessions, user_account, partner_profile, demand, demand_draft, order_main, order_status_log, order_confirmations, emergency_contact, credit_score_log, platform_event, audit_log, system_notice, disclaimer_signature, evaluation, blog_post, blog_like, blog_comment, safety_report, im_conversation, im_message, withdraw_record, exam_bank, config_history, no_show_report, complaint, user_profile, partner_exam, partner_apply, dispute, withdraw_request, credit_log, insurance_record, report, sms_log, device_bind
- 分页：返回 `{has_more:boolean, page, page_size, total, truncated}`，page 递增直到 has_more=false
- 敏感脱敏：phone(138****1234), idcard_no(1101********1234), real_name(张*三), address(前6字***), openid(前4****后6), password/secret/token(***REDACTED***)
- 单表上限 10000 条（超限 truncated=true）
- 存：`backup/db/<collection>.json` + `.sha256`
- 失败静默跳过（返回 `{ok:false, code:'export_bad_collection'}` 或网关 400）

### L4 云存储清单（仅元数据）
- CloudBase HTTP API 列 /storage/ 全部文件
- 仅存：fileID + URL + size + sha256
- 恢复时手动核对关键图片/证件是否存在

### L5 函数元数据
- `cli cloud functions info --env cloud1-d9gkefwcp5c777088 --project c:\zhaoren`
- 存：`backup/meta/functions_info.txt`
- 网关路由：CloudBase 控制台手工记录 path → function → auth

## 完整备份脚本

```powershell
# 快速全量备份（自动生成目录）
powershell -ExecutionPolicy Bypass -File .predeploy\backup.ps1

# 指定目录
powershell -ExecutionPolicy Bypass -File .predeploy\backup.ps1 -BackupDir 'C:\zhaoren_backup_20260921'

# 恢复先 dry-run 校验
powershell -ExecutionPolicy Bypass -File .predeploy\restore.ps1 -BackupDir 'C:\zhaoren_backup_20260921'

# 确认恢复（输入 YES）
powershell -ExecutionPolicy Bypass -File .predeploy\restore.ps1 -BackupDir 'C:\zhaoren_backup_20260921' -Force
```

## 完整性校验标准

| 层 | 校验 | 通过 |
|----|------|------|
| L2 | admin_config JSON 可解析 + 密钥字段只返回布尔 | ✅ |
| L3 | 每表 SHA256 文件匹配 + total > 0 时 list 非空 | ✅ 37 表全导出 |
| L5 | functions_info.txt 存在且含函数名 | ⚠️ CLI 可能找不到 → skip |
| 全局 | manifest.json git_head 与 `git rev-parse HEAD` 一致 | ✅ |

## 实测记录（2026-09-21）

- admin-action 新增 export_admin_config + export_collection，部署成功 32.7 KB
- 脚本跑通：25 table 全导出，26 SHA256 全过
- L5 CLI 未找到（当前 PowerShell 会话未发现 cli.bat），但脚本正确 skip
- 恢复脚本当前支持 SHA256 校验 + admin_config 恢复，DB restore 待 admin-action 新增 import_collection action

## 实测记录（2026-10-09 补充）

- **正确脚本 = `manual-backup.ps1`**（带 `confirm$true`）。`backup.ps1` 的 L2/L3 未带 confirm → 全部返回 `export_need_confirm`，表现为每表 `[SKIP] ... 0/0`（看似成功实为空）。数据库备份入口统一用 manual-backup.ps1。
- **备份范围已扩（2026-10-09）**：manual-backup.ps1 现含 L6（`cli cloud functions download` 逐个下载 20 个已部署云函数代码到 `meta/functions_code/<fn>/`）+ L7（`scripts/dump-index-ledger.js` 提取 init-db 的 INDEXES → `meta/index_ledger.json`）。manifest 新增 `has_functions_code` / `has_index_ledger` 布尔标记。
- **「索引只能控制台核对」已过时（2026-10-09 更新，重要）**：wx-server-sdk 确实无 listIndexes/createIndex，但 **tcb CLI 直连通道已打通**——`node scripts/tcb-scan-indexes.js` 可读取**云端实际索引**（逐集合 listIndexes），`node scripts/tcb-exec.js <cmd.json>` 可执行任意 nosql 命令（含 createIndexes）。设计台账（index_ledger.json）≠ 云端实际，**一切以扫描为准**。2026-10-09 首扫实证：demand 设计 5 条索引中仅 grab_pending_scan（手工）存在，其余 4 条（含大厅查询所需 2 条）均未建 → **提审前必须跑一次扫描核对缺失清单并补齐**。
- **L7 的坑**：①脚本顶部 `$ErrorActionPreference='Stop'` 会把 node 命令的 stderr 转成终止错误 → 调 node 前临时置 `Continue`；②dump-index-ledger.js 成功时只写 stdout 不写 stderr（成功信息走 `process.stdout.write`），否则 Stop 模式下就算文件已生成也会被 catch 误判 FAIL。
- **admin_web_key 若遇网关 401（HTTP 401 空响应体）＝密钥失配**（期间被轮换）。处置：不能靠原 key 重试；①浏览器 admin-web F12 → `localStorage.getItem('admin_web_key')` 取当前有效 key，或 ②init-db 云端测试 `{"action":"generate_admin_web_key","reason":"..."}` 重新生成（注意：需要管理员身份 OPENID 在白名单，且回滚后旧 key 全部失效）。生成返回形如 `AWK-<64hex>`，写库后 `admin_config.admin_web_key_set=true`。
- **36 集合全量**（2026-10-09 实导，含 exam_bank/config_history/no_show_report）：demand 780 / order_main 210 / order_status_log 843 / audit_log 3053 / platform_event 2845 等；三级校验（SHA256 回读 + JSON 可解析 + total==list.Count）异常 0。
- **异地备份（飞书 lark-cli）**：目标 folder_token=`RCsff3kGUlKhpud1KVFckJOhnGc`。⚠️ 2026-10-13 实测修正：①**必须 `--as user`**（bot 看不到用户云盘）；②`--local-dir` 实际必须在 **cwd 内**（TEMP 绝对路径被判 `unsafe file path`）→ staging 用 `c:\zhaoren\.backup-lark`（`.backup-*/` 已 gitignore），命令传相对路径；③首次使用需 `lark-cli config init --new`（浏览器/扫码）→ `auth login --domain drive --no-wait --json`（device-flow：二维码给用户）→ 用户授权后 `auth login --device-code <code>`。流程：`+status` 精确比对 → `+push`（已有文件需 `--if-exists overwrite`，否则 CHECKSUMS 等被反复追加的文件被 skip）→ 再 `+status` 复核全部 unchanged。

## 索引核对与创建（tcb 直连，2026-10-09 起）

- **前提**：本机已安装 `@cloudbase/cli`（3.x）且 `tcb login` 过（登录态本地复用；`tcb env list` 能看到环境即就绪）。env 由脚本从 `miniprogram/envList.js` 自动读取。
- **读云端实际索引**：`node scripts/tcb-scan-indexes.js [输出.json]`（默认落盘 `.tmp-tcb/indexes-actual.json`；摘要含每集合索引名+键+唯一性）
- **建索引**（非唯一示例；务必带 `background:true` 不阻塞查询）：
  1. 写命令文件 `cmd.json`：
     ```json
     [{"TableName":"partner_profile","CommandType":"COMMAND","Command":"{\"createIndexes\":\"partner_profile\",\"indexes\":[{\"key\":{\"status\":1,\"accept_switch\":1,\"credit_score\":1},\"name\":\"idx_status_switch_credit\",\"background\":true}]}"}]
     ```
  2. 执行：`node scripts/tcb-exec.js cmd.json`
- **Windows 大坑（务必走包装器）**：PowerShell 5.1 向 CLI 传「含引号的 JSON 参数」会剥引号/双层转义错乱（表现为 `JSON position 2 / position 60 解析失败`），`cmd /c` 又会被 Trae 安全策略拦截——**一律用 `scripts/tcb-exec.js`（JSON 文件 + spawnSync 数组传参），禁止在命令行直接拼 JSON**。
- **签名要点**：v3 参数是 `--env-id`（`--envId` 已废弃但有兼容告警）；管理命令（listIndexes/createIndexes）走 `CommandType:"COMMAND"`；加 `--json` 输出更易解析。
- **MgoCommands 结构**：`[{TableName, CommandType(QUERY/INSERT/UPDATE/DELETE/COMMAND), Command(mongo 命令 JSON 字符串)}]`，官方文档：https://cloud.tencent.com/document/api/876/129012
- **2026-10-09 全量实战**：39 集合扫描 → 设计 32 条仅 4 条已建 → **补建 28 条全部到位**（工具链 tcb-exec/scan/diff；批次特性：逐条执行、某条失败即中止，续跑剔除后重发即可）。案例：admin_accounts 存量 2 条重复 admin 记录（admin_account_create 无查重、疑重复提交）→ 备份完整记录并物理删除较早 1 条后，unique 索引建成（复核 count=1）。幽灵集合 9 个（user_profile/partner_exam/partner_apply/dispute/withdraw_request/credit_log/report/sms_log/device_bind——扫描报 NamespaceNotFound 属正常，无对应设计索引）。

## 实测记录（2026-10-13 补）

- **DB 恢复已实现**：admin-action 新增 `config_restore`（admin_config 快照恢复）+ `import_collection`（DB 集合逐表回灌，`mode='replace'` 分页清空 + 分块批量插入，`INSERT_CHUNK=500`），二者均 `confirm:true` 门控 + 写 `platform_event(P1)`。`restore.ps1` 第 5 节已接线，逐集合调 `import_collection`（带 `$okTables/$failTables` 统计）。
- **备份清单补 `complaint`**：`manual-backup.ps1` 的 `$COLLECTIONS` 由 36 → **37**，与服务端 `EXPORT_COLLECTIONS` 白名单对齐（此前 `20261010-1827` 那次 manifest=35 的口径差即因清单不一致）。

## 实测记录（2026-10-13 节点备份 — 五通道 + 恢复演练全绿）

- **BOM 事故**：`manual-backup.ps1` / `restore.ps1` 于当日早间编辑中丢 UTF-8 BOM → PS5.1 整脚本 ParserError（**备份链整体不可用**）；修复=补回 BOM（前 3 字节 `EF BB BF`）+ L6 探测补主用 x86 安装路径（原三候选全失效会致云函数代码静默 SKIP）。全仓另补 6 个无 BOM 中文脚本。**纪律：跑备份/恢复链前复检 BOM**（详见 skill: powershell-windows-traps）。
- **L6 首度全自动 20/20**（CLI 路径修复后；对比 2026-10-09「20/20（L6 手动补齐）」）。
- **本次产物**（全部落 `C:\zhaoren-bak`，命名见 rules.md §八）：`zhaoren-full-20261013-144705.bundle`（15.6MB，`--all`）+ `zhaoren_files_20261013-144903\`（915 文件）+ `zhaoren_backup_20261013-1441\`（L2+L3 37 集合+L6 20/20+L7 33 条）+ `zhaoren_assets_20261013-145007\`（项目记忆+skills+rules）；CHECKSUMS 新增 bundle 行 + 3 条 DIR 行。
- **核验实测值**：bundle verify OK（complete history）；热备 915/915 逐文件 SHA（缺失 0/不一致 0）；DB 37/37 SHA+解析+计数 0 异常；**restore dry-run 39 OK / 0 BAD**；异地 3 件（bundle+DB zip+CHECKSUMS）push 后复核 unchanged。
- **节点备份报告范本**：`docs/backup-report-20261013.md`（结构：摘要/范围明细/核验总表/恢复指引/前置修复/记录/已知边界）。
- **已知边界**：functions_code（≈465MB 含 node_modules）不上异地；DB 导出为展示级脱敏；飞书目录保留 5 个历史包（10-07/10-09）未清理。

## 实测记录（2026-11-18 事故加固 + L6 通道切换）

- **L6 通道从 DevTools CLI 改为 tcb CLI**：原 `cli.bat cloud functions download` 依赖 DevTools 登录态，未登录时 `tcbGetEnvironments` 失败致 21 函数全败。新方案用 `tcb fn code download <name> <dest> --env-id <env>`（tcb CLI 用 API 密钥认证，不依赖 DevTools）。命令格式：位置参数 `<name> <dest>`，`--env-id`（`--envId` 已废弃有告警）。每个函数下载约 30-40s（含剔除 node_modules）。
- **tcb CLI PowerShell 引号大坑**：PowerShell 向 `tcb.cmd` 传含双引号的 JSON（如 `--params '{"action":"x"}'`）会被 cmd.exe 剥引号 → `--params 参数不是有效的 JSON 字符串`。`shell:false` spawn `.cmd` 会 EINVAL。**规避方式**：①不需要传 JSON 的命令（如 `fn code download`）直接用 PowerShell 数组传参；②需要传 JSON 的 `fn invoke` 改用 Node SDK + secretId/secretKey，或写临时 JSON 文件后用 `Get-Content` 读取传入。
- **init-db 部署后回读核验**：`tcb fn code update init-db --env-id <env> --dir <path>` 部署后，必须 `tcb fn code download init-db <tmp> --env-id <env>` 回读，确认关键代码行已生效（如 all_istest 硬拒绝 `idb_purge_scope_disabled`）。不能仅凭"部署成功"提示判断。
- **备份根目录已改**：从 `H:\zhaoren_bak_day`（下划线）改为 `H:\zhaoren-bak`（连字符）。计划任务：full 00:00 / incr 04:00 / verify 06:00。manual-backup 超时 30→60min。
- **完整备份成功样本**：`H:\zhaoren-bak\full\20261118_2051`，2578s，38 表 + 21 函数 + 49 索引 + raw 加密 + Lark 异地推送全绿。

## 云端只读核验（TP-0 实战，2027-01-01）

> 场景：不改云端数据的技术实核（集合清单/索引/配置行为验证）。凭证与通道同上（tcb-exec.js 包装器）。

- **count 通道不可靠**：`{"count":"<coll>","query":{}}` 的 MgoQuery 响应结构不定（解析出 `[object Object]`；raw-export.js L6 预警的复现）。**存在性判定改用错误文本**：响应含 `NamespaceNotFound` → 集合不存在；否则存在。文档有无再补 `find ... limit 5`（0 条=空集合/未启用，有条数=已启用）。
- **`tcb fn log` 不含定时触发器日志**：`tcb fn log <name>` 返回「无调用日志」不代表定时器没跑（CLI 日志接口不覆盖 timer）。**配置行为验证用数据库时点取证法**：如验证 S1 超时 15min——查最近 S6 单据 `created_at→updated_at` 时点差（实测 15.6/17.6min 吻合）；验证 S0 写点——`created_at→pay_expire_at` 差（测试单精确 1800000ms=30min）；timer 延迟 = `updated_at−pay_expire_at`（≈1 个触发周期）。
- **集合全集权威源**：`scripts/raw-export.js` 的 `COLLECTIONS_ALL`（39 = init-db 32 + 运行时 7）；`tcb-scan-indexes.js` 的名单含历史幽灵探测项（user_profile 等 9 个 NamespaceNotFound 属正常），两份名单用途不同勿混淆。
- **临时脚本纪律**：核验脚本写 `.tmp-tcb/`（gitignore 内），用后即删不入库；逐集合探测 39 次 spawnSync ≈ 2-3 分钟，timeout 设 480s。
- **2026-01-01 实测**：39/39 集合全存在（0 NOT_EXIST）；insurance_record/study_records = 存在但 0 文档（声明建集未启用）；S1/S0 超时配置与 TP-0 报告 v1.1 一致。凭证：[TP-0 实核报告 v1.1](file:///c:/zhaoren/docs/specs/region-joint-operation-tp0-verification-v1.0.md)。

## 已知限制

1. **备份产物为脱敏数据**：`import_collection` 用于「结构 + 条数回灌」；手机号/证件/姓名等敏感值为展示级脱敏（原值仍在云端 DB），真恢复敏感数据需以未脱敏源另行覆盖。
2. **云存储清单 L4 未实现**：CloudBase HTTP API 列 storage 需要额外鉴权 token，暂未接入
3. **单集合 100000 条上限**（2026-12-09 P3-51 由 10000 上调）：export_collection 硬限制，超限 `truncated=true`，恢复时需手工分页；客户端 `manual-backup.ps1` / `backup.ps1` 翻页硬停已同步为 1010 页（page_size=100）
