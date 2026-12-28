import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./python-native-reference.py", import.meta.url));
const MAX = 8192;
const capabilities = ["subscribe_events", "send_message", "cancel_run"];
const unsupported = ["discover_external_sessions", "open_original_session", "reconnect_transport", "steer_active_run", "queue_follow_up", "review", "skills", "edit_activity", "usage", "sub_agent_usage", "host_command"];
const binding = (generation = "G", sessionId = "S") => ({
  provider: "python", adapterId: "A", connectionId: "C", accountId: "U",
  repoId: "R", worktreeId: "W", generation, sessionId,
});
const body = (value) => Buffer.from(JSON.stringify(value), "utf8");
function wire(raw) {
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(raw.length);
  return Buffer.concat([prefix, raw]);
}
function frame(value) { return wire(body(value)); }
const same = (a, b) => assert.deepEqual(a, b);

// Private test controller, no executable/path supplied by any request,
// no host production authority. Node selects a test-installed interpreter.
async function withPeer(fn, wall = 5000) {
  const root = await mkdtemp(join(tmpdir(), "ge-python-native-fixture-"));
  const env = {};
  for (const key of ["SystemRoot", "WINDIR", "PATH"]) {
    if (process.platform === "win32" && process.env[key]) env[key] = process.env[key];
  }
  if (process.platform !== "win32") env.PATH = process.env.PATH ?? "/usr/bin:/bin";
  const child = spawn(process.platform === "win32" ? "python" : "python3",
    ["-I", "-B", SCRIPT, "--synthetic-native-fixture"], {
      cwd: root, env, shell: false, stdio: ["pipe", "pipe", "ignore"],
    });
  let expired = false;
  const done = once(child, "close");
  // Always attach rejection to both child streams; protocol failure is not success.
  child.stdin.on("error", () => {});
  const timer = setTimeout(() => { expired = true; child.kill(); }, wall);
  const iterator = child.stdout[Symbol.asyncIterator]();
  let buffered = Buffer.alloc(0);
  let frames = 0;
  async function next() {
    while (buffered.length < 4 ||
      (buffered.length >= 4 && buffered.length < 4 + buffered.readUInt32BE(0))) {
      if (buffered.length >= 4) assert.ok(buffered.readUInt32BE(0) <= MAX);
      const chunk = await iterator.next();
      if (chunk.done) {
        assert.equal(buffered.length, 0, "partial frame");
        return null;
      }
      buffered = Buffer.concat([buffered, chunk.value]);
      assert.ok(buffered.length <= 64 * (MAX + 4));
    }
    const size = buffered.readUInt32BE(0);
    assert.ok(size > 0 && size <= MAX);
    assert.ok(++frames <= 64);
    const raw = buffered.subarray(4, 4 + size);
    buffered = buffered.subarray(4 + size);
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
    // Independent strict duplicate/unknown scalar guard for exact fixture output:
    // canonical wire uses the same order as its parsed object, with no duplicate keys.
    same(body(value), raw);
    return value;
  }
  function sendRaw(bytes) {
    return new Promise((resolve, reject) => child.stdin.write(bytes, (error) => error ? reject(error) : resolve()));
  }
  const api = {
    next, sendRaw,
    send: (value) => sendRaw(frame(value)),
    end: () => child.stdin.end(),
    outcome: async () => ({ result: await done, expired }),
  };
  try {
    await fn(api);
  } finally {
    clearTimeout(timer);
    child.stdin.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await done;
    await rm(root, { recursive: true, force: true });
  }
}
const request = (type, b, data = {}) => ({ type, binding: b, ...data });
const response = request;
async function attach(peer, b, split = false) {
  const bytes = frame(request("attach", b, { version: 1 }));
  if (split) {
    for (let i = 0; i < bytes.length; i++) await peer.sendRaw(bytes.subarray(i, i + 1));
  } else await peer.sendRaw(bytes);
  same(await peer.next(), response("hello", b, { version: 1, capabilities }));
}
async function begin(peer, b, run_id) {
  await peer.send(request("begin", b, { run_id, message: "Synthetic 你好 🧪" }));
  const started = await peer.next();
  const delta = await peer.next();
  same(started, response("started", b, { run_id, sequence: 1 }));
  same(delta, response("delta", b, { run_id, sequence: 2, text: "synthetic fixture response" }));
}
async function finish(peer, b) {
  await peer.send(request("shutdown", b));
  same(await peer.next(), response("closed", b));
  peer.end();
  same(await peer.next(), null);
  same(await peer.outcome(), { result: [0, null], expired: false });
}

// Independent test-only host state: exact wire/source identity and request
// correlation; rejected frames leave every field unchanged.
function runOracle(b, run_id, requestId = null) {
  let phase = "working", sequence = 2, cancelReceived = false;
  return {
    state: () => ({ phase, sequence, cancelReceived }),
    accept(value) {
      same(value.binding, b);
      same(value.run_id, run_id);
      same(phase, "working");
      if (value.type === "cancel_received") {
        assert.ok(requestId !== null && !cancelReceived);
        same(value, response("cancel_received", b, { run_id, request_id: requestId }));
        cancelReceived = true;
      } else {
        same(value.type, "terminal");
        same(value.sequence, sequence + 1);
        assert.ok(["cancelled", "completed", "failed"].includes(value.outcome));
        same(value, response("terminal", b, { run_id, sequence: sequence + 1, outcome: value.outcome }));
        if (value.outcome === "cancelled") assert.ok(cancelReceived);
        sequence++;
        phase = value.outcome;
      }
    },
  };
}

