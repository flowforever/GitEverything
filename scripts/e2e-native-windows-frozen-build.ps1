# Hosted one initial profile-neutral frozen test build. No consumer launch or signed artifact.
$ErrorActionPreference='Stop'
if ($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_OS -cne 'Windows' -or $env:GITHUB_REF -cne 'refs/heads/test/e2e-native-functional-frozen' -or $env:GE_WIN_NATIVE_BUILD_ONCE -cne 'true' -or $env:GH_TOKEN -or $env:GITHUB_TOKEN) {throw 'Wrong controlled builder scope'}
$out=Join-Path $env:RUNNER_TEMP 'ge-frozen-desktop-build-windows'
$overlay=Join-Path $env:RUNNER_TEMP ('ge-frozen-desktop-overlay-windows-'+[Guid]::NewGuid().ToString('n'))
if ((Test-Path $out) -or (Test-Path $overlay)) {throw 'Nonfresh build fixture'}
New-Item -ItemType Directory -Path $out|Out-Null
# Record exact overlay for the independently permissioned finalize step.
$overlay | Set-Content -LiteralPath (Join-Path $env:RUNNER_TEMP 'ge-frozen-desktop-overlay-windows-path.txt') -Encoding utf8NoBOM
 git -c core.longpaths=true worktree add --detach $overlay $env:GITHUB_SHA
if ($LASTEXITCODE -ne 0) {throw 'Create private instrumented source failed'}
python scripts/e2e-native-frozen-desktop.py prepare windows $overlay $out
if ($LASTEXITCODE -ne 0) {throw 'Prepare private test overlay failed'}
cargo fetch --manifest-path (Join-Path $overlay 'src-tauri/Cargo.toml')
if ($LASTEXITCODE -ne 0) {throw 'Instrumented lock resolution failed'}
Push-Location $overlay
try {
  pnpm install --frozen-lockfile
  if ($LASTEXITCODE -ne 0) {throw 'Locked frontend dependencies failed'}
  $env:VITE_GITDESKTOP_FORK_STABLE='1'
  pnpm tauri build --no-bundle --config (Join-Path $out 'test-config.json') 2>&1 | Tee-Object -FilePath (Join-Path $out 'build.log')
  if ($LASTEXITCODE -ne 0) {throw 'Initial frozen desktop build failed'}
} finally {Pop-Location}
