# Gated private Linux Forge CLI protocol preflight

This is a standalone optional **protocol preflight**, not actual GitEverything
GUI, native Case, real account, or baseline admission. It is scoped as a separate protocol-only shadow job on PR #351,
not the native GUI matrix or baseline-readiness gate. It can be run in a dedicated amd64 GitHub-hosted
Ubuntu job without app build, Xvfb or tauri-driver. The real GUI Forge path still
requires separately verified application behavior and synthetic account routing.

## Official CLI pin provenance (observed locally; no binaries executed)

- [GitHub CLI immutable release 2.94.0](https://github.com/cli/cli/releases/tag/v2.94.0)
  and [official expanded release asset digests](https://github.com/cli/cli/releases/expanded_assets/v2.94.0):
  Linux amd64 DEB SHA-256
  `d4504b534417965f833a59b40a36e0138b24528658d721df15c5e8a14e51a944`,
  independently downloaded exact 14,534,768 bytes, package metadata gh/2.94.0/amd64.
  The expanded immutable asset digest is authoritative; fetching the
  secondary GitHub checksums text separately timed out.
- [Official GitLab release API v1.105.0](https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/releases/v1.105.0):
  commit `45c9976d3d33deb99f33410f8c4c919971b4c9cf`, amd64 DEB release link
  11851746, official [checksums.txt](https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/packages/generic/glab/1%2E105%2E0/checksums%2Etxt)
  downloaded SHA-256 `a2b76e58b3f557c4de1ce30cdb171afed568b164b47fd85a355934cb1c520fef`.
  Linux amd64 DEB SHA-256
  `7e548b59604e168e90ee756a2b93f134b5a653fd7b250ce2a88b6a060875a19a`,
  independently downloaded exact 18,089,300 bytes, metadata glab/1.105.0/amd64.
- Both approved DEBs were verified against the official exact hashes BEFORE
  reading binary data. Only `./usr/bin/gh` and `./usr/bin/glab` were streamed
  out; true ELF x86-64 files, not shims. Extracted binary SHA-256:
  gh 40,231,074 bytes `c2033c14259a3a3b7518a47535e57385a6d3faaba1759e9cf8c1c10dd21d3de9`;
  glab 51,294,370 bytes `ad3139346a5212d2270ccd16f8ef2a6119407291e29008edefd783a1fb4c31d1`.
  No package install, executable launch, sudo, or sysctl change occurred locally.

The exact reviewed pin file is `test/e2e/forge/cli-pins.json` SHA-256
`d642b6139f2d2e380b328ec95cb72034aae8513b464b0ec65cf667b8f224a4fc`.
Both the provisioning and preflight entrypoint independently enforce that pin
file. Release/key/version changes require explicit review.

## Dedicated hosted pilot (actual result pending)

Check out exact tested SHA with no persistent credentials, use setup-node
matching the repo; install OS dependencies (iproute2, util-linux, openssl,
dpkg, curl, git, python3), set `GE_NATIVE_SCENARIO=forge` and run tests.
The actual proof job may use normal public network **only** to download the
two official immutable/pinned CLI packages before creating a network namespace.

```sh
set -euo pipefail
export GE_NATIVE_SCENARIO=forge
mkdir "$RUNNER_TEMP/ge-forge-cli-archives"
archive="$RUNNER_TEMP/ge-forge-cli-archives"
curl --proto '=https' --max-time 120 --max-filesize 30000000 -fsSL \
  'https://github.com/cli/cli/releases/download/v2.94.0/gh_2.94.0_linux_amd64.deb' \
  -o "$archive/gh_2.94.0_linux_amd64.deb"
curl --proto '=https' --max-time 120 --max-filesize 30000000 -fsSL \
  'https://gitlab.com/api/v4/projects/gitlab-org%2Fcli/packages/generic/glab/1%2E105%2E0/glab_1%2E105%2E0_linux_amd64%2Edeb' \
  -o "$archive/glab_1.105.0_linux_amd64.deb"
python3 -B scripts/e2e-native-forge-provision.test.py
node --test scripts/e2e-native-forge-{fixture,tls,preflight}.test.mjs
python3 -B scripts/e2e-native-network-namespace.test.py
python3 -B scripts/e2e-native-forge-provision.py
bash scripts/e2e-native-forge-preflight-launch.sh
```

Provisioning checks full package size, SHA-256, Debian package version and
architecture and exact binary size/hash BEFORE any elevation. It streams only
exact binary files (no archive tar extraction into arbitrary paths, no DEB
maintainer scripts). It copies them root-owned/mode 0755 to a new dedicated
`/opt/ge-e2e-forge-bin`, never replacing preinstalled gh or glab under /usr/bin.
No real login or account. It deliberately fails if path already exists or
any digest differs. Do not run on self-hosted/developer devices.

## Isolation

The standalone runner enters the existing exact sudo/unshare private net/mount
namespace guard. For scenario 'forge' only, the wrapper verifies actual
different net and mount namespace, private propagation, loopback-only routes
and non-root child. A synthetic hosts file contains only localhost and
`gitlab.e2e.test` / `github.e2e.test` mapping to loopback. It is bind-mounted
read-only inside the proven private mount namespace. If an existing
`/etc/hosts` mount interferes, fail closed. The Linux kernel documents
[net.ipv4.ip_unprivileged_port_start as per network namespace](https://docs.kernel.org/networking/ip-sysctl.html).
If necessary, lower only that new namespace's threshold to 443 (not zero),
before all privileges/capabilities are dropped. No host/global sysctl setting,
no host trust store or DNS changes. Outer host hosts hash and port threshold
before/after are recorded and must be identical.

Private transient CA and leaf with only two exact fixture SANs; direct TLS
probe validates both. No TLS bypass, only process-local CA, exact pinned tool
paths and fresh credential config directories, synthetic provider token per
child, no user data, proxy, SSH, inherited GH/GitLab credentials or routes.
Asynchronous bounded CLI subprocesses ensure the same-process fixture server
can handle real requests. Versions, identity and first 100 exact role rows
per provider are validated; each actual CLI step must cause its own expected
fixture request and never another provider's host. No mutations requested.

Reports under `GE_E2E_OUTPUT_DIR`:
- `forge-protocol-preflight.json`: actual CLI checks, pinned binary digests,
  bounded output digests, per-command authenticated synthetic route journal,
  source tree/run identity; explicitly GUI=false/realAccountUsed=false/
  caseAdmitted=false.
- `network-isolation.json`: existing exact kernel capability/netns/mountns
  proof and new Forge-only hosts/port configuration details.
- `forge-host-isolation-summary.json`: actual outer host before/after hash
  and port threshold, equality and actual child exit code.

No report may count alone; require successful actual hosted job and all three
matching raw reports with final namespace result passed and host unchanged.
Do not apply any product or native credit. Local tests validate guard and real
synthetic server TLS, not actual hosted private namespace or actual CLI/API
interaction. A genuine hosted run is required and may reveal real CLI routing
or TLS incompatibility; do not fix by disabling trust or isolation.
