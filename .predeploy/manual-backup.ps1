# 手动完整备份(等价 backup.ps1 的 L2+L3): admin_config 快照 + DB 全量导出 + manifest
# 用法: & 'c:\zhaoren\.predeploy\manual-backup.ps1' -AdminKey "<key>"
param([string]$AdminKey = '')
$ErrorActionPreference = 'Stop'
if (-not $AdminKey) { throw 'AdminKey required' }
$CLOUD_ENV = 'cloud1-d9gkefwcp5c777088'
$GATEWAY_URL = "https://$CLOUD_ENV-1482004365.ap-shanghai.app.tcloudbase.com/api"
$PROJECT_DIR = 'c:\zhaoren'

$COLLECTIONS = @(
  # 2027-01-01 TP-1 主数据 +11 项(区域联营 P0a), canonical 50 项; 与 init-db COLLECTIONS / backup.ps1 / canonical 同步
  'region', 'partner_org', 'partner_qualification', 'region_org_binding', 'region_assignment_override',
  'region_config', 'region_settlement_rule', 'settlement_ledger', 'settlement_statement',
  'settlement_adjustment', 'region_data_policy',
  # 2027-01-02 TP-7 看板/导出/工单 +1 项 export_task(区域联营 P0b), canonical 51 项
  'export_task',
  # 2026-12-02 重建: 以 cloudfunctions/init-db/index.js 的 COLLECTIONS(32) + 运行时集合(7) = 39 为准。
  # 已删除 9 个幽灵集合: user_profile/partner_exam/partner_apply/dispute/withdraw_request/credit_log/report/sms_log/device_bind
  # 已补 10 个缺失集合: pay_transaction/settlement/withdraw_lock/admin_accounts/questions/exam_sessions/certificates/study_records/study_content/service_sop
  # ⚠️ 前置: admin-action/action_export.js 与 action_import.js 的集合白名单仍是旧 38 项;
  #    未同步并重新部署 admin-action 前, 新增集合会返回 export_bad_collection 并使本脚本以 FAIL 收尾。
  'admin_config', 'admin_web_sessions', 'config_history',
  'user_account', 'partner_profile',
  'demand', 'demand_draft',
  'order_main', 'order_confirmations', 'order_status_log',
  'pay_transaction', 'settlement',
  'emergency_contact', 'credit_score_log',
  'platform_event', 'audit_log', 'admin_accounts',
  'system_notice', 'disclaimer_signature', 'evaluation',
  'safety_report', 'insurance_record',
  'withdraw_record', 'withdraw_lock',
  'complaint', 'no_show_report',
  'im_conversation', 'im_message',
  'blog_post', 'blog_like', 'blog_comment', 'legal_doc',
  'exam_bank', 'questions', 'exam_sessions', 'certificates',
  'study_records', 'study_content',
  'service_sop'
)

$BackupDir = "C:\zhaoren-bak\zhaoren_backup_$(Get-Date -Format 'yyyyMMdd-HHmm')"
New-Item -ItemType Directory -Force -Path $BackupDir, "$BackupDir\admin_config", "$BackupDir\db", "$BackupDir\meta" | Out-Null
Write-Host "[INFO] BackupDir: $BackupDir" -ForegroundColor Cyan

function Invoke-AdminApi($Action, $Params = @{}) {
  $bodyObj = @{ action = $Action } + $Params
  $body = $bodyObj | ConvertTo-Json -Depth 20 -Compress
  try {
    $resp = Invoke-RestMethod -Uri $GATEWAY_URL -Method Post `
      -Headers @{ 'X-Admin-Key' = $AdminKey; 'Content-Type' = 'application/json' } `
      -Body $body -TimeoutSec 60
    # T-13.3-D(2026-11-12 实测): 大响应(~118KB)时 PS5.1 Invoke-RestMethod 返回 String 而非对象;
    #   且 ConvertFrom-Json 遇空键名会报「参数 name 的值无效」, 故用 JavaScriptSerializer(支持空键名, 返回 Dictionary)
    if ($resp -is [string] -and $resp.TrimStart().StartsWith('{')) {
      try {
        Add-Type -AssemblyName System.Web.Extensions -ErrorAction SilentlyContinue
        $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $ser.MaxJsonLength = 67108864
        $resp = $ser.DeserializeObject($resp)
      } catch { Write-Host "[WARN] 大响应解析失败: $($_.Exception.Message)" -ForegroundColor Magenta }
    }
    return $resp
  } catch {
    Write-Host "[FAIL] $Action : $($_.Exception.Message)" -ForegroundColor Red
    return $null
  }
}

