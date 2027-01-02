#!/usr/bin/env bash
# Runtime half only. Expected in disposable nonroot Docker --network none.
# No compilation, network, credentials, source tree or developer HOME mounted.
set -euo pipefail
binary=/qualification/terminal-test
test -f "$binary" && test ! -L "$binary" && test -x "$binary"
test "$(id -u)" -ne 0
test -d /fixture && test ! -L /fixture
test "$(stat -c %u /fixture)" = "$(id -u)"
test "$(stat -c %g /fixture)" = "$(id -g)"
test "$(stat -c %a /fixture)" = 700
existing=$(find /fixture -mindepth 1 -maxdepth 1 -print -quit)
test -z "$existing"
test "${GE_TERMINAL_TEST_BINARY_SHA256:-}" != ""
[[ "$GE_TERMINAL_TEST_BINARY_SHA256" =~ ^[0-9a-f]{64}$ ]]
actual=$(sha256sum "$binary")
test "${actual%% *}" = "$GE_TERMINAL_TEST_BINARY_SHA256"
# Keep the namespace validation independent of fixture environment values.
mapfile -t interfaces < <(awk -F: 'NR>2 {gsub(/[[:space:]]/,"",$1);print $1}' /proc/net/dev)
test "${#interfaces[@]}" = 1 && test "${interfaces[0]}" = lo
routes=$(awk 'NR>1 && $1!="lo"{print}' /proc/net/route)
test -z "$routes"
umask 077
mkdir -m 700 /fixture/{home,config,data,cache,runtime,tmp}
printf 'Held qualification binary SHA256: %s\n' "$GE_TERMINAL_TEST_BINARY_SHA256"
# No host vars copied to the test process. No app window or native IPC.
env -i PATH=/usr/bin:/bin HOME=/fixture/home SHELL=/bin/bash LANG=C.UTF-8 LC_ALL=C.UTF-8 \
  TMPDIR=/fixture/tmp XDG_CONFIG_HOME=/fixture/config XDG_DATA_HOME=/fixture/data \
  XDG_CACHE_HOME=/fixture/cache XDG_RUNTIME_DIR=/fixture/runtime \
  GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0 \
  GE_TERMINAL_NATIVE_FIXTURE=offline-owned-v1 \
  /usr/bin/timeout --kill-after=10s 150s "$binary" \
  --exact extensions::broker::project_context::native_issuer::terminal::native_terminal_qualification::real_two_workspace_pty_sessions_qualification \
  --ignored --test-threads=1 --nocapture 2>&1 | tee /fixture/qualification.log
# libtest exits successfully for an unmatched filter; do not credit zero tests.
grep -Fq 'GE_NATIVE_TERMINAL_CORE_QUALIFICATION: real Linux PTYs, held checkout proof, independent streamed sessions, resize, exact process identities/reap; UI consent/installed package NOT tested' /fixture/qualification.log
grep -Fq 'test result: ok. 1 passed; 0 failed; 0 ignored;' /fixture/qualification.log
