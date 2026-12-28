#!/usr/bin/env bash
# One candidate build on a disposable hosted platform, no production key or publication.
set -euo pipefail
umask 077
slot=$1
case "$slot" in linux) bundle=appimage;; windows) bundle=nsis;; macos) bundle=dmg;; *) exit 1;; esac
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
  shopt -s nullglob
  images=(src-tauri/target/universal-apple-darwin/release/bundle/dmg/*.dmg)
  test "${#images[@]}" -eq 1
  hdiutil verify "${images[0]}"
  mount=$(mktemp -d "$RUNNER_TEMP/ge-pr-dmg.XXXXXX")
  hdiutil attach "${images[0]}" -readonly -nobrowse -mountpoint "$mount"
  trap 'hdiutil detach "$mount" >/dev/null 2>&1 || true; rm -f -- "$work/candidate.key"' EXIT
  apps=("$mount"/*.app)
  test "${#apps[@]}" -eq 1 && test "$(basename "${apps[0]}")" = GitEverything.app
  plist="${apps[0]}/Contents/Info.plist"
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")" = 0.15.112
  test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$plist")" = io.github.flowforever.gitdesktop
  lipo "${apps[0]}/Contents/MacOS/gitdesktop-flowforever" -verify_arch x86_64 arm64
  codesign --verify --deep --strict "${apps[0]}"
  hdiutil detach "$mount"
  rmdir "$mount"
  trap 'rm -f -- "$work/candidate.key"' EXIT
  TAURI_SIGNING_PRIVATE_KEY="$(cat "$work/candidate.key")" TAURI_SIGNING_PRIVATE_KEY_PASSWORD='' \
    pnpm tauri signer sign --app-version 0.15.112 "${images[0]}"
elif test "$slot" = linux; then
  bash .github/scripts/appimage-guard.sh
fi
rm -f -- "$work/candidate.key"
node scripts/e2e-pr-package-candidate.mjs seal "$slot" "$work"
