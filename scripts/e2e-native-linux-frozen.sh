#!/usr/bin/env bash
# Functional only: exact immutable earlier instrumented build, new current fixture and tests.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true || { echo "Run only on disposable hosted CI"; exit 1; }
test "${RUNNER_OS:-}" = Linux
test -n "${RUNNER_TEMP:-}"
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_REF:-}" = refs/heads/test/e2e-native-functional-frozen
test -n "${GE_NATIVE_SHADOW_BUILD_DIR:-}"
test -n "${GE_NATIVE_SCENARIO:-}"
case "$GE_NATIVE_SCENARIO" in preferences|profile-restart|clone|diff|agent|diagnostics|diagnostics-export|global-worktrees|stash-refusal|cross-repo-create|sync-failure|core|branch-gap|stash-pop-gap|picker-refusal|agent-hook-candidate|forge-gui|forge-gui-watch|app-window-handoff|app-lifecycle|app-legacy-profile|app-keyboard-focus|app-settings-damage|app-optional-missing|app-optional-empty|app-optional-mixed|repo-auto-scan|repo-library|history-metadata|repo-identity|repo-layout-restart|security-preview|worktree-follow|repo-external-actions|forge-gui-mr|forge-gui-clipboard|forge-gui-security-clipboard|forge-gui-edge|forge-gui-mr-chat|forge-gui-mr-detach|forge-gui-queues|forge-gui-issues|forge-gui-mr-local|forge-gui-mr-local-missing|forge-gui-mr-local-ambiguous|forge-gui-mr-ai-review|forge-gui-review-default-account|tools-task|repo-edge-native|int003-terminal|int003-research|int003-automation) ;; *) exit 1;; esac
if test "${GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY+x}" = x; then
  test "$GE_NATIVE_SCENARIO" = forge-gui-issues
  test "$GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY" = 1
fi
test -z "${GH_TOKEN:-}${GITHUB_TOKEN:-}"
if test "${GE_NATIVE_CLIPBOARD_BRACKET_ONLY+x}" = x; then
  test "$GE_NATIVE_SCENARIO" = forge-gui-clipboard
  test "$GE_NATIVE_CLIPBOARD_BRACKET_ONLY" = 1
fi
if test "${GE_NATIVE_SECURITY_PHASE+x}" = x; then
  test "$GE_NATIVE_SCENARIO" = forge-gui-security-clipboard
  case "$GE_NATIVE_SECURITY_PHASE" in metadata|account|network) ;; *) exit 1;; esac
fi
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
  /usr/bin/python3 -I scripts/e2e-native-build-shadow-launch.py --live || exit 1
  rm -rf --one-file-system -- "$GE_NATIVE_DIR" || exit 1
  test ! -e "$GE_NATIVE_DIR"
  if test "$result" = 0; then printf '{"removedExactFixture":true,"childExitCode":0}\n' > "$GE_E2E_OUTPUT_DIR/shadow-cleanup.json"; fi
  exit "$result"
}
trap cleanup EXIT
# Independent API verifier staged the exact fixed historical raw artifact.
# Reverify both historical build and fresh current harness identities.
test "$GE_NATIVE_SHADOW_BUILD_DIR" = "$RUNNER_TEMP/ge-native-shadow-build-input"
python3 -I scripts/e2e-native-frozen-reuse.py stage "$GE_NATIVE_SHADOW_BUILD_DIR" "$GE_NATIVE_DIR" "$GE_E2E_OUTPUT_DIR"
shadow_driver=$(readlink -f "$(command -v tauri-driver)")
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
if test "$GE_NATIVE_SCENARIO" = repo-edge-native; then node scripts/e2e-native-owned-edge-host.mjs seed; fi
if test "$GE_NATIVE_SCENARIO" = app-legacy-profile || test "$GE_NATIVE_SCENARIO" = app-settings-damage; then node scripts/e2e-native-app-global.mjs --seed; fi
case "$GE_NATIVE_SCENARIO" in app-optional-missing|app-optional-empty|app-optional-mixed) node scripts/e2e-native-app-optional.mjs --seed;; esac
cat > "$GE_NATIVE_DIR/launch" <<'APP'
#!/usr/bin/env bash
set -euo pipefail
export HOME="$GE_NATIVE_DIR/home" XDG_CONFIG_HOME="$GE_NATIVE_DIR/config"
export XDG_CACHE_HOME="$GE_NATIVE_DIR/cache" XDG_DATA_HOME="$GE_NATIVE_DIR/data"
export XDG_RUNTIME_DIR="$GE_NATIVE_DIR/runtime" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null
export LANG=C.UTF-8 LC_ALL=C.UTF-8
exec /usr/bin/python3 -I "$GITHUB_WORKSPACE/scripts/e2e-native-build-shadow-launch.py" "$@"
APP
chmod u+x "$GE_NATIVE_DIR/launch"
# Run both the driver and the native dialog automation in the same private Xvfb.
# Give the portal, driver, WM and app the same disposable home. The GTK
# Home navigation then reveals only the synthetic checkout, not runner files.
export HOME="$GE_NATIVE_DIR/home" XDG_CONFIG_HOME="$GE_NATIVE_DIR/config"
export XDG_CACHE_HOME="$GE_NATIVE_DIR/cache" XDG_DATA_HOME="$GE_NATIVE_DIR/data"
export XDG_RUNTIME_DIR="$GE_NATIVE_DIR/runtime" NO_AT_BRIDGE=0
export LANG=C.UTF-8 LC_ALL=C.UTF-8
  # Expanded jobs must execute the display/app only after the separate
  # namespace wrapper has verified loopback-only network and scrubbed auth.
  # The wrapper is intentionally not optional or replaced by an env flag.
  command=(scripts/e2e-native-linux-display.sh)
  if test "$GE_NATIVE_SCENARIO" = forge-gui; then command=(scripts/e2e-native-forge-gui-display.sh); fi
  case "$GE_NATIVE_SCENARIO" in
    forge-gui-watch|forge-gui-mr|forge-gui-clipboard|forge-gui-security-clipboard|forge-gui-edge|forge-gui-mr-chat|forge-gui-mr-detach|forge-gui-queues|forge-gui-issues|forge-gui-mr-local|forge-gui-mr-local-missing|forge-gui-mr-local-ambiguous|forge-gui-mr-ai-review|forge-gui-review-default-account)
      command=(scripts/e2e-native-forge-gui-display.sh "${GE_NATIVE_SCENARIO#forge-gui-}") ;;
  esac
  python3 -B scripts/e2e-native-network-namespace.py \
    --path-entry "$(dirname "$(readlink -f "$(command -v node)")")" \
    --path-entry "$(dirname "$(readlink -f "$(command -v tauri-driver)")")" \
    -- /bin/bash "${command[@]}"
/usr/bin/python3 -I scripts/e2e-native-build-shadow-launch.py --conclude
driver_digest=$(sha256sum "$shadow_driver" | cut -d ' ' -f1)
expected_driver=$(sha256sum "$GE_NATIVE_SHADOW_BUILD_DIR/tauri-driver" | cut -d ' ' -f1)
test "$driver_digest" = "$expected_driver"
printf '{"driverSha256":"%s"}\n' "$driver_digest" > "$GE_E2E_OUTPUT_DIR/shadow-driver-summary.json"
