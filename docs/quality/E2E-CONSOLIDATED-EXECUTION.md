# Consolidated pre-refactor execution (0.15.111 baseline)

This is a test-only execution plan, not a readiness verdict. No pilot or partial subcheck changes an existing admitted Case. The complete functional inventory remains 85 existing Cases; historical 288 cross-layer cells remain independently tracked. Unit/Contract and fixture-backed integration outcomes are not native E2E.

## Execution

1. Run the full local Vitest suite against the immutable production-equivalent source snapshot. Run all fixed-fixture Chromium integration suites with a common fixture build and fresh browser profiles. Local harness validation uses existing locked dependencies; no app build.
2. Validate exact synthetic fixture/guard/policy scripts locally, preserve first-run and isolated retry results, and record uncovered assertions. Native GUI cannot be established on the incompatible local Debian host.
3. Submit the consolidated compatible-platform native WebDriver matrix and signed core branches together. Linux uses the independently authenticated immutable instrumented artifact from prior producer run 52089505285; Windows and macOS require a single first producer because previous canonical jobs did not persist an independently reusable executable. Consumers perform zero app rebuilds. Exact producer artifact pins are retained for later cases-only changes; no silent rebuild fallback.
4. Use existing published signed 0.15.110/0.15.111 artifacts for delivery and representative signed core journeys. Do not run the native functional test build as the released product. Prior delivery/diagnostic evidence is checked independently; no need to reinstall solely to repeat the same already observed claim. Signed external-control capability gaps fail closed instead of guessing OCR.
5. Independently authenticate raw results and classify failed product behavior, failed infrastructure and complete case evidence. A user-visible case remains unverified until every required predicate and platform is genuinely tested. Preserve full functional, signed core, physical and performance gates before production refactoring.

## Frozen native matrix (current local candidate)

- Linux: 41 independent scenarios (Core, App lifecycle/profile/focus/window handoff, Repo scan/grid/library/default identity/restart/external targets, branch/sync/stash/history/Diff/Worktree, security preview, Tools task, and 13 private native Forge journeys).
- Windows: seven independent consumers on the once-built immutable WebView2 test app.
- macOS: six independent consumers on the once-built immutable WKWebView test app.
- Signed production branches: restricted external AX Git/Repo/Worktree/local Diff representative and capability probe, independent Windows/macOS external App capability, separate private Forge MR/Review core and Watch/My Work. Actual hosted capability and semantic controls must be observed; no native claim from the local guards.
- Previous actual signed delivery evidence: three authenticity, three upgrade/rollback/profile storage, one Windows install/normal exit/removal are historical *eligible candidates*, not automatically admitted; Linux and macOS clean-exit evidence is not complete.
- Daily/weekly canonical workflow must only enable verified immutable functional reuse and signed delivery/core routing after the dedicated pilot proof, retaining existing PR gates and schedule audit. Dedicated manual-only pilot branches themselves must never merge as the canonical workflow.

## Explicit incompleteness and non-substitution rules

The local scripts and current scenario roster are not evidence of 96/96 native cells. Coverage remains partial when: the exact role/account/clipboard race, real external provider or original external session, cross-window convergence, native Browser Extension host handoff, full Tools Research/Automation or real provider action cannot be exercised by a synthetic isolated test; actual in-app updater fail/cancel/wrong-signature or OS-owned Finder/Explorer/Tray gesture is unavailable; native platform-specific behavior differs from Linux; physical Trackpad/VoiceOver/NVDA/Orca requires approved physical hardware; paired representative performance workloads have not completed. Store those as explicit gaps, never synthetic success. Known product defects (MR viewport refresh and stale Worktree Editing status) must be tracked distinctly from harness failures.

The 54 native matrix lanes are parallel execution scenarios, not counts of fully admitted Cases. Report actual suite, individual assertion, policy/fixture, and independently accepted Case counts separately.
