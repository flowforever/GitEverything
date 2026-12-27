#!/usr/bin/env bash
# Actual two DMG applications in parallel; no TCC/OS security modifications.
set -euo pipefail
test "$GITHUB_ACTIONS" = true && test "$RUNNER_ENVIRONMENT" = github-hosted && test "$RUNNER_OS" = macOS
root=$(mktemp -d "$RUNNER_TEMP/ge-preview-coexist.XXXXXX");root=$(cd "$root" && pwd -P)
export GE_COEXIST_ROOT="$root" GE_COEXIST_NATIVE_UI=preview-coexistence
out="$GE_E2E_OUTPUT_DIR";parent="$HOME/Library/Application Support";stable_profile="$parent/io.github.flowforever.gitdesktop";preview_profile="$parent/io.github.flowforever.giteverything.refactor-preview"
test ! -e "$stable_profile" && test ! -e "$preview_profile"
if pgrep -x gitdesktop-flowforever >/dev/null || pgrep -x giteverything-refactor-preview >/dev/null;then echo 'Preexisting application';exit 1;fi
mkdir "$root/install" "$root/mount" "$root/stable-FixtureRepo" "$root/preview-FixtureRepo" "$root/gh-config" "$root/glab-config"
stable="$root/install/GitEverything.app";preview="$root/install/GitEverything Refactor Preview.app"
sbin="$stable/Contents/MacOS/gitdesktop-flowforever";pbin="$preview/Contents/MacOS/giteverything-refactor-preview";sp="";pp="";mounted=false;owns=false
stop(){ local pid="$1" bin="$2";test "$(ps -p "$pid" -o comm=)" = "$bin" || return 1;kill -TERM "$pid";for _ in $(seq 1 80);do if ! kill -0 "$pid" 2>/dev/null;then wait "$pid" 2>/dev/null || true;return;fi;sleep .25;done;echo 'Exact owned fixture process failed to stop';return 1; }
cleanup(){ local code=$?;trap - EXIT;set +e;test -z "$pp" || { if kill -0 "$pp" 2>/dev/null;then stop "$pp" "$pbin" || code=1;fi; };test -z "$sp" || { if kill -0 "$sp" 2>/dev/null;then stop "$sp" "$sbin" || code=1;fi; };if test "$mounted" = true;then hdiutil detach "$root/mount" || code=1;fi;if test "$code" = 0;then if test "$owns" = true;then rm -rf -- "$stable_profile" "$preview_profile";fi;rm -rf -- "$root";fi;exit "$code"; }
trap cleanup EXIT
unset GH_TOKEN GITHUB_TOKEN GITLAB_TOKEN GLAB_TOKEN GH_HOST GL_HOST GIT_DIR GIT_WORK_TREE GIT_COMMON_DIR GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES
export GD_SETTINGS_DIR="$stable_profile" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0 GH_CONFIG_DIR="$root/gh-config" GLAB_CONFIG_DIR="$root/glab-config"
export HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1 ALL_PROXY=http://127.0.0.1:1 NO_PROXY=127.0.0.1,localhost
for role in stable preview;do git -C "$root/$role-FixtureRepo" init -b main;git -C "$root/$role-FixtureRepo" -c user.name=Fixture -c user.email=fixture@example.invalid -c commit.gpgsign=false commit --allow-empty -m fixture;done
pa=$(python3 scripts/e2e-refactor-coexistence-profile.py input macos)
python3 scripts/e2e-refactor-coexistence-profile.py seed macos;owns=true
copy(){ local dmg="$1" name="$2" target="$3";hdiutil attach "$dmg" -readonly -nobrowse -mountpoint "$root/mount" >>"$out/mount.log";mounted=true;test -d "$root/mount/$name";ditto "$root/mount/$name" "$target";hdiutil detach "$root/mount" >>"$out/mount.log";mounted=false; }
copy "$GE_PACKAGED_DIR/0.15.111/GitDesktop-Flowforever-macos-universal.dmg" GitEverything.app "$stable"
copy "$pa" 'GitEverything Refactor Preview.app' "$preview"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$stable/Contents/Info.plist")" = io.github.flowforever.gitdesktop
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$preview/Contents/Info.plist")" = io.github.flowforever.giteverything.refactor-preview
test -x "$sbin" && test -x "$pbin"
if test -n "${GE_COEXIST_MAC_ARCH:-}";then
  case "$GE_COEXIST_MAC_ARCH" in arm64|x86_64) ;; *) exit 1;; esac
  test "$(uname -m)" = "$GE_COEXIST_MAC_ARCH"
  test "$(lipo -archs "$pbin")" = "$GE_COEXIST_MAC_ARCH"
  printf '{"runnerArchitecture":"%s","previewBinaryArchitecture":"%s","scope":"actual single native architecture"}\n' "$(uname -m)" "$(lipo -archs "$pbin")" > "$out/native-preview-architecture.json"
