# Sync partner_org_rules.js (canonical) -> local copy in admin-action
# Usage: powershell -File cloudfunctions/_shared/sync-partner_org_rules.ps1
# Canonical source: _shared/partner_org_rules.js ; run this script after ANY edit to it.
# 2027-01-02 TP-6: 区域联营合作方管理纯规则(状态机/资质到期/配置与合同版本化/保证金双人复核/终止 SOP/敏感加密),
#   consumer admin-action, see scripts/check-shared-sync.js SYNC_MAP['partner_org_rules.js']
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot   # cloudfunctions/
$src  = Join-Path $root '_shared\partner_org_rules.js'
$dsts = @(
  (Join-Path $root 'admin-action\partner_org_rules.js')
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
