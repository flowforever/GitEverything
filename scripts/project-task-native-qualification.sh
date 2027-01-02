#!/usr/bin/env bash
# Manual, non-admitting Linux source-native qualification. One locked offline
# test compile, then separate actual installed-tool fixtures in empty netns.
# Never run from a release/publish job; no toolchain install/download here.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[[ "$(uname -s)" == Linux && "$(id -u)" != 0 ]] || { echo "Linux nonroot runner required" >&2; exit 2; }
[[ $# -gt 0 ]] || {
  echo "usage: bash scripts/project-task-native-qualification.sh npm pnpm yarn1 yarn4 cargo go python maven gradle" >&2; exit 2;
}
: "${GE_QUAL_EXPECT_COMMIT:?provide exact approved qualification commit}"
[[ "$GE_QUAL_EXPECT_COMMIT" =~ ^[0-9a-f]{40}$ && "$(git rev-parse HEAD)" == "$GE_QUAL_EXPECT_COMMIT" ]] || {
  echo "source commit mismatch" >&2; exit 2;
}
[[ -z "$(git status --porcelain --untracked-files=normal)" ]] || { echo "exact clean source required" >&2; exit 2; }
for tool in cargo python3 sudo unshare setpriv ip sha256sum; do
  command -v "$tool" >/dev/null || { echo "unavailable prerequisite: $tool" >&2; exit 2; }
done
declare -A seen=()
for profile in "$@"; do
  case "$profile" in npm|pnpm|yarn1|yarn4|cargo|go|python|maven|gradle) ;;
    *) echo "unsupported qualification profile: $profile" >&2; exit 2;;
  esac
  [[ ! -v "seen[$profile]" ]] || { echo "duplicate profile: $profile" >&2; exit 2; }
  seen["$profile"]=1
done
scratch="$(mktemp -d /tmp/ge-native-project-qualification.XXXXXXXX)"
# Only this script-created scratch receipt/log directory is removed.
trap 'rm -rf -- "$scratch"' EXIT
# The repository's usual trusted native dependency preparation must already
# be complete. Fail unavailable rather than implicitly fetching tool/deps.
if ! (cd src-tauri && cargo test --locked --offline --lib --no-run --message-format=json > "$scratch/compile.jsonl"); then
  python3 - "$scratch/compile.jsonl" <<'PYERR'
import json, pathlib, sys
for line in pathlib.Path(sys.argv[1]).read_text().splitlines():
    try:
        value = json.loads(line)
    except ValueError:
        continue
    message = value.get("message", {}) if value.get("reason") == "compiler-message" else {}
    if message.get("level") == "error":
        print(message.get("rendered") or message.get("message") or "compiler error", file=sys.stderr)
PYERR
  echo "offline native test compilation failed or dependency cache unavailable" >&2
  exit 2
fi
binary="$(python3 - "$scratch/compile.jsonl" <<'PY'
import json, pathlib, sys
matches = set()
for line in pathlib.Path(sys.argv[1]).read_text().splitlines():
    try:
        value = json.loads(line)
    except ValueError:
        continue
    if value.get("reason") == "compiler-artifact" and value.get("target", {}).get("name") == "gitdesktop_lib" and value.get("profile", {}).get("test") is True and value.get("executable"):
        matches.add(str(pathlib.Path(value["executable"]).resolve(strict=True)))
if len(matches) != 1:
    raise SystemExit("exact one native library test binary required")
print(matches.pop())
PY
)"
[[ -x "$binary" ]] || { echo "native test binary unavailable" >&2; exit 2; }
printf 'GE_NATIVE_QUALIFICATION_SOURCE commit=%s test_binary_sha256=%s\n' "$GE_QUAL_EXPECT_COMMIT" "$(sha256sum "$binary" | cut -d' ' -f1)"
uid="$(id -u)"; gid="$(id -g)"
run_isolated(){
  # sudo creates the *test* namespace only; no root task or ambient auth.
  # The native test independently refuses root or non-loopback interfaces.
  # Gradle may use local loopback IPC for its single-use daemon. Bring
  # up only loopback inside the new isolated namespace; no external route.
  sudo -n -- unshare --net -- /bin/sh -eu -c '
    uid=$1; gid=$2; shift 2
    ip link set lo up
    exec setpriv --reuid "$uid" --regid "$gid" --clear-groups --no-new-privs -- \
      env -i PATH=/usr/bin:/bin LANG=C.UTF-8 GE_NATIVE_TASK_QUALIFICATION=1 "$@"
  ' qualification "$uid" "$gid" "$@"
}
receipt_test="extensions::broker::project_context::native_issuer::polyglot::runner::receipt_qualification_contract::language_run_stop_receipt_is_bound_to_exact_lease_scope_and_run"
if ! run_isolated "$binary" --exact "$receipt_test" --nocapture --test-threads=1 > "$scratch/receipt.log" 2>&1; then
  cat "$scratch/receipt.log"; echo "native owned-run receipt contract failed or isolation unavailable" >&2; exit 2
