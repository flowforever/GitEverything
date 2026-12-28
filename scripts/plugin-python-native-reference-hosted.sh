#!/usr/bin/env bash
# Opt-in scoped Linux native libtest gate, using the exact just-run app libtest binary. Not a workflow or deployment path.
set -euo pipefail
test "$#" -eq 0
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_OS:-}" = Linux
test "${GITHUB_REPOSITORY_ID:-}" = 1460836179
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${GITHUB_REF:-}" = refs/heads/test/plugin-platform-v1.1-compile
test "${GITDESKTOP_REFACTOR_PREVIEW:-}" = 1
test "$(uname -m)" = x86_64
test "${GITHUB_SHA:-}" = "${EXPECTED_SHA:?scope gate must supply reviewed source SHA}"
test "$(git rev-parse HEAD)" = "$EXPECTED_SHA"
test "$(git rev-parse HEAD^{tree})" = "${EXPECTED_TREE:?scope gate must supply reviewed source tree}"
git diff --exit-code HEAD --
test -z "${GE_NATIVE_HARNESS_SYNTHETIC_CHILD+x}"
test -z "${GE_INTERNAL_CONFINEMENT_FIXTURE_MODE+x}"
test -z "${GE_INTERNAL_CONFINEMENT_PROBE_CHILD+x}"
test -z "${TAURI_CONFIG+x}"
for name in RUSTFLAGS CARGO_ENCODED_RUSTFLAGS RUSTC_WRAPPER RUSTC_WORKSPACE_WRAPPER CARGO_BUILD_TARGET LD_PRELOAD LD_LIBRARY_PATH LD_AUDIT; do
  test -z "${!name+x}"
done
test -f dist/index.html
test -x /usr/bin/python3
# The normal Rust lane just built/ran the exact libtest once. Derive its
# executable only from that successful Cargo output, never caller input.
normal="${RUNNER_TEMP:?disposable hosted runner required}/plugin-structured-worker-native-proof"
test -f "$normal/native-tests.log"
cmp "$normal/source.txt" <(printf '%s\n%s\n' "$EXPECTED_SHA" "$EXPECTED_TREE")
relative="$(node --input-type=module -e 'import {readFileSync} from "node:fs";import {validateNative,nativeLibtestPath} from "./scripts/plugin-structured-worker-python-scope.mjs";const raw=readFileSync(process.argv[1],"utf8");validateNative("linux",raw);console.log(nativeLibtestPath(raw));' "$normal/native-tests.log")"
binary="$(pwd -P)/$relative"
test -f "$binary" && test -x "$binary" && test ! -L "$binary"
test "$(realpath -e "$binary")" = "$binary"
test "$(od -An -tx1 -N6 "$binary" | tr -d ' \n')" = 7f454c460201
proof="$RUNNER_TEMP/plugin-python-native-reference-proof"
mkdir -m 700 "$proof"
node scripts/plugin-structured-worker-python-scope.mjs > "$proof/source-scope.json"
cmp "$normal/source-scope.json" "$proof/source-scope.json"
printf '%s\n%s\n' "$EXPECTED_SHA" "$EXPECTED_TREE" > "$proof/source.txt"
printf '%s\n' 'native-harness-inner-wire synthetic Rust-host ↔ Python fixture; not real provider approval' > "$proof/scope.txt"
sha256sum packages/plugin-sdk/python-native-reference.py src-tauri/src/extensions/broker/harness_process.rs src-tauri/Cargo.lock > "$proof/source-inputs.sha256"
rustc +1.98.0 -vV > "$proof/rust-version.txt"
/usr/bin/python3 --version > "$proof/python-version.txt" 2>&1
prefix='extensions::broker::harness_process::tests::'
tests=(
  "${prefix}real_python_native_fixture_cancel_terminal_and_same_session_followup"
  "${prefix}real_python_native_fixture_delayed_old_terminal_cannot_settle_new_scope"
  "${prefix}real_python_native_fixture_stall_kills_reaps_without_terminal"
)
printf '%s\n' "${tests[@]}" > "$proof/expected-tests.txt"
printf '%s\n' "$relative" > "$proof/same-libtest-path.txt"
sha256sum "$binary" > "$proof/same-libtest-before.sha256"
(cd src-tauri && "$binary" --ignored --exact "${tests[@]}" --test-threads=1) 2>&1 | tee "$proof/native-tests.log"
sha256sum "$binary" > "$proof/same-libtest-after.sha256"
cmp "$proof/same-libtest-before.sha256" "$proof/same-libtest-after.sha256"
for name in "${tests[@]}"; do
  test "$(grep -Fxc "test $name ... ok" "$proof/native-tests.log")" -eq 1
done
test "$(grep -cE '^test .* \.\.\. ok$' "$proof/native-tests.log")" -eq 3
grep -E '^test result: ok\. 3 passed; 0 failed; 0 ignored; 0 measured; [0-9]+ filtered out; finished in .*$' "$proof/native-tests.log"
git diff --exit-code HEAD --
sha256sum -c "$proof/source-inputs.sha256"
node --input-type=module -e 'import {readFileSync} from "node:fs";import {validatePythonIgnored} from "./scripts/plugin-structured-worker-python-scope.mjs";const r=n=>readFileSync(process.argv[1]+"/"+n,"utf8");console.log(JSON.stringify(validatePythonIgnored(r("native-tests.log"),r("same-libtest-path.txt"),r("same-libtest-before.sha256"),r("same-libtest-after.sha256"))));' "$proof" > "$proof/receipt.json"
node scripts/plugin-structured-worker-python-scope.mjs > "$proof/source-scope-after.json"
cmp "$proof/source-scope.json" "$proof/source-scope-after.json"
(cd "$proof" && sha256sum *.txt *.log *.sha256 *.json > SHA256SUMS)
