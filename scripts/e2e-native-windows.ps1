# Actual unsigned, non-bundled Tauri executable with isolated test-only WebDriver instrumentation.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI only' }
if (!$env:RUNNER_TEMP -or !$env:GE_E2E_OUTPUT_DIR) { throw 'Missing runner directories' }
$env:GE_NATIVE_DIR = Join-Path $env:RUNNER_TEMP ('ge-native-e2e-' + [Guid]::NewGuid().ToString('n'))
$env:GE_NATIVE_REPO = Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'
$env:GE_NATIVE_BIN = Join-Path $env:GE_NATIVE_DIR 'gitdesktop.exe'
$env:GE_NATIVE_PROFILE = Join-Path $env:GE_NATIVE_DIR 'profile'
New-Item -ItemType Directory -Force -Path $env:GE_E2E_OUTPUT_DIR,$env:GE_NATIVE_REPO,$env:GE_NATIVE_PROFILE | Out-Null
$app=$null
$startedAt=Get-Date
$overlay=Join-Path $env:GE_NATIVE_DIR "source"
$source=(Get-Location).Path
try {
  $config=Join-Path $env:GE_NATIVE_DIR 'test-config.json'
  # Tauri's HTTP plugin resolves app_cache_dir at startup. Replacing OS
  # USERPROFILE/APPDATA/LOCALAPPDATA broke the host's Known Folder resolution
  # (actual runner panic: PluginInitialization("http", "unknown path")).
  # Use Tauri's explicit test-app directory override instead, without
  # modifying Windows Known Folder settings or the real application profile.
  @{
    productName='GitEverything E2E'
    identifier='io.github.flowforever.giteverything.e2e'
    app=@{appDirectoriesOverride=$env:GE_NATIVE_PROFILE}
    bundle=@{active=$false}
    plugins=@{updater=@{endpoints=@('https://127.0.0.1:18443/latest.json')}}
  } | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $config -Encoding utf8NoBOM
  Copy-Item -LiteralPath $config -Destination (Join-Path $env:GE_E2E_OUTPUT_DIR 'test-config.json')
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
  $env:GIT_ALLOW_PROTOCOL='file'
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
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -eq 'desktop-worktree-cross-repo') {
    node scripts/e2e-native-desktop-cross-worktree-fixtures.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Isolated second fixture seed failed' }
  }
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -eq 'desktop-global-worktrees') {
    node scripts/e2e-native-desktop-global-worktrees.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Isolated global manager second fixture seed failed' }
  }
  # Preserve the hosted OS account's special-folder environment; isolated
  # fixture paths are bound by the build config and independently read back.
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-picker-clone') {
    # The actual Clone dialog may initialize a provider CLI before URL mode.
    # Isolate its configs/tokens and deny external traffic through inherited
    # loopback-denial proxies. This is not an OS-level network sandbox.
    $env:GH_CONFIG_DIR=Join-Path $env:GE_NATIVE_DIR 'gh-config'
    $env:GLAB_CONFIG_DIR=Join-Path $env:GE_NATIVE_DIR 'glab-config'
    New-Item -ItemType Directory -Path $env:GH_CONFIG_DIR,$env:GLAB_CONFIG_DIR | Out-Null
    foreach ($name in @('GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN','GITLAB_TOKEN','GLAB_TOKEN','GITLAB_ACCESS_TOKEN','GLAB_ACCESS_TOKEN','GITHUB_PAT','GH_HOST','GH_REPO','GH_DEBUG','GITLAB_HOST','GL_HOST','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_CONFIG','GIT_CONFIG_PARAMETERS','GIT_CONFIG_COUNT')) {
      Remove-Item -LiteralPath ('Env:' + $name) -ErrorAction SilentlyContinue
    }
    $env:GIT_TERMINAL_PROMPT='0'
    $env:GCM_INTERACTIVE='never'
    $env:GH_PROMPT_DISABLED='1'
    $env:GH_NO_UPDATE_NOTIFIER='1'
    $env:GH_NO_EXTENSION_UPDATE_NOTIFIER='1'
    $env:GLAB_CHECK_UPDATE='false'
    $env:HTTP_PROXY='http://127.0.0.1:1'
    $env:HTTPS_PROXY=$env:HTTP_PROXY
    $env:ALL_PROXY=$env:HTTP_PROXY
    $env:NO_PROXY='127.0.0.1,localhost'
  }
  $env:GD_SETTINGS_DIR=$env:GE_NATIVE_PROFILE
  $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $env:GE_NATIVE_DIR 'webview2'
  $env:RUST_BACKTRACE='1'
  if (Test-Path (Join-Path $env:GE_NATIVE_PROFILE 'settings.json')) { throw 'Fresh profile already has settings' }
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
  $env:GE_NATIVE_PID=[string]$app.Id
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
    git -c core.longpaths=true -C $source worktree remove --force $overlay
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Could not remove isolated overlay worktree' }
  }
  Get-Process -Name gitdesktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:GE_NATIVE_BIN } | Stop-Process -Force
  Remove-Item -LiteralPath $env:GE_NATIVE_DIR -Recurse -Force -ErrorAction SilentlyContinue
}
