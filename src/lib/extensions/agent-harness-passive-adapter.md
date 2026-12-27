# Passive provider adapter projection — offline contract

This module is a reusable **projection**, not discovery of a real installed
provider. `passiveProviderAvailability` returns zero usable capabilities for
OpenCode, Pi and Python. The named signal list is a synthetic fixture contract,
not a detected version or raw upstream wire decoder. No transport, provider
command, URL request, process launch, credential, native invocation, plugin
activation, user UI or permission grant is added.

The future trusted host must resolve and verify an exact installed provider
version, independently bind the selected account/server or owned process,
stable checkout, session, run and generation, and enforce explicit user data
consent before normalizing a raw observation. Its IPC/worker identity must
not originate from the adapter's self-asserted fields. The normalized
projection carries that host-minted identity and rejects a mismatched
provider, connection, account, repo, worktree, session, run, generation or
transport. The v1 frame validator retains payload validation; the existing
HarnessPreviewConnection retains capability, sequence, deduplication, expiry,
revocation and late-event checks. Ignored hints consume no normalized event
sequence. This does not authorize a real capability or prove that the
provider supplied exact raw correlation.

## Documented semantics (checked 2026-12-28, current primary docs, not a pinned installed version)

- [OpenCode API](https://opencode.ai/docs/build/api): execution started,
  succeeded, failed and interrupted are distinct from inbox acceptance/delivery
  and idle notifications. Only the former, tied to the exact host-verified
  execution, may project run lifecycle. A generic same-session idle signal
  is not cancellation evidence. Text delta is passive content only after
  exact context and user data authorization. No HTTP endpoint is invoked.
- [Pi RPC](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md)
  and [JSON stream](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/json.md):
  RPC session events generally lack command IDs, and low-level agent-end
  can precede retries, compaction, steering or queued follow-up. The adapter
  may supply only the first host-bound start for a Core run, not blindly
  translate every low-level agent-start. Session-level settling is a boundary,
  but success/failure/cancellation still requires a separately verified
  terminal outcome for that exact run. Unknown outcome is not fabricated.
  The fixture's prompt response, agent-end and generic statements cannot
  establish terminal state. No Pi executable is run.
- Python: the existing version-1 Harness contract supplies exact typed run
  start/end and message observations. The synthetic reference is not Python
  arbitrary execution or a promise that unknown harnesses can provide these.

A provider-specific transport should implement raw schema validation,
version/account/session identity, discovery and explicit attachment, event
correlation, secure reconnect and a separate native permission/command
boundary. Session-level aggregate usage is not request or subagent usage;
no usage, file activity, skill execution, original external session open,
message delivery, steering, cancellation action or follow-up capability is
claimed by this projection. Native controls remain disabled until exact
atomic generation-bound registration/dispatch/cancellation and actual
per-provider transport tests exist.
