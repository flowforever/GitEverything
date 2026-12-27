#!/usr/bin/env bash
# Optional separate non-gating hosted ARM64 smoke. Never replaces Intel
# packaged/upgrade or native regression; no real device, updater or TCC claim.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_OS:-}" = macOS
test "${RUNNER_ARCH:-}" = ARM64
test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GITHUB_EVENT_NAME:-}" = pull_request
test "${GITHUB_HEAD_REF:-}" = test/e2e-parallel-full-product-coverage
python3 - <<'GUARD'
import json,os
event=json.load(open(os.environ["GITHUB_EVENT_PATH"]))
assert event["number"]==351
assert event["pull_request"]["head"]["repo"]["id"]==1460836179
assert event["pull_request"]["head"]["repo"]["full_name"]=="flowforever/GitEverything"
GUARD
test "$(uname -m)" = arm64
test "$(sysctl -n hw.optional.arm64)" = 1
root=$(mktemp -d "$RUNNER_TEMP/ge-package-arm64.XXXXXX")
root=$(cd "$root" && pwd -P)
export GE_ARM_SMOKE_ROOT="$root"
out="$GE_E2E_OUTPUT_DIR"
profile="$HOME/Library/Application Support/io.github.flowforever.gitdesktop"
app="$root/install/GitEverything.app"
mount="$root/mount"
mounted=false
owns_profile=false
cleanup() {
  if test "$mounted" = true; then
    if ! hdiutil detach "$mount" >> "$out/arm64-mount.log" 2>&1; then
      echo "ARM smoke cleanup refused while exact DMG remains mounted" >&2
      return 1
    fi
  fi
  # Helper owns the child process. Never signal a process by globally matching name.
  # If any app remains, refuse to delete its bundle/profile; disposable VM retires.
  if pgrep -x gitdesktop-flowforever >/dev/null; then
    echo "ARM smoke cleanup refused with lingering app" >&2
    return 1
  fi
  if test "$owns_profile" = true; then
    test "$profile" = "$HOME/Library/Application Support/io.github.flowforever.gitdesktop" || { echo "ARM smoke cleanup refused unexpected profile path" >&2; return 1; }
    test ! -L "$profile" || { echo "ARM smoke cleanup refused linked profile" >&2; return 1; }
    rm -rf -- "$profile" || return 1
  fi
  rm -rf -- "$root"
}
# Preserve a failing main status and make cleanup failure visible even after
# successful runtime proof. Never turn a failed cleanup into job success.
trap 'status=$?; cleanup || status=1; exit "$status"' EXIT
python -B scripts/e2e-packaged-macos-arm64-proof.py input
test ! -e "$profile" && test ! -L "$profile"
if pgrep -x gitdesktop-flowforever >/dev/null; then echo 'Unexpected preexisting app'; exit 1; fi
mkdir "$root/install" "$mount" "$root/FixtureRepo" "$root/gh" "$root/glab"
mkdir -p "$(dirname "$profile")"
mkdir "$profile"
owns_profile=true
# Synthetic-only profile and no inherited forge credentials. No external account
# or real Git operations. This is not a claimed network isolation boundary.
unset GH_TOKEN GITHUB_TOKEN GH_ENTERPRISE_TOKEN GITHUB_ENTERPRISE_TOKEN GITLAB_TOKEN GLAB_TOKEN
export GD_SETTINGS_DIR="$profile" GH_CONFIG_DIR="$root/gh" GLAB_CONFIG_DIR="$root/glab"
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file
git -C "$root/FixtureRepo" init -b main
git -C "$root/FixtureRepo" -c user.name='GitEverything Test' -c user.email=test@example.invalid -c commit.gpgsign=false commit --allow-empty -m fixture
export GE_ARM_REPO="$root/FixtureRepo"
python - <<'PY'
import json,os,pathlib
p=pathlib.Path(os.environ["GD_SETTINGS_DIR"])/"settings.json"
with p.open("x") as f:
    json.dump({"settings":{"recentRepos":[{"path":os.environ["GE_ARM_REPO"],"name":"FixtureRepo","lastOpenedAt":"2026-12-25T00:00:00Z"}],"analyticsEnabled":False,"recordReplay":False,"seenAnalyticsNotice":True,"autoCheckUpdates":False,"autoFetch":False,"closeToTray":False,"theme":"light","uiLanguage":"en"}},f)
PY
{ sw_vers; uname -m; sysctl -n hw.optional.arm64; } > "$out/arm64-runner-platform.txt"
asset=GitDesktop-Flowforever-macos-universal.dmg
hdiutil attach "$GE_PACKAGED_DIR/0.15.111/$asset" -nobrowse -readonly -mountpoint "$mount" > "$out/arm64-mount.log"
mounted=true
test -d "$mount/GitEverything.app"
ditto "$mount/GitEverything.app" "$app"
hdiutil detach "$mount" >> "$out/arm64-mount.log"
mounted=false
python -B scripts/e2e-packaged-macos-arm64-proof.py copy
# Build only a tiny observation helper. Never rebuild/re-sign the product.
xcrun swiftc -target arm64-apple-macos15.0 test/e2e/packaged/macos-arm64-smoke.swift -o "$root/observer"
"$root/observer" "$app" "$app/Contents/MacOS/gitdesktop-flowforever" "$out"
python -B scripts/e2e-packaged-macos-arm64-proof.py final
test -s "$out/macos-arm64-smoke-evidence.json"
