#!/usr/bin/env bash
# Initial immutable profile-neutral instrumented build only, no app runtime.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_OS:-}" = macOS && test "${GITHUB_REF:-}" = refs/heads/test/e2e-native-functional-frozen && test "${GE_MAC_RUNTIME_REUSE_PILOT:-}" = true
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}"
umask 077
out="$RUNNER_TEMP/ge-frozen-desktop-build-macos"
overlay=$(mktemp -d "$RUNNER_TEMP/ge-frozen-desktop-overlay-macos.XXXXXX")
overlay=$(cd "$overlay" && pwd -P)
rmdir "$overlay"
mkdir "$out"
printf '%s\n' "$overlay" > "$RUNNER_TEMP/ge-frozen-desktop-overlay-macos-path.txt"
git worktree add --detach "$overlay" "$GITHUB_SHA"
python3 scripts/e2e-native-frozen-desktop.py prepare macos "$overlay" "$out"
cargo fetch --manifest-path "$overlay/src-tauri/Cargo.toml"
(
 cd "$overlay"
 pnpm install --frozen-lockfile
 VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config "$out/test-config.json"
) 2>&1 | tee "$out/build.log"
