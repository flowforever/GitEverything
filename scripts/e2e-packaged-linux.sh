#!/usr/bin/env bash
# Run exact previously published Linux AppImages inside a fresh offline
# disposable container. Extract-and-run is the AppImage equivalent on
# hosted containers without FUSE: no claim of FUSE, physical, or OS install.
set -euo pipefail
test "${GE_PACKAGED_CONTAINER:-}" = 'offline-fixture'
test -d /packages/0.15.110 && test -d /packages/0.15.111
test -d /evidence && test -w /evidence
test "$(id -u)" -eq 0
# Abort if the isolated profile could collide with anything.
root=$(mktemp -d /tmp/ge-packaged-fixture.XXXXXX)
export HOME="$root/home"
export XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/runtime"
export LANG=C.UTF-8 LC_ALL=C.UTF-8
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
export GD_SETTINGS_DIR="$XDG_DATA_HOME/io.github.flowforever.gitdesktop"
mkdir -m 700 -p "$HOME" "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME" "$XDG_RUNTIME_DIR" "$GD_SETTINGS_DIR"
repo="$root/FixtureRepo"
mkdir "$repo"
git -C "$repo" init -b main
git -C "$repo" -c user.name='GitEverything Test' -c user.email=test@example.invalid -c commit.gpgsign=false commit --allow-empty -m 'fixture baseline'
export GE_PACKAGED_FIXTURE_REPO="$repo" GE_PACKAGED_ROOT="$root"
# Simulated old profile; explicit analytics opt-out, never read user data.
python3 - <<'PY'
import json,os,pathlib
p=pathlib.Path(os.environ["GD_SETTINGS_DIR"])/"settings.json"
p.write_text(json.dumps({"settings":{"recentRepos":[{"path":os.environ["GE_PACKAGED_FIXTURE_REPO"],"name":"FixtureRepo","lastOpenedAt":"2026-12-25T00:00:00Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}))
PY
# Extraction under an exact synthetic root; signed payload is not modified.
asset=GitDesktop-Flowforever-linux-x86_64.AppImage
for ver in 0.15.110 0.15.111; do
  dir="$root/$ver"; mkdir "$dir"
  cp "/packages/$ver/$asset" "$dir/app.AppImage"
  chmod u+x "$dir/app.AppImage"
  (cd "$dir" && ./app.AppImage --appimage-extract >"/evidence/extract-$ver.log" 2>&1)
  test -x "$dir/squashfs-root/AppRun"
done
export GE_PACKAGE_EVIDENCE=/evidence
cat /etc/os-release > /evidence/os-release.txt
uname -m > /evidence/architecture.txt
# Use the real OS window manager, same display but no simultaneous app
# processes. Start/stop only the created fixture process group.
dbus-run-session -- xvfb-run -a -s '-screen 0 1440x900x24' bash -c '
  set -euo pipefail
  openbox --sm-disable >/evidence/window-manager.log 2>&1 & wm=$!
  app=""
  cleanup() {
    if test -n "$app"; then kill -TERM -- "-$app" 2>/dev/null || true; sleep .5; kill -KILL -- "-$app" 2>/dev/null || true; wait "$app" 2>/dev/null || true; fi
    kill "$wm" 2>/dev/null || true
  }
  trap cleanup EXIT
  for ver in 0.15.110 0.15.111; do
    dir="$GE_PACKAGED_ROOT/$ver/squashfs-root"
    setsid "$dir/AppRun" >"/evidence/app-$ver.log" 2>&1 & app=$!
    found=""
    for _ in $(seq 1 80); do
      kill -0 "$app" 2>/dev/null || { echo "App exited early"; exit 1; }
      win=$(xdotool search --onlyvisible --name "^GitEverything$" 2>/dev/null | head -n1 || true)
      if test -n "$win"; then
        pid=$(xdotool getwindowpid "$win")
        exe=$(readlink -f "/proc/$pid/exe")
        case "$exe" in "$dir"/*) found="$win"; break;; esac
      fi
      sleep .5
    done
    test -n "$found" || { echo "No visible GitEverything window for exact artifact"; exit 1; }
    sleep 20
    kill -0 "$app"
    pgrep -g "$app" -f WebKitWebProcess >"/evidence/web-process-$ver.txt"
    test -s "/evidence/web-process-$ver.txt"
    if grep -Eqi "Could not create default EGL display|EGL_BAD_PARAMETER|Failed to create EGL display" "/evidence/app-$ver.log"; then echo "EGL failure"; exit 1; fi
    import -window root "/evidence/window-$ver.png"
    # Actual native key input to the verified app opens Repositories. OCR
    # verifies that the seeded old repo is actually visible in both binaries.
    xdotool windowactivate --sync "$found" key --clearmodifiers ctrl+t
    visible=false
    for _ in $(seq 1 20); do
      import -window root "/evidence/repositories-$ver.png"
      # Real first-run screenshot showed the exact repo, but whole-window
      # OCR read FixtureRepo as FirtureRepo at native font size. Upscale the
      # actual captured pixels only; do not alter content or fuzzy-match it.
      convert "/evidence/repositories-$ver.png" -resize 300% "/evidence/repositories-ocr-$ver.png"
      tesseract "/evidence/repositories-ocr-$ver.png" stdout --psm 11 >"/evidence/repositories-$ver.txt" 2>/dev/null
      if grep -qi "FixtureRepo" "/evidence/repositories-$ver.txt"; then visible=true; break; fi
      sleep .5
    done
    test "$visible" = true || { echo "FixtureRepo not visible in real package"; exit 1; }
    kill -TERM -- "-$app" 2>/dev/null || true
    for _ in $(seq 1 30); do if ! kill -0 "$app" 2>/dev/null; then break; fi; sleep .2; done
    kill -KILL -- "-$app" 2>/dev/null || true
    wait "$app" 2>/dev/null || true
    app=""
    python3 - "$ver" <<PY
import json,os,pathlib,sys
p=pathlib.Path(os.environ["GD_SETTINGS_DIR"])/"settings.json"
s=json.loads(p.read_text())["settings"]
assert s["analyticsEnabled"] is False
assert any(x["path"]==os.environ["GE_PACKAGED_FIXTURE_REPO"] and x["name"]=="FixtureRepo" for x in s["recentRepos"])
pathlib.Path("/evidence/profile-"+sys.argv[1]+".json").write_text(json.dumps({"oldProfileRetained":True,"analyticsOptOutRetained":True,"fixtureRepoVisible":True,"scope":"synthetic settings seeded, portable package runtime only"}))
PY
  done
'
python3 - <<'PY'
import json,os,pathlib
p=pathlib.Path("/evidence/packaged-linux-evidence.json")
p.write_text(json.dumps({"schemaVersion":1,"platform":"linux","layer":"packaged","githubRunId":os.environ["GITHUB_RUN_ID"],"sourceSha":os.environ["GITHUB_SHA"],"scope":"Actual signed-release AppImage extracted AppRun, offline; two versions, seeded profile retained. No FUSE or physical proof; not updater installation.","checks":[{"id":"GE-NAT-004","name":"0.15.110 and 0.15.111 portable package launch with visible native window/WebKit","result":"passed"},{"id":"GE-NAT-006","name":"synthetic old profile remains visible in both actual packages","result":"passed"}]},indent=2))
PY
rm -rf "$root"
