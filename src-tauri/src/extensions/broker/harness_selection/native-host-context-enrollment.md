# Native host context and developer key review

Preview setup tracks the actual native main-window lifecycle. Each Destroyed
callback captures its own window generation; stale/foreign generation cannot
retire a successor. A native session must also bind the exact retained selected
image, account, instance, session, connection, repository/worktree/revision
and generation. A host session owner still needs an authoritative native
account/checkout/session resolver. Current application agent lifecycle uses
renderer-supplied legacy session IDs; these are not authority. Native session
seed is uninhabited in production until that resolver exists. No command or
automatic process launch is registered.

Developer trust is not release catalog trust: the candidate two independent
public keys and both exact signed artifacts are captured in memory before the
native dialog. The dialog displays independently comparable key fingerprints,
publisher and provider labels, exact raw artifact and executable digests, epochs,
package, release and capabilities. The existing real registry transaction
requires Developer Mode, exact immutable installed snapshot, protocol,
capabilities, and both established registry epochs. Reserved curated identity
cannot be overridden. The native host current window generation is required.
A key review is one-use, expires in at most two minutes, is revoked on explicit
denial/revoke, registry change or stale owning window, and is revalidated under
the ordinary -> descriptor -> epochs -> slot lock order. No persisted trust or
key material. New key rotation requires a new explicit review. The result type
is developer metadata only, not a release catalog, consent, transport authority,
or plugin execution grant. A real user-started companion still needs separately
verified per-message OS identity and fresh consent bound to a native session,
plus the release-owned curated trust roots or the reviewed developer-only route.
The native dialog seam is not exposed as a product route.

Tests exercise immutable synthetic artifacts and retained selection, exact
window/session generation and revocation, foreign owner, expiry, real registry
epoch revocation, absent epochs and independent key roles. Tests are not actual
native UI dialog acceptance, real companion provider, or signed release proof.
