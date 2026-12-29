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
# Only the two fixed synthetic Agent gap scenarios get a private CLI. This
# runs inside the actual scrubbed unprivileged loopback namespace; no ambient
# PATH is changed outside this exact disposable display and child.
case "$GE_NATIVE_SCENARIO" in
  int003-research|int003-automation)
    node scripts/e2e-native-integration-agent.mjs --prepare
    export PATH="$GE_NATIVE_DIR/integration-agent/bin:$PATH"
    test "$(command -v codex)" = "$GE_NATIVE_DIR/integration-agent/bin/codex"
    ;;
esac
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
  tauri-driver --port 4444 --native-port 4445 --native-driver /usr/bin/WebKitWebDriver     >"$GE_E2E_OUTPUT_DIR/driver.log" 2>&1 &
  driver=$!
  node scripts/e2e-native-linux.mjs
'
