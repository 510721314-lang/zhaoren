# Sync region.js (canonical) -> local copies in order-create, order-action, payment-mock
# Usage: powershell -File cloudfunctions/_shared/sync-region.ps1
# Canonical source: _shared/region.js ; run this script after ANY edit to it.
# 2027-01-01 TP-3(路径 B): 区域费率解析/订单快照读取, 5 个费率注入点分布于 3 函数(见 scripts/check-shared-sync.js SYNC_MAP['region.js'])
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # cloudfunctions/
$src  = Join-Path $root '_shared\region.js'
$dsts = @(
  (Join-Path $root 'order-create\region.js'),
  (Join-Path $root 'order-action\region.js'),
  (Join-Path $root 'payment-mock\region.js')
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
