# One standard native Context Menu key, for the exact already-focused conflict
# row in the isolated Windows hosted fixture. No arbitrary input, no activation,
# no focus forcing, no system-level changes, no DOM event synthesis.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:GE_NATIVE_DESKTOP_GIT_SCENARIO -cne 'desktop-stash-complete') { throw 'Isolated hosted Windows stash case only' }
$root = [IO.Path]::GetFullPath($env:GE_NATIVE_DIR)
if ([IO.Path]::GetFullPath((Split-Path $root -Parent)) -ne [IO.Path]::GetFullPath($env:RUNNER_TEMP) -or (Split-Path $root -Leaf) -notmatch '^ge-native-e2e-[a-f0-9]{32}$') { throw 'Invalid isolated fixture root' }
$expectedRepo = [IO.Path]::GetFullPath((Join-Path $root 'home\FixtureCheckout'))
$expectedBin = [IO.Path]::GetFullPath((Join-Path $root 'gitdesktop.exe'))
if ([IO.Path]::GetFullPath($env:GE_NATIVE_REPO) -ne $expectedRepo -or !(Test-Path -LiteralPath (Join-Path $expectedRepo '.git')) -or [IO.Path]::GetFullPath($env:GE_NATIVE_BIN) -ne $expectedBin) { throw 'Invalid isolated checkout/executable' }
foreach($p in @($root,(Join-Path $root 'home'),$expectedRepo,(Join-Path $expectedRepo '.git'),$expectedBin)) {
  # Git for Windows creates a hidden .git directory. Read attributes including
  # hidden items; keep the literal exact path and fail closed on reparse points.
  if ((Get-Item -LiteralPath $p -Force -ErrorAction Stop).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected redirected fixture path' }
}
$fixturePid = 0
if (![int]::TryParse($env:GE_NATIVE_PID,[ref]$fixturePid) -or $fixturePid -le 0) { throw 'Missing exact fixture PID' }
$fixture = Get-Process -Id $fixturePid -ErrorAction Stop
if ([IO.Path]::GetFullPath($fixture.Path) -ne $expectedBin) { throw 'Fixture process executable differs' }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FixtureContextKeyWindows {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] private static extern void keybd_event(byte bVk, byte bScan, uint flags, UIntPtr extra);
    public static uint ProcessId(IntPtr hwnd) { uint pid; GetWindowThreadProcessId(hwnd,out pid); return pid; }
    public static bool ExactForeground(IntPtr hwnd,uint pid) {
        return hwnd!=IntPtr.Zero && GetForegroundWindow()==hwnd && IsWindow(hwnd) &&
            IsWindowVisible(hwnd)&&IsWindowEnabled(hwnd)&&ProcessId(hwnd)==pid;
    }
    public static void ContextKey(IntPtr hwnd,uint pid) {
        // VK_APPS (physical Windows menu key), with extended-key marker.
        // No Ctrl/Alt/Shift/Win chord and no pre-existing pressed Menu key.
        foreach (int key in new int[]{0x10,0x11,0x12,0x5B,0x5C,0x5D})
            if((GetAsyncKeyState(key)&0x8000)!=0) throw new InvalidOperationException("Unexpected held modifier/menu key");
        if(!ExactForeground(hwnd,pid)) throw new InvalidOperationException("Exact fixture foreground changed before key");
        keybd_event(0x5D,0,1,UIntPtr.Zero);
        keybd_event(0x5D,0,3,UIntPtr.Zero);
    }
}
'@
$fixture.Refresh()
$main = $fixture.MainWindowHandle
if (![FixtureContextKeyWindows]::ExactForeground($main,[uint32]$fixturePid)) { throw 'Exact fixture main window is not already foreground' }
# The caller has proved exact selected data-row in the focused WebView and
# installed passive trusted keydown/contextmenu observers. Never focus anything.
[FixtureContextKeyWindows]::ContextKey($main,[uint32]$fixturePid)
Write-Output ('Sent one native VK_APPS to exact foreground fixture PID=' + $fixturePid + ' HWND=' + $main)
