# Plugin SDK (developer preview)

For the versioned SDK and CLI download, exact artifact verification, offline npm installation, and developer smoke examples, see [SDK distribution](DISTRIBUTION.md). The official master CI artifact remains a Preview SDK, not native runtime authority or a registry publication.

From the GitEverything checkout:

```ts
import { validateManifestText } from "./packages/plugin-sdk/index.mjs";
import type { DeclarativeManifest } from "./packages/plugin-sdk/index.mjs";

const manifest: DeclarativeManifest = {
  schemaVersion: 1,
  id: "example.preview",
  publisher: "example",
  displayName: "Preview",
  version: "1.0.0",
  engines: { gitEverything: ">=0.14.0 <1.0.0", pluginApi: "^1.0.0" },
  runtime: { kind: "declarative" },
  activationEvents: [],
  permissions: [],
  contributes: {
    reviewProfiles: [{ id: "review", title: "Review", prompt: "Review the selected changes." }]
  }
};
const result = validateManifestText(JSON.stringify(manifest), {
  appVersion: "0.15.111"
});
```

Validation reads only supplied text. A successful result describes a
syntactically valid, compatible manifest; `enableEligible` merely indicates
that no permission was requested. It is not installation, grant, activation,
or provider execution evidence. The local sibling API and SDK packages are
private, deliberately not npm-published, and have no added dependencies.

## Remote source resolver reference (private SDK transport)

The source resolver is an explicitly invoked Node SDK reference, not the
app’s native installer. The app independently implements host-owned inert GitHub/npm source acquisition and one-time immutable consent. The Node reference does not confer install authority. It resolves GitHub and npm metadata and
returns verified inert package **bytes in memory**, a manifest and source lock.
There are no install/build scripts, package-manager invocations, archive
extraction, execution, hidden file writes, or automatic network calls on import.
Use a synthetic transport for tests; the default transport is credential-free
HTTPS, fixed provider hosts and bounded manual asset redirects.

```ts
import {
  acquirePluginPreview, verifyPreviewConsent,
} from "./packages/plugin-sdk/source-resolver.mjs";

const preview = await acquirePluginPreview(
  "https://github.com/example/review/tree/main/plugins/review",
  { appVersion: "0.14.0" }
);
// Render preview.manifest, preview.sourceLock, requested permissions and trust
// status. After the user explicitly approves this exact package:
const reviewed = verifyPreviewConsent(preview, {
  approved: true,
  expectedLockDigest: preview.lockDigest,
  expectedPackageDigest: preview.sourceLock.packageDigest,
});
// reviewed.files are copies of inert data, not an installed or enabled plugin.
```

Supported reference sources:

- GitHub repository URL, pinned commit, single-segment branch/tag, explicit
  subdirectory, or release tag. Exact commit SHA and tree/blob identity are
  resolved. The returned tree entries are independently reconstructed in Git raw byte order and SHA-1 checked; only regular non-executable allowlisted files in the selected
  package directory are acquired.
- GitHub release asset URL ending in `.geplugin`. Exact release/asset ID,
  expected size and GitHub-reported SHA-256 are required. Tag commit is an
  observation, not proof the asset was built from that commit.
- npm package name, exact stable version or dist-tag (defaults to latest).
  Resolved exact version and registry tarball SHA-512 are required. npm
  metadata and package.json are data, including any script fields; nothing
  executes. Optional `gitEverything.manifest` selects a relative package
  directory. Arbitrary package files and executables are rejected by this
  declarative-only reference. Version ranges and ambiguous refs containing
  slashes in the input URL are currently unsupported.

Archive limits: 4 MiB compressed, 8 MiB expanded, 512 entries. Only strict
USTAR tgz and conventional (stored/deflated, no extra fields, ZIP64, data
descriptors or comments) ZIP containers are supported. Unsupported archive
variants fail closed. A gzip archive must contain exactly one member without trailing bytes; raw ZIP deflate streams must consume every compressed byte. TAR requires exact USTAR magic and zero link, name-tail and data-padding bytes. ZIP DOS reparse/volume flags are also rejected. No symlinks/hardlinks/special files, duplicate names
including case-folded collisions, parent/absolute paths or executable files.
The package SHA-256 matches Core's exact byte framing: manifest first then
docs in sorted order; each 8-byte big-endian filename byte length, filename,
8-byte big-endian file byte length, bytes. The source-lock digest hashes
UTF-8 JSON with source-lock fields sorted lexically; source provenance, exact
version/commit and content digest are bound. Integrity is **not** a publisher
signature, and signatureState always remains unverified in this reference.

