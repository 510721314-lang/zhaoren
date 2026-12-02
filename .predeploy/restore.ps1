# zhaoren cloud restore script
# Usage: .\restore.ps1 -BackupDir C:\zhaoren_backup_xxx [-Force] [-AdminKey AWK-...]
#        or set $env:ADMIN_WEB_KEY before running
# Warning: restore overwrites cloud data! Default dry-run only verifies
# 2026-12-02 风险提示做实:
#   ① DB 恢复 = 逐集合 admin-action import_collection mode='replace'（先清空目标集合，再分块回灌 500/批）；
#      云数据库无跨集合事务 → 中途失败会留下「部分集合已空/半灌」状态，脚本无法自动回滚。
#   ② 真恢复前必须已有一份「恢复前快照」(manual-backup.ps1) 或可用备份重跑；备份本身是脱敏产物。
#   ③ admin_config 走 config_restore（R1 超管），失败不影响 DB 部分；DB 失败会以退出码 1 收尾。
param(
  [Parameter(Mandatory=$true)]
  [string]$BackupDir,
  [switch]$Force,  # real restore only with this switch
  [string]$AdminKey = ''
)

$ErrorActionPreference = 'Stop'

# -- constants --
$CLOUD_ENV   = 'cloud1-d9gkefwcp5c777088'
$PROJECT_DIR = 'c:\zhaoren'
$APPID       = 'wxbc4a4afacdf234f5'
# Key not hardcoded: pass -AdminKey or set $env:AWK_KEY (get from admin or init-db generate_admin_web_key)
if (-not $AdminKey) { $AdminKey = $env:AWK_KEY }
if (-not $AdminKey) { $AdminKey = $env:ADMIN_WEB_KEY }
if (-not $AdminKey) { throw 'Admin key required: -AdminKey param or AWK_KEY env var' }
$GATEWAY_URL = "https://$CLOUD_ENV-1482004365.ap-shanghai.app.tcloudbase.com/api"

# 2026-12-02: 备份大表(order_main ~118KB)可能含空键名, PS5.1 ConvertFrom-Json 会报
# 「参数 name 的值无效」; 与 manual-backup.ps1 同口径, 降级用 JavaScriptSerializer 解析。
function Read-JsonFile($Path) {
  $raw = Get-Content $Path -Raw -Encoding UTF8
  try {
    return ($raw | ConvertFrom-Json)
  } catch {
    Add-Type -AssemblyName System.Web.Extensions -ErrorAction SilentlyContinue
    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = 67108864
    return $ser.DeserializeObject($raw)
  }
}

# -- find CLI --
$cli = Get-ChildItem -Path 'C:\Users\Administrator\Desktop' -Filter 'cli.bat' -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match 'wechat' } |
  Select-Object -First 1 -ExpandProperty FullName

Write-Host "===== zhaoren 云端恢复 =====" -ForegroundColor Yellow
if (-not $Force) { Write-Host "[DRY-RUN] 只校验备份完整性, 加 -Force 才真恢复" -ForegroundColor Magenta }
Write-Host ""

# ── 1. 校验备份存在 ──
if (-not (Test-Path $BackupDir)) { throw "备份目录不存在: $BackupDir" }
$manifest = Get-Content "$BackupDir\manifest.json" -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Host "[MANIFEST] git=$($manifest.git_short) tables=$($manifest.total_tables) backup_at=$($manifest.backup_at)" -ForegroundColor Cyan

# ── 2. 校验 SHA256 ──
Write-Host "`n===== SHA256 完整性校验 =====" -ForegroundColor Yellow
$okCount = 0; $badCount = 0
Get-ChildItem $BackupDir -Recurse -Filter '*.sha256' | ForEach-Object {
  $hashFile = $_.FullName
  $targetFile = $hashFile -replace '\.sha256$', ''
  $expected = (Get-Content $hashFile -Raw -Encoding UTF8).Trim().ToLower()
  if (-not (Test-Path $targetFile)) { Write-Host "  [MISSING] $targetFile"; $badCount++; return }
  $actual = (Get-FileHash -Path $targetFile -Algorithm SHA256).Hash.ToLower()
  if ($expected -eq $actual) { Write-Host "  [OK] $($_.Name -replace '\.sha256$')"; $okCount++ }
  else { Write-Host "  [BAD] $($_.Name -replace '\.sha256$') expected=$expected actual=$actual"; $badCount++ }
}
Write-Host "  结果: $okCount OK / $badCount BAD" -ForegroundColor $(if($badCount -eq 0){'Green'}else{'Red'})
if ($badCount -gt 0) { throw "有 $badCount 个文件 SHA256 不匹配, 拒绝恢复" }

