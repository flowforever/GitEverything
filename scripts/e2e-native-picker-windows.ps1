# Real Windows native controls against only the exact disposable GitEverything app.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI only' }
$expected = [IO.Path]::GetFullPath((Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'))
if ([IO.Path]::GetFullPath($env:GE_NATIVE_REPO) -ne $expected -or !(Test-Path (Join-Path $expected '.git'))) { throw 'Invalid isolated checkout' }
$mode = $env:GE_NATIVE_PICKER_GAP_MODE
if (!$mode) { $mode = 'valid' }
if ($mode -cnotin @('valid','invalid','cancel')) { throw 'Unknown fixture picker mode' }
# Auto Scan uses the same actual Common Item Dialog, but a different exact
# product title and a fixed, separately seeded folder. Never accept a caller path.
$scanMode = $env:GE_NATIVE_SCAN_PICKER_MODE
$dialogTitle = 'Open repository'
if ($scanMode) {
  $ordinaryScan = $env:GE_FROZEN_DESKTOP_SCENARIO -ceq 'desktop-repo-ingress' -and $scanMode -cin @('cancel','select','rescan')
  $identityScan = $env:GE_FROZEN_DESKTOP_SCENARIO -ceq 'desktop-repo-menu' -and $scanMode -ceq 'identity'
  if ($env:GITHUB_REF -cne 'refs/heads/test/e2e-native-functional-frozen' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or (!($ordinaryScan) -and !($identityScan)) -or $env:GE_NATIVE_PICKER_GAP_MODE) { throw 'Invalid frozen Auto Scan picker scope' }
  $dialogTitle = 'Choose a folder to scan for Git repositories'
  $mode = if ($scanMode -ceq 'cancel') { 'cancel' } else { 'valid' }
}
$prefix = if ($env:GE_NATIVE_PICKER_GAP_MODE) { 'native-picker-' + $mode } else { 'native-picker' }
$chosen = $expected
if ($scanMode) {
  $prefix = 'native-scan-picker-' + $scanMode
  $chosen = [IO.Path]::GetFullPath((Join-Path $env:GE_NATIVE_DIR 'home\FixtureScanParent'))
  if ($identityScan) {
    $children = @('Alpha','Beta','Gamma','LinkedAlpha')
    $dirs = @($chosen)
    foreach ($name in @('Alpha','Beta','Gamma')) {
      $dirs += (Join-Path $chosen $name)
      $dirs += (Join-Path (Join-Path $chosen $name) 'CommonRepo')
      $dirs += (Join-Path (Join-Path (Join-Path $chosen $name) 'CommonRepo') '.git')
    }
    $linked = Join-Path $chosen 'LinkedAlpha'
    $dirs += $linked
    $gitFile = Get-Item -Force -LiteralPath (Join-Path $linked '.git')
    if ($gitFile.PSIsContainer -or ($gitFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Invalid linked identity fixture'}
  } else {
    $children = @('FixtureScanAlpha','FixtureScanLinked','FixtureScanBare.git','FixtureNotRepo')
    $dirs = @($chosen, (Join-Path $chosen 'FixtureScanAlpha'),(Join-Path $chosen 'FixtureScanAlpha\FixtureScanNested'),(Join-Path $chosen 'FixtureScanLinked'),(Join-Path $chosen 'FixtureScanBare.git'),(Join-Path $chosen 'FixtureNotRepo'))
  }
  foreach ($candidate in $dirs) {
    $item = if ($identityScan) { Get-Item -Force -LiteralPath $candidate } else { Get-Item -LiteralPath $candidate }
    if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid exact Auto Scan seed' }
  }
  $actualChildren = @(Get-ChildItem -LiteralPath $chosen -Force | ForEach-Object Name | Sort-Object)
  if (($actualChildren -join '|') -cne (($children | Sort-Object) -join '|') -or (Test-Path -LiteralPath (Join-Path $chosen '.git'))) { throw 'Unexpected Auto Scan root items' }
}
if ($mode -eq 'invalid') {
  $chosen = [IO.Path]::GetFullPath((Join-Path $env:GE_NATIVE_DIR 'home\FixtureNonRepository'))
  $entryInfo = Get-Item -LiteralPath $chosen
  if (!$entryInfo.PSIsContainer -or ($entryInfo.Attributes -band [IO.FileAttributes]::ReparsePoint) -or (Test-Path -LiteralPath (Join-Path $chosen '.git'))) { throw 'Not exact isolated invalid fixture' }
  $children = @(Get-ChildItem -LiteralPath $chosen -Force)
  if ($children.Count -ne 1 -or $children[0].Name -cne 'sentinel.txt' -or ($children[0].Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected invalid fixture contents' }
  if ([IO.File]::ReadAllText($children[0].FullName) -cne "protected non-repository fixture`n") { throw 'Invalid fixture sentinel changed' }
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
# A real Common Item Dialog was visible in run 51960635399 but was
# absent from the UIA desktop-root Children view. Discover native owned(HWND)
# windows first. The next actual run showed the folder edit (1152) and
# Select Folder (1) as generic UIA Panes, despite real Edit/Button HWNDs.
# Act on only those exact native child controls and verify the readback.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class FixturePickerWindows {
    public static string ExpectedTitle = "Open repository";
    private delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc proc, IntPtr param);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumProc proc, IntPtr param);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder title, int max);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsChild(IntPtr parent, IntPtr child);
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern IntPtr SendText(IntPtr hwnd,uint msg,UIntPtr wParam,string lParam,uint flags,uint timeout,out UIntPtr result);
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern IntPtr ReadText(IntPtr hwnd,uint msg,UIntPtr wParam,StringBuilder lParam,uint flags,uint timeout,out UIntPtr result);
    [DllImport("user32.dll", EntryPoint="PostMessageW", SetLastError=true)]
    private static extern bool PostMessage(IntPtr hwnd,uint msg,IntPtr wParam,IntPtr lParam);
    public static uint ProcessId(IntPtr hwnd) { uint pid; GetWindowThreadProcessId(hwnd,out pid); return pid; }
    public static bool IsExactChild(IntPtr dialog, IntPtr child, uint pid, int id, string className, string title) {
        return IsWindow(dialog) && IsWindow(child) && ProcessId(dialog)==pid && ProcessId(child)==pid &&
            IsChild(dialog,child) && IsWindowVisible(dialog) && IsWindowVisible(child) &&
            IsWindowEnabled(dialog) && IsWindowEnabled(child) &&
            ClassName(dialog)=="#32770" && Title(dialog)==ExpectedTitle &&
            GetDlgCtrlID(child)==id && ClassName(child)==className && (title==null || Title(child)==title);
    }
    public static IntPtr ExactChild(IntPtr dialog, uint pid, int id, string className, string title) {
        var matches = new List<IntPtr>();
        EnumChildWindows(dialog,(hwnd,param) => {
            if(IsExactChild(dialog,hwnd,pid,id,className,title)) matches.Add(hwnd);
            return true;
        },IntPtr.Zero);
        if(matches.Count>1) throw new InvalidOperationException("Ambiguous fixture child control");
        return matches.Count==1 ? matches[0] : IntPtr.Zero;
    }
    public static void SetFolderText(IntPtr dialog, IntPtr entry, uint pid, string value) {
        if(!IsExactChild(dialog,entry,pid,1152,"Edit",null)) throw new InvalidOperationException("Not the verified Folder edit");
        UIntPtr result;
        if(SendText(entry,0x000C,UIntPtr.Zero,value,2,5000,out result)==IntPtr.Zero || result==UIntPtr.Zero)
            throw new InvalidOperationException("Native WM_SETTEXT failed");
    }
    public static string ReadFolderText(IntPtr dialog, IntPtr entry, uint pid) {
        if(!IsExactChild(dialog,entry,pid,1152,"Edit",null)) throw new InvalidOperationException("Not the verified Folder edit");
        var b = new StringBuilder(32768); UIntPtr result;
        if(ReadText(entry,0x000D,new UIntPtr((uint)b.Capacity),b,2,5000,out result)==IntPtr.Zero)
            throw new InvalidOperationException("Native WM_GETTEXT failed");
        return b.ToString();
    }
    public static void AcceptFolder(IntPtr dialog, IntPtr button, uint pid) {
        if(!IsExactChild(dialog,button,pid,1,"Button","Select Folder"))
            throw new InvalidOperationException("Not the verified Select Folder button");
        // Asynchronous BM_CLICK creates the actual native button notification;
        // the dialog may destroy the button HWND during its normal response.
        if(!PostMessage(button,0x00F5,IntPtr.Zero,IntPtr.Zero)) throw new InvalidOperationException("Native button click failed");
    }
    public static void CancelFolder(IntPtr dialog, IntPtr button, uint pid) {
        if(!IsExactChild(dialog,button,pid,2,"Button","Cancel"))
            throw new InvalidOperationException("Not the verified Cancel button");
        if(!PostMessage(button,0x00F5,IntPtr.Zero,IntPtr.Zero)) throw new InvalidOperationException("Native Cancel click failed");
    }
    public static string Title(IntPtr hwnd) { var b = new StringBuilder(1024); GetWindowText(hwnd,b,b.Capacity); return b.ToString(); }
    public static string ClassName(IntPtr hwnd) { var b = new StringBuilder(256); GetClassName(hwnd,b,b.Capacity); return b.ToString(); }
    public static IntPtr[] VisibleOwnedWindows(uint pid) {
        var result = new HashSet<IntPtr>();
        EnumProc save=(hwnd, param) => {
            uint current; GetWindowThreadProcessId(hwnd,out current);
            if(current==pid && IsWindowVisible(hwnd)) result.Add(hwnd);
            return true;
        };
        EnumWindows((hwnd,param) => {
            uint current; GetWindowThreadProcessId(hwnd,out current);
            if(current==pid) { save(hwnd,param); EnumChildWindows(hwnd,save,IntPtr.Zero); }
            return true;
        },IntPtr.Zero);
        var list = new IntPtr[result.Count]; result.CopyTo(list); return list;
    }
}
'@
[FixturePickerWindows]::ExpectedTitle = $dialogTitle
$fixturePid = 0
if (![int]::TryParse($env:GE_NATIVE_PID,[ref]$fixturePid) -or $fixturePid -le 0) { throw 'Missing exact fixture PID' }
$fixtureProcess = Get-Process -Id $fixturePid -ErrorAction Stop
if ([IO.Path]::GetFullPath($fixtureProcess.Path) -ne [IO.Path]::GetFullPath($env:GE_NATIVE_BIN)) { throw 'Fixture process executable differs' }
$Tree = [System.Windows.Automation.TreeScope]
$AE = [System.Windows.Automation.AutomationElement]
function Wait-For([scriptblock]$Probe,[string]$Label,[int]$Seconds = 15) {
  $deadline = [DateTime]::UtcNow.AddSeconds($Seconds)
  do {
    $value = & $Probe
    if ($null -ne $value) { return $value }
    Start-Sleep -Milliseconds 200
  } while ([DateTime]::UtcNow -lt $deadline)
  throw "Timed out waiting for $Label"
}
function Get-Picker {
  $matches = @([FixturePickerWindows]::VisibleOwnedWindows([uint32]$fixturePid) | Where-Object {
    [FixturePickerWindows]::Title($_) -ceq $dialogTitle -and [FixturePickerWindows]::ClassName($_) -ceq '#32770' -and [FixturePickerWindows]::IsWindowEnabled($_)
  })
  if ($matches.Count -gt 1) { throw 'Multiple exact fixture native dialogs' }
  if ($matches.Count -ne 1) { return $null }
  try {
    $dialog = [System.Windows.Automation.AutomationElement]::FromHandle($matches[0])
    if ($dialog.Current.ProcessId -eq $fixturePid -and !$dialog.Current.IsOffscreen -and $dialog.Current.IsEnabled) {
      return [pscustomobject]@{Handle=$matches[0]; Element=$dialog}
    }
  } catch [System.Windows.Automation.ElementNotAvailableException] { return $null }
  return $null
}
function Capture([string]$Name) {
  $bounds = [Windows.Forms.SystemInformation]::VirtualScreen
  $bitmap = New-Object Drawing.Bitmap $bounds.Width,$bounds.Height
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.CopyFromScreen($bounds.X,$bounds.Y,0,0,$bitmap.Size)
    $bitmap.Save((Join-Path $env:GE_E2E_OUTPUT_DIR $Name),[Drawing.Imaging.ImageFormat]::Png)
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
}
function Get-ExactControl($Picker,[int]$Id,[string]$ClassName,[AllowNull()][string]$Title) {
  # PowerShell coerces a null string to empty, so let the Edit's title be
  # unconstrained; its real native ID/class/parent/PID are the identity.
  $nativeTitle = if ($ClassName -eq 'Edit') { $null } else { $Title }
  $h = [FixturePickerWindows]::ExactChild($Picker.Handle,[uint32]$fixturePid,$Id,$ClassName,$nativeTitle)
  if ($h -eq [IntPtr]::Zero) { return $null }
  return $h
}
try {
  $picker = Wait-For { Get-Picker } 'visible fixture app folder picker'
  $dialog = $picker.Element
  Write-Output ('Verified native dialog HWND ' + $picker.Handle + ' PID ' + $fixturePid)
  Capture ($prefix + '-open.png')
  if ($mode -eq 'cancel') {
    $cancel = Wait-For { Get-ExactControl $picker 2 'Button' 'Cancel' } 'verified native Cancel button'
    [FixturePickerWindows]::CancelFolder($picker.Handle,$cancel,[uint32]$fixturePid)
    [void](Wait-For { if (![FixturePickerWindows]::IsWindow($picker.Handle) -or ![FixturePickerWindows]::IsWindowVisible($picker.Handle)) { return $true } } 'native picker closed after Cancel')
    Write-Output 'Windows native folder picker cancelled exact fixture dialog'
    return
  }
  $entry = Wait-For { Get-ExactControl $picker 1152 'Edit' $null } 'verified native Folder edit'
  [FixturePickerWindows]::SetFolderText($picker.Handle,$entry,[uint32]$fixturePid,$chosen)
  $actual = [FixturePickerWindows]::ReadFolderText($picker.Handle,$entry,[uint32]$fixturePid)
  if ([IO.Path]::GetFullPath($actual) -ne $chosen) { throw 'Native folder location did not match fixture' }
  Write-Output ('Verified native Folder edit ID=1152 HWND=' + $entry)
  Capture ($prefix + '-path.png')
  $button = Wait-For { Get-ExactControl $picker 1 'Button' 'Select Folder' } 'verified native Select Folder button'
  # Verify one more time that the native control still contains exact checkout.
  if ([IO.Path]::GetFullPath([FixturePickerWindows]::ReadFolderText($picker.Handle,$entry,[uint32]$fixturePid)) -ne $chosen) { throw 'Fixture folder changed before accept' }
  Write-Output ('Verified native Select Folder ID=1 HWND=' + $button)
  [FixturePickerWindows]::AcceptFolder($picker.Handle,$button,[uint32]$fixturePid)
  [void](Wait-For { if (![FixturePickerWindows]::IsWindow($picker.Handle) -or ![FixturePickerWindows]::IsWindowVisible($picker.Handle)) { return $true } } 'native picker closed after exact path')
  Write-Output 'Windows native folder picker accepted exact fixture path'
  if ($scanMode) { Write-Output ('Auto Scan exact native dialog title ' + $dialogTitle + '; selected fixture ' + $chosen) }
} catch {
  Capture ($prefix + '-failure.png')
  [FixturePickerWindows]::VisibleOwnedWindows([uint32]$fixturePid) | ForEach-Object {
    Write-Output ('Fixture HWND ' + $_ + ' id=' + [FixturePickerWindows]::GetDlgCtrlID($_) + ' class=' + [FixturePickerWindows]::ClassName($_) + ' title=' + [FixturePickerWindows]::Title($_))
  }
  $picker = Get-Picker
  if ($null -ne $picker) {
    $picker.Element.FindAll($Tree::Descendants,[System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object {
      if (!$_.Current.IsOffscreen) { Write-Output "$($_.Current.ControlType.ProgrammaticName) $($_.Current.AutomationId) $($_.Current.Name)" }
    }
  }
  throw
}
