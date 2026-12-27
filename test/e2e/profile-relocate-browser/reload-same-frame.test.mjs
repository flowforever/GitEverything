import assert from "node:assert/strict";
import { test } from "node:test";
import { reloadSameFrame } from "./reload-same-frame.mjs";

const url = "http://127.0.0.1:1234/fixture?mode=changes";
const navigate = (loaderId, frameId = "main", target = url) => ({
  method: "Page.frameNavigated",
  params: { frame: { id: frameId, loaderId, url: target } },
});
const loaded = (loaderId, frameId = "main") => ({
  method: "Page.lifecycleEvent",
  params: { frameId, loaderId, name: "DOMContentLoaded" },
});
function harness(events, after = { id: "main", loaderId: "new", url }) {
  let observer;
  let reads = 0;
  let stopped = 0;
  return {
    stopped: () => stopped,
    config: {
      expectedUrl: url,
      subscribe(fn) {
        observer = fn;
        return () => {
          stopped++;
        };
      },
      async send(method) {
        if (method === "Page.getFrameTree")
          return {
            frameTree: {
              frame:
                ++reads === 1 ? { id: "main", loaderId: "old", url } : after,
            },
          };
        if (method === "Page.reload")
          for (const event of events) observer(event);
        else if (method !== "Page.setLifecycleEventsEnabled")
          throw Error(method);
      },
      async until(fn) {
        const value = await fn();
        assert.ok(value, "missing exact navigation proof");
        return value;
      },
    },
  };
}
test("reload requires new matching main-frame loader even when lifecycle arrives first", async () => {
  const h = harness([
    navigate("old"),
    loaded("old"),
    loaded("new"),
    navigate("new"),
  ]);
  assert.equal(await reloadSameFrame(h.config), "new");
  assert.equal(h.stopped(), 1);
});
test("reload rejects stale, subframe, wrong URL, and mismatched loader evidence", async () => {
  for (const events of [
    [navigate("old"), loaded("old")],
    [navigate("new", "sub"), loaded("new", "sub")],
    [navigate("new", "main", url + "/other"), loaded("new")],
    [navigate("new"), loaded("other")],
  ]) {
    const h = harness(events);
    await assert.rejects(
      reloadSameFrame(h.config),
      /missing exact navigation proof/,
    );
    assert.equal(h.stopped(), 1);
  }
});
test("reload rejects a superseded actual frame even after matching events", async () => {
  const h = harness([navigate("new"), loaded("new")], {
    id: "main",
    loaderId: "later",
    url,
  });
  await assert.rejects(
    reloadSameFrame(h.config),
    /replacement loader superseded/,
  );
  assert.equal(h.stopped(), 1);
});
