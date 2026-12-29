# External UI Automation against exact published signed NSIS install ONLY.
# Test profile and registry are preflight absent on disposable hosted runner.
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-signed-windows-core-matrix' -or $env:GITHUB_REPOSITORY -cne 'flowforever/GitEverything' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:GE_WIN_MATRIX_SCENARIO -cne $env:GE_SIGNED_NATIVE_UI -or $env:GE_SIGNED_NATIVE_UI -cnotin @('core-worktree-repo','core-mr-review-diff','core-agent-session')) {throw 'Exact hosted grouped signed Windows fixture only'}
python -B scripts/e2e-packaged-external-native-proof.py windows
if ($LASTEXITCODE -ne 0) { throw 'Exact signed input proof failed' }
$out=[IO.Path]::GetFullPath($env:GE_E2E_OUTPUT_DIR)
$temp=[IO.Path]::GetFullPath($env:RUNNER_TEMP)
$root=Join-Path $temp ('ge-signed-win-ui-'+[Guid]::NewGuid().ToString('n'))
if ($root.Contains(' ') -or (Test-Path -LiteralPath $root) -or (Get-Item -LiteralPath $root -Force -ErrorAction SilentlyContinue)) { throw 'NSIS needs fresh no-space fixture path' }
$install=Join-Path $root 'installed'
$binary=Join-Path $install 'gitdesktop-flowforever.exe'
$uninstaller=Join-Path $install 'uninstall.exe'
$repo=Join-Path $root 'FixtureRepo'
$profile=Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'io.github.flowforever.gitdesktop'
$verbs=@('Registry::HKEY_CURRENT_USER\Software\Classes\Directory\shell\GitEverything.OpenFolder','Registry::HKEY_LOCAL_MACHINE\Software\Classes\Directory\shell\GitEverything.OpenFolder')
if ((Test-Path -LiteralPath $profile) -or (Get-Item -LiteralPath $profile -Force -ErrorAction SilentlyContinue) -or @($verbs | Where-Object { Test-Path -LiteralPath $_ }).Count -ne 0 -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue)) { throw 'Existing profile/installation; refuse access' }
foreach ($name in @('GH_TOKEN','GITHUB_TOKEN','GITLAB_TOKEN','GLAB_TOKEN','GH_HOST','GL_HOST','OPENAI_API_KEY','ANTHROPIC_API_KEY','SSH_AUTH_SOCK','GIT_ASKPASS','GIT_SSH_COMMAND','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES')) { Remove-Item -LiteralPath ('Env:'+$name) -ErrorAction SilentlyContinue }
$env:GD_SETTINGS_DIR=$profile
$env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $root 'webview2'
$env:GIT_CONFIG_NOSYSTEM='1'; $env:GIT_ALLOW_PROTOCOL='file'; $env:GIT_CONFIG_GLOBAL=Join-Path $root 'gitconfig'
$env:GIT_TERMINAL_PROMPT='0'; $env:GH_PROMPT_DISABLED='1'
$env:GH_CONFIG_DIR=Join-Path $root 'gh-config';$env:GLAB_CONFIG_DIR=Join-Path $root 'glab-config'
$env:HTTP_PROXY='http://127.0.0.1:1';$env:HTTPS_PROXY=$env:HTTP_PROXY;$env:ALL_PROXY=$env:HTTP_PROXY;$env:NO_PROXY='127.0.0.1,localhost'
$checks=@();$app=$null;$ownsProfile=$false;$script:installerIdentityUnresolved=$false
$agentMode=$env:GE_SIGNED_NATIVE_UI -ceq 'core-agent-session'
if($agentMode -and @(Get-CimInstance Win32_Process -Filter "Name='codex.exe'").Count){throw 'Preexisting actual CLI; refuse access'}
$indexMode=$env:GE_SIGNED_NATIVE_UI -ceq 'core-index-commit'
$worktreeMode=$env:GE_SIGNED_NATIVE_UI -ceq 'core-worktree-repo'
$mrMode=$env:GE_SIGNED_NATIVE_UI -ceq 'core-mr-review-diff'
$restartMode=$env:GE_SIGNED_NATIVE_UI -ceq 'core-open-restart' -or $indexMode -or $worktreeMode -or $agentMode -or $mrMode
$restartProof=Join-Path $PSScriptRoot 'e2e-signed-winmac-open-restart-proof.py'
$restartSuccess=$false;$restartGitUnchanged=$false;$restartAssetUnchanged=$false
if ($restartMode) {
  foreach ($parent in @($temp, [IO.Path]::GetDirectoryName($profile))) {
    $item=Get-Item -LiteralPath $parent -Force
    if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Non-owning fixture parent refused'}
  }
}
function Assert-RestartOwned([string]$path) {
  if (!$restartMode) {return}
  if (($path -cne $root -and $path -cne $profile)) {throw 'Nonowned cleanup path refused'}
  $item=Get-Item -LiteralPath $path -Force
  if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.FullName -ine $path) {throw 'Reparse or foreign cleanup path refused'}
}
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
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  private delegate bool EnumProc(IntPtr h,IntPtr value);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc cb,IntPtr val);
  [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr h,out Rect r);
  [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr h,uint relation);
  [DllImport("dwmapi.dll",EntryPoint="DwmGetWindowAttribute")] private static extern int DwmGetWindowInteger(IntPtr h,int attr,out int value,int size);
  // Read-only documented DWM enum: DWMWA_CLOAKED=14, distinct from set-only
  // DWMWA_CLOAK=13. https://learn.microsoft.com/windows/win32/api/dwmapi/ne-dwmapi-dwmwindowattribute
  private const int DWMWA_CLOAKED=14;
  [DllImport("user32.dll",EntryPoint="GetClassNameW",CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr h,System.Text.StringBuilder name,int max);
  [DllImport("kernel32.dll")] private static extern void SetLastError(uint n);
  [DllImport("user32.dll",EntryPoint="GetWindowLongPtrW",SetLastError=true)] private static extern IntPtr GetLongPtr(IntPtr h,int index);
  [DllImport("user32.dll",EntryPoint="GetWindowLongW",SetLastError=true)] private static extern int GetLong(IntPtr h,int index);
  [DllImport("user32.dll",EntryPoint="GetWindowTextW",CharSet=CharSet.Unicode,SetLastError=true)] private static extern int GetTitle(IntPtr h,System.Text.StringBuilder title,int cap);
  private static bool ReadStyle(IntPtr h,int index,out uint value){
    SetLastError(0);
    long raw=IntPtr.Size==8 ? GetLongPtr(h,index).ToInt64() : GetLong(h,index);
    int err=Marshal.GetLastWin32Error();
    value=unchecked((uint)raw);
    return raw!=0 || err==0;
  }
  private static bool ReadTitle(IntPtr h,out string title){
    var b=new System.Text.StringBuilder(256);
    SetLastError(0);
    int n=GetTitle(h,b,b.Capacity),err=Marshal.GetLastWin32Error();
    title=b.ToString();
    return n>=0 && n<255 && n==title.Length && (n!=0 || err==0);
  }
  public sealed class NativeWindowRecord {
    public long Hwnd, OwnerHwnd;
    public uint Pid;
    public bool StableOwner, VisibleStyle, Minimized, FullKnown, FrameKnown, ClientKnown, CloakKnown;
    public Rect Full, Frame, Client;
    public int Cloak;
    public string WindowClass, Title;
    public bool TitleKnown, StyleKnown, ExStyleKnown;
    public uint Style, ExStyle;
  }
  // IsWindowVisible reports WS_VISIBLE, not actual visible screen pixels.
  // Capture *all* top-level HWNDs of only the already verified owned PID.
  // No foreign window titles/content, input, or mutation.
  private static bool SameRect(Rect a,Rect b){return a.Left==b.Left && a.Top==b.Top && a.Right==b.Right && a.Bottom==b.Bottom;}
  public static NativeWindowRecord[] OwnedRoster(uint pid) {
    var result=new System.Collections.Generic.List<NativeWindowRecord>();
    bool ok=EnumWindows((h,v)=>{
      if(Owner(h)!=pid)return true;
      var r=new NativeWindowRecord();
      r.Hwnd=h.ToInt64();r.Pid=pid;r.VisibleStyle=IsWindowVisible(h);r.Minimized=IsIconic(h);
      r.OwnerHwnd=GetWindow(h,4).ToInt64(); // GW_OWNER, diagnostic only
      r.FullKnown=GetWindowRect(h,out r.Full);
      r.FrameKnown=VisibleFrame(h,out r.Frame);
      r.ClientKnown=GetClientRect(h,out r.Client);
      r.CloakKnown=DwmGetWindowInteger(h,DWMWA_CLOAKED,out r.Cloak,4)==0; // DWMWA_CLOAKED
      var name=new System.Text.StringBuilder(256);
      r.WindowClass=GetClassName(h,name,name.Capacity)>0 ? name.ToString() : "";
      r.TitleKnown=ReadTitle(h,out r.Title);
      r.StyleKnown=ReadStyle(h,-16,out r.Style); // GWL_STYLE
      r.ExStyleKnown=ReadStyle(h,-20,out r.ExStyle); // GWL_EXSTYLE
      Rect full2,frame2,client2;int cloak2;
      var name2=new System.Text.StringBuilder(256);
      int cls2=GetClassName(h,name2,name2.Capacity);
      string title2;uint style2,exstyle2;
      bool sameTitle=ReadTitle(h,out title2)==r.TitleKnown && title2==r.Title;
      bool sameStyle=ReadStyle(h,-16,out style2)==r.StyleKnown && style2==r.Style;
      bool sameExStyle=ReadStyle(h,-20,out exstyle2)==r.ExStyleKnown && exstyle2==r.ExStyle;
      bool sameFull=GetWindowRect(h,out full2)==r.FullKnown && (!r.FullKnown || SameRect(r.Full,full2));
      bool sameFrame=VisibleFrame(h,out frame2)==r.FrameKnown && (!r.FrameKnown || SameRect(r.Frame,frame2));
      bool sameClient=GetClientRect(h,out client2)==r.ClientKnown && (!r.ClientKnown || SameRect(r.Client,client2));
      bool sameCloak=(DwmGetWindowInteger(h,DWMWA_CLOAKED,out cloak2,4)==0)==r.CloakKnown && (!r.CloakKnown || cloak2==r.Cloak);
      r.StableOwner=IsWindow(h) && Owner(h)==pid && r.VisibleStyle==IsWindowVisible(h) && r.Minimized==IsIconic(h) && sameFull && sameFrame && sameClient && sameCloak
        && cls2>0 && cls2<255 && cls2==r.WindowClass.Length && name2.ToString()==r.WindowClass
        && GetWindow(h,4).ToInt64()==r.OwnerHwnd && sameTitle && sameStyle && sameExStyle;
      result.Add(r);
      return result.Count<=128;
    },IntPtr.Zero);
    if(!ok || result.Count>128)throw new InvalidOperationException("owned native window roster unavailable or excessive");
    return result.ToArray();
  }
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
  if (!$proc.WaitForExit(180000)) {
    $script:installerIdentityUnresolved=$true
    $held=$proc.SafeHandle
    if($held.IsInvalid -or $held.IsClosed -or $proc.HasExited -or $proc.Path -ine $exe){$script:installerIdentityUnresolved=$true;throw 'Exact fixture installer timed out; held identity uncertain'}
    $proc.Kill()
    if(!$proc.WaitForExit(10000)){$script:installerIdentityUnresolved=$true;throw 'Exact fixture installer timed out; held process did not retire'}
    $script:installerIdentityUnresolved=$false
    throw 'Exact fixture installer timed out'
  }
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
function Prepare-VisibleFrame([string]$prefix="") {
  # GetWindowRect may include invisible resize borders and may be DPI
  # virtualized; DWM extended visible bounds + explicit per-monitor-v2 thread
  # context capture actual physical pixels. If the real default window is
  # larger than the hosted display, resize only this verified owned fixture
  # through the OS, preserve before/after dimensions, and prove containment.
  $before=Verify-Window;$desktop=ActualDesktop
  $old=New-Object OwnedSignedWindow+Rect
  if (![OwnedSignedWindow]::GetWindowRect($app.MainWindowHandle,[ref]$old)) {throw 'Actual initial native window rect unavailable'}
  $proof=@{beforeVisible=(Frame-Record $before);beforeFull=(Frame-Record $old);desktop=$desktop;pid=$app.Id;hwnd=$app.MainWindowHandle.ToInt64();resizedForHarness=$false}
  $proof|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out ($prefix+'window-frame-before.json')) -Encoding utf8NoBOM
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
  $proof|ConvertTo-Json -Depth 5|Set-Content -LiteralPath (Join-Path $out ($prefix+'window-frame-after.json')) -Encoding utf8NoBOM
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

# Exact restart-only methods. The existing global-app lane remains unchanged.
# Accessibility selectors derive from release source's injective repo-grid and
# work-tab IDs; never substitute a fuzzy title or OCR target.
function Restart-Emit([string]$name,$data){
  $path=Join-Path $out $name
  if (Test-Path -LiteralPath $path) {throw 'Restart receipt overwrite refused'}
  $data|ConvertTo-Json -Depth 12|Set-Content -LiteralPath $path -Encoding utf8NoBOM
}
function Restart-Registration([bool]$registered){
  $deadline=(Get-Date).AddSeconds(35)
  do {
    try {
      $s=(Get-Content -Raw -LiteralPath (Join-Path $profile 'settings.json')|ConvertFrom-Json).settings
      if ($s.analyticsEnabled -ne $false -or $s.recordReplay -ne $false -or $s.autoFetch -ne $false -or $s.autoCheckUpdates -ne $false -or $s.closeToTray -ne $false) {throw 'Private profile preference changed'}
      $rows=@($s.recentRepos)
      if (!$registered) {if ($rows.Count -ne 0) {throw 'Pre-registered checkout refused'};return ''}
      if ($rows.Count -eq 1 -and $rows[0].name -ceq 'FixtureRepo' -and [IO.Path]::GetFullPath($rows[0].path) -ieq $repo) {return [string]$rows[0].path}
    } catch [System.IO.IOException] {}
    Start-Sleep -Milliseconds 200
  } while ((Get-Date)-lt$deadline)
  throw 'Exact single actual checkout registration unavailable'
}
function Restart-Ids([string]$path) {
  $json=python -B $restartProof ids windows $path
  if ($LASTEXITCODE -ne 0) {throw 'Cannot derive exact release source IDs'}
  return ($json|ConvertFrom-Json)
}
function Restart-Git {
  $json=python -B $restartProof snapshot windows $repo
  if ($LASTEXITCODE -ne 0) {throw 'Independent actual Git oracle failed'}
  return ($json|ConvertFrom-Json)
}
function Restart-GitKey($g){return ($g|ConvertTo-Json -Depth 6 -Compress)}
function Restart-Exact([string]$id,[string[]]$roles,[bool]$selected){
  $deadline=(Get-Date).AddSeconds(30)
  do {
    $rect=Verify-Window;$owners=Own-ProcessIds
    $top=[Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
    $condition=New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::AutomationIdProperty),$id
    $result=@()
    foreach ($e in $top.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)){
      try {
        $c=$e.Current;$b=$c.BoundingRectangle
        if ($c.AutomationId -cne $id -or [Array]::IndexOf($roles,$c.ControlType.ProgrammaticName) -lt 0 -or $c.ProcessId -notin $owners -or !$c.IsEnabled -or $c.IsOffscreen -or $b.Width -le 0 -or $b.Height -le 0 -or $b.Left -lt $rect.Left -or $b.Top -lt $rect.Top -or $b.Right -gt $rect.Right -or $b.Bottom -gt $rect.Bottom) {continue}
        if ($selected) {
          $pattern=$null
          if (!$e.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern) -or !([Windows.Automation.SelectionItemPattern]$pattern).Current.IsSelected){continue}
        }
        $result+=,$e
      } catch [Windows.Automation.ElementNotAvailableException] {continue}
    }
    if ($result.Count -eq 1) {return $result[0]}
    Start-Sleep -Milliseconds 200
  } while ((Get-Date)-lt$deadline)
  throw "Exact visible native accessibility ID/selection missing or ambiguous: $id"
}
function Restart-Grid([string]$id){
  $e=Restart-Exact $id @('ControlType.ListItem','ControlType.DataItem') $false
  $rid=@($e.GetRuntimeId());if (!$rid.Count) {throw 'Repository grid runtime ID missing'}
  $again=Restart-Exact $id @('ControlType.ListItem','ControlType.DataItem') $false
  if ((@($again.GetRuntimeId()) -join ',') -cne ($rid -join ',')) {throw 'Grid node replaced before activation'}
  $null=Verify-Window
  $pattern=$null
  if ($again.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern,[ref]$pattern)) {
    ([Windows.Automation.InvokePattern]$pattern).Invoke()
  } elseif ($again.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern,[ref]$pattern)) {
    ([Windows.Automation.SelectionItemPattern]$pattern).Select()
  } else {throw 'Actual grid native action unavailable'}
}
function Restart-Selected([string]$phase,[string]$id){
  $e=Restart-Exact $id @('ControlType.TabItem') $true
  $c=$e.Current;$rid=@($e.GetRuntimeId());$b=$c.BoundingRectangle
  if (!$rid.Count) {throw 'Exact selected tab runtime ID missing'}
  $s=Snapshot ($phase+'-selected')
  $after=Restart-Exact $id @('ControlType.TabItem') $true
  if ((@($after.GetRuntimeId()) -join ',') -cne ($rid -join ',') -or !$after.Current.BoundingRectangle.Equals($b)) {throw 'Selected native tab identity changed during screenshot'}
  return @{pid=$app.Id;window=$app.MainWindowHandle.ToInt64();id=$c.AutomationId;role=$c.ControlType.ProgrammaticName;uiaPid=$c.ProcessId;runtimeId=$rid;bounds=@($b.Left,$b.Top,$b.Right,$b.Bottom);selected=$true;foregroundOwned=$true;nativeAccessibility=$true;screenshot=$s.file;screenshotSha256=$s.sha256}
}
function Restart-Launch([string]$phase){
  if (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) {throw 'Unexpected prior app'}
  if ($phase -ceq 'first') {$script:app=Start-Process -FilePath $binary -ArgumentList @('--open-folder',($repo+'\.')) -PassThru}
  elseif ($phase -ceq 'restored') {$script:app=Start-Process -FilePath $binary -PassThru}
  elseif ($worktreeMode -and $phase -ceq 'wt-beta') {$script:app=Start-Process -FilePath $binary -ArgumentList @('--open-folder',((Join-Path $root 'FixtureBeta')+'\.')) -PassThru}
  else {throw 'Nonapproved lifecycle phase'}
  if ($agentMode) {
    $script:agentStartupHandle=$app.SafeHandle
    if($null -eq $script:agentStartupHandle -or $script:agentStartupHandle.IsInvalid -or $script:agentStartupHandle.IsClosed){throw 'Direct original Agent process handle unavailable'}
  }
  if ($mrMode) {MR-RegisterRuntime}
  $deadline=(Get-Date).AddSeconds(45)
  do {$app.Refresh();if ($app.HasExited) {if($agentMode){Agent-StartupExit $app 'exited-before-window'};throw 'Actual installed package exited before UI'};if ($app.MainWindowHandle -ne 0) {break};Start-Sleep -Milliseconds 250} while ((Get-Date)-lt$deadline)
  if ($agentMode -and $app.MainWindowHandle -eq 0 -and !$app.HasExited){Agent-StartupExit $app 'window-timeout'}
  if ($app.MainWindowHandle -eq 0 -or [OwnedSignedWindow]::Owner($app.MainWindowHandle) -ne $app.Id -or $app.Path -ine $binary) {throw 'Actual exact window missing'}
  $null=[OwnedSignedWindow]::SetForegroundWindow($app.MainWindowHandle);Start-Sleep -Milliseconds 200
  $null=Verify-Window;Prepare-VisibleFrame ($phase+'-')
  $deadline=(Get-Date).AddSeconds(25);$owners=$null
  do {try {$owners=Own-ProcessIds;break}catch{Start-Sleep -Milliseconds 200}}while((Get-Date)-lt$deadline)
  if (!$owners) {throw 'Exact owned WebView2 not ready'}
  $assetHash=(Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($assetHash -cne $proof.asset.digest.Substring(7)) {throw 'Signed release installer changed'}
  return @{platform='windows';pid=$app.Id;window=$app.MainWindowHandle.ToInt64();start=$app.StartTime.ToUniversalTime().ToString('o');exe=$app.Path;exeSha256=(Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash.ToLowerInvariant();version='0.15.111';profile=$profile;webviewDescendantIds=$owners;sourceAssetSha256=$assetHash;packageUnchanged=$true}
}
# The signed #242 run proved the selected main checkout but failed BEFORE
# duplicate launch because IsWindowVisible also covers non-composited/empty
# helper windows. Do not assume their actual geometry: each sample first emits
# the complete owned native roster, and excludes only conclusively absent
# screen pixels. Unknown, unstable or extra onscreen windows still fail.
function Restart-RectPositive($rect) {
  return $rect.right -gt $rect.left -and $rect.bottom -gt $rect.top
}
function Restart-Intersects($rect,$desktop) {
  return (Restart-RectPositive $rect) -and $rect.left -lt $desktop.right -and $rect.right -gt $desktop.left -and $rect.top -lt $desktop.bottom -and $rect.bottom -gt $desktop.top
}
# Frozen Tao 0.37.1 / tauri-plugin-single-instance 2.5.5 CreateWindowEx:
# exact message targets only (not a size heuristic). Unknown variants fail.
# #245 actual signed 0.15.111, Windows-2025: both full styles were 0x94000000
# (creation request 0x90000000 plus documented WS_CLIPSIBLINGS 0x04000000).
# Accept ONLY the exact observed value, not a masked match or creation request.
# https://learn.microsoft.com/en-us/windows/win32/winmsg/window-styles
function Restart-ProvenHelper($row) {
  $kind=if ($row.windowClass -ceq 'io.github.flowforever.gitdesktop-sic' -and $row.title -ceq 'io.github.flowforever.gitdesktop-siw') {'single-instance'} elseif ($row.windowClass -ceq 'Tao Thread Event Target' -and $row.title -ceq '') {'tao-event-target'} else {return ''}
  if (!$row.stableOwner -or !$row.visibleStyle -or $row.minimized -or !$row.cloakKnown -or $row.cloak -ne 0 -or $row.ownerHwnd -ne 0 -or !$row.fullKnown -or !$row.frameKnown -or !$row.clientKnown -or !$row.titleKnown -or !$row.styleKnown -or !$row.exStyleKnown -or $row.style -ne 2483027968 -or $row.exStyle -ne 134742176) {return ''}
  foreach ($rect in @($row.full,$row.frame)) {
    if ($rect.left -ne 0 -or $rect.top -ne 0 -or $rect.right -ne 16 -or $rect.bottom -ne 16) {return ''}
  }
  if ($row.client.left -ne 0 -or $row.client.top -ne 0 -or $row.client.right -ne 0 -or $row.client.bottom -ne 0) {return ''}
  return $kind
}
function Restart-WindowClassification($row,$desktop) {
  if (!$row.stableOwner) {return 'unknown'}
  if ($row.windowClass -cin @('io.github.flowforever.gitdesktop-sic','Tao Thread Event Target')) {
    $kind=Restart-ProvenHelper $row
    if ($kind) {return ('proven-helper-'+$kind)}
    return 'unknown'
  }
  if (!$row.visibleStyle) {return 'hidden-style'}
  if ($row.minimized) {return 'minimized'}
  if ($row.cloakKnown -and ($row.cloak -lt 0 -or $row.cloak -gt 7)) {return 'unknown'}
  if ($row.cloakKnown -and $row.cloak -ne 0) {return 'dwm-cloaked'}
  # A native GetWindowRect with no area plus independently empty GetClientRect
  # is conclusive only if there is no contradictory positive DWM visible frame.
  if ($row.fullKnown -and $row.clientKnown -and !(Restart-RectPositive $row.full) -and !(Restart-RectPositive $row.client) -and (!$row.frameKnown -or !(Restart-RectPositive $row.frame))) {
    # Reject invalid/inverted coordinates rather than interpreting them as zero.
    if ($row.full.right -lt $row.full.left -or $row.full.bottom -lt $row.full.top -or $row.client.right -lt $row.client.left -or $row.client.bottom -lt $row.client.top -or ($row.frameKnown -and ($row.frame.right -lt $row.frame.left -or $row.frame.bottom -lt $row.frame.top))) {return 'unknown'}
    return 'empty-window'
  }
  if (!$row.fullKnown -or !$row.frameKnown -or !$row.cloakKnown -or !(Restart-RectPositive $row.full) -or !(Restart-RectPositive $row.frame)) {return 'unknown'}
  $fullOn=Restart-Intersects $row.full $desktop
  $frameOn=Restart-Intersects $row.frame $desktop
  if (!$fullOn -and !$frameOn) {return 'off-desktop'}
  if ($fullOn -and $frameOn) {return 'onscreen'}
  return 'unknown'
}
function Restart-WindowRoster([string]$stage,[uint32]$owner,[long]$expectedWindow=0) {
  $stages=@('first-normal-close','restored-normal-close')
  if($worktreeMode){$stages+=@('wt-alpha-repositories','wt-alpha-manage','wt-alpha-open','wt-alpha-selected','wt-beta-all','wt-beta-open','wt-beta-selected')}
  elseif($agentMode){$stages+=@('agent-tools','agent-agent-menu','agent-first-send','agent-resume-send','agent-child-0','agent-child-1')}
  elseif($mrMode){$stages+=@('mr-native-owner')}
  else{throw 'Unknown exact grouped native scenario'}
  if([Array]::IndexOf($stages,$stage) -lt 0){throw 'Window observation outside exact grouped scenario'}

  $desktop=Frame-Record (ActualDesktop)
  if (!(Restart-RectPositive $desktop)) {throw 'Actual desktop geometry unavailable'}
  $rows=@()
  foreach ($w in [OwnedSignedWindow]::OwnedRoster($owner)) {
    $row=@{hwnd=$w.Hwnd;pid=$w.Pid;stableOwner=$w.StableOwner;visibleStyle=$w.VisibleStyle;minimized=$w.Minimized;fullKnown=$w.FullKnown;frameKnown=$w.FrameKnown;clientKnown=$w.ClientKnown;cloakKnown=$w.CloakKnown;cloak=$w.Cloak;ownerHwnd=$w.OwnerHwnd;windowClass=$w.WindowClass;title=$w.Title;titleKnown=$w.TitleKnown;styleKnown=$w.StyleKnown;exStyleKnown=$w.ExStyleKnown;style=$w.Style;exStyle=$w.ExStyle;full=(Frame-Record $w.Full);frame=(Frame-Record $w.Frame);client=(Frame-Record $w.Client)}
    $row.classification=Restart-WindowClassification $row $desktop
    $rows+=,$row
  }
  foreach ($kind in @('proven-helper-single-instance','proven-helper-tao-event-target')) {
    $matches=@($rows|Where-Object {$_.classification -ceq $kind})
    if ($matches.Count -gt 1) {foreach ($match in $matches) {$match.classification='unknown'}}
  }
  $possible=@($rows|Where-Object {$_.classification -in @('onscreen','unknown')})
  $receipt=@{stage=$stage;pid=$owner;expectedHwnd=$expectedWindow;desktop=$desktop;windows=$rows;possibleOnscreen=@($possible|ForEach-Object {[long]$_.hwnd})}
  $receipt|ConvertTo-Json -Depth 8 -Compress|Add-Content -LiteralPath (Join-Path $out 'restart-window-rosters.jsonl') -Encoding utf8NoBOM
  return $receipt
}
function Restart-OnlyPrimary($r,[string]$stage){
  $app.Refresh()
  if ($app.HasExited -or $app.Id -ne $r.pid -or $app.Path -ine $r.exe -or $app.MainWindowHandle.ToInt64() -ne $r.window -or $app.StartTime.ToUniversalTime().ToString('o') -cne $r.start) {throw 'Primary app identity changed'}
  $roster=Restart-WindowRoster $stage $app.Id $r.window
  $primary=@($roster.windows|Where-Object {$_.hwnd -eq $r.window -and $_.pid -eq $r.pid -and $_.classification -ceq 'onscreen'})
  if ($roster.possibleOnscreen.Count -ne 1 -or $roster.possibleOnscreen[0] -ne $r.window -or $primary.Count -ne 1) {throw 'Additional or unknown possible onscreen primary window (exact HWND roster retained)'}
}
function Restart-Duplicate($r,[string]$tabId){
  Restart-OnlyPrimary $r 'pre-duplicate'
  $second=Start-Process -FilePath $binary -PassThru
  $observations=0
  try {
    $deadline=(Get-Date).AddSeconds(25)
    do {
      Restart-OnlyPrimary $r 'duplicate-poll-primary'
      $second.Refresh()
      $childRoster=Restart-WindowRoster 'duplicate-poll-child' $second.Id
      if ($childRoster.possibleOnscreen.Count -ne 0) {throw 'Duplicate created an onscreen or ambiguous window (exact HWND roster retained)'}
      if (@(Get-Process -Name gitdesktop-flowforever | Where-Object {$_.Id -notin @($r.pid,$second.Id)}).Count) {throw 'Unexpected additional app process'}
      $observations++
      if ($second.HasExited) {break}
      Start-Sleep -Milliseconds 50
    } while ((Get-Date)-lt$deadline)
    if (!$second.HasExited -or $second.ExitCode -ne 0 -or (Get-Process -Id $second.Id -ErrorAction SilentlyContinue)) {throw 'Duplicate did not retire normally'}
    Restart-OnlyPrimary $r 'post-duplicate'
    if (@(Get-Process -Name gitdesktop-flowforever).Count -ne 1) {throw 'Duplicate retained an actual app instance'}
    $null=Verify-Window
    $same=Restart-Exact $tabId @('ControlType.TabItem') $true
    Restart-Emit 'restart-duplicate.json' @{primaryPid=$r.pid;duplicatePid=$second.Id;exitCode=0;observations=$observations;sameProfile=$true;onlyPrimaryWindow=$true;primaryIdentityUnchanged=$true;duplicateAbsent=$true;selectedAfterDuplicate=$same.Current.AutomationId}
  } finally {
    if (!$second.HasExited) {
      # Failure-only, exact direct owned child; never creates success receipt.
      if ($second.Path -ieq $binary) {Stop-Process -Id $second.Id -Force;$second.WaitForExit(10000)|Out-Null}
      else {throw 'Refuse unrelated duplicate process cleanup'}
    }
  }
}
function Restart-NormalClose($r,[string]$phase){
  $null=Verify-Window
  if ($phase -cne 'first' -and $phase -cne 'restored') {throw 'Invalid normal close phase'}
  Restart-OnlyPrimary $r ($phase+'-normal-close')
  if (!$app.CloseMainWindow() -or !$app.WaitForExit(30000) -or $app.ExitCode -ne 0) {throw 'Exact actual app did not quit normally'}
  $h=[IntPtr]$r.window
  if ((Get-Process -Id $r.pid -ErrorAction SilentlyContinue) -or [OwnedSignedWindow]::IsWindow($h) -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue)) {throw 'Old app/window still present'}
  $script:app=$null
  Wait-OwnWebViewExit
  return @{pid=$r.pid;window=$r.window;normalRequest='CloseMainWindow';exitCode=0;exactPidAbsent=$true;exactWindowAbsent=$true;ownedInstanceAbsent=$true;forcedTermination=$false}
}
function Run-RestartScenario {
  $null=Restart-Registration $false
  $before=Restart-Git
  # Registry target is independently observed, never fabricated or changed.
  $present=@($verbs|Where-Object {Test-Path -LiteralPath $_})
  if ($present.Count -ne 1) {throw 'Actual NSIS shell verb absent/ambiguous'}
  $verb=Get-Item -LiteralPath $present[0]
  $command=Get-Item -LiteralPath (Join-Path $present[0] 'command')
  if ($verb.GetValue('MUIVerb') -cne 'Open in GitEverything' -or $command.GetValue('') -ine ('"'+$binary+'" --open-folder "%1\."')) {throw 'Wrong actual native shell target'}
  Restart-Emit 'restart-initial.json' @{repo=$repo;profile=$profile;registration=@();profileAbsentBefore=$true;nativeEntry='shell-open-folder';noAccount=$true;nativeShellVerb=$command.GetValue('');git=$before}
  $first=Restart-Launch 'first';$reg=Restart-Registration $true
  $ids=Restart-Ids $reg
  $selected=Restart-Selected 'first' $ids.tab
  Restart-Duplicate $first $ids.tab
  $null=Restart-Registration $true
  if ((Restart-GitKey (Restart-Git)) -cne (Restart-GitKey $before)) {throw 'First launch or duplicate changed Git'}
  $ex=Restart-NormalClose $first 'first'
  $reg=Restart-Registration $true
  if ((Restart-GitKey (Restart-Git)) -cne (Restart-GitKey $before)) {throw 'First normal exit changed Git'}
  Restart-Emit 'restart-first.json' @{phase='first';repo=$repo;registered=$reg;runtime=$first;selected=$selected;exit=$ex;git=$before;exactOneRegistration=$true}
  $restored=Restart-Launch 'restored'
  if ($first.pid -eq $restored.pid -or $first.start -ceq $restored.start -or $first.exeSha256 -cne $restored.exeSha256) {throw 'Restart actual process or binary identity mismatch'}
  $reg=Restart-Registration $true;$ids=Restart-Ids $reg
  Invoke-Exact 'Repositories'
  $null=Find-VisibleExact 'Open repository' @('ControlType.Button')
  Restart-Grid $ids.grid
  $selected=Restart-Selected 'restored' $ids.tab
  $ex=Restart-NormalClose $restored 'restored'
  $reg=Restart-Registration $true;$after=Restart-Git
  if ((Restart-GitKey $after) -cne (Restart-GitKey $before)) {throw 'Restored checkout Git changed'}
  Restart-Emit 'restart-restored.json' @{phase='restored';repo=$repo;registered=$reg;runtime=$restored;selected=$selected;exit=$ex;git=$after;exactOneRegistration=$true;gridId=$ids.grid;reopenedFromPersistedGrid=$true;noArgumentLaunch=$true}
  $script:restartGitUnchanged=$true
  if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $proof.asset.digest.Substring(7)) {throw 'Signed original installer changed'}
  $script:restartAssetUnchanged=$true
}

