#!/usr/bin/env bash
# Exact published signed 0.15.111 DMG runtime, external AX + targeted native
# keys only when the actual helper has existing permission. No TCC changes.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_OS:-}" = macOS && test "${GE_SIGNED_NATIVE_UI:-}" = global-app
python3 -B scripts/e2e-packaged-external-native-proof.py macos
root=$(mktemp -d "$RUNNER_TEMP/ge-signed-mac-ui.XXXXXX")
root=$(cd "$root" && pwd -P)
profile="$HOME/Library/Application Support/io.github.flowforever.gitdesktop"
out="$GE_E2E_OUTPUT_DIR"
test ! -e "$profile"
if pgrep -x gitdesktop-flowforever >/dev/null; then echo 'Existing app, refuse access'; exit 1; fi
app="$root/install/GitEverything.app"; mount="$root/mount"; repo="$root/FixtureRepo"
owns=false; mounted=false; app_pid=""
cleanup(){
  if test -n "$app_pid" && kill -0 "$app_pid" 2>/dev/null; then
    test "$(ps -p "$app_pid" -o comm=)" = "$GE_MAC_UI_BIN" || { echo 'Refuse unrelated PID'; return 1; }
    kill -TERM "$app_pid" 2>/dev/null || true
    for _ in $(seq 1 40); do if ! kill -0 "$app_pid" 2>/dev/null; then break; fi; sleep .25; done
    if kill -0 "$app_pid" 2>/dev/null; then echo 'Exact fixture app did not stop'; return 1; fi
    wait "$app_pid" 2>/dev/null || true
  fi
  if test "$mounted" = true; then hdiutil detach "$mount"; fi
  if test "$owns" = true; then rm -rf "$profile"; fi
  rm -rf "$root"
}
finish(){
  local rc=$?
  trap - EXIT
  set +e
  cleanup || rc=1
  if test "$rc" -ne 0; then
    python3 - "$out" <<'PYFAIL'
import json,os,pathlib,sys
out=pathlib.Path(sys.argv[1]);p=out/"external-ui-report.json"
if p.exists():
    report=json.loads(p.read_text())
    if report.get("outcome")=="blocked-native-permission-or-capability":sys.exit(0)
else:report={"platform":"macos","version":"0.15.111","sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"baselineAdmission":False}
rows=out/"external-checks.jsonl"
report["checks"]=[json.loads(l) for l in rows.read_text().splitlines()] if rows.exists() else []
report["outcome"]="failed"
p.write_text(json.dumps(report,indent=2))
PYFAIL
  fi
  exit "$rc"
}
trap finish EXIT
mkdir "$root/install" "$mount" "$repo" "$root/gh-config" "$root/glab-config"
mkdir -p "$profile";owns=true
unset GH_TOKEN GITHUB_TOKEN GITLAB_TOKEN GLAB_TOKEN GH_HOST GL_HOST GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
export GD_SETTINGS_DIR="$profile" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0
export GH_CONFIG_DIR="$root/gh-config" GLAB_CONFIG_DIR="$root/glab-config"
export HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1 ALL_PROXY=http://127.0.0.1:1 NO_PROXY=127.0.0.1,localhost
export GE_MAC_UI_ROOT="$root" GE_MAC_UI_BIN="$app/Contents/MacOS/gitdesktop-flowforever"
git -C "$repo" init -b main
git -C "$repo" -c user.name='GitEverything Test' -c user.email=test@example.invalid -c commit.gpgsign=false commit --allow-empty -m 'fixture baseline'
python3 - "$repo" "$profile" <<'PY'
import json,pathlib,sys
repo,profile=sys.argv[1:]
p=pathlib.Path(profile)/"settings.json"
p.write_text(json.dumps({"settings":{"recentRepos":[{"path":repo,"name":"FixtureRepo","lastOpenedAt":"2026-12-25T00:00:00Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}))
PY
asset="$GE_PACKAGED_DIR/0.15.111/GitDesktop-Flowforever-macos-universal.dmg"
python3 - "$asset" "$out" <<'PY'
import hashlib,json,pathlib,sys
asset=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2])
proof=json.loads((out/"native-ui-package-proof.json").read_text())
with asset.open("rb") as f:assert hashlib.file_digest(f,"sha256").hexdigest()==proof["asset"]["digest"][7:]
PY
hdiutil attach "$asset" -nobrowse -readonly -mountpoint "$mount" >"$out/mount-ui.log";mounted=true
test -d "$mount/GitEverything.app";ditto "$mount/GitEverything.app" "$app"
hdiutil detach "$mount" >>"$out/mount-ui.log";mounted=false
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")" = 0.15.111
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")" = gitdesktop-flowforever
codesign --verify --deep --strict "$app" >"$out/codesign-ui.log" 2>&1
# Compile only external test helper, never the signed production application.
swiftc test/e2e/packaged/signed-macos-external-ui.swift -o "$root/observe"
"$GE_MAC_UI_BIN" >"$out/actual-app-ui.log" 2>&1 & app_pid=$!
export GE_MAC_UI_PID="$app_pid"
ready=false
for _ in $(seq 1 120); do
  kill -0 "$app_pid" || { echo 'Exact signed app exited before UI';exit 1; }
  if "$root/observe" window >"$out/actual-window-identity.json" 2>/dev/null; then ready=true;break;fi
  sleep .25
done
test "$ready" = true
wid=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["window"])' "$out/actual-window-identity.json")
screencapture -x -l "$wid" "$out/actual-signed-app-start.png"
test -s "$out/actual-signed-app-start.png"
if ! "$root/observe" preflight >"$out/external-capability.json" 2>"$out/external-capability-error.log"; then
  python3 - "$out" <<'PY'
import json,pathlib,sys,os
out=pathlib.Path(sys.argv[1])
(out/"external-ui-report.json").write_text(json.dumps({"platform":"macos","version":"0.15.111","sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"blocked-native-permission-or-capability","checks":[],"baselineAdmission":False,"scope":"actual released package window observed; no AX/native input or Case admitted; existing permission not changed"},indent=2))
PY
  exit 1
fi
"$root/observe" activate >"$out/activation.json"
observe(){
  local label="$1" file="$2" seen=false
  for _ in $(seq 1 40);do
    if "$root/observe" observe "$label" >"$out/$file.json" 2>"$out/$file-error.log";then seen=true;break;fi
    sleep .3
  done
  if test "$seen" != true; then
    # Preserve actual owned window pixels after a failed lookup, independently
    # verifying it is still the exact original fixture window.
    if "$root/observe" window >"$out/$file-failure-window.json" 2>/dev/null; then
      local failure_id;failure_id=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["window"])' "$out/$file-failure-window.json")
      if test "$failure_id" = "$wid"; then screencapture -x -l "$wid" "$out/$file-failure.png"; fi
    fi
    return 1
  fi
  local id;id=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["window"])' "$out/$file.json")
  test "$id" = "$wid"
  screencapture -x -l "$wid" "$out/$file.png";test -s "$out/$file.png"
}
record(){
  python3 - "$out" "$1" "$2" "$3" <<'PY'
import hashlib,json,pathlib,sys
out=pathlib.Path(sys.argv[1]);case,check,stem=sys.argv[2:]
shot=out/(stem+".png")
r={"caseId":case,"check":check,"result":"observed-passed-subcheck","actualAX":json.loads((out/(stem+".json")).read_text()),"screenshot":shot.name,"screenshotSha256":hashlib.sha256(shot.read_bytes()).hexdigest(),"scope":"actual released package external AX/targeted native input, partial nonadmission"}
with (out/"external-checks.jsonl").open("a") as f:f.write(json.dumps(r)+"\n")
PY
}
wait_theme(){
  python3 - "$profile" "$1" <<'PY'
import json,pathlib,sys,time
p=pathlib.Path(sys.argv[1])/"settings.json";want=sys.argv[2]
deadline=time.monotonic()+20
while time.monotonic()<deadline:
    try:
        s=json.loads(p.read_text())["settings"]
        if s.get("theme")==want and s.get("analyticsEnabled") is False:break
    except (ValueError,OSError,KeyError):pass
    time.sleep(.25)
else:raise RuntimeError("Actual persisted theme missing")
PY
}
observe 'Repositories' 'ready-nav'
"$root/observe" press 'Repositories' >"$out/press-repositories.json"
observe 'Open repository' 'repositories-entry'
record GE-APP-001 'actual released visible Repositories opens from real accessibility control (seeded profile only)' repositories-entry
"$root/observe" focus-noneditable 'Open repository' >"$out/focus-before-help.json"
"$root/observe" key help >"$out/key-help.json"
observe 'Welcome to GitEverything' 'help-article'
record GE-APP-010 'actual targeted native F1 opens visible guide article (search control not verified)' help-article
# #81 actual Help remained visible after Cmd+, despite a posted key receipt.
# Return through the already verified real Repositories tab and independently
# prove the same owned, named noneditable focus before the settings shortcut.
"$root/observe" press 'Repositories' >"$out/press-repositories-before-settings.json" 2>"$out/press-repositories-before-settings-error.log"
observe 'Open repository' 'repositories-before-settings'
"$root/observe" focus-noneditable 'Open repository' >"$out/focus-before-settings.json" 2>"$out/focus-before-settings-error.log"
"$root/observe" key settings >"$out/key-settings.json"
## Cmd+, is asynchronous. Observe the same unique actionable rail control before one press.
observe 'Appearance' 'settings-appearance-ready'
"$root/observe" press 'Appearance' >"$out/press-appearance.json" 2>"$out/press-appearance-error.log"
# The release has both a title and named group with this label. Require the
# unique native actionable button instead; do not click pixels or a generic group.
observe 'Dark' 'settings-color'
"$root/observe" activate-theme 'Dark' >"$out/activate-dark.json" 2>"$out/activate-dark-error.log";wait_theme dark
observe 'Dark' 'settings-dark'
record GE-APP-007 'actual AX Dark selection persists in signed production profile' settings-dark
"$root/observe" activate-theme 'Light' >"$out/activate-light.json" 2>"$out/activate-light-error.log";wait_theme light
observe 'Light' 'settings-light'
record GE-APP-007 'actual AX Light selection restores durable preference' settings-light
"$root/observe" focus-noneditable 'Light' >"$out/focus-before-repositories.json"
"$root/observe" key repositories >"$out/key-repositories.json"
observe 'Open repository' 'repositories-return'
record GE-APP-004 'actual targeted native shortcut returns from Settings to visible Repositories' repositories-return
python3 - "$out" <<'PY'
import json,os,pathlib,sys
out=pathlib.Path(sys.argv[1]);rows=[json.loads(l) for l in (out/"external-checks.jsonl").read_text().splitlines()]
(out/"external-ui-report.json").write_text(json.dumps({"schemaVersion":1,"platform":"macos","version":"0.15.111","sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"outcome":"subchecks-passed","baselineAdmission":False,"checks":rows},indent=2))
PY
