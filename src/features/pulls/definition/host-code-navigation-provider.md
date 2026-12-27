# Host TypeScript / JavaScript code-navigation contributor

`ge.code-navigation.typescript` is a fixed internal host provider for the
existing `diff.goToDefinition`, `diff.findReferences` and
`diff.peekSymbols` contribution surfaces. The existing worker entry now
dispatches those named operations through the built-in adapter rather than
independently interpreting untyped messages.

The main thread imports only the small protocol (not the TypeScript engine).
Each worker request carries a provider ID, exact operation and unique per-main-
thread request ID; each accepted response must match that identity and the
expected result shape. Unknown providers, unsupported languages, mismatched
operations, malformed messages or stale replies have no landing authority.
Peek's symbol scan also cancels its callbacks when its effect is removed.

The existing Core Review navigation hook remains the authority for read-only
old/new/local snapshot identity, pinned source resolution, incremental
file/character/round budgets, timeout, cancellation, external source chooser,
repo/interaction scope and the actual preview or landing. The existing
keyboard, modifier-hover, context menu, drawer, Quick Open, focus and visual
surfaces remain in place; their language eligibility is the same TS/JS regex.
Discovery does not load code or run a worker. Existing provider results are
still bounded/filtered by Core before rendering.

No new filesystem, network, shell, Git or provider execution is introduced.
This worker accepts only supplied snapshot text through the closed host
protocol, not instructions, manifest callbacks or an external executable.
It does not grant a third-party LSP/plugin API, source access or process
permission. External runtime activation and public extension points require
their separately validated host broker and isolation contracts.

Tests exercise the actual built-in engines directly and through the protocol
for definition/reference/symbol parity, unknown/mismatched requests and replies,
and real production navigation components (with a synthetic worker bridge and
snapshot transport). Pending disabled or stale/mismatched replies cannot land a
preview or discard the existing review draft. No physical/native package or
external LSP execution is claimed.
