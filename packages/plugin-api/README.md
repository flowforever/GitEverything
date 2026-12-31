# GitEverything Plugin API, declarative preview

The package version 1.0.0-preview.2 is available through the exact canonical master SDK workflow artifact as `giteverything-plugin-api-1.0.0-preview.2.tgz`; see [offline distribution and verification](https://github.com/flowforever/GitEverything/blob/master/packages/plugin-sdk/DISTRIBUTION.md). Plugin API contract version remains 1.0.0. The distinct `./user-mode-host.schema.json` export is the typed executable schema 5 declaration for the user-mode runtime, not a grant, activation, or evidence of a native installed Worker. Use the SDK `user-mode-host` typed validator for its separate contract.

API version 1.0.0, manifest schema version 1. This package describes the narrow
preview accepted by the host, not the complete proposed platform. No plugin
runtime, RPC transport, tool execution or third-party package registry is
exposed here. Both TypeScript types and the JSON Schema are in this directory;
the SDK validator reads the same schema and adds semantic restrictions
(including UTF-8 byte limits, publisher namespace, reserved device names,
unique IDs, nonempty contributions, exact compatibility, and duplicate JSON
keys). The Rust host remains the installation authority.

The preview version range subset is exact stable `x.y.z`, caret
`^x.y.z`, or bounded `>=x.y.z <x.y.z`. Numeric components are u32; wildcard,
tilde, prerelease ranges, and OR ranges are not accepted. The actual host
version may have a preview suffix; compatibility evaluates its numeric core.
The API version is independent from the host version.

Permission names describe requests, **not grants**. This preview does not
grant capabilities, and any requested capability prevents enablement. The
supported declarative contributions are inert review prompt profiles, bounded host-owned dashboard data, and separately constrained theme resources. The original dashboard locations are `repo.tab` and `myWork.queue`; additional passive workflow slots are listed below. The latter is an
inline informational dashboard beside the existing Work Queues, not a queue
provider or a new account/query API. Neither executes a command; no live Git,
Forge, AI, process or network access is available through SDK validation. Older
preview hosts that do not support the new slot reject it at manifest validation.

The native preview summary includes its exact package SHA-256 digest, normalized
contribution arrays, and source provenance (`local-directory`, GitHub tree/asset, or npm when resolved by the native host). That digest is emitted
by the Rust host, not generated or trusted by the SDK. Preview compatibility
uses the source Cargo engine version (0.14.0 in this checkout), independently
of the preview installer bundle version.

The schema also accepts dedicated manifest schemaVersion 2 inert Harness
descriptors. A descriptor has exactly one `contributes.agentAdapters` entry,
no permissions or other contributions, and runtime `declarative`.
`SCHEMA_VERSION` remains the ordinary v1 default;
`HARNESS_DESCRIPTOR_SCHEMA_VERSION` identifies the separate metadata-only
format. See the SDK README and the committed example. The declared profile
digest, provider version and capability labels do not prove availability,
authentication, pairing or execution authorization.

**Preview downgrade:** An older Preview using the same extension profile cannot validate an installed `myWork.queue` manifest. Its v1 registry validates all installed snapshots and may make the entire declarative extension list unavailable. This fails closed; it is not supported rollback compatibility. Use an isolated profile for older Preview versions, or explicitly uninstall new-slot packages in the newer Preview before downgrading. Stable and experimental Preview profiles remain separate. Shared-profile downgrade preserving existing extensions is a separate stable-release prerequisite.

## Bounded structured view

The same two locations now optionally accept `kind: "structured"` instead
of `kind: "dashboard"`. A structured view has `nodes` (1–16 total nodes, including groups and their children),
and must not include `sections`. The legacy dashboard still requires
`sections` and must not include `nodes`. Supported node types:

- `table`: stable node/column/row IDs, 1–8 columns, up to 64 rows, exact
  cell counts, bounded plain-text values. Search and sort are local Host UI
  state and never exposed to a plugin or provider.
- `progress`: stable ID, label, integer 0–100, explicitly package-provided.
- `markdown`: bounded literal text with headings (# through ###), bullets (-),
  inline bold and code only; unsupported syntax stays literal. No HTML, links,
  images, scripts, network or actions. LF-only; at most 4096 UTF-8 bytes, 64
  lines and 512 UTF-8 bytes per line.
- `stack`: labelled group containing 1–8 read-only table/progress/Markdown
  children. No nested stacks or buttons, and IDs must be unique across the view.
- `button`: stable ID, label, boolean enable flag and a closed `commandId`.
  Repo routes: `repo.changes`, `repo.history`, `repo.worktrees`.
  My Work routes: `myWork.mine`, `myWork.mentioned`, `myWork.watched`,
  `myWork.issues`, `myWork.todos`. No other commands. Install-preview buttons
  are disabled; installed buttons need an explicit user click and a fresh
  exact immutable source + current Host context check before opening the
  displayed Host destination.

This is a static package ViewModel with local interactive components, not
worker-generated updates, a guest event bridge, live-data access, arbitrary
commands, HTML/CSS/script, or a capability grant. Any requested permission
continues to prevent enablement. Forms, charts, additional nodes and broker
dispatch are unsupported. Older Preview hosts cannot validate the new kind;
same-profile downgrade has the same fail-closed limitation described above.


Markdown and stack additions are source capabilities pending shipment; older
Preview builds do not support these new node types. The existing table,
progress, and top-level closed routes retain their previous contracts.

## Repository command palette (source candidate, not shipped in V5)

An enabled top-level structured button declared at `repo.tab` may also
appear in the active Repository's **Command Palette**. It uses the same
existing `commandId` allowlist (`repo.changes`, `repo.history`, or
`repo.worktrees`); there is no new manifest field, permission, keyboard binding,
execution handler, menu override, or arbitrary command registration. The
Host independently displays the destination and package identity. The exact
mounted owner, checkout, document, tab, enabled immutable source, and a fresh
native registry read must all still agree when the user selects the row.
Disabled, removed, replaced, hidden, or ambiguous entries do not dispatch.
Only Repo navigation is projected; passive shelves and My Work buttons are
unchanged. A package cannot execute Git writes, launch programs, or receive
the selected checkout data through this contribution.

## Declarative theme resources

A v1 resource-only package may contribute `themes` (one to eight entries),
with `resourceVersion: 1`, a stable package-local ID and title, `mode`
(`light` or `dark`), and exactly four color tokens: `primary`,
`primaryForeground`, `accent`, `ring`. All values are canonical opaque
uppercase `#RRGGBB`. Text, focus ring and accent contrast are checked against
the fixed neutral host surfaces. No CSS strings, URLs, alpha colors, semantic
or diff overrides, permissions, other contribution kinds, or Harness descriptors
may be mixed in. This is a resource declaration, not a grant.

The Developer preview's exact installed snapshot requires separate explicit
enablement and appearance selection. Updates/removals/revocation return to
the remembered built-in choice. See the local
`examples/plugins/theme-resource` example and pure
`@giteverything/plugin-api/theme-resource.mjs` decoder.

## Passive workflow surfaces

Newer Preview hosts also accept exact slots `repo.changes`, `repo.history`,
`repo.worktrees`, `mr.conversation`, `mr.diff`, `mr.review`, and
`myWork.issues`. These are collapsed, host-owned shelves of static dashboard
text or structured tables/progress/Markdown and read-only stacks. Table search/sort remains local. Command
buttons are forbidden in every passive slot, even if disabled. No current
repository, MR, Diff, Review, Issue, account or provider data is sent to the
package. Existing `repo.tab` and `myWork.queue` are unchanged. An older host
does not support these declarations; do not share the same Preview registry
when downgrading. See `examples/plugins/passive-workflow-guide`.
