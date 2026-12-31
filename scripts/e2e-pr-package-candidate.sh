#!/usr/bin/env bash
# One candidate build on a disposable hosted platform, no production key or publication.
set -euo pipefail
umask 077
slot=$1
case "$slot" in linux) bundle=appimage;; windows) bundle=nsis;; macos) bundle=app;; *) exit 1;; esac
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${GITHUB_EVENT_NAME:-}" = pull_request
test -z "${TAURI_SIGNING_PRIVATE_KEY:-}${FORK_STABLE_TAURI_SIGNING_PRIVATE_KEY:-}"
work=$(mktemp -d "$RUNNER_TEMP/ge-pr-candidate.XXXXXX")
# On Windows use native paths in Node/Tauri, Bash handles key read/delete.
if test "$RUNNER_OS" = Windows; then work=$(cygpath -m "$work"); fi
trap 'rm -f -- "$work/candidate.key"' EXIT
pnpm tauri signer generate --ci --password '' --write-keys "$work/candidate.key" >/dev/null
node scripts/e2e-pr-package-candidate.mjs configure "$slot" "$work"
args=()
if test "$slot" = macos; then args+=(--target universal-apple-darwin); fi
export GITDESKTOP_FORK_STABLE=1 VITE_GITDESKTOP_FORK_STABLE=1
TAURI_SIGNING_PRIVATE_KEY="$(cat "$work/candidate.key")" TAURI_SIGNING_PRIVATE_KEY_PASSWORD='' \
  pnpm tauri build --bundles "$bundle" "${args[@]}" --config "$work/config.json"
if test "$slot" = macos; then
  # The signed universal .app has been built once. Generate only a disposable
  # read-only DMG; no second Rust/frontend build and no Finder eject.
  bundle_root="$PWD/src-tauri/target/universal-apple-darwin/release/bundle"
  image="$bundle_root/dmg/GitEverything_0.15.112_universal.dmg"
  python3 -B scripts/e2e-mac-candidate-dmg.py \
    "$bundle_root/macos/GitEverything.app" "$image" "$work" \
    "$GE_E2E_OUTPUT_DIR/mac-candidate-dmg-receipt.json"
  TAURI_SIGNING_PRIVATE_KEY="$(cat "$work/candidate.key")" TAURI_SIGNING_PRIVATE_KEY_PASSWORD='' \
    pnpm tauri signer sign --app-version 0.15.112 "$image"
elif test "$slot" = linux; then
  bash .github/scripts/appimage-guard.sh
fi
rm -f -- "$work/candidate.key"
node scripts/e2e-pr-package-candidate.mjs seal "$slot" "$work"
