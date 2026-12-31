# Host Research contribution

`ge.research` is the fixed, host-owned contribution for Brainstorm, Deep
research, follow-up turns and research-to-Plan synthesis. The existing
Research composer and store still own the user-visible state; they now use the
same typed adapter to prepare the original prompts, run a first or resumed
turn, distill a brief and cancel the exact current session.

The adapter reconstructs the existing Core agent payload from the selected
host run (provider/model/effort, exact checkout, session and native resume
identity). It always uses the prior `binPath: null`, `readOnly: true`,
`web: true` and `isolation: "worktree"` profile. Extra caller properties
cannot opt into a custom binary, write mode, MCP, steering, external approval,
image input or a new harness observation. The original repo/global
instruction read and fallback, Brainstorm/Deep prompt semantics, resume
behavior and Claude-only forked synthesis are preserved. Other existing
providers retain the raw report fallback for Plan rather than append a
distill turn to their conversation.

The store retains its transcript, native session identity, concurrent run
state, persistence/rehydration, cancellation/restart and existing navigation
and notification decisions. Explicit user Save report remains a Core action
through the fixed native `research_save_report` path; it is never invoked by
the research adapter, never auto-commits, and retains prior-turn assembly.
Plan handoff likewise remains host-owned. No new provider process, network
destination, OS permission, guest runtime or third-party shell API is added.

The read-only fields express the existing native harness request profile,
not a new proof of a native sandbox. Real CLI enforcement and external
provider/guest approval remain separate validation. The new tests mount the
actual composer and result view, stream exact synthetic native events through
the existing Core agent session channel, exercise first/follow-up turn,
explicit Save, exact Stop/Restart/error and detached Claude synthesis without
changing the visible transcript; prior composer defaults remain tested.
These are local component/contract tests, not real CLI/provider or packaged
desktop verification.
