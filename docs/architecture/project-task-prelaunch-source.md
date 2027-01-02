# Last native task source recheck

The one-use consume validates source, manager evidence and toolchain before
producing closed ReadyLaunch. A separate freshness check retains the exact
checkout, selected manifest digest/script/manager evidence and held cwd in
ReadyLaunch. It re-scans bounded native manifests, resolves the exact task
again, verifies redirect config absence and current lease/identity. POSIX
calls it after private environment construction immediately before direct
Node spawn; Windows calls it after suspended job/image/tool verification
and immediately before ResumeThread. A stale source, new redirect config,
changed checkout, cancellation or incomplete scan denies launch. Windows
suspended child guard terminates before any task code runs on failure.

This addresses ordinary source edits during launch setup, not an atomic
filesystem transaction or malicious same-user race proof. Running task code
still has ordinary user-level permissions. Actual Rust native regression
fixture for consumed-plan source change authored, not compiled here.
