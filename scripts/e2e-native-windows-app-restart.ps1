# Real frozen WebView2 lifecycle; no product build, seed, real account or provider.
param([switch]$PreflightOnly)
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REPOSITORY -cne 'flowforever/GitEverything' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-native-functional-frozen-windows-app-lifecycle' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:GITHUB_RUN_ATTEMPT -cne '1' -or $env:GE_FROZEN_DESKTOP_SCENARIO -cne 'desktop-app-restart-windows' -or $env:GE_WIN_NATIVE_BUILD_ONCE -cne 'true' -or $env:GH_TOKEN -or $env:GITHUB_TOKEN){throw 'Wrong exact private Windows lifecycle route'}
$out=$env:GE_E2E_OUTPUT_DIR
if(!$out -or !(Test-Path -LiteralPath $out -PathType Container) -or $out -ine (Join-Path $env:RUNNER_TEMP 'ge-native-frozen-windows-app-restart-evidence')){throw 'Wrong actual evidence root'}
$root=Join-Path $env:RUNNER_TEMP ('ge-native-e2e-'+[Guid]::NewGuid().ToString('n'))
$bin=Join-Path $root 'gitdesktop.exe';$fixtureProfile=Join-Path $root 'profile';$fixtureHome=Join-Path $root 'home';$web=Join-Path $root 'webview2'
if(Test-Path -LiteralPath $root){throw 'Preexisting fixture root'}
# Exercise exact local path initialization on the actual PowerShell runtime
# before native payload staging, token/DPI changes or any process execution.
if($PreflightOnly){
 $scriptFiles=@('e2e-native-windows-app-restart.ps1','e2e-native-windows-app-restart-owner.ps1','e2e-native-windows-app-restart-window-proof.ps1','e2e-native-windows-app-restart-window-proof.test.ps1')
 $reserved=@('HOME','PROFILE','PID','Host','Error','args','input','matches','MyInvocation','PSItem','PSBoundParameters','PSScriptRoot','PSCommandPath','PSVersionTable','PSEdition','PSHOME','ExecutionContext','ShellId','IsWindows','IsLinux','IsMacOS','true','false','null','LASTEXITCODE','StackTrace','NestedPromptLevel','PWD','foreach','switch','this','_','PSCulture','PSUICulture','PSDebugContext','PSCmdlet','PSNativeCommandArgumentPassing')
 $reserved+=@(Get-Variable | Where-Object {($_.Options -band ([System.Management.Automation.ScopedItemOptions]::Constant -bor [System.Management.Automation.ScopedItemOptions]::ReadOnly)) -ne 0} | ForEach-Object {$_.Name})
 function Assert-SafeWrites($ast){
  $writes=@()
  foreach($n in $ast.FindAll({param($a) $a -is [System.Management.Automation.Language.AssignmentStatementAst] -or $a -is [System.Management.Automation.Language.ParameterAst] -or $a -is [System.Management.Automation.Language.ForEachStatementAst] -or ($a -is [System.Management.Automation.Language.UnaryExpressionAst] -and $a.TokenKind.ToString() -in @('PlusPlus','MinusMinus','PostfixPlusPlus','PostfixMinusMinus'))},$true)){
   if($n -is [System.Management.Automation.Language.AssignmentStatementAst]){$target=$n.Left;if($target -is [System.Management.Automation.Language.VariableExpressionAst] -and $target.VariablePath.UserPath -ceq 'null' -and $n.Operator.ToString() -ceq 'Equals'){continue}}
   elseif($n -is [System.Management.Automation.Language.ParameterAst]){$target=$n.Name}
   elseif($n -is [System.Management.Automation.Language.ForEachStatementAst]){$target=$n.Variable}
   else{$target=$n.Child}
   if($target -is [System.Management.Automation.Language.VariableExpressionAst]){$writes+=,$target}else{$writes+=@($target.FindAll({param($a) $a -is [System.Management.Automation.Language.VariableExpressionAst]},$true))}
  }
  foreach($v in $writes){$vn=$v.VariablePath.UserPath;if($vn -notmatch '^env:' -and ($vn -replace '^(?:script|local|global|private):','') -in $reserved){throw 'PowerShell reserved-variable write detected'}}
 }
 foreach($scriptFile in $scriptFiles){
  $parseTokens=$null;$parseErrors=$null
  $ast=[System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot $scriptFile),[ref]$parseTokens,[ref]$parseErrors)
  if($parseErrors.Count -ne 0){throw 'Exact lifecycle PowerShell parse failed'}
  Assert-SafeWrites $ast
 }
 foreach($bad in @('$HoMe=1','param($pId)','foreach($HOST in 1){}','$script:PROFILE++')){
  $parseTokens=$null;$parseErrors=$null
  $ast=[System.Management.Automation.Language.Parser]::ParseInput($bad,[ref]$parseTokens,[ref]$parseErrors)
  if($parseErrors.Count -ne 0){throw 'Reserved-variable preflight negative parse failed'}
  $rejected=$false;try{Assert-SafeWrites $ast}catch{if($_.Exception.Message -cne 'PowerShell reserved-variable write detected'){throw};$rejected=$true}
  if(!$rejected){throw 'Reserved-variable preflight negative accepted'}
 }
 if($fixtureHome -ine (Join-Path $root 'home') -or $fixtureProfile -ine (Join-Path $root 'profile') -or $bin -ine (Join-Path $root 'gitdesktop.exe') -or $web -ine (Join-Path $root 'webview2') -or (Test-Path -LiteralPath $root)){throw 'Exact prelaunch path check failed'}
 Write-Output 'Exact PowerShell parse, reserved-variable negatives and fresh fixture path initialization passed; no application or native execution'
 return
}

