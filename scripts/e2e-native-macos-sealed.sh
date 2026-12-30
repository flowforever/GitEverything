#!/usr/bin/env bash
# Exact hosted Mac Native recovery draft: producer/consumer split.
# No shipping product modifications or package/release build.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_OS:-}" = macOS
test "${GE_MAC_NATIVE_RECOVERY:-}" = true
test -n "${RUNNER_TEMP:-}"
umask 077
mode="${1:-}"
test "$#" = 1
helper=scripts/e2e-current-native-macos-seal.py
temp=$(cd "$RUNNER_TEMP" && pwd -P)
source_root="$PWD"
export GE_NATIVE_DIR GE_NATIVE_REPO GE_NATIVE_BIN GE_NATIVE_PROFILE GE_E2E_OUTPUT_DIR

if test "$mode" = build; then
 test "${GITHUB_JOB:-}" = native-macos-seal
 test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}${GLAB_TOKEN:-}${GITLAB_TOKEN:-}"
 GE_NATIVE_DIR=$(python3 -B "$helper" root)
 GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop"
 GE_NATIVE_PROFILE="$GE_NATIVE_DIR/profile"
 export GE_MAC_BUILD_EVIDENCE="$GE_NATIVE_DIR-build-evidence"
 GE_E2E_OUTPUT_DIR="$GE_MAC_BUILD_EVIDENCE"
 overlay="$GE_NATIVE_DIR/source"
 mkdir -m 700 -- "$GE_NATIVE_DIR"
 mkdir -m 700 -- "$GE_NATIVE_PROFILE" "$GE_NATIVE_DIR/home" "$GE_MAC_BUILD_EVIDENCE"
 cleanup_build() {
  local result=$?
  if test -f "$overlay/.git"; then git -C "$source_root" worktree remove --force "$overlay" || exit 1; fi
  test "$(cd "$GE_NATIVE_DIR" && pwd -P)" = "$GE_NATIVE_DIR"
  test "$(dirname "$GE_NATIVE_DIR")" = "$temp"
  rm -rf -- "$GE_NATIVE_DIR"
  exit "$result"
 }
 trap cleanup_build EXIT
 { sw_vers; uname -m; } > "$GE_E2E_OUTPUT_DIR/runner-platform.txt"
 git worktree add --detach "$overlay" "$GITHUB_SHA"
 python3 scripts/e2e-prepare-embedded.py prepare "$overlay" "$GE_E2E_OUTPUT_DIR"
 cargo fetch --manifest-path "$overlay/src-tauri/Cargo.toml"
 python3 scripts/e2e-prepare-embedded.py verify "$overlay" "$GE_E2E_OUTPUT_DIR"
 # Dedicated instrumented target/cache, never pretend root restored target is
 # the actual overlay compile. Existing shipping binaries are not copied.
 export CARGO_TARGET_DIR="$source_root/src-tauri/target/ge-native-macos-embedded"
 mkdir -p "$CARGO_TARGET_DIR"
 test "$(cd "$CARGO_TARGET_DIR" && pwd -P)" = "$CARGO_TARGET_DIR"
# A test identifier, absolute dedicated app data root and random WKWebView data
# store ID. No existing user data or updater endpoints can enter this fixture.
python3 - "$GE_NATIVE_DIR" <<'PY'
import json, pathlib, sys
d = pathlib.Path(sys.argv[1])
base = json.loads((d/"source/src-tauri/tauri.conf.json").read_text())
windows = base["app"]["windows"]
assert len(windows) == 1
assert "dataStoreIdentifier" not in windows[0]
# The pinned Tauri codegen emits the wrong Rust type for a JSON array here.
# The guarded test overlay assigns a fresh 16-byte identity in the consumer.
config = {"productName": "GitEverything E2E", "identifier": "io.github.flowforever.giteverything.e2e.mac",
          "app": {"appDirectoriesOverride": str(d/"profile"), "windows": windows},
          "bundle": {"active": False},
          "plugins": {"updater": {"endpoints": ["https://127.0.0.1:18443/latest.json"]}}}
(d/"test-config.json").write_text(json.dumps(config, indent=2))
PY
(
  cd "$overlay"
  pnpm install --frozen-lockfile
  VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config "$GE_NATIVE_DIR/test-config.json"
  cp "$CARGO_TARGET_DIR/release/gitdesktop" "$GE_NATIVE_BIN"
)
python3 scripts/e2e-prepare-embedded.py verify "$overlay" "$GE_E2E_OUTPUT_DIR"

 python3 -B "$helper" seal
 # The workflow uploads the distinct sealed bundle before any GUI.
 exit 0
