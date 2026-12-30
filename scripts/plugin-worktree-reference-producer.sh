#!/usr/bin/env bash
# Exact first-party synthetic build producer. No app, provider or install launch.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_REPOSITORY_ID:-}" = 1460836179
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${GITHUB_REF:-}" = refs/heads/test/plugin-platform-v1.1-compile
test "${PROFILE:-}" = refactor-baseline
test "${GITHUB_SHA:-}" = "${EXPECTED_SHA:?}"
test "$(git rev-parse HEAD)" = "$EXPECTED_SHA"
test "$(git rev-parse HEAD^{tree})" = "${EXPECTED_TREE:?}"
test -z "$(git status --porcelain --untracked-files=no)"
test "${PLATFORM:?}" = windows
case "$PLATFORM" in
  linux) test "$TARGET" = x86_64-unknown-linux-gnu; ext=""; py=python3 ;;
  windows) test "$TARGET" = x86_64-pc-windows-msvc; ext=.exe; py=python ;;
  macos-intel) test "$TARGET" = x86_64-apple-darwin; ext=""; py=python3 ;;
  *) exit 1 ;;
esac
export CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0 CARGO_TERM_COLOR=never
unset RUSTFLAGS CARGO_ENCODED_RUSTFLAGS CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS
proof="$RUNNER_TEMP/ge-worktree-reference-producer-proof"
native="$RUNNER_TEMP/ge-worktree-reference-native"
worker="$RUNNER_TEMP/ge-worktree-reference-worker"
guest="$RUNNER_TEMP/ge-worktree-reference-guest"
for dir in "$proof" "$native" "$worker" "$guest"; do test ! -e "$dir"; done
if test "$PLATFORM" = windows; then
  acl_before="$(powershell.exe -NoLogo -NoProfile -NonInteractive -File scripts/plugin-worktree-reference-windows-private.ps1 -Phase Create | tr -d '\r')"
  printf '%s\n' "$acl_before" > "$proof/windows-acl-before.json"
else
  mkdir -m 700 "$proof"
fi
printf '%s\n%s\n' "$EXPECTED_SHA" "$EXPECTED_TREE" > "$proof/source.txt"
node scripts/plugin-worktree-windows-producer-scope.mjs > "$proof/source-scope.json"
rustup toolchain install 1.98.0 --profile minimal
rustc +1.98.0 -vV | tee "$proof/rust-version.txt"
tr -d '\r' < "$proof/rust-version.txt" | grep -Fx "host: $TARGET"
tr -d '\r' < "$proof/rust-version.txt" | grep -Fx 'release: 1.98.0'
cargo +1.98.0 --version | tee "$proof/cargo-version.txt"
"$py" -B scripts/plugin-worktree-reference-producer.test.py 2>&1 | tee "$proof/producer-guards.log"
grep -E '^Ran 4 tests in ' "$proof/producer-guards.log"
grep -Fx OK "$proof/producer-guards.log"
"$py" -B examples/plugins/rust-worktree-status-reference/reference-proof.test.py 2>&1 | tee "$proof/reference-proof-guards.log"
grep -E '^Ran 2 tests in ' "$proof/reference-proof-guards.log"
grep -Fx OK "$proof/reference-proof-guards.log"
manifest=examples/plugins/rust-worktree-status-reference/Cargo.toml
# Running actual Cargo integration tests compiles the sidecar as a native binary.
CARGO_TARGET_DIR="$native" cargo +1.98.0 test --locked --manifest-path "$manifest" --target "$TARGET" --jobs 2 2>&1 | tee "$proof/reference-tests.log"
sidecar="$native/$TARGET/debug/ge-worktree-status-sidecar$ext"
test -f "$sidecar"; test ! -L "$sidecar"
# Retain exact binary already under Cargo integration tests; no second build of it.
cp -- "$sidecar" "$proof/ge-worktree-status-sidecar$ext"
cmp "$sidecar" "$proof/ge-worktree-status-sidecar$ext"
CARGO_TARGET_DIR="$native" cargo +1.98.0 build --locked --manifest-path "$manifest" --target "$TARGET" --bin export_fixture --jobs 2 2>&1 | tee "$proof/exporter-build.log"
cmp "$sidecar" "$proof/ge-worktree-status-sidecar$ext"
cp -- "$native/$TARGET/debug/export_fixture$ext" "$proof/export_fixture$ext"
if test "$PLATFORM" = linux; then
  rustup target add --toolchain 1.98.0 wasm32-unknown-unknown
  CARGO_TARGET_DIR="$guest" CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="-C link-arg=--export-memory -C link-arg=--max-memory=16777216" cargo +1.98.0 build --locked --manifest-path "$manifest" --release -p ge-worktree-status-guest --target wasm32-unknown-unknown --jobs 2 2>&1 | tee "$proof/guest-build.log"
  core="$guest/wasm32-unknown-unknown/release/ge_worktree_status_guest.wasm"
  cp -- "$core" "$proof/guest.core.wasm"; cmp "$core" "$proof/guest.core.wasm"
  CARGO_TARGET_DIR="$worker" cargo +1.98.0 build --locked --manifest-path plugin-host/Cargo.toml --target "$TARGET" --bin ge-plugin-host --example worktree-status-component --jobs 2 2>&1 | tee "$proof/worker-build.log"
  export GE_FIXED_WORKTREE_CORE_SHA256
  GE_FIXED_WORKTREE_CORE_SHA256="$(sha256sum "$proof/guest.core.wasm" | cut -d' ' -f1)"
  "$worker/$TARGET/debug/examples/worktree-status-component" > "$proof/guest.component.wasm"
  cmp "$core" "$proof/guest.core.wasm"
else
  CARGO_TARGET_DIR="$worker" cargo +1.98.0 build --locked --manifest-path plugin-host/Cargo.toml --target "$TARGET" --bin ge-plugin-host --jobs 2 2>&1 | tee "$proof/worker-build.log"
fi
cp -- "$worker/$TARGET/debug/ge-plugin-host$ext" "$proof/ge-plugin-host$ext"
cmp "$worker/$TARGET/debug/ge-plugin-host$ext" "$proof/ge-plugin-host$ext"
cmp "$native/$TARGET/debug/export_fixture$ext" "$proof/export_fixture$ext"
if test "$PLATFORM" = windows; then
  powershell.exe -NoLogo -NoProfile -NonInteractive -File scripts/plugin-worktree-reference-windows-private.ps1 -Phase Verify | tr -d '\r' > "$proof/windows-acl-after.json"
  cmp "$proof/windows-acl-before.json" "$proof/windows-acl-after.json"
fi
"$py" -B scripts/plugin-worktree-reference-producer.py > "$proof/receipt.json"
node scripts/plugin-worktree-windows-producer-scope.mjs > "$proof/source-scope-after.json"
cmp "$proof/source-scope.json" "$proof/source-scope-after.json"
(cd "$proof"; for f in *; do test -f "$f" && test ! -L "$f"; done; sha256sum * > SHA256SUMS)
