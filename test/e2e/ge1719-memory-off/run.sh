#!/usr/bin/env bash
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_OS:-}" = macOS
test -n "${RUNNER_TEMP:-}" && test -n "${GE_MEMORY_OUT:-}"
src="$(cd "$(dirname "$0")" && pwd -P)"
out="$GE_MEMORY_OUT"
mkdir -p "$out"
umask 077
root=$(mktemp -d "$RUNNER_TEMP/ge1719-off.XXXXXX")
root=$(cd "$root" && pwd -P)
profile="$HOME/Library/Application Support/io.github.flowforever.gitdesktop"
test ! -e "$profile"
test ! -e "$HOME/Library/Preferences/io.github.flowforever.gitdesktop.plist"
if pgrep -x gitdesktop-flowforever >/dev/null; then echo "preexisting app; no test"; exit 2; fi
app="$root/install/GitEverything.app"; mount="$root/mount"; mounted=false; owns_profile=false; app_pid=""
cleanup() {
 if test -n "$app_pid"; then
   if ps -p "$app_pid" -o comm= | grep -Fx "$app/Contents/MacOS/gitdesktop-flowforever" >/dev/null; then kill -TERM "$app_pid" || true; fi
   for _ in $(seq 1 20); do if ! kill -0 "$app_pid" 2>/dev/null; then break; fi; sleep .25; done
   if ps -p "$app_pid" -o comm= | grep -Fx "$app/Contents/MacOS/gitdesktop-flowforever" >/dev/null; then kill -KILL "$app_pid" || true; fi
   wait "$app_pid" 2>/dev/null || true
 fi
 if test "$mounted" = true; then hdiutil detach "$mount" >/dev/null || true; fi
 if test "$owns_profile" = true; then rm -rf "$profile"; fi
 rm -rf "$root"
}
trap cleanup EXIT
{ sw_vers; uname -m; sysctl hw.memsize hw.ncpu; } >"$out/runner-platform.txt"
asset=GitDesktop-Flowforever-macos-universal.dmg
base=https://github.com/flowforever/GitEverything/releases/download/fork-v1.7.19
curl --fail --location --retry 2 --max-time 180 "$base/$asset" -o "$root/$asset"
curl --fail --location --retry 2 --max-time 60 "$base/$asset.sig" -o "$root/$asset.sig"
test "$(wc -c <"$root/$asset" | tr -d ' ')" = 69879538
test "$(wc -c <"$root/$asset.sig" | tr -d ' ')" = 448
printf '%s  %s\n' 285c9c3ff47b2d7e05c5ae282ebf4b42ae1a5e6db1659fffff2322d898bf0a77 "$root/$asset" 6c63ac83a8f469695dbca6d21b9134d039deb09f74be04c27ba9473f54baa8f4 "$root/$asset.sig" | shasum -a 256 -c >"$out/verified-download.txt"
# Exact detached-signature bytes previously independently Ed25519-verified.
# Verify local macOS bundle codesign too; do not confuse ad hoc signature with notarization.
mkdir -p "$mount" "$root/install" "$root/repos"
hdiutil attach "$root/$asset" -nobrowse -readonly -mountpoint "$mount" >"$out/mount.txt"
mounted=true
test -d "$mount/GitEverything.app"
ditto "$mount/GitEverything.app" "$app"
hdiutil detach "$mount" >>"$out/mount.txt"; mounted=false
info="$app/Contents/Info.plist"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$info")" = 1.7.19
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$info")" = io.github.flowforever.gitdesktop
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$info")" = gitdesktop-flowforever
codesign --verify --deep --strict "$app" >"$out/codesign.txt" 2>&1
codesign -dv --verbose=4 "$app" >>"$out/codesign.txt" 2>&1
xcrun clang -Wall -Wextra -O2 "$src/proc-sample.c" -o "$root/proc-sample" -lproc
xcrun swiftc "$src/native-ui.swift" -o "$root/native-ui"
xcrun swiftc "$src/window.swift" -o "$root/window"
mkdir -p "$profile"; owns_profile=true
export GD_SETTINGS_DIR="$profile" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
python3 - "$root" "$profile" <<'PY'
import json,pathlib,subprocess,sys
root=pathlib.Path(sys.argv[1]);profile=pathlib.Path(sys.argv[2]);entries=[]
for i in range(1,21):
 name=f'GE-MEM-{i:02}';p=root/'repos'/name;p.mkdir()
 def git(*args):subprocess.run(['git','-C',str(p),*args],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 git('init','-b','main')
 (p/(name+'-file.txt')).write_text('\n'.join(f'fixture line {j:03}' for j in range(1,101))+'\n')
 git('add',name+'-file.txt');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-m','fixture baseline')
 (p/(name+'-file.txt')).write_text((p/(name+'-file.txt')).read_text().replace('fixture line 050','updated line 050'))
 entries.append({'path':str(p),'name':name,'lastOpenedAt':f'2026-12-25T00:00:{i:02}Z'})
(profile/'settings.json').write_text(json.dumps({'settings':{'recentRepos':entries,'analyticsEnabled':False,'recordReplay':False,'seenAnalyticsNotice':True,'autoCheckUpdates':False,'autoFetch':False,'closeToTray':False,'theme':'light','uiLanguage':'en'}}))
PY
# Pre-launch observed process identities, only private throwaway local state.
"$root/proc-sample" | python3 -c 'import json,sys; print(json.dumps([{"identity":":".join([x[0],x[2],x[3]])} for l in sys.stdin for x in [l.split()]]))' >"$root/before.json"
binary="$app/Contents/MacOS/gitdesktop-flowforever"
"$binary" >"$root/app.log" 2>&1 & app_pid=$!
visible=""
for _ in $(seq 1 120); do
 kill -0 "$app_pid" || { echo "released app exited"; exit 2; }
 visible=$("$root/window" "$app_pid" 2>/dev/null || true)
 if test -n "$visible"; then break; fi; sleep .25
done
test -n "$visible"
# Fail closed on actual AX permission, authorization/window/element mismatch.
"$root/native-ui" "$app_pid" "$binary" tabs unused >"$out/native-ax-preflight.json" 2>"$out/native-ax-preflight.err"
python3 "$src/measure.py" "$root" "$out" "$binary" "$app_pid" >"$out/measure.log" 2>&1
test -s "$out/memory-off-summary.json"
