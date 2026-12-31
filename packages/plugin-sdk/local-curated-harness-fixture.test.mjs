import assert from "node:assert/strict";
import { test } from "node:test";
import { createCuratedLocalFixtureActor } from "./local-curated-harness-fixture.mjs";

const binding = (provider) => ({
  ref: {
    adapterId: "fixture." + provider,
    connectionId: "connection",
    accountId: "synthetic-account",
    repoId: "repo",
    worktreeId: "worktree",
    generation: "generation-1",
    sessionId: provider === "pi" ? "session" : "ses_fixture",
  },
  transportId: "transport",
  runId: "run",
});
const wrong = (owner) => ({ ...owner, generation: "generation-2" });
test("Pi actual reference RPC startup, exact owner and no false terminal", () => {
  const b = binding("pi"),
    o = b.ref,
    a = createCuratedLocalFixtureActor("pi", b);
  a.start(o);
  const [q] = a.drainFixtureRequests(o);
  assert.equal(q.type, "get_state");
  assert.throws(() => a.accept(wrong(o), "rpc", {}), /foreign-retired-owner/);
  a.accept(o, "rpc", {
    type: "response",
    id: q.id,
    command: q.type,
    success: true,
    data: {
      sessionId: o.sessionId,
      isStreaming: false,
      isCompacting: false,
      pendingMessageCount: 0,
      messageCount: 0,
    },
  });
  assert.equal(a.state(o), "ready");
  assert.throws(() => a.pull(wrong(o)), /foreign-retired-owner/);
  assert.throws(() => a.send(o, "hello"), /projection-backpressure/);
  assert.equal(a.pull(o)[0].type, "hello");
  a.send(o, "hello");
  const [prompt] = a.drainFixtureRequests(o);
  assert.equal(prompt.type, "prompt");
  a.accept(o, "rpc", {
    type: "response",
    id: prompt.id,
    command: "prompt",
    success: true,
    data: { disposition: "started" },
  });
  a.pull(o);
  a.accept(o, "rpc", { type: "agent_start" });
  a.pull(o);
  a.cancel(o);
  const [clear] = a.drainFixtureRequests(o);
  assert.equal(clear.type, "clear_queue");
  a.accept(o, "rpc", {
    type: "response",
    id: clear.id,
    command: "clear_queue",
    success: true,
    data: { steering: [], followUp: [] },
  });
  const [abort] = a.drainFixtureRequests(o);
  assert.equal(abort.type, "abort");
  a.accept(o, "rpc", {
    type: "response",
    id: abort.id,
    command: "abort",
    success: true,
  });
  assert.equal(a.state(o), "cancelling");
  assert.notEqual(a.pull(o)?.at(-1)?.kind, "run.ended");
  a.retire(o);
  assert.throws(() => a.pull(o), /foreign-retired-owner/);
  assert.equal(a.productionAuthority, false);
});
test("OpenCode V2 reference startup/owned inbox/foreign projection and retirement", () => {
  const b = binding("opencode"),
    o = b.ref,
    loc = { directory: "/ge-fixture/local" },
    a = createCuratedLocalFixtureActor("opencode", b, loc);
  a.start(o);
  const [create] = a.drainFixtureRequests(o);
  assert.equal(create.path, "/api/session");
  a.accept(o, "reply", {
    id: create.id,
    status: 200,
    body: {
      data: {
        id: o.sessionId,
        projectID: "fixture_project",
        location: loc,
        time: { created: 1, updated: 1 },
      },
    },
  });
  a.accept(o, "event", {
    id: "evt_connected",
    created: 2,
    type: "server.connected",
    data: {},
  });
  const [active] = a.drainFixtureRequests(o);
  assert.equal(active.path, "/api/session/active");
  a.accept(o, "reply", { id: active.id, status: 200, body: { data: {} } });
  const [inbox] = a.drainFixtureRequests(o);
  assert.equal(inbox.path, "/api/session/ses_fixture/inbox");
  a.accept(o, "reply", { id: inbox.id, status: 200, body: { data: [] } });
  assert.equal(a.pull(o)[0].type, "hello");
  a.send(o, "hello", "msg_prompt");
  const [prompt] = a.drainFixtureRequests(o);
  assert.equal(prompt.path, "/api/session/ses_fixture/prompt");
  a.accept(o, "reply", {
    id: prompt.id,
    status: 200,
    body: {
      data: {
        id: "msg_prompt",
        sessionID: o.sessionId,
        time: { created: 3 },
        type: "user",
        payload: { text: "hello" },
        delivery: "steer",
      },
    },
  });
  assert.throws(() => a.cancel(wrong(o), "cancel"), /foreign-retired-owner/);
  a.retire(o);
  assert.throws(() => a.state(o), /foreign-retired-owner/);
  assert.equal(a.releaseEligible, false);
});

