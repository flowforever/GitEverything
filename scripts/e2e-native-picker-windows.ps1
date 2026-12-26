# Real UI Automation against only the uniquely named disposable GitEverything app.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI only' }
$expected = [IO.Path]::GetFullPath((Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'))
if ([IO.Path]::GetFullPath($env:GE_NATIVE_REPO) -ne $expected -or !(Test-Path (Join-Path $expected '.git'))) { throw 'Invalid isolated checkout' }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
# A real Common Item Dialog was visible in run 51960635399 but was
# absent from the UIA desktop-root Children view. Discover native owned(HWND)
# windows first; turn only the verified fixture dialog handle into UIA.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class FixturePickerWindows {
    private delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc proc, IntPtr param);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr parent, EnumProc proc, IntPtr param);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr hwnd, StringBuilder title, int max);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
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
    [FixturePickerWindows]::Title($_) -ceq 'Open repository' -and [FixturePickerWindows]::ClassName($_) -ceq '#32770' -and [FixturePickerWindows]::IsWindowEnabled($_)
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
function Get-Entry($Dialog) {
  $matches = @($Dialog.FindAll($Tree::Descendants,[System.Windows.Automation.Condition]::TrueCondition) | Where-Object {
    $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and
    ($_.Current.AutomationId -eq '1148' -or $_.Current.Name -in @('Folder:','Folder','File name:','File name'))
  })
  if ($matches.Count -eq 1) { return $matches[0] }
  return $null
}
function Get-Accept($Dialog) {
  $matches = @($Dialog.FindAll($Tree::Descendants,[System.Windows.Automation.Condition]::TrueCondition) | Where-Object {
    $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and $_.Current.Name -in @('Open','Select Folder','Select folder')
  })
  if ($matches.Count -eq 1) { return $matches[0] }
  return $null
}
try {
  $picker = Wait-For { Get-Picker } 'visible fixture app folder picker'
  $dialog = $picker.Element
  Write-Output ('Verified native dialog HWND ' + $picker.Handle + ' PID ' + $fixturePid)
  Capture 'native-picker-open.png'
  $entry = Wait-For { Get-Entry $dialog } 'visible folder location input'
  $entry.SetFocus()
  $value = $entry.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  $value.SetValue($expected)
  if ([IO.Path]::GetFullPath($value.Current.Value) -ne $expected) { throw 'Native folder location did not match fixture' }
  Capture 'native-picker-path.png'
  $button = Wait-For { Get-Accept $dialog } 'visible enabled folder accept button'
  $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  [void](Wait-For { if (![FixturePickerWindows]::IsWindow($picker.Handle) -or ![FixturePickerWindows]::IsWindowVisible($picker.Handle)) { return $true } } 'native picker closed after exact path')
  Write-Output 'Windows native folder picker accepted exact fixture path'
} catch {
  Capture 'native-picker-failure.png'
  [FixturePickerWindows]::VisibleOwnedWindows([uint32]$fixturePid) | ForEach-Object {
    Write-Output ('Fixture HWND ' + $_ + ' class=' + [FixturePickerWindows]::ClassName($_) + ' title=' + [FixturePickerWindows]::Title($_))
  }
  $picker = Get-Picker
  if ($null -ne $picker) {
    $picker.Element.FindAll($Tree::Descendants,[System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object {
      if (!$_.Current.IsOffscreen) { Write-Output "$($_.Current.ControlType.ProgrammaticName) $($_.Current.AutomationId) $($_.Current.Name)" }
    }
  }
  throw
}
