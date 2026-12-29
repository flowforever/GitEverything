#!/usr/bin/env bash
# Non-admitting optional reusable Mac binary, actual unchanged scenario driver.
# No native-picker or signed DMG claim; no TCC, permissions or OS changes.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_OS:-}" = macOS
test -n "${RUNNER_TEMP:-}"
test "${GE_MAC_RUNTIME_REUSE_PILOT:-}" = true
test "${GITHUB_REF:-}" = refs/heads/test/e2e-native-functional-frozen
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}"
case "${GE_FROZEN_DESKTOP_SCENARIO:-}" in core|desktop-branch-history|desktop-stash-complete|desktop-worktree-cross-repo|desktop-global-worktrees|desktop-diagnostics|desktop-sync-failure|desktop-worktree-follow|desktop-repo-menu|desktop-diagnostics-export|desktop-security-preview|desktop-repo-external|desktop-repo-file-manager|desktop-app-profile-batch|desktop-preferences|desktop-repo-edge-native|desktop-repo-clone-macos|desktop-repo-ingress-macos|desktop-repo-clipboard|desktop-tools-local-task) ;; *) exit 1;; esac
umask 077
export GE_NATIVE_DIR
GE_NATIVE_DIR=$(mktemp -d "$RUNNER_TEMP/ge-native-mac.XXXXXX")
GE_NATIVE_DIR=$(cd "$GE_NATIVE_DIR" && pwd -P)
export GE_NATIVE_REPO="$GE_NATIVE_DIR/home/FixtureCheckout"
export GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop"
export GE_NATIVE_PROFILE="$GE_NATIVE_DIR/profile"
export GE_E2E_OUTPUT_DIR="${GE_E2E_OUTPUT_DIR:-$RUNNER_TEMP/ge-native-mac-evidence}"
overlay="$GE_NATIVE_DIR/source"
source_root="$PWD"
mkdir -p "$GE_E2E_OUTPUT_DIR" "$GE_NATIVE_REPO" "$GE_NATIVE_PROFILE" "$GE_NATIVE_DIR/home"
{ sw_vers; uname -m; } > "$GE_E2E_OUTPUT_DIR/runner-platform.txt"
app_pid=""
app_launched=0
stop_app() {
  if test -n "$app_pid"; then
    if kill -0 "$app_pid" 2>/dev/null; then
      test "$(ps -p "$app_pid" -o comm=)" = "$GE_NATIVE_BIN" || { echo "Unexpected child executable"; return 1; }
      kill -TERM "$app_pid" 2>/dev/null || true
    fi
    for _ in $(seq 1 50); do
      if ! kill -0 "$app_pid" 2>/dev/null; then break; fi
      sleep .1
    done
    if kill -0 "$app_pid" 2>/dev/null; then
      test "$(ps -p "$app_pid" -o comm=)" = "$GE_NATIVE_BIN" || { echo "Unexpected child executable"; return 1; }
      kill -KILL "$app_pid" 2>/dev/null || true
    fi
    wait "$app_pid" 2>/dev/null || true
    app_pid=""
  fi
}
cleanup() {
  stop_app || return 1
  rm -rf -- "$GE_NATIVE_DIR"
  if test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-app-profile-batch; then
    test ! -e "$GE_NATIVE_DIR"
    GE_APP_PROFILE_LAUNCHED="$app_launched" python3 -c 'import json,os; print(json.dumps({"mode":os.environ["GE_APP_PROFILE_MODE"],"root":os.environ["GE_NATIVE_DIR"],"removedExactFixture":True,"ownedAppExited":os.environ["GE_APP_PROFILE_LAUNCHED"]=="1"}))' > "$GE_E2E_OUTPUT_DIR/desktop-profile-cleanup.json"
  fi
}
trap cleanup EXIT
# The separately authenticated exact historical artifact is staged without
# a source overlay, package compilation, or producer credentials.
python3 scripts/e2e-native-frozen-desktop.py stage macos "$RUNNER_TEMP/ge-frozen-desktop-input-macos" "$GE_NATIVE_DIR" "$GE_E2E_OUTPUT_DIR"
export GE_FROZEN_DESKTOP_RUNTIME=1
export GE_NATIVE_WEBVIEW_ID
GE_NATIVE_WEBVIEW_ID=$(python3 -c 'import secrets; print(secrets.token_hex(16))')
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
git -C "$GE_NATIVE_REPO" commit -m 'fixture baseline'
printf 'changed\n' >> "$GE_NATIVE_REPO/e2e-file.txt"
if test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-worktree-cross-repo; then
  node scripts/e2e-native-desktop-cross-worktree-fixtures.mjs
fi
if test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-global-worktrees; then
  node scripts/e2e-native-desktop-global-worktrees.mjs