fi

test "$mode" = consume && test "${GITHUB_JOB:-}" = native-macos
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}${GLAB_TOKEN:-}${GITLAB_TOKEN:-}"
# Strictly refuse inherited dynamic loader overrides; never silently clear
# an unexpected native runtime environment after qualifying it.
if env | grep -q '^DYLD_'; then echo "Unexpected DYLD override"; exit 1; fi
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY http_proxy https_proxy all_proxy no_proxy SSH_AUTH_SOCK SSH_AGENT_PID
GE_E2E_OUTPUT_DIR="$temp/ge-native-mac-evidence"
mkdir -m 700 -- "$GE_E2E_OUTPUT_DIR"
GE_NATIVE_DIR=$(python3 -B "$helper" stage)
GE_NATIVE_REPO="$GE_NATIVE_DIR/home/FixtureCheckout"
GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop"
GE_NATIVE_PROFILE="$GE_NATIVE_DIR/profile"
app_pid=""
app_label=""
verify_process() {
 local proof="$GE_E2E_OUTPUT_DIR/actual-process-$app_label.json"
 if test -f "$proof"; then python3 -B "$helper" pid-verify "$app_pid" "$proof"; else python3 -B "$helper" pid "$app_pid" >/dev/null; fi
}
stop_app() {
 if test -n "$app_pid"; then
  if kill -0 "$app_pid" 2>/dev/null; then
   verify_process || return 1
   kill -TERM "$app_pid" 2>/dev/null || true
  fi
  for _ in $(seq 1 50); do
   if ! kill -0 "$app_pid" 2>/dev/null; then break; fi
   sleep .1
  done
  if kill -0 "$app_pid" 2>/dev/null; then
   verify_process || return 1
   kill -KILL "$app_pid" 2>/dev/null || true
  fi
  wait "$app_pid" 2>/dev/null || true
  app_pid=""
 fi
}
cleanup_consumer() {
 local result=$?
 stop_app || exit 1
 python3 -B "$helper" assert-stage > "$GE_E2E_OUTPUT_DIR/current-mac-post-stage.json" || exit 1
 test "$(cd "$GE_NATIVE_DIR" && pwd -P)" = "$GE_NATIVE_DIR"
 test "$(dirname "$GE_NATIVE_DIR")" = "$temp"
 rm -rf -- "$GE_NATIVE_DIR"
 test ! -e "$GE_NATIVE_DIR"
 printf '{"removedExactFixture":true,"childExitCode":%s}\n' "$result" > "$GE_E2E_OUTPUT_DIR/current-mac-cleanup.json"
 exit "$result"
}
trap cleanup_consumer EXIT
mkdir -m 700 -- "$GE_NATIVE_REPO" "$GE_NATIVE_DIR/tmp"
{ sw_vers; uname -m; } > "$GE_E2E_OUTPUT_DIR/runner-platform.txt"
cp "$GE_NATIVE_DIR/test-config.json" "$GE_E2E_OUTPUT_DIR/test-config.json"
export GE_NATIVE_WEBVIEW_ID
GE_NATIVE_WEBVIEW_ID=$(python3 - <<'PY'
import secrets
v=secrets.token_hex(16)
assert v != "0"*32
print(v)
PY
)
printf '%s\n' "$GE_NATIVE_WEBVIEW_ID" > "$GE_E2E_OUTPUT_DIR/test-webview-id.txt"
shasum -a 256 "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/test-binary-sha256.txt"

export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
git -C "$GE_NATIVE_REPO" init -b main
git -C "$GE_NATIVE_REPO" config user.name 'GitEverything Test'
git -C "$GE_NATIVE_REPO" config user.email test@example.invalid
git -C "$GE_NATIVE_REPO" config commit.gpgsign false
git -C "$GE_NATIVE_REPO" config core.autocrlf false
printf 'base\n' > "$GE_NATIVE_REPO/e2e-file.txt"
git -C "$GE_NATIVE_REPO" add e2e-file.txt
if test "${GE_MAC_CROSS_SUCCESSOR_REUSE:-}" = true; then
 GIT_AUTHOR_DATE='2026-12-30T04:35:49+00:00' GIT_COMMITTER_DATE='2026-12-30T04:35:49+00:00' git -C "$GE_NATIVE_REPO" commit -m 'fixture baseline'
 test "$(git -C "$GE_NATIVE_REPO" rev-parse HEAD)" = cadfe9e5698cb32c80f037811533b793f3404403
 printf 'changed\n' >> "$GE_NATIVE_REPO/e2e-file.txt"
 git -C "$GE_NATIVE_REPO" add -- e2e-file.txt
 GIT_AUTHOR_DATE='2026-12-30T04:36:07+00:00' GIT_COMMITTER_DATE='2026-12-30T04:36:07+00:00' git -C "$GE_NATIVE_REPO" commit -m 'E2E actual GUI commit'
 test "$(git -C "$GE_NATIVE_REPO" rev-parse HEAD)" = ef8877d7321df8e9a8ba5fe11dd31daae9fa7250
 test "$(git -C "$GE_NATIVE_REPO" write-tree)" = 942bfc1855f0a2bfe7e278d7756d7149da45057d
 test -z "$(git -C "$GE_NATIVE_REPO" status --porcelain)"
