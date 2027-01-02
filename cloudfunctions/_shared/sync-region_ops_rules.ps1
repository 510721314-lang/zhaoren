# Sync region_ops_rules.js (canonical) -> local copy in admin-action
# Usage: powershell -File cloudfunctions/_shared/sync-region_ops_rules.ps1
# Canonical source: _shared/region_ops_rules.js ; run this script after ANY edit to it.
# 2027-01-02 TP-7: 区域联营看板/导出/工单纯规则(看板聚合/导出白名单红线/数据策略/审批链/频控/下载令牌/SLA 路由),
#   consumer admin-action, see scripts/check-shared-sync.js SYNC_MAP['region_ops_rules.js']
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # cloudfunctions/
$src  = Join-Path $root '_shared\region_ops_rules.js'
$dsts = @(
  (Join-Path $root 'admin-action\region_ops_rules.js')
)
if (-not (Test-Path $src)) { throw "canonical source missing: $src" }
foreach ($d in $dsts) {
  Copy-Item $src $d -Force
  Write-Host "[SYNC] -> $d"
}
foreach ($d in $dsts) {
  $h1 = (Get-FileHash $src -Algorithm SHA256).Hash
  $h2 = (Get-FileHash $d  -Algorithm SHA256).Hash
  if ($h1 -ne $h2) { throw "consistency FAIL: $d differs from canonical" }
  Write-Host "[OK] identical: $d"
}
Write-Host 'ALL SYNCED'
