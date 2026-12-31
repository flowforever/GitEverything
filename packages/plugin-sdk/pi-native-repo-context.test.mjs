import assert from "node:assert/strict";
import crypto, { createHash } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import { registerNativeRepoContext } from "./pi-native-repo-context.mjs";

const binding = Object.freeze({
  protocol: "ge-pi-native-callback/1", peer: "native-peer", connection: "connection-1",
  run: "run-1", session: "pi-session-1", lease: "a".repeat(64), catalogToken: "b".repeat(64),
  capabilityId: "giteverything.repo-context", version: "1.0.0", operation: "read-context",
  schemaDigest: "fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6",
});
const value = { repository: "repo-1", worktree: "wt-1", base: "a".repeat(40), head: "b".repeat(40), generation: "7" };
const error = /Native repository context unavailable/;
function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
function fixture() {
  let tool;
  let shutdown;
  const records = { requested: [], accepted: [], canceled: [], retired: [] };
  const state = { current: binding, session: binding.session, tools: [] };
  const pi = {
    getAllTools: () => state.tools,
    on(name, fn) { assert.equal(name, "session_shutdown"); shutdown = fn; },
    registerTool(definition) { assert.equal(tool, undefined); tool = definition; },
  };
  // Structural fixture only; exact official Pi Type.Object/ExtensionAPI
  // package and actual authenticated channel are separate acceptance gates.
  const Type = { Object: (properties, options) => ({ type: "object", properties, ...options }) };
  const channel = {
    current: () => state.current,
    async request(callback, { signal }) {
      records.requested.push({ callback, signal });
      return { callback, receipt: callback.nonce };
    },
    async accept(callback, receipt, { signal }) {
      records.accepted.push({ callback, receipt, signal });
      return { callback, receipt, status: "ok", value };
    },
    cancel(callback) { records.canceled.push(callback); },
    closeRun(receipt) { records.retired.push(receipt); },
  };
  const ctx = { sessionManager: { getSessionId: () => state.session } };
  return { pi, Type, channel, ctx, state, records, get tool() { return tool; },
    register() { return registerNativeRepoContext(pi, Type, channel, binding); },
    shutdown() { shutdown(); },
    execute(call = "call-1", args = {}, signal) { return tool.execute(call, args, signal, undefined, ctx); } };
}
test("actual registered callback returns only exact approved context", async () => {
  const f = fixture();
  f.register();
  assert.equal(f.tool.name, "giteverything_read_repo_context");
  assert.deepEqual(f.tool.parameters, { type: "object", properties: {}, additionalProperties: false });
  const result = await f.execute();
  assert.deepEqual(result, { content: [{ type: "text", text: JSON.stringify(value) }], details: undefined });
  const request = f.records.requested[0].callback;
  assert.equal(request.payload, null);
  assert.equal(request.payloadSha256, createHash("sha256").update("null").digest("hex"));
  assert.match(request.nonce, /^[a-f0-9]{64}$/);
  assert.equal(request.toolCallId, "call-1");
  assert.equal(request.session, binding.session);
  assert.deepEqual(f.records.accepted[0].callback, request);
  assert.equal(f.records.accepted[0].signal, f.records.requested[0].signal);
  assert.equal(f.records.canceled.length, 0);
  assert.equal(result.content[0].text.includes(binding.lease), false);
});
test("registration denies missing channel, wrong catalog/peer, name collision", () => {
  const f = fixture();
  assert.throws(() => registerNativeRepoContext(f.pi, f.Type, null, binding), error);
  assert.throws(() => registerNativeRepoContext(f.pi, f.Type, f.channel, { ...binding, schemaDigest: "0".repeat(64) }), error);
  f.state.current = { ...binding, peer: "different" };
  assert.throws(() => f.register(), error);
  f.state.current = binding;
  f.state.tools = [{ name: "giteverything_read_repo_context" }];
  assert.throws(() => f.register(), error);
  assert.equal(f.tool, undefined);
});
test("empty exact args only and consumed IDs cannot replay", async () => {
  const f = fixture();
  f.register();
  for (const args of [{ path: "/tmp" }, { providerId: "x" }, null, [], Object.create({ a: true })])
    await assert.rejects(f.execute("invalid", args), error);
  await f.execute("once");
  await assert.rejects(f.execute("once"), error);
  assert.equal(f.records.requested.length, 1);
});
test("foreign offered callback and tampered accepted identity deny and cancel", async () => {
  const f = fixture();
  f.register();
  f.channel.request = async (callback) => ({ callback: { ...callback, run: "other" }, receipt: "c".repeat(64) });
  await assert.rejects(f.execute("foreign"), error);
  assert.equal(f.records.accepted.length, 0);
  assert.equal(f.records.canceled[0].toolCallId, "foreign");
  f.channel.request = async (callback) => ({ callback, receipt: callback.nonce });
  f.channel.accept = async (callback, receipt) => ({ callback: { ...callback, nonce: "0".repeat(64) }, receipt, status: "ok", value });
  await assert.rejects(f.execute("tamper"), error);
  assert.equal(f.records.canceled[1].toolCallId, "tamper");
});
test("reply cannot leak extra payload, incorrect schema or denied status", async () => {
  const f = fixture();
  f.register();
  for (const result of [{ status: "denied", value }, { status: "ok", value: { ...value, path: "/tmp" } },
    { status: "ok", value: { ...value, repository: "/tmp" } }, { status: "ok", value: { ...value, generation: "18446744073709551616" } }]) {
    f.channel.accept = async (callback, receipt) => ({ callback, receipt, ...result });
    await assert.rejects(f.execute(`bad-${f.records.canceled.length}`), error);
  }
  assert.equal(f.records.canceled.length, 4);
});
test("abort suspended callback promptly, never accept stale completion", async () => {
  const f = fixture();
  f.register();
  const waiting = deferred(), entered = deferred();
  f.channel.request = async (callback, { signal }) => {
    entered.resolve({ callback, signal }); return waiting.promise;
  };
  const ac = new AbortController();
  const run = f.execute("cancelled", {}, ac.signal);
  const { callback, signal } = await entered.promise;
  ac.abort();
  await assert.rejects(run, error);
  assert.equal(signal.aborted, true);
  waiting.resolve({ callback, receipt: "c".repeat(64) });
  await Promise.resolve();
  assert.equal(f.records.accepted.length, 0);
  assert.equal(f.records.canceled.length, 1);
  await assert.rejects(f.execute("cancelled"), error);
});
test("session shutdown and changed peer/session during reply deny stale data", async () => {
  for (const change of [(f) => f.shutdown(), (f) => { f.state.current = { ...binding, peer: "foreign" }; },
    (f) => { f.state.session = "other-session"; }]) {
    const f = fixture();
    f.register();
    const entered = deferred(), waiting = deferred();
    f.channel.accept = async (callback, receipt) => { entered.resolve({ callback, receipt }); return waiting.promise; };
    const run = f.execute();
    const { callback, receipt } = await entered.promise;
    change(f);
    waiting.resolve({ callback, receipt, status: "ok", value });
    await assert.rejects(run, error);
    assert.equal(f.records.retired.length, 1);
    assert.equal(f.records.canceled.length, 1);
  }
});
test("parallel capacity is bounded and duplicate pending IDs refuse", async () => {
  const f = fixture();
  const retire = f.register();
  const wait = deferred();
  f.channel.request = async () => wait.promise;
  const work = Array.from({ length: 8 }, (_, i) => f.execute(`p-${i}`));
  await assert.rejects(f.execute("p-0"), error);
  await assert.rejects(f.execute("over-cap"), error);
  retire();
  const results = await Promise.allSettled(work);
  assert.equal(results.every((r) => r.status === "rejected"), true);
  assert.equal(f.records.canceled.length, 8);
  wait.resolve(undefined);
});
test("one native receipt cannot be consumed by two callbacks", async () => {
  const f = fixture();
  f.register();
  f.channel.request = async (callback) => ({ callback, receipt: "9".repeat(64) });
  await f.execute("first");
  await assert.rejects(f.execute("second"), error);
  assert.equal(f.records.accepted.length, 1);
  assert.equal(f.records.canceled[0].toolCallId, "second");
});
test("bounded callback deadline cancels without late native acceptance", async () => {
  const f = fixture();
  f.register();
  const waiting = deferred(), entered = deferred();
  f.channel.request = async (callback) => { entered.resolve(callback); return waiting.promise; };
  const run = f.execute("timeout");
  const callback = await entered.promise;
  await assert.rejects(run, error);
  waiting.resolve({ callback, receipt: callback.nonce });
  await Promise.resolve();
  assert.equal(f.records.accepted.length, 0);
  assert.equal(f.records.canceled.length, 1);
});
test("zero correlation tokens fail before registration or acceptance", async () => {
  const f = fixture();
  for (const key of ["lease", "catalogToken"]) {
    assert.throws(() => registerNativeRepoContext(f.pi, f.Type, f.channel, { ...binding, [key]: "0".repeat(64) }), error);
  }
  assert.equal(f.tool, undefined);
  f.register();
  f.channel.request = async (callback) => ({ callback, receipt: "0".repeat(64) });
  await assert.rejects(f.execute("zero-receipt"), error);
  assert.equal(f.records.accepted.length, 0);
  assert.equal(f.records.canceled[0].toolCallId, "zero-receipt");
});
test("entropy failure and zero nonce never issue undefined native cancellation", async (context) => {
  const f = fixture();
  f.register();
  const original = crypto.randomBytes;
  try {
    context.mock.method(crypto, "randomBytes", () => { throw new Error("entropy unavailable"); });
    syncBuiltinESMExports();
    await assert.rejects(f.execute("entropy-fail"), error);
    context.mock.restoreAll();
    context.mock.method(crypto, "randomBytes", () => Buffer.alloc(32));
    syncBuiltinESMExports();
    await assert.rejects(f.execute("zero-nonce"), error);
  } finally {
    context.mock.restoreAll();
    assert.equal(crypto.randomBytes, original);
    syncBuiltinESMExports();
  }
  assert.equal(f.records.requested.length, 0);
  assert.equal(f.records.canceled.length, 0);
  await assert.rejects(f.execute("entropy-fail"), error);
  const result = await f.execute("fresh");
  assert.equal(result.content[0].text, JSON.stringify(value));
});
