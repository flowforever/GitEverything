# Native worker build and package metadata (inactive; unsigned)

The original recovered independent `plugin-host/Cargo.lock` is the exact resolver
output of run **52127610868**, attempt 1, job **161186864309**, artifact
**17983467121**. Raw ZIP SHA-256
`5340a3d5125ea87829c7e08eccc0b93c6f5f84be26673c3d0026dc850b1013da`
(8453 bytes) and contained lock SHA-256
`00de777ee0837b254962f2c78199648a8751b467a4a98c9dd774e3d992281d2e`
(34023 bytes) are different. Source-lock receipt
`92d75e3d8af64990115e6a1ff8faadbfabcabbbb` / tree
`1fd2928175aff05b15a7c138b514cf0a7068a52d`.
The crate manifest matched the resolver source byte-for-byte. 138 lock
entries; Wasmtime 52.0.1 and no wasmtime-wasi linker package. The lock contains
a low-level target-specific `wasi` compatibility dependency; do not confuse
that with a linked WASI host runtime. Dependency review and hosted locked
normal-graph validation remain mandatory.

The current manifest/lock pair supersedes that original resolver lock. Actual
locked debug compilation of the exact current pair passed in run 52445288561,
job 162238150994, artifact 18113322220 (ZIP 18853 bytes, SHA-256
`7be395349871d45966bdd38e0082682822515cfd4d781c7d6ee3d73da41c76c4`).
Source e3ab7b1b5cc31ec090958b17daa1df40ff165ef7; current lock SHA-256
`886472b38c20f838acaadb669db6771c023e3a8f406770793677c63edf33081c`
(34080 bytes; still 138 entries). This is locked debug compilation, not a
new resolver receipt, release build, deployment or signature.

## Candidate mechanism

No installed worker, active app resource wiring, release workflow, signed
manifest loader or execution path is added. The optional candidate-only
resource mapping and byte validator described below do not alter current CI. The helper deliberately accepts only the
existing dedicated manual preview workflow and preview identity, exact actual
checkout SHA/tree matched to CI-provided expected values, native architecture,
no signing or Rust override, exact lock contents, and actual Rust 1.98.0 host.
Future authorized preview-only jobs may call after existing
`refactor-preview-config.mjs` prepares the isolated config and build metadata:

```sh
# Set GE_EXPECTED_SOURCE_SHA / GE_EXPECTED_SOURCE_TREE from the reviewed
# immutable preview checkout, then install exact Rust 1.98.0 native toolchain.
python3 -B plugin-host/ci/preview_worker_package.py stage
# No app build here. A separate app artifact inspector must complete first.
# GE_PREVIEW_INSTALLER is the exact inspected file in src-tauri/target.
python3 -B plugin-host/ci/preview_worker_package.py link-package
```

Each independent native worker job runs `cargo +1.98.0 tree --locked --target
<triple> --edges normal` and one `cargo +1.98.0 build --locked --release --target
<triple> --bin ge-plugin-host --jobs 2`, without running the built worker.
No lock regeneration. Linux x86_64/aarch64, macOS x86_64/aarch64 and Windows
x86_64/aarch64 use fixed explicit native target triples; only available
reviewed native runners may be selected. Never cross-name or cross-run a
worker; Mac universal app requires a new multi-architecture manifest design;
the current one-manifest resource mapping explicitly refuses universal Mac. The actual ELF64/PE32+/thin Mach-O64 architecture is checked, not
just its filename. Raw bytes and size are hashed before and after staging.

The private candidate output under runner temp contains:

- `candidate-resources/app-identity.json`: canonical app source/version,
  bundle/version/identifier, source SHA/tree, actual config byte SHA, app
  Cargo manifest/lock and frontend manifest/lock digests, native target and
  preview run identity. This is a *pre-package* immutable identity document.
- `candidate-resources/workers/ge-plugin-host-{os}-{arch}[.exe]`: exact
  standalone worker candidate; no PATH lookup. Do not launch; active bundling is not enabled.
- `candidate-resources/worker-manifest.json`: exactly the Rust verifier's
  deny-unknown-fields schema, binds the canonical app identity digest,
  worker/lock hash+size, ABI 1.0.0 and GEWASM1Q/R. No arbitrary relative path.
- `unsigned-stage-evidence.json` and `normal-runtime-tree.txt`: outer
  build evidence; no signature/trust/admission claim. A future consumer
  must authenticate the actual producer/source/toolchain/artifact.
- `unsigned-package-link.json`: optional post-package link to the exact
  independently inspected app installer bytes and inspector manifest SHA,
  same app identity and candidate worker bytes. This avoids circular
  self-hashing of a manifest embedded in the final package. It does **not**
  prove the worker was packaged. All inclusion/authentication/execution
  flags remain false.

