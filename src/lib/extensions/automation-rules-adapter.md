# Host-owned automation rules contribution

`ge.automation-rules` owns the fixed Core lifecycle × Review action catalog
and rule-data eligibility shared by the existing Settings and repository
override editor, runner, sync and history. It does not register guest actions,
schedule work, call tools, change provider settings, or grant execution.
The existing Core v2 persisted schema, global/repo inheritance, exact
worktree-stable identity and legacy path fallback, manual confirmation,
draft save/discard, runtime/background gating, result history and delivery are
unchanged. Existing commit / PR-open / PR-sync action ids and labels retain
their exact order; general and security Review modes remain the only actions.
The preview branch evaluator uses the same predicate as the Core runner:
exclude wins, trim globs, an empty include means any branch, commit uses
its branch, PR uses source/target/either. An unknown, inherited, disabled or
malformed rule cannot introduce a runnable action. The registry only accepts
known local draft cell patches (enable/branch conditions); no arbitrary
callback, executable, prompt, provider, or user data access is exposed by the
contribution. The Core runner still owns actual verified revision, account,
consent, deduplication, cancellation and persistence decisions.

This is a built-in internal contribution, not a third-party scheduler or an
executable plugin API. The user-facing layout remains the existing Lifecycle
grid and its branch test, global Save/Discard and repo overrides.
