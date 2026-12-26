# Actual unsigned, non-bundled Tauri executable with isolated test-only WebDriver instrumentation.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI only' }
if (!$env:RUNNER_TEMP -or !$env:GE_E2E_OUTPUT_DIR) { throw 'Missing runner directories' }
$env:GE_NATIVE_DIR = Join-Path $env:RUNNER_TEMP ('ge-native-e2e-' + [Guid]::NewGuid().ToString('n'))
$env:GE_NATIVE_REPO = Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'
$env:GE_NATIVE_BIN = Join-Path $env:GE_NATIVE_DIR 'gitdesktop.exe'
New-Item -ItemType Directory -Force -Path $env:GE_E2E_OUTPUT_DIR,$env:GE_NATIVE_REPO,(Join-Path $env:GE_NATIVE_DIR 'roaming'),(Join-Path $env:GE_NATIVE_DIR 'local') | Out-Null
$app=$null
$startedAt=Get-Date
$overlay=Join-Path $env:GE_NATIVE_DIR "source"
$source=(Get-Location).Path
try {
  $config=Join-Path $env:GE_NATIVE_DIR 'test-config.json'
  '{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}' | Set-Content -LiteralPath $config -Encoding utf8NoBOM
  $env:VITE_GITDESKTOP_FORK_STABLE='1'
  # Chromium debugging arguments can be rejected on elevated CI runners.
  # Use the documented embedded WebDriver on a *separate* source overlay,
  # without changing runtime security settings, downgrading WebView2 or
  # adding a test server to the shipped app.
  git -c core.longpaths=true worktree add --detach $overlay $env:GITHUB_SHA
  if ($LASTEXITCODE -ne 0) { throw 'Create test-only worktree failed' }
  python scripts/e2e-prepare-embedded.py prepare $overlay $env:GE_E2E_OUTPUT_DIR
  if ($LASTEXITCODE -ne 0) { throw 'Prepare instrumented test source failed' }
  cargo fetch --manifest-path (Join-Path $overlay 'src-tauri/Cargo.toml')
  if ($LASTEXITCODE -ne 0) { throw 'Fetch test-only dependencies failed' }
  python scripts/e2e-prepare-embedded.py verify $overlay $env:GE_E2E_OUTPUT_DIR
  if ($LASTEXITCODE -ne 0) { throw 'Validate test-only locked dependencies failed' }
  Push-Location $overlay
  try {
    pnpm install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { throw 'Overlay dependency install failed' }
    pnpm tauri build --no-bundle --config $config
    if ($LASTEXITCODE -ne 0) { throw 'Instrumented Tauri build failed' }
    Copy-Item -LiteralPath 'src-tauri/target/release/gitdesktop.exe' -Destination $env:GE_NATIVE_BIN
  } finally { Pop-Location }
  python scripts/e2e-prepare-embedded.py verify $overlay $env:GE_E2E_OUTPUT_DIR
  if ($LASTEXITCODE -ne 0) { throw 'Post-build source and lock proof failed' }
  (Get-FileHash -Algorithm SHA256 -LiteralPath $env:GE_NATIVE_BIN).Hash | Set-Content (Join-Path $env:GE_E2E_OUTPUT_DIR 'test-binary-sha256.txt')
  $env:GIT_CONFIG_NOSYSTEM='1'
  $env:GIT_CONFIG_GLOBAL=Join-Path $env:GE_NATIVE_DIR 'gitconfig'
  New-Item -ItemType File -Path $env:GIT_CONFIG_GLOBAL | Out-Null
  git -C $env:GE_NATIVE_REPO init -b main
  if ($LASTEXITCODE -ne 0) { throw 'Git init failed' }
  git -C $env:GE_NATIVE_REPO config user.name 'GitEverything Test'
  git -C $env:GE_NATIVE_REPO config user.email 'test@example.invalid'
  git -C $env:GE_NATIVE_REPO config commit.gpgsign false
  git -C $env:GE_NATIVE_REPO config core.autocrlf false
  [IO.File]::WriteAllText((Join-Path $env:GE_NATIVE_REPO 'e2e-file.txt'),"base`n",[Text.UTF8Encoding]::new($false))
  git -C $env:GE_NATIVE_REPO add e2e-file.txt
  git -C $env:GE_NATIVE_REPO commit -m 'fixture baseline'
  if ($LASTEXITCODE -ne 0) { throw 'Git fixture commit failed' }
  [IO.File]::AppendAllText((Join-Path $env:GE_NATIVE_REPO 'e2e-file.txt'),"changed`n",[Text.UTF8Encoding]::new($false))
  $env:HOME=Join-Path $env:GE_NATIVE_DIR 'home'
  $env:USERPROFILE=$env:HOME
  $env:APPDATA=Join-Path $env:GE_NATIVE_DIR 'roaming'
  $env:LOCALAPPDATA=Join-Path $env:GE_NATIVE_DIR 'local'
  $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $env:GE_NATIVE_DIR 'webview2'
  $env:TAURI_WEBDRIVER_PORT='4444'
  $app=Start-Process -FilePath $env:GE_NATIVE_BIN -PassThru -RedirectStandardOutput (Join-Path $env:GE_E2E_OUTPUT_DIR 'app-out.log') -RedirectStandardError (Join-Path $env:GE_E2E_OUTPUT_DIR 'app-err.log')
  $deadline=(Get-Date).AddSeconds(40)
  do {
    if ($app.HasExited) { throw "Instrumented app exited before WebDriver startup: $($app.ExitCode)" }
    $listeners=@(Get-NetTCPConnection -LocalPort 4444 -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count -gt 0) { break }
    Start-Sleep -Milliseconds 300
  } while ((Get-Date) -lt $deadline)
  if ($listeners.Count -ne 1 -or $listeners[0].OwningProcess -ne $app.Id -or $listeners[0].LocalAddress -ne '127.0.0.1') {
    throw 'Embedded test server not listening exclusively on loopback in the fixture application'
  }
  node scripts/e2e-native-windows.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Actual Windows native smoke failed' }
} catch {
  # Do not infer WebView or product failure from a generic WebDriver error.
  # Keep only this disposable app's recent crash events for diagnosis.
  Get-WinEvent -FilterHashtable @{LogName='Application';StartTime=$startedAt} -ErrorAction SilentlyContinue |
    Where-Object { $_.Message -like "*$($env:GE_NATIVE_BIN)*" } |
    Select-Object -First 10 TimeCreated,Id,ProviderName,Message |
    Out-File (Join-Path $env:GE_E2E_OUTPUT_DIR 'fixture-app-events.log')
  throw
} finally {
  if ($null -ne $app -and !$app.HasExited) { Stop-Process -Id $app.Id -Force }
  if (Test-Path (Join-Path $overlay '.git')) {
    git -C $source worktree remove --force $overlay
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Could not remove isolated overlay worktree' }
  }
  Get-Process -Name gitdesktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:GE_NATIVE_BIN } | Stop-Process -Force
  Remove-Item -LiteralPath $env:GE_NATIVE_DIR -Recurse -Force -ErrorAction SilentlyContinue
}
