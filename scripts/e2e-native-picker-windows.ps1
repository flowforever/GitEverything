# Real UI Automation against only the uniquely named disposable GitEverything app.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI only' }
$expected = [IO.Path]::GetFullPath((Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'))
if ([IO.Path]::GetFullPath($env:GE_NATIVE_REPO) -ne $expected -or !(Test-Path (Join-Path $expected '.git'))) { throw 'Invalid isolated checkout' }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$Root = [System.Windows.Automation.AutomationElement]::RootElement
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
  $processes = @(Get-Process -Name gitdesktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:GE_NATIVE_BIN })
  if ($processes.Count -ne 1) { return $null }
  $wins = @($Root.FindAll($Tree::Children,[System.Windows.Automation.Condition]::TrueCondition) | Where-Object {
    $_.Current.ProcessId -eq $processes[0].Id -and $_.Current.Name -eq 'Open repository' -and !$_.Current.IsOffscreen -and $_.Current.IsEnabled
  })
  if ($wins.Count -eq 1) { return $wins[0] }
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
  $dialog = Wait-For { Get-Picker } 'visible fixture app folder picker'
  Capture 'native-picker-open.png'
  $entry = Wait-For { Get-Entry $dialog } 'visible folder location input'
  $entry.SetFocus()
  $value = $entry.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  $value.SetValue($expected)
  if ([IO.Path]::GetFullPath($value.Current.Value) -ne $expected) { throw 'Native folder location did not match fixture' }
  Capture 'native-picker-path.png'
  $button = Wait-For { Get-Accept $dialog } 'visible enabled folder accept button'
  $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
  [void](Wait-For { if ($null -eq (Get-Picker)) { return $true } } 'native picker closed after exact path')
  Write-Output 'Windows native folder picker accepted exact fixture path'
} catch {
  Capture 'native-picker-failure.png'
  $dialog = Get-Picker
  if ($null -ne $dialog) {
    $dialog.FindAll($Tree::Descendants,[System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object {
      if (!$_.Current.IsOffscreen) { Write-Output "$($_.Current.ControlType.ProgrammaticName) $($_.Current.AutomationId) $($_.Current.Name)" }
    }
  }
  throw
}
