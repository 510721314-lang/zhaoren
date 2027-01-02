# Sync region_admin_rules.js (canonical) -> local copy in admin-action
# Usage: powershell -File cloudfunctions/_shared/sync-region_admin_rules.ps1
# Canonical source: _shared/region_admin_rules.js ; run this script after ANY edit to it.
# 2027-01-02 P0 技术遗留补齐: 区域主数据/绑定/配置中心/改派审批纯规则,
#   consumer admin-action, see scripts/check-shared-sync.js SYNC_MAP['region_admin_rules.js']
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # cloudfunctions/
$src  = Join-Path $root '_shared\region_admin_rules.js'
$dsts = @(
  (Join-Path $root 'admin-action\region_admin_rules.js')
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
