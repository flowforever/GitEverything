# Host-mediated immutable invocation boundary

The native-only request entry now observes the exact executable registry snapshot,
validates the bounded host input and lifetime, builds an affine intent, and enters
the same grant/worker gating transaction as its integration fixtures. An intent
binds full installed identity (source lock, package and Component digests, app
versions), registry instance/epoch/incarnation, current host context, copied input
and a fresh session. It is not an IPC command or a permission.

The transaction requires separate single-use native consent and an enforced worker
receipt. Consent binds the exact intent, including hash of input and monotonic
expiry. Worker receipt owns the existing independent deployment and executable
pins. The existing Core activation transaction mints its operation and private
pipe IDs and checks the exact registry under lock. It retains cancellation and
terminal receipt checks, including rejecting foreign/late results. The test
authority is only a synthetic receipt and cannot spawn a child. Production
currently has neither authority issuer, and the native request entry denies on
every OS even if a synthetic snapshot is installed under tests.

No arbitrary executable, shell, argv, guest filesystem, network, or host API is
accepted. No declarative fallback, persisted install, generic worker callback,
or result publication is introduced. A successful standalone OCI or Rust guest
reference cannot mint a native receipt. The Linux reference is not a desktop
sandbox. Windows and macOS have no installed-worker containment proof.

The next production integration must provide (1) persistent immutable executable
install and native target resolver, (2) native explicit scoped consent, (3) trusted
bundled signed worker identity plus atomic process/image/pipe binding, (4) actual
platform-private process isolation, hard memory/CPU/wall bounds, cancellation and
verified child/tree reaping, and (5) typed output parsing and current-context
publication under host authority. Do not accept a boolean assertion or caller-
supplied path for any of these. Until implemented, there is deliberately no
production invocation handle or installed execution success. Existing v1 and
Harness paths are unchanged.
