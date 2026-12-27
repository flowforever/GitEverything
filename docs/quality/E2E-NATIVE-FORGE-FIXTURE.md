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
