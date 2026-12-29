#!/usr/bin/env bash
# Fixed, test-only GUI Forge scenario inside proven disposable namespace.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GE_NATIVE_NETWORK_ISOLATED:-}" = 1
test -x "$GE_NATIVE_DIR/launch" && test -x "$GE_NATIVE_BIN"
journey="${1:-authored}"
case "${GE_NATIVE_SCENARIO:-}:$journey" in
  forge-gui:authored|forge-gui-watch:watch|forge-gui-mr:mr|forge-gui-clipboard:clipboard|forge-gui-security-clipboard:security-clipboard|forge-gui-edge:edge|forge-gui-mr-chat:mr-chat|forge-gui-mr-detach:mr-detach|forge-gui-queues:queues|forge-gui-issues:issues|forge-gui-mr-local:mr-local|forge-gui-mr-local-missing:mr-local-missing|forge-gui-mr-local-ambiguous:mr-local-ambiguous|forge-gui-mr-ai-review:mr-ai-review|forge-gui-review-default-account:review-default-account ) ;;
  *) exit 1;;
esac
if test "${GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY+x}" = x; then
  test "$journey" = issues
  test "$GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY" = 1
fi
if test "${GE_NATIVE_CLIPBOARD_BRACKET_ONLY+x}" = x; then
  test "$journey" = clipboard
  test "$GE_NATIVE_CLIPBOARD_BRACKET_ONLY" = 1
fi
if test "${GE_NATIVE_SECURITY_PHASE+x}" = x; then
  test "$journey" = security-clipboard
  case "$GE_NATIVE_SECURITY_PHASE" in metadata|account|network) ;; *) exit 1;; esac
fi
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
  node scripts/e2e-native-forge-gui.mjs "$1"
' bash "$journey"