function Save-JsonWithHash($Path, $Data) {
  $json = $Data | ConvertTo-Json -Depth 30 -Compress
  [System.IO.File]::WriteAllText($Path, $json, (New-Object System.Text.UTF8Encoding($true)))  # A3(2026-10-20): 集合 JSON 带 BOM, 与 manifest 同口径; 否则 PS5.1 按 GB2312 读会乱码/吞引号
  $sha = (Get-FileHash -Path $Path -Algorithm SHA256).Hash.ToLower()
  [System.IO.File]::WriteAllText("$Path.sha256", $sha, [System.Text.Encoding]::ASCII)
  return $sha
}

# A1(2026-10-20): git 输出为 UTF-8, PS5.1 默认按 GB2312 解码 → 乱码写进 manifest 后, 读端重解码会吞掉闭合引号致 JSON 解析失败(02:30 full FAIL 根因); 仅包住 git 调用
$prevOutEnc = [Console]::OutputEncoding
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$gitHead = (git -C $PROJECT_DIR rev-parse HEAD 2>$null).Trim()
$gitShort = (git -C $PROJECT_DIR log --oneline -1 2>$null).Trim()
[Console]::OutputEncoding = $prevOutEnc

# L2: admin_config 快照
Write-Host "`n===== L2 admin_config =====" -ForegroundColor Yellow
$cfgResp = Invoke-AdminApi 'export_admin_config' @{ confirm = $true }
if ($cfgResp -and $cfgResp.ok) {
  $cfgData = @{
    config     = $cfgResp.data.config
    exported_at = $cfgResp.data.exported_at
    git_head   = $gitHead
    git_short  = $gitShort
  }
  $cfgPath = "$BackupDir\admin_config\$(Get-Date -Format 'yyyyMMdd-HHmm').json"
  $cfgSha = Save-JsonWithHash $cfgPath $cfgData
  Write-Host "[OK] admin_config SHA=$($cfgSha.Substring(0,16))..." -ForegroundColor Green
} else { Write-Host '[SKIP] export_admin_config failed' -ForegroundColor Magenta }

# L3: DB 全量导出
Write-Host "`n===== L3 DB Export =====" -ForegroundColor Yellow
$exportedTables = @()
$failedTables = 0   # T-13.3-E(2026-11-13 双代理 B#1): 失败表计数, 末尾据此退非零, 禁止"缺表还报 DONE"
foreach ($col in $COLLECTIONS) {
  $page = 1; $allDocs = @(); $total = 0; $truncated = $false; $exported = $false
  while ($true) {
    $resp = Invoke-AdminApi 'export_collection' @{ collection = $col; page = $page; page_size = 100; confirm = $true }
    if (-not $resp -or -not $resp.ok) {
      # T-13.3-C(2026-11-12): 分页失败曾静默写出部分数据(实测 order_main total=406 仅 100 条且 truncated=false)
      Start-Sleep -Milliseconds 800
      $resp = Invoke-AdminApi 'export_collection' @{ collection = $col; page = $page; page_size = 100; confirm = $true }
    }
    if (-not $resp -or -not $resp.ok) {
      # 重试仍失败: 已导出的部分不得伪报完整, 置 truncated 让 manifest/日志显式告警
      Write-Host "  [FAIL] $col page=$page 导出失败, 停止翻页并标记 truncated" -ForegroundColor Red
      $truncated = $true
      $failedTables++
      break
    }
    $total = $resp.data.total
    $truncated = $resp.data.truncated
    $allDocs += $resp.data.list
    $exported = $true
    if (-not $resp.data.has_more) { break }
    $page++
    # P3-51(2026-12-09): 与 admin-action EXPORT_MAX=100000 / page_size=100 对齐（1000 页 + 余量 10）
    if ($page -gt 1010) { Write-Host "  [WARN] $col >1010 pages force stop" -ForegroundColor Red; break }
  }
  if ($exported) {
    $dbPath = "$BackupDir\db\$col.json"
    $dbData = @{
      collection = $col
      total      = $total
      exported_at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      truncated  = $truncated
      list       = $allDocs
    }
    $dbSha = Save-JsonWithHash $dbPath $dbData
    Write-Host "  [OK] $col : $($allDocs.Count)/$total $(if($truncated){'(TRUNC!)'}) SHA=$($dbSha.Substring(0,12))..." -ForegroundColor Green
    $exportedTables += $col
  }
}

