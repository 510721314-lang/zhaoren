# 三重备份与恢复演练 SOP

> 适用场景：定期/交付前做完整备份；代码层 + 云端配置 + 云端 DB 数据兜底；从备份恢复（含演练）；核对备份完整性。

## 前置条件

- 三重备份：**git bundle**（代码层）+ **robocopy 热备**（代码层）+ **云端 DB 导出**（数据层），缺一不可
- 单根目录口径（2026-12-12 迁移，取代 12-11 双根口径）：**H: 盘已不可用（用户确认）**，节点备份与计划任务日链统一落 `C:\zhaoren-bak`：
  - **节点备份**（bundle/热备/manual 数据层/资产/CHECKSUMS）→ `C:\zhaoren-bak`
  - **计划任务日链**（full/incr/verify 产物与日志）→ `C:\zhaoren-bak`（full\ / incremental\ / logs\）
  - 密钥统一落 `C:\zhaoren-bak\KEY\`（admin-key / backup-enc-key；2026-12-11 曾因密钥迁入 KEY 子目录而脚本仍指旧路径致 12-01 起全 FAIL；2026-12-12 H 盘不可用再迁回 C 根 KEY，**改根必须同步 `scripts/auto-backup.ps1`、`raw-export-encrypted.ps1`、`raw-decrypt.ps1`、`check-audit-prune.ps1` 四处密钥/根路径**——H-E-6.33 同类教训）
- 备份脚本密钥：`-AdminKey` 参数或环境变量 **`AWK_KEY`**（backup.ps1/restore.ps1 兼容旧名 `ADMIN_WEB_KEY`）；云端 DB 导出走 admin-action `export_admin_config` / `export_collection`（需 X-Admin-Key）
- 相关脚本（磁盘真实存在）：
  - `c:\zhaoren\.predeploy\manual-backup.ps1`（**L2+L3+L5+L6+L7 数据层正脚本**，必须用这个；2026-10-01 修复两处过时：export 需 confirm 二次确认、cli 探测旧机器路径；2026-10-09 实测 36 集合全导出 + 20 函数代码 + 32 索引台账；**2026-10-13 补 `complaint` → 37 集合**，与服务端 `EXPORT_COLLECTIONS` 白名单对齐）
  - `c:\zhaoren\.predeploy\backup.ps1`（L2+L3+L5 全量，但 **L2/L3 未带 `confirm:true` → 直接跑会全部返回 `export_need_confirm`/0 数据，勿作为数据库备份入口**；仅 L5 函数元数据可用）
  - `c:\zhaoren\.predeploy\restore.ps1`（先 dry-run 校验 SHA256，仅恢复 admin_config）

> **备份范围（2026-10-09 加入 L6/L7）**：`manual-backup.ps1` 现产出 L2 admin_config 快照 + L3 **37 集合全量**（2026-10-13 补 `complaint`）+ [L6] 云端下载 20 个已部署云函数代码到 `meta\functions_code\<fn>\` + [L7] 索引设计台账到 `meta\index_ledger.json`。
>
> **L6 口径变更（2026-11-12 T-13.3-A，用户批准）**：下载成功后**剔除 `node_modules`**（实测 29 目录 / 374MB，占备份体积约 99%），仅备份源码（约 296 文件 / 3.2MB），心跳写 `L6_PRUNE_NM`。**恢复云端函数必须走 `--remote-npm-install`**（或 IDE「云端安装依赖」），不得直接上传备份目录，否则报 `Cannot find module wx-server-sdk`。校验和门禁已豁免 `meta\functions_code\` 逐文件哈希，不受影响。
> 另：`manual-backup.ps1` **独立手动运行无外层看门狗**（仅 `scripts/auto-backup.ps1:256` 有 1800s `Wait-Process`），挂起时需手动终止进程。
> **索引核对与创建（已闭环，2026-10-13 更新）**：wx-server-sdk 无 listIndexes/createIndex，但 **tcb 直连通道可用**——`node scripts/tcb-scan-indexes.js` 读云端实际索引（落盘 `.tmp-tcb/indexes-actual.json`）、`node scripts/tcb-diff-indexes.js` 对比设计台账（`meta/index_ledger.json`，由 [`scripts/dump-index-ledger.js`](file:///c:/zhaoren/scripts/dump-index-ledger.js) 提取 init-db 的 `INDEXES` 生成）、`node scripts/tcb-exec.js <cmd.json>` 建缺失索引（`createIndexes` 须 `background:true`）。**不再需要控制台手工核对/重建**。2026-10-13 实测：设计 33 条 / 已建 33 条 / 缺失 0。`demand` 的历史手工增量索引同样被扫描纳入。
> ⚠️ 坑（2026-10-09 实测）：跑数据库备份请用 `manual-backup.ps1`（带 `-AdminKey` 或设 `AWK_KEY`/`ADMIN_WEB_KEY` 环境变量）。若脚本默认报 `New-Item Path 为空`，是 `-BackupDir` 解析视为空，显式传 `-BackupDir "C:\zhaoren-bak\zhaoren_backup_yyyyMMdd-HHmm"` 即可。L7 的 node 调用需临时把 `$ErrorActionPreference` 置 Continue（Stop 模式下 node 的 stderr 会被转成终止错误），且 dump 脚本成功时只写 stdout 不写 stderr。

## 步骤

### 1. 代码层备份（git bundle + robocopy 热备）

```powershell
# git bundle（含历史），备份后立即记录 SHA256 + verify
git -C c:\zhaoren bundle create "C:\zhaoren-bak\zhaoren-$(Get-Date -Format 'yyyyMMdd-HHmmss').bundle" --all
git -C c:\zhaoren bundle verify "C:\zhaoren-bak\zhaoren-<ts>.bundle"
Get-FileHash "C:\zhaoren-bak\zhaoren-<ts>.bundle" -Algorithm SHA256 | ForEach-Object { $_.Hash } |
  Add-Content "C:\zhaoren-bak\CHECKSUMS.txt"
