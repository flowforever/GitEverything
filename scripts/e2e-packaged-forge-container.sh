#!/usr/bin/env bash
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true -a "${RUNNER_ENVIRONMENT:-}" = github-hosted -a "${RUNNER_OS:-}" = Linux
test "$GITHUB_REF" = refs/heads/test/e2e-signed-forge-pilot
case "$GE_FORGE_LANE" in watch|mywork|mr-core) ;; *) exit 1;; esac
test "$GE_PACKAGED_DIR" = "$RUNNER_TEMP/ge-packaged-input"
test "$GE_E2E_OUTPUT_DIR" = "$RUNNER_TEMP/ge-packaged-linux-evidence"
root="$RUNNER_TEMP/ge-signed-forge-root"
mkdir -m700 "$root"
printf '127.0.0.1 localhost gitlab.e2e.test github.e2e.test\n::1 localhost\n' > "$root/forge-hosts"
chmod 444 "$root/forge-hosts"
# Container runs as root as the existing Linux AppImage runtime does. This
# root is disposable, with no host credentials, Docker socket, or host profile.
sudo chown 0:0 "$root"
cleanup(){ sudo chown -hR "$(id -u):$(id -g)" "$GE_E2E_OUTPUT_DIR"; }
trap cleanup EXIT
export GE_FORGE_PARENT_NETNS="$(readlink /proc/self/ns/net)"
export GE_FORGE_PARENT_MOUNTNS="$(readlink /proc/self/ns/mnt)"
docker run --rm --network none \
  -e GE_PACKAGED_CONTAINER=offline-fixture \
  -e GITHUB_ACTIONS=true -e RUNNER_OS=Linux -e GITHUB_SHA -e GITHUB_RUN_ID -e GITHUB_RUN_ATTEMPT \
  -e GE_FORGE_LANE -e GE_FORGE_PARENT_NETNS -e GE_FORGE_PARENT_MOUNTNS \
  -e GE_FORGE_ROOT=/forge-root -e GE_FORGE_BIN_DIR=/opt/ge-e2e-forge-bin \
  -v "$root:/forge-root" -v "$root/forge-hosts:/etc/hosts:ro" \
  -v "$RUNNER_TEMP/ge-signed-forge-input/bin:/opt/ge-e2e-forge-bin:ro" \
  -v "$GE_PACKAGED_DIR:/packages:ro" -v "$GE_E2E_OUTPUT_DIR:/evidence" \
  -v "$GITHUB_WORKSPACE/scripts:/work/scripts:ro" \
  -v "$GITHUB_WORKSPACE/test/e2e/forge:/work/test/e2e/forge:ro" \
  ge-e2e-signed-forge node /work/scripts/e2e-signed-forge-external-runner.mjs