else
 git -C "$GE_NATIVE_REPO" commit -m 'fixture baseline'
 printf 'changed\n' >> "$GE_NATIVE_REPO/e2e-file.txt"
fi
export HOME="$GE_NATIVE_DIR/home" CFFIXED_USER_HOME="$GE_NATIVE_DIR/home"
export GD_SETTINGS_DIR="$GE_NATIVE_PROFILE" TAURI_WEBDRIVER_PORT=4444 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
start_app() {
  local label="$1" listener
  python3 -B "$helper" assert-stage > "$GE_E2E_OUTPUT_DIR/current-mac-pre-$label.json"
  # A listening port owned by anything besides the launched test app is a failure.
  if lsof -nP -iTCP:4444 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Test port already occupied"; return 1
  fi
  local git_dir
  git_dir=$(dirname "$(command -v git)")
  git_dir=$(cd "$git_dir" && pwd -P)
  test -n "$git_dir"
  env -i PATH="$git_dir:/usr/bin:/bin:/usr/sbin:/sbin" HOME="$GE_NATIVE_DIR/home" \
    CFFIXED_USER_HOME="$GE_NATIVE_DIR/home" GD_SETTINGS_DIR="$GE_NATIVE_PROFILE" \
    GE_NATIVE_WEBVIEW_ID="$GE_NATIVE_WEBVIEW_ID" TAURI_WEBDRIVER_PORT=4444 \
    TMPDIR="$GE_NATIVE_DIR/tmp" USER="$(id -un)" LOGNAME="$(id -un)" SHELL=/bin/bash \
    GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0 \
    LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/app-$label.log" 2>&1 &
  app_pid=$!
  app_label="$label"
  listener=""
  for _ in $(seq 1 150); do
    kill -0 "$app_pid" 2>/dev/null || { echo "Test app exited"; return 1; }
    listener=$(lsof -nP -a -p "$app_pid" -iTCP:4444 -sTCP:LISTEN -Fn 2>/dev/null | grep '^n' || true)
    if test -n "$listener"; then break; fi
    sleep .2
  done
  test "$listener" = 'n127.0.0.1:4444' || { echo "Embedded server not exclusively loopback"; return 1; }
  grep -Fx "GE_NATIVE_WEBVIEW_ID_APPLIED=$GE_NATIVE_WEBVIEW_ID" "$GE_E2E_OUTPUT_DIR/app-$label.log"
  python3 -B scripts/e2e-current-native-macos-seal.py pid "$app_pid" > "$GE_E2E_OUTPUT_DIR/actual-process-$label.json"
}
test ! -e "$GE_NATIVE_PROFILE/settings.json"
if test "${GE_MAC_CROSS_SUCCESSOR_REUSE:-}" != true; then
 start_app fresh
 node scripts/e2e-native-macos.mjs fresh
 stop_app
fi
# Seed only the documented real settings store in the already verified test
# profile to decouple Git GUI proof from native file picker/TCC automation.
# This does not count as Add/Open Folder picker coverage.
python3 - <<'PY'
import json, os, pathlib, datetime
root = pathlib.Path(os.environ["GE_NATIVE_PROFILE"])
directory = pathlib.Path(os.environ["GE_NATIVE_DIR"])
checkout = pathlib.Path(os.environ["GE_NATIVE_REPO"])
assert root.parent == directory and checkout == directory/"home"/"FixtureCheckout"
assert (checkout/".git").is_dir()
(root/"settings.json").write_text(json.dumps({"settings": {"recentRepos": [
    {"path": str(checkout), "name": "FixtureCheckout", "lastOpenedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}
]}}))
PY
if test "${GE_MAC_CROSS_SUCCESSOR_REUSE:-}" = true; then
 start_app continuation
 node scripts/e2e-native-macos.mjs continuation
else
 start_app seeded
 node scripts/e2e-native-macos.mjs seeded
fi
stop_app

