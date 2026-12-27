#!/usr/bin/env bash
# Real hosted macOS WKWebView GUI, using the isolated test-only embedded driver.
# No native-picker or signed DMG claim; no TCC, permissions or OS changes.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_OS:-}" = macOS
test -n "${RUNNER_TEMP:-}"
umask 077
export GE_NATIVE_DIR
GE_NATIVE_DIR=$(mktemp -d "$RUNNER_TEMP/ge-native-mac.XXXXXX")
GE_NATIVE_DIR=$(cd "$GE_NATIVE_DIR" && pwd -P)
export GE_NATIVE_REPO="$GE_NATIVE_DIR/home/FixtureCheckout"
export GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop"
export GE_NATIVE_PROFILE="$GE_NATIVE_DIR/profile"
export GE_E2E_OUTPUT_DIR="${GE_E2E_OUTPUT_DIR:-$RUNNER_TEMP/ge-native-mac-evidence}"
overlay="$GE_NATIVE_DIR/source"
source_root="$PWD"
mkdir -p "$GE_E2E_OUTPUT_DIR" "$GE_NATIVE_REPO" "$GE_NATIVE_PROFILE" "$GE_NATIVE_DIR/home"
{ sw_vers; uname -m; } > "$GE_E2E_OUTPUT_DIR/runner-platform.txt"
app_pid=""
stop_app() {
  if test -n "$app_pid"; then
    kill -TERM "$app_pid" 2>/dev/null || true
    for _ in $(seq 1 50); do
      if ! kill -0 "$app_pid" 2>/dev/null; then break; fi
      sleep .1
    done
    if kill -0 "$app_pid" 2>/dev/null; then kill -KILL "$app_pid" 2>/dev/null || true; fi
    wait "$app_pid" 2>/dev/null || true
    app_pid=""
  fi
}
cleanup() {
  stop_app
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
import json, pathlib, secrets, sys
d = pathlib.Path(sys.argv[1])
base = json.loads((d/"source/src-tauri/tauri.conf.json").read_text())
windows = base["app"]["windows"]
assert len(windows) == 1
assert "dataStoreIdentifier" not in windows[0]
# The pinned Tauri codegen emits the wrong Rust type for a JSON array here.
# The guarded test overlay assigns this 16-byte identity at runtime instead.
(d/"test-webview-id.txt").write_text(secrets.token_hex(16) + "\n")
config = {"productName": "GitEverything E2E", "identifier": "io.github.flowforever.giteverything.e2e.mac",
          "app": {"appDirectoriesOverride": str(d/"profile"), "windows": windows},
          "bundle": {"active": False},
          "plugins": {"updater": {"endpoints": ["https://127.0.0.1:18443/latest.json"]}}}
(d/"test-config.json").write_text(json.dumps(config, indent=2))
PY
cp "$GE_NATIVE_DIR/test-config.json" "$GE_E2E_OUTPUT_DIR/test-config.json"
export GE_NATIVE_WEBVIEW_ID
GE_NATIVE_WEBVIEW_ID=$(cat "$GE_NATIVE_DIR/test-webview-id.txt")
printf '%s\n' "$GE_NATIVE_WEBVIEW_ID" > "$GE_E2E_OUTPUT_DIR/test-webview-id.txt"
(
  cd "$overlay"
  pnpm install --frozen-lockfile
  VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config "$GE_NATIVE_DIR/test-config.json"
  cp src-tauri/target/release/gitdesktop "$GE_NATIVE_BIN"
)
python3 scripts/e2e-prepare-embedded.py verify "$overlay" "$GE_E2E_OUTPUT_DIR"
shasum -a 256 "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/test-binary-sha256.txt"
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
if test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-worktree-cross-repo; then
  node scripts/e2e-native-desktop-cross-worktree-fixtures.mjs
fi
if test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-global-worktrees; then
  node scripts/e2e-native-desktop-global-worktrees.mjs
fi
export HOME="$GE_NATIVE_DIR/home" CFFIXED_USER_HOME="$GE_NATIVE_DIR/home"
export GD_SETTINGS_DIR="$GE_NATIVE_PROFILE" TAURI_WEBDRIVER_PORT=4444 LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8
start_app() {
  local label="$1" listener
  # A listening port owned by anything besides the launched test app is a failure.
  if lsof -nP -iTCP:4444 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Test port already occupied"; return 1
  fi
  "$GE_NATIVE_BIN" > "$GE_E2E_OUTPUT_DIR/app-$label.log" 2>&1 &
  app_pid=$!
  listener=""
  for _ in $(seq 1 150); do
    kill -0 "$app_pid" 2>/dev/null || { echo "Test app exited"; return 1; }
    listener=$(lsof -nP -a -p "$app_pid" -iTCP:4444 -sTCP:LISTEN -Fn 2>/dev/null | grep '^n' || true)
    if test -n "$listener"; then break; fi
    sleep .2
  done
  test "$listener" = 'n127.0.0.1:4444' || { echo "Embedded server not exclusively loopback"; return 1; }
  if test "${GE_NATIVE_DESKTOP_GIT_SCENARIO:-}" = desktop-stash-complete; then
    # Bind scoped native input helper to this exact app process; only this
    # hosted case will consume the PID, never other desktop scenarios.
    export GE_NATIVE_PID="$app_pid"
  fi
  grep -Fx "GE_NATIVE_WEBVIEW_ID_APPLIED=$GE_NATIVE_WEBVIEW_ID" "$GE_E2E_OUTPUT_DIR/app-$label.log"
}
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