fi
cat "$scratch/receipt.log"
grep -Eq 'test result: ok\. 1 passed; 0 failed' "$scratch/receipt.log" || { echo "receipt test not executed" >&2; exit 2; }

# Maven's official distribution config parser must admit the genuine aligned
# directives while still rejecting escaping/unknown/duplicate tokens.
if [[ -v "seen[maven]" ]]; then
  maven_config_test="extensions::broker::project_task_plan::polyglot_plan::jvm::official_maven_configuration_tests::official_horizontal_alignment_keeps_closed_directives"
  if ! run_isolated "$binary" --exact "$maven_config_test" --nocapture --test-threads=1 > "$scratch/maven-config.log" 2>&1; then
    cat "$scratch/maven-config.log"; echo "Maven exact configuration contract failed or isolation unavailable" >&2; exit 2
  fi
  cat "$scratch/maven-config.log"
  grep -Eq 'test result: ok\. 1 passed; 0 failed' "$scratch/maven-config.log" || { echo "Maven configuration test not executed" >&2; exit 2; }
fi

run_profile(){
  local profile="$1" test_name keys key
  local -a env_args=()
  case "$profile" in
    npm) test_name=installed_npm; keys="GE_QUAL_NODE GE_QUAL_NPM_ROOT GE_QUAL_NPM_VERSION";;
    pnpm) test_name=installed_pnpm; keys="GE_QUAL_NODE GE_QUAL_PNPM_ROOT GE_QUAL_PNPM_VERSION";;
    yarn1) test_name=installed_yarn1; keys="GE_QUAL_NODE GE_QUAL_YARN1_ROOT GE_QUAL_YARN1_VERSION";;
    yarn4) test_name=installed_yarn4; keys="GE_QUAL_NODE GE_QUAL_YARN4_ROOT GE_QUAL_YARN4_VERSION";;
    cargo) test_name=installed_cargo; keys="GE_QUAL_CARGO";;
    go) test_name=installed_go; keys="GE_QUAL_GO";;
    python) test_name=installed_python; keys="GE_QUAL_PYTHON";;
    maven) test_name=installed_maven_validate; keys="GE_QUAL_JDK GE_QUAL_MAVEN_ROOT";;
    gradle) test_name=installed_gradle; keys="GE_QUAL_JDK GE_QUAL_GRADLE_ROOT";;
  esac
  for key in $keys; do
    [[ -n "${!key:-}" ]] || { echo "GE_NATIVE_QUALIFICATION_UNAVAILABLE profile=$profile missing=$key"; return 1; }
    env_args+=("$key=${!key}")
  done
  # Independent profile roots, private manager homes, no real repository.
  local name="extensions::broker::project_task_plan::native_qualification::$test_name"
  if run_isolated "${env_args[@]}" "$binary" --ignored --exact "$name" --nocapture --test-threads=1 > "$scratch/$profile.log" 2>&1; then
    cat "$scratch/$profile.log"
    if grep -Eq 'test result: ok\. 1 passed; 0 failed' "$scratch/$profile.log" && grep -Eq 'GE_NATIVE_QUALIFICATION .*native_ui=not_tested' "$scratch/$profile.log"; then
      echo "GE_NATIVE_QUALIFICATION_COMPLETED profile=$profile"
      return 0
    fi
    echo "GE_NATIVE_QUALIFICATION_UNAVAILABLE profile=$profile reason=zero_or_unwitnessed"
  else
    cat "$scratch/$profile.log"
    echo "GE_NATIVE_QUALIFICATION_FAILED_OR_UNAVAILABLE profile=$profile"
  fi
  return 1
}
# Single build followed by bounded independent profile execution. Large
# JVM and compiler jobs share runner memory, so default at two workers.
jobs="${GE_QUAL_JOBS:-2}"
[[ "$jobs" =~ ^[1-4]$ ]] || { echo "GE_QUAL_JOBS must be 1 through 4" >&2; exit 2; }
declare -a pids=()
failed=0
wait_group(){
  local pid
  for pid in "${pids[@]}"; do if ! wait "$pid"; then failed=1; fi; done
  pids=()
}
for profile in "$@"; do
  run_profile "$profile" &
  pids+=("$!")
  if [[ "${#pids[@]}" -ge "$jobs" ]]; then wait_group; fi
done
wait_group
exit "$failed"
