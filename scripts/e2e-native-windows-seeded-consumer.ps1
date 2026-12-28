# Actual unsigned, non-bundled Tauri executable with isolated test-only WebDriver instrumentation.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-native-functional-frozen' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch') { throw 'Hosted Windows CI only' }
if ($env:GE_WIN_SEEDED_PROFILE_VARIANT -cne 'windows-seeded-profile-v1' -or $env:GE_FROZEN_DESKTOP_SCENARIO -cne 'desktop-app-profile-batch' -or $env:GE_APP_PROFILE_MODE -cnotin @('missing','empty','mixed','damage')) {throw 'Wrong seeded consumer variant/mode'}
if (!$env:RUNNER_TEMP -or !$env:GE_E2E_OUTPUT_DIR) { throw 'Missing runner directories' }
$diagnosticToken=$null
$profileCleanupProof=$null
if ($env:GE_FROZEN_DESKTOP_SCENARIO -cin @('desktop-diagnostics','desktop-diagnostics-export','desktop-app-profile-batch')) {
  . ./scripts/e2e-native-windows-diagnostic-owner.ps1
  $diagnosticToken=Enter-HostedDiagnosticOwner
}
try {
$env:GE_NATIVE_DIR = Join-Path $env:RUNNER_TEMP ('ge-native-e2e-' + [Guid]::NewGuid().ToString('n'))
$env:GE_NATIVE_REPO = Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'
$env:GE_NATIVE_BIN = Join-Path $env:GE_NATIVE_DIR 'gitdesktop.exe'
$env:GE_NATIVE_PROFILE = Join-Path $env:GE_NATIVE_DIR 'profile'
if ($null -ne $diagnosticToken) {
  New-HostedDiagnosticPrivateRoot $env:GE_NATIVE_DIR $diagnosticToken
}
New-Item -ItemType Directory -Force -Path $env:GE_E2E_OUTPUT_DIR,$env:GE_NATIVE_REPO,$env:GE_NATIVE_PROFILE | Out-Null
if ($null -ne $diagnosticToken) {
  @{scope='disposable diagnostics process token default owner; no privileges or existing ACL changed';sid=$diagnosticToken.sid;originalDefaultOwner=$diagnosticToken.previous;currentDefaultOwner=$diagnosticToken.sid;pid=$PID;privateRoot=$env:GE_NATIVE_DIR}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'diagnostic-owner-setup.json') -Encoding utf8NoBOM
}
$app=$null
$reuse=$env:GE_WIN_NATIVE_BUILD_ONCE -ceq "true"
$startedAt=Get-Date
$overlay=Join-Path $env:GE_NATIVE_DIR "source"
$source=(Get-Location).Path
try {
  if (!$reuse -or $env:GE_FROZEN_DESKTOP_SCENARIO -notin @('core','desktop-branch-history','desktop-stash-complete','desktop-worktree-cross-repo','desktop-picker-clone','desktop-global-worktrees','desktop-diagnostics','desktop-sync-failure','desktop-worktree-follow','desktop-repo-menu','desktop-diagnostics-export','desktop-security-preview','desktop-repo-external','desktop-repo-file-manager','desktop-app-profile-batch')) { throw 'Wrong frozen functional mode' }
  if ($env:GH_TOKEN -or $env:GITHUB_TOKEN) { throw 'No API token may enter fixture runtime' }
  $scenario=$env:GE_NATIVE_DESKTOP_GIT_SCENARIO
  if (!$scenario) { $scenario='core' }
  if ($scenario -cne $env:GE_FROZEN_DESKTOP_SCENARIO) { throw 'Wrong verified consumer scenario' }
  python scripts/e2e-native-windows-seeded-build.py stage (Join-Path $env:RUNNER_TEMP 'ge-frozen-desktop-input-windows') $env:GE_NATIVE_DIR $env:GE_E2E_OUTPUT_DIR
  if ($LASTEXITCODE -ne 0) { throw 'Independent frozen historical binary proof failed' }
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
  if ($reuse) {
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
  $env:GE_FROZEN_DESKTOP_RUNTIME="1"
  $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $env:GE_NATIVE_DIR 'webview2'
  $env:RUST_BACKTRACE='1'
  if (Test-Path (Join-Path $env:GE_NATIVE_PROFILE 'settings.json')) { throw 'Fresh profile already has settings' }
  $env:TAURI_WEBDRIVER_PORT='4444'
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-repo-menu') {
    node scripts/e2e-native-desktop-repo-menu.mjs seed
    if ($LASTEXITCODE -ne 0) { throw 'Exact desktop menu synthetic fixture seed failed' }
    if (@(Get-ChildItem -LiteralPath $env:GE_NATIVE_PROFILE -Force).Count -ne 0) {throw 'Frozen Windows menu must launch with completely empty profile'}
  }
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-repo-file-manager') {
    Remove-Item Env:GIT_CONFIG_SYSTEM -ErrorAction SilentlyContinue
    node scripts/e2e-native-desktop-file-manager.mjs seed
    if ($LASTEXITCODE -ne 0) { throw 'Private file manager fixture capability or seed failed' }
  }
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-repo-external') {
    Remove-Item Env:GIT_CONFIG_SYSTEM -ErrorAction SilentlyContinue
    node scripts/e2e-native-desktop-external-dispatch.mjs seed
    if ($LASTEXITCODE -ne 0) { throw 'Private desktop dispatcher fixture capability or seed failed' }
  }
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-app-profile-batch') {
    Remove-Item Env:GIT_CONFIG_SYSTEM -ErrorAction SilentlyContinue
    node scripts/e2e-native-desktop-app-profile.mjs seed
    if ($LASTEXITCODE -ne 0) { throw 'Exact old desktop profile seed failed' }
    $digest=node scripts/e2e-native-windows-seeded-manifest.mjs
    if ($LASTEXITCODE -ne 0 -or $digest -cnotmatch '^[a-f0-9]{64}$') {throw 'Exact seed manifest refused'}
    $env:GE_WIN_SEED_MANIFEST_SHA256=$digest
    # Compile-time embedded guard is executed directly, before any product
    # initialization. Positive and negative receipts use the very same binary.
    $env:GE_WIN_SEED_VERIFY_ONLY='1'
    $negative=$null
    $positive=$null
    try {
      $env:GE_WIN_SEED_MANIFEST_SHA256='0'*64
      $negative=Start-Process -FilePath $env:GE_NATIVE_BIN -PassThru -RedirectStandardOutput (Join-Path $env:GE_E2E_OUTPUT_DIR 'guard-negative-out.log') -RedirectStandardError (Join-Path $env:GE_E2E_OUTPUT_DIR 'guard-negative-err.log')
      if (!$negative.WaitForExit(20000)) {throw 'Negative native guard did not exit'}
      $negativeLog=Get-Content -Raw -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'guard-negative-err.log')
      if (!$negativeLog.Contains($digest) -or !$negativeLog.Contains(('0'*64)) -or !$negativeLog.Contains('assertion `left == right` failed')) {throw 'Negative native guard failed for a different reason'}
      if ($negative.ExitCode -eq 0 -or (Select-String -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'guard-negative-err.log') -Pattern '^GE_NATIVE_SEEDED_PROFILE_VERIFIED=')) {throw 'Native guard accepted wrong manifest hash'}
      $env:GE_WIN_SEED_MANIFEST_SHA256=$digest
      $positive=Start-Process -FilePath $env:GE_NATIVE_BIN -PassThru -RedirectStandardOutput (Join-Path $env:GE_E2E_OUTPUT_DIR 'guard-positive-out.log') -RedirectStandardError (Join-Path $env:GE_E2E_OUTPUT_DIR 'guard-positive-err.log')
      if (!$positive.WaitForExit(20000)) {throw 'Positive native guard did not exit'}
      if ($positive.ExitCode -ne 0 -or @(Select-String -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'guard-positive-err.log') -Pattern ('^GE_NATIVE_SEEDED_PROFILE_VERIFIED='+$digest+'$')).Count -ne 1) {throw 'Actual native profile guard positive failed'}
      @{mode=$env:GE_APP_PROFILE_MODE;sha256=$digest;negativeExit=$negative.ExitCode;positiveExit=$positive.ExitCode;negativePid=$negative.Id;positivePid=$positive.Id}|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'native-seed-guard-receipt.json') -Encoding utf8NoBOM
    } finally {
      foreach ($proc in @($negative,$positive)) {if ($null -ne $proc -and !$proc.HasExited) {if ((Get-Process -Id $proc.Id).Path -ine $env:GE_NATIVE_BIN) {throw 'Foreign guard process'};Stop-Process -Id $proc.Id -Force;$proc.WaitForExit(10000)|Out-Null;if(!$proc.HasExited){throw 'Guard process did not exit'}}}
      Remove-Item Env:GE_WIN_SEED_VERIFY_ONLY -ErrorAction Stop
      $env:GE_WIN_SEED_MANIFEST_SHA256=$digest
    }

  }
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-security-preview') {
    node scripts/e2e-native-desktop-security-preview.mjs --seed
    if ($LASTEXITCODE -ne 0) { throw 'Exact desktop security fixture capability/seed failed' }
  }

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
  if ($reuse) {
    # Verify the real executable and the overlay marker before the real Node
    # harness separately reads Tauri's native app_data_dir at runtime.
    if ((Get-Process -Id $app.Id).Path -ine $env:GE_NATIVE_BIN) { throw 'Unexpected launched executable' }
    $profileProof=Select-String -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'app-err.log') -Pattern '^GE_NATIVE_RUNTIME_PROFILE_APPLIED='
    $seedProof=Select-String -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'app-err.log') -Pattern ('^GE_NATIVE_SEEDED_PROFILE_VERIFIED='+$env:GE_WIN_SEED_MANIFEST_SHA256+'$')
    if (@($seedProof).Count -ne 1) {throw 'Actual launched binary seed marker missing or duplicate'}
    if (@($profileProof).Count -ne 1) { throw 'Runtime isolated profile marker missing or duplicate' }
    $profileDeadline=(Get-Date).AddSeconds(10)
    while (!(Test-Path -LiteralPath $env:WEBVIEW2_USER_DATA_FOLDER) -and (Get-Date) -lt $profileDeadline -and !$app.HasExited) { Start-Sleep -Milliseconds 200 }
    if (!(Test-Path -LiteralPath $env:WEBVIEW2_USER_DATA_FOLDER)) { throw 'Fresh WebView2 folder was not initialized' }
    @{pid=$app.Id;path=$env:GE_NATIVE_BIN;profile=$env:GE_NATIVE_PROFILE;webview2=$env:WEBVIEW2_USER_DATA_FOLDER;sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $env:GE_NATIVE_BIN).Hash.ToLowerInvariant();listener='127.0.0.1:4444'} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'runtime-identity.json') -Encoding utf8NoBOM
  }
  $env:GE_NATIVE_PID=[string]$app.Id
  if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-repo-menu') {
    node scripts/e2e-native-desktop-repo-menu.mjs run
  } elseif ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-repo-file-manager') {
    node scripts/e2e-native-desktop-file-manager.mjs run
  } elseif ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-app-profile-batch') {
    node scripts/e2e-native-desktop-app-profile.mjs run
  } elseif ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-repo-external') {
    node scripts/e2e-native-desktop-external-dispatch.mjs run
  } else {
    node scripts/e2e-native-windows.mjs
  }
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
  if ($null -ne $app -and !$app.HasExited) {
    if ($reuse -and (Get-Process -Id $app.Id).Path -ine $env:GE_NATIVE_BIN) { throw 'Refusing to stop foreign PID' }
    Stop-Process -Id $app.Id -Force
    if ($reuse) { $app.WaitForExit(10000) | Out-Null; if (!$app.HasExited) { throw 'Owned app did not exit' } }
  }
  Get-Process -Name gitdesktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:GE_NATIVE_BIN } | Stop-Process -Force
  if ($reuse) {
    # Fresh fixture per worker; don't claim success until owned directory
    # cleanup is actually complete. Never target other WebView2 processes.
    $cleanupDeadline=(Get-Date).AddSeconds(30)
    while (Test-Path -LiteralPath $env:GE_NATIVE_DIR) {
      try { Remove-Item -LiteralPath $env:GE_NATIVE_DIR -Recurse -Force -ErrorAction Stop }
      catch { if ((Get-Date) -ge $cleanupDeadline) { throw 'Owned fixture cleanup failed' }; Start-Sleep -Milliseconds 500 }
    }
    if ($env:GE_NATIVE_DESKTOP_GIT_SCENARIO -ceq 'desktop-app-profile-batch') {
      if (Test-Path -LiteralPath $env:GE_NATIVE_DIR) { throw 'Owned profile cleanup failed' }
      $profileCleanupProof=@{mode=$env:GE_APP_PROFILE_MODE;root=$env:GE_NATIVE_DIR;removedExactFixture=$true;ownedAppExited=($null -ne $app -and $app.HasExited)}
    }
  } else {
  Remove-Item -LiteralPath $env:GE_NATIVE_DIR -Recurse -Force -ErrorAction SilentlyContinue
  }
}
} finally {
  if ($null -ne $diagnosticToken) {Restore-HostedDiagnosticOwner $diagnosticToken}
  if ($null -ne $profileCleanupProof) {
    if ($null -eq $diagnosticToken) {throw 'Missing exact profile owner restoration proof'}
    $profileCleanupProof['tokenOwnerRestored']=$true
    $profileCleanupProof | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $env:GE_E2E_OUTPUT_DIR 'desktop-profile-cleanup.json') -Encoding utf8NoBOM
  }
}
