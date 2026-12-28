#!/usr/bin/env bash
# Exact cross-built package only, actual native ARM runtime separately.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true && test "${RUNNER_ENVIRONMENT:-}" = github-hosted && test "${RUNNER_OS:-}" = macOS
test "$(uname -m)" = arm64 && test "${GE_COEXIST_MAC_ARCH:-}" = arm64
export GE_PREVIEW_DELIVERY_MODE=local-companion-preview-v3-cross-build-only
exec bash scripts/e2e-local-context-preview-delivery-macos.sh
