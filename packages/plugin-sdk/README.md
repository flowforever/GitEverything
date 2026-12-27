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
