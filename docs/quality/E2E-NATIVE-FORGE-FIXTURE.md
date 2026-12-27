# Isolated Forge protocol fixture (test only)

This server is a seed for later **actual Linux hosted Tauri native** testing. It
is not a mock Tauri IPC endpoint and is not native E2E evidence. The tests start
HTTP on an ephemeral loopback port and set a synthetic Host header; they
establish server protocol behavior only. No real Forge client, native renderer,
OS clipboard, release binary, or account was exercised.

## Intended future runner preconditions (not installed or executed)

- A dedicated, ephemeral Linux CI test namespace/VM with no public egress after
  downloading pinned/checksummed genuine `gh` and `glab` binaries and build
  dependencies. Current general native runner isolation is not sufficient.
  Do not alter a developer laptop, a real user namespace, or public DNS.
- Configure only `gitlab.e2e.test` and `github.e2e.test` to resolve to 127.0.0.1
  within that namespace. Use a private short-lived CA and a leaf certificate with
  the exact two DNS SANs. Install the fixture CA into that job's dedicated trust
  store through ordinary supported mechanisms. Do not disable TLS verification,
  use insecure flags, remap real hostnames, or change production authority rules.
- Require the genuine clients to make verified HTTPS requests to the standard
  port, 443. GitLab account routing and watched-MR validation deliberately reject
  non-default ports; the test must respect those rules. Arrange standard-port
  bind permission as part of the disposable runner setup, not a production
  permission change. Current local sandbox cannot bind 80/443.
- Strip all inherited credentials, proxy variables and CLI configs before launch.
  Use a newly created dedicated HOME, XDG config/data/cache, GH_CONFIG_DIR,
  GLAB_CONFIG_DIR and clean Git config. Only the literal
  `synthetic-e2e-token` belongs in fixture client config. Disable credential
  helper/keychain integration and token forwarding outside the namespace.
  Do not inject GitHub Actions job tokens or real service credentials.
- Verify DNS, TLS, actual CLI versions/APIs, synthetic account selection, and
  denied nonloopback egress independently before opening any app screen; fail
  closed on deviations. Confirm no default/public host appears in the CLI
  request journal or network observations. Do not replace actual CLI binaries
  with shims and then call the result a native HTTP test.
- Start `startForgeFixture({port:443,tls:{key,cert}})` in the same namespace.
  The module never reads CA/key files or modifies networking itself. Supply
  ephemeral cert/key bytes from the caller. Test-only endpoint logs contain
  method/host/path and no token or request body. Stop the server and discard the
  isolated profile/CA/namespace after each run.

## Current capabilities

- Fixed synthetic authorities, token, viewer A/B, two repo identities, exact
  MR number and author/assignee/reviewer/nonparticipant role patterns.
- GitLab user, project, exact MR detail and paged MR project list with explicit
  opened/merged/closed/all state. HTTP provider failure injection.
- GitHub Enterprise user and subset of GraphQL account search and repository
  pull-request connection for exact state/role and cursors.
- No mutations or external requests; unsupported routes reject rather than
  pretending success.

Current gaps before live native integration: actual pinned client payload
compatibility, GitLab account-wide queue and mention routes, GitHub auth probes
and search capability negotiation, richer MR metadata/diff/discussions/approval/
status/labels endpoints, issue/Todo flows and deterministic stale response
barriers. Actual UI actions and clipboard qualification must be driven through
native controls, verified against real Rust/CLI calls, and independently admitted
from exact source/tree/runner/raw artifacts. This fixture alone must never
upgrade a layer, count a Case or claim native coverage.

## Extended protocol and private TLS preflight

The synthetic GitLab server now additionally accepts account-wide role/state
scopes, synthetic Issues and MR Todo/mention rows, numeric or encoded project
identity, read-only MR changes, notes, commits, reviewers, approvals, known-empty
timeline/discussions, exact pipeline/jobs and the work-status GraphQL slot
shape used by Rust. GitHub account search spans both synthetic repositories and
returns role-filtered pages. Mutations remain unsupported.

`createFixtureTls()` generates a new one-day private CA and leaf with exactly
the two fixture DNS SANs inside an owner-private temporary directory; callers
explicitly close it. Only certificate bytes and server key bytes are returned.
Tests make real TLS handshakes on an ephemeral loopback port, verify both SANs,
and reject missing CA, wrong CA and wrong hostname. They do not touch trust
stores. Never export CA/leaf private keys as artifacts.

