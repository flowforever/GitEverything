# Fresh actual Windows native profile/picker/restart + Auto Scan: no repeated
# core Git mutation or historical binary compile. Run only after authenticated
# frozen desktop producer fetch (new exact current test source binding).
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-native-functional-frozen' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or $env:GE_WIN_NATIVE_BUILD_ONCE -cne 'true' -or $env:GE_FROZEN_DESKTOP_SCENARIO -cne 'desktop-repo-ingress' -or !$env:RUNNER_TEMP -or !$env:GE_E2E_OUTPUT_DIR) { throw 'Exact hosted frozen ingress scope only' }
if ($env:GH_TOKEN -or $env:GITHUB_TOKEN) { throw 'No API token at runtime' }
$env:GE_NATIVE_DIR=Join-Path $env:RUNNER_TEMP ('ge-native-e2e-'+[Guid]::NewGuid().ToString('n'))
$env:GE_NATIVE_REPO=Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'
$env:GE_NATIVE_BIN=Join-Path $env:GE_NATIVE_DIR 'gitdesktop.exe'
$env:GE_NATIVE_PROFILE=Join-Path $env:GE_NATIVE_DIR 'profile'
$root=$env:GE_NATIVE_DIR
$app=$null
function Owned-Process {
  @(Get-Process -Name gitdesktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -ieq $env:GE_NATIVE_BIN })
}
function Fixture-Listeners {
  @(Get-NetTCPConnection -LocalPort 4444 -State Listen -ErrorAction SilentlyContinue)
}
function Git-Fixture([string[]]$Arguments) {
  & git -C $env:GE_NATIVE_REPO @Arguments
  if ($LASTEXITCODE -ne 0) {throw 'Git fixture seed failed'}
}
function Launch([string]$Phase) {
  if ($Phase -cnotin @('before','after') -or @(Owned-Process).Count -ne 0 -or @(Fixture-Listeners).Count -ne 0) {throw 'Preexisting app process/listener'}
  $script:app=Start-Process -FilePath $env:GE_NATIVE_BIN -PassThru -RedirectStandardOutput (Join-Path $env:GE_E2E_OUTPUT_DIR "app-$Phase-out.log") -RedirectStandardError (Join-Path $env:GE_E2E_OUTPUT_DIR "app-$Phase-err.log")
  $deadline=(Get-Date).AddSeconds(50)
  do {
    if ($app.HasExited) { throw 'Actual fixture app exited before startup' }
    $listeners=@(Fixture-Listeners)
    if ($listeners.Count -gt 0) {break}
    Start-Sleep -Milliseconds 250
  } while ((Get-Date) -lt $deadline)
  $owned=@(Owned-Process)
  if ($listeners.Count -ne 1 -or $listeners[0].OwningProcess -ne $app.Id -or $listeners[0].LocalAddress -ne '127.0.0.1' -or $owned.Count -ne 1 -or $owned[0].Id -ne $app.Id) {throw 'Actual unique fixture process/loopback ownership mismatch'}
  $marker=@(Select-String -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR "app-$Phase-err.log") -Pattern '^GE_NATIVE_RUNTIME_PROFILE_APPLIED=')
  if ($marker.Count -ne 1 -or $marker[0].Line -cne ('GE_NATIVE_RUNTIME_PROFILE_APPLIED='+$env:GE_NATIVE_PROFILE)) {throw 'Runtime profile mismatch'}
  $hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $env:GE_NATIVE_BIN).Hash.ToLowerInvariant()
  $proof=Get-Content -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'frozen-desktop-provenance.json') -Raw | ConvertFrom-Json
  if ($proof.historicalBuild.binarySha256 -cne $hash) {throw 'Binary pin mismatch'}
  $env:GE_NATIVE_PID=[string]$app.Id
  @{pid=$app.Id;path=$env:GE_NATIVE_BIN;profile=$env:GE_NATIVE_PROFILE;sha256=$hash;listener='127.0.0.1:4444'} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR "runtime-identity-$Phase.json") -Encoding utf8NoBOM
}
function Close-OwnedWindow {
  $owned=@(Owned-Process)
  if ($null -eq $app -or $app.HasExited -or $owned.Count -ne 1 -or $owned[0].Id -ne $app.Id -or $owned[0].Path -ine $env:GE_NATIVE_BIN) {throw 'Not exact current app'}
  $app.Refresh()
  $handle=$app.MainWindowHandle
  if ($handle -eq [IntPtr]::Zero -or $app.MainWindowTitle -notlike '*GitEverything*') {throw 'No exact native app main window'}
  $pidBefore=$app.Id
  # Process.CloseMainWindow sends the native WM_CLOSE; never force-kill an app
  # and call that normal shutdown. Independently require actual successful exit.
  if (!$app.CloseMainWindow()) {throw 'Exact native window refused normal close'}
  if (!$app.WaitForExit(30000) -or $app.ExitCode -ne 0) {throw 'Native close did not exit normally'}
  if (@(Owned-Process).Count -ne 0 -or @(Fixture-Listeners).Count -ne 0) {throw 'Process/window/listener survived close'}
  @{pid=$pidBefore;hwnd=$handle.ToInt64();operation='native CloseMainWindow (WM_CLOSE)';graceful=$true;exitCode=$app.ExitCode;remainingProcessCount=0;remainingListenerCount=0} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'ingress-native-close.json') -Encoding utf8NoBOM
  $script:app=$null
}
try {
  New-Item -ItemType Directory -Path $env:GE_NATIVE_REPO,$env:GE_NATIVE_PROFILE -Force | Out-Null
  New-Item -ItemType Directory -Path $env:GE_E2E_OUTPUT_DIR -Force | Out-Null
  python scripts/e2e-native-frozen-desktop.py stage windows (Join-Path $env:RUNNER_TEMP 'ge-frozen-desktop-input-windows') $env:GE_NATIVE_DIR $env:GE_E2E_OUTPUT_DIR
  if ($LASTEXITCODE -ne 0) {throw 'Independent frozen producer stage failed'}
  $env:GIT_CONFIG_NOSYSTEM='1';$env:GIT_ALLOW_PROTOCOL='file'
  $env:GIT_CONFIG_GLOBAL=Join-Path $env:GE_NATIVE_DIR 'gitconfig'
  New-Item -ItemType File -Path $env:GIT_CONFIG_GLOBAL | Out-Null
  foreach ($name in @('GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITLAB_TOKEN','GLAB_TOKEN','GITLAB_ACCESS_TOKEN','GLAB_ACCESS_TOKEN','GITHUB_PAT','GH_HOST','GH_REPO','GH_DEBUG','GITLAB_HOST','GL_HOST','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_CONFIG','GIT_CONFIG_PARAMETERS','GIT_CONFIG_COUNT','GIT_CONFIG_SYSTEM')) {Remove-Item -LiteralPath ('Env:'+$name) -ErrorAction SilentlyContinue}
  $env:GH_CONFIG_DIR=Join-Path $root 'gh-config';$env:GLAB_CONFIG_DIR=Join-Path $root 'glab-config'
  New-Item -ItemType Directory -Path $env:GH_CONFIG_DIR,$env:GLAB_CONFIG_DIR | Out-Null
  $env:GIT_TERMINAL_PROMPT='0';$env:GCM_INTERACTIVE='never';$env:GH_PROMPT_DISABLED='1';$env:GH_NO_UPDATE_NOTIFIER='1';$env:GH_NO_EXTENSION_UPDATE_NOTIFIER='1';$env:GLAB_CHECK_UPDATE='false'
  $env:HTTP_PROXY='http://127.0.0.1:1';$env:HTTPS_PROXY=$env:HTTP_PROXY;$env:ALL_PROXY=$env:HTTP_PROXY;$env:NO_PROXY='127.0.0.1,localhost'
  $env:GD_SETTINGS_DIR=$env:GE_NATIVE_PROFILE
  $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $root 'webview2'
  $env:GE_FROZEN_DESKTOP_RUNTIME='1';$env:TAURI_WEBDRIVER_PORT='4444'
  Git-Fixture @('init','-b','main')
  Git-Fixture @('config','user.name','GitEverything Test')
  Git-Fixture @('config','user.email','test@example.invalid')
  Git-Fixture @('config','commit.gpgsign','false')
  Git-Fixture @('config','core.autocrlf','false')
  [IO.File]::WriteAllText((Join-Path $env:GE_NATIVE_REPO 'e2e-file.txt'),"base`n",[Text.UTF8Encoding]::new($false))
  Git-Fixture @('add','e2e-file.txt')
  Git-Fixture @('commit','-m','fixture baseline')
  [IO.File]::AppendAllText((Join-Path $env:GE_NATIVE_REPO 'e2e-file.txt'),"changed`n",[Text.UTF8Encoding]::new($false))
  if (Test-Path -LiteralPath (Join-Path $env:GE_NATIVE_PROFILE 'settings.json')) {throw 'Not fresh profile'}
  Launch before
  node scripts/e2e-native-desktop-repo-ingress.mjs before
  if ($LASTEXITCODE -ne 0) {throw 'Actual fresh user picker/close preference failed'}
  Close-OwnedWindow
  Launch after
  node scripts/e2e-native-desktop-repo-ingress.mjs after
  if ($LASTEXITCODE -ne 0) {throw 'Actual restart/Auto Scan failed'}
} finally {
  # Failure cleanup of only the independently matched fixture application.
  if ($null -ne $app -and !$app.HasExited) {
    if ((Get-Process -Id $app.Id).Path -ine $env:GE_NATIVE_BIN) {throw 'Refusing foreign process cleanup'}
    Stop-Process -Id $app.Id -Force; $app.WaitForExit(10000) | Out-Null
    if (!$app.HasExited) {throw 'Owned fixture process cleanup failed'}
  }
  if (@(Owned-Process).Count -ne 0) {throw 'Unexpected owned process remains'}
  $deadline=(Get-Date).AddSeconds(30)
  while (Test-Path -LiteralPath $root) {
    try { Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction Stop }
    catch {if ((Get-Date) -ge $deadline) {throw};Start-Sleep -Milliseconds 500}
  }
}
