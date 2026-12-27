# Actual two NSIS installs on a disposable hosted desktop; not physical proof.
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows'){throw 'Hosted exact Windows fixture only'}
$root=Join-Path ([IO.Path]::GetFullPath($env:RUNNER_TEMP)) ('ge-preview-coexist.'+[Guid]::NewGuid().ToString('n'))
if ($root.Contains(' ') -or (Test-Path -LiteralPath $root)){throw 'Refuse nonfresh NSIS fixture root'}
$env:GE_COEXIST_ROOT=$root;$out=$env:GE_E2E_OUTPUT_DIR
$stable=Join-Path $root 'stable-install';$preview=Join-Path $root 'preview-install'
$sbin=Join-Path $stable 'gitdesktop-flowforever.exe';$pbin=Join-Path $preview 'giteverything-refactor-preview.exe'
$profiles=@((Join-Path $env:APPDATA 'io.github.flowforever.gitdesktop'),(Join-Path $env:APPDATA 'io.github.flowforever.giteverything.refactor-preview'))
$verbs=@('Registry::HKEY_CURRENT_USER\Software\Classes\Directory\shell\GitEverything.OpenFolder','Registry::HKEY_LOCAL_MACHINE\Software\Classes\Directory\shell\GitEverything.OpenFolder')
if (@($profiles+$verbs|Where-Object {Test-Path -LiteralPath $_}).Count -or (Get-Process -Name gitdesktop-flowforever,giteverything-refactor-preview -ErrorAction SilentlyContinue)){throw 'Existing profile/app/verb; refuse access'}
New-Item -ItemType Directory -Path $root,(Join-Path $root 'stable-FixtureRepo'),(Join-Path $root 'preview-FixtureRepo'),(Join-Path $root 'gh-config'),(Join-Path $root 'glab-config')|Out-Null
foreach ($name in @('GH_TOKEN','GITHUB_TOKEN','GITLAB_TOKEN','GLAB_TOKEN','GH_HOST','GL_HOST','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','WEBVIEW2_USER_DATA_FOLDER')){Remove-Item -LiteralPath ('Env:'+$name) -ErrorAction SilentlyContinue}
$env:GD_SETTINGS_DIR=$profiles[0] # Preview must ignore the inherited stable store override.
$env:GIT_CONFIG_NOSYSTEM='1';$env:GIT_ALLOW_PROTOCOL='file';$env:GIT_CONFIG_GLOBAL=Join-Path $root 'gitconfig';$env:GIT_TERMINAL_PROMPT='0';$env:GH_PROMPT_DISABLED='1'
$env:GH_CONFIG_DIR=Join-Path $root 'gh-config';$env:GLAB_CONFIG_DIR=Join-Path $root 'glab-config';$env:HTTP_PROXY='http://127.0.0.1:1';$env:HTTPS_PROXY=$env:HTTP_PROXY;$env:ALL_PROXY=$env:HTTP_PROXY;$env:NO_PROXY='127.0.0.1,localhost'
New-Item -ItemType File -Path $env:GIT_CONFIG_GLOBAL|Out-Null
function Fixture-Profile([string]$op,[string[]]$rest=@()) {python -B scripts/e2e-refactor-coexistence-profile.py $op windows @rest;if($LASTEXITCODE -ne 0){throw "Exact profile oracle failed: $op"}}
foreach($role in @('stable','preview')){$repo=Join-Path $root "$role-FixtureRepo";git -C $repo init -b main;if($LASTEXITCODE -ne 0){throw 'git init failed'};git -C $repo -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false commit --allow-empty -m fixture;if($LASTEXITCODE -ne 0){throw 'git commit failed'}}
$pa=Fixture-Profile 'input';Fixture-Profile 'seed'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class PreviewCoexistWindow {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 public static uint Owner(IntPtr h){uint pid;GetWindowThreadProcessId(h,out pid);return pid;}
}
'@
function Run-Installer([string]$exe,[string[]]$arguments){$p=Start-Process -FilePath $exe -ArgumentList $arguments -PassThru;if(!$p.WaitForExit(180000)){if(!$p.HasExited -and $p.Path -ieq $exe){Stop-Process -InputObject $p -Force};throw 'Exact installer timed out'};if($p.ExitCode -ne 0){throw "Installer failed: $($p.ExitCode)"}}
function Actual-Window($p,[string]$exe,[string]$title,[bool]$foreground=$false){
 $end=(Get-Date).AddSeconds(45)
 do{$p.Refresh();if($p.HasExited -or $p.Path -ine $exe){throw 'Exact app process lost'};$h=$p.MainWindowHandle;if($h -ne 0 -and [PreviewCoexistWindow]::Owner($h) -eq $p.Id -and [PreviewCoexistWindow]::IsWindowVisible($h) -and $p.MainWindowTitle.EndsWith($title)){if(!$foreground -or [PreviewCoexistWindow]::GetForegroundWindow() -eq $h){return $h}};Start-Sleep -Milliseconds 250}while((Get-Date)-lt$end)
 throw 'Exact visible owned application window unavailable'
}
function Activate($p,[string]$exe,[string]$title){$h=Actual-Window $p $exe $title;[void][PreviewCoexistWindow]::SetForegroundWindow($h);return (Actual-Window $p $exe $title $true)}
function Owners($p){
 # A real native HWND may appear before the WebView2 process is started.
 # (#83 reached stable owned foreground HWND, then sampled too early).
 # Preserve independent process tree snapshots and require an actual exact
 # descendant, never accept a generic runner WebView2 process.
 $exe=$p.Path;if($exe -ine $sbin -and $exe -ine $pbin){throw 'Unexpected owned app executable'}
 $deadline=(Get-Date).AddSeconds(40);$observations=@()
 do {
  $p.Refresh();if($p.HasExited -or $p.Path -ine $exe){throw 'Exact app process exited or changed before WebView2 startup'}
  $all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,ExecutablePath)
  $ids=@([uint32]$p.Id)
  for($i=0;$i -lt 10;$i++){
   $new=@($all|Where-Object {$_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids}|ForEach-Object{[uint32]$_.ProcessId})
   if(!$new.Count){break};$ids+=$new
  }
  $owned=@($all|Where-Object {$_.ProcessId -in $ids}|ForEach-Object {@{pid=$_.ProcessId;parent=$_.ParentProcessId;name=$_.Name;executable=$_.ExecutablePath}})
  $web=@($owned|Where-Object {$_.name -ieq 'msedgewebview2.exe' -and $_.executable -and [IO.Path]::GetFileName($_.executable) -ieq 'msedgewebview2.exe'})
  $observations+=@{timestamp=(Get-Date).ToString('o');appPid=$p.Id;appPath=$exe;owned=$owned;webViewCount=$web.Count}
  if($web.Count -gt 0){break};Start-Sleep -Milliseconds 500
 }while((Get-Date)-lt$deadline)
 $role=if($exe -ieq $sbin){'stable'}else{'preview'}
 ConvertTo-Json -InputObject @($observations) -Depth 8 | Set-Content -LiteralPath (Join-Path $out ("owned-webview-"+$role+"-"+[Guid]::NewGuid().ToString("n")+".json")) -Encoding utf8NoBOM
 if($web.Count -eq 0){throw 'Missing actual owned WebView2 after bounded startup wait'}
 return $ids
}
function Wait-Rendered($p,[string]$exe,[string]$title,[string]$role){
 # #86 native titles and WebView2 children existed, but both actual first
 # screenshots were entirely white. Require a real exact visible application
 # control from the owned tree before any baseline is captured.
 $deadline=(Get-Date).AddSeconds(45);$ids=Owners $p
 do {
  $h=Actual-Window $p $exe $title $true
  $top=[Windows.Automation.AutomationElement]::FromHandle($h)
  $cond=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),'Repositories'
  $matches=@();$desktop=[Windows.Forms.SystemInformation]::VirtualScreen;$window=$top.Current.BoundingRectangle
  foreach($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)){
   try{$c=$e.Current;$b=$c.BoundingRectangle
    if($c.Name -ceq 'Repositories' -and !$c.IsOffscreen -and $c.ProcessId -in $ids -and $b.Width -gt 0 -and $b.Height -gt 0 -and $b.Left -ge $desktop.Left -and $b.Top -ge $desktop.Top -and $b.Right -le $desktop.Right -and $b.Bottom -le $desktop.Bottom -and $b.Left -ge $window.Left -and $b.Top -ge $window.Top -and $b.Right -le $window.Right -and $b.Bottom -le $window.Bottom){$matches+=,$e}
   }catch [Windows.Automation.ElementNotAvailableException]{continue}
  }
  if($matches.Count -eq 1){
   $c=$matches[0].Current;$b=$c.BoundingRectangle;$null=Actual-Window $p $exe $title $true
   @{time=(Get-Date).ToString('o');appPid=$p.Id;appPath=$exe;hwnd=$h.ToInt64();uiaPid=$c.ProcessId;control=$c.Name;role=$c.ControlType.ProgrammaticName;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom)}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out ("rendered-"+$role+".json")) -Encoding utf8NoBOM
   Capture ("rendered-"+$role);return
  }
  # WebView child startup may create further renderer processes.
  $ids=Owners $p;Start-Sleep -Milliseconds 500
 }while((Get-Date)-lt$deadline)
 Capture ("not-rendered-"+$role);throw "Exact rendered Repositories unavailable: $role"
}
function Click-Exact($p,[string]$label){
 $end=(Get-Date).AddSeconds(25)
 do {$h=Actual-Window $p $pbin 'GitEverything Refactor Preview' $true;$ids=Owners $p;$top=[Windows.Automation.AutomationElement]::FromHandle($h);$condition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),$label
  $matches=@();foreach($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){try{$c=$e.Current;if($c.Name -ceq $label -and !$c.IsOffscreen -and $c.IsEnabled -and $c.ProcessId -in $ids -and $c.BoundingRectangle.Width -gt 0 -and $c.BoundingRectangle.Height -gt 0 -and $c.ControlType.ProgrammaticName -cin @('ControlType.Button','ControlType.TabItem','ControlType.RadioButton')){$matches+=,$e}}catch [Windows.Automation.ElementNotAvailableException]{continue}}
  if($matches.Count -eq 1){$e=$matches[0];$pattern=$null;$null=Actual-Window $p $pbin 'GitEverything Refactor Preview' $true;if($e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)){([Windows.Automation.InvokePattern]$pattern).Invoke()}elseif($e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern)){([Windows.Automation.SelectionItemPattern]$pattern).Select()}else{throw 'No actual UIA action'};return @{label=$label;role=$e.Current.ControlType.ProgrammaticName;pid=$e.Current.ProcessId}}
  Start-Sleep -Milliseconds 250
 }while((Get-Date)-lt$end);throw "Actual exact UIA control unavailable: $label"
}
function Capture([string]$name){$bounds=[Windows.Forms.SystemInformation]::VirtualScreen;$bitmap=New-Object Drawing.Bitmap $bounds.Width,$bounds.Height;$graphics=[Drawing.Graphics]::FromImage($bitmap);try{$graphics.CopyFromScreen($bounds.X,$bounds.Y,0,0,$bitmap.Size);$bitmap.Save((Join-Path $out "$name.png"),[Drawing.Imaging.ImageFormat]::Png)}finally{$graphics.Dispose();$bitmap.Dispose()}}
function Registry-Record([string]$prefix,[string]$name,[string]$version){
 $rows=@();$expected=(Join-Path $prefix 'uninstall.exe');$candidates=@()
 foreach($path in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')){
  foreach($entry in @(Get-ItemProperty $path -ErrorAction SilentlyContinue)){
   $location=[string]$entry.InstallLocation;$uninstall=[string]$entry.UninstallString
   # Authenticated #80 artifact shows Tauri NSIS quotes the WHOLE location.
   # Accept exactly one matched pair only. Embedded or unmatched quotes and
   # any contradictory path remain rejected; retain original bytes in evidence.
   $normalizedLocation=$location
   if($normalizedLocation.Length -ge 2 -and $normalizedLocation.StartsWith('"') -and $normalizedLocation.EndsWith('"')){$normalizedLocation=$normalizedLocation.Substring(1,$normalizedLocation.Length-2)}
   $pointsToFixture=($normalizedLocation.TrimEnd('\') -ieq $prefix.TrimEnd('\')) -or ($uninstall.Trim('"') -ieq $expected)
   if(!$pointsToFixture -and $entry.DisplayName -cne $name){continue}
   $row=@{key=$entry.PSPath;name=$entry.DisplayName;version=$entry.DisplayVersion;location=$location;uninstall=$uninstall}
   $candidates+= $row
   # NSIS may omit optional InstallLocation. Exact uninstall executable +
   # version + name still proves independent registration. Never accept a
   # present contradictory location, alternate command/arguments or other path.
   if($entry.DisplayName -ceq $name -and [string]$entry.DisplayVersion -ceq $version -and $uninstall.Trim('"') -ieq $expected -and (!$location -or $normalizedLocation.TrimEnd('\') -ieq $prefix.TrimEnd('\'))){$rows+=$row}
  }
 }
 $label="registry-candidates-"+(Split-Path $prefix -Leaf)+"-"+[Guid]::NewGuid().ToString("n")+".json"
 ConvertTo-Json -InputObject @($candidates) -Depth 4|Set-Content -LiteralPath (Join-Path $out $label) -Encoding utf8NoBOM
 return $rows
}
function Shared-Registry {
 $rows=[ordered]@{};foreach($path in $verbs){if(Test-Path -LiteralPath $path){$rows[$path]=@{label=(Get-Item -LiteralPath $path).GetValue('MUIVerb');command=(Get-Item -LiteralPath (Join-Path $path 'command')).GetValue('')}}else{$rows[$path]=$null}}
 foreach($path in @('HKCU:\Software\Google\Chrome\NativeMessagingHosts\io.github.flowforever.giteverything_browser','HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\io.github.flowforever.giteverything_browser')){if(Test-Path -LiteralPath $path){$rows[$path]=(Get-Item -LiteralPath $path).GetValue('')}else{$rows[$path]=$null}}
 $rows['PATH']=(Get-Item 'HKCU:\Environment').GetValue('Path');return $rows
}
function Close-Exact($p,[string]$exe){$p.Refresh();if($p.HasExited -or $p.Path -ine $exe){throw 'Exact app exit changed'};if(!$p.CloseMainWindow() -or !$p.WaitForExit(25000)){throw 'Exact app did not exit normally'}}
foreach($path in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')){if(@(Get-ItemProperty $path -ErrorAction SilentlyContinue|Where-Object {$_.DisplayName -cin @('GitDesktop Flowforever','GitEverything','GitEverything Refactor Preview')}).Count){throw 'Preexisting stable/preview uninstall entry'}}
$sp=$null;$pp=$null;$done=$false
try {
 Run-Installer (Join-Path $env:GE_PACKAGED_DIR '0.15.111\GitDesktop-Flowforever-windows-x86_64.exe') @('/S',('/D='+$stable))
 if(!(Test-Path -LiteralPath $sbin -PathType Leaf) -or !(Test-Path -LiteralPath (Join-Path $stable 'uninstall.exe'))){throw 'Stable actual install missing'}
 $sHash=(Get-FileHash -LiteralPath $sbin -Algorithm SHA256).Hash
 $stableRegistry=@(Registry-Record $stable "GitDesktop Flowforever" "0.15.111");if($stableRegistry.Count -ne 1){throw 'Exact stable uninstall registration missing/ambiguous'}
 $registryBefore=Shared-Registry;$registryBefore|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $out 'stable-registry-before.json') -Encoding utf8NoBOM
 $stableRegistry|ConvertTo-Json -Depth 4|Set-Content -LiteralPath (Join-Path $out 'stable-uninstall-before.json') -Encoding utf8NoBOM
 $sp=Start-Process -FilePath $sbin -PassThru;$sw=Activate $sp $sbin 'GitEverything';Capture stable-first-window;$null=Owners $sp;$null=Actual-Window $sp $sbin 'GitEverything';Wait-Rendered $sp $sbin 'GitEverything' stable;Fixture-Profile 'wait-stable-quiescence';$null=Actual-Window $sp $sbin 'GitEverything';Capture stable-initial
 Fixture-Profile 'snapshot' @('stable-running','light');Fixture-Profile 'registrations' @('before')
 # Stable stays running throughout preview installation, restart and uninstall.
 Run-Installer $pa @('/S',('/D='+$preview))
 if(!(Test-Path -LiteralPath $pbin -PathType Leaf) -or !(Test-Path -LiteralPath (Join-Path $preview 'uninstall.exe'))){throw 'Preview actual install missing'}
 $null=Actual-Window $sp $sbin 'GitEverything';$previewRegistry=@(Registry-Record $preview "GitEverything Refactor Preview" "3.28.1");if($previewRegistry.Count -ne 1 -or $previewRegistry[0].key -ceq $stableRegistry[0].key){throw 'Not independent uninstall entry'}
 $previewRegistry|ConvertTo-Json -Depth 4|Set-Content -LiteralPath (Join-Path $out 'preview-uninstall-before.json') -Encoding utf8NoBOM
 $pp=Start-Process -FilePath $pbin -PassThru;$pw=Activate $pp $pbin 'GitEverything Refactor Preview';Capture preview-first-window;$null=Owners $pp;$null=Actual-Window $pp $pbin 'GitEverything Refactor Preview' $true;Wait-Rendered $pp $pbin 'GitEverything Refactor Preview' preview
 if($sp.Id -eq $pp.Id -or $sw -eq $pw){throw 'Application instances/windows collapsed'}
 Fixture-Profile 'snapshot' @('both-running','light');Capture preview-initial
 $null=Actual-Window $pp $pbin 'GitEverything Refactor Preview' $true;[Windows.Forms.SendKeys]::SendWait('^,')
 $appearance=Click-Exact $pp Appearance;$dark=Click-Exact $pp Dark
 Fixture-Profile 'wait-theme';Fixture-Profile 'snapshot' @('preview-theme','dark');Capture preview-dark
 @{appearance=$appearance;dark=$dark;stablePid=$sp.Id;previewPid=$pp.Id;stableHwnd=$sw.ToInt64();previewHwnd=$pw.ToInt64()}|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $out 'actual-window-theme.json') -Encoding utf8NoBOM
 Close-Exact $pp $pbin;$pp=$null
 $pp=Start-Process -FilePath $pbin -PassThru;$null=Activate $pp $pbin 'GitEverything Refactor Preview';$null=Owners $pp;Fixture-Profile 'snapshot' @('preview-restarted','dark');Capture preview-restarted
 Close-Exact $pp $pbin;$pp=$null
 Run-Installer (Join-Path $preview 'uninstall.exe') @('/S')
 $end=(Get-Date).AddSeconds(60);do{if(!(Test-Path -LiteralPath $pbin) -and !(Test-Path -LiteralPath $previewRegistry[0].key) -and @(Registry-Record $preview "GitEverything Refactor Preview" "3.28.1").Count -eq 0){break};Start-Sleep -Milliseconds 250}while((Get-Date)-lt$end)
 if((Test-Path -LiteralPath $pbin) -or (Test-Path -LiteralPath $previewRegistry[0].key) -or @(Registry-Record $preview "GitEverything Refactor Preview" "3.28.1").Count){throw 'Preview uninstaller did not actually remove product/registration'}
 if((Get-FileHash -LiteralPath $sbin -Algorithm SHA256).Hash -cne $sHash){throw 'Stable executable changed'}
 $null=Activate $sp $sbin 'GitEverything';Capture stable-after-preview-uninstall
 $after=@(Registry-Record $stable "GitDesktop Flowforever" "0.15.111");$shared=Shared-Registry
 if(($after|ConvertTo-Json -Compress) -cne ($stableRegistry|ConvertTo-Json -Compress) -or ($shared|ConvertTo-Json -Compress) -cne ($registryBefore|ConvertTo-Json -Compress)){throw 'Stable uninstall/Explorer/browser/PATH registry changed'}
 Fixture-Profile 'snapshot' @('preview-uninstalled','dark');Fixture-Profile 'registrations' @('after')
 @{stableSurvived=$true;actualNsisInstallAndUninstall=$true;stableExecutableSha256=$sHash;stableProcess=$sp.Id;scope='Disposable hosted actual NSIS coexistence; no physical device claim'}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out 'coexistence-result.json') -Encoding utf8NoBOM
 Close-Exact $sp $sbin;$sp=$null;Run-Installer (Join-Path $stable 'uninstall.exe') @('/S');$done=$true
} finally {
 if($null -ne $pp -and !$pp.HasExited -and $pp.Path -ieq $pbin){[void]$pp.CloseMainWindow();[void]$pp.WaitForExit(20000)}
 if($null -ne $sp -and !$sp.HasExited -and $sp.Path -ieq $sbin){[void]$sp.CloseMainWindow();[void]$sp.WaitForExit(20000)}
 # Never manufacture a pass by deleting profile or installation. Hosted runner is disposable.
}