For the future isolated Linux CI wrapper, bind-mount an exact private hosts
file containing the two .test names into the disposable mount namespace only.
Determine standard port 443 availability within its isolated network namespace
and arrange permitted binding before startup, not via weakening product host
checks. Provision the fixture CA into a job-local trust bundle for actual gh
and glab using supported system/environment trust mechanisms (verify with
actual CLI requests; do not assume CLI compatibility from the Node tests).
Clear inherited GH_TOKEN, GITHUB_TOKEN, GLAB_TOKEN, GITLAB_TOKEN, OAUTH_TOKEN and
all analogous enterprise credentials; provision only synthetic config and
synthetic credential. Require verified tool versions, private config paths,
actual CLI user results matching fixture account, and server journal showing
only intended test host/routes. Verify that requests to public addresses
cannot leave the isolated namespace before launching native app tests. Failure
of any precondition aborts rather than falling back to public auth/host or
disabled verification.

Still unverified: genuine pinned CLI negotiation/auth on .test host, actual
GitHub CLI legacy REST search commands, full provider metadata (raw file/blob/
diff context/approval rules), and native UI. These are prerequisites for the
specific native Cases, not counted as covered by fixture protocol or TLS tests.

## Candidate native preflight module (separate from current wrapper)

`prepareNativeForgePreflight({pins})` in
`scripts/e2e-native-forge-preflight.mjs` is **not wired** into a native job.
It expects the actual `network-isolation.json` schema from the private
namespace wrapper (source SHA/run/scenario/UID/GID/mount and net namespace
identity, dropped capability bitsets, no-new-privileges, loopback routes).
It independently rechecks current non-root process state, namespace identity
and only-lo sysfs view; an environment marker alone never suffices.

A future dedicated hosted Forge job must first provision genuine reviewed
binaries at `/usr/bin/gh` and `/usr/bin/glab`, versions 2.94.0 and 1.105.0
respectively (versions referenced in the existing backend comments). The
reviewed workflow lock must supply their SHA-256 digests from trusted verified
distribution artifacts; **no hash is invented here**. Pass explicit
`pins: {gh:{path:'/usr/bin/gh',sha256:...},glab:{path:'/usr/bin/glab',sha256:...}}`.
The preflight verifies canonical root-owned non-writable binary files,
digest and exact version output, and uses fixed argument arrays, no shell.

Before privilege drop, the future namespace wrapper variant would need to:

1. Verify newly unshared network and mount namespaces and private propagation
   by the existing wrapper's kernel checks.
2. Create owner-private fixture file `$GE_NATIVE_DIR/forge-hosts` containing
   only `127.0.0.1 localhost gitlab.e2e.test github.e2e.test` and
   optionally `::1 localhost`. In the verified private mount namespace,
   bind-mount that exact file onto `/etc/hosts` and remount the individual
   bind read-only. Never edit the host-global file. Preflight checks exactly
   one read-only `/etc/hosts` mount with the staged file's same device/inode,
   exact aliases and actual DNS lookup results all at 127.0.0.1.
3. Permit unprivileged port 443 through the isolated network namespace's
   **namespace-local** port configuration before privilege drop, if needed,
   with no host-global change. Preflight checks the namespace's current
   `ip_unprivileged_port_start <= 443`, then binds the genuine loopback TLS
   listener. This proposal does not run sysctl or mount commands itself.
   If platform/runtime cannot permit this safely, abort.
4. Drop all capabilities and privileges through the existing wrapper sequence,
   preserve its scrubbed env and exact proof; set scenario `forge` only via
   the official dispatcher. The new module is not a substitute for wrapper
   enforcement or source/artifact admission.

The preflight creates its private CA, verifies actual TLS certificate
validation via Node before authenticating genuine CLIs, and supplies the
temporary CA via `SSL_CERT_FILE`. It checks synthetic account IDs, exact
role-scoped queue pages and journal request host/path/method. Each CLI gets
an entirely reconstructed small environment and only its own fixed synthetic
token, never inherited credentials. Future app invocation may use the returned
synthetic-only environment and running server until `close()`; close removes
the private CA and server. Confirm actual supported CLI trust behavior and
version output in the dedicated hosted job. No insecure flags, proxy fallback,
or mocked executable. On any mismatch, fail closed.

The currently tested local checks validate proof/hosts/mount metadata, pinned
version parsing, fixed argument plans, fixture protocol and identity/reply
rejection. They do **not** exercise actual namespace creation, real CLI
connections, standard-port binding, or UI. Local glab is absent and gh is
2.46.0, not the required pin; 443 is not available in this local sandbox.
