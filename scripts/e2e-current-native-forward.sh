#!/usr/bin/env bash
# Dedicated current Native fixture consumer only. No cargo/tauri build,
# no product mutation, no provider or inherited credentials.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_REF:-}" = refs/heads/test/e2e-current-app006-app008-retained
test "${GE_CURRENT_FORWARD_PROFILE:-}" = refactor-baseline
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}${GLAB_TOKEN:-}${GITLAB_TOKEN:-}"
case "${GE_CURRENT_FORWARD_ROW:-}" in
  repo-close) test "$GE_NATIVE_SCENARIO" = app-window-handoff && test "$GE_CURRENT_NATIVE_RETURN_MODE" = close;;
  repo-dock) test "$GE_NATIVE_SCENARIO" = app-window-handoff && test "$GE_CURRENT_NATIVE_RETURN_MODE" = dock;;
  mr-close) test "$GE_NATIVE_SCENARIO" = forge-gui-mr-detach && test "$GE_CURRENT_NATIVE_RETURN_MODE" = close;;
  mr-dock) test "$GE_NATIVE_SCENARIO" = forge-gui-mr-detach && test "$GE_CURRENT_NATIVE_RETURN_MODE" = dock;;
  app008) test "$GE_NATIVE_SCENARIO" = current-app008 && test -z "${GE_CURRENT_NATIVE_RETURN_MODE+x}";;
  *) exit 1;;
esac
umask 077
export GE_NATIVE_DIR GE_NATIVE_REPO GE_NATIVE_BIN GE_NATIVE_DRIVER GE_E2E_OUTPUT_DIR
GE_NATIVE_DIR=$(mktemp -d "$RUNNER_TEMP/ge-native-e2e.XXXXXX")
GE_NATIVE_REPO="$GE_NATIVE_DIR/home/FixtureCheckout"
GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop"
GE_NATIVE_DRIVER="$GE_NATIVE_DIR/tauri-driver"
GE_E2E_OUTPUT_DIR="$RUNNER_TEMP/ge-native-current-forward-$GE_CURRENT_FORWARD_ROW"
mkdir -m 700 -- "$GE_E2E_OUTPUT_DIR"
mkdir -p "$GE_NATIVE_DIR"/{home,cache,config,data,runtime} "$GE_NATIVE_REPO"
cleanup() {
 local result=$? doc="$GE_NATIVE_DIR/runtime/doc" kind attempt
 case "$doc" in *[[:space:]]*|*\*) exit 1;; esac
 for attempt in $(seq 1 50); do
  kind=$(awk -v path="$doc" '$5 == path {for (i=7;i<=NF;i++) if ($i=="-") {print $(i+1); break}}' /proc/self/mountinfo)
  test -n "$kind" || break
  test "$kind" = fuse.portal || exit 1
  if command -v fusermount3 >/dev/null; then fusermount3 -uz -- "$doc" 2>/dev/null || true; elif command -v fusermount >/dev/null; then fusermount -uz -- "$doc" 2>/dev/null || true; fi
  sleep .2
 done
 test -z "$(awk -v path="$doc" '$5 == path {print $5}' /proc/self/mountinfo)" || exit 1
 /usr/bin/python3 -I scripts/e2e-native-build-shadow-launch.py --live || exit 1
 /usr/bin/python3 -I - "$GE_NATIVE_DRIVER" <<'LIVE'
import os,pathlib,sys
for p in pathlib.Path("/proc").iterdir():
 if not p.name.isdecimal():continue
 try:
  if os.readlink(p/"exe") in (sys.argv[1],sys.argv[1]+" (deleted)"):raise SystemExit("owned retained driver still live")
 except (FileNotFoundError,PermissionError,ProcessLookupError):continue
