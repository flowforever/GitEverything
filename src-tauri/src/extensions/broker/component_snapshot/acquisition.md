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
