# Sync region_timer_rules.js (canonical) -> local copy in region-timer
# Usage: powershell -File cloudfunctions/_shared/sync-region_timer_rules.ps1
# Canonical source: _shared/region_timer_rules.js ; run this script after ANY edit to it.
# 2027-01-02 TP-8: 区域联营定时任务纯规则(灰度/配置校验/北京日界/到期判定/幂等ID/重试队列),
#   consumer region-timer, see scripts/check-shared-sync.js SYNC_MAP['region_timer_rules.js']
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # cloudfunctions/
$src  = Join-Path $root '_shared\region_timer_rules.js'
$dsts = @(
  (Join-Path $root 'region-timer\region_timer_rules.js')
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