# L6: 云函数代码（从云端下载实际部署版本）
Write-Host "`n===== L6 云函数代码(云端下载) =====" -ForegroundColor Yellow
$fnCodeDir = $null
# 2026-11-18: 从 DevTools CLI(cli.bat) 改用 tcb CLI. 原因: cli.bat 依赖 DevTools 登录态,
#   未登录时 tcbGetEnvironments 失败致 21 函数全败; tcb CLI 用 API 密钥认证, 不依赖 DevTools.
$tcbCmd = Join-Path $env:APPDATA 'npm\tcb.cmd'
if (-not (Test-Path $tcbCmd)) { $tcbCmd = (Get-Command tcb -ErrorAction SilentlyContinue).Source }
if ($tcbCmd) {
  $fnRoot = "$BackupDir\meta\functions_code"
  New-Item -ItemType Directory -Force -Path $fnRoot | Out-Null
  $fnNames = @(Get-ChildItem "$PROJECT_DIR\cloudfunctions" -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.FullName 'index.js') } | ForEach-Object { $_.Name })
  $downloaded = 0; $failed = @()
  $hbFile = Join-Path (Join-Path $BackupDir 'meta') 'heartbeat.txt'
  foreach ($fn in $fnNames) {
    $target = Join-Path $fnRoot $fn
    $errFile = Join-Path $fnRoot "$fn.err.txt"
    Add-Content -Path $hbFile -Value "$(Get-Date -Format s) L6_START $fn" -ErrorAction SilentlyContinue
    $fnOk = $false
    for ($retry = 0; $retry -lt 3 -and -not $fnOk; $retry++) {
      if ($retry -gt 0) { Start-Sleep -Seconds 10; Add-Content -Path $hbFile -Value "$(Get-Date -Format s) L6_RETRY $fn #$retry" -ErrorAction SilentlyContinue }
      # tcb fn code download <name> <dest> --envId <env>
      & $tcbCmd fn code download $fn $target --env-id $CLOUD_ENV *> $errFile
      $size = ((Get-ChildItem $target -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum)
      if ($LASTEXITCODE -eq 0 -and $size -gt 0) {
        $fnOk = $true
        $downloaded++
        Add-Content -Path $hbFile -Value "$(Get-Date -Format s) L6_OK $fn" -ErrorAction SilentlyContinue
        # T-13.3-A(2026-11-12 用户批准): 云端下载的 node_modules 占备份体积约 99%(实测 29 目录/374MB),
        #   备份只保留源码; 恢复时必须走 --remote-npm-install(runbook backup-restore.md 已补注)
        $nmDir = Join-Path $target 'node_modules'
        if (Test-Path $nmDir) {
          try {
            Remove-Item $nmDir -Recurse -Force -ErrorAction Stop
            Add-Content -Path $hbFile -Value "$(Get-Date -Format s) L6_PRUNE_NM $fn" -ErrorAction SilentlyContinue
          } catch {
            Write-Host "[WARN] L6 剔除 node_modules 失败(不影响该函数源码备份): $fn" -ForegroundColor Magenta
          }
        }
      }
      else { Add-Content -Path $hbFile -Value "$(Get-Date -Format s) L6_FAIL $fn exit=$LASTEXITCODE" -ErrorAction SilentlyContinue }
    }
    if (-not $fnOk) { $failed += $fn; Write-Host "[FAIL] L6 download $fn (3 次重试均失败)" -ForegroundColor Red }
  }
  if ($downloaded -gt 0) { $fnCodeDir = $fnRoot; Write-Host "[OK] $downloaded/$($fnNames.Count) 函数已下载到 $fnRoot" -ForegroundColor Green }
  if ($failed.Count) { Write-Host "[WARN] 下载失败: $($failed -join ',')" -ForegroundColor Magenta }
} else { Write-Host '[SKIP] tcb CLI 未找到, 跳过 L6' -ForegroundColor Magenta }

