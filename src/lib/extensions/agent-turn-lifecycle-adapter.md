# Existing native agent turn presentation contribution

`ge.agent-turn-lifecycle` is the fixed host-owned presentation contribution
used by ordinary Worktree Session and MR Chat. The actual existing Core
stores invoke it only after their own turn/session callback ownership
checks. It is not an external event parser or executable contribution.

- Shared delta, status and tool presentation preserves existing stream order.
- Worktree Session still folds whole-message native output only when no text
  was streamed, never turns an error reason into assistant narration, retains
  partial output according to its former policy, and waits for the existing
  Core Git checkpoint before successful completion.
- MR Chat retains authoritative successful final text and immediate terminal
  presentation, its former partial-text policy and error presentation.
  Neither path invents tokens/cost from missing values.
- Native session identity capture, stale-turn ownership, retry/restore,
  approvals, steering, transport, cancellation, writes, and persistence
  remain in their existing Core owners. Identity/control events are not
  projected into transcript patches. No plugin manifest, arbitrary provider
  event, host command or runtime permission enters this contribution.

The existing Codex, Claude and opencode callbacks are covered by actual
Session store tests using a synthetic native callback with exact selected
checkout/session, streamed and whole-message output, checkpoint completion,
error, and late cancelled-turn isolation; existing MR Chat user entry tests
exercise the same contribution. Those tests do not run a real provider or
assert permission to execute an external Harness. The external SDK/peer
fixtures are separate and cannot reach this host route as authority.
