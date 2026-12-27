# Only one native Backspace, sent to the exact already-foreground CI fixture.
# No arbitrary key argument, window activation, focus forcing, or DOM writes.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI only' }
$expectedRepo = [IO.Path]::GetFullPath((Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'))
if ([IO.Path]::GetFullPath($env:GE_NATIVE_REPO) -ne $expectedRepo -or !(Test-Path (Join-Path $expectedRepo '.git'))) { throw 'Invalid isolated checkout' }
$fixturePid = 0
if (![int]::TryParse($env:GE_NATIVE_PID,[ref]$fixturePid) -or $fixturePid -le 0) { throw 'Missing exact fixture PID' }
$fixture = Get-Process -Id $fixturePid -ErrorAction Stop
if ([IO.Path]::GetFullPath($fixture.Path) -ne [IO.Path]::GetFullPath($env:GE_NATIVE_BIN)) { throw 'Fixture process executable differs' }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FixtureBackspaceWindows {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    public static uint ProcessId(IntPtr hwnd) {
        uint pid;
        GetWindowThreadProcessId(hwnd, out pid);
        return pid;
    }
}
'@
$fixture.Refresh()
$main = $fixture.MainWindowHandle
$foreground = [FixtureBackspaceWindows]::GetForegroundWindow()
if ($main -eq [IntPtr]::Zero -or $foreground -ne $main -or
    ![FixtureBackspaceWindows]::IsWindow($main) -or
    ![FixtureBackspaceWindows]::IsWindowVisible($main) -or
    ![FixtureBackspaceWindows]::IsWindowEnabled($main) -or
    [FixtureBackspaceWindows]::ProcessId($main) -ne [uint32]$fixturePid) {
  throw 'Exact fixture main window is not already foreground; refusing native key'
}
# The caller checks the unique visible, focused Worktree search and its full
# selection immediately before invoking this command. Do not re-focus it,
# because the embedded driver's separate element/value calls reset the caret.
if ([FixtureBackspaceWindows]::GetForegroundWindow() -ne $main -or [FixtureBackspaceWindows]::ProcessId($main) -ne [uint32]$fixturePid) { throw 'Foreground changed before native Backspace' }
[Windows.Forms.SendKeys]::SendWait('{BACKSPACE}')
Write-Output ('Sent one native Backspace to exact foreground fixture PID=' + $fixturePid + ' HWND=' + $main)