fi
export HOME="$GE_NATIVE_DIR/home" CFFIXED_USER_HOME="$GE_NATIVE_DIR/home"
export GH_CONFIG_DIR="$GE_NATIVE_DIR/gh-config" GLAB_CONFIG_DIR="$GE_NATIVE_DIR/glab-config"
mkdir -m 700 "$GH_CONFIG_DIR" "$GLAB_CONFIG_DIR"
unset GH_TOKEN GITHUB_TOKEN GH_ENTERPRISE_TOKEN GITHUB_ENTERPRISE_TOKEN GITLAB_TOKEN GLAB_TOKEN GITLAB_ACCESS_TOKEN GLAB_ACCESS_TOKEN GITHUB_PAT GH_HOST GL_HOST GH_REPO GH_DEBUG GITLAB_HOST GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_CONFIG GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT
export GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never GH_PROMPT_DISABLED=1 HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1 ALL_PROXY=http://127.0.0.1:1 NO_PROXY=127.0.0.1,localhost
export GD_SETTINGS_DIR="$GE_NATIVE_PROFILE" TAURI_WEBDRIVER_PORT=4444 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
start_app() {
  local label="$1" listener
  # A listening port owned by anything besides the launched test app is a failure.
  if lsof -nP -iTCP:4444 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Test port already occupied"; return 1
  fi
  "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/app-$label.log" 2>&1 &
  app_pid=$!
  app_launched=1
  listener=""
  for _ in $(seq 1 150); do
    kill -0 "$app_pid" 2>/dev/null || { echo "Test app exited"; return 1; }
    listener=$(lsof -nP -a -p "$app_pid" -iTCP:4444 -sTCP:LISTEN -Fn 2>/dev/null | grep '^n' || true)
    if test -n "$listener"; then break; fi
    sleep .2
  done
  test "$listener" = 'n127.0.0.1:4444' || { echo "Embedded server not exclusively loopback"; return 1; }
  test "$(ps -p "$app_pid" -o comm=)" = "$GE_NATIVE_BIN" || { echo "Unexpected child executable"; return 1; }
  if test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-stash-complete || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-diagnostics || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-global-worktrees || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-diagnostics-export || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-repo-menu || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-repo-external || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-repo-file-manager || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-app-profile-batch || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-repo-edge-native || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-repo-clone-macos || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-repo-ingress-macos || test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-tools-local-task; then
    # Bind scoped native input helper to this exact app process; only this
    # hosted case will consume the PID, never other desktop scenarios.
    export GE_NATIVE_PID="$app_pid"
  fi
  grep -Fx "GE_NATIVE_WEBVIEW_ID_APPLIED=$GE_NATIVE_WEBVIEW_ID" "$GE_E2E_OUTPUT_DIR/app-$label.log"
  grep -Fx "GE_NATIVE_RUNTIME_PROFILE_APPLIED=$GE_NATIVE_PROFILE" "$GE_E2E_OUTPUT_DIR/app-$label.log"
  local digest; digest=$(shasum -a 256 "$GE_NATIVE_BIN" | cut -d " " -f1)
  test "$digest" = "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["historicalBuild"]["binarySha256"])' "$GE_E2E_OUTPUT_DIR/frozen-desktop-provenance.json")"
  printf '{"pid":%s,"sha256":"%s","listener":"127.0.0.1:4444"}\n' "$app_pid" "$digest" > "$GE_E2E_OUTPUT_DIR/runtime-identity-$label.json"
}
test ! -e "$GE_NATIVE_PROFILE/settings.json"
case "$GE_NATIVE_DESKTOP_GIT_SCENARIO" in
  desktop-repo-ingress-macos)
    start_app fresh
    node scripts/e2e-native-macos.mjs fresh
    stop_app
    exit 0 ;;
  desktop-repo-menu)
    node scripts/e2e-native-desktop-repo-menu.mjs seed
    start_app seeded
    node scripts/e2e-native-desktop-repo-menu.mjs run
    stop_app
    exit 0 ;;
  desktop-repo-edge-native)
    unset GIT_CONFIG_SYSTEM
    node scripts/e2e-native-owned-edge-host.mjs seed
    start_app seeded
    node scripts/e2e-native-owned-edge-host.mjs run
    stop_app
    exit 0 ;;
  desktop-repo-file-manager)
    unset GIT_CONFIG_SYSTEM
    node scripts/e2e-native-desktop-file-manager.mjs seed
    start_app seeded
    node scripts/e2e-native-desktop-file-manager.mjs run
    stop_app
    exit 0 ;;
  desktop-repo-external)
    unset GIT_CONFIG_SYSTEM
    node scripts/e2e-native-desktop-external-dispatch.mjs seed
    start_app seeded
    node scripts/e2e-native-desktop-external-dispatch.mjs run
    stop_app
    exit 0 ;;
  desktop-app-profile-batch)
    unset GIT_CONFIG_SYSTEM
    node scripts/e2e-native-desktop-app-profile.mjs seed
    start_app seeded
    node scripts/e2e-native-desktop-app-profile.mjs run
    stop_app
    exit 0 ;;
  desktop-security-preview)
    node scripts/e2e-native-desktop-security-preview.mjs --seed ;;
  desktop-sync-failure|desktop-worktree-follow|desktop-diagnostics-export|desktop-repo-clone-macos) ;;
  *) start_app fresh; node scripts/e2e-native-macos.mjs fresh; stop_app ;;
esac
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
recent = [{"path": str(checkout), "name": "FixtureCheckout", "lastOpenedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}]
if os.environ.get("GE_NATIVE_DESKTOP_GIT_SCENARIO") in ("desktop-worktree-cross-repo","desktop-global-worktrees"):
    second=directory/"desktop-worktrees"/"home"/"FixtureCheckout"
    assert second.resolve()==second and (second/".git").is_dir()
    # Deliberately same name, independent full path. Registration is a fixture
    # only; actual Repo card selection + Create/Open are the user actions.
    recent.append({"path":str(second),"name":"FixtureCheckout","lastOpenedAt":datetime.datetime.now(datetime.timezone.utc).isoformat()})
(root/"settings.json").write_text(json.dumps({"settings":{"recentRepos":recent}}))
PY
start_app seeded
node scripts/e2e-native-macos.mjs seeded
stop_app
