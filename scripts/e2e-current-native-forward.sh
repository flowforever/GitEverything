#!/usr/bin/env bash
# Dedicated current Native fixture consumer only. No cargo/tauri build,
# no product mutation, no provider or inherited credentials.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_REF:-}" = refs/heads/test/e2e-current-linux-fresh-host-app006-app008-47b85579-lean-v3
test "${GE_CURRENT_FORWARD_PROFILE:-}" = refactor-baseline
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}${GLAB_TOKEN:-}${GITLAB_TOKEN:-}"
case "${GE_CURRENT_FORWARD_ROW:-}" in
  repo-dock) test "$GE_NATIVE_SCENARIO" = app-window-handoff && test "$GE_CURRENT_NATIVE_RETURN_MODE" = dock;;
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
GE_OWN_ROOT_ID=$(stat -c "%d:%i:%u:%a" -- "$GE_NATIVE_DIR")
export GE_OWN_ROOT_ID
# Host-only runtime recheck after fixture ownership/namespace exit.
# Save the original values in unexported shell variables; never expose them
# to the App or its private namespace.
host_home=$HOME
host_config=${XDG_CONFIG_HOME-}; host_config_set=${XDG_CONFIG_HOME+x}
host_cache=${XDG_CACHE_HOME-}; host_cache_set=${XDG_CACHE_HOME+x}
host_data=${XDG_DATA_HOME-}; host_data_set=${XDG_DATA_HOME+x}
host_runtime=${XDG_RUNTIME_DIR-}; host_runtime_set=${XDG_RUNTIME_DIR+x}
export -n host_home host_config host_config_set host_cache host_cache_set host_data host_data_set host_runtime host_runtime_set
verify_staged_host() (
 export HOME="$host_home"
 if test "$host_config_set" = x; then export XDG_CONFIG_HOME="$host_config"; else unset XDG_CONFIG_HOME; fi
 if test "$host_cache_set" = x; then export XDG_CACHE_HOME="$host_cache"; else unset XDG_CACHE_HOME; fi
 if test "$host_data_set" = x; then export XDG_DATA_HOME="$host_data"; else unset XDG_DATA_HOME; fi
 if test "$host_runtime_set" = x; then export XDG_RUNTIME_DIR="$host_runtime"; else unset XDG_RUNTIME_DIR; fi
 python3 -B scripts/e2e-current-native-normal-forward-proof.py verify-staged
)
cleanup() {
 local result=$? doc="$GE_NATIVE_DIR/runtime/doc" kind attempt
 test "$GE_OWN_ROOT_ID" = "$(stat -c "%d:%i:%u:%a" -- "$GE_NATIVE_DIR")" && test "$(realpath -- "$GE_NATIVE_DIR")" = "$GE_NATIVE_DIR" || exit 1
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
 if test -s "$GE_E2E_OUTPUT_DIR/current-forward-retained-stage.json"; then
  verify_staged_host || exit 1
 fi
 python3 -B scripts/e2e-current-native-normal-forward-proof.py cleanup-archive || exit 1
 test "$GE_OWN_ROOT_ID" = "$(stat -c "%d:%i:%u:%a" -- "$GE_NATIVE_DIR")" || exit 1
 rm -rf --one-file-system -- "$GE_NATIVE_DIR"
 test ! -e "$GE_NATIVE_DIR"
 if test "$result" = 0; then printf '{"removedExactFixture":true,"childExitCode":0}\n' > "$GE_E2E_OUTPUT_DIR/current-forward-cleanup.json"; fi
 exit "$result"
}
trap cleanup EXIT
python3 -B scripts/e2e-current-native-forward-source.py > "$GE_E2E_OUTPUT_DIR/current-forward-source-identity.json"
python3 -B scripts/e2e-current-native-normal-forward-proof.py require-receipt > "$GE_E2E_OUTPUT_DIR/current-forward-producer-receipt.json"
python3 -B - <<'PY_SETUP' > "$GE_E2E_OUTPUT_DIR/current-normal-runtime-setup.json"
import importlib.util,json,os
from pathlib import Path
p=Path("scripts/e2e-current-native-normal-runtime-setup.py");s=importlib.util.spec_from_file_location("setup",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
try:
 result=m.prepare_runtime(Path(os.environ["GITHUB_WORKSPACE"]))
except ValueError as exc:
 print(json.dumps({"setupOnly":True,"qualified":False,"nativeLaunch":False,"caseAdmission":False,"failure":str(exc)},sort_keys=True));raise
print(json.dumps(result,sort_keys=True))
PY_SETUP
python3 -B - <<'PY_STAGE' > "$GE_E2E_OUTPUT_DIR/current-forward-retained-stage.json"
import importlib.util,json,os
from pathlib import Path
p=Path("scripts/e2e-current-native-normal-retained.py");s=importlib.util.spec_from_file_location("stage",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
m.verify_build_inputs(Path(os.environ["GITHUB_WORKSPACE"]))
root=Path(os.environ["GE_NATIVE_DIR"]);out=Path(os.environ["GE_E2E_OUTPUT_DIR"])
setup=json.loads((out/"current-normal-runtime-setup.json").read_bytes())
receipt=m.stage_current_host_archive(Path(os.environ["RUNNER_TEMP"])/"ge-current-native-normal-retained.zip",root,out/"current-normal-retained-runtime.json",setup)
with (root/"shadow-binary.sha256").open("x") as f:f.write(m.EXPECTED["files"]["gitdesktop"]["sha256"]+"\n")
assert m.assert_staged(root)==receipt["files"]
print(json.dumps(receipt,sort_keys=True))
PY_STAGE
python3 -B scripts/e2e-current-native-fresh-host-observe.py loader-preflight
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_SYSTEM=/dev/null GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0
unset SSH_AUTH_SOCK GIT_DIR GIT_WORK_TREE GIT_CONFIG_COUNT
git -C "$GE_NATIVE_REPO" init -b main
git -C "$GE_NATIVE_REPO" config user.name 'GitEverything Test'
git -C "$GE_NATIVE_REPO" config user.email 'test@example.invalid'
git -C "$GE_NATIVE_REPO" config commit.gpgsign false
printf 'base\n' > "$GE_NATIVE_REPO/e2e-file.txt"
git -C "$GE_NATIVE_REPO" add e2e-file.txt
git -C "$GE_NATIVE_REPO" commit -m 'private forward fixture baseline'
printf 'changed\n' >> "$GE_NATIVE_REPO/e2e-file.txt"
python3 -B - <<'PY_SEED'
import os,pathlib,json
r=pathlib.Path(os.environ["GE_NATIVE_DIR"]);repo=pathlib.Path(os.environ["GE_NATIVE_REPO"]);assert repo==r/"home"/"FixtureCheckout"
p=r/"data"/"io.github.flowforever.giteverything.e2e";p.mkdir(mode=0o700)
with (p/"settings.json").open("x") as f:json.dump({"settings":{"uiLanguage":"en","analyticsEnabled":False,"seenAnalyticsNotice":True,"recordReplay":False,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"recentRepos":[{"path":str(repo),"name":"FixtureCheckout","lastOpenedAt":"2026-12-29T00:00:00Z"}]}},f)
PY_SEED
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
python3 -B scripts/e2e-native-network-namespace.py --path-entry "$(dirname "$(readlink -f "$(command -v node)")")" -- "${command[@]}"
/usr/bin/python3 -I scripts/e2e-native-build-shadow-launch.py --conclude
test "$(sha256sum "$GE_NATIVE_DRIVER" | cut -d ' ' -f1)" = "$NATIVE_DRIVER_SHA"
verify_staged_host
python3 -B scripts/e2e-current-native-normal-forward-proof.py verify-observed
