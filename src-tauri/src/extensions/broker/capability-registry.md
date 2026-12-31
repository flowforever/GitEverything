# Platform Capability Registry (native Core)

This is a host service registry, not a plugin-to-plugin dependency network.
A consumer (installed extension, authenticated native Agent run, or trusted
Core component) declares stable capability ID, supported contract range and
operation names/kinds. It never imports a provider or names an installed
plugin in a call. The separate schema4 manifest is inert metadata; the
ordinary v1/v2 declarative/adapter installation and fixed Host APIs are
unchanged.

The native trusted contract catalog owns capability IDs, precise versions,
canonical schema digest, closed operation schemas/size/time limits and
per-operation audited read/write/destructive risk. Core owns the reserved
`giteverything.*` contracts; a custom contract may be established only by
its trusted publisher namespace. Another provider may implement the same
exact catalog contract only with an independently verified native provider
endorsement. A conflicting schema/version or spoofed namespace is refused.
Schema digest is the shared canonical SHA-256 domain
`giteverything.capability-contract.v1\0`; no provider-defined schema can
replace a catalog contract.

The Core registry shares the existing Broker's exact active instance and
context lifecycle lock. A separate native activation receipt is mandatory:
installed package/version/digest, manifest digest, installation/activation
epoch, exact native context, and trusted service endorsement. Metadata,
ordinary Broker activation, a provider declaration, developer mode, or an
Agent's model output does not construct that receipt. Native Agent identity
is separately bound to session/account/window/run/session epoch and exact
repo/worktree/MR/HEAD/generation context; it cannot impersonate a plugin or
provide a capability. Trusted Core also has a distinct principal. Future
existing Host API adapters can expose only explicitly reviewed contracts and
their real existing permission checks, without changing their semantics.

Discovery checks the consumer's exact declaration, context, version range
and typed operations. One compatible provider can be bound deterministically
when the context has no prior selection. Multiple candidates are ambiguous
until a trusted native platform/provider selection is supplied. Binding is
sticky to exact active provider/contract/version/digest/context; after
provider disable/update/failure it deliberately stays unavailable until a
new explicit selection, never silently falls back. Required dependencies
must resolve on activation; optional unavailable dependencies are not
fabricated. Core checks dependency cycles on registration/selection and
resolving a new binding.

A discovery handle is not approval. One call or subscription consumes a
distinct native approval that binds exact provider and consumer identity,
context, contract/version/schema, operation, kind, audited risk, exact
request/filter digest and expiry. No ordinary Host grant is inherited or
transferred. Core validates the bounded typed payload, pins an opaque
request token and cancellation/deadline, and queues only to the exact
native owned provider port. No guest callback, provider I/O or external
process is invoked under the Broker lock. A provider receives only typed
operation/payload and its opaque exact receipt; no raw secrets, authority,
arbitrary Host API, account credential or context path. Actual external
worker/harness isolation remains independently mandatory. A provider can
report typed result or failure; only the exact consumer can take a valid
result once. An event subscription receives ordered typed payloads with
host-pinned token/sequence/bounds and no global event.

Instance/context retirement, exact native Agent retirement, provider port
loss, malformed response/failure, timeout, cancellation and grant revocation
revoke affected routes and signals. Consumer/provider budgets are bounded
(4/8 simultaneous calls, 256 lifetime starts and 8 MiB request bytes each,
64 global calls, 32 subscriptions, 16 queued events and 1 MiB per
subscription, 256 events, bounded provider queue). A provider cannot publish
after stale identity or cancellation; no output is delivered on failure.
A bounded native audit ledger retains only opaque participant/operation, contract/version, risk, generation and phase metadata; no payload or account secrets.\nThe actual isolated runtime must independently enforce termination of
uncooperative guest code; this registry does not claim an OS kill.

The first concrete compiled Core bridge is `giteverything.repo-context@1.0.0/read-context`: it binds only the existing native HostGitReadContext (already exact checkout/object/revision authorized), rechecks the actual Git checkout through the existing read-only cancellation/deadline verifier, and returns only opaque repository/worktree identity, immutable base/head and generation. It does not read or return file contents, paths, Git credentials or ordinary Host grants. The existing native context lifetime owns the provider port; a context close revokes it. The Preview Local companion context panel additionally exposes a distinct, native-confirmed `Read prepared repository metadata` action for Core itself. It uses the actual native prepared checkout/window generation, the persisted Store Developer Mode gate, and the fixed `read-context` null request in the application-managed native registry. The Core consumer is a separate host-owned principal; its affine read approval is bound to the exact compiled provider/contract/context and expires with the operation. A mode transition, context/window retirement, timeout or lost checkout denies delivery. The renderer receives only the checked revision and generation snapshot, never repository paths, file contents, capability handles, account identity or grants. This does not enable Plugin or Agent registration/approval, provider execution or external access. The native fixture exercises a real synthetic Git repository and an Agent using the same exact cross-operation risk/approval.\n\nAgent's filtered catalog projects the same capability/version/typed
operation and trusted risk, without provider IDs. Its calls use the same
native approval and dispatch path as plugins. MCP/Harness Adapter can
project this bounded catalog after the existing trusted native Agent
issuer authenticates it; no external transport/credentials/launch are
created here, and not all existing GitEverything capabilities are yet
published.

Production native installed-service/contract/owner selection/operation grant
and Agent-session issuers are deliberately uninhabited. Real signed/isolated
provider transport, native actual installed schema4 registry integration,
and protected owner provisioning remain external prerequisites. The native
queue/registry/contract and synthetic authorized plugins/Agent exercise the
same source mechanics in tests, not production authority.
