#!/usr/bin/env bash
# Actual signed AppImage extraction/run in the existing offline disposable
# container. Exactly one fresh profile and synthetic checkout per case process.
set -euo pipefail
test "${GE_PACKAGED_CONTAINER:-}" = offline-fixture
test "$(id -u)" = 0
test -d /packages/0.15.111 && test -d /evidence && test -w /evidence
test -f /case.py && test -f /ui-driver.py
test "${GE_UI_CASE:-}" != ""
case "$GE_UI_CASE" in *[!a-zA-Z0-9_-]*) exit 1;; esac
test -f /evidence/updater-signature-verification.json
root=$(mktemp -d /tmp/ge-packaged-ui.XXXXXX)
export GE_UI_ROOT="$root" GE_UI_EVIDENCE=/evidence
export HOME="$root/home" XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/runtime"
export LANG=C.UTF-8 LC_ALL=C.UTF-8 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL="$root/gitconfig" GIT_ALLOW_PROTOCOL=file
export GIT_TERMINAL_PROMPT=0 GH_PROMPT_DISABLED=1 GCM_INTERACTIVE=never
export GD_SETTINGS_DIR="$XDG_DATA_HOME/io.github.flowforever.gitdesktop" GE_UI_PROFILE="$XDG_DATA_HOME/io.github.flowforever.gitdesktop"
export GE_UI_REPO="$root/${GE_UI_REPO_NAME:-FixtureRepo}"
case "${GE_UI_REPO_NAME:-FixtureRepo}" in *[!a-zA-Z0-9_-]*) exit 1;; esac
mkdir -m 700 -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" "$GE_UI_PROFILE"
mkdir -m 700 "$root/tmp"
export TMPDIR="$root/tmp"
touch "$GIT_CONFIG_GLOBAL"
if test "$GE_UI_CASE" != core-open-restart; then
mkdir -m 700 "$GE_UI_REPO"
git -C "$GE_UI_REPO" init -b main
git -C "$GE_UI_REPO" config user.name 'GitEverything Test'
git -C "$GE_UI_REPO" config user.email test@example.invalid
git -C "$GE_UI_REPO" config commit.gpgsign false
git -C "$GE_UI_REPO" config core.autocrlf false
git -C "$GE_UI_REPO" commit --allow-empty -m 'fixture baseline'
fi

# Except the explicit fresh-profile case, register only the synthetic
# checkout in fixture settings. This does not prove native folder picking.
python3 - <<'PY'
import json,os,pathlib
root=pathlib.Path(os.environ["GE_UI_ROOT"])
repo=pathlib.Path(os.environ["GE_UI_REPO"])
assert repo.parent==root and (repo.is_dir() if os.environ["GE_UI_CASE"]!="core-open-restart" else not repo.exists())
profile=pathlib.Path(os.environ["GE_UI_PROFILE"])
settings={"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en","recentRepos":[{"path":str(repo),"name":repo.name,"lastOpenedAt":"2026-12-25T00:00:00Z"}]}
if os.environ["GE_UI_CASE"] in ("fresh-app","portable-delivery","core-open-restart"):settings["recentRepos"]=[]
p=profile/"settings.json"
assert not p.exists()
p.write_text(json.dumps({"settings":settings}),encoding="utf-8")
PY
python3 /case.py --seed
if test "$GE_UI_CASE" = core-mr-review-diff; then
  test -x /fixture-bin/glab
  export PATH="/fixture-bin:$PATH"
  export GITLAB_HOST=gitlab.e2e.test GITLAB_TOKEN=synthetic-e2e-token GLAB_CHECK_UPDATE=false
  export GLAB_CONFIG_DIR="$GE_UI_ROOT/glab-config" SSL_CERT_FILE="$GE_UI_ROOT/forge-tls/ca.pem" NO_PROXY='*'
  test "$(command -v glab)" = /fixture-bin/glab
  python3 /mr-fixture.py serve >/evidence/forge-server.log 2>&1 & forge_pid=$!
  cleanup_forge() { kill "$forge_pid" 2>/dev/null || true; wait "$forge_pid" 2>/dev/null || true; rm -rf -- "$GE_UI_ROOT/forge-tls"; }
  trap cleanup_forge EXIT
  for _ in $(seq 1 100); do
    kill -0 "$forge_pid" 2>/dev/null || exit 1
    test ! -f "$GE_UI_ROOT/forge-ready.json" || break
    sleep .1
  done
  test -f "$GE_UI_ROOT/forge-ready.json"
  python3 /case.py --preflight
