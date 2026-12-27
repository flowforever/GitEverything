# Explicit immutable signed production package reuse (future pilot route)

This optional route is not enabled by the current running signed-package
pilot. It must not replace or change master, PR #351, or formal admission.

The already completed producers in run 52100149088 attempt 1, exact source
65e824068998a0c4ade0506ddbd786241e090520/tree
26b35425cf22c51585f0449e1569716400f05898, are fixed by actual GitHub API job and
artifact identifiers, uploaded ZIP digest and size, per-platform. The old
overall run failed some UI scenarios; only the independently successful
immutable package producer jobs may be used. No passed or failed old UI Case
result is imported or promoted.

For a future separately authorized exact branch-only manual pilot, change
consumer authentication command from download to download-prior and keep
fresh isolated consumer output dirs. The new route no longer needs to wait
for new same-run package producers; remove their needs and job definitions
only from the dedicated signed-package pilot branch, never from any canonical
workflow. Keep exact manual scope job, current source/run identity and all
actual external consumer case execution. Missing/expired producer bytes,
wrong metadata/job upload log, source/manifest/payload/key mismatch, or
signature verification failure causes the consumer to fail closed. A fresh
producer is a separate explicit route, not an automatic fallback.

Every consumer authenticates exact prior run/source/tree and successful job,
API artifact list/detail, actual producer upload job log and raw ZIP digest.
The prior 12-file inventory and member sizes/hashes remain exact, and prior
producer source and cryptographic proof files are preserved byte-identically
under producer-* names. Only neutral release download metadata and pinned
published package payloads transfer. The consumer measures its current
source identity and independently verifies both payload and trusted-comment
signatures again. The current signature proof is generated anew with the
actual current run/attempt/source/tree. Provenance identifies current and
prior producer scopes separately, includes both original source and
signature proof hashes, and insists caseResultsReused=false.

The actual Windows prior raw ZIP (artifact 17971993640, SHA256
b8f6f39979b09aacf7b6712339407bc8b27752ab1bdc99f6c82e50e8f80f8af1) was
independently read locally: all twelve members, original manifest, release
source and pinned metadata verified, and both real Windows 0.15.110/.111
payload + trusted-comment cryptographic signatures verified offline. No
application execution or current hosted proof is claimed. Linux/macOS
producer artifact metadata are pinned; fresh hosted consumers must perform
their own full verification, not infer it from Windows. Prior artifacts
expire according to GitHub retention; route fails rather than silently use
something else.
