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
$pa=Fixture-Profile 'input';$previewVersion=Fixture-Profile 'version';if($previewVersion -cnotmatch '^\d+\.\d+\.\d+$'){throw 'Invalid authenticated V2 version'};Fixture-Profile 'seed'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class PreviewCoexistWindow {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr h,int attr,out Rect r,int size);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int n);
  [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr h,uint flags);
  [StructLayout(LayoutKind.Sequential)] public struct MonitorInfo { public int Size; public Rect Monitor, Work; public uint Flags; }
  [DllImport("user32.dll",EntryPoint="GetMonitorInfoW")] private static extern bool GetMonitorInfo(IntPtr h,ref MonitorInfo info);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
  public static bool VisibleFrame(IntPtr h,out Rect r){return DwmGetWindowAttribute(h,9,out r,Marshal.SizeOf(typeof(Rect)))==0;}
  public static bool MonitorWork(IntPtr h,out Rect work){var i=new MonitorInfo();i.Size=Marshal.SizeOf(typeof(MonitorInfo));bool ok=GetMonitorInfo(MonitorFromWindow(h,2),ref i);work=i.Work;return ok;}
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  public static uint Owner(IntPtr h){uint pid;GetWindowThreadProcessId(h,out pid);return pid;}
}
'@
$previousDpi=[PreviewCoexistWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))
if ($previousDpi -eq [IntPtr]::Zero) {throw 'Cannot establish actual physical-pixel DPI context for external harness'}
function Run-Installer([string]$exe,[string[]]$arguments){$p=Start-Process -FilePath $exe -ArgumentList $arguments -PassThru;if(!$p.WaitForExit(180000)){if(!$p.HasExited -and $p.Path -ieq $exe){Stop-Process -InputObject $p -Force};throw 'Exact installer timed out'};if($p.ExitCode -ne 0){throw "Installer failed: $($p.ExitCode)"}}
# Read-only bounded diagnostic for the exact installed Preview process. The
# normal native window guard remains authoritative: never adopt another PID,
# restart, send input, or pass just because a process/child exists.
function Add-StartupSample($trace,$sample){
 if($null -ne $trace -and $trace.samples.Count -lt 200){$trace.samples.Add($sample)}
}
# #107: retained restart PID 4892 was alive at 7ms, but Process.Path was
# still null. A startup-only metadata read may settle; never substitute a
# different process, accept a different path, or wait after losing identity.
function Get-StartupPathDecision([bool]$exited,[string]$actual,[string]$expected,[bool]$verified,[int]$missingReads,[long]$elapsedMs){
 if($exited){return 'exit'}
 if(![string]::IsNullOrEmpty($actual) -and $actual -ine $expected){return 'wrong-path'}
 if($missingReads -gt 0 -and $elapsedMs -ge 2000){return 'expired'}
 if($actual -ieq $expected){return 'verified'}
 if($verified){return 'lost-path'}
 if($missingReads -ge 7 -or $elapsedMs -ge 2000){return 'expired'}
 return 'wait'
}
# Real PowerShell transition self-check before launching either fixture app;
# local source guards also require this table and exact no-UI wait branch.
function Assert-StartupPathTransitions {
 $expected='C:\synthetic\preview.exe'
 $cases=@(
  @{a=@($false,'',$expected,$false,0,7);want='wait'},
  @{a=@($false,$expected,$expected,$false,1,260);want='verified'},
  @{a=@($false,$expected,$expected,$false,7,1999);want='verified'},
  @{a=@($false,'',$expected,$false,7,1750);want='expired'},
  @{a=@($false,'',$expected,$false,1,2000);want='expired'},
  @{a=@($false,$expected,$expected,$false,1,2000);want='expired'},
  @{a=@($false,'C:\synthetic\other.exe',$expected,$false,0,1);want='wrong-path'},
  @{a=@($true,'',$expected,$false,0,1);want='exit'},
  @{a=@($false,'',$expected,$true,0,1);want='lost-path'}
 )
 foreach($case in $cases){$arguments=$case.a;if((Get-StartupPathDecision @arguments) -cne $case.want){throw 'Startup path transition guard failed'}}
}
Assert-StartupPathTransitions
function Actual-Window($p,[string]$exe,[string]$title,[bool]$foreground=$false,$trace=$null){
 if($null -eq $trace){
  # All preexisting stable/ordinary window callers keep the exact guard.
  $end=(Get-Date).AddSeconds(45)
  do{$p.Refresh();if($p.HasExited -or $p.Path -ine $exe){throw 'Exact app process lost'};$h=$p.MainWindowHandle;if($h -ne 0 -and [PreviewCoexistWindow]::Owner($h) -eq $p.Id -and [PreviewCoexistWindow]::IsWindowVisible($h) -and $p.MainWindowTitle.EndsWith($title)){if(!$foreground -or [PreviewCoexistWindow]::GetForegroundWindow() -eq $h){return $h}};Start-Sleep -Milliseconds 250}while((Get-Date)-lt$end)
  throw 'Exact visible owned application window unavailable'
 }
 $end=(Get-Date).AddSeconds(45)
 # Only the exact first traced process metadata lookup may wait. Re-entering
 # this function for foreground checks must not reopen the grace window.
 $pathClock=[Diagnostics.Stopwatch]::StartNew()
 $missingReads=0;$pathVerified=($trace.pathVerified -eq $true);$retainedPid=$p.Id
 do{
  if($missingReads -gt 0 -and $pathClock.ElapsedMilliseconds -ge 2000){$trace.pathResolutionOutcome='expired';throw 'Exact app process path unavailable within startup bound'}
  $sample=@{time=[DateTime]::UtcNow.ToString('o');phase=if($foreground){'foreground'}else{'visible'};pid=$p.Id;expectedPath=$exe}
  try {
   $p.Refresh();if($p.Id -ne $retainedPid){throw 'Exact app process lost'};$sample.hasExited=$p.HasExited
   if($sample.hasExited){
    try{$sample.exitCode=$p.ExitCode;$sample.exitHex=('0x{0:X8}' -f $p.ExitCode)}catch{$sample.exitCodeError=$_.Exception.GetType().FullName}
    Add-StartupSample $trace $sample;throw 'Exact app process lost'
   }
   try{$actualPath=$p.Path;$sample.pathMatches=($actualPath -ieq $exe);$sample.pathAvailable=![string]::IsNullOrEmpty($actualPath)}
   catch{$sample.pathError=$_.Exception.GetType().FullName;Add-StartupSample $trace $sample;throw}
   $elapsed=$pathClock.ElapsedMilliseconds
   $decision=Get-StartupPathDecision $sample.hasExited $actualPath $exe $pathVerified $missingReads $elapsed
   $sample.pathResolution=$decision;$sample.pathWaitElapsedMs=$elapsed;$sample.pathMissingReads=$missingReads
   if($decision -ceq 'wait'){
    $missingReads++;Add-StartupSample $trace $sample
    $remaining=2000-$pathClock.ElapsedMilliseconds
    if($remaining -le 0){$trace.pathResolutionOutcome='expired';throw 'Exact app process path unavailable within startup bound'}
    Start-Sleep -Milliseconds ([Math]::Min(250,$remaining))
    continue
   }
   if($decision -cne 'verified'){
    Add-StartupSample $trace $sample;$trace.pathResolutionOutcome=$decision
    if($decision -ceq 'expired'){throw 'Exact app process path unavailable within startup bound'}
    throw 'Exact app process lost'
   }
   $pathVerified=$true;$trace.pathVerified=$true;$trace.pathResolutionOutcome='verified';$missingReads=0
   $h=$p.MainWindowHandle;$sample.hwnd=$h.ToInt64()
   if($h -ne 0){
    $sample.owner=[PreviewCoexistWindow]::Owner($h);$sample.visible=[PreviewCoexistWindow]::IsWindowVisible($h)
    $sample.titleMatches=$p.MainWindowTitle.EndsWith($title)
    $sample.foregroundMatches=([PreviewCoexistWindow]::GetForegroundWindow() -eq $h)
    Add-StartupSample $trace $sample
    if($sample.owner -eq $p.Id -and $sample.visible -and $sample.titleMatches){if(!$foreground -or $sample.foregroundMatches){return $h}}
   }else{Add-StartupSample $trace $sample}
  }catch{
   if($null -ne $trace){$trace.guardExceptionType=$_.Exception.GetType().FullName}
   throw
  }
  Start-Sleep -Milliseconds 250
 }while((Get-Date)-lt$end)
 throw 'Exact visible owned application window unavailable'
}
function Activate($p,[string]$exe,[string]$title,$trace=$null){$h=Actual-Window $p $exe $title $false $trace;[void][PreviewCoexistWindow]::SetForegroundWindow($h);return (Actual-Window $p $exe $title $true $trace)}
function New-PreviewStartupTrace([string]$phase){
 if($phase -cnotin @('first','restart') -or $pbin -ine (Join-Path $root 'preview-install\giteverything-refactor-preview.exe')){throw 'Unexpected startup trace target'}
 return @{schemaVersion=1;phase=$phase;expectedPath=$pbin;launchTime=[DateTime]::UtcNow.ToString('o');samples=[Collections.Generic.List[object]]::new();outcome='pending'}
}
function Write-PreviewStartupTrace($trace,$p,$stableProcess,[string]$result){
 # Diagnostic failures cannot replace the original startup exception. No
 # command-line/environment dumps, foreign-window titles or generic WER log.
 try{
  $trace.outcome=$result;$trace.completedAt=[DateTime]::UtcNow.ToString('o')
  if($null -ne $p){
   $trace.pid=$p.Id
   try{$p.Refresh();$trace.finalExited=$p.HasExited;if($trace.finalExited){$trace.exitCode=$p.ExitCode;$trace.exitHex=('0x{0:X8}' -f $p.ExitCode)}}catch{$trace.finalProcessError=$_.Exception.GetType().FullName}
   if($result -ceq 'failed'){
    # Only direct, bounded observed descendants born during this launch.
    # Unknown child names/paths are never persisted. No process targeting.
    $trace.children=@();$pending=@([uint32]$p.Id);$seen=@([uint32]$p.Id)
    try{
     $launch=[DateTime]::Parse($trace.launchTime).ToUniversalTime();$queries=0
     for($depth=0;$depth -lt 4 -and $pending.Count -gt 0 -and $seen.Count -lt 33;$depth++){
      $next=@()
      foreach($id in $pending){
       if($queries -ge 8){break};$queries++
       $children=@(Get-CimInstance Win32_Process -Filter ('ParentProcessId = '+$id) -Property ProcessId,ParentProcessId,Name,ExecutablePath,CreationDate -OperationTimeoutSec 2 -ErrorAction Stop)
       foreach($c in $children){
        if($seen.Count -ge 33){break}
        if($c.ProcessId -in $seen -or !$c.CreationDate -or $c.CreationDate.ToUniversalTime() -lt $launch){continue}
        $seen+= [uint32]$c.ProcessId;$next+= [uint32]$c.ProcessId
        $web=($c.Name -ieq 'msedgewebview2.exe' -and $c.ExecutablePath -and [IO.Path]::GetFileName($c.ExecutablePath) -ieq 'msedgewebview2.exe')
        $trace.children+=@{pid=[uint32]$c.ProcessId;parent=[uint32]$c.ParentProcessId;created=$c.CreationDate.ToUniversalTime().ToString('o');kind=if($web){'webview2'}else{'other-child'}}
       }
      }
      $pending=$next
     }
    }catch{$trace.childQueryError=$_.Exception.GetType().FullName}
    # Windows Application Error 1000: only an event whose named AppPath AND
    # ProcessId match this exact launch. Never emit raw event messages/data.
    $trace.applicationErrors=@()
    try{
     $start=[DateTime]::Parse($trace.launchTime).ToUniversalTime()
     $events=@(Get-WinEvent -FilterHashtable @{LogName='Application';ProviderName='Application Error';Id=1000;StartTime=$start;EndTime=[DateTime]::UtcNow} -MaxEvents 16 -ErrorAction Stop)
     foreach($event in $events){
      $data=@{};([xml]$event.ToXml()).Event.EventData.Data|ForEach-Object{if($_.Name){$data[[string]$_.Name]=[string]$_.'#text'}}
      $rawId=[string]$data.ProcessId;$eventPid=$null
      try{if($rawId -match '^0x[0-9a-fA-F]+$'){$eventPid=[Convert]::ToUInt32($rawId.Substring(2),16)}elseif($rawId -match '^\d+$'){$eventPid=[uint32]$rawId}}catch{}
      if($data.AppPath -ine $trace.expectedPath -or $eventPid -ne $p.Id){continue}
      $exceptionCode=[string]$data.ExceptionCode
      $trace.applicationErrors+=@{id=1000;recordId=$event.RecordId;time=$event.TimeCreated.ToUniversalTime().ToString('o');pid=$eventPid;matchesExactPath=$true;exceptionCode=if($exceptionCode -match '^(0x)?[0-9a-fA-F]{8}$'){$exceptionCode}else{$null}}
     }
    }catch{$trace.applicationErrorQuery=$_.Exception.GetType().FullName}
   }
  }
  if($null -ne $stableProcess){
   try{$stableProcess.Refresh();$trace.stable=@{pid=$stableProcess.Id;exited=$stableProcess.HasExited};if(!$stableProcess.HasExited){$trace.stable.pathMatches=($stableProcess.Path -ieq $sbin);$trace.stable.hwnd=$stableProcess.MainWindowHandle.ToInt64()}}catch{$trace.stableQueryError=$_.Exception.GetType().FullName}
  }
  ConvertTo-Json -InputObject $trace -Depth 8 | Set-Content -LiteralPath (Join-Path $out ('preview-startup-'+$trace.phase+'.json')) -Encoding utf8NoBOM
 }catch{Write-Warning ('Bounded Preview startup diagnostic unavailable: '+$_.Exception.GetType().FullName)}
}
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
function Verify-Window {
  $app.Refresh()
  if ($app.HasExited -or $app.Path -ine $binary -or $app.MainWindowHandle -eq 0 -or [PreviewCoexistWindow]::Owner($app.MainWindowHandle) -ne $app.Id -or ![PreviewCoexistWindow]::IsWindowVisible($app.MainWindowHandle)) { throw 'Exact installed application window lost' }
  if ([PreviewCoexistWindow]::GetForegroundWindow() -ne $app.MainWindowHandle) { throw 'Input target is not exact foreground fixture window' }
  $rect=New-Object PreviewCoexistWindow+Rect
  if (![PreviewCoexistWindow]::VisibleFrame($app.MainWindowHandle,[ref]$rect) -or $rect.Right-$rect.Left -lt 300 -or $rect.Bottom-$rect.Top -lt 200) { throw 'Invalid fixture window geometry' }
  return $rect
}
function ActualDesktop {
  $x=[PreviewCoexistWindow]::GetSystemMetrics(76);$y=[PreviewCoexistWindow]::GetSystemMetrics(77)
  $w=[PreviewCoexistWindow]::GetSystemMetrics(78);$h=[PreviewCoexistWindow]::GetSystemMetrics(79)
  if ($w -le 0 -or $h -le 0) {throw 'Actual physical desktop dimensions missing'}
  return @{Left=$x;Top=$y;Right=$x+$w;Bottom=$y+$h}
}
function Frame-Contained($r,$bounds) {
  return $r.Left -ge $bounds.Left -and $r.Top -ge $bounds.Top -and $r.Right -le $bounds.Right -and $r.Bottom -le $bounds.Bottom
}
function Frame-Record($r) { return @{left=$r.Left;top=$r.Top;right=$r.Right;bottom=$r.Bottom} }
function Prepare-VisibleFrame {
  # GetWindowRect may include invisible resize borders and may be DPI
  # virtualized; DWM extended visible bounds + explicit per-monitor-v2 thread
  # context capture actual physical pixels. If the real default window is
  # larger than the hosted display, resize only this verified owned fixture
  # through the OS, preserve before/after dimensions, and prove containment.
  $before=Verify-Window;$desktop=ActualDesktop
  $old=New-Object PreviewCoexistWindow+Rect
  if (![PreviewCoexistWindow]::GetWindowRect($app.MainWindowHandle,[ref]$old)) {throw 'Actual initial native window rect unavailable'}
  $proof=@{beforeVisible=(Frame-Record $before);beforeFull=(Frame-Record $old);desktop=$desktop;pid=$app.Id;hwnd=$app.MainWindowHandle.ToInt64();resizedForHarness=$false}
  $proof|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out 'window-frame-before.json') -Encoding utf8NoBOM
  if (!(Frame-Contained $before $desktop)) {
    $work=New-Object PreviewCoexistWindow+Rect
    if (![PreviewCoexistWindow]::MonitorWork($app.MainWindowHandle,[ref]$work)) {throw 'Owned window monitor work area missing'}
    $w=[Math]::Min($old.Right-$old.Left,$work.Right-$work.Left-32)
    $h=[Math]::Min($old.Bottom-$old.Top,$work.Bottom-$work.Top-32)
    if ($w -lt 640 -or $h -lt 600) {throw 'Hosted visible desktop cannot fit the test window'}
    $null=Verify-Window
    if (![PreviewCoexistWindow]::SetWindowPos($app.MainWindowHandle,[IntPtr]::Zero,$work.Left+16,$work.Top+16,$w,$h,0x14)) {throw 'Actual owned window resize refused'}
    $proof.resizedForHarness=$true
    Start-Sleep -Milliseconds 350
  }
  $after=Verify-Window
  $proof.afterVisible=Frame-Record $after
  $proof|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out 'window-frame-after.json') -Encoding utf8NoBOM
  if (!(Frame-Contained $after (ActualDesktop))) {throw 'Actual owned visible frame remains outside physical desktop'}
}
function Own-ProcessIds { return (Owners $app) }
function Find-VisibleExact([string]$label,[string[]]$roles=@()){
  $deadline=(Get-Date).AddSeconds(25)
  do {
    $rect=Verify-Window
    $owners=Own-ProcessIds
    $top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    $condition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),$label
    $list=$top.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)
    $matches=@()
    foreach ($e in $list) {
      try {
        $c=$e.Current;$b=$c.BoundingRectangle
        if ($c.Name -ceq $label -and !$c.IsOffscreen -and $c.ProcessId -in $owners -and $b.Width -gt 0 -and $b.Height -gt 0 -and $b.Left -ge $rect.Left -and $b.Top -ge $rect.Top -and $b.Right -le $rect.Right -and $b.Bottom -le $rect.Bottom -and (!$roles.Count -or $c.ControlType.ProgrammaticName -cin $roles)) {$matches+=,$e}
      } catch [Windows.Automation.ElementNotAvailableException] {continue}
    }
    if ($matches.Count -eq 1) {return $matches[0]}
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  throw "Exact visible UIA target missing/ambiguous: $label"
}
function Focus-Noneditable([string]$label,[string]$evidenceName){
  # Actual earlier Tab probe never reached a positive native focus role.
  # Use accessibility SetFocus on exactly one named, visible, enabled
  # non-editable control; independently verify the focused runtime ID and
  # owned window before the real shortcut. No Invoke/activation or DOM input.
  if ($label -cnotin @('Appearance','Dark')) {throw 'Nonapproved native focus target'}
  $positive=@('ControlType.Button','ControlType.RadioButton')
  $target=Find-VisibleExact $label $positive
  $tc=$target.Current;$tb=$tc.BoundingRectangle;$targetRuntime=@($target.GetRuntimeId())
  if (!$tc.IsEnabled -or !$tc.IsKeyboardFocusable -or !$targetRuntime.Count) {throw 'Exact visible native focus target not keyboard focusable'}
  $null=Verify-Window
  $steps=@();$method='UIA SetFocus';$success=$false
  $expectedHwnd=$app.MainWindowHandle;$focusWindowProof=@{before=$expectedHwnd.ToInt64();afterSetFocus=$null;afterOwnerPid=$null;reactivationAttempted=$false;reactivationAccepted=$false;afterReactivation=$null}
  try {
    try {$target.SetFocus()} catch [Windows.Automation.ElementNotEnabledException] {throw 'Exact focus control disabled'} catch {$method='bounded native Tab after UIA focus unavailable'}
    # The actual hosted SetFocus returned but foreground ownership changed
    # before the first focused-element observation. One explicit OS
    # reactivation of the *same* verified installed fixture is allowed;
    # never send keyboard input while a foreign HWND is foreground.
    $foreground=[PreviewCoexistWindow]::GetForegroundWindow()
    $focusWindowProof.afterSetFocus=$foreground.ToInt64()
    $focusWindowProof.afterOwnerPid=[PreviewCoexistWindow]::Owner($foreground)
    if ($foreground -ne $expectedHwnd) {
      $focusWindowProof.reactivationAttempted=$true
      $app.Refresh()
      if ($app.HasExited -or $app.Path -ine $binary -or $app.MainWindowHandle -ne $expectedHwnd -or [PreviewCoexistWindow]::Owner($expectedHwnd) -ne $app.Id -or ![PreviewCoexistWindow]::IsWindowVisible($expectedHwnd)) {throw 'Owned fixture identity changed during UIA focus'}
      $focusWindowProof.reactivationAccepted=[PreviewCoexistWindow]::SetForegroundWindow($expectedHwnd)
      Start-Sleep -Milliseconds 200
      $focusWindowProof.afterReactivation=[PreviewCoexistWindow]::GetForegroundWindow().ToInt64()
      $null=Verify-Window
      if ($app.MainWindowHandle -ne $expectedHwnd) {throw 'Owned focus reactivation changed exact fixture HWND'}
    }
    for ($step=0;$step -le 20;$step++) {
      $r=Verify-Window;$owners=Own-ProcessIds
      $focused=[Windows.Automation.AutomationElement]::FocusedElement
      if ($null -eq $focused) {throw 'Actual UIA focus unavailable'}
      $c=$focused.Current;$b=$c.BoundingRectangle;$role=$c.ControlType.ProgrammaticName
      if ($c.ProcessId -notin $owners -or $c.IsOffscreen -or !$c.HasKeyboardFocus -or $b.Width -le 0 -or $b.Height -le 0 -or $b.Left -lt $r.Left -or $b.Top -lt $r.Top -or $b.Right -gt $r.Right -or $b.Bottom -gt $r.Bottom) {throw 'Actual keyboard focus outside exact owned visible window'}
      $runtime=@($focused.GetRuntimeId());$steps+=@{role=$role;label=$c.Name;pid=$c.ProcessId;runtimeId=$runtime;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom)}
      if ($role -cin $positive -and $c.Name -ceq $label -and $c.ProcessId -eq $tc.ProcessId -and ($runtime -join ',') -ceq ($targetRuntime -join ',') -and $b.Equals($tb)) {$success=$true;return}
      if ($focusWindowProof.reactivationAttempted -or $step -eq 20) {break}
      $null=Verify-Window
      [Windows.Forms.SendKeys]::SendWait('{TAB}')
      Start-Sleep -Milliseconds 150
    }
    throw 'No exact named owned noneditable UIA focus after SetFocus and bounded Tab'
  } finally {
    @{pid=$app.Id;hwnd=$app.MainWindowHandle.ToInt64();targetLabel=$label;targetRole=$tc.ControlType.ProgrammaticName;targetRuntimeId=$targetRuntime;method=$method;observations=$steps;focusSucceeded=$success;foregroundTransitions=$focusWindowProof}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $out ($evidenceName+'.json')) -Encoding utf8NoBOM
  }
}
function Invoke-ThemeKeyboard([string]$label,$original) {
  if ($label -cnotin @('Appearance','Dark')) {throw 'Nonapproved theme activation target'}
  $before=$original.Current;$rid=@($original.GetRuntimeId());$hwnd=$app.MainWindowHandle
  if (!$rid.Count -or !$before.IsEnabled -or !$before.IsKeyboardFocusable -or $before.ControlType.ProgrammaticName -cne 'ControlType.Button') {throw 'Original theme control not enabled focusable button'}
  $name='focus-theme-'+$label.ToLowerInvariant()
  Focus-Noneditable $label $name
  # Revalidate the SAME previously discovered UIA node, exact runtime ID,
  # exact visible bounds, owned WebView2 and original HWND immediately before
  # one explicit native Space. Never use an unverified broad/different focus.
  $exact=Find-VisibleExact $label 'ControlType.Button'
  $focused=[Windows.Automation.AutomationElement]::FocusedElement
  if ($null -eq $focused) {throw 'Actual theme focus unavailable'}
  $c=$focused.Current;$b=$c.BoundingRectangle;$r=Verify-Window;$owners=Own-ProcessIds
  if ($app.MainWindowHandle -ne $hwnd -or $c.Name -cne $label -or $c.ControlType.ProgrammaticName -cne 'ControlType.Button' -or $c.ProcessId -ne $before.ProcessId -or $c.ProcessId -notin $owners -or !$c.IsEnabled -or !$c.HasKeyboardFocus -or $c.IsOffscreen -or (@($focused.GetRuntimeId()) -join ',') -cne ($rid -join ',') -or (@($exact.GetRuntimeId()) -join ',') -cne ($rid -join ',') -or !$b.Equals($before.BoundingRectangle) -or !$b.Equals($exact.Current.BoundingRectangle) -or $b.Left -lt $r.Left -or $b.Top -lt $r.Top -or $b.Right -gt $r.Right -or $b.Bottom -gt $r.Bottom) {throw 'Exact theme focus changed before keyboard activation'}
  $null=Verify-Window
  [Windows.Forms.SendKeys]::SendWait(' ')
  @{pid=$app.Id;hwnd=$hwnd.ToInt64();targetLabel=$label;targetRole=$c.ControlType.ProgrammaticName;runtimeId=$rid;uiaPid=$c.ProcessId;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom);method='exact focused UIA button native Space'}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out ('activate-theme-'+$label.ToLowerInvariant()+'.json')) -Encoding utf8NoBOM
}
function Click-Exact($p,[string]$label){
 if($p.Id -ne $app.Id -or $p.Path -ine $pbin -or $binary -ine $pbin -or $label -cnotin @('Appearance','Dark')){throw 'Nonapproved exact preview theme action'}
 $e=Find-VisibleExact $label @('ControlType.Button','ControlType.TabItem','ControlType.RadioButton')
 $c=$e.Current;$rid=@($e.GetRuntimeId());$b=$c.BoundingRectangle;$pattern=$null;$method='UIA pattern'
 @{label=$c.Name;role=$c.ControlType.ProgrammaticName;pid=$c.ProcessId;runtimeId=$rid;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom)}|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out ("theme-target-"+$label+".json")) -Encoding utf8NoBOM
 $null=Verify-Window
 # #95 actual Appearance was a unique Button with exact visible bounds,
 # but Invoke returned without verified destination. Use the already proven
 # focus/runtime-ID/native Space mechanism on this one named button.
 if($c.ControlType.ProgrammaticName -ceq 'ControlType.Button') {Invoke-ThemeKeyboard $label $e;$method='exact focused UIA button native Space'}
 else{throw "Non-button actual theme target: $label"}
 return @{label=$label;role=$c.ControlType.ProgrammaticName;pid=$c.ProcessId;method=$method}
}
function Observe-ThemeDestination {
 $null=Verify-Window;$owners=Own-ProcessIds;$top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
 $rows=@()
 foreach($label in @('Color scheme','Dark','Light','System')){
  $condition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty),$label
  foreach($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
   try{$c=$e.Current;$b=$c.BoundingRectangle;if($c.Name -ceq $label -and $c.ProcessId -in $owners){$rows+=@{label=$label;role=$c.ControlType.ProgrammaticName;uiaPid=$c.ProcessId;runtimeId=@($e.GetRuntimeId());offscreen=$c.IsOffscreen;enabled=$c.IsEnabled;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom)}}}catch [Windows.Automation.ElementNotAvailableException]{continue}
  }
 }
 ConvertTo-Json -InputObject @($rows) -Depth 6|Set-Content -LiteralPath (Join-Path $out 'theme-destination-candidates.json') -Encoding utf8NoBOM
 Capture preview-appearance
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
 $null=Actual-Window $sp $sbin 'GitEverything';$previewRegistry=@(Registry-Record $preview "GitEverything Refactor Preview" $previewVersion);if($previewRegistry.Count -ne 1 -or $previewRegistry[0].key -ceq $stableRegistry[0].key){throw 'Not independent uninstall entry'}
 $previewRegistry|ConvertTo-Json -Depth 4|Set-Content -LiteralPath (Join-Path $out 'preview-uninstall-before.json') -Encoding utf8NoBOM
 $startup=New-PreviewStartupTrace 'first'
 try{$pp=Start-Process -FilePath $pbin -PassThru;$pw=Activate $pp $pbin 'GitEverything Refactor Preview' $startup}
 catch{Write-PreviewStartupTrace $startup $pp $sp 'failed';throw}
 Write-PreviewStartupTrace $startup $pp $sp 'visible'
 Capture preview-first-window;$null=Owners $pp;$null=Actual-Window $pp $pbin 'GitEverything Refactor Preview' $true;Wait-Rendered $pp $pbin 'GitEverything Refactor Preview' preview
 if($sp.Id -eq $pp.Id -or $sw -eq $pw){throw 'Application instances/windows collapsed'}
 $app=$pp;$binary=$pbin;Prepare-VisibleFrame
 Fixture-Profile 'snapshot' @('both-running','light');Capture preview-initial
 $null=Actual-Window $pp $pbin 'GitEverything Refactor Preview' $true;[Windows.Forms.SendKeys]::SendWait('^,')
 $appearance=Click-Exact $pp Appearance
 # Positive destination is the exact actual visible Dark button (the
 # action under test), not an ambiguous noninteractive heading. Retain
 # independent actual Color scheme candidate evidence even on failure.
 try{$null=Find-VisibleExact 'Dark' @('ControlType.Button')}finally{Observe-ThemeDestination}
 $dark=Click-Exact $pp Dark
 Fixture-Profile 'wait-theme';Fixture-Profile 'snapshot' @('preview-theme','dark');Capture preview-dark
 @{appearance=$appearance;dark=$dark;stablePid=$sp.Id;previewPid=$pp.Id;stableHwnd=$sw.ToInt64();previewHwnd=$pw.ToInt64()}|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $out 'actual-window-theme.json') -Encoding utf8NoBOM
 Close-Exact $pp $pbin;$pp=$null
 $startup=New-PreviewStartupTrace 'restart'
 try{$pp=Start-Process -FilePath $pbin -PassThru;$null=Activate $pp $pbin 'GitEverything Refactor Preview' $startup}
 catch{Write-PreviewStartupTrace $startup $pp $sp 'failed';throw}
 Write-PreviewStartupTrace $startup $pp $sp 'visible'
 $null=Owners $pp;Wait-Rendered $pp $pbin 'GitEverything Refactor Preview' preview-restart;Fixture-Profile 'snapshot' @('preview-restarted','dark');Capture preview-restarted
 Close-Exact $pp $pbin;$pp=$null
 Run-Installer (Join-Path $preview 'uninstall.exe') @('/S')
 $end=(Get-Date).AddSeconds(60);do{if(!(Test-Path -LiteralPath $pbin) -and !(Test-Path -LiteralPath $previewRegistry[0].key) -and @(Registry-Record $preview "GitEverything Refactor Preview" $previewVersion).Count -eq 0){break};Start-Sleep -Milliseconds 250}while((Get-Date)-lt$end)
 if((Test-Path -LiteralPath $pbin) -or (Test-Path -LiteralPath $previewRegistry[0].key) -or @(Registry-Record $preview "GitEverything Refactor Preview" $previewVersion).Count){throw 'Preview uninstaller did not actually remove product/registration'}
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
