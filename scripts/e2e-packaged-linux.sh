#!/usr/bin/env bash
# Run exact previously published Linux AppImages inside a fresh offline
# disposable container. Extract-and-run is the AppImage equivalent on
# hosted containers without FUSE: no claim of FUSE, physical, or OS install.
set -euo pipefail
test "${GE_PACKAGED_CONTAINER:-}" = 'offline-fixture'
pair=$(python3 /package-pair.py /packages linux)
export GE_PACKAGE_PAIR="$pair"
export GE_PACKAGED_PAIR_ROOT=/packages
export GE_PACKAGED_OLD_VERSION=$(python3 -c 'import json,os; print(json.loads(os.environ["GE_PACKAGE_PAIR"])["oldVersion"])')
export GE_PACKAGED_NEW_VERSION=$(python3 -c 'import json,os; print(json.loads(os.environ["GE_PACKAGE_PAIR"])["candidateVersion"])')
export GE_MIGRATION_OFFLINE=false
if test "$GE_PACKAGED_ROUTE" = published-smoke; then
  GE_MIGRATION_OFFLINE=$(python3 /migration.py enabled)
  export GE_MIGRATION_OFFLINE
  test "$GE_MIGRATION_OFFLINE" = true || test "$GE_MIGRATION_OFFLINE" = false
