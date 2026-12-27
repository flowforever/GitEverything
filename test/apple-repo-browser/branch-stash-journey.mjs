// Actual main-workspace BranchSwitcher, StashesDialog and working file
// context menu. Synthetic Git IPC is strict and records exact effects; actual
// Git checkout/index/filesystem effects require the independent native lane.
import assert from "node:assert/strict";

export async function verifyBranchStashJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const repo = "/synthetic/orbit-ui";
  const startTip = "a13b92e".padEnd(40, "1");
  const nextTip = "feed1234".padEnd(40, "7");
  const stashSha = "5a5a55aa".padEnd(40, "8");
  const one = "src/navigation/resolve.ts";
  const other = "src/navigation/source-map.ts";
  const row = (name) => '[data-row="unstaged:' + name + '"]';
  const dialog = '[role="dialog"]';
  const calls = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureBranchStashCalls??"[]")',
    );
  const reads = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureBranchStashReads??"[]")',
    );
  const state = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureBranchStashRead??"{}")',
    );
  const dialogHas = (text) =>
    `[...document.querySelectorAll(${JSON.stringify(dialog)})].some(e=>e.innerText.includes(${JSON.stringify(text)}))`;
  const exists = (selector) =>
    `!!document.querySelector(${JSON.stringify(selector)})`;
  const checkCalls = async (expected) => {
    const actual = await calls();
    assert.deepEqual(
      actual.map((x) => [x.command, x.outcome]),
      expected,
    );
    assert.ok(actual.every((x) => x.payload.repoPath === repo));
    return actual;
  };
  const waitState = (pred, what) =>
    until(async () => pred(await state()), what);
  const actualClick = async (
    css,
    text,
    pointerButton = "left",
    allowHeld = false,
  ) => {
    const point = await until(
      () =>
        evaluate(`(() => {
      const nodes=[...document.querySelectorAll(${JSON.stringify(css)})];
      const el=nodes.find(e=>${text ? "(e.innerText.trim()===" + JSON.stringify(text) + ' || [...e.querySelectorAll("span")].some(s=>s.innerText.trim()===' + JSON.stringify(text) + "))" : "true"});
      if(!el||(!${allowHeld}&&(el.disabled||el.getAttribute("aria-disabled")==="true")))return null;
      el.scrollIntoView({block:"nearest",inline:"nearest"});
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);
      return r.width>0&&r.height>0&&hit&&(el.contains(hit)||(${allowHeld}&&hit.contains(el)))?{x,y}:null;
    })()`),
      "visible branch/stash control " + (text || css),
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: pointerButton,
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: pointerButton,
      clickCount: 1,
      ...point,
    });
  };
  const button = (text, allowHeld = false) =>
    actualClick(dialog + " button", text, "left", allowHeld);
  const closeDialog = async () => {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await until(
      () => evaluate("!document.querySelector('[role=dialog]')"),
      "real dialog closed",
    );
  };
  const openBranch = async (name) => {
    await actualClick(".ge-repo-toolbar button", name);
    await until(
      () =>
        evaluate(
          "!!document.querySelector('input[placeholder=\"Filter branches\"]')",
        ),
      "real branch picker",
    );
  };
  const selectNext = async () => {
    await openBranch("feat/nav");
    await actualClick('button[data-row="feat/next"]');
    await until(
      () =>
        evaluate(
          `${dialogHas("You have changes in progress")} && ${dialogHas("Bring your uncommitted changes along to feat/next")}`,
        ),
      "real dirty switch choice names exact target",
    );
  };
  const workingRows = (present) =>
    `(${present.map((p) => exists(row(p))).join(" && ") || "true"}) && ${
      [one, other]
        .filter((p) => !present.includes(p))
        .map((p) => "!" + exists(row(p)))
        .join(" && ") || "true"
    }`;
  const sameDirty = async (before) => {
    assert.deepEqual((await state()).entries, before);
    await until(
      () => evaluate(workingRows([one, other])),
      "original working file rows visible",
    );
  };
  const openStashes = async () => {
    await openBranch("feat/next");
    await actualClick("button", "View stashes (1)…");
    await until(
      () =>
        evaluate(
          `${dialogHas("Stashes")} && ${exists('[data-stash="' + stashSha + ':0"]')} && ${dialogHas("E2E exact stash")}`,
        ),
      "actual Stashes UI exact stable stash identity",
    );
    await until(async () => {
      const read = await reads();
      return (
        read.some(
          (x) =>
            x.command === "git_orphaned_stash_files" &&
            x.payload.sha === stashSha &&
            x.payload.repoPath === repo,
        ) &&
        read.some(
          (x) =>
            x.command === "git_orphaned_stash_file_diff" &&
            x.payload.sha === stashSha &&
            x.payload.filePath === one,
        ) &&
        (await evaluate(dialogHas("resolvePackage")))
      );
    }, "actual SHA-addressed stash file list/diff");
  };

  for (const [layout, palette, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
  ]) {
    const variant = layout + "/" + palette;
    const url =
      fixture +
      `?mode=changes&docs=1&branch-stash-e2e=1&layout=${layout}&palette=${palette}`;
    try {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await until(
        async () => {
          const s = await state();
          return (
            s.head?.name === "feat/nav" &&
            s.worktrees?.some((w) => w.path === repo && w.isMain) &&
            (await evaluate(
              `location.href===${JSON.stringify(url)} && ${workingRows([one, other])}`,
            ))
          );
        },
        "actual dirty main workspace",
        30000,
      );
      const initial = await state();
      assert.equal(initial.head.oid, startTip);
      await actualClick(row(one));
      await selectNext();
      await button("Cancel");
      await until(
        () => evaluate(`!${dialogHas("You have changes in progress")}`),
        "dirty switch cancelled",
      );
      await checkCalls([]);
      assert.equal((await state()).head.oid, startTip);
      await sameDirty(initial.entries);
      await selectNext();
      await button("Bring changes");
      await until(
        () =>
          evaluate(
            `${dialogHas("Bringing changes didn't work")} && ${dialogHas("git would overwrite them")} && ${dialogHas("Reapply is set")}`,
          ),
        "actual checkout refusal shows recovery hint and no repeatable Bring",
      );
      let trace = await checkCalls([["git_checkout_branch", "dirty-refused"]]);
      assert.deepEqual(trace[0].payload, { repoPath: repo, name: "feat/next" });
      assert.equal(trace[0].state.head.oid, startTip);
      assert.deepEqual(trace[0].state.entries, initial.entries);
      assert.equal(
        await evaluate(
          `[...document.querySelectorAll(${JSON.stringify(dialog + " button")})].some(e=>e.innerText.trim()==="Bring changes"&&(e.disabled||e.getAttribute("aria-disabled")==="true"))`,
        ),
        true,
      );
      await button("Bring changes", true);
      await checkCalls([["git_checkout_branch", "dirty-refused"]]);
      await button("Stash and switch");
      await waitState(
        (s) =>
          s.head.name === "feat/next" &&
          s.head.oid === nextTip &&
          s.worktrees[0].head === nextTip,
        "actual new exact branch and main Worktree refresh",
      );
      trace = await checkCalls([
        ["git_checkout_branch", "dirty-refused"],
        ["git_switch_autostash", "reapplied"],
      ]);
      assert.deepEqual(trace[1].payload, {
        repoPath: repo,
        name: "feat/next",
        remote: null,
        reapply: true,
      });
      await sameDirty(initial.entries);
      assert.equal(
        (await state()).stashes.length,
        0,
        "successful reapply did not leave a synthetic stale stash",
      );
      evidence(
        "GE-GIT-003",
        "real-dirty-branch-cancel-refused-bring-and-explicit-reapply",
        variant,
      );

      await openBranch("feat/next");
      await actualClick("button", "Stash all changes…");
      await until(
        () => evaluate(dialogHas("Stash all changes?")),
        "actual stash confirmation",
      );
      await button("Stash changes");
      await waitState(
        (s) => s.entries.length === 0 && s.stashes[0]?.sha === stashSha,
        "actual stash count and clean checkout state",
      );
      await until(
        () => evaluate(workingRows([])),
        "working changes disappear after actual stash",
      );
      const branchTrace = [
        ["git_checkout_branch", "dirty-refused"],
        ["git_switch_autostash", "reapplied"],
        ["git_stash_all", "stashed"],
      ];
      trace = await checkCalls(branchTrace);
      assert.deepEqual(trace[2].payload, { repoPath: repo });
      await openStashes();
      await actualClick('button[aria-label="Apply stash@{0}"]');
      await until(
        () =>
          evaluate(
            `${dialogHas("Apply stash@{0}?")} && ${dialogHas("leaves it in the stash list")}`,
          ),
        "actual apply confirmation distinguishes retained stash",
      );
      await button("Cancel");
      await until(
        () => evaluate(`!${dialogHas("Apply stash@{0}?")}`),
        "closing nested Apply confirmation",
      );
      await checkCalls(branchTrace);
      await actualClick('button[aria-label="Apply stash@{0}"]');
      await until(
        () => evaluate(dialogHas("Apply stash@{0}?")),
        "second exact apply confirmation",
      );
      await button("Apply stash");
      await waitState(
        (s) => s.entries.length === 2 && s.stashes[0]?.sha === stashSha,
        "actual apply restores work but retains stash identity",
      );
      trace = await checkCalls([
        ...branchTrace,
        ["git_stash_apply", "applied"],
      ]);
      assert.deepEqual(trace[3].payload, {
        repoPath: repo,
        index: 0,
        pop: false,
      });
      assert.deepEqual(trace[3].state.entries, initial.entries);
      await closeDialog();
      await sameDirty(initial.entries);

      await openBranch("feat/next");
      await actualClick("button", "Discard all changes…");
      await until(
        () =>
          evaluate(
            `${dialogHas("Discard all changes?")} && ${dialogHas("All uncommitted changes are discarded")}`,
          ),
        "actual destructive confirmation",
      );
      await button("Cancel");
      await until(
        () => evaluate(`!${dialogHas("Discard all changes?")}`),
        "cancel discard",
      );
      await checkCalls([...branchTrace, ["git_stash_apply", "applied"]]);
      await sameDirty(initial.entries);
      await openBranch("feat/next");
      await actualClick("button", "Discard all changes…");
      await until(
        () => evaluate(dialogHas("Discard all changes?")),
        "actual second discard confirmation",
      );
      await button("Discard all");
      await waitState(
        (s) => s.entries.length === 0 && s.stashes[0]?.sha === stashSha,
        "discard confirmed; stash still retained",
      );
      await until(
        () => evaluate(workingRows([])),
        "actual clean working rows after discard",
      );
      trace = await checkCalls([
        ...branchTrace,
        ["git_stash_apply", "applied"],
        ["git_discard_all", "discarded"],
      ]);
      assert.deepEqual(trace[4].payload, { repoPath: repo });
      await openStashes();
      await actualClick('button[aria-label="Pop stash@{0}"]');
      await until(
        () =>
          evaluate(
            `${dialogHas("Pop stash@{0}?")} && ${dialogHas("removes it from the stash list")}`,
          ),
        "real Pop confirmation",
      );
      await button("Pop stash");
      await waitState(
        (s) => s.entries.length === 2 && s.stashes.length === 0,
        "actual Pop restores work and removes precise stash",
      );
      trace = await checkCalls([
        ...branchTrace,
        ["git_stash_apply", "applied"],
        ["git_discard_all", "discarded"],
        ["git_stash_apply", "popped"],
      ]);
      assert.deepEqual(trace[5].payload, {
        repoPath: repo,
        index: 0,
        pop: true,
      });
      assert.deepEqual(trace[5].state.entries, initial.entries);
      await closeDialog();
      await sameDirty(initial.entries);
      evidence(
        "GE-GIT-004",
        "real-stash-sha-preview-apply-retain-discard-cancel-and-pop",
        variant,
      );

      // File-specific discard is exact, unlike the whole-tree action. The
      // same folder's other file must remain visible and unchanged.
      await actualClick(row(one));
      await actualClick(row(one), undefined, "right");
      await actualClick('[role="menuitem"]', "Discard changes…");
      await until(
        () =>
          evaluate(
            `${dialogHas("Discard changes?")} && ${dialogHas(one)} && ${dialogHas("This cannot be undone")}`,
          ),
        "real exact selected file discard confirmation",
      );
      await button("Discard");
      await waitState(
        (s) => s.entries.length === 1 && s.entries[0].path === other,
        "actual one-file discard only",
      );
      await until(
        () => evaluate(workingRows([other])),
        "untargeted working file remains visible",
      );
      trace = await checkCalls([
        ...branchTrace,
        ["git_stash_apply", "applied"],
        ["git_discard_all", "discarded"],
        ["git_stash_apply", "popped"],
        ["git_discard_paths", "discarded-one"],
      ]);
      assert.deepEqual(trace[6].payload, {
        repoPath: repo,
        paths: [{ path: one, untracked: false }],
      });
      assert.deepEqual(trace[6].state.entries, [
        initial.entries.find((e) => e.path === other),
      ]);
      assert.equal((await state()).head.oid, nextTip);
      evidence(
        "GE-GIT-004",
        "real-discard-selected-file-exact-ipc-keeps-sibling",
        variant,
      );
    } catch (error) {
      const snapshot = await evaluate(
        `(() => ({url:location.href,calls:JSON.parse(document.documentElement?.dataset.fixtureBranchStashCalls??"[]"),reads:JSON.parse(document.documentElement?.dataset.fixtureBranchStashReads??"[]"),state:JSON.parse(document.documentElement?.dataset.fixtureBranchStashRead??"{}"),body:document.body?.innerText.slice(0,3000)}))()`,
      ).catch(() => null);
      console.error("Branch/stash journey failed:", JSON.stringify(snapshot));
      throw error;
    }
  }
}
