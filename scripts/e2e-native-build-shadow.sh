#!/usr/bin/env bash
# Additive shadow only. No profile, network runtime, or release credentials.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_EVENT_NAME:-}" = pull_request
test "${GITHUB_HEAD_REF:-}" = test/e2e-parallel-full-product-coverage
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
test -z "$(git diff --name-only HEAD)"
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}"
test "${GE_NATIVE_SHADOW_BUILD_DIR:-}" = "$RUNNER_TEMP/ge-native-shadow-build-output"
test ! -e "$GE_NATIVE_SHADOW_BUILD_DIR"
test ! -e src-tauri/target/release/gitdesktop
test "${VITE_POSTHOG_KEY-unset}" = ""
test "${VITE_POSTHOG_HOST-unset}" = ""
umask 077
mkdir "$GE_NATIVE_SHADOW_BUILD_DIR"
cat > "$GE_NATIVE_SHADOW_BUILD_DIR/test-config.json" <<'JSON'
{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}
JSON
# Same pinned driver and Tauri build flags as the original Linux fixtures.
{
  cargo install tauri-driver --version 2.1.0 --locked
  VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config "$GE_NATIVE_SHADOW_BUILD_DIR/test-config.json"
} 2>&1 | tee "$GE_NATIVE_SHADOW_BUILD_DIR/build.log"
test -x src-tauri/target/release/gitdesktop
test -x "$(command -v tauri-driver)"
install -m 500 src-tauri/target/release/gitdesktop "$GE_NATIVE_SHADOW_BUILD_DIR/gitdesktop"
install -m 500 "$(command -v tauri-driver)" "$GE_NATIVE_SHADOW_BUILD_DIR/tauri-driver"
test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
test -z "$(git diff --name-only HEAD)"
