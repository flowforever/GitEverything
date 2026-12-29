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
# A disconnected xdg-document-portal FUSE mount can survive dbus-run-session.
# Read the kernel mount table (mountpoint/stat can fail on a disconnected
# endpoint). Only unmount this fixture's exact portal mount, never a real one.
cleanup() {
  local result=$? doc="$GE_NATIVE_DIR/runtime/doc" kind
  local attempt
  # GitHub's disposable runner temp path contains no mountinfo escapes.
  case "$doc" in *[[:space:]]*|*\\*) echo "Unexpected escaped fixture path" >&2; exit 1;; esac
  fixture_mount_type() {
    awk -v path="$doc" '$5 == path {for (i=7;i<=NF;i++) if ($i=="-") {print $(i+1); break}}' /proc/self/mountinfo
  }
  for attempt in $(seq 1 50); do
    kind=$(fixture_mount_type) || exit 1
    if test -z "$kind"; then break; fi
    if test "$kind" != fuse.portal; then
      echo "Refusing cleanup with unexpected fixture mount type: $kind" >&2
      exit 1
    fi
    # Lazy detach is appropriate only for this private, already-terminated
    # fixture portal. It also handles ENOTCONN without walking the mount.
    if command -v fusermount3 >/dev/null; then
      fusermount3 -uz -- "$doc" 2>/dev/null || true
    elif command -v fusermount >/dev/null; then
      fusermount -uz -- "$doc" 2>/dev/null || true
    fi
    sleep .2
  done
  kind=$(fixture_mount_type) || exit 1
  if test -n "$kind"; then
    echo "Fixture document portal mount remains; leave fixture directory intact" >&2
    exit 1
  fi
  rm -rf --one-file-system -- "$GE_NATIVE_DIR" || exit 1
  exit "$result"
}
trap cleanup EXIT
# Unique identifier and loopback-only updater; build a local test binary,
# never use production signing credentials or a real configured account.
if test "${1:-}" = "--retained-native-consumer"; then
  test "$#" = 2
  test "$GITHUB_EVENT_NAME" = workflow_dispatch
  test "$GITHUB_REF" = refs/heads/test/e2e-current-linux-discard-retained-context-qualified
  test "${GE_RETAINED_PROFILE:-}" = refactor-baseline
  test "$2" = "$RUNNER_TEMP/ge-native-retained-consumer"
  python3 -B scripts/e2e-native-linux-consumer.py check-stage "$2" "$RUNNER_TEMP/ge-native-retained.zip"
  cp "$2/gitdesktop" "$GE_NATIVE_DIR/gitdesktop"
  cp "$2/tauri-driver" "$GE_NATIVE_DIR/tauri-driver"
  chmod 500 "$GE_NATIVE_DIR/gitdesktop" "$GE_NATIVE_DIR/tauri-driver"
  python3 -B scripts/e2e-native-linux-consumer.py check-launch "$GE_NATIVE_DIR" "$RUNNER_TEMP/ge-native-retained.zip"
  export GE_NATIVE_DRIVER="$GE_NATIVE_DIR/tauri-driver"
elif test "${1:-}" = "--retained-native-slot"; then
  test "$#" = 2
  test "$GITHUB_EVENT_NAME" = workflow_dispatch
  test "$GITHUB_REF" = refs/heads/test/e2e-current-linux-discard-retained
  test "${GE_RETAINED_PROFILE:-}" = refactor-baseline
  test "$2" = "$RUNNER_TEMP/ge-native-retained-consumer"
  python3 -B scripts/e2e-native-linux-retained.py check-stage "$2" "$RUNNER_TEMP/ge-native-retained.zip" "$GE_ARTIFACT_DIGEST"
  for member in gitdesktop tauri-driver test-config.json manifest.json; do
    test -f "$2/$member" && test ! -L "$2/$member"
  done
  cp "$2/gitdesktop" "$GE_NATIVE_DIR/gitdesktop"
  cp "$2/tauri-driver" "$GE_NATIVE_DIR/tauri-driver"
  chmod 500 "$GE_NATIVE_DIR/gitdesktop" "$GE_NATIVE_DIR/tauri-driver"
  python3 -B scripts/e2e-native-linux-retained.py check-launch "$GE_NATIVE_DIR" "$RUNNER_TEMP/ge-native-retained.zip" "$GE_ARTIFACT_DIGEST"
  export GE_NATIVE_DRIVER="$GE_NATIVE_DIR/tauri-driver"
else
  test "$#" = 0
cat > "$GE_NATIVE_DIR/test-config.json" <<'JSON'
{"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}
JSON
VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config "$GE_NATIVE_DIR/test-config.json"
test -x src-tauri/target/release/gitdesktop
cp src-tauri/target/release/gitdesktop "$GE_NATIVE_DIR/gitdesktop"
  export GE_NATIVE_DRIVER=tauri-driver
fi
export GE_NATIVE_REPO="$GE_NATIVE_DIR/home/FixtureCheckout"
export GE_NATIVE_BIN="$GE_NATIVE_DIR/gitdesktop"
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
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
  "$GE_NATIVE_DRIVER" --port 4444 --native-port 4445 --native-driver /usr/bin/WebKitWebDriver     >"$GE_E2E_OUTPUT_DIR/driver.log" 2>&1 &
  driver=$!
  trap "kill $driver $wm 2>/dev/null || true; wait $driver $wm 2>/dev/null || true" EXIT
  node scripts/e2e-native-linux.mjs
'
