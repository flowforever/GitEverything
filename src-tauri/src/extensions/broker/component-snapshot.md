# Executable Component snapshot contract (closed)

This new private v2 contract does not change declarative schema v1,
acquisition, registry, permissions, lifecycle, worker or provider code.
The only public-to-Core entry, `require_executable_snapshot()`, always
fails ExecutableSnapshotUnavailable. The private success path is invoked
only by Rust unit fixtures; no production constructor, user path, IPC,
worker launch, native executable loading or activation exists.

## Exact immutable package and source identity

- Proposed executable manifest schema 2 is strict JSON with required fields,
  unknown/duplicate/null fields refused. Exact plugin ID/publisher/stable
  version, plugin API 1.0.0, wasm-component, ABI 1.0.0, fixed world
  giteverything:plugin-transform/isolated-transform@1.0.0. Entry filename
  `component.wasm` and declared size/SHA-256 are required. No permissions,
  activation events, or declared imports; ordered declared exports exactly
  abi-version and run. This is a manifest declaration, not actual Wasm
  type/import/export proof.
- Exactly two package entries, `manifest.json` and one `component.wasm`,
  in either enumeration order. Both regular non-executable files.
  Duplicate/case aliases, absolute/traversal/nested paths, symlink, hardlink,
  directory/special/executable modes, native/extra entries, core Wasm
  module/WAT/native headers, oversize, digest/size mismatch refused.
  Manifest max 16 KiB, Component max 1 MiB (same as worker), source lock max
  16 KiB. An empty Component-format header is a fixture snapshot only; it
  does not implement the required transform ABI.
- Package SHA-256 is domain-separated and length-framed over exact raw
  manifest+component bytes in fixed filename order, independent of entry
  enumeration. Source lock schema 2 independently binds exact source kind,
  opaque canonical source locator hash, resolved material digest, plugin
  identity/version, plugin API, exact app source/bundle versions, manifest,
  component, package digests. Lock digest is exact raw lock SHA-256;
  trusted acquisition/explicit consent must independently pin package
  and lock (as well as exact source/material identity). No self-reported
  manifest or lock digest is authority. No circular dependency: manifest
  declares component digest, package digest covers manifest+component,
  lock binds package digest, and host pins the lock digest separately.
- Snapshot owns immutable boxed raw manifest, component and source lock
  bytes; it retains no live source path or mutable caller buffer.
  Reverification checks all digests and identity declarations again.
  Only state is WorkerTypeAndImportsUnvalidated, never ready/validated.
  Actual Component type, nested imports, export signatures, linked ABI and
  runtime behavior must be verified by the authenticated isolated Wasmtime
  worker. Header check cannot infer or guarantee those properties.

## Missing production integration

The Entry kind and resolved source pin types are private future host
acquisition inputs, not trusted just because a guest says "regular".
Actual GitHub/npm/local acquisition must independently establish exact
source/material identity (e.g. signed pinned artifact/archive/tree and
version evidence), bounded strict entry enumeration/type from real metadata,
no executable/link/traversal/special/extra entries, secure no-follow
directory capture and copy with race checks, and explicit host install
consent bound to this exact package+lock+app identity. Current v1 path
cannot construct these types. The Unix synthetic file metadata test is not
a production directory reader or cross-platform acquisition proof. Actual
Windows reparse/hardlink/archive and all source-integrity acceptance remain
separate gates.

Then persist content-addressed immutable raw bytes and identity in a separate
reviewed executable registry schema; atomic app/version/enable/revoke/install
lifecycle and exact broker capability/consent checks must precede any
attempted activation. No migration from v1 or enabled-state inheritance.
Worker provenance/signing/locked build, atomic launch, OS confinement,
hard resource limits, exact input/output authorization and publication must
be separately verified before sending any Component bytes to Wasmtime.
Snapshot creation cannot clear any readiness blocker.

## Validation

`cargo test --locked --manifest-path src-tauri/Cargo.toml --lib extensions::broker::component_snapshot::tests`

Nine named Rust tests authored (8 common + one Unix synthetic actual
symlink/hardlink/executable metadata test). Cover production denial/v1
rejection, immutable exact byte copy with validation pending, extra/native/
traversal/duplicate/nonregular entries, independent digest tamper, exact
versions/identity/runtime declarations, missing/duplicate/unknown import
fields, wrong source/lock identity, bounded size/native/core/WAT/header
negatives. Rust compiler absent locally; authored tests not executed.
No public changes, execution or native/signed activation claim.
