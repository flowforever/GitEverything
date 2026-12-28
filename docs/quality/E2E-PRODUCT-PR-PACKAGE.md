# Product PR package validation (unpublished fixtures)

The immutable 0.15.110/0.15.111 package regression is evidence about the
reviewed release baseline. It may run only when the exact current product
is equivalent under the existing source identity policy. A product delta
must never reuse those results as current product package proof.

For an ordinary same-repository master PR with a non-equivalent product
source, each of the three existing package jobs independently:

1. Attests the actual hosted merge commit/tree, exact two Git parents from
   the verified PR event, repository ID, run/attempt, job and clean tracked
   tree. Forks, non-PR events, self-hosted runners, unknown source or missing
   baseline objects fail closed. Both routes independently require the original
   reviewed baseline SHA/tree, actual checkout SHA/tree and exact stable
   public key/pin blob digests. A changed catalog or unreviewed rebaseline
   fails closed. Runner paths are exact canonical direct children; a
   legitimate parent alias is accepted but child symlinks are not. No
   secrets or write permissions are added.
2. Builds one disposable installer using the existing stable-shaped
   product configuration, name, production feature flag and identity.
   Candidate version 0.15.112 is a test-only version with an ephemeral key
   and loopback-only feed. The private key is created inside the job and
   removed after signing; it is never an artifact or repository secret.
   The previous released package is exactly 0.15.111, verified against
   the immutable reviewed pins, BUILD and detached version-bound signature.
   The new detached signature is verified using the generated public key.
3. Retains an exact unpublished candidate artifact: installer, detached
   signature, public key, config, source receipt and pair manifest (7 days).
   The same job executes the verified bytes, not another build. A failed
   consumer does not authorize arbitrary artifact replay; future cross-run
   reuse needs an independent exact producer/artifact verifier.
4. Runs the existing native package fixture for the actual old package,
   candidate in-place package upgrade, and old rollback launch. Linux uses
   a fresh offline container; Windows uses the real NSIS install and shell
   verb with the isolated hosted profile; macOS mounts/copies the actual
   universal DMG and verifies the native bundle. Existing isolated profile,
   process ownership, visible window, retention and performance guards
   still apply. Candidate mode cannot fall back to the old pair. Linux
   verifies exact version-bound signature/config and actual binary launch,
   but does not independently read the app About/runtime version. This
   limit is explicit in the candidate report.

Result layer is `packaged-pr-candidate`, never canonical or historical
`packaged` admission. It explicitly records `releaseVerified=false`,
`stableUpdaterContinuity=false`, and `caseAdmitted=false`. The real
stable updater must reject the disposable key and is not exercised as a
live update here. The stable signing/publishing workflow remains unchanged
and separately requires exact source and stable-key verified bytes.
Scheduled/manual canonical proof still refuses non-equivalent sources
until the reviewed stable baseline advances; this change does not mark a
new release as equivalent. The historical exemption modules and pinned
hashes remain exactly as reviewed; their unit test now checks the actual
immutable #354 merged source, and changed current workflow bytes fail the
old exemption.

Local tests validate routing, exact receipt structure, reviewed stable
pins, wrong scope/identity, key/config isolation and changed archive bytes.
Actual platform build, signing, install/rollback and native UI results
require the real hosted jobs; no local protocol result is a package pass.

## One-time Windows line-ending repair

For the exact #355 portability-only follow-up, an independently authenticated
prior successful Linux/macOS candidate can be staged without recompilation.
The prior run, attempt, job, merge SHA/tree, artifact ID/size/digest and exact
upload log must all match the reviewed pins. The entire Git tree outside the
exact CRLF/reuse-plumbing roster must be byte-identical, including packages,
lockfiles, product/config and build shell. The archive is closed-roster, CRC
and SHA checked, and both old and candidate version signatures are verified
again. The same existing actual isolated consumer reruns on the current source;
reports retain both original producer and current independent runtime identity,
never relabel prior checks or re-upload the old binary as a new build. Windows
previously had no prior candidate (the source guard failed before build).
Its one actual successful initial build and native consumer are now separately
pinned to run 52208398567, never the older Linux/macOS producer. The next exact
reviewed evidence-only base may re-use all three sealed artifacts after
independent producer, immutable source, upload log, archive and detached
signature checks. No old consumer evidence is relabeled; all three actual
old/candidate/rollback consumers rerun. Other PRs use the normal fresh
candidate route. An unavailable or bad selected artifact fails closed.

For the exact same #355 product source and reviewed evidence-only base re-pin,
the prior successful three-platform actual native regression run 52208398567
is also independently authenticated before redundant native compilation can
be omitted. Every original job, native recipe section, artifact ID/size/SHA,
upload log, source identity and exact 19 named native partial checks per
platform must match, including the split macOS fresh/seeded instrumented
reports. No executable was retained by those original native jobs, so this
is explicit prior regression evidence, not a new WebDriver run or fresh
native/canonical credit. New Contract/Renderer and all three actual isolated
package consumers continue. A missing/failed guard does not suppress normal
native jobs, and other PRs/scheduled/manual runs keep the canonical gate.

The reviewed final #359 semantic test-only delta is restricted to its exact
48 Git paths and post-blob pins against its independently approved immutable
squash parent. Local diagnostics of actual #355 production Vite renderer on
#358, with and without the final branch-scoped correction, used identical
locked dependencies and stable environment in the same worktree location:
all 94 output file paths and bytes matched (manifest SHA256
`7f3db68c0bee1361d111b6c72c97ddc0eef73816fc7b7b47cc7eeeba21531ea5`,
raw proof archive SHA256
`defe225a673514ab396d6cb9ffeafea5b79a7b49e8f19a32549cf86b920da9f7`).
This is an exact bounded renderer comparison, not a native/package or
cross-platform reproducibility claim. The immutable full tree fingerprint
outside the literal reviewed test roster, all exact original producer and
signature prerequisites, prior actual native regression proof, and all new
package consumers remain required. No arbitrary test path is exempted.
