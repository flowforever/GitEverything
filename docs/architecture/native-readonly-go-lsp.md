# First managed read-only LSP candidate: Go (Linux only)

**Held qualification only:** ordinary debug and production builds do not expose this LSP capability. See the release hold below.

This is not a general LSP bridge and is not a shipped IDE. An explicit click may
request one definition or references operation for a verified live checkout and
known enabled Go provider scope, exact full commit and SHA-256 source bytes.
Native user file pickers choose installed canonical `gopls` and `go` ELF binaries
outside the checkout, re-scan them before launch, and require one-session native
confirmation. No PATH discovery, installation, version probe, download, shell or
renderer-supplied command. Authorization is not vendor authentication or an OS
sandbox. An explicitly trusted executable may act using the user's permissions.

Linux owns one fresh process group, retained unreaped leader, parent death
signal, nonblocking bounded Content-Length frames, 30s total process deadline,
4 MiB received traffic, 128 messages, 1 MiB/frame, source cap 256 KiB and maximum
100 distinct locations. The only client operations are initialize, initialized,
didOpen, definition OR references, didClose, shutdown, exit. Server requests
including applyEdit are rejected; no executeCommand, code action, edit or rename.
The native owner retires results on registration/lease/provider epoch/account
changes. The server runs with private temporary home/cache, explicit Go path,
GOTOOLCHAIN=local, GOPROXY=off, GOSUMDB=off, GOVCS=*:off, GOFLAGS=-mod=readonly,
GOWORK=off and telemetry off. This prevents host-requested network/downloads,
not hostile server/project code from bypassing ordinary user-level permissions.
An empty private module cache and disabled Go workspace loading can leave valid
projects unresolved. Loading module metadata may use ordinary Go tooling; no
user scripts are explicitly requested. No claim of OS-level immutable checkout.

Only same-root canonical local Go file URIs and valid UTF-16 positions are
returned. Native re-reads source and each destination, comparing digests before
publication. External dependencies, non-file URIs, symlinks, malformed ranges,
missing files and capped responses stay partial. References are always partial
in this first qualification: no assertion of complete workspace coverage, false
negative or historical revision support. Target bytes must be reverified by the
consumer before opening and view changes must retire pending results. The helper
has no consumer yet; callers must explicitly prove the live displayed source
and bind ongoing activation before enabling UI. Windows/macOS, Rust/Python/Java
and other providers remain unavailable; no cross-root or historical LSP claims.

Qualification required: compile and run authored Rust synthetic transport and
positive/negative tests; a test with actual installed gopls+Go and a synthetic
module including cross-package Go definitions/references, workspace boundary,
edit rejection, stale content, timeout and process ownership, no unintended
project writes or network. The local executor has Go but no gopls or rustc/cargo;
no real server invocation or Rust compilation was performed. Do not present
this as validated multi-language support or enable until hosted qualification.

Primary contracts: [Go official gopls implementation](https://go.dev/gopls/design/implementation),
[Go official gopls serve note](https://go.dev/gopls/release/v0.23.0),
[Go module behavior](https://go.dev/ref/mod), [Go toolchain selection](https://go.dev/doc/toolchain),
and [LSP protocol](https://microsoft.github.io/language-server-protocol/).
The installed Go binary and server's ordinary user-level access are deliberately
not represented as process sandboxing. A provider may still read module metadata
and dependency files beyond the selected checkout; returned destinations never
cross that checkout. Whole mutable project consistency is not a claim: bounds,
exact active source and target bytes are checked, and renderer must distinguish
live-source navigation from immutable historical MR data.

## Release hold

This integrated candidate is OFF in every shipped or ordinary debug application.
The exact native qualification predicate is `cfg!(all(test,target_os="linux"))`.
Native activation therefore returns no Go navigation proof in normal builds,
all navigation/cancel/destination IPC entry points reject before any owner lookup,
picker, filesystem or process action, and the underlying process entry repeats
the same gate; the Linux process module and launch branch are themselves
compiled only for the Linux test harness. Normal builds select a separate
`lsp_held.rs` deny-only IPC module with the same command names and no native
owner, file, picker, transport or process access. No environment/configuration, renderer or Cargo feature can enable
it. The seam is available solely to qualified Linux native tests; the existing
Renderer mock tests use an explicit synthetic proof. Production exposure needs
a separate reviewed change after real native/gopls qualification. Direct language
Run, Node artifact/source navigation, existing provider receipts and historical
E2E catalog are unchanged. This is not a released LSP feature.
