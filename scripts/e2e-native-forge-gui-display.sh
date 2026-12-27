#!/usr/bin/env bash
# Fixed, test-only GUI Forge scenario inside proven disposable namespace.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GE_NATIVE_SCENARIO:-}" = forge-gui
test "${GE_NATIVE_NETWORK_ISOLATED:-}" = 1
test -x "$GE_NATIVE_DIR/launch" && test -x "$GE_NATIVE_BIN"
xvfb-run -a -s '-screen 0 1440x1000x24' dbus-run-session -- bash -c '
  set -euo pipefail
  openbox --sm-disable >"$GE_E2E_OUTPUT_DIR/window-manager.log" 2>&1 &
  wm=$!
  trap "kill $wm 2>/dev/null || true; wait $wm 2>/dev/null || true" EXIT
  for attempt in $(seq 1 50); do
    if xprop -root _NET_SUPPORTING_WM_CHECK | grep -q "window id"; then break; fi
    sleep .1
  done
  xprop -root _NET_SUPPORTING_WM_CHECK | grep -q "window id"
  node scripts/e2e-native-forge-gui.mjs
'