$dbFiles = @(Get-ChildItem "$BackupDir\db" -Filter '*.json' -ErrorAction SilentlyContinue)
$docTotal = 0
$truncCols = @()
foreach ($f in $dbFiles) {
  try {
    $d = Read-JsonFile $f.FullName
    $docTotal += @($d.list).Count
    if ($d.truncated) { $truncCols += [string]$d.collection }
  } catch { Write-Host "  [WARN] 无法解析备份表 $($f.Name): $_" -ForegroundColor Magenta }
}
Write-Host "`n===== 恢复预检 =====" -ForegroundColor Yellow
Write-Host "  DB 表: $($dbFiles.Count) 个 / 文档: $docTotal 条 / 截断表: $($truncCols.Count) 个"
if ($truncCols.Count -gt 0) { Write-Host "  [WARN] 下列表备份不完整(truncated=true): $($truncCols -join ', ')" -ForegroundColor Red }
Write-Host "  恢复方式: import_collection mode='replace' —— 先清空每张目标表, 再 500/批回灌; 无跨表事务, 失败不可自动回滚" -ForegroundColor Red

if (-not $Force) {
  Write-Host "`n===== DRY-RUN 完成 =====" -ForegroundColor Green
  Write-Host "加 -Force 执行真实恢复 (会覆盖云端数据! 请先确认已有恢复前快照)" -ForegroundColor Red
  exit 0
}

# ── 3. 真恢复: 确认提示 ──
Write-Host "`n===== 即将执行真实恢复 =====" -ForegroundColor Red
Write-Host "  备份目录: $BackupDir"
Write-Host "  将覆盖 admin_config + $($manifest.total_tables) 个 collection"
Write-Host "  import_collection 为 replace 模式: 目标集合现有数据会先被清空" -ForegroundColor Red
if ($truncCols.Count -gt 0) { Write-Host "  [严重] 存在截断表, 回灌后这些表将缺数据: $($truncCols -join ', ')" -ForegroundColor Red }
$confirm = Read-Host "输入 YES 确认 (无自动回滚, 恢复前快照是唯一退路)"
if ($confirm -ne 'YES') { Write-Host "已取消"; exit 0 }

# ── 4. 恢复 admin_config ──
Write-Host "`n===== 恢复 admin_config =====" -ForegroundColor Yellow
$cfgFail = $false
$cfgFiles = Get-ChildItem "$BackupDir\admin_config" -Filter '*.json' | Sort-Object LastWriteTime -Descending
if ($cfgFiles.Count -gt 0) {
  $cfgData = (Get-Content $cfgFiles[0].FullName -Raw -Encoding UTF8 | ConvertFrom-Json).config
  $body = @{ action = 'config_restore'; config = $cfgData } | ConvertTo-Json -Depth 30 -Compress
  try {
    $resp = Invoke-RestMethod -Uri $GATEWAY_URL -Method Post `
      -Headers @{ 'X-Admin-Key' = $AdminKey; 'Content-Type' = 'application/json' } `
      -Body $body -TimeoutSec 120
    if ($resp -and $resp.ok) {
      Write-Host "  [OK] admin_config 恢复成功 (keys=$($resp.data.keys))" -ForegroundColor Green
    } else {
      Write-Host "  [FAIL] admin_config 恢复被拒: $($resp.code) $($resp.msg)" -ForegroundColor Red
      $cfgFail = $true
    }
  } catch {
    Write-Host "  [FAIL] admin_config 恢复: $_" -ForegroundColor Red
    Write-Host "  提示: admin-action 需新增 config_restore action, 或手动调 config_set" -ForegroundColor Magenta
    $cfgFail = $true
  }
} else { Write-Host "  [SKIP] 无 admin_config 备份" -ForegroundColor Magenta }