$env:GE_NATIVE_DIR=$root;$env:GE_NATIVE_BIN=$bin;$env:GE_NATIVE_PROFILE=$fixtureProfile;$env:GD_SETTINGS_DIR=$fixtureProfile;$env:WEBVIEW2_USER_DATA_FOLDER=$web;$env:GE_FROZEN_DESKTOP_RUNTIME='1';$env:TAURI_WEBDRIVER_PORT='4444'
$digest='cf056fa4bb7f0815376585847ff4e2e02315fc60af6494b797da86d5739dcfb0'
$app=$null;$duplicate=$null;$retired=0;$passed=$false;$owner=$null;$dpi=[IntPtr]::Zero
. ./scripts/e2e-native-windows-app-restart-owner.ps1
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class GEAppLifecycleWindows {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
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
  public static bool VisibleFrame(IntPtr h,out Rect r){return DwmGetWindowAttribute(h,9,out r,Marshal.SizeOf(typeof(Rect)))==0;}
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
  public static uint Owner(IntPtr h){uint pid;GetWindowThreadProcessId(h,out pid);return pid;}
}
'@
. ./scripts/e2e-native-windows-app-restart-window-proof.ps1
function Owned-Surface([uint32]$owner,$stage){
 $rows=@()
 foreach($w in [GEAppLifecycleWindows]::OwnedRoster($owner)){
  $rows+=,@{hwnd=$w.Hwnd;pid=$w.Pid;kind=(Classify-Owned $w);stableOwner=$w.StableOwner;helperClass=($w.WindowClass -cin @('io.github.flowforever.giteverything.e2e-sic','Tao Thread Event Target'));fullKnown=$w.FullKnown;frameKnown=$w.FrameKnown;clientKnown=$w.ClientKnown;cloakKnown=$w.CloakKnown;styleKnown=$w.StyleKnown;exStyleKnown=$w.ExStyleKnown;style=$w.Style;exStyle=$w.ExStyle;visibleStyle=$w.VisibleStyle;minimized=$w.Minimized;cloak=$w.Cloak;ownerHwnd=$w.OwnerHwnd;titleKnown=$w.TitleKnown;expectedHelperTitle=($w.Title -ceq "io.github.flowforever.giteverything.e2e-siw" -or ($w.WindowClass -ceq "Tao Thread Event Target" -and $w.Title -ceq ""));full=@($w.Full.Left,$w.Full.Top,$w.Full.Right,$w.Full.Bottom);frame=@($w.Frame.Left,$w.Frame.Top,$w.Frame.Right,$w.Frame.Bottom);client=@($w.Client.Left,$w.Client.Top,$w.Client.Right,$w.Client.Bottom)}
 }
 foreach($kind in @('proven-helper-single-instance','proven-helper-tao-event-target')){
  $same=@($rows|Where-Object {$_.kind -ceq $kind});if($same.Count -gt 1){foreach($r in $same){$r.kind='unknown'}}
 }
 @{stage=$stage;pid=$owner;windows=$rows}|ConvertTo-Json -Depth 6 -Compress|Add-Content -LiteralPath (Join-Path $out 'restart-window-rosters.jsonl') -Encoding utf8NoBOM
 return @($rows|Where-Object {$_.kind -in @('visible-content','unknown')})
}
function Exact-MainSurface($p,$stage){
 $p.Refresh();$r=@(Owned-Surface ([uint32]$p.Id) $stage)
 if($r.Count -ne 1 -or $r[0].kind -cne 'visible-content' -or $p.MainWindowHandle.ToInt64() -ne $r[0].hwnd){throw 'Unknown or additional native content window'}
 return [long]$r[0].hwnd
}
function Write-Receipt($name,$value){$p=Join-Path $out $name;if(Test-Path -LiteralPath $p){throw 'Preexisting receipt'};$value | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $p -Encoding utf8NoBOM}
function List-Owned {
 # Exact staged image only; never stop an ambient process or WebView2.
 $all=@(Get-CimInstance Win32_Process -Filter "Name='gitdesktop.exe'")
 if(@($all | Where-Object {!$_.ExecutablePath}).Count -ne 0){throw 'Unknown same-name process image, no ownership conclusion'}
 @($all | Where-Object {$_.ExecutablePath -ieq $bin} | ForEach-Object {[int]$_.ProcessId})
}
function Assert-NoOwned {
 if(@(List-Owned).Count -ne 0 -or @(Get-NetTCPConnection -LocalPort 4444 -State Listen -ErrorAction SilentlyContinue).Count -ne 0){throw 'Existing fixture process or foreign listener'}
}
function Held($p,$generation){
 if($null -eq $p -or $p.HasExited){throw 'Held app exited'}
 $q=Get-Process -Id $p.Id -ErrorAction Stop
 if($q.Path -ine $bin -or $q.StartTime.ToUniversalTime().Ticks.ToString() -cne $generation -or $p.StartTime.ToUniversalTime().Ticks.ToString() -cne $generation -or (Get-FileHash -Algorithm SHA256 -LiteralPath $bin).Hash.ToLowerInvariant() -cne $digest){throw 'Owned process/image/generation mismatch'}
}
function Start-Fixture($label) {
 Assert-NoOwned
 $p=Start-Process -FilePath $bin -PassThru -RedirectStandardOutput (Join-Path $out "app-$label-out.log") -RedirectStandardError (Join-Path $out "app-$label-err.log")
 $script:app=$p
 # Capture the actual held kernel process, not numerical PID reuse.
 $null=$p.Handle
 $generation=$p.StartTime.ToUniversalTime().Ticks.ToString()
 $script:appGeneration=$generation
 $expire=[DateTime]::UtcNow.AddSeconds(45)
 do{if($p.HasExited){throw 'App exited before native driver'};$l=@(Get-NetTCPConnection -LocalPort 4444 -State Listen -ErrorAction SilentlyContinue);if($l.Count -gt 0){break};Start-Sleep -Milliseconds 200}while([DateTime]::UtcNow -lt $expire)
 Held $p $generation
 if($l.Count -ne 1 -or $l[0].OwningProcess -ne $p.Id -or $l[0].LocalAddress -cne '127.0.0.1' -or @(List-Owned).Count -ne 1){throw 'Wrong exclusive native driver owner'}
 $expire=[DateTime]::UtcNow.AddSeconds(20)
 do{$p.Refresh();$w=@(Owned-Surface ([uint32]$p.Id) 'startup');if($w.Count -eq 1 -and $w[0].kind -ceq 'visible-content' -and $p.MainWindowHandle.ToInt64() -eq $w[0].hwnd -and (Test-Path -LiteralPath $web -PathType Container)){break};Start-Sleep -Milliseconds 200}while([DateTime]::UtcNow -lt $expire)
 if($w.Count -ne 1 -or $w[0].kind -cne 'visible-content' -or $p.MainWindowHandle.ToInt64() -ne $w[0].hwnd -or ![GEAppLifecycleWindows]::IsWindow([IntPtr]($w[0].hwnd)) -or !(Test-Path -LiteralPath $web -PathType Container)){throw 'Exact native window/WebView profile unavailable'}
 $env:GE_NATIVE_PID=[string]$p.Id;$env:GE_NATIVE_GENERATION=$generation
 Write-Receipt "runtime-$label.json" @{pid=$p.Id;generation=$generation;window=$w[0].hwnd;path=$bin;profile=$fixtureProfile;webview2=$web;sha256=$digest;listener='127.0.0.1:4444'}
}
function Assert-ExitGit($phase) {
 $repo=Join-Path $fixtureHome 'FreshLifecycleRepo'
 if($phase.repo -ine $repo){throw 'Wrong actual native repository'}
 $heads=git --no-optional-locks -C $repo rev-parse HEAD
 if($LASTEXITCODE -ne 0 -or $heads -cne $phase.git.head){throw 'Actual post-exit HEAD changed'}
 $tree=git --no-optional-locks -C $repo rev-parse 'HEAD^{tree}'
 if($LASTEXITCODE -ne 0 -or $tree -cne $phase.git.tree){throw 'Actual post-exit tree changed'}
 $branch=git --no-optional-locks -C $repo branch --show-current
 if($LASTEXITCODE -ne 0 -or $branch -cne 'main'){throw 'Actual post-exit branch changed'}
 $state=@(git --no-optional-locks -C $repo status --porcelain)
 if($LASTEXITCODE -ne 0 -or $state.Count -ne 0){throw 'Actual post-exit Git not clean'}
 $remote=@(git --no-optional-locks -C $repo remote)
 if($LASTEXITCODE -ne 0 -or $remote.Count -ne 0){throw 'Unexpected post-exit remote'}
 if([IO.File]::ReadAllText((Join-Path $repo 'README.md')) -cne $phase.git.readme){throw 'Actual post-exit README changed'}
 $settings=(Get-Content -Raw -LiteralPath (Join-Path $fixtureProfile 'settings.json')|ConvertFrom-Json).settings
 if(@($settings.recentRepos).Count -ne 1 -or $settings.recentRepos[0].path.Replace('/','\') -ine $repo -or $settings.closeToTray -ne $false){throw 'Exact post-exit persisted registration changed'}
 return @{head=$heads;tree=$tree;branch=$branch;clean=$true;noRemote=$true;readmeUnchanged=$true;durableExactRegistration=$true}
}
function Wait-OwnedWebViewRetired {
 if($env:WEBVIEW2_USER_DATA_FOLDER -ine $web){throw 'Foreign private WebView profile'}
 $lock=Join-Path $web 'EBWebView/lockfile';$deadline=[DateTime]::UtcNow.AddSeconds(40)
 do {
  $all=@(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -Property ProcessId,CommandLine)
  if(@($all|Where-Object {!$_.CommandLine}).Count){throw 'Unknown WebView2 process command line; retirement not proved'}
  $owned=@($all|Where-Object {$_.CommandLine.IndexOf($web,[StringComparison]::OrdinalIgnoreCase) -ge 0})
  $locked=$false
  if(Test-Path -LiteralPath $lock){try{$h=[IO.File]::Open($lock,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None);$h.Dispose()}catch [IO.IOException]{$locked=$true}}
  if(!$owned.Count -and !$locked){return}
  Start-Sleep -Milliseconds 300
 }while([DateTime]::UtcNow -lt $deadline)
 throw 'Exact private WebView2 runtime did not retire'
}
function Normal-Close($label) {
 $p=$script:app;$g=$script:appGeneration;Held $p $g
 $phase=Get-Content -Raw -LiteralPath (Join-Path $out "$label.json") | ConvertFrom-Json
 if($phase.pid -ne $p.Id -or $phase.generation -cne $g -or $phase.closeToTray -ne $false -or !$phase.registration){throw 'Missing exact native journey readback'}
 $window=Exact-MainSurface $p 'normal-close'
 $runtime=Get-Content -Raw -LiteralPath (Join-Path $out "runtime-$label.json")|ConvertFrom-Json
 if($runtime.window -ne $window){throw 'Native close window changed'}
 Held $p $g
 $again=Exact-MainSurface $p 'normal-close-repeat'
 if($again -ne $window){throw 'Native close witness changed'}
 if(!$p.CloseMainWindow() -or !$p.WaitForExit(30000) -or $p.ExitCode -ne 0){throw 'Actual app did not quit normally'}
 if([GEAppLifecycleWindows]::IsWindow([IntPtr]$window)){throw 'Exact native window did not retire'}
 Assert-NoOwned
 Wait-OwnedWebViewRetired
 $git=Assert-ExitGit $phase
 Write-Receipt "exit-$label.json" @{actualPostExitGit=$git;pid=$p.Id;generation=$g;window=$window;normalRequest='CloseMainWindow';exitCode=0;forcedTermination=$false;exactWindowAbsent=$true;ownedInstanceAbsent=$true;noListener=$true;privateWebViewRetired=$true}
 $script:retired++;$script:app=$null
}
function Stop-HeldFailure($p,$generation){
 if($null -eq $p -or $p.HasExited){return}
 Held $p $generation
 # Terminate only the held, same-image, same-start process after failure; never pass.
 $p.Kill();if(!$p.WaitForExit(10000)){throw 'Owned failed process did not retire'}
}
try {
 $dpi=[GEAppLifecycleWindows]::SetThreadDpiAwarenessContext([IntPtr](-4))
 if($dpi -eq [IntPtr]::Zero){throw 'Cannot establish exact thread-only physical pixel census'}
 $owner=Enter-HostedDiagnosticOwner
 New-HostedDiagnosticPrivateRoot $root $owner
 New-Item -ItemType Directory -Path $fixtureProfile,$fixtureHome,(Join-Path $root 'gh-config'),(Join-Path $root 'glab-config')|Out-Null
 $env:GH_CONFIG_DIR=Join-Path $root 'gh-config';$env:GLAB_CONFIG_DIR=Join-Path $root 'glab-config'
 foreach($n in @('GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITLAB_TOKEN','GLAB_TOKEN','GITLAB_ACCESS_TOKEN','GLAB_ACCESS_TOKEN','GITHUB_PAT','GH_HOST','GH_REPO','GH_DEBUG','GITLAB_HOST','GL_HOST','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_CONFIG','GIT_CONFIG_PARAMETERS','GIT_CONFIG_COUNT','GIT_CONFIG_SYSTEM')){Remove-Item -LiteralPath ('Env:'+$n) -ErrorAction SilentlyContinue}
 $env:GIT_CONFIG_NOSYSTEM='1';$env:GIT_ALLOW_PROTOCOL='file';$env:GIT_CONFIG_GLOBAL=Join-Path $root 'gitconfig'
 [IO.File]::WriteAllText($env:GIT_CONFIG_GLOBAL,"[user]`nname=GitEverything Test`nemail=test@example.invalid`n[commit]`ngpgsign=false`n[core]`nautocrlf=false`n[init]`ndefaultBranch=main`n",[Text.UTF8Encoding]::new($false))
 $env:GIT_TERMINAL_PROMPT='0';$env:GCM_INTERACTIVE='never';$env:GH_PROMPT_DISABLED='1';$env:GH_NO_UPDATE_NOTIFIER='1';$env:GH_NO_EXTENSION_UPDATE_NOTIFIER='1';$env:GLAB_CHECK_UPDATE='false'
 $env:HTTP_PROXY='http://127.0.0.1:1';$env:HTTPS_PROXY=$env:HTTP_PROXY;$env:ALL_PROXY=$env:HTTP_PROXY;$env:NO_PROXY='127.0.0.1,localhost'
 python -B scripts/e2e-native-windows-app-restart-scope.py stage (Join-Path $env:RUNNER_TEMP 'ge-frozen-desktop-input-windows') $root $out
 if($LASTEXITCODE -ne 0){throw 'Immutable original artifact stage failed'}
 $config=Get-Content -Raw -LiteralPath (Join-Path $out 'test-config.json')|ConvertFrom-Json
 if($config.identifier -cne 'io.github.flowforever.giteverything.e2e'){throw 'Exact original instrumented helper identifier differs'}
 if(@(Get-ChildItem -LiteralPath $fixtureProfile -Force).Count -ne 0 -or @(Get-ChildItem -LiteralPath $fixtureHome -Force).Count -ne 0 -or (Test-Path -LiteralPath $web)){throw 'Fresh launch was seeded'}
 Start-Fixture first
 node scripts/e2e-native-windows-app-restart.mjs first
 if($LASTEXITCODE -ne 0){throw 'Fresh native Welcome/Create/registration/close settings failed'}
 $primary=$script:app;$primaryGeneration=$script:appGeneration;Held $primary $primaryGeneration
 $duplicate=Start-Process -FilePath $bin -PassThru -RedirectStandardOutput (Join-Path $out 'app-duplicate-out.log') -RedirectStandardError (Join-Path $out 'app-duplicate-err.log')
 # Start-Process returns a held child handle, even for a fast normal exit; no substitute PID.
 $null=$duplicate.Handle; $duplicateGeneration=$duplicate.StartTime.ToUniversalTime().Ticks.ToString()
 if($duplicate.Id -eq $primary.Id){throw 'Duplicate process identity not distinct'}
 $deadline=[DateTime]::UtcNow.AddSeconds(25);$observations=0
 $initial=Get-Content -Raw -LiteralPath (Join-Path $out 'runtime-first.json')|ConvertFrom-Json
 do {
  Held $primary $primaryGeneration
  $frame=Exact-MainSurface $primary 'duplicate-primary'
  if($frame -ne $initial.window -or @(Owned-Surface ([uint32]$duplicate.Id) 'duplicate-child').Count -ne 0 -or @((List-Owned)|Where-Object {$_ -notin @($primary.Id,$duplicate.Id)}).Count -ne 0){throw 'Additional/foreign native instance window during duplicate'}
  $observations++;$duplicate.Refresh();if($duplicate.HasExited){break}
  Start-Sleep -Milliseconds 50
 }while([DateTime]::UtcNow -lt $deadline)
 if(!$duplicate.HasExited -or $duplicate.ExitCode -ne 0 -or (Get-Process -Id $duplicate.Id -ErrorAction SilentlyContinue)){throw 'Exact duplicate did not exit normally'}
 Held $primary $primaryGeneration
 $owned=@(List-Owned);$l=@(Get-NetTCPConnection -LocalPort 4444 -State Listen -ErrorAction SilentlyContinue);$w=Exact-MainSurface $primary 'duplicate-retired'
 $before=Get-Content -Raw -LiteralPath (Join-Path $out 'runtime-first.json')|ConvertFrom-Json
 if($owned.Count -ne 1 -or $owned[0] -ne $primary.Id -or $l.Count -ne 1 -or $l[0].OwningProcess -ne $primary.Id -or $l[0].LocalAddress -cne '127.0.0.1' -or $w -ne $before.window -or @(Owned-Surface ([uint32]$duplicate.Id) 'duplicate-retired-child').Count -ne 0){throw 'Duplicate displaced primary or opened another owned surface'}
 Write-Receipt 'duplicate.json' @{primary=$primary.Id;primaryGeneration=$primaryGeneration;child=$duplicate.Id;childGeneration=$duplicateGeneration;exit=0;onlyPrimary=$true;window=$w;listener='127.0.0.1:4444';observations=$observations}
 $duplicate=$null
 node scripts/e2e-native-windows-app-restart.mjs duplicate
 if($LASTEXITCODE -ne 0){throw 'Actual primary UI/registration after duplicate changed'}
 Normal-Close first
 if(!(Test-Path -LiteralPath (Join-Path $fixtureProfile 'settings.json')) -or !(Test-Path -LiteralPath (Join-Path $fixtureHome 'FreshLifecycleRepo\.git'))){throw 'Durable native registration/repo missing'}
 Start-Fixture restored
 node scripts/e2e-native-windows-app-restart.mjs restored
 if($LASTEXITCODE -ne 0){throw 'Exact restart and repository reopening failed'}
 Normal-Close restored
 $passed=$true
} finally {
 try {
  if($null -ne $duplicate -and !$duplicate.HasExited){Stop-HeldFailure $duplicate $duplicateGeneration}
  if($null -ne $app -and !$app.HasExited){Stop-HeldFailure $app $appGeneration}
  Assert-NoOwned
  Wait-OwnedWebViewRetired
  if(Test-Path -LiteralPath $root){
   if((Get-Item -LiteralPath $root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unsafe fixture cleanup root'}
   $until=[DateTime]::UtcNow.AddSeconds(30)
   do{try{Remove-Item -LiteralPath $root -Force -Recurse -ErrorAction Stop;break}catch{if([DateTime]::UtcNow -ge $until){throw};Start-Sleep -Milliseconds 500}}while(Test-Path -LiteralPath $root)
  }
  if(Test-Path -LiteralPath $root){throw 'Exact fixture cleanup incomplete'}
 }finally{
  try{if($null -ne $owner){Restore-HostedDiagnosticOwner $owner}}finally{if($dpi -ne [IntPtr]::Zero -and [GEAppLifecycleWindows]::SetThreadDpiAwarenessContext($dpi) -eq [IntPtr]::Zero){throw 'Original thread DPI context not restored'}}
 }
 Write-Receipt 'restart-cleanup.json' @{removedExactFixture=$true;cleanNormalExits=$script:retired;passed=$passed;ownedInstanceAbsent=$true;tokenOwnerRestored=($null -ne $owner)}
}
if(!$passed -or $script:retired -ne 2){throw 'Incomplete actual lifecycle'}
