$ErrorActionPreference='Stop'
# Must execute the same inbox Windows PowerShell binary used by the real helper.
if ($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -ne 1) {throw 'Actual Windows PowerShell 5.1 required'}
. (Join-Path $PSScriptRoot 'e2e-native-owned-edge-windows-plan.ps1')
function Assert-Plan([string]$json,[int]$count) {
  $actual=Read-OwnedEdgePlan $json
  if ($actual -isnot [Array] -or $actual.Count -ne $count -or $actual[0].sign -ne 1 -or $actual[0].pause -ne 55) {throw 'Parser did not preserve exact array of pulse objects'}
  if ($count -eq 2 -and ($actual[1].sign -ne -1 -or $actual[1].pause -ne 40)) {throw 'Multiple pulse values/order changed'}
}
Assert-Plan '[{"sign":1,"pause":55}]' 1
Assert-Plan '[{"sign":1,"pause":55},{"sign":-1,"pause":40}]' 2
foreach ($bad in @('{"sign":1,"pause":55}','[]','[[{"sign":1,"pause":55}]]','[{"sign":true,"pause":55}]','[{"sign":"1","pause":55}]','[{"sign":1,"pause":55.25}]','[{"sign":1,"pause":"55"}]','[{"sign":1,"pause":19}]','[{"sign":0,"pause":55}]','[{"SIGN":1,"pause":55}]','[{"sign":1,"pause":55,"extra":1}]','[{"sign":1,"pause":55}],"extra":1')) {
  $refused=$false
  try { $null=Read-OwnedEdgePlan $bad } catch { $refused=$true }
  if (-not $refused) {throw ('Invalid plan accepted: '+$bad)}
}
Write-Output 'PASS actual Windows PowerShell 5.1 wheel parser: 2 positive, 12 negative; no native input'

$coast='[{"sign":1,"pause":40,"wheelData":480},{"sign":1,"pause":40,"wheelData":360},{"sign":1,"pause":40,"wheelData":240},{"sign":1,"pause":40,"wheelData":120},{"sign":1,"pause":40,"wheelData":120},{"sign":1,"pause":40,"wheelData":120},{"sign":1,"pause":40,"wheelData":120}]'
$actual=Read-OwnedEdgeCoastPlan $coast
if ($actual -isnot [Array] -or $actual.Count -ne 7 -or $actual[0].wheelData -ne 480 -or $actual[1].wheelData -ne 360 -or $actual[2].wheelData -ne 240 -or $actual[3].wheelData -ne 120 -or $actual[6].wheelData -ne 120) {throw 'Wrong exact declining native plan'}
foreach ($bad in @($coast.Replace('480','481'),$coast.Replace('360','480'),$coast.Replace('"wheelData":240','"wheelData":"240"'),$coast.Replace('"pause":40','"pause":41'),$coast.Replace('"sign":1','"sign":-1'),'[{"sign":1,"pause":40,"wheelData":480}]')) {
  $refused=$false
  try { $null=Read-OwnedEdgeCoastPlan $bad } catch { $refused=$true }
  if (-not $refused) {throw ('Invalid coast plan accepted: '+$bad)}
}
Write-Output 'PASS actual Windows PowerShell 5.1 exact coast parser: 1 positive, 6 negative; no native input'
