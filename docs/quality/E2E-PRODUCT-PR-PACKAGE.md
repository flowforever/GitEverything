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
has no prior candidate (the source guard failed before build), so it builds
once. Other PRs use the normal fresh candidate route. An unavailable or bad
selected artifact fails closed.
