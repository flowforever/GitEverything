# Signed Windows MR fixture setup/orchestration. Loaded only by exact guarded branch.
$mrOracle=Join-Path $PSScriptRoot 'e2e-signed-windows-mr-fixture.py'
$mrReceipt=Join-Path $PSScriptRoot 'e2e-signed-windows-mr-receipt.py'
$script:mrRuleNames=@();$script:mrServer=$null;$script:mrServerIdentity=$null;$script:mrAppIdentity=$null
function MR-Run([string[]]$argsForFixture){
  $r=& python -B $mrOracle @argsForFixture
  if($LASTEXITCODE -ne 0){
    if($argsForFixture[0] -cin @('decoy-allow','decoy-deny')){
      $name='mr-decoy-predicate-'+$argsForFixture[0].Substring(6)+'.json'
      $diag=Join-Path $root $name
      if(Test-Path -LiteralPath $diag -PathType Leaf){
        $item=Get-Item -LiteralPath $diag
        if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -le 0 -or $item.Length -gt 2048){throw 'Wrong bounded decoy predicate diagnostic'}
        $obj=Get-Content -Raw -LiteralPath $diag|ConvertFrom-Json -AsHashtable
        if($obj.Count -ne 5 -or @($obj.Keys|Where-Object {$_ -cnotin @('pathExact','pathEmptyQuery','hostExactLocalPort','hostLogical','syntheticAuth')}).Count -or @($obj.Values|Where-Object {$_ -isnot [bool]}).Count){throw 'Wrong categorical decoy predicate diagnostic'}
        Restart-Emit $name $obj
      }
    }
    throw ('Exact Windows synthetic MR fixture failed: '+$argsForFixture[0])
  }
  return $r
}
function Prepare-MRFixture {
  $env:GE_WIN_MR_ROOT=$root
  $env:GLAB_CHECK_UPDATE='false';$env:GLAB_SEND_TELEMETRY='false'
  $routes=@(Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -PolicyStore ActiveStore|Where-Object {$_.NextHop -ne '0.0.0.0'})
  $indices=@($routes.InterfaceIndex|Sort-Object -Unique)
  if($indices.Count -ne 1){throw 'Unique native active IPv4 interface unavailable; no network gate'}
  $addresses=@(Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $indices[0] -PolicyStore ActiveStore|Where-Object {$_.AddressState -eq 'Preferred' -and $_.IPAddress -notmatch '^(127\.|169\.254\.|0\.)'})
  if($addresses.Count -ne 1){throw 'Unique owned local interface for firewall negative unavailable'}
  $env:GE_WIN_MR_DECOY_IP=$addresses[0].IPAddress
  $null=MR-Run @('extract',$env:GE_SIGNED_MR_GLAB_ZIP)
  $env:PATH=(Join-Path $root 'fixture-bin')+';'+$env:PATH
  $env:GITLAB_HOST='127.0.0.1';$env:GITLAB_TOKEN='synthetic-e2e-token'
  $null=MR-Run @('seed')
}
function MR-RuleReceipt([string]$name,[string]$path,[string]$store="ActiveStore"){
  if($store -cnotin @("ActiveStore","PersistentStore")){throw "Invalid firewall store"}
  $actual=@(Get-NetFirewallRule -PolicyStore $store -ErrorAction Stop|Where-Object {$_.Name -ceq $name})
  if($actual.Count -ne 1 -or $actual[0].DisplayName -cne $name -or $actual[0].Direction -ne 'Outbound' -or $actual[0].Action -ne 'Block' -or $actual[0].Enabled -ne 'True' -or $actual[0].Profile -ne 'Any'){throw 'Exact active outbound firewall rule unavailable'}
  $appFilter=@($actual|Get-NetFirewallApplicationFilter);$addrFilter=@($actual|Get-NetFirewallAddressFilter)
  $portFilter=@($actual|Get-NetFirewallPortFilter);$serviceFilter=@($actual|Get-NetFirewallServiceFilter)
  if($appFilter.Count -ne 1 -or $appFilter[0].Program -ine $path -or $addrFilter.Count -ne 1 -or $portFilter.Count -ne 1 -or $portFilter[0].Protocol -ne 'Any' -or $serviceFilter.Count -ne 1 -or $serviceFilter[0].Service -ne 'Any'){throw 'Exact active program-only firewall filters unavailable'}
  $actualAddresses=@($addrFilter[0].RemoteAddress|Sort-Object)
  $exact=& python -B $mrReceipt 'verify-deny-roster' (ConvertTo-Json -InputObject $actualAddresses -Compress)
  if($LASTEXITCODE -or $exact -cne 'true' -or @($addrFilter[0].LocalAddress).Count -ne 1 -or $addrFilter[0].LocalAddress -ne 'Any'){throw 'Unrecognized active remote deny roster; no launch'}
  return @{name=$name;path=$path;remoteAddresses=$actualAddresses;localAddress='Any';protocol='Any';service='Any';direction='Outbound';action='Block';enabled=$true;profile='Any'}
}
function Start-MRNetworkGate {
  if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GE_WIN_MATRIX_SCENARIO -cne 'core-mr-review-diff' -or $env:GE_SIGNED_NATIVE_UI -cne 'core-mr-review-diff' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-signed-windows-core-matrix'){throw 'Exact disposable hosted MR lane required'}
  $profiles=@(Get-NetFirewallProfile -PolicyStore ActiveStore)
  if($profiles.Count -ne 3 -or @($profiles|Where-Object {$_.Enabled -ne 'True' -or $_.AllowLocalFirewallRules -eq 'False'}).Count){throw 'Windows active firewall policy not eligible'}
  $null=MR-Run @('decoy-allow')
  $rawRoster=& python -B $mrReceipt 'deny-roster'
  if($LASTEXITCODE){throw 'Exact CIDR complement unavailable'}
  $denyRoster=@($rawRoster|ConvertFrom-Json)
  if($denyRoster.Count -ne 34){throw 'Wrong exact CIDR complement roster'}
  $rows=@()
  foreach($path in @((Join-Path $root 'fixture-bin\glab.exe'),$binary)){
    $file=Get-Item -LiteralPath $path -Force
    if($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $file.FullName -ine $path){throw 'Nonowned firewall image'}
    $name='GE-MR-'+[Guid]::NewGuid().ToString('n')
    foreach($store in @("ActiveStore","PersistentStore")){if(@(Get-NetFirewallRule -PolicyStore $store -ErrorAction Stop|Where-Object {$_.Name -ceq $name}).Count){throw "Fresh owned firewall GUID already exists"}}
    $script:mrRuleNames+=@{name=$name;path=$path;absentBefore=$true}
    $null=New-NetFirewallRule -Name $name -DisplayName $name -Direction Outbound -Action Block -Program $path -Profile Any -Enabled True -RemoteAddress $denyRoster -ErrorAction Stop -PolicyStore PersistentStore
    $rows+=@(MR-RuleReceipt $name $path)
  }
  $null=MR-Run @('decoy-deny')
  foreach($rule in $script:mrRuleNames){$null=MR-RuleReceipt $rule.name $rule.path}
  Restart-Emit 'mr-network-gate.json' @{profiles=@($profiles.Name|Sort-Object);rules=$rows;localPositive=(Get-Content -Raw -LiteralPath (Join-Path $root 'mr-decoy-allow.json')|ConvertFrom-Json);localNegative=(Get-Content -Raw -LiteralPath (Join-Path $root 'mr-decoy-deny.json')|ConvertFrom-Json);otherHostAccountsUsed=$false;systemDefaultPolicyChanged=$false}
}
function MR-HeldIdentity($process,[string]$path){
  $handle=$process.Handle
  if($handle -eq [IntPtr]::Zero -or $process.HasExited -or $process.Path -ine $path){throw 'Exact live held fixture process unavailable'}
  return @{path=$process.Path;start=$process.StartTime.ToUniversalTime().ToString('o');handle=$handle.ToInt64();pid=$process.Id}
}
function MR-StopHeld($process,$identity,[string]$kind){
  if($null -eq $process){return}
  # Never reacquire or terminate by PID. Compare the retained process object,
  # kernel handle, image, and creation identity; unknown means retain isolation.
  $process.Refresh()
  if($process.HasExited){return}
  if($null -eq $identity -or $identity.pid -ne $process.Id -or $process.Handle.ToInt64() -ne $identity.handle -or $process.Path -ine $identity.path -or $process.StartTime.ToUniversalTime().ToString('o') -cne $identity.start){throw ('Refuse uncertain held '+$kind+' process cleanup')}
  $process.Kill()
  if(!$process.WaitForExit(10000) -or !$process.HasExited){throw ('Held '+$kind+' process cleanup failed')}
}
function MR-ProveImagesRetired {
  $paths=@($binary,(Join-Path $root 'fixture-bin\glab.exe'))
  for($i=0;$i -lt 2;$i++){
    $rows=@(Get-CimInstance Win32_Process -Filter "Name='glab.exe' OR Name='gitdesktop-flowforever.exe'" -Property ProcessId,ExecutablePath,Name -ErrorAction Stop)
    $seen=@(Get-Process -Name glab,gitdesktop-flowforever -ErrorAction SilentlyContinue)
    foreach($row in $rows){
      if(!$row.ExecutablePath -or $row.ExecutablePath -in $paths){throw 'Exact fixture image still live or native identity unavailable; retain deny'}
    }
    foreach($process in $seen){
      if(!$process.Path -or $process.Path -in $paths -or $process.Id -notin $rows.ProcessId){throw 'Exact fixture image liveness uncertain; retain deny'}
    }
    if(@($rows|Where-Object {$_.ProcessId -notin $seen.Id}).Count){throw 'Native process census changed; retain deny'}
    Start-Sleep -Milliseconds 200
  }
}
function Stop-MRNetworkGate([bool]$retirementEligible=$true){
  $errors=@();$remaining=@();$serverStopped=$false;$imagesRetired=$false
  try {MR-StopHeld $script:mrServer $script:mrServerIdentity 'server';$serverStopped=$true} catch {$errors+=@('server-stop')}
  if($retirementEligible){
    try {MR-ProveImagesRetired;$imagesRetired=$true} catch {$errors+=@('image-retirement')}
  } else {$errors+=@('image-retirement-ineligible')}
  foreach($rule in $script:mrRuleNames){
    if(!$imagesRetired){$remaining+=@($rule);continue}
    try {
      if(!$rule.absentBefore -or $rule.name -cnotmatch '^GE-MR-[0-9a-f]{32}$' -or $rule.path -notin @($binary,(Join-Path $root 'fixture-bin\glab.exe'))){throw 'Nonowned deny identity'}
      $found=@(Get-NetFirewallRule -PolicyStore PersistentStore -ErrorAction Stop|Where-Object {$_.Name -ceq $rule.name})
      $active=@(Get-NetFirewallRule -PolicyStore ActiveStore -ErrorAction Stop|Where-Object {$_.Name -ceq $rule.name})
      if($found.Count -gt 1 -or $active.Count -gt 1){throw 'Duplicate deny identity'}
      if($found.Count -eq 1){
        $null=MR-RuleReceipt $rule.name $rule.path 'PersistentStore'
        if($active.Count -eq 1){$null=MR-RuleReceipt $rule.name $rule.path 'ActiveStore'}
        MR-ProveImagesRetired
        Remove-NetFirewallRule -PolicyStore PersistentStore -Name $rule.name -ErrorAction Stop
      } elseif($active.Count){throw 'Active deny without owned persistent rule'}
      foreach($store in @("ActiveStore","PersistentStore")){if(@(Get-NetFirewallRule -PolicyStore $store -ErrorAction Stop|Where-Object {$_.Name -ceq $rule.name}).Count){throw 'Owned deny remains'}}
    } catch {$remaining+=@($rule);$errors+=@('owned-rule-cleanup')}
  }
  $script:mrRuleNames=$remaining
  if($errors.Count -or !$serverStopped -or !$imagesRetired -or $remaining.Count){
    Restart-Emit ('mr-cleanup-failure-'+[Guid]::NewGuid().ToString('n')+'.json') @{errors=$errors;serverStopped=$serverStopped;imagesRetired=$imagesRetired;retainedDenyCount=$remaining.Count;baselineAdmission=$false}
    throw 'MR bounded cleanup incomplete; retained deny if identity uncertain'
  }
}
function Complete-MRFailureCleanup {
  $errors=@();$retired=$false;$webview=$false;$network=$false
  try {MR-StopHeld $app $script:mrAppIdentity 'application';MR-ProveImagesRetired;$retired=$true} catch {$errors+=@('application-retirement')}
  if($ownsProfile){
    try {Wait-OwnWebViewExit;$webview=$true} catch {$errors+=@('webview-retirement')}
  } else {$webview=$true}
  try {Stop-MRNetworkGate ($retired -and $webview);$network=$true} catch {$errors+=@('network-retirement')}
  if($errors.Count -or !$retired -or !$webview -or !$network){
    Restart-Emit ('mr-cleanup-failure-'+[Guid]::NewGuid().ToString('n')+'.json') @{errors=$errors;appRetired=$retired;webviewRetired=$webview;networkRetired=$network;retainedDenyCount=$script:mrRuleNames.Count;destructiveCleanupAllowed=$false;baselineAdmission=$false}
    throw 'MR cleanup identity uncertain; no destructive profile/uninstall cleanup'
  }
}
function MR-RegisterRuntime {
  $script:mrAppIdentity=MR-HeldIdentity $app $binary
  $digest=(Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash.ToLowerInvariant()
  $null=MR-Run @('register-app',([string]$app.Id),$digest)
}
function Run-MRScenario {
  $null=Restart-Registration $false
  Start-MRNetworkGate
  $python=(Get-Command python -CommandType Application -ErrorAction Stop).Source
  $arg=@('-B',('"' + $mrOracle + '"'),'serve')
  $script:mrServer=Start-Process -FilePath $python -ArgumentList $arg -PassThru -RedirectStandardOutput (Join-Path $out 'mr-server-stdout.txt') -RedirectStandardError (Join-Path $out 'mr-server-stderr.txt')
  $script:mrServerIdentity=MR-HeldIdentity $script:mrServer $python
  $deadline=(Get-Date).AddSeconds(25)
  do{if($script:mrServer.HasExited){throw 'Exact synthetic MR server exited'};if(Test-Path -LiteralPath (Join-Path $root 'forge-ready.json')){break};Start-Sleep -Milliseconds 200}while((Get-Date)-lt$deadline)
  if(!(Test-Path -LiteralPath (Join-Path $root 'forge-ready.json'))){throw 'Private loopback real TLS server unavailable'}
  $null=MR-Run @('preflight')
  Copy-Item -LiteralPath (Join-Path $root 'mr-preflight.json') -Destination (Join-Path $out 'mr-preflight.json') -ErrorAction Stop
  $seed=Get-Content -Raw -LiteralPath (Join-Path $root 'mr-seed.json')|ConvertFrom-Json
  $baseline=((MR-Run @('snapshot')) -join "`n")|ConvertFrom-Json -AsHashtable
  Restart-Emit 'mr-seed.json' $seed
  $runtime=Restart-Launch 'first'
  Restart-Emit 'mr-runtime.json' $runtime
  $reg=Restart-Registration $true;$ids=Restart-Ids $reg
  $assertGit={
    $now=((MR-Run @('snapshot')) -join "`n")|ConvertFrom-Json -AsHashtable
    if((Restart-GitKey $now) -cne (Restart-GitKey $baseline)){throw 'Actual signed MR navigation changed Git'}
    Restart-OnlyPrimary $runtime 'mr-native-owner';$null=Verify-Window
    foreach($r in $script:mrRuleNames){$null=MR-RuleReceipt $r.name $r.path}
  }
  $assertForge={
    & $assertGit
    $null=MR-Run @('verify-app')
  }
  Run-MRNativeActions $runtime $ids.tab $seed.head $assertGit $assertForge
  $raw=((MR-Run @('verify-app')) -join "`n")|ConvertFrom-Json
  Restart-Emit 'mr-core-native.json' $raw
  $ex=Restart-NormalClose $runtime 'first'
  & { $now=((MR-Run @('snapshot')) -join "`n")|ConvertFrom-Json -AsHashtable;if((Restart-GitKey $now) -cne (Restart-GitKey $baseline)){throw 'Normal exit changed Git'} }
  Restart-Emit 'mr-exit.json' $ex
  Copy-Item -LiteralPath (Join-Path $root 'mr-requests.jsonl') -Destination (Join-Path $out 'mr-requests.jsonl') -ErrorAction Stop
  Stop-MRNetworkGate
  Restart-Emit 'mr-network-cleanup.json' @{ownedRulesRemoved=$true;serverExited=$true;baselineAdmission=$false}
}
