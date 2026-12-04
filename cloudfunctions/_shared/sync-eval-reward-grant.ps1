# Sync eval_reward_grant.js (canonical) -> local copies in evaluation-submit, order-timer
# Usage: powershell -File cloudfunctions/_shared/sync-eval-reward-grant.ps1
# Canonical source: _shared/eval_reward_grant.js ; run this script after ANY edit to it.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # cloudfunctions/
$src  = Join-Path $root '_shared\eval_reward_grant.js'
$dsts = @(
  (Join-Path $root 'evaluation-submit\eval_reward_grant.js'),
  (Join-Path $root 'order-timer\eval_reward_grant.js')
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