Do not upload the entire temporary Cargo target or use its bytes as an
implicit trusted cache. If separately authorized, upload only the fixed
candidate resources and outer evidence; no stable signing credentials,
installer replacement, update publication or runtime activation.

## Candidate resource mapping and extracted-byte receipt

The inactive `preview_worker_resources.py plan` command writes a fresh
`preview-worker-resource-config-draft.json` only. It preserves the isolated
Preview identity, disabled updater and registrations, original LICENSE/NOTICE
resources, and adds exactly the three fixed candidate paths. In a separately
reviewed future workflow the exact draft must become the actual Preview
config **before** staging, so appConfigSha256 binds those exact config bytes.
No build is triggered by the planner. Current macOS universal packages are
refused; no host-architecture substitution is permitted.

The existing Preview inspector accepts an explicit
`GE_PREVIEW_WORKER_CANDIDATE=1` only for a separately prepared native
single-architecture candidate config. Linux uses the existing AppImage
extraction and exact Tauri product resource directory; Windows inspects the
already observed literal NSIS entry roster, extracts only four fixed entries,
and compares the candidate bytes while the fresh extraction remains owned.
Windows native read-only held file identity uses exact Win32 volume/file ID,
no reparse point or duplicate link, shared-read only and independent held
handle agreement; this new consumer is not yet executed on Windows.
The hypothetical thin macOS resource root is covered by synthetic layout
tests, but current universal Mac candidate inspection is explicitly disabled; the separate dedicated route uses exact thin DMGs.

A fresh `unsigned-preview-worker-inclusion-evidence.json` records only the
observed comparison of exact stage/installer metadata and the three fixed
extracted files. `packageBytesMatched=true` does not authenticate the
installer, signer, OS installed resource owner or static executable.
`packageInclusionVerified`, `deploymentAuthenticated`,
`executionAuthorized`, `receiptIssued` and other authority flags are
always false. No actual deployment receipt, release catalog, trust root,
signing key, OS owner issuer, stable update or production permission is created.
The dedicated isolated manual workflow `refactor-worker-preview-candidate.yml`
accepts only the exact experimental Worker branch and reviewed immutable
source/tree inputs plus an explicit candidate-only flag. Windows x86_64/ARM64
and macOS Intel/ARM64 each use native runners and one thin Worker plus one
isolated candidate installer build. The default Preview workflow is unchanged;
a candidate macOS thin DMG is inspected before detach, and the existing
universal Preview remains separate. Linux native GNU-host jobs now attempt exactly one standalone musl Worker
release build using the same Rust 1.98.0 host and matching musl std, fixed
absolute system compiler/linker recipe, locked Cargo graph, and strict
non-PIE/static flags. The unchanged existing app ELF parser is compiled into
a tiny inspector; it checks the exact held Worker fd at 4096/16384/65536 page
sizes before staging, on staged bytes, and in the extracted package.
Actual native compiler, linker, standard-library and candidate digests and
raw graph are recorded; any compiler/layout rejection blocks before the
app build, with no dynamic Worker fallback. The new native recipe has not
been executed yet, so actual Linux static release compatibility remains
unverified. No dynamic fallback, fake package,
stable updater, installer launch, real signing key or deployment authority.
Actual native candidate execution/packaging and signed owner-provisioned
deployment remain separate acceptance work.

## Required gates still closed

1. Actual package inspector must mount/extract authenticated final app
   installer and independently compare every fixed worker/app identity/
   manifest byte to staged evidence, exact architecture, installed resource
   owner/location; no arbitrary corpus or candidate root substitution.
2. Authenticated deployment trust root must bind exact signed deployment
   manifest, source, actual package, worker bytes, app version and ABI/lock.
   Platform Authenticode pinned publisher (Windows), actual designated
   requirement/Team ID and covered worker signature (macOS), Linux signed
   deployment chain plus actual installed worker identity. Ad-hoc/hash-only,
   updater archive signature or unsigned artifact receipt is not enough.
3. Atomically launch the exact authenticated executable object, not a
   path checked then launched, prevent swap or in-place mutation. Real
   OS sandbox, CPU/RSS/process limits, no inherited env/handles, pipes,
   timeouts/cancel/reap and stale-result publication gates are separate.
4. Only after those gates and scoped plugin consent/authority can runtime
   activate. The native worker-readiness and installed-provenance contracts
   stay fail-closed. This candidate mechanism changes no current app
   behavior or stable packaging.

Local `python3 -B plugin-host/ci/preview_worker_package.test.py` and
`python3 -B plugin-host/ci/preview_worker_resources.test.py` check
metadata/headers and exact real lock; synthetic header fixtures are not
valid executables. No native build, worker launch, signature, package
inclusion or OS confinement is demonstrated by these unit tests.
