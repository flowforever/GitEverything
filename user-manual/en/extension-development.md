# Build GitEverything extensions

**Developer Preview source, not a stable release feature.** This page is pinned to the integrated source [d57a7285](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf). The source host version is 0.14.0, Plugin API 1.0.0, and the private SDK package version is 1.0.0-preview.1. A downloaded Preview may contain fewer features. Check its exact build and availability status; do not overwrite your stable app or bypass operating-system protections. Use a disposable repository and synthetic data.

## What you can build today

| Surface | Supported developer contract |
| --- | --- |
| Repo and My Work | Static Host-rendered dashboards, typed tables, progress, local search/sort, bounded Markdown and read-only Stack; explicit closed navigation buttons |
| MR Review | Editable prompt presets; a user explicitly runs the existing Core review action |
| MR, Repo and Issues | Passive read-only workflow shelves at defined locations; no live repository/account data |
| Appearance | Declarative light/dark theme resources with four bounded color tokens; choose explicitly |
| Repo Command Palette | Eligible, enabled top-level Repo route buttons project to exact Host navigation; no custom executable callback |
| Agent adapters | Inert Pi/OpenCode descriptor metadata and offline protocol references; production execution unavailable |
| Rust/WASM | Standalone pure-transform reference and a separate disabled Component quarantine package; no callable installed worker |

Extensions cannot run arbitrary React/JavaScript, HTML/CSS, shell commands, background handlers, Git writes or live Git/Forge/account reads. Permission vocabulary is not a grant or callable API. The Core owns execution and consent.

## Quickstart

Use Node.js 24 in the [exact source checkout](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf).

```sh
node packages/plugin-cli/cli.mjs init example.my-dashboard --template structured-dashboard --directory ./my-dashboard
node packages/plugin-cli/cli.mjs validate ./my-dashboard --app-version 0.14.0
node packages/plugin-cli/cli.mjs test ./my-dashboard --app-version 0.14.0
node packages/plugin-cli/cli.mjs pack ./my-dashboard --app-version 0.14.0 --out ./my-dashboard-1.0.0.geplugin
```

The new output directory and archive must not already exist; put the archive outside the source directory. The CLI only creates, validates or packs inert local files. Test verifies the package contract and deterministic archive readback, not native app installation, plugin execution or provider behavior. Pack does not install, sign or publish. No direct local archive installation is implied.

In a compatible isolated Refactor Preview:

1. Open **Settings → Extensions**, enable **Developer mode**.
2. Choose **Install from folder**, selecting the generated folder itself or a checked-in example directory below.
3. Review identity, version, contributions, permissions and package/source digest. Choose **Install disabled**.
4. Choose **Enable** separately for an eligible declarative package. Open a test Repo or My Work to see the Host-rendered view. For a theme, select it explicitly in Settings → Appearance.
5. To update, bump the manifest version, revalidate, preview the exact replacement and enable it again. There is no hot reload. Uninstall removes the installed snapshot, not the source directory.

## Install from GitHub, npm or local directory

| Source | How it works |
| --- | --- |
| Local folder | Select the exact inert package directory, not a parent folder or an SDK archive |
| GitHub | Use a real public directory URL pinned to a commit, such as the [structured dashboard example](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/structured-dashboard); a validated public release asset is also supported |
| npm | Enter the real published package name and exact version or resolved dist-tag in the native GitHub/npm installer, for example the format `npm:@publisher/example@1.0.0`. This is syntax, not an existing package |

The native source preview resolves an immutable snapshot and requires separate consent. GitHub/npm are public acquisition routes, not permission to execute scripts. The private SDK and private example npm tarballs are not registry publications and cannot be installed into the app as SDK packages. See [exact acquisition contract](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/acquisition/mod.rs) and [offline resolver](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/source-resolver.mjs).

## Start from a real example

