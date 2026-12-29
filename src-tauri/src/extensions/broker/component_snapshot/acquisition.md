# Executable acquisition fixture boundary

This is a private native **test-only** acquisition boundary for the executable
Component snapshot and existing in-memory Core registry. Nothing is connected to
the stable Extension Settings, Tauri IPC, plugin manager, existing v1 manifest,
v2 harness descriptor, native launch or installation directory. Native test
bins only encounter a synthetic empty Component header. It proves exact byte
materialization/approval, not Wasmtime type validation or runtime execution.

- GitHub: one fixed synthetic public release asset locator, independently pinned
  raw archive SHA-256; existing strict ZIP decoder checks both directory and
  local records, CRC, sizes, nonregular members and exact two root files.
- npm: one fixed exact-version fixture tarball, independently pinned raw SHA-512
  and SHA-256, exact name/version metadata; existing strict TAR/gzip parser.
  Only package.json (two fields), manifest.json and component.wasm; no package
  manager, scripts, dependencies or extraction.
- Local Unix: existing ancestor no-follow directory handles, no-follow bounded
  regular-file reads and exact names; actual copied bytes and canonical path
  digest, no live reload. Windows local executable acquisition deliberately
  absent pending authoritative ancestor/reparse and retained-ID review.
- Exact existing executable package digest and source-lock digest, source kind,
  manifest/Component/ABI/world/permission pins. Portable Component applicability
  only on explicit supported OS/arch pair; receipt records current platform.
  Worker actual type/import/ABI validation remains independently mandatory.
- Preview owns the immutable bytes. Explicit approval is affine, binds the
  observed identity, platform, ABI/world, empty permission set and registry
  epoch, expires after 30s; installation checks the same epoch/deadline under
  the existing in-memory registry mutex. No declarative fallback or permission
  grant. Registry restart loses everything; no persistence or migration.
- Production constructor remains unavailable. No actual origin authentication
  is claimed: fixture pins come from fixed first-party bytes, not live GitHub
  metadata or npm. Production requires an independently authenticated catalog/
  source proof, immutable source locator/version and artifact digest obtained via
  host-approved public transport (reuse v1 resolver metadata/transport without
  its declarative Snapshot), then explicit native consent/mutation under both
  existing namespace locks to reject cross-profile ID collisions. Actual GitHub
  tree mode verification and Windows local ancestor/file identity are future
  materializers; no fallback to arbitrary archive or live path. Persistent
  executable store needs exact versioned schema, separately authenticated bytes,
  atomic write/rollback and old-host downgrade isolation (older app must never
  reinterpret executable entries); no reuse of declarative storage/enable flags.
  No worker launch before real per-OS confinement and deployment identity.

### Disabled executable-package acquisition

The Preview Settings executable panel now acquires only immutable
`manifest.json` and `component.wasm` bytes from an explicitly approved
public GitHub directory/release asset, npm exact version/tag, or native-selected
local directory. GitHub tree and blob digests, release asset SHA-256 and npm
SHA-512 are checked before interpreting the closed executable manifest.
There is no archive extraction, npm invocation, local shell, install hook,
runtime loading, or credential access. The native install dialog binds package
and source-lock digests and, for upgrades, the previous immutable identity.

The separate disabled quarantine stores bounded exact bytes, a source lock,
source-origin digest, an exact disabled-envelope digest, incarnation and transaction epoch. The durable OS-locked
epoch and exact registry-byte digest are advanced before descriptor-relative
atomic registry replacement. On Windows all exact ancestor handles are held
without delete sharing. Listing absent stores never creates files. A registry-only rollback,
missing counterpart, corrupt bytes, stale identity or duplicate namespace
blocks mutation. An interrupted epoch/registry commit deliberately remains
unavailable; recover only through an explicitly inspected backup or re-acquisition
in a separate clean app profile, never automatic epoch reset. A full filesystem rollback of both registry and epoch is not
a trusted anti-rollback proof; no runtime authority is obtainable from this
store. Older releases do not read this namespace. Restart and upgrade never
enable the package. Explicit removal deletes only the retained copy, not a
source directory or remote object. No disabled/enable request is carried
forward as permission.

Request enable checks the exact currently retained package and reports
unavailability. It does not execute or create a trust receipt. Production
activation requires independently provisioned signed deployment identity,
publisher enrollment, native owner issuer, OS containment and hard resources,
verified output publication, and authenticated release anti-rollback state.
The existing installed-invocation issuer stays uninhabited until those
production prerequisites are available; Developer Mode is not a bypass.
