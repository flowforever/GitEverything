#!/usr/bin/env bash
# Fixed scenario command inside the already-verified private namespace.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
test "${GE_NATIVE_SCENARIO:-}" = forge
test "${GE_NATIVE_NETWORK_ISOLATED:-}" = 1
exec node scripts/e2e-native-forge-preflight-run.mjs
