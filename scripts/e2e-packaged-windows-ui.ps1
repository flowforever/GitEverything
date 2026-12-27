# External UI Automation against exact published signed NSIS install ONLY.
# Test profile and registry are preflight absent on disposable hosted runner.
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GE_SIGNED_NATIVE_UI -cne 'global-app') { throw 'Hosted signed external Windows fixture only' }
python -B scripts/e2e-packaged-external-native-proof.py windows
if ($LASTEXITCODE -ne 0) { throw 'Exact signed input proof failed' }
$out=[IO.Path]::GetFullPath($env:GE_E2E_OUTPUT_DIR)
$temp=[IO.Path]::GetFullPath($env:RUNNER_TEMP)
$root=Join-Path $temp ('ge-signed-win-ui-'+[Guid]::NewGuid().ToString('n'))
if ($root.Contains(' ') -or (Test-Path -LiteralPath $root)) { throw 'NSIS needs fresh no-space fixture path' }
$install=Join-Path $root 'installed'
$binary=Join-Path $install 'gitdesktop-flowforever.exe'
$uninstaller=Join-Path $install 'uninstall.exe'
$repo=Join-Path $root 'FixtureRepo'
$profile=Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'io.github.flowforever.gitdesktop'
$verbs=@('Registry::HKEY_CURRENT_USER\Software\Classes\Directory\shell\GitEverything.OpenFolder','Registry::HKEY_LOCAL_MACHINE\Software\Classes\Directory\shell\GitEverything.OpenFolder')
if ((Test-Path -LiteralPath $profile) -or @($verbs | Where-Object { Test-Path -LiteralPath $_ }).Count -ne 0 -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue)) { throw 'Existing profile/installation; refuse access' }
foreach ($name in @('GH_TOKEN','GITHUB_TOKEN','GITLAB_TOKEN','GLAB_TOKEN','GH_HOST','GL_HOST','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES')) { Remove-Item -LiteralPath ('Env:'+$name) -ErrorAction SilentlyContinue }
$env:GD_SETTINGS_DIR=$profile
$env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $root 'webview2'
$env:GIT_CONFIG_NOSYSTEM='1'; $env:GIT_ALLOW_PROTOCOL='file'; $env:GIT_CONFIG_GLOBAL=Join-Path $root 'gitconfig'
$env:GIT_TERMINAL_PROMPT='0'; $env:GH_PROMPT_DISABLED='1'
$env:GH_CONFIG_DIR=Join-Path $root 'gh-config';$env:GLAB_CONFIG_DIR=Join-Path $root 'glab-config'
$env:HTTP_PROXY='http://127.0.0.1:1';$env:HTTPS_PROXY=$env:HTTP_PROXY;$env:ALL_PROXY=$env:HTTP_PROXY;$env:NO_PROXY='127.0.0.1,localhost'
$checks=@();$app=$null;$ownsProfile=$false
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OwnedSignedWindow {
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
$previousDpi=[OwnedSignedWindow]::SetThreadDpiAwarenessContext([IntPtr](-4))
if ($previousDpi -eq [IntPtr]::Zero) {throw 'Cannot establish actual physical-pixel DPI context for external harness'}
function Run-Installer([string]$exe,[string[]]$arguments){
  $proc=Start-Process -FilePath $exe -ArgumentList $arguments -PassThru
  if (!$proc.WaitForExit(180000)) { if (!$proc.HasExited -and $proc.Path -ieq $exe) { Stop-Process -Id $proc.Id -Force };throw 'Exact fixture installer timed out' }
  if ($proc.ExitCode -ne 0) {throw "Installer exit $($proc.ExitCode)"}
}
function Verify-Window {
  $app.Refresh()
  if ($app.HasExited -or $app.Path -ine $binary -or $app.MainWindowHandle -eq 0 -or [OwnedSignedWindow]::Owner($app.MainWindowHandle) -ne $app.Id -or ![OwnedSignedWindow]::IsWindowVisible($app.MainWindowHandle)) { throw 'Exact installed application window lost' }
  if ([OwnedSignedWindow]::GetForegroundWindow() -ne $app.MainWindowHandle) { throw 'Input target is not exact foreground fixture window' }
  $rect=New-Object OwnedSignedWindow+Rect
  if (![OwnedSignedWindow]::VisibleFrame($app.MainWindowHandle,[ref]$rect) -or $rect.Right-$rect.Left -lt 300 -or $rect.Bottom-$rect.Top -lt 200) { throw 'Invalid fixture window geometry' }
  return $rect
}
function ActualDesktop {
  $x=[OwnedSignedWindow]::GetSystemMetrics(76);$y=[OwnedSignedWindow]::GetSystemMetrics(77)
  $w=[OwnedSignedWindow]::GetSystemMetrics(78);$h=[OwnedSignedWindow]::GetSystemMetrics(79)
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
  $old=New-Object OwnedSignedWindow+Rect
  if (![OwnedSignedWindow]::GetWindowRect($app.MainWindowHandle,[ref]$old)) {throw 'Actual initial native window rect unavailable'}
  $proof=@{beforeVisible=(Frame-Record $before);beforeFull=(Frame-Record $old);desktop=$desktop;pid=$app.Id;hwnd=$app.MainWindowHandle.ToInt64();resizedForHarness=$false}
  $proof|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out 'window-frame-before.json') -Encoding utf8NoBOM
  if (!(Frame-Contained $before $desktop)) {
    $work=New-Object OwnedSignedWindow+Rect
    if (![OwnedSignedWindow]::MonitorWork($app.MainWindowHandle,[ref]$work)) {throw 'Owned window monitor work area missing'}
    $w=[Math]::Min($old.Right-$old.Left,$work.Right-$work.Left-32)
    $h=[Math]::Min($old.Bottom-$old.Top,$work.Bottom-$work.Top-32)
    if ($w -lt 640 -or $h -lt 600) {throw 'Hosted visible desktop cannot fit the test window'}
    $null=Verify-Window
    if (![OwnedSignedWindow]::SetWindowPos($app.MainWindowHandle,[IntPtr]::Zero,$work.Left+16,$work.Top+16,$w,$h,0x14)) {throw 'Actual owned window resize refused'}
    $proof.resizedForHarness=$true
    Start-Sleep -Milliseconds 350
  }
  $after=Verify-Window
  $proof.afterVisible=Frame-Record $after
  $proof|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out 'window-frame-after.json') -Encoding utf8NoBOM
  if (!(Frame-Contained $after (ActualDesktop))) {throw 'Actual owned visible frame remains outside physical desktop'}
}
function Snapshot([string]$label){
  $r=Verify-Window
  $bounds=ActualDesktop
  if (!(Frame-Contained $r $bounds)) { throw 'Owned visible frame outside actual physical desktop' }
  $path=Join-Path $out ($label+'.png')
  if (Test-Path -LiteralPath $path) {throw 'Evidence overwrite refused'}
  $bitmap=New-Object Drawing.Bitmap ($r.Right-$r.Left),($r.Bottom-$r.Top)
  $graphics=[Drawing.Graphics]::FromImage($bitmap)
  try {$graphics.CopyFromScreen($r.Left,$r.Top,0,0,$bitmap.Size);$bitmap.Save($path,[Drawing.Imaging.ImageFormat]::Png)}
  finally {$graphics.Dispose();$bitmap.Dispose()}
  return @{file=$label+'.png';sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant();hwnd=$app.MainWindowHandle.ToInt64();pid=$app.Id}
}
function Own-ProcessIds {
  $all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name)
  $ids=@([uint32]$app.Id)
  for ($i=0;$i -lt 10;$i++) {
    $new=@($all | Where-Object {$_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids} | ForEach-Object {[uint32]$_.ProcessId})
    if (!$new.Count) {break};$ids += $new
  }
  if (@($all|Where-Object {$_.ProcessId -in $ids -and $_.Name -ieq 'msedgewebview2.exe'}).Count -eq 0) {throw 'No actual owned WebView2 process'}
  return $ids
}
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
function Observe([string]$label,[string]$shot,[string]$role=''){
  $e=Find-VisibleExact $label $role
  $c=$e.Current;$b=$c.BoundingRectangle
  return @{label=$c.Name;role=$c.ControlType.ProgrammaticName;uiaPid=$c.ProcessId;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom);screenshot=(Snapshot $shot)}
}
function Invoke-Exact([string]$label){
  $e=Find-VisibleExact $label @('ControlType.Button','ControlType.TabItem','ControlType.RadioButton')
  $null=Verify-Window
  if (!$e.Current.IsEnabled) {throw 'Exact control disabled'}
  $pattern=$null
  if ($e.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)) {
    ([Windows.Automation.InvokePattern]$pattern).Invoke()
  } elseif ($e.Current.ControlType.ProgrammaticName -cin @('ControlType.TabItem','ControlType.RadioButton') -and $e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern)) {
    ([Windows.Automation.SelectionItemPattern]$pattern).Select()
  } elseif ($label -cin @('Dark','Light') -and $e.Current.ControlType.ProgrammaticName -ceq 'ControlType.Button') {
    Invoke-ThemeKeyboard $label $e
  } else {throw 'Actual supported UIA control action unavailable'}

}
function Keys([string]$sequence){
  $null=Verify-Window
  if ($sequence -cnotin @('^t','{F1}','^,','^/')) {throw 'Nonapproved input sequence'}
  [Windows.Forms.SendKeys]::SendWait($sequence)
}
function Focus-Noneditable([string]$label,[string]$evidenceName){
  # Actual earlier Tab probe never reached a positive native focus role.
  # Use accessibility SetFocus on exactly one named, visible, enabled
  # non-editable control; independently verify the focused runtime ID and
  # owned window before the real shortcut. No Invoke/activation or DOM input.
  if ($label -cnotin @('Open repository','Dark','Light')) {throw 'Nonapproved native focus target'}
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
    $foreground=[OwnedSignedWindow]::GetForegroundWindow()
    $focusWindowProof.afterSetFocus=$foreground.ToInt64()
    $focusWindowProof.afterOwnerPid=[OwnedSignedWindow]::Owner($foreground)
    if ($foreground -ne $expectedHwnd) {
      $focusWindowProof.reactivationAttempted=$true
      $app.Refresh()
      if ($app.HasExited -or $app.Path -ine $binary -or $app.MainWindowHandle -ne $expectedHwnd -or [OwnedSignedWindow]::Owner($expectedHwnd) -ne $app.Id -or ![OwnedSignedWindow]::IsWindowVisible($expectedHwnd)) {throw 'Owned fixture identity changed during UIA focus'}
      $focusWindowProof.reactivationAccepted=[OwnedSignedWindow]::SetForegroundWindow($expectedHwnd)
      Start-Sleep -Milliseconds 200
      $focusWindowProof.afterReactivation=[OwnedSignedWindow]::GetForegroundWindow().ToInt64()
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
  if ($label -cnotin @('Dark','Light')) {throw 'Nonapproved theme activation target'}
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
function Wait-OwnWebViewExit {
  # Wait for the exact private WebView2 profile to stop being used; never
  # kill global browser processes. Inspect only process count, not command
  # lines in evidence. The explicit private data-folder argument is unique.
  $folder=$env:WEBVIEW2_USER_DATA_FOLDER
  if ($folder -cne (Join-Path $root 'webview2')) {throw 'Foreign WebView2 profile refused'}
  $lock=Join-Path $folder 'EBWebView/lockfile'
  $deadline=(Get-Date).AddSeconds(40)
  do {
    $running=@(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -Property ProcessId,CommandLine | Where-Object {$_.CommandLine -and $_.CommandLine.IndexOf($folder,[StringComparison]::OrdinalIgnoreCase) -ge 0})
    $locked=$false
    if (Test-Path -LiteralPath $lock) {
      try {$handle=[IO.File]::Open($lock,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None);$handle.Dispose()}
      catch [IO.IOException] {$locked=$true}
    }
    if (!$running.Count -and !$locked) {return}
    Start-Sleep -Milliseconds 300
  } while ((Get-Date)-lt$deadline)
  throw 'Exact fixture WebView2 did not release its private data folder'
}
function Wait-Theme([string]$expected){
  $deadline=(Get-Date).AddSeconds(20)
  do {
    $s=(Get-Content -Raw -LiteralPath (Join-Path $profile 'settings.json')|ConvertFrom-Json).settings
    if ($s.theme -ceq $expected -and $s.analyticsEnabled -eq $false) {return}
    Start-Sleep -Milliseconds 250
  } while ((Get-Date)-lt$deadline)
  throw "Actual durable theme did not become $expected"
}
function Write-Report([string]$outcome,[string]$failure=''){
  $record=@{schemaVersion=1;platform='windows';version='0.15.111';scope='actual released NSIS installed external UIA/focused native input; partial observations, no admission';baselineAdmission=$false;sourceSha=$env:GITHUB_SHA;run=$env:GITHUB_RUN_ID;attempt=$env:GITHUB_RUN_ATTEMPT;outcome=$outcome;checks=$checks}
  if ($failure) {$record.error=$failure}
  $record|ConvertTo-Json -Depth 12|Set-Content -LiteralPath (Join-Path $out 'external-ui-report.json') -Encoding utf8NoBOM
}
try {
  New-Item -ItemType Directory -Path $root,$repo,$profile,$env:GH_CONFIG_DIR,$env:GLAB_CONFIG_DIR | Out-Null;$ownsProfile=$true
  New-Item -ItemType File -Path $env:GIT_CONFIG_GLOBAL|Out-Null
  git -C $repo init -b main
  if ($LASTEXITCODE -ne 0) {throw 'Fixture Git init failed'}
  git -C $repo -c 'user.name=GitEverything Test' -c 'user.email=test@example.invalid' -c commit.gpgsign=false commit --allow-empty -m 'fixture baseline'
  if ($LASTEXITCODE -ne 0) {throw 'Fixture Git commit failed'}
  @{settings=@{recentRepos=@();analyticsEnabled=$false;recordReplay=$false;seenAnalyticsNotice=$true;autoCheckUpdates=$false;autoFetch=$false;closeToTray=$false;theme='light';uiLanguage='en'}}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $profile 'settings.json') -Encoding utf8NoBOM
  $proof=Get-Content -Raw -LiteralPath (Join-Path $out 'native-ui-package-proof.json')|ConvertFrom-Json
  $installer=$proof.assetPath
  if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $proof.asset.digest.Substring(7)) {throw 'Verified release package changed'}
  Run-Installer $installer @('/S',('/D='+$install))
  if (!(Test-Path -LiteralPath $binary) -or !(Test-Path -LiteralPath $uninstaller)) {throw 'Exact installed binary or uninstaller missing'}
  $v=(Get-Item -LiteralPath $binary).VersionInfo
  if ($v.ProductVersion -notmatch '^0\.15\.111(?:\.0)?$' -and $v.FileVersion -notmatch '^0\.15\.111(?:\.0)?$') {throw 'Installed version differs'}
  $app=Start-Process -FilePath $binary -ArgumentList @('--open-folder',$repo) -PassThru
  $deadline=(Get-Date).AddSeconds(45)
  do {$app.Refresh();if ($app.HasExited){throw 'Actual package exited before UI'}; if ($app.MainWindowHandle -ne 0){break};Start-Sleep -Milliseconds 250} while ((Get-Date)-lt$deadline)
  if ($app.MainWindowHandle -eq 0 -or [OwnedSignedWindow]::Owner($app.MainWindowHandle) -ne $app.Id) {throw 'Actual window missing'}
  $null=[OwnedSignedWindow]::SetForegroundWindow($app.MainWindowHandle);Start-Sleep -Milliseconds 200
  $null=Verify-Window
  Prepare-VisibleFrame
  $deadline=(Get-Date).AddSeconds(20);$owners=$null
  do {try {$owners=Own-ProcessIds;break} catch {Start-Sleep -Milliseconds 250}} while ((Get-Date)-lt$deadline)
  if (!$owners) {throw 'Actual WebView2 process not ready'}
  @{pid=$app.Id;hwnd=$app.MainWindowHandle.ToInt64();path=$binary;sha256=(Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash.ToLowerInvariant();webviewDescendantIds=$owners;version=$v.ProductVersion;profile=$profile}|ConvertTo-Json -Depth 6|Set-Content -LiteralPath (Join-Path $out 'actual-window-identity.json') -Encoding utf8NoBOM
  $null=Find-VisibleExact 'Repositories'
  Invoke-Exact 'Repositories'
  $o=Observe 'Open repository' 'repositories-entry' 'ControlType.Button'
  $s=(Get-Content -Raw -LiteralPath (Join-Path $profile 'settings.json')|ConvertFrom-Json).settings
  if (@($s.recentRepos|Where-Object {$_.path -ieq $repo -and $_.name -ceq 'FixtureRepo'}).Count -ne 1) {throw 'Actual CLI-opened fixture checkout missing from persisted profile'}
  $checks+=@{caseId='GE-APP-001';check='actual released CLI opens fixture and external visible tab opens Repositories';result='observed-passed-subcheck';evidence=$o;fixture=$repo}
  Focus-Noneditable 'Open repository' 'focus-before-help'
  Keys '{F1}'
  try {$o=Observe 'Search help' 'help-search' 'ControlType.Edit'} catch {try {$null=Snapshot 'help-search-failure'} catch {};throw}
  $checks+=@{caseId='GE-APP-010';check='actual F1 opens visible guide search';result='observed-passed-subcheck';evidence=$o}
  Keys '^,'
  Invoke-Exact 'Appearance'
  # The signed release renders two identical accessible names for Color scheme
  # (the section heading and named group). Use the actual unique controls.
  try {$null=Observe 'Dark' 'settings-color-scheme' 'ControlType.Button'} catch {try {$null=Snapshot 'settings-color-failure'} catch {};throw}
  Invoke-Exact 'Dark';Wait-Theme 'dark';$dark=Observe 'Dark' 'settings-dark' 'ControlType.Button'
  $checks+=@{caseId='GE-APP-007';check='actual external UIA selects durable dark theme';result='observed-passed-subcheck';evidence=$dark}
  Invoke-Exact 'Light';Wait-Theme 'light';$light=Observe 'Light' 'settings-light' 'ControlType.Button'
  $checks+=@{caseId='GE-APP-007';check='actual external UIA returns to durable light theme';result='observed-passed-subcheck';evidence=$light}
  Focus-Noneditable 'Light' 'focus-before-repositories'
  Keys '^t';$o=Observe 'Open repository' 'repositories-return' 'ControlType.Button'
  $checks+=@{caseId='GE-APP-004';check='actual global shortcut returns from Settings to visible Repositories';result='observed-passed-subcheck';evidence=$o}
  if (!$app.CloseMainWindow() -or !$app.WaitForExit(20000)) {throw 'Exact installed fixture app failed normal close'}
  $app=$null
  Wait-OwnWebViewExit
  Run-Installer $uninstaller @('/S')
  $deadline=(Get-Date).AddSeconds(60)
  do {if (!(Test-Path -LiteralPath $binary) -and @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -eq 0) {break};Start-Sleep -Milliseconds 250} while ((Get-Date)-lt$deadline)
  if ((Test-Path -LiteralPath $binary) -or @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -ne 0) {throw 'Actual fixture uninstall failed'}
} catch {
  Write-Report 'failed' $_.Exception.Message
  throw
} finally {
  if ($null -ne $app -and !$app.HasExited) {if ((Get-Process -Id $app.Id).Path -ieq $binary) {Stop-Process -Id $app.Id -Force;$app.WaitForExit(10000)|Out-Null} else {throw 'Refuse stopping foreign PID'}}
  if ($ownsProfile) {Wait-OwnWebViewExit}
  if (Test-Path -LiteralPath $uninstaller) {Run-Installer $uninstaller @('/S')}
  if ($ownsProfile) {Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction Stop}
  if (Test-Path -LiteralPath $root) {Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop}
  $null=[OwnedSignedWindow]::SetThreadDpiAwarenessContext($previousDpi)
}
# A successful external report is emitted only once real UI, normal close,
# actual uninstall and owned cleanup have all succeeded.
Write-Report 'subchecks-passed'