The app Core must still independently resolve or validate immutable source
bytes and review/consent, enforce trust/grants, and install atomically.
This reference does not implement signed catalog verification, updates,
arbitrary resources, network authorization UI, app-wide permissions or
runtime integration. The actual online services and native app integration
are not verified by the synthetic transport tests.

```bash
node --test packages/plugin-sdk/source-resolver.test.mjs
```

Provider API references: [GitHub Git Trees](https://docs.github.com/en/rest/git/trees),
[GitHub Git Blobs](https://docs.github.com/en/rest/git/blobs),
[GitHub Release Assets](https://docs.github.com/en/rest/releases/assets),
and [npm distribution tags](https://docs.npmjs.com/cli/dist-tag/).
These document source API metadata; they do not establish publisher trust or
a successful live acquisition by this implementation.

## Agent Harness v1 reference (offline, typed developer API)

`./harness-reference` is a private SDK subpath for adapter authors. It emits
the **existing Core v1 normalized JSONL data frames**, not a new transport or
plugin runtime. No dependency, network, executable launch, filesystem access,
credential lookup, provider command or plugin activation takes place. Use the
fixed synthetic example from this checkout:

```bash
node packages/plugin-sdk/harness-reference.example.mjs
node --test packages/plugin-sdk/harness-reference.test.mjs
```

An adapter can explicitly declare its implemented session-registration,
event-subscription and control-receipt capabilities. The complete capability
roster reports every omitted capability as unsupported, with a reason.
Declarations are developer claims, **not detected provider features, a
permission grant, or proof of command execution**. The actual host still
independently authenticates the transport, exact account, repository,
Worktree, generation, session and run, obtains consent, intersects the
capabilities, and registers the verified original session. The existing
Core decoder and ledger enforce these boundaries even if the SDK says a
capability is declared. The reference does not discover/start sessions;
session-registration declarations assume the caller has implemented and
independently verified the corresponding real mechanism.

```ts
import { createHarnessReference } from "./harness-reference.mjs";
const binding = {
  ref: {
    adapterId: "fixture.node", connectionId: "connection-A",
    accountId: "account-A", repoId: "repo-A", worktreeId: "tree-A",
    generation: "gen-A", sessionId: "session-A",
  },
  transportId: "transport-A", runId: "run-A",
};
const adapter = createHarnessReference(binding, [
  "startSession", "subscribeEvents", "cancelRun",
]);
const hello = adapter.hello();
const event = adapter.event(binding, {
  kind: "run.started", payload: {}, observedAt: "2026-01-01T00:00:00.000Z",
});
```

Only emit a `run.started` from verified start evidence; text streaming uses
`message.delta`. An explicit verified `run.ended` supplies completed,
cancelled, or failed. An error diagnostic or a process connection loss
does not prove a terminal outcome. Receipts are distinct from run events:
register the exact host-authorized request ID, operation, and draft digest
(or null for cancel); report received/queued/started/handled or
rejected/unsupported separately. A handled cancel receipt does not mean
the run has stopped. Never report a receipt or terminal state simply because
a generic provider call returned. The reference rejects foreign or revoked
bindings, stale sequence/timestamps, late events after the terminal,
unsupported event/operation, malformed fields, oversized output, uncorrelated
or duplicate requests and backwards receipts. It does not implement
reconnect/multi-run cursors, durable sequence recovery, edit observation,
usage accounting, tool events, skills, or original-session UI attachment.

Review requires a separately verified immutable base/head comparison and
host-owned Review authorization. `referenceReviewContext` supplies a typed,
immutable offline comparison binding; it deliberately returns
`availability: "unsupported-by-v1-reference"`. The existing Core
Harness v1 wire has no review-result/finding frame: the SDK cannot claim
Review parity or submit a finding. Do not invent a wire event, execute a
prompt or substitute the mutable current branch.

The language-neutral v1 JSONL envelope is validated by the existing Core
in `src/lib/extensions/agent-harness-contract.ts`. Provider-specific documented
candidate mappings and explicit unavailable features remain in
`src/lib/extensions/agent-harness-provider-mapping.ts`. A real adapter must
independently verify the exact provider version, transport, session and
checkout, native isolation, and host/user authorization before advertising
capabilities. The [Pi Agent RPC reference](PI-RPC-REFERENCE.md) and
[OpenCode V2 reference](OPENCODE-V2-REFERENCE.md) feed the same existing Core
v1 protocol in [shared conformance tests](HARNESS-ADAPTER-CONFORMANCE.md).
The existing Codex route remains unchanged.

The fixed generic protocol vector can be generated and checked without any
external provider or user data:

```sh
node packages/plugin-sdk/harness-reference-fixture.mjs --emit-fixture
node packages/plugin-sdk/harness-reference-fixture.mjs --emit-fixture | node packages/plugin-sdk/harness-reference-fixture.mjs --verify-fixture
```

This vector is a teaching/test API only, not an external provider, production
transport, native origin/checkout verifier, or broker. Receipt and terminal
states remain distinct; Review result is explicitly unsupported by this
reference.

## Installable inert Harness descriptor (manifest schema 2)

A third-party developer can describe a planned OpenCode or Pi local companion
through **a dedicated metadata-only package**. For example,
[`examples/plugins/harness-descriptor/manifest.json`](../../examples/plugins/harness-descriptor/manifest.json).
Use `HarnessDescriptorManifest` from the SDK. Keep the existing package file
allowlist: only `manifest.json` and optional inert documentation/license.
The ordinary folder/GitHub/npm acquisition, immutable digest review and
explicit disabled installation apply. The example is unverified and is
not a supported provider release.

```ts
import type { HarnessDescriptorManifest } from "./packages/plugin-sdk/index.mjs";
const manifest: HarnessDescriptorManifest = {
  schemaVersion: 2,
  id: "example.companion",
  publisher: "example",
  displayName: "Companion declaration",
  version: "1.0.0",
  engines: { gitEverything: ">=0.14.0 <1.0.0", pluginApi: "^1.0.0" },
  runtime: { kind: "declarative" },
  activationEvents: [],
  permissions: [],
  contributes: {
    agentAdapters: [{
      id: "adapter", provider: "pi", providerVersion: "1.2.3",
      protocolVersion: 1, transport: "local-companion",
      declaredProfileSha256: "a".repeat(64),
      capabilities: ["subscribeEvents", "sendMessage", "cancelRun"],
    }],
  },
};
```

The provider version and profile digest above are synthetic declarations,
not verified signing evidence. The descriptor must declare one provider,
exact stable version, protocol v1, local-companion transport, lowercase
SHA-256 profile digest and unique bounded Harness Protocol capabilities.
No arbitrary endpoint, executable, arguments, credential, grant, activation,
review profile, dashboard, requested permission or other runtime is accepted.
`enableEligible` is **always false** for schema 2. The SDK/CLI validates
metadata and acquisition only, never pairs/connects or executes anything.

Core stores descriptor-only snapshots separately in
`extensions-harness-v1/registry.json` (registry schema 2). Its ordinary
`extensions-v1/registry.json` (schema 1) remains byte-for-byte untouched on
descriptor installation/uninstall. No migration or automatic activation.
The current native Settings display is Not paired / activation unavailable;
a downgrade's old v1 client does not see the separate store. If an old
client subsequently installs the same ID, the new app shows the descriptor
as isolated/conflicting. Exact descriptor ID, version and package digest
are required to remove it, never the ordinary package.

A corrupt descriptor store must not hide or disable existing ordinary
extensions: legacy list, enable, disable and uninstall remain separate.
New installations fail closed if cross-namespace uniqueness cannot be
established. The user can see that descriptor status is unavailable, and
the app never silently overwrites/corrects corrupt data.

**No actual third-party execution:** a future pairing transaction must
independently authenticate an already user-started companion and a trusted
signed, pinned profile, obtain an exact native user grant, scope it to the
installed immutable identity plus account/repo/Worktree/session/generation,
and enforce cancellation/revocation and confidential transport. No descriptor
claim is permission. Old built-in Codex, Claude and OpenCode paths remain
unchanged.

### Required future authenticated profile binding (not available)

The existing curated signed profile V1 verifier is only for the fixed host
`giteverything.opencode` identity. This reserved ID is not a third-party installed
descriptor. Its signed body currently contains the entire package digest;
putting that body's SHA-256 inside a manifest that contributes to the same
package digest would create a hash cycle. It cannot authorize schema-2
third-party descriptors. The declared profile digest must never be treated as
a verified catalog or executable identity.

The acyclic follow-on contract requires **two distinct, independently verified
artifacts**. The names and fields below specify the intended boundary, not a
currently supported signature format or available SDK API:

1. **Provider profile V2**: release-owned signature over exact canonical
   versioned provider metadata (catalog identity/epoch, signer, profile ID,
   provider and exact version, OS/architecture, immutable executable/transport
   identity, protocol and ordered supported capability set, app release and
   validity/revocation boundary). No package digest. Its exact raw body SHA-256
   is the descriptor's declared profile identity.
2. **Package authorization binding**: independently signed after snapshot
   acquisition, binding the exact installed plugin ID, publisher, version,
   complete immutable package digest, descriptor contribution ID, profile
   body SHA-256, canonical semantic descriptor projection digest, app release/
   catalog epoch and expiry. Separate signature
   domain and trusted publisher/developer key policy; digest-only or
   manifest-declared publisher trust is insufficient.

Core must configure a release-owned trusted provider catalog and explicit
package binding signer policy, authenticate both artifacts and verify the
same current installed bytes under the ordinary-then-descriptor registry
locks, then obtain fresh native user consent for the exact connection,
account, repository/Worktree/session/generation and requested capability
subset. Domain-separated signatures, immutable byte framing, rollback,
revocation, anti-replay, confidential authenticated transport and late-result
isolation need their own acceptance tests. This preview never fabricates a
trusted root, consent or successful pairing.

### Detached Harness trust artifacts (offline tooling only)

See [HARNESS-TRUST.md](./HARNESS-TRUST.md) for the acyclic provider profile V2 /
package binding V1 format, independent role signatures, publisher-side exact
digest preparation, strict schema and metadata-only consistency verifier.
No production root, pairing, native consent grant or external launch is made
available through this SDK.

## Reproducible private SDK distribution

From this checkout, build the private, deterministic npm-compatible developer
artifacts (Node 24; no registry access, credentials, install or publish):

```sh
node packages/plugin-sdk/distribution.mjs --out /absolute/new/ge-sdk-dist
```

The output contains the self-contained `giteverything-plugin-sdk-1.0.0-preview.1.tgz`,
two inert example tarballs and a SHA-256/SHA-512/member receipt. The SDK pack
preserves the exact public export names and declarations; implementation and
shared API files are byte copies arranged as sibling `sdk/` and `plugin-api/`
directories so relative imports also resolve outside the monorepo. Only the
reviewed API/code/declarations, offline CLI, schemas, documentation and license
are included. Tests, fixtures, provider probes, source maps, credentials and
unrelated files are not included. `private: true` remains enforced for every
artifact. This is not a registry release.

To develop against the SDK from a separate disposable project:

```sh
npm install --offline --ignore-scripts --no-audit --no-fund /absolute/new/ge-sdk-dist/giteverything-plugin-sdk-1.0.0-preview.1.tgz
```

```ts
import { validateManifestText } from "@giteverything/plugin-sdk";
import type { PluginManifest } from "@giteverything/plugin-sdk";
import { acquirePluginPreview } from "@giteverything/plugin-sdk/source-resolver";
```

The SDK tarball is **not an app plugin**. It contains developer code; never pass
it to GitEverything's declarative plugin installer. For app installation see
[`examples/plugins/README.md`](../../examples/plugins/README.md). The example
archives contain only inert manifest/documentation and npm metadata. Their
synthetic GitHub and npm resolution tests use the actual produced tarball bytes;
no real repository or registry package is published or accessed. Native Preview
installation, runtime grants and marketplace publication require separate
verification and approval. The metadata-only Harness example cannot execute.

```sh
node --test packages/plugin-sdk/distribution.test.mjs
```

This validates reproducible bytes, offline npm installation in a disposable
consumer, every existing SDK export, exact source/member digests, and synthetic
GitHub/npm/local package identity and tamper/consent rejection. It does not run
an AI Provider, build the app or admit release evidence.

## Separate platform capability descriptor (schema 4)

This private SDK's `@giteverything/plugin-sdk/capability-services` entry is a host-mediated client, not a bridge factory or an executable plugin runtime. Validate an inactive schema 4 descriptor with `@giteverything/plugin-api/capability-manifest` (async exact digest validation). Legacy schema 1/2 validation and installation are unchanged. Optional/required contracts are named by publisher-scoped Capability ID and stable version; the consumer never names a provider plugin. The native host owns exact provider binding, trusted operation risk and both principal grants.

```ts
import { createCapabilityClient, projectCapabilityToolCatalog } from "@giteverything/plugin-sdk/capability-services";
import type { InferCapabilityPayload } from "@giteverything/plugin-api/capability-manifest";

// hostTransport is already bound to the exact authenticated native principal.
const client = createCapabilityClient(hostTransport, manifest.consumes ?? []);
const selection = await client.discover("example.repo-summary", "^1.0.0");
if (selection.status === "available") {
  const result = await client.invoke(selection.reference, "read-summary", null);
  const subscription = await client.subscribe(selection.reference, "changes", null, onEvent);
  await subscription.unsubscribe();
}
const metadata = projectCapabilityToolCatalog(hostFilteredCatalog);
```

Known contract schemas can use `InferCapabilityPayload` for developer TypeScript shapes; runtime schemas and byte limits are always checked independently. An Agent's host-filtered metadata is an MCP/Harness projection only; it is not an executor or permission grant. The exact native identity, current context, trusted contract and dual permissions remain authoritative. Synthetic examples under `examples/capability-platform/` deliberately do not activate a production provider.
