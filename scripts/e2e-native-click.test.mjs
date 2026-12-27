import assert from "node:assert/strict";
import { test } from "node:test";
import { createNativeClick } from "./e2e-native-click.mjs";
function fixture({
  interceptions = 0,
  failure,
  blocked = false,
  failGuard = false,
} = {}) {
  const calls = [];
  let clicks = 0,
    guards = 0;
  const run = createNativeClick({
    label: "fixture",
    guard: () => {
      guards++;
      if (failGuard) throw Error("wrong fixture");
    },
    dom: async (script) => {
      assert.ok(script.includes("document.elementFromPoint"));
      assert.ok(!script.includes(".click("));
      calls.push("hit");
      return { ready: !blocked };
    },
    until: async (fn) => {
      if (!(await fn())) throw Error("not visible");
    },
    api: async (method, endpoint, body) => {
      calls.push(endpoint);
      if (endpoint === "/element") {
        assert.equal(method, "POST");
        assert.deepEqual(body, { using: "css selector", value: "#fixture" });
        return { "element-6066-11e4-a52e-4f735466cecf": "actual" };
      }
      clicks++;
      if (failure) throw Error(failure);
      if (clicks <= interceptions)
        throw Error('WebDriver: {"error":"element click intercepted"}');
    },
  });
  return {
    run: () => run("css selector", "#fixture"),
    calls,
    counts: () => ({ clicks, guards }),
  };
}
test("same real selector is hit-tested and fixture checked for each intercepted retry", async () => {
  const f = fixture({ interceptions: 2 });
  assert.equal(await f.run(), "actual");
  assert.deepEqual(f.counts(), { clicks: 3, guards: 3 });
  assert.deepEqual(f.calls, [
    "hit",
    "/element",
    "/element/actual/click",
    "hit",
    "/element",
    "/element/actual/click",
    "hit",
    "/element",
    "/element/actual/click",
  ]);
});
test("never repeats arbitrary click failures or exceeds the bounds", async () => {
  for (const [input, count] of [
    [{ interceptions: 3 }, 3],
    [{ failure: "socket closed after dispatch" }, 1],
    [{ failure: "element click intercepted in unrelated message" }, 1],
  ]) {
    const f = fixture(input);
    await assert.rejects(f.run());
    assert.equal(f.counts().clicks, count);
  }
});
test("invisible controls and invalid fixture never click", async () => {
  for (const input of [{ blocked: true }, { failGuard: true }]) {
    const f = fixture(input);
    await assert.rejects(f.run());
    assert.equal(f.counts().clicks, 0);
  }
});
