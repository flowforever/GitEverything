#!/usr/bin/env bash
# Optional dedicated hosted protocol fixture; no app build/launch or GUI.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_OS:-}" = Linux
test "${RUNNER_ENVIRONMENT:-}" = github-hosted && test "${GITHUB_REPOSITORY:-}" = flowforever/GitEverything
test "${GE_NATIVE_SCENARIO:-}" = forge
test -z "${GE_NATIVE_BIN:-}"
umask 077
export GE_NATIVE_DIR
GE_NATIVE_DIR=$(mktemp -d "$RUNNER_TEMP/ge-native-forge.XXXXXX")
trap 'rm -rf --one-file-system -- "$GE_NATIVE_DIR"' EXIT
export GE_E2E_OUTPUT_DIR="${GE_E2E_OUTPUT_DIR:-$RUNNER_TEMP/ge-native-forge-evidence}"
mkdir -p "$GE_E2E_OUTPUT_DIR" "$GE_NATIVE_DIR"/{home,cache,config,data,runtime} "$GE_NATIVE_DIR/home/FixtureCheckout"
export GE_NATIVE_REPO="$GE_NATIVE_DIR/home/FixtureCheckout"
# Git config and remote namespace guard still uses a disposable real repository.
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ALLOW_PROTOCOL=file GIT_TERMINAL_PROMPT=0
export HOME="$GE_NATIVE_DIR/home" XDG_CONFIG_HOME="$GE_NATIVE_DIR/config"
git -C "$GE_NATIVE_REPO" init -b main
python3 -B scripts/e2e-native-network-namespace.py \
  --path-entry "$(dirname "$(readlink -f "$(command -v node)")")" \
  -- /bin/bash scripts/e2e-native-forge-preflight-run.sh
