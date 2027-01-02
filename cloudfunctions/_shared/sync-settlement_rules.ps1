# Sync settlement_rules.js (canonical) -> local copy in admin-action
# Usage: powershell -File cloudfunctions/_shared/sync-settlement_rules.ps1
# Canonical source: _shared/settlement_rules.js ; run this script after ANY edit to it.
# 2027-01-02 TP-5: 区域联营虚拟台账纯规则(规则平衡校验/分摊/幂等键/状态机/对账), consumer admin-action,
#   see scripts/check-shared-sync.js SYNC_MAP['settlement_rules.js']
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # cloudfunctions/
$src  = Join-Path $root '_shared\settlement_rules.js'
$dsts = @(
  (Join-Path $root 'admin-action\settlement_rules.js'),
  (Join-Path $root 'region-timer\settlement_rules.js')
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