// Exact native Rust interoperability vector (harness_process.rs test).
test("length-prefixed native attach vector and incremental one-byte input negotiate exact capabilities", async () => {
  const b = binding();
  const raw = '{"type":"attach","version":1,"binding":{"provider":"python","adapterId":"A","connectionId":"C","accountId":"U","repoId":"R","worktreeId":"W","generation":"G","sessionId":"S"}}';
  same(frame({ type: "attach", version: 1, binding: b }), wire(Buffer.from(raw)));
  await withPeer(async (peer) => {
    await attach(peer, b, true);
    await finish(peer, b);
  });
});

test("real Python stream, explicit scoped cancel receipt, terminal and fresh same-session run", async () => {
  await withPeer(async (peer) => {
    const b = binding();
    await attach(peer, b);
    await begin(peer, b, "run1");
    await peer.send(request("cancel", b, { run_id: "foreign", request_id: "cancel0" }));
    same(await peer.next(), response("rejected", b));
    await peer.send(request("cancel", b, { run_id: "run1", request_id: "cancel1" }));
    const state = runOracle(b, "run1", "cancel1");
    const receipt = await peer.next();
    state.accept(receipt);
    same(state.state(), { phase: "working", sequence: 2, cancelReceived: true });
    assert.throws(() => state.accept(receipt));
    const terminal = await peer.next();
    state.accept(terminal);
    same(state.state(), { phase: "cancelled", sequence: 3, cancelReceived: true });
    assert.throws(() => state.accept(terminal));
    await begin(peer, b, "run2");
    // Native old-run command cannot change fresh active run.
    await peer.send(request("complete_fixture", b, { run_id: "run1" }));
    same(await peer.next(), response("rejected", b));
    await peer.send(request("complete_fixture", b, { run_id: "run2" }));
    same(await peer.next(), response("terminal", b, { run_id: "run2", sequence: 3, outcome: "completed" }));
    await peer.send(request("begin", b, { run_id: "run1", message: "duplicate" }));
    same(await peer.next(), response("rejected", b));
    await finish(peer, b);
  });
});

test("real delayed old-peer terminal cannot settle distinct fresh generation or session", async () => {
  await withPeer(async (old) => {
    const a = binding("old", "sessionA");
    await attach(old, a);
    await begin(old, a, "run");
    await old.send(request("cancel", a, { run_id: "run", request_id: "cancelA" }));
    same(await old.next(), response("cancel_received", a, { run_id: "run", request_id: "cancelA" }));
    await withPeer(async (fresh) => {
      const b = binding("fresh", "sessionB");
      await attach(fresh, b);
      await begin(fresh, b, "run");
      // Old actual peer's terminal is still waiting on its own pipe.
      const late = await old.next();
      same(late, response("terminal", a, { run_id: "run", sequence: 3, outcome: "cancelled" }));
      const current = runOracle(b, "run");
      const snapshot = current.state();
      assert.throws(() => current.accept(late));
      same(current.state(), snapshot);
      assert.throws(() => current.accept({ ...late, binding: b }));
      same(current.state(), snapshot);
      await fresh.send(request("cancel", a, { run_id: "run", request_id: "foreign" }));
      same(await fresh.next(), response("rejected", b));
      await fresh.send(request("complete_fixture", b, { run_id: "run" }));
      current.accept(await fresh.next());
      same(current.state(), { phase: "completed", sequence: 3, cancelReceived: false });
      await finish(fresh, b);
    });
    await finish(old, a);
  });
});

test("bounded unsupported probes are explicit, run limit refuses ninth", async () => {
  await withPeer(async (peer) => {
    const b = binding();
    await attach(peer, b);
    for (let i = 0; i < unsupported.length; i++) {
      const data = { capability: unsupported[i], request_id: "probe" + i };
      await peer.send(request("probe_unsupported", b, data));
      same(await peer.next(), response("unsupported", b, data));
    }
    for (let i = 0; i < 8; i++) {
      const run_id = "run" + i;
      await begin(peer, b, run_id);
      await peer.send(request("complete_fixture", b, { run_id }));
      same(await peer.next(), response("terminal", b, { run_id, sequence: 3, outcome: "completed" }));
    }
    await peer.send(request("begin", b, { run_id: "run9", message: "synthetic" }));
    same(await peer.next(), response("rejected", b));
    await finish(peer, b);
  });
});

test("malformed, oversized, duplicate, truncated, foreign wire/version fails closed before handshake", async () => {
  const b = binding();
  const hello = request("attach", b, { version: 1 });
  const raw = body(hello).toString("utf8");
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(MAX + 1);
  for (const bytes of [
    frame({ ...hello, version: true }), frame({ ...hello, version: 2 }),
    frame({ ...hello, extra: 1 }), frame({ ...hello, binding: { ...b, provider: "pi" } }),
    frame({ ...hello, binding: { ...b, repoId: "/real/path" } }),
    wire(Buffer.from(raw.replace('"type":"attach"', '"type":"attach","type":"attach"'))),
    wire(Buffer.from(raw.replace('"version":1', '"version":1,"constructor":{}'))),
    wire(Buffer.from([0xc3, 0x28])), prefix, frame(hello).subarray(0, -1),
  ]) {
    await withPeer(async (peer) => {
      await peer.sendRaw(bytes);
      peer.end();
      same(await peer.next(), null);
      same(await peer.outcome(), { result: [1, null], expired: false });
    });
  }
});

test("actual stalled process exceeds absolute deadline, is killed/reaped with no invented terminal", async () => {
  await withPeer(async (peer) => {
    const b = binding();
    await attach(peer, b);
    await begin(peer, b, "run");
    await peer.send(request("stall_fixture", b));
    same(await peer.next(), null);
    const { result, expired } = await peer.outcome();
    same(expired, true);
    assert.notEqual(result[0], 0);
  }, 1200);
});
