#!/usr/bin/env bash
# Optional timing pilot: build exactly once on the same hosted Intel Mac.
# Canonical producer remains untouched; this does not admit any Case.
# No native-picker or signed DMG claim; no TCC, permissions or OS changes.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_OS:-}" = macOS
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_ARCH:-}" = X64 && test "$(uname -m)" = x86_64
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_EVENT_NAME:-}" = pull_request
test "${GITHUB_HEAD_REF:-}" = test/e2e-parallel-full-product-coverage
python3 - <<'GUARD'
import json,os
event=json.load(open(os.environ["GITHUB_EVENT_PATH"]))
assert event["number"]==351
assert event["pull_request"]["head"]["repo"]["id"]==1460836179
assert event["pull_request"]["head"]["repo"]["full_name"]=="flowforever/GitEverything"
GUARD
test -n "${RUNNER_TEMP:-}"
test "${GE_MAC_SINGLE_BUILD_PILOT:-}" = true
test -z "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}"
umask 077
export GE_NATIVE_DIR
GE_NATIVE_DIR=$(mktemp -d "$RUNNER_TEMP/ge-native-mac.XXXXXX")
GE_NATIVE_DIR=$(cd "$GE_NATIVE_DIR" && pwd -P)
export GE_NATIVE_REPO="$GE_NATIVE_DIR/home/FixtureCheckout"
export GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop"
export GE_NATIVE_PROFILE="$GE_NATIVE_DIR/profile"
export GE_E2E_OUTPUT_DIR="${GE_E2E_OUTPUT_DIR:-$RUNNER_TEMP/ge-native-mac-single-build-pilot}"
pilot_output="$GE_E2E_OUTPUT_DIR"
export GE_MAC_PILOT_OUTPUT="$pilot_output"
overlay="$GE_NATIVE_DIR/source"
source_root="$PWD"
test "$pilot_output" = "$RUNNER_TEMP/ge-native-mac-single-build-pilot"
mkdir "$pilot_output"
python3 scripts/e2e-native-mac-pilot-isolation.py initial
{ sw_vers; uname -m; } > "$GE_E2E_OUTPUT_DIR/runner-platform.txt"
app_pid=""
stop_app() {
  if test -n "$app_pid"; then
    # Do not target unrelated PID if the saved child already exited/reused.
    if kill -0 "$app_pid" 2>/dev/null; then
      test "$(ps -p "$app_pid" -o comm=)" = "$GE_NATIVE_BIN" || { echo "Unexpected child executable"; return 1; }
      kill -TERM "$app_pid" 2>/dev/null || true
    fi
    for _ in $(seq 1 50); do
      if ! kill -0 "$app_pid" 2>/dev/null; then break; fi
      sleep .1
    done
    if kill -0 "$app_pid" 2>/dev/null; then
      test "$(ps -p "$app_pid" -o comm=)" = "$GE_NATIVE_BIN" || { echo "Unexpected child executable"; return 1; }
      kill -KILL "$app_pid" 2>/dev/null || true
    fi
    wait "$app_pid" 2>/dev/null || true
    app_pid=""
  fi
}
cleanup() {
  stop_app || return 1
  if test -f "$overlay/.git"; then git -C "$source_root" worktree remove --force "$overlay" || true; fi
  rm -rf -- "$GE_NATIVE_DIR"
}
trap cleanup EXIT
# Apply the same guarded overlay as Windows; no changes to shipping sources.
git worktree add --detach "$overlay" "$GITHUB_SHA"
python3 scripts/e2e-prepare-embedded.py prepare "$overlay" "$GE_E2E_OUTPUT_DIR"
cargo fetch --manifest-path "$overlay/src-tauri/Cargo.toml"
python3 scripts/e2e-prepare-embedded.py verify "$overlay" "$GE_E2E_OUTPUT_DIR"
# A test identifier, absolute dedicated app data root and random WKWebView data
# store ID. No existing user data or updater endpoints can enter this fixture.
python3 - "$GE_NATIVE_DIR" <<'PY'
import json, pathlib, sys
d = pathlib.Path(sys.argv[1])
base = json.loads((d/"source/src-tauri/tauri.conf.json").read_text())
windows = base["app"]["windows"]
assert len(windows) == 1
assert "dataStoreIdentifier" not in windows[0]
# The pinned Tauri codegen emits the wrong Rust type for a JSON array here.
# The guarded test overlay assigns this 16-byte identity at runtime instead.
config = {"productName": "GitEverything E2E", "identifier": "io.github.flowforever.giteverything.e2e.mac",
          "app": {"appDirectoriesOverride": str(d/"profile"), "windows": windows},
          "bundle": {"active": False},
          "plugins": {"updater": {"endpoints": ["https://127.0.0.1:18443/latest.json"]}}}