fi
test -d /evidence && test -w /evidence
test "$(id -u)" -eq 0
# Abort if the isolated profile could collide with anything.
root=$(mktemp -d /tmp/ge-packaged-fixture.XXXXXX)
export HOME="$root/home"
export XDG_DATA_HOME="$root/data" XDG_CONFIG_HOME="$root/config" XDG_CACHE_HOME="$root/cache" XDG_RUNTIME_DIR="$root/runtime"
export LANG=C.UTF-8 LC_ALL=C.UTF-8
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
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
python3 /profile-fixture.py seed "$root" "$GD_SETTINGS_DIR" "$repo" /evidence
if test "$GE_MIGRATION_OFFLINE" = true; then python3 /migration.py pre-old; fi
# Extraction under an exact synthetic root; signed payload is not modified.
asset=GitDesktop-Flowforever-linux-x86_64.AppImage
for ver in "$GE_PACKAGED_OLD_VERSION" "$GE_PACKAGED_NEW_VERSION"; do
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
  phases=(old upgrade rollback)
  if test "$GE_MIGRATION_OFFLINE" = true; then phases=(old upgrade relaunch rollback); fi
  for phase in "${phases[@]}"; do
    case "$phase" in old|rollback) ver="$GE_PACKAGED_OLD_VERSION";; upgrade|relaunch) ver="$GE_PACKAGED_NEW_VERSION";; esac
    label="$ver"; test "$phase" != rollback || label="rollback-$ver"
    if test "$phase" = relaunch; then label="relaunch-$ver"; fi
    dir="$GE_PACKAGED_ROOT/$ver/squashfs-root"
    launch_stamp=$(python3 /performance.py stamp)
    setsid "$dir/AppRun" >"/evidence/app-$label.log" 2>&1 & app=$!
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
    visible_stamp="/evidence/window-identity-$label.json"
    python3 /performance.py visible "$pid" "$visible_stamp"
    sleep 20
    kill -0 "$app"
    pgrep -g "$app" -f WebKitWebProcess >"/evidence/web-process-$label.txt"
    test -s "/evidence/web-process-$label.txt"
    if test "$phase" != relaunch; then
      python3 /performance.py measure "$pid" "$launch_stamp" "$visible_stamp" "$phase" "$ver" "/evidence/package-performance-$label.json"
    fi
    if grep -Eqi "Could not create default EGL display|EGL_BAD_PARAMETER|Failed to create EGL display" "/evidence/app-$label.log"; then echo "EGL failure"; exit 1; fi
    import -window root "/evidence/window-$label.png"
    # Actual native key input to the verified app opens Repositories. OCR
    # verifies that the seeded old repo is actually visible in both binaries.
    # The exact upgrade can show the real offline Whats New modal. Its
    # Later/Escape path preserves unread history; never acknowledge or seed it.
    # Recognize all observed text, including the verified candidate version,
    # before sending one native Escape to the same active owned window.
    quote=$(printf "\\047")
    whats_new="What${quote}s New"
    offline_notice="The full update history is unavailable. These updates have not been marked as read."
    capture_upgrade_modal() {
      local stage="$1"
      import -window root "/evidence/upgrade-modal-$stage-$label.png"
      convert "/evidence/upgrade-modal-$stage-$label.png" -resize 300% "/evidence/upgrade-modal-ocr-$stage-$label.png"
      tesseract "/evidence/upgrade-modal-ocr-$stage-$label.png" stdout --psm 6 >"/evidence/upgrade-modal-$stage-$label.txt" 2>/dev/null
      # The current real modal had 015.112 at 300%, but the same actual
      # captured pixels at 250% recover the exact version. Never fuzzy-match.
      convert "/evidence/upgrade-modal-$stage-$label.png" -resize 250% "/evidence/upgrade-modal-ocr250-$stage-$label.png"
      tesseract "/evidence/upgrade-modal-ocr250-$stage-$label.png" stdout --psm 6 >"/evidence/upgrade-modal250-$stage-$label.txt" 2>/dev/null
    }
    offline_upgrade_modal() {
      local evidence="$1"
      grep -Fxq "$whats_new" "$evidence" &&
        awk -v version="$ver" "{ for(i=1;i<=NF-2;i++) if(\$i==version && \$(i+1)==\"Update\" && \$(i+2)==\"installed\") exact=1 } END { exit !exact }" "$evidence" &&
        grep -Fxq "$offline_notice" "$evidence" &&
        grep -Fxq "Retry loading release notes" "$evidence" &&
        grep -Fxq "Later" "$evidence"
    }
    modal_anchor_present() {
      grep -Fq "$whats_new" "$1" || grep -Fq "$offline_notice" "$1" || grep -Fxq "Retry loading release notes" "$1"
    }
    verify_active_launch_window() {
      local active_pid active_exe
      test "$(xdotool getactivewindow)" = "$found" || return 1
      active_pid=$(xdotool getwindowpid "$found") || return 1
      test "$active_pid" = "$pid" || return 1
      test "$(ps -o pgid= -p "$active_pid" | tr -d "[:space:]")" = "$app" || return 1
      active_exe=$(readlink -f "/proc/$active_pid/exe") || return 1
      case "$active_exe" in "$dir"/*) return 0;; *) return 1;; esac
    }
    xdotool windowactivate --sync "$found"
    verify_active_launch_window
    if test "$phase" = upgrade || test "$phase" = relaunch; then
      capture_upgrade_modal before
      before="/evidence/upgrade-modal-before-$label.txt"
      before250="/evidence/upgrade-modal250-before-$label.txt"
      if test "$GE_MIGRATION_OFFLINE" = true; then
        # Mandatory real visible migration modal on both first upgrade and
        # subsequent launch; actual pending state read only, no profile writes.
        python3 /migration.py "$phase-before" "$before" "$before250"
      fi
      if modal_anchor_present "$before" || modal_anchor_present "$before250"; then
        # All exact anchors must agree in one recognition, never combine
        # partial matches from different scales or permissively match versions.
        offline_upgrade_modal "$before" || offline_upgrade_modal "$before250" || { echo "Unqualified upgrade modal; no dismissal attempted"; exit 1; }
        verify_active_launch_window
        xdotool key --clearmodifiers Escape
        dismissed=false
        for _ in $(seq 1 20); do
          verify_active_launch_window
          capture_upgrade_modal after
          after="/evidence/upgrade-modal-after-$label.txt"
          after250="/evidence/upgrade-modal250-after-$label.txt"
          if ! modal_anchor_present "$after" && ! modal_anchor_present "$after250"; then
            dismissed=true; break
          fi
          sleep .5
        done
        test "$dismissed" = true || { echo "Offline upgrade modal still visible after one Escape"; exit 1; }
      fi
    fi
    verify_active_launch_window
    xdotool key --clearmodifiers ctrl+t
    visible=false
    for _ in $(seq 1 20); do
      import -window root "/evidence/repositories-$label.png"
      # Real first-run screenshot showed the exact repo, but whole-window
      # OCR read FixtureRepo as FirtureRepo at native font size. Upscale the
      # actual captured pixels only; do not alter content or fuzzy-match it.
      convert "/evidence/repositories-$label.png" -resize 300% "/evidence/repositories-ocr-$label.png"
      tesseract "/evidence/repositories-ocr-$label.png" stdout --psm 11 >"/evidence/repositories-$label.txt" 2>/dev/null
      if grep -qi "FixtureRepo" "/evidence/repositories-$label.txt"; then visible=true; break; fi
      sleep .5
    done
    test "$visible" = true || { echo "FixtureRepo not visible in real package"; exit 1; }
    kill -TERM -- "-$app" 2>/dev/null || true
    for _ in $(seq 1 30); do if ! kill -0 "$app" 2>/dev/null; then break; fi; sleep .2; done
    kill -KILL -- "-$app" 2>/dev/null || true
    wait "$app" 2>/dev/null || true
    app=""
    if test "$phase" != relaunch; then
      python3 /profile-fixture.py verify "$GE_PACKAGED_ROOT" "$GD_SETTINGS_DIR" "$GE_PACKAGED_FIXTURE_REPO" /evidence "$phase"
    fi
    if test "$GE_MIGRATION_OFFLINE" = true; then
      case "$phase" in old) python3 /migration.py old;; upgrade|relaunch) python3 /migration.py "$phase-after";; esac
    fi
    python3 - "$label" <<PY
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
p.write_text(json.dumps({"schemaVersion":1,"platform":"linux","layer":json.loads(os.environ["GE_PACKAGE_PAIR"])["layer"],"githubRunId":os.environ["GITHUB_RUN_ID"],"sourceSha":os.environ["GITHUB_SHA"],"scope":"Actual pinned AppImage extracted AppRun, offline; two versions and actual old AppImage rollback launch, seeded profile retained. No FUSE or physical proof; not updater installation." if json.loads(os.environ["GE_PACKAGE_PAIR"])["candidate"] else "Actual signed-release AppImage extracted AppRun, offline; two versions and actual old AppImage rollback launch, seeded profile retained. No FUSE or physical proof; not updater installation.",**({"packagePair":json.loads(os.environ["GE_PACKAGE_PAIR"]),"runtimeVersionObserved":False,"versionProof":"Version-bound detached signature and exact build config; About/runtime version not independently read."} if (json.loads(os.environ["GE_PACKAGE_PAIR"])["candidate"] or json.loads(os.environ["GE_PACKAGE_PAIR"]).get("publishedSmoke")) else {}),"checks":[{"id":"GE-NAT-004","name":"Exact old and upgrade portable package launch with visible native window/WebKit" if json.loads(os.environ["GE_PACKAGE_PAIR"])["candidate"] else " and ".join([os.environ["GE_PACKAGED_OLD_VERSION"], os.environ["GE_PACKAGED_NEW_VERSION"]])+" portable package launch with visible native window/WebKit","result":"passed"},{"id":"GE-NAT-006","name":"synthetic old profile remains visible in both actual packages","result":"passed"},{"id":"GE-NAT-006","name":"actual old AppImage runs after upgrade, repo visible and synthetic Watch Review Session preferences retained on disk","result":"passed"}]},indent=2))
PY
rm -rf "$root"
