#!/usr/bin/env bash
# One isolated native Tauri desktop invocation; the caller validates fixture.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
test -n "${GE_NATIVE_DIR:-}"
test -n "${GE_E2E_OUTPUT_DIR:-}"
test -x "$GE_NATIVE_DIR/launch"
test ! -e "$GE_NATIVE_DIR/xvfb-tmp" && test ! -L "$GE_NATIVE_DIR/xvfb-tmp"
mkdir -m 700 -- "$GE_NATIVE_DIR/xvfb-tmp"
export TMPDIR="$GE_NATIVE_DIR/xvfb-tmp"
xvfb-run -a dbus-run-session -- bash -c '
  set -euo pipefail
  # A real window manager keeps GTK dialogs on-screen and makes focus and
  # native keyboard delivery reliable under the private virtual display.
  if ! python3 -B scripts/e2e-native-display-ready.py >"$GE_E2E_OUTPUT_DIR/display-readiness.log" 2>&1; then
    cat "$GE_E2E_OUTPUT_DIR/display-readiness.log"
    exit 1
  fi
  openbox --sm-disable >"$GE_E2E_OUTPUT_DIR/window-manager.log" 2>&1 &
  wm=$!
  driver=""
  cleanup() {
    if test -n "$driver"; then kill "$driver" 2>/dev/null || true; wait "$driver" 2>/dev/null || true; fi
    kill "$wm" 2>/dev/null || true; wait "$wm" 2>/dev/null || true
  }
  trap cleanup EXIT
  if ! python3 -B scripts/e2e-native-display-ready.py --wm "$wm" >>"$GE_E2E_OUTPUT_DIR/display-readiness.log" 2>&1; then
    cat "$GE_E2E_OUTPUT_DIR/display-readiness.log" "$GE_E2E_OUTPUT_DIR/window-manager.log"
    exit 1
  fi
  test "$GE_NATIVE_DRIVER" = "$GE_NATIVE_DIR/tauri-driver"
  test -x "$GE_NATIVE_DRIVER"
  "$GE_NATIVE_DRIVER" --port 4444 --native-port 4445 --native-driver /usr/bin/WebKitWebDriver     >"$GE_E2E_OUTPUT_DIR/driver.log" 2>&1 &
  driver=$!
  export GE_NATIVE_DRIVER_PID="$driver"
  if test "$GE_NATIVE_SCENARIO" = current-app008; then
    node scripts/e2e-native-current-app008-session.mjs
  else
    test "$GE_NATIVE_SCENARIO" = app-window-handoff
    node scripts/e2e-native-current-app006-repo-session.mjs
  fi
'
