// Actual Worktrees page, Create dialog and exact linked checkout navigation.
// Synthetic transport simulates only native Git outcomes (native verification
// is independent); visible controls and the actual UI store own the journey.
import assert from "node:assert/strict";

export async function verifyWorktreeCreateJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const repo = "/synthetic/orbit-ui";
  const createdPath = "/synthetic/isolated/linked-e2e";
  const branch = "feat/e2e-new";
  const head = "43c42b9".padEnd(40, "1");
  const row = '[data-wt-page-path="' + createdPath + '"]';
  const dialog = '[role="dialog"]';
  const calls = () =>
    evaluate(
      'JSON.parse(document.documentElement.dataset.fixtureWorktreeCreateCalls??"[]")',
    );
  const list = () =>
    evaluate(
      'JSON.parse(document.documentElement.dataset.fixtureWorktreeList??"[]")',
    );
  const active = () =>
    evaluate(
      'document.querySelector("[data-worktree-active-path]")?.dataset.worktreeActivePath',
    );
  const wait = (expr, label) => until(() => evaluate(expr), label);
  const click = async (selector, text) => {
    const point = await until(
      () =>
        evaluate(`(()=>{
      const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>${text ? "e.innerText.trim()===" + JSON.stringify(text) : "true"});
      if (!e || e.disabled || e.getAttribute("aria-disabled")==="true") return null;
      e.scrollIntoView({block:"nearest"});
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return r.width&&r.height&&e.contains(document.elementFromPoint(x,y))?{x,y}:null;
    })()`),
      "visible " + (text || selector),
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...point,
    });
  };
  const input = async (selector, value, replace = false) => {
    await click(selector);
    if (replace) {
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "a",
        code: "KeyA",
        modifiers: 2,
        windowsVirtualKeyCode: 65,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "a",
        code: "KeyA",
        modifiers: 2,
        windowsVirtualKeyCode: 65,
      });
    }
    await send("Input.insertText", { text: value });
    await wait(
      `document.querySelector(${JSON.stringify(selector)}).value===${JSON.stringify(value)}`,
      "typed " + selector,
    );
  };
  const button = (text) => click(dialog + " button", text);
  const cleanPage = async () => {
    await button("Close");
    await wait(
      "!document.querySelector('[role=dialog]')",
      "worktrees dialog closed",
    );
  };
  const exactArgs = {
    repoPath: repo,
    path: createdPath,
    branch,
    newBranch: true,
    baseRef: "release/next",
  };
  for (const [layout, palette, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
  ]) {
    const variant = layout + "/" + palette;
    const url =
      fixture +
      `?docs=1&mode=worktrees&worktree-create-e2e=1&layout=${layout}&palette=${palette}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await wait(
      `location.href===${JSON.stringify(url)} && document.querySelectorAll("[data-wt-page-path]").length===2`,
      "initial main and linked worktree rows",
    );
    assert.equal(await active(), repo);
    const before = await list();
    await click("button", "New worktree");
    await input("#wt-new-branch", branch);
    await button("Cancel");
    await cleanPage();
    assert.deepEqual(await calls(), []);
    assert.deepEqual(await list(), before);
    assert.equal(await active(), repo);
    await click("button", "New worktree");
    await input("#wt-new-branch", branch);
    await click("#wt-base");
    await click('[role="option"]', "release/next");
    await input("#wt-path", createdPath, true);
    await button("Create worktree");
    await wait(
      `document.body.innerText.includes("E2E creation refused") && !!document.querySelector("#wt-new-branch")`,
      "creation error and retained form",
    );
    assert.deepEqual(await calls(), [
      {
        command: "git_worktree_add_user",
        payload: exactArgs,
        outcome: "refused",
      },
    ]);
    assert.deepEqual(await list(), before);
    assert.equal(await active(), repo);
    evidence(
      "GE-WT-001",
      "real-worktree-cancel-and-failed-create-no-phantom-row",
      variant,
    );
    assert.equal(
      await evaluate('document.querySelector("#wt-path").value'),
      createdPath,
    );
    await button("Create worktree");
    await wait(
      `document.querySelector('[role="listbox"][aria-label="Worktrees"]')?.innerText.includes(${JSON.stringify(branch)})`,
      "successful create visible in actual manager",
    );
    await cleanPage();
    await wait(
      `!!document.querySelector(${JSON.stringify(row)})`,
      "created row in worktrees page",
    );
    const after = await list();
    assert.equal(after.length, before.length + 1);
    assert.deepEqual(after.slice(0, before.length), before);
    assert.equal(after.at(-1).head, head);
    assert.equal(after.at(-1).branch, branch);
    assert.deepEqual(await calls(), [
      {
        command: "git_worktree_add_user",
        payload: exactArgs,
        outcome: "refused",
      },
      {
        command: "git_worktree_add_user",
        payload: exactArgs,
        outcome: "created",
      },
    ]);
    await click(row);
    await until(
      async () => (await active()) === createdPath,
      "actual linked checkout landing",
    );
    await wait(
      `document.querySelector(${JSON.stringify(row)})?.disabled && document.querySelector(${JSON.stringify(row)})?.closest("li")?.innerText.includes("Current")`,
      "linked row now current, not reopenable",
    );
    assert.deepEqual((await calls()).at(-1), {
      command: "validate_repo",
      payload: { path: createdPath },
      outcome: "validated",
    });
    assert.ok(
      (await list()).some(
        (w) => w.isMain && w.path === repo && w.head === before[0].head,
      ),
    );
    assert.ok(
      await evaluate(
        `document.querySelector(${JSON.stringify(row)})?.closest("li")?.querySelector('[title="${head}"]')` +
          "!==null",
      ),
    );
    evidence(
      "GE-WT-001",
      "real-create-retry-exact-base-path-and-open-linked-checkout",
      variant,
    );
  }
}
