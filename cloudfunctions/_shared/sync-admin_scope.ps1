# Sync admin_scope.js (canonical) -> local copy in admin-action
# Usage: powershell -File cloudfunctions/_shared/sync-admin_scope.ps1
# Canonical source: _shared/admin_scope.js ; run this script after ANY edit to it.
# 2027-01-01 TP-2: admin scope/data policy, consumer admin-action (identity chain + account mgmt),
#   see scripts/check-shared-sync.js SYNC_MAP['admin_scope.js']
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # cloudfunctions/
$src  = Join-Path $root '_shared\admin_scope.js'
$dsts = @(
  (Join-Path $root 'admin-action\admin_scope.js')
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
