# Separate sealed ARM coexistence consumer — private candidate

This is a no-product-build consumer only. It uses the exact published Stable
0.15.111 and independently authenticated V3/V4 build artifacts. It does not
change their code, signatures or configuration, or run their producers. It
does not imply user install permission, Apple notarization or a stable release.

## Exact sealed inputs

- Stable: release 498429882, fork-v0.15.111, exact source
  12e765ef63790bd41900bcd0164e088ae2a8b520. Published universal DMG asset
  946541969, 54,890,104 bytes, SHA-256
  5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83.
  Published signature asset 946542043, 452 bytes, SHA-256
  0f3714a9b6b5871f3930148d3800e79395333f583cdd61c6b400c35e6f6d026c.
  BUILD.json and release manifest independently pinned. This consumer matches
  already authenticated released bytes and local app signature integrity; it
  does not claim new independent cryptographic updater signature validation.
- V3 3.44.1: run 52237470393/job 161539242656/artifact 18028591846,
  ZIP SHA d3092480cf64091826dc76a39ce0b3b31013c0eb623ebe7ad65e5a530825a3ac,
  inner DMG SHA a03bfec05add2756d45809c23fd84bb35d702fa78e1401f6be764278f7f2220b.
- V4 4.0.1: run 52299194799/job 161741545284/artifact 18054604407,
  ZIP SHA 7df293a48dd07912654c08e4b5dd191f9163551201b04ab9a8834e01b96ab130,
  inner DMG SHA 70aa90524655d24041517b2b81ccaedebc6f7057581968df825db1800febbe7d,
  mounted executable SHA 3606292238f6e5242776ed4badde1459a36350ca7515b51fe0f0a04f52e82cde.
  Exact packaging source 945adf7ab98f0b07e299e3edfe681365901200b6 /
  ec1cc98b3cfce0d6480cf0eec9f6229a5af6bf94.
- V4 four inert sample ZIPs: artifact 18053994897, outer SHA
  3a921d8a5911d70705d5379b235a4360783ac94999e395b4895fb28713898758,
  inner archive SHA b9525f6513e77169213abf7a993e621c192c04081b736ea2a30082dc9b110468.
  All four manifests verified; actual sample lifecycle uses representative
  structured-dashboard only.

## Consumer run and capability limits

Separate exact reviewed source tree on branch
`test/refactor-preview-v4-arm-coexistence`, manual dispatch existing
`push-preview.yml`, with exact `coexist_expected_source` and
`coexist_expected_tree`, `refactor_samples_only=false`. Legacy and V4
producer jobs cannot run on this branch. The new job is actual macos-26
ARM64 only, one planned attempt, no app/Cargo/pnpm product build. The only
compiled helper is an external owner-bound Swift AX/window observer on
the real native host. Current Linux workspace cannot compile or execute
AppKit/Accessibility frameworks. Local pure guard tests do not validate
Swift or app interaction runtime. Review before any public publication or
dispatch.

The actual hosted runner must have a fresh disposable non-root account,
no existing app profiles, no real provider login or repo, genuine ARM
hardware and native ARM app processes, existing authorized accessibility, screen capture and targeted event posting. Never request or alter TCC/Gatekeeper, remove quarantine,
sign a package, launch a binary directly to bypass policy, or ask a real
user for machine credentials. Use ordinary LaunchServices `open -n -a`
against exact copied app. If macOS refuses an ad-hoc preview, fail with
actual observed OS/error state; no fallback. The helper checks
AXIsProcessTrusted, CGPreflightScreenCaptureAccess and CGPreflightPostEventAccess without prompting
before launching any app. AX controls and native sheet input must be exact
and uniquely exposed; if WebKit does not expose the required element, stop
with partial evidence, never click guessed coordinates or inject scripts.

Download artifacts in a separate read-only token step; bearer header is
provided only as stdin to an exact GitHub REST request. The explicitly
validated signed redirect receives no authorization or token environment;
no automatic redirects or ambient curl configuration. Public release asset
requests are token-free. No token passed to launch. Verify exact API source/run/job/artifact identity and raw hashes
plus inner bytes; mount readonly, inspect local code signature and real
bundle identifier/executable/version/architecture, copy to the private
fixture root using ditto, reverify copied exact binary. No user repo,
account or provider action. Fresh synthetic profile folders only; no old
data or plugin registry copied. A process or profile already present is a
blocker, not an invitation to delete it.

## Actual test and evidence

1. Stable and V3 copied and launched before V4. Observe actual native ARM
   window/PID/bundle/executable and unique profile sentinel/settings state
   for each. Capture scoped known shared registration hashes after those
   launches. Actual normal-launch requirement is independent of mounted
   package signature integrity.
2. Copy and launch V4 separately. Observe three distinct on-screen native
   ARM windows/owned processes, exact three mounted bundle identities. Verify
   Stable/V3 unchanged synthetic settings, sentinel and shared registration
   hashes. No prior profile or legacy registration changes.
3. V4 only: actual Cmd+, Settings, Extensions, enabled Developer mode,
   native Install from folder sheet selects exact immutable structured
   dashboard sample. Actual preview, Install disabled, Enable, Disable.
   Verify exact persisted native registry identity using independently
   recomputed product length-framed SHA-256 and source sample manifest/docs, disabled before enable, enabled only for 4.0.1, same
   digest after disable. No worker, provider, raw commands or IPC injection.
   Verify old Stable/V3 registry byte state unchanged. Other three samples
   are already verified as data archives, not claimed installed in this run.
4. V4 actual graceful quit/relaunch, same settings sentinel and disabled
   exact sample persisted. Old versions remain running. Gracefully quit
   only exact owned V4, remove only its copied canonical temporary app.
   Stable/V3 still owned visible and individually graceful quit/relaunch;
   settings/profile/registry/shared registration invariant preserved.
   No positive receipt until all owned graceful quits finish; an incomplete
   cleanup is an explicit failure. No profile deletion; disposable hosted teardown. Never signal arbitrary
   PIDs or mutate a real existing Applications directory.
5. Archive exact sealed-input observation, preauthorization log, process/
   profile/registration and sample state receipt with actual screenshots.
   The scoped host-registration list does not prove every OS internal
   registry entry, and the test does not certify notarization, actual
   external-provider integration or physical customer devices. A partial
   failure artifact is named UNVERIFIED. If ARM runner unavailable or
   cancelled before steps, zero native claim. No repeated runner dispatch
   or new app build without independent review of an actual blocker.