# ── 5. 恢复 DB (逐 collection: replace 清空回灌; 单表失败跳过不中断) ──
Write-Host "`n===== 恢复 DB 数据 =====" -ForegroundColor Yellow
$okTables = 0; $failTables = 0
foreach ($colFile in Get-ChildItem "$BackupDir\db" -Filter '*.json') {
  $data = Read-JsonFile $colFile.FullName
  $col = $data.collection
  $docs = @($data.list)
  Write-Host "  $col`: $($docs.Count) 条 (truncated=$($data.truncated))" -ForegroundColor Cyan
  if ($docs.Count -eq 0) { Write-Host "    [SKIP] 空备份表: 不会清空云端目标集合, 需人工确认是否应清空" -ForegroundColor Magenta; continue }
  # 干跑预警: replace 会先删光目标集合; will_remove 来自云端 count, 便于比对丢失量
  try {
    $preBody = @{ action = 'import_collection'; collection = $col; mode = 'replace'; docs = @(); confirm = $true; dry_run = $true } | ConvertTo-Json -Depth 5 -Compress
    $pre = Invoke-RestMethod -Uri $GATEWAY_URL -Method Post `
      -Headers @{ 'X-Admin-Key' = $AdminKey; 'Content-Type' = 'application/json' } `
      -Body $preBody -TimeoutSec 60
    if ($pre -and $pre.ok) {
      $willRemove = [int]$pre.data.will_remove
      Write-Host "    [DRY] replace 将清空云端 $willRemove 条, 回灌 $($docs.Count) 条" -ForegroundColor Yellow
      if ($willRemove -gt $docs.Count) { Write-Host "    [WARN] 目标现有($willRemove) > 备份($($docs.Count)), 回灌会丢失差额" -ForegroundColor Red }
    }
  } catch { Write-Host "    [WARN] dry_run 预览失败(不阻断): $_" -ForegroundColor Magenta }
  $body = @{ action = 'import_collection'; collection = $col; mode = 'replace'; docs = $docs; confirm = $true } | ConvertTo-Json -Depth 40 -Compress
  try {
    $resp = Invoke-RestMethod -Uri $GATEWAY_URL -Method Post `
      -Headers @{ 'X-Admin-Key' = $AdminKey; 'Content-Type' = 'application/json' } `
      -Body $body -TimeoutSec 300
    if ($resp.ok) {
      Write-Host "    [OK] removed=$($resp.data.removed) inserted=$($resp.data.inserted)" -ForegroundColor Green
      $okTables++
    } else {
      Write-Host "    [FAIL] $($resp.code)" -ForegroundColor Red
      $failTables++
    }
  } catch {
    Write-Host "    [FAIL] $($_.Exception.Message)" -ForegroundColor Red
    $failTables++
  }
}

Write-Host "`n===== 恢复完成 =====" -ForegroundColor $(if($failTables -eq 0 -and -not $cfgFail){'Green'}else{'Yellow'})
Write-Host "DB 集合: $okTables 成功 / $failTables 失败; admin_config: $(if($cfgFail){'FAIL'}else{'OK'})"
Write-Host "注意: 备份为展示级脱敏产物, 回灌的是脱敏值; 密钥类字段须用未脱敏快照走 config_restore" -ForegroundColor Magenta
if ($failTables -gt 0 -or $cfgFail) {
  Write-Host "`n[INCOMPLETE] 本次恢复未全部成功, 退出码 1" -ForegroundColor Red
  Write-Host "  失败表已处于「已清空/半灌」状态, 无自动回滚。" -ForegroundColor Red
  Write-Host "  退路: ①用恢复前快照重跑本脚本; ②重新执行 manual-backup.ps1 取当前状态; ③按表只做 append 慎补。" -ForegroundColor Red
  exit 1
}
exit 0
