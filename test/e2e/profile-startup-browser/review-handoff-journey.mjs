import assert from "node:assert/strict";

// Real detached/main production entry points. Synthetic native window return
// event carries the actual snapshot emitted by the live detached MR editor.
export async function verifyReviewHandoffJourney({
  fixture,
  send,
  evaluate,
  until,
  click,
  evidence,
  calls,
  safe,
}) {
  const id = JSON.stringify(["git.example.test", "team/orbit-ui", 142]);
  const draft = "Actual edited unsent MR draft";
  const selector = 'textarea[aria-label="Leave a comment"]';
  const dock = 'button[aria-label="Move to Main Window"]';
  const keyName = "fixture-review-handoff";
  const read = (key) =>
    evaluate(
      `JSON.parse(sessionStorage.getItem(${JSON.stringify(key)})||"null")`,
    );
  const has = (sel) =>
    evaluate(`!!document.querySelector(${JSON.stringify(sel)})`);
  const value = () =>
    evaluate(`document.querySelector(${JSON.stringify(selector)})?.value`);
  const text = () => evaluate("document.body?.innerText??''");
  async function pointer(sel, button = "left") {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e||e.disabled||!e.getClientRects().length)return null;e.scrollIntoView({block:"center",inline:"nearest"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y);return h&&(h===e||e.contains(h))?{x,y}:null})()`,
        ),
      "visible " + sel,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button,
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button,
      clickCount: 1,
      ...point,
    });
  }
  async function key(key, code = key, modifiers = 0, virtual) {
    const detail = {
      key,
      code,
      modifiers,
      ...(virtual
        ? { windowsVirtualKeyCode: virtual, nativeVirtualKeyCode: virtual }
        : {}),
    };
    await send("Input.dispatchKeyEvent", { type: "keyDown", ...detail });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...detail });
  }
  const base = fixture + "?profile=review-handoff&mode=changes";
  await send("Page.navigate", { url: base + "&window=detached" });
  await until(
    async () =>
      (await text()).includes(
        "Resolve workspace packages against the source snapshot",
      ),
    "actual detached MR body",
    120000,
  );
  await until(
    async () =>
      (await calls()).some((c) => c.command === "review_window_ready"),
    "native ready bridge",
  );
  await until(
    async () => (await value()) === "Initial unsent MR draft",
    "hydrated detached draft",
  );
  await pointer(selector);
  await key("a", "KeyA", 2, 65);
  await send("Input.insertText", { text: draft });
  await until(async () => (await value()) === draft, "actual edited MR draft");
  await pointer('[data-review-section="conversation"]');
  await key("w", "KeyW", 2, 87);
  await until(
    async () => (await text()).includes("Close MR window?"),
    "actual close draft confirmation",
  );
  await click("button", "Cancel");
  await until(
    async () => !(await text()).includes("Close MR window?"),
    "cancel keeps editor",
  );
  assert.equal(await read(keyName), null);
  assert.equal(await value(), draft);
  await pointer('[data-review-section="files"]');
  const file = '[role="treeitem"][data-path="src/navigation/snapshot.ts"]';
  await until(() => has(file), "actual exact changed file row");
  await pointer(file);
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(file)})?.getAttribute("aria-selected")==="true"`,
      ),
    "actual selected file row",
  );
  await until(
    async () => (await text()).includes("reviewedValue = 11"),
    "actual selected second file diff",
  );
  await pointer(dock);
  const returned = await until(
    () => read(keyName),
    "actual review window transferable payload",
  );
  assert.equal(returned.dock, true);
  const snap = returned.snapshot;
  assert.equal(snap.document.number, 142);
  assert.equal(snap.document.repoPath, "/synthetic/orbit-ui");
  assert.equal(snap.document.selectedPath, "src/navigation/snapshot.ts");
  assert.equal(snap.document.section, "files");
  assert.deepEqual(snap.drafts, { [id + "|comment"]: draft });
  assert.equal(snap.selectedChat, "fixture-session-reviewed");
  assert.equal(snap.chatSessions.length, 1);
  assert.equal(
    snap.chatSessions[0].nativeSessionId,
    "fixture-native-preserved",
  );
  await safe();
  await send("Page.navigate", { url: base + "&window=main" });
  await until(
    () => has('[data-work-tab="repositories"]'),
    "actual main workspace startup",
    90000,
  );
  await evaluate(
    'window.dispatchEvent(new Event("fixture-deliver-review-return"))',
  );
  await until(
    () =>
      evaluate(
        "document.documentElement.dataset.fixtureReviewDestroyed==='mr-review-fixture'",
      ),
    "main confirms exact review handoff",
    30000,
  );
  await until(
    async () => (await text()).includes("reviewedValue = 11"),
    "main same selected file exact diff",
    30000,
  );
  assert.deepEqual(
    await evaluate(
      "[...document.querySelectorAll('[data-work-tab][aria-selected=true]')].map(e=>e.dataset.workTab)",
    ),
    [id],
  );
  assert.equal(
    await evaluate(
      `[...document.querySelectorAll('[data-work-tab]')].filter(e=>e.dataset.workTab===${JSON.stringify(id)}).length`,
    ),
    1,
  );
  await pointer('#work-mr-panel [data-review-section="conversation"]');
  await until(
    async () => (await value()) === draft,
    "main retained unsent comment draft",
  );
  // The main editor must itself capture the same transferred state when
  // the user opens a new detached window, not merely display a seeded draft.
  await pointer('#work-mr-panel [data-review-section="files"]');
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(file)})?.getAttribute("aria-selected")==="true"`,
      ),
    "main exact file selection retained",
  );
  await pointer(`[data-work-tab=${JSON.stringify(id)}]`, "right");
  await click('[role="menuitem"]', "Open in New Window");
  const recaptured = await until(
    () => read(keyName + "-reopened"),
    "actual main editor re-detach snapshot",
  );
  assert.equal(recaptured.document.section, "files");
  assert.equal(recaptured.document.selectedPath, snap.document.selectedPath);
  assert.deepEqual(recaptured.drafts, snap.drafts);
  assert.equal(recaptured.selectedChat, snap.selectedChat);
  assert.deepEqual(recaptured.chatSessions, snap.chatSessions);
  await until(
    async () =>
      (await calls()).some(
        (c) =>
          c.command === "review_window_show" &&
          c.args?.label === "mr-review-fixture",
      ),
    "actual main relinquished and native show requested",
  );
  assert.equal(
    await evaluate(
      `[...document.querySelectorAll('[data-work-tab]')].filter(e=>e.dataset.workTab===${JSON.stringify(id)}).length`,
    ),
    0,
  );
  await safe();
  // Reopen the captured editor from the synthetic native boot snapshot, then
  // confirm a real close. It must send dock:false and retain the exact draft.
  await send("Page.navigate", { url: base + "&window=detached&reopen=1" });
  await until(
    async () => (await text()).includes("reviewedValue = 11"),
    "re-detached exact selected file",
  );
  await pointer('[data-review-section="conversation"]');
  await until(
    async () => (await value()) === draft,
    "re-detached exact unsent draft",
  );
  await pointer('[data-review-section="conversation"]');
  await key("w", "KeyW", 2, 87);
  await until(
    async () => (await text()).includes("Close MR window?"),
    "actual close confirmation again",
  );
  await click("button", "Close window");
  const closed = await until(async () => {
    const r = await read(keyName);
    return r?.dock === false && r;
  }, "actual confirmed close return snapshot");
  assert.deepEqual(closed.snapshot.drafts, snap.drafts);
  assert.deepEqual(closed.snapshot.chatSessions, snap.chatSessions);
  assert.equal(closed.snapshot.selectedChat, snap.selectedChat);
  await safe();
  evidence(
    "GE-APP-006",
    "actual-detached-mr-close-cancel-dock-selected-file-draft-session",
    "light/1440",
  );
}
