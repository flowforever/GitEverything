#!/usr/bin/env bash
# Actual Tauri binary/WebKit + native folder picker in a disposable Linux CI desktop.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true || { echo "Run only on disposable hosted CI"; exit 1; }
test "${RUNNER_OS:-}" = Linux
test -n "${RUNNER_TEMP:-}"
umask 077
export GE_NATIVE_DIR
GE_NATIVE_DIR=$(mktemp -d "$RUNNER_TEMP/ge-native-e2e.XXXXXX")
export GE_E2E_OUTPUT_DIR="${GE_E2E_OUTPUT_DIR:-$RUNNER_TEMP/ge-native-e2e-evidence}"
mkdir -p "$GE_E2E_OUTPUT_DIR" "$GE_NATIVE_DIR"/{home,cache,config,data,runtime} "$GE_NATIVE_DIR/home/FixtureCheckout"
trap 'rm -rf -- "$GE_NATIVE_DIR"' EXIT
# Unique identifier and loopback-only updater; build a local test binary,
# never use production signing credentials or a real configured account.
cat > "$GE_NATIVE_DIR/test-config.json" <<'JSON'
{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}
JSON
VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config "$GE_NATIVE_DIR/test-config.json"
test -x src-tauri/target/release/gitdesktop
cp src-tauri/target/release/gitdesktop "$GE_NATIVE_DIR/gitdesktop"
export GE_NATIVE_REPO="$GE_NATIVE_DIR/home/FixtureCheckout"
export GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop"
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
git -C "$GE_NATIVE_REPO" init -b main
git -C "$GE_NATIVE_REPO" config user.name "GitEverything Test"
git -C "$GE_NATIVE_REPO" config user.email "test@example.invalid"
git -C "$GE_NATIVE_REPO" config commit.gpgsign false
printf 'base\n' > "$GE_NATIVE_REPO/e2e-file.txt"
git -C "$GE_NATIVE_REPO" add e2e-file.txt
git -C "$GE_NATIVE_REPO" commit -m "fixture baseline"
printf 'changed\n' >> "$GE_NATIVE_REPO/e2e-file.txt"
cat > "$GE_NATIVE_DIR/launch" <<'APP'
#!/usr/bin/env bash
set -euo pipefail
export HOME="$GE_NATIVE_DIR/home" XDG_CONFIG_HOME="$GE_NATIVE_DIR/config"
export XDG_CACHE_HOME="$GE_NATIVE_DIR/cache" XDG_DATA_HOME="$GE_NATIVE_DIR/data"
export XDG_RUNTIME_DIR="$GE_NATIVE_DIR/runtime" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
export LANG=C.UTF-8 LC_ALL=C.UTF-8
exec "$GE_NATIVE_BIN" "$@"
APP
chmod u+x "$GE_NATIVE_DIR/launch"
# Run both the driver and the native dialog automation in the same private Xvfb.
# Give the portal, driver, WM and app the same disposable home. The GTK
# Home navigation then reveals only the synthetic checkout, not runner files.
export HOME="$GE_NATIVE_DIR/home" XDG_CONFIG_HOME="$GE_NATIVE_DIR/config"
export XDG_CACHE_HOME="$GE_NATIVE_DIR/cache" XDG_DATA_HOME="$GE_NATIVE_DIR/data"
export XDG_RUNTIME_DIR="$GE_NATIVE_DIR/runtime" NO_AT_BRIDGE=0
export LANG=C.UTF-8 LC_ALL=C.UTF-8
xvfb-run -a dbus-run-session -- bash -c '
  set -euo pipefail
  # A real window manager keeps GTK dialogs on-screen and makes focus and
  # native keyboard delivery reliable under the private virtual display.
  openbox --sm-disable >"$GE_E2E_OUTPUT_DIR/window-manager.log" 2>&1 &
  wm=$!
  for attempt in $(seq 1 50); do
    if xprop -root _NET_SUPPORTING_WM_CHECK | grep -q "window id"; then break; fi
    sleep .1
  done
  xprop -root _NET_SUPPORTING_WM_CHECK | grep -q "window id"
  tauri-driver --port 4444 --native-port 4445 --native-driver /usr/bin/WebKitWebDriver     >"$GE_E2E_OUTPUT_DIR/driver.log" 2>&1 &
  driver=$!
  trap "kill $driver $wm 2>/dev/null || true; wait $driver $wm 2>/dev/null || true" EXIT
  node scripts/e2e-native-linux.mjs
'