# L7: 索引设计台账（从 init-db INDEXES 提取为 JSON）
Write-Host "`n===== L7 INDEX LEDGER(design-level) =====" -ForegroundColor Yellow
$indexLedgerPath = $null
$dumpJs = "$PROJECT_DIR\scripts\dump-index-ledger.js"
if (Test-Path $dumpJs) {
  try {
    $ledgerPath = Join-Path $BackupDir 'meta\index_ledger.json'
    $ledgerLog = "$ledgerPath.node.log"
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'   # node stderr 在 Stop 模式下会被转成终止错误, 仅 node 调用期间关掉
    & node $dumpJs $ledgerPath 2> $ledgerLog
    $ErrorActionPreference = $prevEap
    if (Test-Path $ledgerPath) {
      $ledgerSha = (Get-FileHash $ledgerPath -Algorithm SHA256).Hash.ToLower()
      [System.IO.File]::WriteAllText("$ledgerPath.sha256", $ledgerSha, [System.Text.Encoding]::ASCII)
      $indexLedgerPath = $ledgerPath
      Write-Host "[OK] index_ledger.json (design ledger) SHA=$($ledgerSha.Substring(0,12))..." -ForegroundColor Green
    } else { Write-Host '[SKIP] dump-index-ledger.js exec failed' -ForegroundColor Magenta }
  } catch { Write-Host "[FAIL] L7 : $($_.Exception.Message)" -ForegroundColor Red }
} else { Write-Host '[SKIP] dump-index-ledger.js not found' -ForegroundColor Magenta }

# manifest
$manifest = @{
  backup_at    = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  git_head     = $gitHead
  git_short    = $gitShort
  cloud_env    = $CLOUD_ENV
  appid        = 'wxbc4a4afacdf234f5'
  collections  = $exportedTables
  total_tables = $exportedTables.Count
  has_functions_code = $fnCodeDir
  has_index_ledger   = $indexLedgerPath
}
[System.IO.File]::WriteAllText("$BackupDir\manifest.json", ($manifest | ConvertTo-Json -Depth 5), (New-Object System.Text.UTF8Encoding($true)))  # A3: 带 BOM(同 CHECKSUMS.txt 口径), 否则 PS5.1 按 GB2312 读乱码/吞引号

# T-13.3-E(2026-11-13 双代理 B#1): 任一表硬失败或任一函数下载失败 → 不得以成功收尾, 退 1 供调用方/人工判定
$fnFailedCount = @($failed).Count
if ($failedTables -gt 0 -or $fnFailedCount -gt 0) {
  Write-Host "`n===== BACKUP INCOMPLETE =====" -ForegroundColor Red
  Write-Host "  失败表: $failedTables | 失败函数: $fnFailedCount" -ForegroundColor Red
  Write-Host "  Dir : $BackupDir" -ForegroundColor Red
  Write-Host "  该目录不得作为完整灾备使用, 请按 heartbeat.txt 定位失败项后重跑" -ForegroundColor Red
  exit 1
}
Write-Host "`n===== DONE =====" -ForegroundColor Green
Write-Host "  Dir : $BackupDir"
Write-Host "  Tbls: $($exportedTables.Count)"
Write-Host "  Git : $gitShort"
Write-Host "  Func-code : $(if($fnCodeDir){'yes'}else{'skip'}) | Index-ledger : $(if($indexLedgerPath){'yes'}else{'skip'})"