try {
  New-Item -ItemType Directory -Path $root,$repo,$profile,$env:GH_CONFIG_DIR,$env:GLAB_CONFIG_DIR | Out-Null;$ownsProfile=$true
  New-Item -ItemType File -Path $env:GIT_CONFIG_GLOBAL|Out-Null
  git -C $repo init -b main
  if ($LASTEXITCODE -ne 0) {throw 'Fixture Git init failed'}
  if ($restartMode -and !$mrMode) {
    $fixtureFile=if ($indexMode) {'e2e-file.txt'} else {'fixture.txt'}
    $fixtureContent=if ($indexMode) {"base`n"} elseif ($agentMode) {"FIXTURE_PRIVATE_TRACKED_BYTES`n"} else {"synthetic signed restart fixture`n"}
    [IO.File]::WriteAllText((Join-Path $repo $fixtureFile),$fixtureContent,[Text.UTF8Encoding]::new($false))
    git -C $repo config core.autocrlf false
    if ($LASTEXITCODE -ne 0) {throw 'Exact synthetic Git config failed'}
    git -C $repo add -- $fixtureFile
    if ($LASTEXITCODE -ne 0) {throw 'Exact synthetic Git index setup failed'}
  }
  git -C $repo -c 'user.name=GitEverything Test' -c 'user.email=test@example.invalid' -c commit.gpgsign=false commit --allow-empty -m 'fixture baseline'
  if ($LASTEXITCODE -ne 0) {throw 'Fixture Git commit failed'}
  if ($mrMode) {
    . (Join-Path $PSScriptRoot 'e2e-signed-windows-mr-native-actions.ps1')
    . (Join-Path $PSScriptRoot 'e2e-signed-windows-mr-orchestration.ps1')
    Prepare-MRFixture
  }
  if ($worktreeMode) {
    . (Join-Path $PSScriptRoot 'e2e-signed-windows-worktree.ps1')
    Prepare-WorktreeFixture
  }
  if ($indexMode) {
    foreach ($pair in @(@('user.name','GitEverything Test'),@('user.email','test@example.invalid'),@('commit.gpgsign','false'))) {
      git -C $repo config --local $pair[0] $pair[1]
      if ($LASTEXITCODE -ne 0){throw 'Synthetic Git commit identity setup failed'}
    }
    [IO.File]::WriteAllText((Join-Path $repo 'e2e-file.txt'),"base`nchanged`n",[Text.UTF8Encoding]::new($false))
  }
  @{settings=@{recentRepos=@();analyticsEnabled=$false;recordReplay=$false;seenAnalyticsNotice=$true;autoCheckUpdates=$false;autoFetch=$false;closeToTray=$false;theme='light';uiLanguage='en'}}|ConvertTo-Json -Depth 8|Set-Content -LiteralPath (Join-Path $profile 'settings.json') -Encoding utf8NoBOM
  $proof=Get-Content -Raw -LiteralPath (Join-Path $out 'native-ui-package-proof.json')|ConvertFrom-Json
  $installer=$proof.assetPath
  if ((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant() -cne $proof.asset.digest.Substring(7)) {throw 'Verified release package changed'}
  Run-Installer $installer @('/S',('/D='+$install))
  if (!(Test-Path -LiteralPath $binary) -or !(Test-Path -LiteralPath $uninstaller)) {throw 'Exact installed binary or uninstaller missing'}
  $v=(Get-Item -LiteralPath $binary).VersionInfo
  if ($v.ProductVersion -notmatch '^0\.15\.111(?:\.0)?$' -and $v.FileVersion -notmatch '^0\.15\.111(?:\.0)?$') {throw 'Installed version differs'}
  if ($mrMode) {
    Run-MRScenario
    $restartSuccess=$true
  } elseif ($agentMode) {
    . (Join-Path $PSScriptRoot 'e2e-signed-windows-agent.ps1')
    Agent-Prepare
    Agent-Run
    $restartSuccess=$true
  } elseif ($worktreeMode) {
    Run-WorktreeScenario
    $restartSuccess=$true
  } elseif ($indexMode) {
    . (Join-Path $PSScriptRoot 'e2e-signed-windows-index-commit.ps1')
    Run-IndexScenario
    $restartSuccess=$true
  } elseif ($restartMode) {
    Run-RestartScenario
    $restartSuccess=$true
  } else {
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
  }
  Run-Installer $uninstaller @('/S')
  $deadline=(Get-Date).AddSeconds(60)
  do {if (!(Test-Path -LiteralPath $binary) -and @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -eq 0) {break};Start-Sleep -Milliseconds 250} while ((Get-Date)-lt$deadline)
  if ((Test-Path -LiteralPath $binary) -or @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -ne 0) {throw 'Actual fixture uninstall failed'}
} catch {
  Write-Report 'failed' $_.Exception.Message
  throw
} finally {
  $agentCleanupErrors=@();if($script:installerIdentityUnresolved){$agentCleanupErrors+='Installer identity unresolved'}
  if($agentMode -and (Get-Command Agent-FailureCleanup -ErrorAction SilentlyContinue)){try{Agent-FailureCleanup}catch{$agentCleanupErrors+="CLI cleanup: $($_.Exception.Message)"}finally{try{Agent-RestoreEnv}catch{$agentCleanupErrors+="Environment cleanup: $($_.Exception.Message)"}}}
  if($agentMode){
    # Each owned cleanup is attempted even if another component fails. No success receipt follows any cleanup error.
    try{if($null -ne $app -and !$app.HasExited){$held=$app.SafeHandle;if($held.IsInvalid -or $held.IsClosed -or $app.Path -ine $binary){throw 'Refuse foreign held app process'};$script:agentForcedCleanup=$true;$app.Kill();if(!$app.WaitForExit(10000)){throw 'Held app did not exit'}}}catch{$agentCleanupErrors+="App cleanup: $($_.Exception.Message)"}
    try{if ($ownsProfile) {Wait-OwnWebViewExit}}catch{$agentCleanupErrors+="WebView cleanup: $($_.Exception.Message)"}
    # An unresolved owner/process or unconfirmed WebView release blocks destructive cleanup.
    # Leave disposable hosted state for runner teardown rather than deleting beneath a live process.
    try{if((Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or @(Get-CimInstance Win32_Process -Filter "Name='codex.exe'").Count){throw 'Fixture processes not absent'}}catch{$agentCleanupErrors+='Exact process absence not established'}
    if(!$agentCleanupErrors.Count){
      try{if(Test-Path -LiteralPath $uninstaller){Run-Installer $uninstaller @('/S')}}catch{$agentCleanupErrors+='Uninstaller cleanup failed'}
      try{if((Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or @(Get-CimInstance Win32_Process -Filter "Name='codex.exe'").Count -or (Test-Path -LiteralPath $binary)){throw 'Installed fixture or process remains'}}catch{$agentCleanupErrors+='Post-uninstall absence not established'}
    }
    if(!$agentCleanupErrors.Count){
      try{if($ownsProfile){Assert-RestartOwned $profile;Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction Stop}}catch{$agentCleanupErrors+='Profile cleanup failed'}
      try{if(Test-Path -LiteralPath $root){Assert-RestartOwned $root;Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop}}catch{$agentCleanupErrors+='Root cleanup failed'}
    }
    try{$null=[OwnedSignedWindow]::SetThreadDpiAwarenessContext($previousDpi)}catch{$agentCleanupErrors+="DPI cleanup: $($_.Exception.Message)"}
    if($agentCleanupErrors.Count){
      $categories=@($agentCleanupErrors|ForEach-Object {($_ -split ':',2)[0]})
      Restart-Emit ('group-cleanup-failure-'+[Guid]::NewGuid().ToString('n')+'.json') @{scenario=$env:GE_WIN_MATRIX_SCENARIO;categories=$categories;destructiveCleanupAllowed=$false;baselineAdmission=$false}
      throw 'Agent cleanup incomplete; unsafe destructive cleanup withheld'
    }
  }elseif($worktreeMode){
    $wtCleanupErrors=@();if($script:installerIdentityUnresolved){$wtCleanupErrors+='Installer identity unresolved'}
    try{if($null -ne $app -and !$app.HasExited){$held=$app.SafeHandle;if($held.IsInvalid -or $held.IsClosed -or $app.Path -ine $binary){throw 'Refuse foreign held app process'};$app.Kill();if(!$app.WaitForExit(10000)){throw 'Held app did not exit'}}}catch{$wtCleanupErrors+='Held Worktree app cleanup failed'}
    try{if($ownsProfile){Wait-OwnWebViewExit}}catch{$wtCleanupErrors+='Worktree WebView release not established'}
    try{if(Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue){throw 'Fixture process not absent'}}catch{$wtCleanupErrors+='Worktree process absence not established'}
    if(!$wtCleanupErrors.Count){
      try{if(Test-Path -LiteralPath $uninstaller){Run-Installer $uninstaller @('/S')}}catch{$wtCleanupErrors+='Worktree uninstaller failed'}
      try{if((Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $binary)){throw 'Installed fixture or process remains'}}catch{$wtCleanupErrors+='Worktree post-uninstall absence not established'}
    }
    if(!$wtCleanupErrors.Count){
      try{if($ownsProfile){Assert-RestartOwned $profile;Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction Stop}}catch{$wtCleanupErrors+='Worktree profile cleanup failed'}
      try{if(Test-Path -LiteralPath $root){Assert-RestartOwned $root;Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop}}catch{$wtCleanupErrors+='Worktree root cleanup failed'}
    }
    try{$null=[OwnedSignedWindow]::SetThreadDpiAwarenessContext($previousDpi)}catch{$wtCleanupErrors+='Worktree DPI restoration failed'}
    if($wtCleanupErrors.Count){
      $categories=@($wtCleanupErrors|ForEach-Object {($_ -split ':',2)[0]})
      Restart-Emit ('group-cleanup-failure-'+[Guid]::NewGuid().ToString('n')+'.json') @{scenario=$env:GE_WIN_MATRIX_SCENARIO;categories=$categories;destructiveCleanupAllowed=$false;baselineAdmission=$false}
      throw 'Worktree cleanup incomplete; unsafe destructive cleanup withheld'
    }
  }elseif($mrMode){
    try {
      $mrCleanupErrors=@()
      try{
        if(Get-Command Complete-MRFailureCleanup -ErrorAction SilentlyContinue){Complete-MRFailureCleanup}
        else{
          if($null -ne $app -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue)){throw 'Uncertain early MR process; no destructive cleanup'}
          if($ownsProfile){Wait-OwnWebViewExit}
        }
      }catch{$mrCleanupErrors+='MR app/network/WebView retirement uncertain'}
      if($script:installerIdentityUnresolved){$mrCleanupErrors+='Installer identity unresolved'}
      if(!$mrCleanupErrors.Count){
        try{if(Test-Path -LiteralPath $uninstaller){Run-Installer $uninstaller @('/S')}}catch{$mrCleanupErrors+='MR uninstaller cleanup failed'}
        try{if((Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $binary)){throw 'Installed fixture or process remains'}}catch{$mrCleanupErrors+='MR post-uninstall absence not established'}
      }
      if(!$mrCleanupErrors.Count){
        try{if($ownsProfile){Assert-RestartOwned $profile;Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction Stop}}catch{$mrCleanupErrors+='MR profile cleanup failed'}
        try{if(Test-Path -LiteralPath $root){Assert-RestartOwned $root;Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop}}catch{$mrCleanupErrors+='MR root cleanup failed'}
      }
      if($mrCleanupErrors.Count){
      $categories=@($mrCleanupErrors|ForEach-Object {($_ -split ':',2)[0]})
      Restart-Emit ('group-cleanup-failure-'+[Guid]::NewGuid().ToString('n')+'.json') @{scenario=$env:GE_WIN_MATRIX_SCENARIO;categories=$categories;destructiveCleanupAllowed=$false;baselineAdmission=$false}
      throw 'MR cleanup incomplete; unsafe destructive cleanup withheld'
    }
    } finally {$null=[OwnedSignedWindow]::SetThreadDpiAwarenessContext($previousDpi)}
  }else{throw 'Unknown exact grouped cleanup scenario'}
}
# A successful external report is emitted only once real UI, normal close,
# actual uninstall and owned cleanup have all succeeded.
if ($mrMode) {
  if (!$restartSuccess -or (Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $profile) -or (Test-Path -LiteralPath $binary) -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -ne 0 -or $script:mrRuleNames.Count) {throw 'Exact signed MR normal cleanup not proved'}
  Restart-Emit 'mr-cleanup.json' @{fixtureRemoved=$true;profileRemoved=$true;bundleOrInstallRemoved=$true;noFixtureAppRunning=$true;forcedAppCleanup=$false;baselineAdmission=$false}
  python -B scripts/e2e-signed-windows-mr-receipt.py $out
  if ($LASTEXITCODE -ne 0) {throw 'Independent MR receipt verification failed'}
  $checks+=@{caseId='GE-MR-001';check='actual signed private Forge exact MR open';result='observed-passed-subcheck';baselineAdmission=$false}
  $checks+=@{caseId='GE-DIF-001';check='actual signed exact changed file old/new source content';result='observed-passed-subcheck';baselineAdmission=$false}
  $checks+=@{caseId='GE-MR-008';check='actual signed Review exact comparison head, no provider action';result='observed-passed-subcheck';baselineAdmission=$false}
} elseif ($agentMode) {
  if (!$restartSuccess -or $script:agentForcedCleanup -or (Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $profile) -or (Test-Path -LiteralPath $binary) -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or @(Get-CimInstance Win32_Process -Filter "Name='codex.exe'").Count -or @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -ne 0) {throw 'Actual Agent normal cleanup not proved'}
  Restart-Emit 'agent-cleanup.json' @{fixtureRemoved=$true;profileRemoved=$true;bundleOrInstallRemoved=$true;noFixtureAppRunning=$true;noFixtureCliRunning=$true;forcedCleanup=$false;baselineAdmission=$false}
  $raw=& python -B $agentOracle verify $out;if($LASTEXITCODE){throw 'Independent actual Agent receipt verification failed'}
  Restart-Emit 'signed-agent-session-proof.json' (($raw -join "`n")|ConvertFrom-Json)
  $checks+=@{caseId='GE-AG-001';check='actual signed native closed synthetic Agent session with exact prior-thread resume';result='observed-passed-subcheck';baselineAdmission=$false}
} elseif ($worktreeMode) {
  if (!$restartSuccess -or (Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $profile) -or (Test-Path -LiteralPath $binary) -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -ne 0) {throw 'Actual worktree cleanup not proved'}
  Restart-Emit 'wt-cleanup.json' @{fixtureRemoved=$true;profileRemoved=$true;bundleOrInstallRemoved=$true;noFixtureAppRunning=$true;forcedCleanup=$false;baselineAdmission=$false}
  $raw=& python -B $wtOracle verify $out
  if ($LASTEXITCODE -ne 0) {throw 'Independent worktree receipt verification failed'}
  Restart-Emit 'signed-worktree-proof.json' (($raw -join "`n")|ConvertFrom-Json)
  $checks+=@{caseId='GE-WT-001';check='actual Windows linked worktree identity and same-branch repository isolation';result='observed-passed-subcheck';baselineAdmission=$false}
} elseif ($indexMode) {
  if (!$restartSuccess -or (Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $profile) -or (Test-Path -LiteralPath $binary) -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -ne 0) {throw 'Actual index/commit normal cleanup not proved'}
  Restart-Emit 'index-cleanup.json' @{fixtureRemoved=$true;profileRemoved=$true;bundleOrInstallRemoved=$true;noFixtureAppRunning=$true;forcedCleanup=$false;baselineAdmission=$false}
  $raw=& python -B $indexOracle verify $out
  if ($LASTEXITCODE -ne 0) {throw 'Independent index/commit receipt verification failed'}
  Restart-Emit 'signed-index-commit-proof.json' (($raw -join "`n")|ConvertFrom-Json)
  $checks+=@{caseId='GE-GIT-001';check='actual signed native stage, unstage, restage and commit exact local fixture';result='observed-passed-subcheck';baselineAdmission=$false}
} elseif ($restartMode) {
  if (!$restartSuccess -or !$restartGitUnchanged -or !$restartAssetUnchanged -or (Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $profile) -or (Test-Path -LiteralPath $binary) -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue) -or @($verbs|Where-Object {Test-Path -LiteralPath $_}).Count -ne 0) {throw 'Actual normal restart cleanup not proved'}
  Restart-Emit 'restart-cleanup.json' @{fixtureRemoved=$true;profileRemoved=$true;bundleOrInstallRemoved=$true;signedAssetUnchanged=$true;gitUnchanged=$true;noFixtureAppRunning=$true;forcedCleanup=$false}
  python -B $restartProof verify $out
  if ($LASTEXITCODE -ne 0) {throw 'Independent raw native lifecycle receipt verification failed'}
  $checks+=@{caseId='GE-APP-001';check='actual signed native shell ingress and clean restart exact persisted checkout';result='observed-passed-subcheck'}
}
Write-Report 'subchecks-passed'
