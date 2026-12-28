# Python native Harness reference (closed synthetic process)

This example complements the existing offline JSONL `harness-reference.py`
and Pi RPC projection. It speaks the **native fixture inner wire** in
`src-tauri/src/extensions/broker/harness_process.rs` (protocol 1), not the
authenticated peer outer frame or SDK JSONL transport. It does not use or
integrate a real Python agent, OpenCode, Pi, provider, account or credential.

Run the fixed independent test on a developer-controlled machine with Node
and Python 3 installed:

```sh
node --test packages/plugin-sdk/python-native-reference.test.mjs
```

The test spawns the fixed adjacent Python script with `-I -B`, a disposable
private working directory, a reduced environment, no shell, and no arguments
taken from frames/config. It uses actual stdin/stdout and a bounded absolute
wall deadline; no external network or checkout access is exercised. This is
trusted fixture code, **not OS confinement** or verified interpreter
provenance. Do not deploy the child as a generic server or executable plugin.

The fixture negotiates the exact v1 binding and ordered capabilities
subscribe events/send/cancel. It emits started and delta frames, distinct
scoped cancel receipt and terminal, exact fresh run IDs in one session, and
explicit unsupported responses for the other native fixture capabilities.
Its completion and stall messages are fixture controls, not provider
operations. Foreign binding/run, duplicate run, invalid UTF8/JSON, unknown
fields, duplicate keys, noninteger version, overlength/truncation, and budget
violations fail closed. Native wire length is unsigned big-endian u32 and
body at most 8192 UTF8 bytes. The Node test uses the identical existing Rust
attach vector; tests a real child writing actual responses; exercises actual
delayed old-process output against a distinct new binding; and proves a stalled
child is killed/reaped without fabricating terminal evidence. The independent
host oracle is a demonstration, not the production Rust broker. This does not
constitute actual Rust↔Python execution or authenticated peer interoperability.

## Production handoff

To integrate a real Python or other Harness, the reviewed host must establish
native trust in the installed version, exact executable/peer identity,
confidential authenticated transport, independent account and checkout
identity, capability grants, generation/session correlation and revocation.
A provider-specific adapter must demonstrate its actual documented discovery,
reconnect, stream, steer, cancel, terminal and other semantics. The host must
prove lifecycle cleanup, confinement where required, permission enforcement and
that late output cannot act after cancellation/revocation. Unsupported behavior
must remain explicit rather than inferring parity from this fixture. Keep Core
Codex behavior unchanged. No production selection or executable activation is
enabled by this example.

### Optional actual Rust ↔ Python native libtest

The three Linux-only ignored tests in the existing native broker reuse its
actual Rust frame serializer/deserializer, bounded writer/reader queues,
HostSession validation and owned-child reap. They launch only the canonical
root-owned /usr/bin/python3 on this test path, with the reviewed fixture
embedded in the test binary and materialized into an exclusively created 0700
private directory and create-new 0600 single-link file.
They do not alter the production transport, or imply interpreter release trust.
Normal Cargo runs leave these tests ignored; the explicit scoped proof must
execute all three.

For the isolated plugin compile branch, a reviewed manual workflow can use
`scripts/plugin-python-native-reference-hosted.sh` after the existing pinned
Rust 1.98 + Linux WebKit dependencies and synthetic dist/index setup. Supply
EXPECTED_SHA and EXPECTED_TREE from the reviewed exact source gate, and upload
only RUNNER_TEMP/plugin-python-native-reference-proof. The script requires
the existing guarded GitHub-hosted Linux dispatch context and all three exact
libtest result lines; it does not dispatch a workflow or publish anything.
No local Rust toolchain is available for this candidate; native compilation
and execution are not yet verified.