| Example | Where to see it |
| --- | --- |
| [Repo Dashboard](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/repo-dashboard) | Repo extension tab; static guidance |
| [Structured Dashboard](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/structured-dashboard) | Repo/My Work; table, progress, closed routes |
| [My Work Dashboard](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/mywork-dashboard) | My Work queue area; no live queue access |
| [Review Prompt](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/review-skill-pack) | MR Review profile; explicit Core Run |
| [Passive Workflow](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/passive-workflow-guide) | Repo/MR/Issues shelves |
| [Markdown/Stack](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/markdown-stack-guide) | Read-only structured UI, current source-compatible host only |
| [Theme Resource](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/theme-resource) | Appearance light/dark selection |
| [Harness Descriptor](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/harness-descriptor) | Inert metadata, Not paired, cannot enable execution |
| [Pi Harness Descriptor (documentation example)](https://github.com/flowforever/GitEverything/tree/master/examples/plugins/pi-harness-descriptor) | Inert Pi metadata only; no executable or verified provider |
| [Rust Reference](https://github.com/flowforever/GitEverything/tree/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/rust-worktree-status-reference) | Standalone authoring/test source, not an app-installable runtime |

## External Harness and executable boundary

The current external Pi and OpenCode [provider mapping](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src/lib/extensions/agent-harness-provider-mapping.ts) has an empty supported capability list. External process creation/start is not implemented. Attach, Send, Cancel, Stream, Completion and Resume are closed until independent native account/owner/catalog and authenticated peer authority exist. The exact [session-manager contract](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/broker/harness_selection/native_approval/external_slot/adapter_transaction/session-manager.md) also identifies the missing production issuers and UI delivery boundary. Offline Pi RPC/OpenCode V2 protocol references and Observe only are not a real provider connection or Codex parity. Existing Core integrations are separate. Python is not a supported Harness adapter.

A separate executable Component schema supports only disabled quarantine. [Worker readiness](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/src-tauri/src/extensions/worker_readiness.rs) is deliberately unavailable; independent signed deployment, launch, OS confinement, hard limits, consent and lifecycle publication are missing. No arbitrary external native binary, guest runtime or host shell API is provided.


### Inspect an immutable disabled package in a newer Preview

With Developer Mode enabled, open **Settings → Extensions → Executable plugins**. Acquire an ABI1 package through the existing GitHub, npm or native local-directory flow, then choose **Inspect package** on its current disabled row. The report rechecks the exact immutable package and shows its ID/version, source kind, runtime/ABI, schema/API, world, size, component/manifest SHA-256, declared imports/exports/permissions/events and App/version lock. A stale or replaced repeat is rejected; refreshing/removing clears the old report. The package stays disabled. This is header/material metadata only, not runtime type validation, publisher trust, a Host grant, or a successful execution. Raw package bytes, native paths and credentials are not exposed.

The newer source also has a **private ABI2 signed compatibility and one-use snapshot contract**. Public acquisition and inspection remain ABI1-only. The separate native ABI2 fixture binds exact signed package/Worker compatibility, one bounded immutable snapshot read and owner/lease-scoped typed output; guest bytes are not exposed to the renderer. It has no public executable installation, launch, provider or permission API. Protected production policy, actual native consent/launcher/confinement and authenticated owner delivery remain independent requirements. Read the [Inspector documentation](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src/features/extensions/executable-quarantine-inspection.md) and [private ABI2 compatibility documentation](https://github.com/flowforever/GitEverything/blob/7bed459c0eefba4e0ea8c7492120196911ceede9/src-tauri/src/extensions/broker/component_snapshot/abi2-catalog.md).

### Local Pi profile observation in a newer Preview

In a matching Preview build, enable Developer Mode in Settings → Extensions, prepare the local checkout context, then select **Pi Agent → Local Pi developer profile → Select local profile**. The native folder picker and separate Observe only confirmation validate a private macOS/Linux folder and explicit SHA-256/size file inventory. Revoke discards observation; Developer Mode or owner/checkout-generation changes invalidate it. Windows remains unavailable until private-directory ACL verification exists. This does not start a process, validate runtime dependency closure, connect a provider or grant execution. See the [developer guide](https://github.com/flowforever/GitEverything/blob/master/docs/extension-development.md) for the manifest shape.


### Platform Capability Provider / Consumer (new schema 4)

The private source defines an inactive, separate schema 4 capability descriptor. Consumers name a stable publisher-scoped Capability ID, exact/caret version requirement, optional/required flag and operation names. Providers declare the same contract ID/version, typed operation schemas and canonical SHA-256 digest. They do not call one another directly. If two trusted providers implement the same contract, the native host uses an explicit configured binding; a missing, incompatible, ambiguous or revoked binding never silently falls back. Core-reserved contracts cannot be spoofed.

The developer SDK exposes host-mediated `discover`, `invoke` and `subscribe` through opaque references, closed bounded JSON payloads and an exact event sequence. Both provider and consumer require independent native grants; caller metadata cannot grant authority or borrow a provider's permissions. Plugin, Core and Agent are separate native principals of the same catalog. `projectCapabilityToolCatalog` produces host-filtered MCP/Harness-friendly typed tool metadata only; the native Agent adapter must still authenticate account/session/checkout, enforce existing approvals and recheck revocation. Read, write and destructive risks are defined by the trusted catalog, not the caller. This does not enable unrestricted Git writes, deletion or merge.

Concrete native reference: `giteverything.repo-context@1.0.0/read-context` rechecks an already authorized Git checkout and returns only opaque repository/Worktree identity, immutable base/head and generation. No file path or content is exposed. The private native fixture invokes this read-only contract through an independently approved Agent principal; production Agent transport and provider activation are still unavailable.

Schema 4 is not accepted by the legacy ordinary installation path; existing GitHub/npm/native directory declarative installation is unchanged. The new private source and managed fixtures do not establish a production provider/launcher, live Agent bridge or broad permissions. See the separate offline manifests under `examples/capability-platform/`; the developer SDK test command is `node --test scripts/plugin-capability-services.test.mjs scripts/plugin-capability-types.test.mjs`.

## Reference and testing

- [Full developer guide](https://github.com/flowforever/GitEverything/blob/master/docs/extension-development.md) — detailed manifest, UI schema, distribution, permissions, Rust and Harness reference. It describes source capabilities, not a release promise.
- [Plugin API and manifest schema](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/README.md) · [JSON Schema](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-api/manifest.schema.json) · [SDK](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/README.md) · [CLI](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-cli/README.md)
- [Pi RPC reference](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/PI-RPC-REFERENCE.md) · [OpenCode V2 reference](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/OPENCODE-V2-REFERENCE.md) · [Harness trust](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/HARNESS-TRUST.md) · [Worker invocation](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/packages/plugin-sdk/WORKER-INVOCATION.md)
- [Examples](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/examples/plugins/README.md) · [Preview safety](https://github.com/flowforever/GitEverything/blob/d57a7285f1432c3021add6d38d1de92c1d357bcf/docs/preview/refactor-preview.md) · [App settings](settings.md)

Use fixed local SDK/CLI tests for development; real native installation, real provider sessions, platform confinement, and signed package regressions are separate evidence. An unavailable or refused operation is not a successful execution test.
