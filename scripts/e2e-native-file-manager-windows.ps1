# Read-only ShellWindows observation for a single disposable repository.
# Never invokes Navigate, ShellExecute, launch, activate, close or send input.
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-native-functional-frozen' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:GE_FROZEN_DESKTOP_SCENARIO -cne 'desktop-repo-file-manager' -or $env:GE_FROZEN_DESKTOP_RUNTIME -cne '1' -or $env:GE_FILE_MANAGER_PHASE -cnotin @('before','after') -or $args.Count -ne 0) {throw 'Unexpected file manager observer scope'}
$root=[IO.Path]::GetFullPath($env:GE_NATIVE_DIR);$repo=[IO.Path]::GetFullPath($env:GE_NATIVE_REPO)
if ([IO.Path]::GetDirectoryName($root) -ine [IO.Path]::GetFullPath($env:RUNNER_TEMP) -or [IO.Path]::GetFileName($root) -cnotmatch '^ge-native-e2e-[a-f0-9]{32}$' -or $repo -ine (Join-Path $root 'home\FixtureCheckout')) {throw 'Wrong isolated checkout'}
foreach($p in @($root,(Join-Path $root 'home'),$repo,(Join-Path $repo '.git'))) {
 $i=Get-Item -Force -LiteralPath $p
 if (!$i.PSIsContainer -or ($i.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Unexpected fixture path type'}
}
$appPid=[uint32]$env:GE_NATIVE_PID
if ($appPid -eq 0 -or (Get-Process -Id $appPid).Path -ine (Join-Path $root 'gitdesktop.exe')) {throw 'Wrong application PID'}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class FixtureExplorerWindow {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h,StringBuilder c,int length);
}
'@
$explorerExe=Join-Path $env:WINDIR 'explorer.exe'
$foreground=[FixtureExplorerWindow]::GetForegroundWindow();[uint32]$foregroundPid=0
[void][FixtureExplorerWindow]::GetWindowThreadProcessId($foreground,[ref]$foregroundPid)
$foundWindows=@();$unknown=0;$observed=0
$shell=New-Object -ComObject Shell.Application
$windows=$shell.Windows()
if ($null -eq $windows -or $windows.Count -gt 128) {throw 'Unknown ShellWindows collection'}
for($index=0;$index -lt $windows.Count;$index++) {
 $w=$windows.Item($index)
 if ($null -eq $w) {$unknown++;continue}
 try {
  # Filter exact OS Explorer executable before access to document paths.
  if ([string]$w.FullName -ine $explorerExe) {continue}
  $observed++
  $target=[string]$w.Document.Folder.Self.Path
  if ([string]::IsNullOrWhiteSpace($target)) {$unknown++;continue}
  # Virtual folders are not the unique synthetic local fixture.
  if ($target -cnotmatch '^[A-Za-z]:[\\/]') {continue}
  if ([IO.Path]::GetFullPath($target) -ine $repo) {continue}
  $hwnd=[IntPtr][int64]$w.HWND;[uint32]$ownerPid=0
  [void][FixtureExplorerWindow]::GetWindowThreadProcessId($hwnd,[ref]$ownerPid)
  $class=[Text.StringBuilder]::new(256)
  [void][FixtureExplorerWindow]::GetClassName($hwnd,$class,256)
  $ownerExe=(Get-Process -Id $ownerPid).Path
  $foundWindows+=@{path=$target;hwnd=$hwnd.ToInt64().ToString();ownerPid=$ownerPid;ownerExe=$ownerExe;className=$class.ToString();visible=[FixtureExplorerWindow]::IsWindowVisible($hwnd);minimized=[FixtureExplorerWindow]::IsIconic($hwnd);foreground=($hwnd -eq $foreground -and $ownerPid -eq $foregroundPid);shellExe=$explorerExe}
 } catch {$unknown++}
}
# Record only exact fixture destination and no other Explorer window paths.
@{phase=$env:GE_FILE_MANAGER_PHASE;observer='ShellWindows.Document.Folder.Self.Path';appPid=$appPid;foregroundPid=$foregroundPid;foregroundHwnd=$foreground.ToInt64().ToString();shellObserved=$observed;unknown=$unknown;matches=@($foundWindows);noObserverNavigation=$true}|ConvertTo-Json -Depth 5 -Compress
