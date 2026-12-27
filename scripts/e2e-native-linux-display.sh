#!/usr/bin/env bash
# One isolated native Tauri desktop invocation; the caller validates fixture.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_OS:-}" = Linux
test -n "${GE_NATIVE_DIR:-}"
test -n "${GE_E2E_OUTPUT_DIR:-}"
test -x "$GE_NATIVE_DIR/launch"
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
