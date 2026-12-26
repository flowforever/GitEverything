# Actual unsigned, non-bundled test-only Tauri executable and synthetic Git data.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows') { throw 'Hosted Windows CI only' }
if (!$env:RUNNER_TEMP -or !$env:GE_E2E_OUTPUT_DIR) { throw 'Missing runner directories' }
$env:GE_NATIVE_DIR = Join-Path $env:RUNNER_TEMP ('ge-native-e2e-' + [Guid]::NewGuid().ToString('n'))
$env:GE_NATIVE_REPO = Join-Path $env:GE_NATIVE_DIR 'home\FixtureCheckout'
$env:GE_NATIVE_BIN = Join-Path $env:GE_NATIVE_DIR 'gitdesktop.exe'
New-Item -ItemType Directory -Force -Path $env:GE_E2E_OUTPUT_DIR,$env:GE_NATIVE_REPO,(Join-Path $env:GE_NATIVE_DIR 'roaming'),(Join-Path $env:GE_NATIVE_DIR 'local') | Out-Null
$driver=$null
try {
  $config=Join-Path $env:GE_NATIVE_DIR 'test-config.json'
  '{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}' | Set-Content -LiteralPath $config -Encoding utf8NoBOM
  $env:VITE_GITDESKTOP_FORK_STABLE='1'
  pnpm tauri build --no-bundle --config $config
  if ($LASTEXITCODE -ne 0) { throw 'Tauri build failed' }
  Copy-Item -LiteralPath 'src-tauri/target/release/gitdesktop.exe' -Destination $env:GE_NATIVE_BIN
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
  $edge=(Get-Command msedgedriver.exe -ErrorAction Stop).Source
  $tauri=(Get-Command tauri-driver.exe -ErrorAction Stop).Source
  $env:HOME=Join-Path $env:GE_NATIVE_DIR 'home'
  $env:USERPROFILE=$env:HOME
  $env:APPDATA=Join-Path $env:GE_NATIVE_DIR 'roaming'
  $env:LOCALAPPDATA=Join-Path $env:GE_NATIVE_DIR 'local'
  $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $env:GE_NATIVE_DIR 'webview2'
  $driver=Start-Process -FilePath $tauri -ArgumentList @('--port','4444','--native-port','4445','--native-driver',('"' + $edge + '"')) -PassThru -RedirectStandardOutput (Join-Path $env:GE_E2E_OUTPUT_DIR 'driver-out.log') -RedirectStandardError (Join-Path $env:GE_E2E_OUTPUT_DIR 'driver-err.log')
  node scripts/e2e-native-windows.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Actual Windows native smoke failed' }
} finally {
  if ($null -ne $driver -and !$driver.HasExited) { Stop-Process -Id $driver.Id -Force }
  Get-Process -Name gitdesktop -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:GE_NATIVE_BIN } | Stop-Process -Force
  Remove-Item -LiteralPath $env:GE_NATIVE_DIR -Recurse -Force -ErrorAction SilentlyContinue
}
