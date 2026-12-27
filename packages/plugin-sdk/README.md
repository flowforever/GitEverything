# Plugin SDK (private developer preview)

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

## Remote source resolver reference (private, not connected to the app)

The source resolver is an explicitly invoked Node SDK reference, not the
current app's plugin installer. It resolves GitHub and npm metadata and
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
  resolved; only regular non-executable allowlisted files in the selected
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
variants fail closed. No symlinks/hardlinks/special files, duplicate names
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

Python or any other language can emit the same documented v1 JSONL
envelope. The existing fixed synthetic Python trace/reference lives at
`src/lib/extensions/agent-harness-reference.py` and the Core wire validator at
`src/lib/extensions/agent-harness-contract.ts`. For OpenCode and Pi,
provider-specific documented candidate mappings and explicit unavailable
features remain in `src/lib/extensions/agent-harness-provider-mapping.ts`.
These are not verified live integrations. A real adapter must implement
actual pinned-provider observation/correlation, transport authentication,
native isolation and user authorization independently before advertising
capabilities; the SDK never silently offers Codex-equivalent support.

### Dependency-free Python adapter reference

The SDK also includes an independently implemented Python standard-library
reference for the same bounded v1 JSONL encoder and request correlation:
`harness-reference.py`. A fixed shared fixture supplies the exact scope,
transport, run, capability declaration and ordered start/send/stream/cancel
receipt/terminal steps. It includes Unicode and a newline in the text delta.
Run locally from the checkout; no package install, credentials, service
connection, arbitrary command or provider process is used:

```bash
python3 packages/plugin-sdk/harness-reference.py --emit-fixture
python3 packages/plugin-sdk/harness-reference.py --emit-fixture | python3 packages/plugin-sdk/harness-reference.py --verify-fixture
node --test packages/plugin-sdk/harness-reference-cross-language.test.mjs
python3 -B packages/plugin-sdk/harness-reference-python.test.py
```

The cross-language tests require an installed Python 3 interpreter (`python3`
on Linux/macOS, `python` on Windows); absence is a test failure, not a skip.
The actual Node test independently generates the same transcript through the
JS SDK, checks exact byte equivalence with Python output, and tests the
reverse direction (Python consumes the JS-produced fixture). Its decoder
rejects stale sequence, different scope/generation, malformed/duplicate keys,
invalid UTF-8, CRLF, truncation, extra frames and oversized lines. An actual
Core test feeds the Python bytes into the existing strict JSONL decoder,
negotiates host-granted capabilities, registers the fixed verified session,
correlates the exact synthetic request, observes text, and checks that
handled cancellation is still working until the explicit terminal event.

`Reference` is a teaching API for an encoder, not a production transport,
native origin/checkout verifier, or broker. The CLI accepts only the fixed
fixture transcript, never real account data or a provider prompt.
Review result remains explicitly unsupported; the separate comparison
reference carries exact base/head OIDs but is not an event or permission.
