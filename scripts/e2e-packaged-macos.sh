#!/usr/bin/env bash
# Actual released DMG payload copy/replace/remove in a unique hosted-runner
# folder. No quarantine removal, Gatekeeper/TCC changes or developer profile.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_OS:-}" = macOS
pair=$(python3 scripts/e2e-packaged-pair.py "$GE_PACKAGED_DIR" macos)
export GE_PACKAGE_PAIR="$pair" GE_PACKAGED_PAIR_ROOT="$GE_PACKAGED_DIR"
export GE_PACKAGED_OLD_VERSION=$(python3 -c 'import json,os; print(json.loads(os.environ["GE_PACKAGE_PAIR"])["oldVersion"])')
export GE_PACKAGED_NEW_VERSION=$(python3 -c 'import json,os; print(json.loads(os.environ["GE_PACKAGE_PAIR"])["candidateVersion"])')
root=$(mktemp -d "$RUNNER_TEMP/ge-package-mac.XXXXXX")
root=$(cd "$root" && pwd -P)
profile="$HOME/Library/Application Support/io.github.flowforever.gitdesktop"
out="$GE_E2E_OUTPUT_DIR"
# A hosted runner must have no app or app profile to migrate except this test.
test ! -e "$profile"
if pgrep -x gitdesktop-flowforever >/dev/null; then echo 'Unexpected preexisting app'; exit 1; fi
app="$root/install/GitEverything.app"
mount="$root/mount"
repo="$root/FixtureRepo"
app_pid=""
mounted=false
owns_profile=false
cleanup(){
  if test -n "$app_pid" && kill -0 "$app_pid" 2>/dev/null; then kill -TERM "$app_pid" 2>/dev/null || true; sleep .5; kill -KILL "$app_pid" 2>/dev/null || true; wait "$app_pid" 2>/dev/null || true; fi
  if test "$mounted" = true; then hdiutil detach "$mount" >/dev/null 2>&1 || true; fi
  if test "$owns_profile" = true; then rm -rf "$profile"; fi
  rm -rf "$root"
}
trap cleanup EXIT
mkdir "$root/install" "$mount" "$repo"
mkdir -p "$profile"; owns_profile=true
export GD_SETTINGS_DIR="$profile" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
export GE_PACKAGE_REPO="$repo" GE_PACKAGE_PROFILE="$profile"
git -C "$repo" init -b main
git -C "$repo" -c user.name='GitEverything Test' -c user.email=test@example.invalid -c commit.gpgsign=false commit --allow-empty -m 'fixture baseline'
python3 - <<'PY'
import json,os,pathlib
p=pathlib.Path(os.environ["GE_PACKAGE_PROFILE"])/"settings.json"
p.write_text(json.dumps({"settings":{"recentRepos":[{"path":os.environ["GE_PACKAGE_REPO"],"name":"FixtureRepo","lastOpenedAt":"2026-12-25T00:00:00Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}}))
PY
python3 scripts/e2e-packaged-profile.py seed "$root" "$profile" "$repo" "$out"
cat > "$root/window.swift" <<'SWIFT'
import Foundation
import CoreGraphics
guard let pid = Int32(CommandLine.arguments[1]),
      let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] else { exit(1) }
let matching = windows.filter { w in
    guard let owner = w[kCGWindowOwnerPID as String] as? NSNumber,
          let layer = w[kCGWindowLayer as String] as? NSNumber,
          let bounds = w[kCGWindowBounds as String] as? [String:Any],
          let width = bounds["Width"] as? NSNumber, let height = bounds["Height"] as? NSNumber
          else { return false }
    return owner.int32Value == pid && layer.intValue == 0 && width.doubleValue > 200 && height.doubleValue > 200
}
guard matching.count == 1, let id = matching[0][kCGWindowNumber as String] as? NSNumber else { exit(1) }
print(id.uint32Value)
SWIFT
swiftc "$root/window.swift" -o "$root/window"
{ sw_vers; uname -m; } > "$out/runner-platform.txt"
asset=GitDesktop-Flowforever-macos-universal.dmg
for phase in old upgrade rollback; do
  case "$phase" in old|rollback) version="$GE_PACKAGED_OLD_VERSION";; upgrade) version="$GE_PACKAGED_NEW_VERSION";; esac
  label="$version"; test "$phase" != rollback || label="rollback-$version"
  launch_app="$app"
  if test "$phase" = rollback; then
    launch_app="$root/previous.app"
    test -d "$launch_app"
  else
  test -f "$GE_PACKAGED_DIR/$version/$asset"
  hdiutil attach "$GE_PACKAGED_DIR/$version/$asset" -nobrowse -readonly -mountpoint "$mount" > "$out/mount-$version.log"
  mounted=true
  test -d "$mount/GitEverything.app"
  if test -d "$app"; then mv "$app" "$root/previous.app"; fi
  ditto "$mount/GitEverything.app" "$app"
  hdiutil detach "$mount" >> "$out/mount-$version.log"
  mounted=false
  fi
  info="$launch_app/Contents/Info.plist"
  test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$info")" = "$version"
  binary=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$info")
  test "$binary" = gitdesktop-flowforever
  codesign --verify --deep --strict "$launch_app" > "$out/codesign-$label.log" 2>&1
  # Only this exact copied bundle; real app executable, no embedded driver.
  launch_stamp=$(python3 scripts/e2e-packaged-performance.py stamp)
  "$launch_app/Contents/MacOS/$binary" > "$out/app-$label.log" 2>&1 & app_pid=$!
  visible=""
  for _ in $(seq 1 120); do
    kill -0 "$app_pid" 2>/dev/null || { echo 'Copied app exited early'; exit 1; }
    visible=$("$root/window" "$app_pid" 2>/dev/null || true)
    if test -n "$visible"; then break; fi
    sleep .25
  done
  test -n "$visible" || { echo 'No visible window of exact copied app'; exit 1; }
  visible_stamp="$out/window-identity-$label.json"
  python3 scripts/e2e-packaged-performance.py visible "$app_pid" "$visible_stamp"
  sleep 15
  kill -0 "$app_pid"
  test "$("$root/window" "$app_pid")" = "$visible"
  python3 scripts/e2e-packaged-performance.py measure "$app_pid" "$launch_stamp" "$visible_stamp" "$phase" "$version" "$out/package-performance-$label.json"
  # No security permissions changes: missing screenshot support is a failure.
  screencapture -x -l "$visible" "$out/copied-app-$label.png"
  test -s "$out/copied-app-$label.png"
  kill -TERM "$app_pid"
  for _ in $(seq 1 40); do if ! kill -0 "$app_pid" 2>/dev/null; then break; fi; sleep .25; done
  if kill -0 "$app_pid" 2>/dev/null; then echo 'Fixture app did not terminate'; exit 1; fi
  wait "$app_pid" 2>/dev/null || true
  app_pid=""
  python3 scripts/e2e-packaged-profile.py verify "$root" "$profile" "$repo" "$out" "$phase"
  python3 - "$label" <<'PY'
import json,os,pathlib,sys
p=pathlib.Path(os.environ["GE_PACKAGE_PROFILE"])/"settings.json"
s=json.loads(p.read_text())["settings"]
assert s["analyticsEnabled"] is False
assert any(x["path"]==os.environ["GE_PACKAGE_REPO"] and x["name"]=="FixtureRepo" for x in s["recentRepos"])
pathlib.Path(os.environ["GE_E2E_OUTPUT_DIR"],"profile-"+sys.argv[1]+".json").write_text(json.dumps({"oldProfileRetained":True,"analyticsOptOutRetained":True,"scope":"seeded synthetic profile only; not evidence app displayed it"}))
PY
done
rm -rf "$app" "$root/previous.app"
test ! -e "$app"
python3 - <<'PY'
import json,os,pathlib
p=pathlib.Path(os.environ["GE_E2E_OUTPUT_DIR"],"packaged-macos-evidence.json")
p.write_text(json.dumps({"schemaVersion":1,"sourceSha":os.environ["GITHUB_SHA"],"githubRunId":os.environ["GITHUB_RUN_ID"],"platform":"macos","layer":json.loads(os.environ["GE_PACKAGE_PAIR"])["layer"],**({"packagePair":json.loads(os.environ["GE_PACKAGE_PAIR"])} if (json.loads(os.environ["GE_PACKAGE_PAIR"])["candidate"] or json.loads(os.environ["GE_PACKAGE_PAIR"]).get("publishedSmoke")) else {}),"scope":"actual DMG mount/copy/replacement and native window startup; seeded profile retained across two versions and actual old bundle rollback launch. Local codesign integrity, not Gatekeeper/notarization, actual updater or physical proof.","checks":[{"id":"GE-NAT-004","name":"real old and candidate DMG copied/replaced, visible window and removal" if json.loads(os.environ["GE_PACKAGE_PAIR"])["candidate"] else "real published DMG versions copied/replaced, visible window and removal","result":"passed"},{"id":"GE-NAT-006","name":"seeded synthetic profile retained across copied bundle replacement","result":"passed"},{"id":"GE-NAT-006","name":"actual old bundle launches after upgrade with exact synthetic Watch, Review, Session and preference data preserved on disk","result":"passed"}]},indent=2))
PY
