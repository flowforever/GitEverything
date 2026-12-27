# Test strategy: functional automation and signed production acceptance

The frozen existing product is GitEverything 0.15.111 (release 12e765ef63790bd41900bcd0164e088ae2a8b520).
The 85 feature Cases and 288 historical required coverage cells are a cross-layer inventory, not an E2E pass rate. Preserve existing required assertions and admitted evidence; do not mechanically duplicate assertions across layers.

## Layer boundaries

- UT: deterministic business rules, pure transformations, individual components and isolated interfaces. Prefer stable input/output behavior over private class layout or call order.
- IT: real interacting production Renderer components with fixed data or mocked external dependencies; contract tests crossing component boundaries; isolated fixture protocol and real Git integration. Renderer fixture tests do not prove native shell, packaged application, OS permissions or real external services.
- Native WebDriver functional E2E: actual application process, real user entry point and desktop UI actions, real backend and independent state observation in isolated fixtures. No mock IPC replacing the required backend, no direct DOM state injection, and no old pass counted as a fresh run.
- Signed production E2E: actual released immutable packages, critical user journeys only. No app rebuild or embedded test bridge, no broad OCR fallback that substitutes for semantic evidence.
- Physical and performance: distinct real-hardware and measured acceptance. Hosted simulated devices are not physical.

Report each layer separately; preserve historical identifiers `contract`, `renderer-e2e`, `native`, `packaged`, `physical`, and `performance` for evidence compatibility. A test process passing, a candidate mapping, a script existing and an independently admitted complete Case are different states.

## Immutable functional build reuse

Build instrumented apps once per product source/build fingerprint and platform/architecture/ABI. Record exact original producer job and artifact, commit/tree and product equivalence, build inputs and overlay, toolchain and generated frontend dist byte manifest, binary and driver SHA256. Reuse only authenticated immutable matching artifact with independent original provenance. A historical artifact lacking a dist attestation can be identified as that exact prior artifact; it cannot prove newly rebuilt frontend byte equality. Cases-only modifications must not trigger another app build. Fail closed on mismatch, expiration or unknown input; genuinely changed product/build inputs require a fresh artifact. New tests always execute with fresh isolated profiles, current test source, real results, and current evidence.

Prepare independent cases in parallel by feature area. Complete scripts and local executable checks before a consolidated hosted matrix submission. Run all independent jobs together; retry only actual failures after repair. A local Linux workstation does not prove Windows/macOS, and missing drivers, permissions or hardware must be recorded explicitly. Build test fixture assets as necessary, not another product package.

## Production package core

Signed package authenticity, platform-specific install/launch/remove, upgrade/rollback/private profile, repository open/restart, Git index/commit, local isolated sync, worktree selection, MR Review/Diff and local synthetic Agent session form the separate fixed nine-by-three core inventory `test/e2e/catalog/signed-core.json`. This does not replace the full functional coverage matrix. Only independent, authenticated raw evidence with exact scope and release identity can admit a core cell.

Use isolated local/synthetic repositories and identities; never real account credentials or unapproved provider writes. Updater signature verification is distinct from OS trust and in-app update installation. AppImage extraction is not FUSE install; macOS bundle copy is not Gatekeeper validation. Hosted smoke is not physical. Missing user-path or semantic evidence remains unverified; non-admission pilot outcomes are never silently admitted.

## Refactor safety

Keep PR gates and required historical functional evidence. Separate signed release checks from instrumented diagnostics, and enable cross-run functional reuse only after actual proof. Reconcile this policy with the consolidated workflow before any merge. Keep daily/weekly GitHub Actions audit honest: no guessed successful cron execution. Refactor gate requires complete stable old-product functional coverage, independently verified signed core and existing performance/physical acceptance. The independent worktree may prepare test-only and interface prototypes before this gate; production migration and release must not begin until the gate has actually passed.