fi
asset=GitDesktop-Flowforever-linux-x86_64.AppImage
mkdir "$root/release"
cp "/packages/0.15.111/$asset" "$root/release/app.AppImage"
# Bind exact copied bytes to previously authenticated release proof, not just
# file path. Do not change the signed input; extract AppImage on absent FUSE.
python3 - "$root/release/app.AppImage" <<'PY'
import json,sys,hashlib,pathlib
p=pathlib.Path(sys.argv[1])
proof=json.loads(pathlib.Path("/evidence/updater-signature-verification.json").read_text())
r=next(x for x in proof["releases"] if x["version"]=="0.15.111")
assert r["assets"][0]["payloadSignatureVerified"] is True
assert r["assets"][0]["trustedCommentSignatureVerified"] is True
# Verify the copy against the exact pinned download digest and size.
report=json.loads(pathlib.Path("/evidence/download.json").read_text())
a=next(a for a in next(r for r in report["releases"] if r["version"]=="0.15.111")["assets"] if a["name"].endswith(".AppImage"))
with p.open("rb") as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
assert a["digest"]=="sha256:"+digest and a["bytes"]==p.stat().st_size
pathlib.Path("/evidence/executed-package.json").write_text(json.dumps({"version":"0.15.111","asset":a,"scope":"actual extracted signed release, no FUSE or install claim"}))
PY
chmod u+x "$root/release/app.AppImage"
(cd "$root/release" && ./app.AppImage --appimage-extract > /evidence/extract-ui.log 2>&1)
test -x "$root/release/squashfs-root/AppRun"
# No host profile, real account, app rebuild, or external network.
if test "$GE_UI_CASE" = core-open-restart; then
  test "${GE_UI_AX_SCENARIO:-}" = core-open-restart
  dbus-run-session -- xvfb-run -a -s '-screen 0 1440x900x24' bash -c '
    set -euo pipefail
    openbox --sm-disable >/evidence/window-manager.log 2>&1 & wm=$!
    trap "kill \"$wm\" 2>/dev/null || true" EXIT
    python3 /case.py --first
    python3 /case.py --restored
  '
