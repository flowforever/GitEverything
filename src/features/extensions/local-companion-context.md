# Preview local companion context

The preview Extensions Settings exposes **Prepare local context**, **Refresh** and
**Revoke local context**. The stable Settings renderer does not mount this panel.
The three native commands take no caller account, checkout, revision, path, grant,
endpoint, process, or provider data. Only the actual visible preview main window
on its packaged application origin may use them; preparation also requires
initial focus. A native folder picker and a separate native confirmation show
the exact local account, checkout, Git common and Worktree Git directories and
immutable HEAD commit. Cancel, expiration or a stale native window denies
preparation.

The host retains filesystem identities and verifies the exact Git top-level,
common directory, Worktree Git directory, object format, HEAD and commit bytes
through the existing bounded credential-free cached Git read primitive. Git
identity proofs are sampled before and after reads, not an atomic filesystem
snapshot or a sandbox. The local OS process principal is checked independently
of renderer state (Unix real/effective UID/GID, Windows current process token
user/logon SID/session). This is **not** a Forge or provider login/account.
The host owns opaque repository, Worktree, window and session-generation
identities; explicit revocation, expiry, changed HEAD/path/principal on
revalidation or window destruction invalidates the context. No persistence.
The frontend receives only advisory prepared/expiry fields and three explicit
false authority fields, never the native handles, account IDs or paths.

A prepared context has **no connection or data authority**. It cannot create
an external adapter, sign a profile, connect to an endpoint, acquire a
provider account, launch a process, or change existing Codex/Claude routes.
Promotion would require independently verified provider/account identity,
trusted signed package/profile binding, exact native executable selection,
fresh native approval and actual authenticated local peer admission. Until
then the existing production consent constructors remain uninhabited.

Each real native status verification now owns the exact prepared generation's
private retirement latch and retained checkout reference. Checkout/account/HEAD
proof runs outside the host lock, then publication rechecks the same window,
session, generation, context and object identities under the lock. Revocation,
expiry and window teardown immediately retire outstanding observations. A stale
result cannot report or revoke a successor. The latch does not cancel a
provider, contact Pi, or certify the terminal state of a run.