test("Pi full message/settlement/idle final readback is the only completion", () => {
  const b = binding("pi"),
    o = b.ref,
    a = createCuratedLocalFixtureActor("pi", b),
    receive = (r) => {
      a.accept(o, "rpc", r);
      return a.pull(o);
    };
  const idle = (count) => ({
    sessionId: o.sessionId,
    isStreaming: false,
    isCompacting: false,
    pendingMessageCount: 0,
    messageCount: count,
  });
  const response = (q, data) => ({
    type: "response",
    id: q.id,
    command: q.type,
    success: true,
    data,
  });
  a.start(o);
  receive(response(a.drainFixtureRequests(o)[0], idle(0)));
  a.send(o, "hello");
  receive(response(a.drainFixtureRequests(o)[0], { disposition: "started" }));
  receive({ type: "agent_start" });
  receive({ type: "turn_start" });
  const user = { role: "user", content: "hello" },
    assistant = {
      role: "assistant",
      content: [{ type: "text", text: "done" }],
      stopReason: "stop",
    };
  receive({ type: "message_start", message: user });
  receive({ type: "message_end", message: user });
  receive({ type: "message_start", message: { role: "assistant" } });
  const update = (u) =>
    receive({ type: "message_update", usage: null, assistantMessageEvent: u });
  update({ type: "text_start", contentIndex: 0 });
  const delta = update({ type: "text_delta", contentIndex: 0, delta: "done" });
  assert.equal(delta[0].payload.text, "done");
  update({ type: "text_end", contentIndex: 0, content: "done" });
  receive({ type: "message_end", message: assistant });
  receive({ type: "turn_end", message: assistant, toolResults: [] });
  receive({ type: "agent_end", messages: [user, assistant], willRetry: false });
  assert.equal(a.state(o), "working");
  receive({ type: "agent_settled", aborted: false });
  assert.equal(a.state(o), "verifying");
  const [q] = a.drainFixtureRequests(o);
  assert.equal(q.type, "get_state");
  const terminal = receive(response(q, idle(2)));
  assert.equal(terminal.at(-1).kind, "run.ended");
  assert.equal(terminal.at(-1).payload.state, "completed");
  assert.equal(a.state(o), "completed");
  assert.equal(a.pull(o), null);
  a.retire(o);
});
test("OpenCode full exact inbox/text execution and independent terminal readbacks", () => {
  const b = binding("opencode"),
    o = b.ref,
    location = { directory: "/ge-fixture/local" },
    a = createCuratedLocalFixtureActor("opencode", b, location);
  const reply = (data) => {
    const [q] = a.drainFixtureRequests(o);
    assert.ok(q);
    a.accept(o, "reply", { id: q.id, status: 200, body: { data } });
    return a.pull(o);
  };
  let seq = 0,
    created = 1;
  const event = (type, data, durable = true) => {
    const r = {
      id: "evt_" + ++created,
      created,
      type,
      data: { sessionID: o.sessionId, ...data },
      location,
    };
    if (durable)
      r.durable = { aggregateID: o.sessionId, seq: ++seq, version: 1 };
    a.accept(o, "event", r);
    return a.pull(o);
  };
  a.start(o);
  reply({
    id: o.sessionId,
    projectID: "fixture_project",
    location,
    time: { created: 1, updated: 1 },
  });
  a.accept(o, "event", {
    id: "evt_connected",
    created: 2,
    type: "server.connected",
    data: {},
  });
  reply({});
  reply([]);
  a.send(o, "hello", "msg_prompt");
  reply({
    id: "msg_prompt",
    sessionID: o.sessionId,
    time: { created: 3 },
    type: "user",
    payload: { text: "hello" },
    delivery: "steer",
  });
  event("session.inbox.enqueued", {
    inboxID: "msg_prompt",
    item: { type: "user", payload: { text: "hello" }, delivery: "steer" },
  });
  event("session.inbox.delivered", { inboxID: "msg_prompt" });
  event("session.execution.started", {});
  const busy = created;
  event("session.text.started", {
    assistantMessageID: "msg_answer",
    ordinal: 0,
  });
  const delta = event(
    "session.text.delta",
    { assistantMessageID: "msg_answer", ordinal: 0, delta: "done" },
    false,
  );
  assert.equal(delta[0].payload.text, "done");
  event("session.text.ended", {
    assistantMessageID: "msg_answer",
    ordinal: 0,
    text: "done",
  });
  event("session.execution.succeeded", {});
  assert.equal(a.state(o), "verifying");
  reply({
    id: o.sessionId,
    projectID: "fixture_project",
    location,
    time: { created: 1, updated: created, busy, idle: created },
    outcome: "succeeded",
  });
  reply({
    id: "msg_answer",
    type: "assistant",
    time: { completed: created },
    content: [{ type: "text", text: "done" }],
  });
  reply({});
  const terminal = reply([]);
  assert.equal(terminal.at(-1).kind, "run.ended");
  assert.equal(terminal.at(-1).payload.state, "completed");
  assert.equal(a.state(o), "completed");
  assert.equal(a.pull(o), null);
  a.retire(o);
});