else
dbus-run-session -- xvfb-run -a -s '-screen 0 1440x900x24' bash -c '
set -euo pipefail
openbox --sm-disable >/evidence/window-manager.log 2>&1 & wm=$!
app=""
cleanup() {
  if test -n "$app"; then kill -TERM -- "-$app" 2>/dev/null || true; sleep 1; kill -KILL -- "-$app" 2>/dev/null || true; wait "$app" 2>/dev/null || true; fi
  kill "$wm" 2>/dev/null || true
}
trap cleanup EXIT
dir="$GE_UI_ROOT/release/squashfs-root"
setsid "$dir/AppRun" >/evidence/actual-app.log 2>&1 & app=$!
win=""
for _ in $(seq 1 100); do
  kill -0 "$app" 2>/dev/null || { echo "Actual package exited early"; exit 1; }
  for w in $(xdotool search --onlyvisible --name GitEverything 2>/dev/null || true); do
    pid=$(xdotool getwindowpid "$w"); exe=$(readlink -f "/proc/$pid/exe")
    case "$exe" in "$dir"/*)
      test "$(ps -p "$pid" -o pgid= | tr -d " ")" = "$app" || continue
      test -z "$win" || { echo "Multiple package windows before case"; exit 1; }
      win="$w"; export GE_UI_PID="$pid" GE_UI_EXE="$exe";;
    esac
  done
  test -z "$win" || break
  sleep .3
done
test -n "$win"
export GE_UI_WINDOW_ID="$win"
export GE_UI_PGID="$app"
xdotool windowactivate --sync "$win"
test "$(xdotool getactivewindow)" = "$win"
for _ in $(seq 1 40); do
  if pgrep -g "$app" -f WebKitWebProcess >/evidence/web-process-ui.txt; then break; fi
  kill -0 "$app"; sleep .25
done
test -s /evidence/web-process-ui.txt
python3 - <<PY
import pathlib,json,os,hashlib
p=pathlib.Path(os.environ["GE_UI_EXE"])
with p.open("rb") as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
pathlib.Path("/evidence/actual-window-identity.json").write_text(json.dumps({"pid":int(os.environ["GE_UI_PID"]),"window":int(os.environ["GE_UI_WINDOW_ID"]),"exe":str(p),"exeSha256":digest,"profile":os.environ["GE_UI_PROFILE"],"scope":"actual release AppRun window"}))
PY
# Visible native window/WebKit creation is not React readiness. Actual failed
# pilot first OCR was completely empty; wait for a rendered positive toolbar
# control BEFORE case input. Keep startup screenshots in separate directory
# so case-specific evidence filenames cannot collide.
mkdir /evidence/startup
if test "$GE_UI_CASE" = portable-delivery; then
  test "${GE_UI_AX_SCENARIO:-}" = portable-delivery
  python3 /case.py --ready
elif [[ "${GE_UI_AX_SCENARIO:-}" = core-* ]]; then
  case "$GE_UI_AX_SCENARIO" in
    core-git) test "$GE_UI_CASE" = GE-GIT-001 ;;
    core-repo) test "$GE_UI_CASE" = GE-REP-001 ;;
    core-worktree) test "$GE_UI_CASE" = GE-WT-001 ;;
    core-sync) test "$GE_UI_CASE" = GE-GIT-002 ;;
    core-sync-push) test "$GE_UI_CASE" = GE-GIT-002-push ;;
    core-sync-cancel) test "$GE_UI_CASE" = GE-GIT-002-conflict ;;

    core-local-diff) test "$GE_UI_CASE" = diff-core ;;
    core-mr-review-diff) test "$GE_UI_CASE" = core-mr-review-diff ;;
    *) exit 1 ;;
  esac
  python3 /case.py --ready
elif test "$GE_UI_CASE" = ax-navigation-probe; then
  test "${GE_UI_AX_SCENARIO:-}" = navigation-probe
  python3 /case.py --ready
else
python3 - <<'PYREADY'
import importlib.util,os,pathlib
spec=importlib.util.spec_from_file_location("external_ui","/ui-driver.py")
mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
d=mod.ExternalUIDriver(os.environ["GE_UI_WINDOW_ID"],os.environ["GE_UI_PID"],os.environ["GE_UI_EXE"],"/evidence/startup","startup")
d.wait_ready()
pathlib.Path("/evidence/startup/ready.json").write_text(__import__("json").dumps({"scope":"positive visible actual Repositories nav before first case input","observation":d.last}))
PYREADY
fi
python3 /case.py
if test "$GE_UI_CASE" = portable-delivery; then
  # The only qualifying exit is the actual WM close event issued by case.py.
  # The cleanup trap is for failures only, never evidence of normal quit.
  for _ in $(seq 1 180); do
    if ! kill -0 "$app" 2>/dev/null; then break; fi
    sleep .25
  done
  if kill -0 "$app" 2>/dev/null; then echo "Actual native window close did not exit app"; exit 1; fi
  code=0
  wait "$app" || code=$?
  export GE_UI_EXIT_WAIT_STATUS="$code"
  test "$code" = 0
  for _ in $(seq 1 80); do
    if ! kill -0 -- "-$app" 2>/dev/null; then break; fi
    sleep .25
  done
  if kill -0 -- "-$app" 2>/dev/null; then echo "Native app process group still running"; exit 1; fi
  app=""
  python3 /case.py --finish
fi
test -s /evidence/external-checks.jsonl
'
fi
python3 - <<'PY'
import json,os,pathlib
rows=[json.loads(l) for l in pathlib.Path("/evidence/external-checks.jsonl").read_text().splitlines()]
assert rows and len({(r["caseId"],r["check"]) for r in rows})==len(rows)
pathlib.Path("/evidence/external-ui-report.json").write_text(json.dumps({"schemaVersion":1,"platform":"linux","version":"0.15.111","caseLane":os.environ["GE_UI_CASE"],"sourceSha":os.environ["GITHUB_SHA"],"run":os.environ["GITHUB_RUN_ID"],"attempt":os.environ["GITHUB_RUN_ATTEMPT"],"scope":"actual signed package external UI subchecks; no admission","outcome":"subchecks-passed","baselineAdmission":False,"checks":rows},indent=2))
PY
if test "$GE_UI_CASE" = core-mr-review-diff; then cleanup_forge; trap - EXIT; fi
rm -rf "$root"
