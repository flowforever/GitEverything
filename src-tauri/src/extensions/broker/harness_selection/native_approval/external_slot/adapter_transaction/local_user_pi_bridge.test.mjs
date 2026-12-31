import assert from "node:assert/strict";
import test from "node:test";
import { registerLocalRepoContext } from "./local_user_pi_bridge.mjs";

const value = {
  repository: "repo",
  worktree: "wt",
  base: "a".repeat(40),
  head: "a".repeat(40),
  generation: "7",
};
const receipt = "b".repeat(64);
function fixture(override) {
  let tool,
    shutdown,
    session = "provider-session",
    closed = 0;
  const calls = [];
  const pi = {
    getAllTools: () => [],
    registerTool: (x) => {
      tool = x;
    },
    on: (event, fn) => {
      assert.equal(event, "session_shutdown");
      shutdown = fn;
    },
  };
  const channel = {
    async exchange(row) {
      calls.push(row);
      const { payload, ...withoutPayload } = row;
      if (override)
        return override(row, withoutPayload, () => {
          session = "foreign";
        });
      if (row.kind === "request")
        return { ...withoutPayload, kind: "offered", receipt };
      return { ...row, kind: "accepted", value };
    },
    close() {
      closed++;
    },
  };
  registerLocalRepoContext(pi, { Object: () => ({ type: "object" }) }, channel);
  const ctx = { sessionManager: { getSessionId: () => session } };
  return { tool, calls, ctx, shutdown, closed: () => closed };
}
test("actual Pi tool callback exact native request then explicit acceptance", async () => {
  const f = fixture();
  const result = await f.tool.execute(
    "call-1",
    {},
    new AbortController().signal,
    undefined,
    f.ctx,
  );
  assert.equal(f.tool.name, "giteverything_read_repo_context");
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].payload, null);
  assert.equal(f.calls[0].kind, "request");
  assert.equal(f.calls[1].kind, "accept");
  assert.equal(f.calls[1].nonce, f.calls[0].nonce);
  assert.equal(f.calls[1].receipt, receipt);
  assert.equal(f.calls[0].session, "provider-session");
  assert.equal(f.calls[0].capabilityId, "giteverything.repo-context");
  assert.deepEqual(JSON.parse(result.content[0].text), value);
  await assert.rejects(
    f.tool.execute("call-1", {}, undefined, undefined, f.ctx),
  );
  assert.equal(f.calls.length, 2);
});
test("foreign receipt correlation closes the exact channel before accept", async () => {
  const f = fixture((_row, base) => ({
    ...base,
    kind: "offered",
    receipt,
    session: "foreign",
  }));
  await assert.rejects(
    f.tool.execute("call-1", {}, undefined, undefined, f.ctx),
  );
  assert.equal(f.calls.length, 1);
  assert.equal(f.closed(), 1);
});
test("changed provider session during offer never accepts", async () => {
  const f = fixture((_row, base, retire) => {
    retire();
    return { ...base, kind: "offered", receipt };
  });
  await assert.rejects(
    f.tool.execute("call-1", {}, undefined, undefined, f.ctx),
  );
  assert.equal(f.calls.length, 1);
  assert.equal(f.closed(), 1);
});
test("path or foreign metadata response never reaches Pi model", async () => {
  const f = fixture((row, base) =>
    row.kind === "request"
      ? { ...base, kind: "offered", receipt }
      : { ...row, kind: "accepted", value: { ...value, path: "private" } },
  );
  await assert.rejects(
    f.tool.execute("call-1", {}, undefined, undefined, f.ctx),
  );
  assert.equal(f.closed(), 1);
});
test("nonempty args, pre-abort and shutdown do not send a native call", async () => {
  const f = fixture();
  await assert.rejects(
    f.tool.execute("call-1", { path: "x" }, undefined, undefined, f.ctx),
  );
  const c = new AbortController();
  c.abort();
  await assert.rejects(
    f.tool.execute("call-2", {}, c.signal, undefined, f.ctx),
  );
  f.shutdown();
  await assert.rejects(
    f.tool.execute("call-3", {}, undefined, undefined, f.ctx),
  );
  assert.equal(f.calls.length, 0);
});
test("one active native callback, no concurrent or duplicate tool ID", async () => {
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const f = fixture(async (row, base) =>
    row.kind === "request"
      ? (await pending, { ...base, kind: "offered", receipt })
      : { ...row, kind: "accepted", value },
  );
  const first = f.tool.execute("call-1", {}, undefined, undefined, f.ctx);
  await assert.rejects(
    f.tool.execute("call-2", {}, undefined, undefined, f.ctx),
  );
  release();
  await first;
  assert.equal(f.calls.length, 2);
});