LIVE
 rm -rf --one-file-system -- "$GE_NATIVE_DIR"
 test ! -e "$GE_NATIVE_DIR"
 if test "$result" = 0; then printf '{"removedExactFixture":true,"childExitCode":0}\n' > "$GE_E2E_OUTPUT_DIR/current-forward-cleanup.json"; fi
 exit "$result"
}
trap cleanup EXIT
python3 -B scripts/e2e-current-native-forward-source.py > "$GE_E2E_OUTPUT_DIR/current-forward-source-identity.json"
python3 -B - <<'PY_STAGE' > "$GE_E2E_OUTPUT_DIR/current-forward-retained-stage.json"
import importlib.util,json,os
from pathlib import Path
p=Path("scripts/current-native-retained-stage.py");s=importlib.util.spec_from_file_location("stage",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
print(json.dumps(m.stage(Path(os.environ["RUNNER_TEMP"])/"ge-native-retained.zip",os.environ["GE_NATIVE_DIR"],os.environ["GE_E2E_OUTPUT_DIR"]),sort_keys=True))
PY_STAGE
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
git -C "$GE_NATIVE_REPO" init -b main
git -C "$GE_NATIVE_REPO" config user.name 'GitEverything Test'
git -C "$GE_NATIVE_REPO" config user.email 'test@example.invalid'
git -C "$GE_NATIVE_REPO" config commit.gpgsign false
printf 'base\n' > "$GE_NATIVE_REPO/e2e-file.txt"
git -C "$GE_NATIVE_REPO" add e2e-file.txt
git -C "$GE_NATIVE_REPO" commit -m 'private forward fixture baseline'
printf 'changed\n' >> "$GE_NATIVE_REPO/e2e-file.txt"
if test "$GE_NATIVE_SCENARIO" != forge-gui-mr-detach; then
 python3 -B - <<'PY_SEED'
import os,pathlib,json
r=pathlib.Path(os.environ["GE_NATIVE_DIR"]);repo=pathlib.Path(os.environ["GE_NATIVE_REPO"]);assert repo==r/"home"/"FixtureCheckout"
p=r/"data"/"io.github.flowforever.giteverything.e2e";p.mkdir(mode=0o700)
with (p/"settings.json").open("x") as f:json.dump({"settings":{"uiLanguage":"en","analyticsEnabled":False,"seenAnalyticsNotice":True,"recordReplay":False,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"recentRepos":[{"path":str(repo),"name":"FixtureCheckout","lastOpenedAt":"2026-12-29T00:00:00Z"}]}},f)
PY_SEED
fi
cat > "$GE_NATIVE_DIR/launch" <<'APP'
#!/usr/bin/env bash
set -euo pipefail
export HOME="$GE_NATIVE_DIR/home" XDG_CONFIG_HOME="$GE_NATIVE_DIR/config"
export XDG_CACHE_HOME="$GE_NATIVE_DIR/cache" XDG_DATA_HOME="$GE_NATIVE_DIR/data"
export XDG_RUNTIME_DIR="$GE_NATIVE_DIR/runtime" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
export LANG=C.UTF-8 LC_ALL=C.UTF-8
exec /usr/bin/python3 -I "$GITHUB_WORKSPACE/scripts/e2e-native-build-shadow-launch.py" "$@"
APP
chmod 700 "$GE_NATIVE_DIR/launch"
export HOME="$GE_NATIVE_DIR/home" XDG_CONFIG_HOME="$GE_NATIVE_DIR/config"
export XDG_CACHE_HOME="$GE_NATIVE_DIR/cache" XDG_DATA_HOME="$GE_NATIVE_DIR/data" XDG_RUNTIME_DIR="$GE_NATIVE_DIR/runtime"
export LANG=C.UTF-8 LC_ALL=C.UTF-8 NATIVE_DRIVER_SHA=1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5
command=(/bin/bash scripts/e2e-native-linux-display.sh)
if test "$GE_NATIVE_SCENARIO" = forge-gui-mr-detach; then command=(/bin/bash scripts/e2e-native-forge-gui-display.sh mr-detach); fi
python3 -B scripts/e2e-native-network-namespace.py --path-entry "$(dirname "$(readlink -f "$(command -v node)")")" -- "${command[@]}"
/usr/bin/python3 -I scripts/e2e-native-build-shadow-launch.py --conclude
test "$(sha256sum "$GE_NATIVE_DRIVER" | cut -d ' ' -f1)" = "$NATIVE_DRIVER_SHA"
