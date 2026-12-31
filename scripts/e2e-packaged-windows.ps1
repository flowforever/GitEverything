# Real pinned NSIS installer upgrade/uninstall on a GitHub-hosted, disposable
# Windows runner only. Never use a developer's machine or a preexisting profile.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows only' }
$inputDir=[IO.Path]::GetFullPath($env:GE_PACKAGED_DIR)
$out=[IO.Path]::GetFullPath($env:GE_E2E_OUTPUT_DIR)
$runner=[IO.Path]::GetFullPath($env:RUNNER_TEMP)
if (!$inputDir.StartsWith($runner+'\',[StringComparison]::OrdinalIgnoreCase) -or !$out.StartsWith($runner+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Not fixture directories' }
$root=Join-Path $runner ('ge-packaged-'+[Guid]::NewGuid().ToString('n'))
if ($root.Contains(' ')) { throw 'NSIS fixture must have no spaces for final /D argument' }
$install=Join-Path $root 'installed'
$binary=Join-Path $install 'gitdesktop-flowforever.exe'
$uninstaller=Join-Path $install 'uninstall.exe'
$repo=Join-Path $root 'FixtureRepo'
$rollback=Join-Path $root 'rollback-old'
$pair=python (Join-Path $PSScriptRoot 'e2e-packaged-pair.py') $inputDir windows
if ($LASTEXITCODE -ne 0) { throw 'Verified package pair failed' }
$env:GE_PACKAGE_PAIR=$pair
$env:GE_PACKAGED_PAIR_ROOT=$inputDir
$packagePair=$pair | ConvertFrom-Json
$profileHelper=Join-Path $PSScriptRoot 'e2e-packaged-profile.py'
$perfHelper=Join-Path $PSScriptRoot 'e2e-packaged-performance.py'
$profile=Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'io.github.flowforever.gitdesktop'
$verbs=@('Registry::HKEY_CURRENT_USER\Software\Classes\Directory\shell\GitEverything.OpenFolder','Registry::HKEY_LOCAL_MACHINE\Software\Classes\Directory\shell\GitEverything.OpenFolder')
# Do not overwrite an existing profile, registry registration or installed app.
if ((Test-Path -LiteralPath $profile) -or (Test-Path -LiteralPath $install) -or @($verbs | Where-Object { Test-Path -LiteralPath $_ }).Count -ne 0 -or (Get-Process -Name gitdesktop-flowforever -ErrorAction SilentlyContinue)) { throw 'Nonempty runner profile/installation' }
$env:GD_SETTINGS_DIR=$profile
$env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $root 'webview2'
$env:GIT_CONFIG_NOSYSTEM='1'
$env:GIT_ALLOW_PROTOCOL='file'
$env:GIT_CONFIG_GLOBAL=Join-Path $root 'gitconfig'
$asset='GitDesktop-Flowforever-windows-x86_64.exe'
$checks=@()
$app=$null
$ownsProfile=$false
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
function Capture([string]$Name) {
  $bounds = [Windows.Forms.SystemInformation]::VirtualScreen
  $bitmap = New-Object Drawing.Bitmap $bounds.Width,$bounds.Height
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.CopyFromScreen($bounds.X,$bounds.Y,0,0,$bitmap.Size)
    $bitmap.Save((Join-Path $out $Name),[Drawing.Imaging.ImageFormat]::Png)
  } finally { $graphics.Dispose(); $bitmap.Dispose() }
}
function Run-Installer([string]$Path,[string[]]$Arguments) {
  $proc=Start-Process -FilePath $Path -ArgumentList $Arguments -PassThru
  if (!$proc.WaitForExit(180000)) {
    Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    throw 'Fixture installer timed out'
  }
  if ($proc.ExitCode -ne 0) { throw "Fixture installer exited $($proc.ExitCode)" }
}
function Verify-Verb {
  $present=@($verbs | Where-Object { Test-Path -LiteralPath $_ })
  if ($present.Count -ne 1) { throw 'Expected one actual shell verb registry entry' }
  $folder=Get-Item -LiteralPath $present[0]
  $command=Get-Item -LiteralPath (Join-Path $present[0] 'command')
  if ($folder.GetValue('MUIVerb') -cne 'Open in GitEverything') { throw 'Wrong native verb label' }
  $expected='"'+$binary+'" --open-folder "%1\."'
  if ($command.GetValue('') -ine $expected) { throw 'Wrong installed executable or quoted folder target in native verb' }
}
function Verify-Profile {
  $settings=(Get-Content -Raw (Join-Path $profile 'settings.json') | ConvertFrom-Json).settings
  if ($settings.analyticsEnabled -ne $false -or @($settings.recentRepos | Where-Object { $_.path -ieq $repo -and $_.name -eq 'FixtureRepo' }).Count -ne 1) { throw 'Synthetic repo/analytics preference not retained' }
}
try {
  New-Item -ItemType Directory -Path $root,$repo,$profile | Out-Null
  $ownsProfile=$true
  New-Item -ItemType File -Path $env:GIT_CONFIG_GLOBAL | Out-Null
  git -C $repo init -b main
  if ($LASTEXITCODE -ne 0) { throw 'Git init failed' }
  git -C $repo -c 'user.name=GitEverything Test' -c 'user.email=test@example.invalid' -c commit.gpgsign=false commit --allow-empty -m 'fixture baseline'
  if ($LASTEXITCODE -ne 0) { throw 'Fixture commit failed' }
  # Old app must actually accept and persist its real native shell Open Folder
  # path. Do not prepopulate recentRepos in the Windows fixture.
  @{settings=@{recentRepos=@();analyticsEnabled=$false;recordReplay=$false;seenAnalyticsNotice=$true;autoCheckUpdates=$false;autoFetch=$false;closeToTray=$false;theme='light';uiLanguage='en'}} | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $profile 'settings.json') -Encoding utf8NoBOM
  python $profileHelper seed $root $profile $repo $out
  if ($LASTEXITCODE -ne 0) { throw 'Synthetic profile seed failed' }
  foreach ($phase in @('old','upgrade','rollback')) {
    $version=if ($phase -eq 'upgrade') { $packagePair.candidateVersion } else { $packagePair.oldVersion }
    $label=if ($phase -eq 'rollback') { 'rollback-'+$packagePair.oldVersion } else { $version }
    $appBinary=$binary
    if ($phase -eq 'rollback') {
      $appBinary=Join-Path $rollback 'gitdesktop-flowforever.exe'
      if (!(Test-Path -LiteralPath $appBinary)) { throw 'Verified old rollback binary absent' }
    } else {
    $installer=Join-Path (Join-Path $inputDir $version) $asset
    if (!(Test-Path -LiteralPath $installer)) { throw 'Verified package missing' }
    Run-Installer $installer @('/S',('/D='+$install))
    if (!(Test-Path -LiteralPath $binary) -or !(Test-Path -LiteralPath $uninstaller)) { throw 'Real installed binary/uninstaller absent' }
    }
    $vi=(Get-Item -LiteralPath $appBinary).VersionInfo
    if ($vi.ProductVersion -notmatch ('^'+[regex]::Escape($version)+'(?:\.0)?$') -and $vi.FileVersion -notmatch ('^'+[regex]::Escape($version)+'(?:\.0)?$')) { throw "Installed binary version differs: $($vi.ProductVersion) / $($vi.FileVersion)" }
    Verify-Verb
    $launchStamp=python $perfHelper stamp
    if ($LASTEXITCODE -ne 0 -or $launchStamp -notmatch '^\d+$') { throw 'Launch timestamp failed' }
    if ($phase -eq 'old') { $app=Start-Process -FilePath $appBinary -ArgumentList @('--open-folder',$repo) -PassThru }
    else { $app=Start-Process -FilePath $appBinary -PassThru }
    $deadline=(Get-Date).AddSeconds(45)
    do {
      $app.Refresh()
      if ($app.HasExited) { throw "Installed app exited: $($app.ExitCode)" }
      if ($app.MainWindowHandle -ne 0 -and $app.MainWindowTitle -match '(^GitEverything$|^FixtureRepo.*GitEverything$)') { break }
      Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
    if ($app.MainWindowHandle -eq 0 -or $app.MainWindowTitle -notmatch '(^GitEverything$|^FixtureRepo.*GitEverything$)') { throw 'No actual installed app window' }
    $visibleStamp=Join-Path $out "window-identity-$label.json"
    python $perfHelper visible $app.Id $visibleStamp
    if ($LASTEXITCODE -ne 0) { throw 'Visible process identity failed' }
    Start-Sleep -Seconds 15
    $app.Refresh()
    if ($app.HasExited -or $app.MainWindowHandle -eq 0) { throw 'Installed app not alive' }
    # Real WebView2 process descendant of the verified binary, not generic
    # browser processes on the runner.
    $all=@(Get-CimInstance Win32_Process)
    $owners=@([uint32]$app.Id)
    for ($i=0;$i -lt 10;$i++) { $new=@($all | Where-Object { $_.ParentProcessId -in $owners -and $_.ProcessId -notin $owners } | ForEach-Object { [uint32]$_.ProcessId }); if (!$new.Count) { break }; $owners += $new }
    if (@($all | Where-Object { $_.ProcessId -in $owners -and $_.Name -ieq 'msedgewebview2.exe' }).Count -eq 0) { throw 'No installed app WebView2 child' }
    python $perfHelper measure $app.Id $launchStamp $visibleStamp $phase $version (Join-Path $out "package-performance-$label.json")
    if ($LASTEXITCODE -ne 0) { throw 'Package native performance observation failed' }
    Verify-Profile
    Capture "installed-$label.png"
    if (!$app.CloseMainWindow() -or !$app.WaitForExit(20000)) { throw 'Installed app did not close normally' }
    $app=$null
    Verify-Profile
    if ($phase -eq 'old') {
      python $profileHelper mark-old $root $profile $repo $out
      if ($LASTEXITCODE -ne 0) { throw 'Synthetic old profile decoration failed' }
      Copy-Item -LiteralPath $install -Destination $rollback -Recurse
      if ((Get-FileHash -LiteralPath (Join-Path $rollback 'gitdesktop-flowforever.exe') -Algorithm SHA256).Hash -cne (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash) { throw 'Copied old binary differs' }
    }
    python $profileHelper verify $root $profile $repo $out $phase
    if ($LASTEXITCODE -ne 0) { throw 'Synthetic profile preservation failed' }
    if ($phase -eq 'rollback') {
      $checks += @{id='GE-NAT-006';name='actual copied old installed binary starts after upgrade; synthetic Watch Review Session preferences retained on disk';result='passed'}
    } else {
      $checks += @{id='GE-NAT-004';name="actual NSIS installed $version and visible WebView2 startup/exit";result='passed';details=@{version=$version;binaryVersion=$vi.ProductVersion;profileRetained=$true}}
    }
  }
  $checks += @{id='GE-NAT-006';name='actual old version records exact synthetic shell checkout; in-place upgrade retains profile';result='passed'}
  Run-Installer $uninstaller @('/S')
  # NSIS can launch its real uninstaller subprocess from a temporary copy
  # and return from the bootstrap before the child removes the installed
  # assets. Require both exact executable and registry verb to disappear
  # within a bounded period; never delete them to manufacture a pass.
  $deadline=(Get-Date).AddSeconds(60)
  do {
    $binaryRemains=Test-Path -LiteralPath $binary
    $remainingVerbs=@($verbs | Where-Object { Test-Path -LiteralPath $_ })
    if (!$binaryRemains -and $remainingVerbs.Count -eq 0) { break }
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  @{binaryRemains=(Test-Path -LiteralPath $binary);remainingVerbs=@($verbs | Where-Object { Test-Path -LiteralPath $_ });checkedAt=(Get-Date).ToString('o')} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $out 'uninstall-state.json')
  if (Test-Path -LiteralPath $binary) { throw 'Fixture executable remains after bounded uninstall wait' }
  if (@($verbs | Where-Object { Test-Path -LiteralPath $_ }).Count -ne 0) { throw 'Fixture native shell verb remains after bounded uninstall wait' }
  $checks += @{id='GE-NAT-001';name='actual NSIS native shell verb and exact open-folder target, removed on uninstall';result='passed'}
  $report=@{schemaVersion=1;platform='windows';layer=$packagePair.layer;sourceSha=$env:GITHUB_SHA;githubRunId=$env:GITHUB_RUN_ID;scope='Actual NSIS install/in-place upgrade/uninstall, copied old binary rollback launch and registry/real window; synthetic profile only, no physical Explorer menu or updater install proof';outcome='subchecks-passed';checks=$checks}
  if ($packagePair.candidate -or $packagePair.publishedSmoke) { $report.packagePair=$packagePair }
  $report | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $out 'packaged-windows-evidence.json')
} catch {
  $failure=@{schemaVersion=1;platform='windows';layer=$packagePair.layer;sourceSha=$env:GITHUB_SHA;githubRunId=$env:GITHUB_RUN_ID;outcome='failed';error=$_.Exception.Message;checks=$checks}
  if ($packagePair.candidate -or $packagePair.publishedSmoke) { $failure.packagePair=$packagePair }
  $failure | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $out 'packaged-windows-evidence.json')
  Capture 'installed-failure.png'
  throw
} finally {
  if ($null -ne $app -and !$app.HasExited) { Stop-Process -Id $app.Id -Force -ErrorAction SilentlyContinue }
  if (Test-Path -LiteralPath $uninstaller) { try { Run-Installer $uninstaller @('/S') } catch { Write-Warning $_.Exception.Message } }
  if ($ownsProfile) { Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
