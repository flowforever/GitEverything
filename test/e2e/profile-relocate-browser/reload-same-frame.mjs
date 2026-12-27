import assert from "node:assert/strict";

// A successful Page.reload command only queues navigation. Runtime.evaluate
// immediately afterwards can target the destroyed old execution context.
// Prove the exact replacement document's loader before querying its DOM.
export async function reloadSameFrame({ send, subscribe, until, expectedUrl }) {
  await send("Page.setLifecycleEventsEnabled", { enabled: true });
  const before = (await send("Page.getFrameTree")).frameTree.frame;
  assert.equal(before.url, expectedUrl, "reload must retain exact fixture URL");
  assert.ok(
    before.id && before.loaderId,
    "missing original main-frame identity",
  );
  const navigations = new Map();
  const loaded = new Set();
  const stop = subscribe((event) => {
    if (event.method === "Page.frameNavigated") {
      const frame = event.params.frame;
      if (
        frame.id === before.id &&
        !frame.parentId &&
        frame.loaderId !== before.loaderId
      )
        navigations.set(frame.loaderId, frame.url);
    }
    if (event.method === "Page.lifecycleEvent") {
      const { frameId, loaderId, name } = event.params;
      if (
        frameId === before.id &&
        loaderId !== before.loaderId &&
        name === "DOMContentLoaded"
      )
        loaded.add(loaderId);
    }
  });
  try {
    await send("Page.reload");
    const loaderId = await until(
      () => {
        for (const [loaderId, url] of navigations)
          if (url === expectedUrl && loaded.has(loaderId)) return loaderId;
        return null;
      },
      "new exact main-frame document after actual reload",
      40000,
    );
    const after = (await send("Page.getFrameTree")).frameTree.frame;
    assert.equal(after.id, before.id, "reloaded wrong frame");
    assert.equal(after.url, expectedUrl, "reloaded wrong document");
    assert.equal(after.loaderId, loaderId, "replacement loader superseded");
    assert.notEqual(after.loaderId, before.loaderId, "old loader reused");
    return loaderId;
  } finally {
    stop();
  }
}
