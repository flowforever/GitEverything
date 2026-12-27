# Hosted isolated native Worktrees or diagnostics only; fixed actual keys.
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows' -or $env:GE_NATIVE_DESKTOP_GIT_SCENARIO -cnotin @('desktop-global-worktrees','desktop-diagnostics','desktop-diagnostics-export')) {throw 'Hosted isolated Windows E2E only'}
$railDown=$args.Count -eq 1 -and $args[0] -ceq 'diagnostic-rail-down' -and $env:GE_NATIVE_DESKTOP_GIT_SCENARIO -cin @('desktop-diagnostics','desktop-diagnostics-export')
if ($args.Count -ne 0 -and !$railDown) {throw 'No arbitrary key argument'}
$fixtureRoot=[IO.Path]::GetFullPath($env:GE_NATIVE_DIR)
$runner=[IO.Path]::GetFullPath($env:RUNNER_TEMP)
if ([IO.Path]::GetDirectoryName($fixtureRoot) -ine $runner -or [IO.Path]::GetFileName($fixtureRoot) -cnotmatch '^ge-native-e2e-[a-f0-9]{32}$') {throw 'Invalid exact private fixture'}
$repo=[IO.Path]::GetFullPath((Join-Path $fixtureRoot 'home\FixtureCheckout'))
$bin=[IO.Path]::GetFullPath((Join-Path $fixtureRoot 'gitdesktop.exe'))
if ([IO.Path]::GetFullPath($env:GE_NATIVE_REPO) -ine $repo -or [IO.Path]::GetFullPath($env:GE_NATIVE_BIN) -ine $bin -or !(Test-Path -LiteralPath (Join-Path $repo '.git'))) {throw 'Invalid exact fixture checkout/executable'}
$fixturePid=0
if (![int]::TryParse($env:GE_NATIVE_PID,[ref]$fixturePid) -or $fixturePid -le 0) {throw 'Missing exact fixture PID'}
$fixture=Get-Process -Id $fixturePid -ErrorAction Stop
if ([IO.Path]::GetFullPath($fixture.Path) -ine $bin) {throw 'Unexpected fixture executable'}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FixtureSortWindows {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
 [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
 public static uint ProcessId(IntPtr h) {uint p;GetWindowThreadProcessId(h,out p);return p;}
}
'@
$fixture.Refresh();$main=$fixture.MainWindowHandle
function Verify-ExactForeground {
 if ($fixture.HasExited -or $main -eq [IntPtr]::Zero -or [FixtureSortWindows]::GetForegroundWindow() -ne $main -or ![FixtureSortWindows]::IsWindow($main) -or ![FixtureSortWindows]::IsWindowVisible($main) -or ![FixtureSortWindows]::IsWindowEnabled($main) -or [FixtureSortWindows]::ProcessId($main) -ne [uint32]$fixturePid -or (Get-Process -Id $fixturePid -ErrorAction Stop).Path -ine $bin) {throw 'Exact fixture main window not foreground; refusing native key'}
}
# JS caller proved exact focused enabled select, or current focused fixture
# before Settings shortcut. No activation or arbitrary keyboard input.
if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-global-worktrees') {
 Verify-ExactForeground
 [Windows.Forms.SendKeys]::SendWait('{DOWN}')
 Verify-ExactForeground
 [Windows.Forms.SendKeys]::SendWait('{ENTER}')
 $operation='fixed native oldest sort keys';$keys=@('Down','Enter')
} elseif ($railDown) {
 Verify-ExactForeground
 [Windows.Forms.SendKeys]::SendWait('{DOWN}')
 $operation='fixed native diagnostic rail ArrowDown';$keys=@('Down')
} else {
 Verify-ExactForeground
 [Windows.Forms.SendKeys]::SendWait('^,')
 $operation='fixed native settings shortcut';$keys=@('Ctrl+,')
}
@{pid=$fixturePid;hwnd=$main.ToInt64();operation=$operation;keys=$keys;focusForced=$false}|ConvertTo-Json -Compress