```

- robocopy 热备（精确命令来自 `.trae/rules.md` L51 铁律）：

```powershell
robocopy c:\zhaoren "C:\zhaoren-bak\zhaoren_files_$(Get-Date -Format 'yyyyMMdd-HHmmss')" /MIR /XD .git node_modules .trae .tmp-cloud-runner
# 恢复（rules.md L79）: robocopy <热备份目录> <恢复目录> /MIR
```

  - 坑（rules.md L83）：IDE 运行时文件会在 robocopy 后新增到备份目录外，完整性核查重点是核心目录 **miniprogram/ + cloudfunctions/**
- push 到 GitHub 因 443/TLS 波动失败时**不阻塞本地开发**：先 bundle 兜底，网络恢复后 `git -c http.proxy= -c https.proxy= push origin master` 补推

### 2. 云端 DB 导出（manual-backup.ps1）

```powershell
& 'c:\zhaoren\.predeploy\manual-backup.ps1' -AdminKey "<key>"
```

- 产物：`C:\zhaoren-bak\zhaoren_backup_<yyyyMMdd-HHmm>\`（`admin_config/` + `db/` + `meta/` + `manifest.json`）
- **39 个集合**（2026-12-09 manifest 实测口径，含 pay_transaction/settlement/admin_accounts/withdraw_lock/legal_doc/questions/exam_sessions/certificates/study_records/study_content/service_sop 等；空集合也导出为 0/0；服务端 `EXPORT_COLLECTIONS` 白名单为权威）
- L6 口径（2026-11-18）：云函数代码下载走 **tcb CLI**（`tcb fn code download <fn> <dest> --env-id <env>`，API 密钥认证不依赖 DevTools 登录态），非 cli.bat

### 4. 异地备份（飞书云空间 lark-cli，可选但推荐）

```powershell
# 目标目录 folder_token=RCsff3kGUlKhpud1KVFckJOhnGc (zhaoren-backup)
# 首次使用（一次性）: lark-cli config init --new（浏览器/扫码完成应用配置）→
#   lark-cli auth login --domain drive --no-wait --json（用户身份; 取 verification_url+device_code 并生成二维码给用户）
#   → 用户授权后 lark-cli auth login --device-code <code> 续轮询完成登录
# ⚠️ 必须 --as user: bot 身份看不到用户云盘（实测报权限错/空成功）
# ⚠️ 实测(2026-10-13): --local-dir 传 TEMP 绝对路径被判 unsafe file path（解析为相对 cwd 之外）→
#   staging 必须位于 cwd 内: c:\zhaoren\.backup-lark（.backup-*/ 已 gitignore），命令传相对路径
$stage='c:\zhaoren\.backup-lark'
# 把 bundle + zhaoren_backup_<ts>.zip（DB 导出 zip，命名对齐历史惯例）+ CHECKSUMS.txt 拷进 $stage
# 复核差异
lark-cli drive +status --as user --local-dir ".backup-lark" --folder-token RCsff3kGUlKhpud1KVFckJOhnGc --format pretty
# 推送（新文件会 uploaded；更新已有文件需 --if-exists overwrite，默认 skip 不会覆盖远程同名不同内容）
lark-cli drive +push --as user --local-dir ".backup-lark" --folder-token RCsff3kGUlKhpud1KVFckJOhnGc --if-exists overwrite --format pretty
# 再跑 +status 复核应全部 unchanged
```

- 铁律：**先 `+status`（精确 SHA）再 `+push`，push 后再 `+status` 复核**，三者落地才视为异地备份成功。
- 坑：`+push` 默认 `--if-exists=skip` 不覆盖远程同名文件；CHECKSUMS 等会被反复追加的文件必须用 `--if-exists overwrite`。

### 4.1 第三地：云服务器镜像 + 存档（2026-12-12 接入，零安装）

> 作用：与飞书并行的**第三份**（代码镜像 + 备份文件存档）。**不替代** CloudBase 与主备份链；单盘无冗余，不可作唯一异地。

- 主机：腾讯云 CVM `ins-gfy93wrv`（成都 / 2C2G / 50G，可用约 41G），`ubuntu@1.14.92.35`
- 密钥：`C:\zhaoren_key\KEY\openclaw-ops_ed25519`（**权限须仅当前用户可读**，否则 SSH 拒绝：`icacls <key> /inheritance:r /grant:r "$env:USERNAME:R"`）
- 服务器端：`~/zhaoren.git`（bare 镜像）、`~/zhaoren-bak/{full,incremental}`（存档）

```powershell
$env:GIT_SSH_COMMAND = 'ssh -i "C:\zhaoren_key\KEY\openclaw-ops_ed25519" -o StrictHostKeyChecking=accept-new'
# ⚠️ 禁用 `-o UserKnownHostsFile=NUL`：Windows 下会在当前目录生成名为 NUL 的文件（git status 出现 ?? NUL）
# 一次性：本地加镜像 remote（不入库，新机需重配）
git remote add mirror ubuntu@1.14.92.35:zhaoren.git
# 同步代码（分支 + 标签）
git push mirror --all; git push mirror --tags
# 同步备份文件（bundle + 分片 + sha 清单）
scp -i "C:\zhaoren_key\KEY\openclaw-ops_ed25519" <files> ubuntu@1.14.92.35:zhaoren-bak/
```

- 校验判据（三者都要过）：①服务器 `git --git-dir=$HOME/zhaoren.git log -1 --format=%H` == 本地 `git rev-parse HEAD`；②`cd ~/zhaoren-bak && sha256sum -c code-sha256-*.txt` 全 `OK`；③`df -h ~` 余量充足（当前 41G）。
- 实测（2026-12-12）：镜像 HEAD=`6fd32d82` 与本地一致；4 个文件 SHA 全 OK；`~/zhaoren-bak` 占用 83M。
- 安全注意：22 对公网开放（已装 fail2ban）；后续建议禁密码登录、限来源 IP；服务器未装 rclone/coscli，COS 内网拉取待接入。

### 3. 恢复演练（restore.ps1，默认 dry-run）

```powershell
# dry-run：只校验 SHA256 完整性，不写云端
powershell -ExecutionPolicy Bypass -File c:\zhaoren\.predeploy\restore.ps1 -BackupDir 'C:\zhaoren-bak\zhaoren_backup_<ts>'
# 真恢复：输入 YES 确认，仅恢复 admin_config
powershell -ExecutionPolicy Bypass -File c:\zhaoren\.predeploy\restore.ps1 -BackupDir 'C:\zhaoren-bak\zhaoren_backup_<ts>' -Force
```

## 验证

- **SHA256 校验收口**：每份 `.json` 重算 SHA256 比对同名 `.sha256`；`CHECKSUMS.txt` 记 bundle 哈希
- **DB 完整性**：每集合 JSON 可解析 + `total == list.Count` + `manifest.total_tables` 与实际导出集合数一致
- **admin_config 快照对照**：与线上 `config_get` 关键值（env / mock 开关）核对
- **git bundle**：`git bundle verify` 确认 HEAD 与本地一致

## 坑

- **配额约束（2026-12-11 新增）**：云函数调用次数配额周期内 <5万 时，暂停 full/manual 数据层重跑（39 表分页导出数千~万级调用）；incremental（仅 5 张热表）与 verify 可继续。余量 <1万 走常驻规则禁一切写操作。以面板「调用次数」为准（用户每日提供）。
- **密钥迁移必须同步脚本路径（2026-12-11 事故沉淀）**：密钥文件挪目录后，auto-backup.ps1 等硬编码路径脚本会静默断链——表现为计划任务连续 FAIL 且 CSV 失败原因列写明路径，首现即查路径而不是重试。

### 6. 腾讯云 COS 异地备份（设计稿 · 待接入，2026-12-11）

> 账号 ID `100018586445`。仓内此前无腾讯云备份记录，本节为新增通道设计，待用户补齐桶与密钥后实施。

- 前置输入（AI 不代查/不代建）：①COS 存储桶名（`<名称>-<APPID>`，APPID 为 125 开头串 ≠ 账号 ID）+ 地域；②API 密钥（CAM→API 密钥管理）存 `C:\zhaoren-bak\KEY\cos-credential.txt`（`secret_id=…` / `secret_key=…` 两行，不入库）
- 通道定位：与飞书**双异地并行**（full 产物三件套 bundle + DB zip + CHECKSUMS 双推）
- 工具：coscli（腾讯云官方 CLI）；流程对齐飞书三步闭环纪律：上传 → `list` 核对 → 本地 SHA256 与 ETag/回读比对
- 桶侧建议：开版本控制 + 生命周期保留最近 5 节点（对齐飞书 B-4 口径）
- 接线点：`auto-backup.ps1` full 模式 Lark 推送段之后追加 COS 上传段；首次接入后择机跑一次 full 验证（避开配额紧张期）

- `export_admin_config` / `export_collection` **需 `confirm:true` 二次确认**，否则返回 `export_need_confirm`
- 网关**间歇 504**（3s 硬限 + 冷启动，同一请求上次成功下次超时）→ 调用必须带**重试循环**（5 次 × 间隔 1s，通常第 2 次成功）；失败集合补拉后手动更新 `manifest.total_tables`
- `backup.ps1`（旧版）的 CLI 探测仍写 `C:\Users\DC\Desktop`，且 L2/L3 不带 `confirm:true` → 数据层备份优先用 `manual-backup.ps1`
- DB **恢复未实现**：`restore.ps1` 当前仅恢复 admin_config，DB 数据恢复需 admin-action 新增 `import_collection` action
- `export_collection` 单表硬限 10000 条（超限 `truncated=true`）；敏感字段脱敏是展示级，真恢复用未脱敏 admin_config
- PS5 下 `& $cli 2>&1` 会把 cli.bat 的 stderr 包成 NativeCommandError 中断脚本 → L5 用 `Start-Process` 重定向 stdout/stderr（backup.ps1 已如此处理）

### 5. 飞书远端历史包月度清理（B-4，人工月度，2026-11-13 裁定接受现状不自动化）

- 策略：远端文件夹（folder_token=RCsff3kGUlKhpud1KVFckJOhnGc）只保留**最近 5 个备份节点**，更早的手动删除。
- 步骤：①`lark-cli drive +status --as user --local-dir ".backup-lark" --folder-token RCsff3kGUlKhpud1KVFckJOhnGc --format pretty` 列远端现有文件；②按文件名时间戳排序，识别第 6 个以前的旧节点（bundle/zip/CHECKSUMS 同批同删）；③到飞书云空间网页端手动删除（CLI 删除动作不进脚本，避免误删）；④删除后在 `docs/deploy-log.md` 或会话记录留一行「远端清理 n 个节点」。
- 口径：每次全量备份推送产生一组新文件（bundle + zip + CHECKSUMS），5 节点 ≈ 15 个文件为正常水位。