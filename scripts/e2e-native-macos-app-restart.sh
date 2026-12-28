#!/usr/bin/env bash
# Exact reusable native Mac fresh profile; no build, no TCC/permissions, no
# pre-seeded settings. Close only by exact owned native Cmd+Q (validated signed delivery helper pattern).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_ENVIRONMENT:-}" = github-hosted && test "${RUNNER_OS:-}" = macOS
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything && test "${GITHUB_REF:-}" = refs/heads/test/e2e-native-functional-frozen && test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${GE_FROZEN_DESKTOP_SCENARIO:-}" = desktop-app-restart && test "${GE_MAC_RUNTIME_REUSE_PILOT:-}" = true
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}"; test -n "${RUNNER_TEMP:-}"
umask 077
export GE_NATIVE_DIR
GE_NATIVE_DIR=$(mktemp -d "$RUNNER_TEMP/ge-native-mac.XXXXXX")
GE_NATIVE_DIR=$(cd "$GE_NATIVE_DIR" && pwd -P)
export GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop" GE_NATIVE_PROFILE="$GE_NATIVE_DIR/profile"
export GE_E2E_OUTPUT_DIR="$RUNNER_TEMP/ge-native-frozen-macos-desktop-app-restart-evidence"
test ! -e "$GE_E2E_OUTPUT_DIR"
mkdir -p "$GE_E2E_OUTPUT_DIR" "$GE_NATIVE_PROFILE" "$GE_NATIVE_DIR/home"
app_pid=""; duplicate_pid=""; clean_exits=0
owned() { test "$(ps -p "$1" -o comm=)" = "$GE_NATIVE_BIN"; }
stop_owned() { local p="$1"; if test -n "$p" && kill -0 "$p" 2>/dev/null; then owned "$p" || return 1; kill -TERM "$p"; for _ in $(seq 1 50); do kill -0 "$p" 2>/dev/null || break; sleep .1; done; if kill -0 "$p" 2>/dev/null; then owned "$p" || return 1; kill -KILL "$p"; fi; wait "$p" 2>/dev/null || true; fi; }
cleanup() {
 local status=$?
 stop_owned "$duplicate_pid" || return 1
 stop_owned "$app_pid" || return 1
 test "$(dirname "$GE_NATIVE_DIR")" = "$(cd "$RUNNER_TEMP" && pwd -P)" || return 1
 rm -rf -- "$GE_NATIVE_DIR"; test ! -e "$GE_NATIVE_DIR"
 GE_RESTART_CLEAN_EXITS="$clean_exits" GE_RESTART_STATUS="$status" python3 -c 'import json,os; print(json.dumps({"root":os.environ["GE_NATIVE_DIR"],"removed":True,"cleanExits":int(os.environ["GE_RESTART_CLEAN_EXITS"]),"scenarioStatus":int(os.environ["GE_RESTART_STATUS"])}))' > "$GE_E2E_OUTPUT_DIR/restart-cleanup.json"
 return "$status"
}
trap cleanup EXIT
python3 scripts/e2e-native-macos-app-restart-frozen.py stage "$RUNNER_TEMP/ge-frozen-desktop-input-macos" "$GE_NATIVE_DIR" "$GE_E2E_OUTPUT_DIR"
export GE_FROZEN_DESKTOP_RUNTIME=1
export HOME="$GE_NATIVE_DIR/home" CFFIXED_USER_HOME="$GE_NATIVE_DIR/home"
export GH_CONFIG_DIR="$GE_NATIVE_DIR/gh-config" GLAB_CONFIG_DIR="$GE_NATIVE_DIR/glab-config"
mkdir -m 700 "$GH_CONFIG_DIR" "$GLAB_CONFIG_DIR"
unset GH_TOKEN GITHUB_TOKEN GH_ENTERPRISE_TOKEN GITHUB_ENTERPRISE_TOKEN GITLAB_TOKEN GLAB_TOKEN GITLAB_ACCESS_TOKEN GLAB_ACCESS_TOKEN GITHUB_PAT GH_HOST GL_HOST GH_REPO GH_DEBUG GITLAB_HOST GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_CONFIG GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT GIT_CONFIG_SYSTEM
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
export GIT_AUTHOR_NAME='GitEverything Test' GIT_COMMITTER_NAME='GitEverything Test' GIT_AUTHOR_EMAIL=test@example.invalid GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never GH_PROMPT_DISABLED=1 HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1 ALL_PROXY=http://127.0.0.1:1 NO_PROXY=127.0.0.1,localhost
export GD_SETTINGS_DIR="$GE_NATIVE_PROFILE" TAURI_WEBDRIVER_PORT=4444 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
helper="$GE_NATIVE_DIR/native-owned-quit"
swiftc test/e2e/native/macos-owned-restart-quit.swift -o "$helper" > "$GE_E2E_OUTPUT_DIR/native-quit-helper-build.log" 2>&1
test -x "$helper"
new_id() { python3 -c 'import secrets; print(secrets.token_hex(16))'; }
process_ids() { ps -axo pid=,comm= | awk -v b="$GE_NATIVE_BIN" '{p=$1; sub(/^[[:space:]]*[0-9]+[[:space:]]+/,""); if($0==b)print p}'; }
start() {
 local label="$1" listener digest
 test -z "$(process_ids)"; if lsof -nP -iTCP:4444 -sTCP:LISTEN >/dev/null 2>&1; then echo 'Foreign listener'; return 1; fi
 export GE_NATIVE_WEBVIEW_ID; GE_NATIVE_WEBVIEW_ID=$(new_id)
 "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/app-$label.log" 2>&1 & app_pid=$!
 export GE_NATIVE_PID="$app_pid"
 for _ in $(seq 1 150); do
  kill -0 "$app_pid" 2>/dev/null || return 1
  listener=$(lsof -nP -a -p "$app_pid" -iTCP:4444 -sTCP:LISTEN -Fn 2>/dev/null | grep '^n' || true)
  test -z "$listener" || break
  sleep .2
 done
 test "$listener" = 'n127.0.0.1:4444'; owned "$app_pid"; test "$(process_ids)" = "$app_pid"
 grep -Fx "GE_NATIVE_RUNTIME_PROFILE_APPLIED=$GE_NATIVE_PROFILE" "$GE_E2E_OUTPUT_DIR/app-$label.log"
 grep -Fx "GE_NATIVE_WEBVIEW_ID_APPLIED=$GE_NATIVE_WEBVIEW_ID" "$GE_E2E_OUTPUT_DIR/app-$label.log"
 digest=$(shasum -a 256 "$GE_NATIVE_BIN" | cut -d ' ' -f1)
 test "$digest" = "$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["historicalBuild"]["binarySha256"])' "$GE_E2E_OUTPUT_DIR/frozen-desktop-provenance.json")"
 printf '{"pid":%s,"sha256":"%s","webview":"%s"}\n' "$app_pid" "$digest" "$GE_NATIVE_WEBVIEW_ID" > "$GE_E2E_OUTPUT_DIR/runtime-$label.json"
}
normal_close() {
 local label="$1" p="$app_pid"
 node scripts/e2e-native-macos-app-restart.mjs "close-$label"
 export GE_NATIVE_QUIT_VIEWPORT_JSON
 GE_NATIVE_QUIT_VIEWPORT_JSON=$(python3 -c 'import json,sys;print(json.dumps(json.load(open(sys.argv[1]))["viewport"],separators=(",",":")))' "$GE_E2E_OUTPUT_DIR/close-$label.json")
 "$helper" window > "$GE_E2E_OUTPUT_DIR/native-window-$label.json"
 local window; window=$(python3 -c 'import json,sys;x=json.load(open(sys.argv[1])); assert type(x["window"]) is int and x["window"]>0;print(x["window"])' "$GE_E2E_OUTPUT_DIR/native-window-$label.json")
 "$helper" ready "$window" > "$GE_E2E_OUTPUT_DIR/native-ready-$label.json"
 "$helper" quit "$window" > "$GE_E2E_OUTPUT_DIR/native-quit-$label.json"
 for _ in $(seq 1 100); do kill -0 "$p" 2>/dev/null || break; sleep .2; done
 if kill -0 "$p" 2>/dev/null; then echo 'Actual native window close did not exit; no passing forced quit'; return 1; fi
 wait "$p" # normal exit code zero required, not signal/crash
 "$helper" retired "$window" > "$GE_E2E_OUTPUT_DIR/native-retired-$label.json"
 test -z "$(process_ids)"; if lsof -nP -iTCP:4444 -sTCP:LISTEN >/dev/null 2>&1; then return 1; fi
 printf '{"pid":%s,"exit":0,"noListener":true,"forced":false}\n' "$p" > "$GE_E2E_OUTPUT_DIR/exit-$label.json"
 clean_exits=$((clean_exits+1)); app_pid=""
}
test -z "$(ls -A "$GE_NATIVE_PROFILE")"; test ! -e "$HOME/FreshLifecycleRepo"
start first
node scripts/e2e-native-macos-app-restart.mjs first
# Real duplicate launch of exact same isolated binary/profile, separate WK
# identity, no user paths; single-instance plugin must reject secondary.
primary="$app_pid"
GE_NATIVE_WEBVIEW_ID="$(new_id)" "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/app-duplicate.log" 2>&1 & duplicate_pid=$!
child="$duplicate_pid"
for _ in $(seq 1 100); do kill -0 "$child" 2>/dev/null || break; sleep .2; done
if kill -0 "$child" 2>/dev/null; then echo 'Secondary actual process remained; no pass'; exit 1; fi
wait "$child"; duplicate_pid=""
owned "$primary"; test "$(process_ids)" = "$primary"
test "$(lsof -nP -a -p "$primary" -iTCP:4444 -sTCP:LISTEN -Fn | grep '^n')" = 'n127.0.0.1:4444'
printf '{"primary":%s,"child":%s,"exit":0,"onlyPrimary":true,"listener":"127.0.0.1:4444"}\n' "$primary" "$child" > "$GE_E2E_OUTPUT_DIR/duplicate.json"
normal_close first
test -f "$GE_NATIVE_PROFILE/settings.json"; test -d "$HOME/FreshLifecycleRepo/.git"
# Same actual profile, no seed, new process and isolated WK identity.
start restored
node scripts/e2e-native-macos-app-restart.mjs restored
normal_close restored
