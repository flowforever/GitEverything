# Bitbucket repository PR discussion count receipts

Bitbucket Cloud has no verified cheap thread-count summary. The Detail's normalized published inline roots (not general comments, replies, deleted or pending roots) are the only count source. List counts remain Unknown unless the list carries both the account generation and the raw provider work revision. No comment_count inference is made.

The optional Detail read qualification:

- Resolves the exact local repository root and uncached Bitbucket Cloud origin, verifies the PR destination, URL and number against the authenticated API, and captures the provider's raw updated_on and /user UUID.
- Collects all bounded comment pages from the exact API collection without redirects, duplicate comment IDs or foreign next links; applies the same normalized thread grouping as Detail. Incomplete or ambiguous data does not produce a receipt. If qualification is unavailable, the ordinary Detail remains usable.
- Re-proves the account UUID, credential generation, same credentials, raw updated_on and fresh origin afterwards, without waiting for this trailing proof before showing Detail. A changed identity/revision is not a hit.
- Keeps only integer count, URL, raw revision, UUID, generation and monotonic timing in a bounded process-memory table (256 entries, 30 seconds). A new read retires the old receipt; all comment/review writes and token mutations retire receipts before and after the attempt. A failed or overlapping read cannot revive an older receipt.

The native batch lookup accepts a previously proved account UUID and generation and exact provider row URL + raw updated_on (not the millisecond sort stamp), at most 200 rows. It verifies the current account once for the batch, with no per-row network or comment reads. No raw comment content is returned or retained. Missing, expired, incomplete, different account/revision or mutated rows return no integer.

## List receipt source and invalidation

Displayed Bitbucket repository PR list rows carry an optional typed source only after their exact authenticated source page and stable UUID/generation are proven before and after the read. The source includes the unrounded raw updated_on separately from the existing display/sort timestamp. Repo PR list pages explicitly opt in; other list consumers (including the legacy My Work whole-column route) do not add qualification calls. If strict comment pagination cannot prove completion, ordinary Detail falls back to its existing read path but does not publish a receipt. A bounded 120-second list-source interest is required before an opened Detail pays the optional count qualification cost. A newer raw row revision retires the old receipt; slow older list responses cannot roll the active receipt source back.

The native event transports only generation, receipt revision and busy state. Same-window Bitbucket account changes synchronously retire badge data before requesting replacement, and the native event channel invalidates other windows' receipt queries before/after account or discussion writes. UI reads the current native state only after subscribing, discards older events/results, uses exact source scope in the query key, suppresses busy/error/placeholder data, and expires each integer using its bounded remaining lifetime (including the read duration). No badge reads comment bodies, and no list request fetches per-row comments.

An external provider change is only observed on refetch; the short receipt TTL is a bounded cache policy, not a proof that the provider timestamp changes on every possible discussion change. Actual native cross-window event ordering, provider payloads and Rust execution still require hosted verification before release. Synthetic renderer tests verify state/receipt gating and zero versus Unknown, not provider E2E or historic admission.
