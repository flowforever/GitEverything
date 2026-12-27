#!/usr/bin/env bash
# Actual published signed package ExternalUIDriver only. Parent authenticated
# genuine synthetic CLI under private TLS/hosts namespace before launch.
set -euo pipefail
test "${GE_PACKAGED_CONTAINER:-}" = offline-fixture
case "${GE_FORGE_LANE:-}" in watch|mywork|mr-core) ;; *) exit 1;; esac
test -d "$GE_PACKAGED_ROOT" -a -d "$GE_UI_REPO"
test -f "$GE_FORGE_SCRIPT_DIR/e2e-packaged-ui-driver.py"
test -f "$GE_FORGE_SCRIPT_DIR/e2e-packaged-forge-ui-candidate.py"
test -f /evidence/updater-signature-verification.json -a -f /evidence/download.json
mkdir -m700 "$XDG_RUNTIME_DIR" "$GD_SETTINGS_DIR"
python3 - <<'PY'
import json,os,pathlib
p=pathlib.Path(os.environ["GD_SETTINGS_DIR"])/"settings.json"
assert not p.exists()
# Only safety/locale preferences in new profile. Never seed watched URLs,
# queues, account data, repo navigation, review or application test state.
settings={"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}
if os.environ["GE_FORGE_LANE"]=="mr-core":
    repo=pathlib.Path(os.environ["GE_UI_REPO"]);root=pathlib.Path(os.environ["GE_PACKAGED_ROOT"])
    assert repo.resolve(strict=True)==repo and repo.is_relative_to(root) and repo.name=="FixtureCheckout"
    settings["recentRepos"]=[{"path":str(repo),"name":"FixtureCheckout","lastOpenedAt":"2026-01-01T00:00:00Z"}]
p.write_text(json.dumps({"settings":settings}))
PY
asset=GitDesktop-Flowforever-linux-x86_64.AppImage
mkdir "$GE_PACKAGED_ROOT/release"
cp "/packages/0.15.111/$asset" "$GE_PACKAGED_ROOT/release/app.AppImage"
python3 - "$GE_PACKAGED_ROOT/release/app.AppImage" <<'PY'
import pathlib,json,hashlib,sys
p=pathlib.Path(sys.argv[1])
proof=json.loads(pathlib.Path("/evidence/updater-signature-verification.json").read_text())
r=next(x for x in proof["releases"] if x["version"]=="0.15.111")
assert r["assets"][0]["payloadSignatureVerified"] is True and r["assets"][0]["trustedCommentSignatureVerified"] is True
report=json.loads(pathlib.Path("/evidence/download.json").read_text())
a=next(a for a in next(r for r in report["releases"] if r["version"]=="0.15.111")["assets"] if a["name"].endswith(".AppImage"))
with p.open("rb") as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
assert a["digest"]=="sha256:"+digest and a["bytes"]==p.stat().st_size
pathlib.Path("/evidence/executed-forge-package.json").write_text(json.dumps({"version":"0.15.111","asset":a,"scope":"actual extracted signed release, no FUSE or install claim"}))
PY
chmod u+x "$GE_PACKAGED_ROOT/release/app.AppImage"
(cd "$GE_PACKAGED_ROOT/release" && ./app.AppImage --appimage-extract >/evidence/extract-forge.log 2>&1)
dbus-run-session -- xvfb-run -a -s '-screen 0 1440x900x24' bash -c '
set -euo pipefail
openbox --sm-disable >/evidence/forge-window-manager.log 2>&1 & wm=$!
app=""
cleanup(){
  if test -n "$app"; then kill -TERM -- "-$app" 2>/dev/null || true; sleep .5; kill -KILL -- "-$app" 2>/dev/null || true; wait "$app" 2>/dev/null || true; fi
  kill "$wm" 2>/dev/null || true
}
trap cleanup EXIT
dir="$GE_PACKAGED_ROOT/release/squashfs-root"
if test "$GE_FORGE_LANE" = mr-core -o "$GE_FORGE_LANE" = watch -o "$GE_FORGE_LANE" = mywork; then
  export NO_AT_BRIDGE=0
  # Same private D-Bus session; request the normal AT-SPI bus before launch.
  gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.a11y.Bus.GetAddress >/evidence/forge-ax-bus.txt
fi
setsid "$dir/AppRun" >/evidence/forge-actual-app.log 2>&1 & app=$!
win=""
for _ in $(seq 1 100); do
  kill -0 "$app"
  for w in $(xdotool search --onlyvisible --name GitEverything 2>/dev/null || true); do
    pid=$(xdotool getwindowpid "$w"); exe=$(readlink -f "/proc/$pid/exe")
    case "$exe" in "$dir"/*)
      test "$(ps -p "$pid" -o pgid= | tr -d " ")" = "$app" || continue
      test -z "$win"
      win="$w"; export GE_UI_PID="$pid" GE_UI_EXE="$exe";;
    esac
  done
  test -z "$win" || break
  sleep .3
done
test -n "$win"; export GE_UI_WINDOW_ID="$win"
xdotool windowactivate --sync "$win"; test "$(xdotool getactivewindow)" = "$win"
python3 - <<PY
import pathlib,json,os,hashlib
p=pathlib.Path(os.environ["GE_UI_EXE"])
with p.open("rb") as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
pathlib.Path("/evidence/actual-forge-window.json").write_text(json.dumps({"pid":int(os.environ["GE_UI_PID"]),"window":int(os.environ["GE_UI_WINDOW_ID"]),"exe":str(p),"exeSha256":digest}))
PY
python3 "$GE_FORGE_SCRIPT_DIR/e2e-packaged-forge-ui-candidate.py" "$GE_FORGE_LANE"
test -s /evidence/external-checks.jsonl
'
