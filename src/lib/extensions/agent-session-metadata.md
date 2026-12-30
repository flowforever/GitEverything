# Built-in Agent Session metadata

The fixed internal `ge.agent-session-metadata` contribution is now used by
the existing status presentation in `features/sessions/status.tsx`. The
sidebar (including ensemble aggregation) and session canvas consume the same
legacy labels and priority, independent of the recorded built-in CLI
(Codex, OpenCode, Claude or Copilot). Only a provider enum and four booleans
are accepted from the already-loaded trusted UI record. The projection has
no prompt, narration, file, raw error, model, branch, native resume ID,
provider account or session identifier. It is presentation only: Working
means that Core's existing UI record says running, not a newly verified
provider process or run. No existing UI state, resume, cancellation, IPC,
native execution or permission behavior is changed.

Third-party session context remains explicitly unavailable. In particular:

- `src-tauri/src/sessions.rs::Header` is supplied by the existing renderer
  create route. Its persisted records include paths and CLI IDs, not an
  independently verified provider account, checkout identity, source
  generation, or plugin grant. `transcript_load_all` folds the app's private
  transcripts for the trusted UI; it is not an extension-safe metadata API.
- `features/sessions/store.ts::AgentSession` has the UI session ID and optional
  native resume ID. Reusing them as a plugin ID/authority would conflate
  app-local storage, external provider identity and live transport.
- Existing `agent-harness-native-route.ts` is passive observation of an
  explicitly selected existing native call; it does not make arbitrary
  persisted sessions readable, does not establish provider account proof,
  and currently supports the Codex/Claude observation route. The built-in
  OpenCode resume behavior remains on its existing native path.
- `features/extensions/dynamic-view-session.ts` and the existing Worktree
  status projection have their own bounded view contract. They do not
  establish a session-context grant. Do not send a whole AgentSession to a
  guest or broaden those view contracts as a shortcut.

A future native adapter must independently retain and revalidate the exact
account/connection provenance, canonical checkout identity, installed
plugin/source digest and consent epoch, session identity, generation and
expiry before any new context is exposed. A host-owned grant must revoke
on replacement, account/checkout change, expiry or generation change.
Explicitly approved normalized metadata would then be distinct from both
transcript content and attachment/send/run authority. No such bridge is
introduced here; no real agent or provider execution is tested.
