# Native external Harness transport proof (closed, actual synthetic child)

The existing passive provider projection and native installed-registry
lifecycle are independent. This module tests a bounded bidirectional process
transport and exact host state machine without introducing a production
launcher, plugin grant, executable path selector, IPC, shell or external
provider connection. `external_harness_available()` remains false. Actual
OpenCode/Pi/Python version, credentials, session discovery/reopen, connection
or provider execution are not demonstrated.

## Protocol v1 and authority boundary

A private trusted host constructs the exact adapter-family, connection,
account, repository, Worktree, generation and session labels; fixture labels
and native request/run IDs are synthetic and not account credentials, cwd or
paths. A future real integration must obtain these from the native approved
run/registry/OS-checkout/transport authority, never a renderer or unverified
provider payload. There is no production constructor connecting this state
machine to those authorities.

Frames are a 4-byte unsigned big-endian length followed by exact UTF-8 JSON,
strict typed schema/version and no extra/duplicate known fields. Bound frame
size to 8 KiB before allocation or staged serialization, message/delta to
4 KiB, per-run accepted text to 32 KiB, event sequence to 64, and unique runs
to eight in the fixture session. A normal test transport has a bounded
one-request input queue, at most 64 response frames plus EOF/error, fixed
wall deadline, and timeout/kill/reap. No frame contains arbitrary command,
worker path, credentials, filesystem handle, script or tool action.

The synthetic child advertises only fixture send, events and cancel. Actual
provider availability is empty. The host checks exact transport/session
identity, active unique run, sequence, phase and request IDs before updating
its state. Cancellation acceptance is a scoped receipt and **not terminal**;
a separate exact terminal event is mandatory for cancelled state. Wrong
scope/run/request ID, duplicate/gap, stale event and unsolicited shutdown
refuse. A completed run cannot alias a fresh follow-up in the same exact
session. Unsupported discovery, original session open, reconnect, steering,
follow-up queues, review, skills, edit activity, usage, subagent usage and
host command capabilities return explicit unsupported; there is no fallback
execution or inference of parity. The fixture's synthetic completion and
stall messages drive test behavior only, not real provider control APIs.

## Actual fixed synthetic subprocess tests

Only Rust `#[cfg(test)]` starts a child. It launches the exact current Rust
test executable, with the fixed exact child-test selection and fixed marker,
never PATH, arbitrary executable/CLI arguments, user command, Python runtime,
or external provider. Dedicated temporary cwd, cleared environment (only
absolute Windows loader SYSTEMROOT/WINDIR retained when present), private
bounded stdin/output pipes, and kill/reap cleanup. Libtest's stdout is
discarded; its stderr is dedicated to raw fixture frame
parsing. This is a test harness channel choice, not a production protocol.
The child performs only synthetic frame reading/writing and controlled
timeout sleep. It does not inspect repository contents or contact any
service. It is **not an OS sandbox**: no claim the test process is forcibly
prevented from accessing OS resources if its trusted fixture code changed.

The native child-entry test is a dispatcher, not substantive standalone proof.
The other five tests must actually run:

- real child, wrong cancel, scoped receipt then explicit terminal, same
  session fresh run with stale old terminal refused;
- two distinct real children/host identities, wrong-session event/command,
  exact unsupported receipt IDs for all listed capabilities;
- real deliberately stalled child, deadline kills/reaps without invented
  terminal or cancellation success;
- strict malformed/truncated/oversize frame, duplicate/gap/wrong terminal;
- exact length-prefix interoperability vector, cumulative byte and run
  bounds, unsolicited shutdown denied.

The exact attach vector was independently sent through an actual isolated
synthetic Python child locally (179 bytes, exact echo, no provider, credentials
or network). This proves the independent framing vector only. Rust host
subprocess tests are authored and need actual three-platform native CI;
static guards alone are not native behavior proof.

## Real integration still gated

Actual OpenCode/Pi/Python adapters need a version-pinned independently
verified provider executable or authenticated server/account transport,
host-issued stable checkout/session/run identity, raw documented protocol
normalization and actual discovery/reconnect/terminal/cancellation semantics.
The existing offline TypeScript projection is an input design, not authority.
Native installed package/grant generation and revocation must be atomically
checked at dispatch, event ingestion and publication. Arbitrary executable
launch and OS/network/filesystem confinement remain closed until independently
verified; time/deadline behavior here alone does not establish production
process-tree cleanup or security on arbitrary children. Present no capability
as available until the real provider-specific native boundary and acceptance
tests prove it. Existing Codex defaults and legacy UI behavior are untouched.