(d/"test-config.json").write_text(json.dumps(config, indent=2))
PY
cp "$GE_NATIVE_DIR/test-config.json" "$GE_E2E_OUTPUT_DIR/test-config.json"
export GE_NATIVE_WEBVIEW_ID
printf 'phase\tseconds\n' > "$pilot_output/pilot-timings.tsv"
build_started=$(date +%s)
(
  cd "$overlay"
  pnpm install --frozen-lockfile
  VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config "$GE_NATIVE_DIR/test-config.json"
  cp src-tauri/target/release/gitdesktop "$GE_NATIVE_BIN"
)
printf 'build\t%s\n' "$(( $(date +%s) - build_started ))" >> "$pilot_output/pilot-timings.tsv"
python3 scripts/e2e-prepare-embedded.py verify "$overlay" "$GE_E2E_OUTPUT_DIR"
shasum -a 256 "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/test-binary-sha256.txt"
start_app() {
  local label="$1" listener
  # A listening port owned by anything besides the launched test app is a failure.
  if lsof -nP -iTCP:4444 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Test port already occupied"; return 1
  fi
  "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/app-$label.log" 2>&1 &
  app_pid=$!
  export GE_NATIVE_PID="$app_pid"
  listener=""
  for _ in $(seq 1 150); do
    kill -0 "$app_pid" 2>/dev/null || { echo "Test app exited"; return 1; }
    listener=$(lsof -nP -a -p "$app_pid" -iTCP:4444 -sTCP:LISTEN -Fn 2>/dev/null | grep '^n' || true)
    if test -n "$listener"; then break; fi
    sleep .2
  done
  test "$listener" = 'n127.0.0.1:4444' || { echo "Embedded server not exclusively loopback"; return 1; }
  test "$(ps -p "$app_pid" -o comm=)" = "$GE_NATIVE_BIN" || { echo "Unexpected child executable"; return 1; }
  grep -Fx "GE_NATIVE_WEBVIEW_ID_APPLIED=$GE_NATIVE_WEBVIEW_ID" "$GE_E2E_OUTPUT_DIR/app-$label.log"
}

# Fresh home/profile at the same absolute compiled destination for each scenario.
# Any failure ends this pilot red; the earlier scenario artifact remains available.
for pilot_scenario in core desktop-branch-history; do
  scenario_started=$(date +%s)
  export GE_MAC_PILOT_SCENARIO="$pilot_scenario"
  export GE_E2E_OUTPUT_DIR="$pilot_output/$pilot_scenario"
  mkdir "$GE_E2E_OUTPUT_DIR"
  if test "$pilot_scenario" = core; then
    export GE_NATIVE_DESKTOP_GIT_SCENARIO=""
  else
    export GE_NATIVE_DESKTOP_GIT_SCENARIO="$pilot_scenario"
  fi
  test -z "$app_pid"
  if lsof -nP -iTCP:4444 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Previous test listener remains"; exit 1
  fi
  python3 scripts/e2e-native-mac-pilot-isolation.py scenario
  # Fresh random runtime WK store per scenario, same identifier within fresh/seeded pair.
  GE_NATIVE_WEBVIEW_ID=$(cat "$GE_E2E_OUTPUT_DIR/test-webview-id.txt")
  cp "$pilot_output/test-config.json" "$GE_E2E_OUTPUT_DIR/test-config.json"
  python3 scripts/e2e-prepare-embedded.py verify "$overlay" "$GE_E2E_OUTPUT_DIR"
  shasum -a 256 "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/test-binary-sha256.txt"
  cmp "$pilot_output/test-binary-sha256.txt" "$GE_E2E_OUTPUT_DIR/test-binary-sha256.txt"
  export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
  git -C "$GE_NATIVE_REPO" init -b main
  git -C "$GE_NATIVE_REPO" config user.name 'GitEverything Test'
  git -C "$GE_NATIVE_REPO" config user.email test@example.invalid
  git -C "$GE_NATIVE_REPO" config commit.gpgsign false
  git -C "$GE_NATIVE_REPO" config core.autocrlf false
  printf 'base\n' > "$GE_NATIVE_REPO/e2e-file.txt"
  git -C "$GE_NATIVE_REPO" add e2e-file.txt
  git -C "$GE_NATIVE_REPO" commit -m 'fixture baseline'
  printf 'changed\n' >> "$GE_NATIVE_REPO/e2e-file.txt"
  export HOME="$GE_NATIVE_DIR/home" CFFIXED_USER_HOME="$GE_NATIVE_DIR/home"
  export GD_SETTINGS_DIR="$GE_NATIVE_PROFILE" TAURI_WEBDRIVER_PORT=4444 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
test ! -e "$GE_NATIVE_PROFILE/settings.json"
start_app fresh
node scripts/e2e-native-macos.mjs fresh
stop_app
# Seed only the documented real settings store in the already verified test
# profile to decouple Git GUI proof from native file picker/TCC automation.
# This does not count as Add/Open Folder picker coverage.
python3 - <<'PY'
import json, os, pathlib, datetime
root = pathlib.Path(os.environ["GE_NATIVE_PROFILE"])
directory = pathlib.Path(os.environ["GE_NATIVE_DIR"])
checkout = pathlib.Path(os.environ["GE_NATIVE_REPO"])
assert root.parent == directory and checkout == directory/"home"/"FixtureCheckout"
assert (checkout/".git").is_dir()
recent = [{"path": str(checkout), "name": "FixtureCheckout", "lastOpenedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()}]
if os.environ.get("GE_NATIVE_DESKTOP_GIT_SCENARIO") in ("desktop-worktree-cross-repo","desktop-global-worktrees"):
    second=directory/"desktop-worktrees"/"home"/"FixtureCheckout"
    assert second.resolve()==second and (second/".git").is_dir()
    # Deliberately same name, independent full path. Registration is a fixture
    # only; actual Repo card selection + Create/Open are the user actions.
    recent.append({"path":str(second),"name":"FixtureCheckout","lastOpenedAt":datetime.datetime.now(datetime.timezone.utc).isoformat()})
(root/"settings.json").write_text(json.dumps({"settings":{"recentRepos":recent}}))
PY
start_app seeded
node scripts/e2e-native-macos.mjs seeded
stop_app

  test -z "$app_pid"
  python3 scripts/e2e-native-mac-pilot-isolation.py archive
  printf '%s\t%s\n' "$pilot_scenario" "$(( $(date +%s) - scenario_started ))" >> "$pilot_output/pilot-timings.tsv"
done