fi
codesign --verify --deep --strict "$stable";codesign --verify --deep --strict "$preview"
shasum -a 256 "$sbin" >"$out/stable-bin.sha256"
swiftc test/e2e/packaged/refactor-coexistence-macos.swift -o "$root/observe"
observe_window(){ local pid="$1" bin="$2" stem="$3";export GE_COEXIST_PID="$pid" GE_COEXIST_BIN="$bin";for _ in $(seq 1 120);do kill -0 "$pid" || return 1;if "$root/observe" window >"$out/$stem.json" 2>"$out/$stem-error.log";then return;fi;sleep .25;done;return 1; }
snapshot(){ local stem="$1";local id;id=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["window"])' "$out/$stem.json");screencapture -x -l "$id" "$out/$stem.png";test -s "$out/$stem.png"; }
"$sbin" >"$out/stable-app.log" 2>&1 & sp=$!
observe_window "$sp" "$sbin" stable-initial;snapshot stable-initial;sleep 3
python3 scripts/e2e-refactor-coexistence-profile.py snapshot macos stable-running light
python3 scripts/e2e-refactor-coexistence-profile.py registrations macos before
"$pbin" >"$out/preview-app.log" 2>&1 & pp=$!
observe_window "$pp" "$pbin" preview-initial;snapshot preview-initial;kill -0 "$sp" "$pp";test "$sp" != "$pp"
python3 scripts/e2e-refactor-coexistence-profile.py snapshot macos both-running light
# No permission requests; native UI blocked is a failed/unavailable coexistence subcheck.
"$root/observe" preflight >"$out/preview-ax-capability.json"
"$root/observe" activate >"$out/preview-activate.json"
"$root/observe" key settings >"$out/preview-settings-key.json"
press(){ local label="$1" stem="$2";for _ in $(seq 1 40);do if "$root/observe" press "$label" >"$out/$stem.json" 2>"$out/$stem-error.log";then return;fi;sleep .3;done;return 1; }
press Appearance preview-appearance;press Dark preview-dark
python3 scripts/e2e-refactor-coexistence-profile.py wait-theme macos
python3 scripts/e2e-refactor-coexistence-profile.py snapshot macos preview-theme dark
observe_window "$pp" "$pbin" preview-dark-window;snapshot preview-dark-window
stop "$pp" "$pbin";pp=""
"$pbin" >"$out/preview-restart.log" 2>&1 & pp=$!
observe_window "$pp" "$pbin" preview-restarted;snapshot preview-restarted;kill -0 "$sp"
python3 scripts/e2e-refactor-coexistence-profile.py snapshot macos preview-restarted dark
stop "$pp" "$pbin";pp="";rm -rf -- "$preview";test ! -e "$preview"
observe_window "$sp" "$sbin" stable-after-removal;snapshot stable-after-removal;shasum -a 256 -c "$out/stable-bin.sha256"
python3 scripts/e2e-refactor-coexistence-profile.py snapshot macos preview-uninstalled dark
python3 scripts/e2e-refactor-coexistence-profile.py registrations macos after
printf '%s\n' '{"stableSurvived":true,"scope":"actual DMG copied .app coexistence and removal on hosted desktop; no physical, Gatekeeper or notarization claim"}' >"$out/coexistence-result.json"
