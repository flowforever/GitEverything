// Use the actual RepositoryView with synthetic tracked files; this is a partial renderer subcheck, not historical admission. Reuse the existing fixture build.
export async function checkRepositoryRailResize({
  assert,
  evaluate,
  send,
  until,
  fixture,
  delay,
  evidence,
}) {
  for (const [layout, palette, width, height] of [
    ["vertical", "light", 1440, 900],
    ["compact", "dark", 1024, 768],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", {
      url:
        fixture +
        `?docs=1&history-scroll=1&rail-resize=1&rail-navigation=1&mode=changes&layout=${layout}&palette=${palette}`,
    });
    const select = (sel) =>
      `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getClientRects().length && !e.closest("[inert]") && e.getBoundingClientRect().height>0)`;
    const metric = async (sel) =>
      evaluate(
        `(()=>{const e=${select(sel)};if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom,scroll:e.scrollTop,max:e.scrollHeight-e.clientHeight,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),val:e.getAttribute("aria-valuenow"),min:e.getAttribute("aria-valuemin"),lim:e.getAttribute("aria-valuemax")}})()`,
      );
    async function click(sel) {
      const a = await until(() => metric(sel), sel, 4000);
      assert.ok(a.hit, JSON.stringify({ sel, a }));
      const x = a.x + a.w / 2,
        y = a.y + a.h / 2;
      for (const type of ["mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", {
          type,
          x,
          y,
          button: "left",
          clickCount: 1,
        });
      await delay(180);
    }
    await until(
      () => metric('.repo-workbench-split[data-repo-tab="changes"]'),
      "real repository",
      30000,
    );
    await click('[role="switch"][aria-label="All files"]');
    await until(() => metric("[data-inventory-path]"), "inventory", 10000);

    const folder =
      '[data-inventory-path="src/"] button, [data-inventory-path="src"] button';
    const folderExpanded = await evaluate(
      `(()=>{const e=${select(folder)};return e?.getAttribute('aria-expanded')})()`,
    );
    if (folderExpanded === "false") await click(folder);
    for (let i = 1; i <= 10; i++) {
      const p = `src/fixture-${String(i).padStart(3, "0")}.ts`;
      const sel = `[data-inventory-path="${p}"] button`;
      await click(sel);
    }
    const opened = '[role="separator"][aria-label="Resize Opened Files"]',
      commit = '[role="separator"][aria-label="Resize Commit form"]';
    const body = async (sel) => {
      const id = await evaluate(
        `(()=>{const e=${select(sel)};return e?.getAttribute("aria-controls")})()`,
      );
      return "[id=" + JSON.stringify(id) + "]";
    };
    const tree =
      '[data-repository-changes-panel] [class*="review-file-tree"][class*="overflow-auto"]';
    await click('button[aria-label="Commit"]');
    const oBody = await body(opened),
      cBody = await body(commit);
    async function state() {
      return {
        opened: await metric(opened),
        commit: await metric(commit),
        o: await metric(oBody),
        c: await metric(cBody),
        tree: await metric(tree),
      };
    }
    async function drag(sel, dy) {
      const a = await metric(sel);
      assert.ok(a.hit, JSON.stringify(a));
      const x = a.x + a.w / 2,
        y = a.y + a.h / 2;
      await send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button: "left",
        buttons: 1,
        clickCount: 1,
      });
      for (let j = 1; j <= 4; j++)
        await send("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x,
          y: y + (dy * j) / 4,
          button: "left",
          buttons: 1,
        });
      await send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x,
        y: y + dy,
        button: "left",
        clickCount: 1,
      });
      await delay(300);
    }
    const pre = await state();
    console.log("INITIAL", layout, palette, pre);
    assert.ok(
      pre.o.max > 0 && pre.tree.max > 0 && pre.commit.hit && pre.opened.hit,
    );
    await drag(opened, -80);
    const post = await state();
    console.log("OPEN +80", post);
    assert.ok(
      post.o.h >= pre.o.h + 75 &&
        post.tree.h <= pre.tree.h - 75 &&
        Math.abs(post.c.h - pre.c.h) < 2,
    );
    await drag(opened, 65);
    const shrunk = await state();
    console.log("OPEN -65", shrunk);
    assert.ok(shrunk.o.h <= post.o.h - 60);
    await drag(commit, -90);
    const taller = await state();
    console.log("COMMIT +90", taller);
    assert.ok(
      taller.c.h >= shrunk.c.h + 85 && taller.tree.h <= shrunk.tree.h - 85,
    );
    await drag(commit, 125);
    const shorter = await state();
    console.log("COMMIT -125", shorter);
    assert.ok(shorter.c.h <= taller.c.h - 120);

    async function key(name, code) {
      await send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key: name,
        code: name,
        windowsVirtualKeyCode: code,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: name,
        code: name,
        windowsVirtualKeyCode: code,
      });
      await delay(300);
    }
    async function focus(sel) {
      const a = await metric(sel);
      assert.ok(a.hit, JSON.stringify({ sel, a }));
      const x = a.x + a.w / 2,
        y = a.y + Math.min(a.h / 2, 20);
      for (const type of ["mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", {
          type,
          x,
          y,
          button: "left",
          clickCount: 1,
        });
      await delay(200);
    }
    const scrolled = await state();
    await focus(tree);
    await key("PageDown", 34);
    const treeScrolled = await state();
    console.log("TREE PAGE DOWN", treeScrolled);
    assert.ok(treeScrolled.tree.scroll > scrolled.tree.scroll);
    assert.equal(treeScrolled.o.scroll, scrolled.o.scroll);
    assert.equal(treeScrolled.c.scroll, scrolled.c.scroll);
    await drag(commit, 100);
    const compactCommit = await state();
    // Directly testing actual native scroll containers (DOM scroll, not wheel).
    for (const sel of [oBody, tree, cBody]) {
      const before = await state();
      const change = await evaluate(
        `(()=>{const e=${select(sel)};e.scrollTop=0;e.scrollTop=e.scrollHeight;return e.scrollTop})()`,
      );
      await delay(150);
      const after = await state();
      console.log("SCROLL CONTAINER", sel, change, after);
      assert.ok(change > 0);
      const k = sel === oBody ? "o" : sel === cBody ? "c" : "tree";
      for (const other of ["o", "c", "tree"])
        if (other !== k)
          assert.equal(after[other].scroll, before[other].scroll);
    }
    await click('button[aria-label="Commit"]');
    assert.equal(await metric(commit), null);
    await click('button[aria-label="Commit"]');
    const restored = await state();
    assert.ok(Math.abs(restored.c.h - compactCommit.c.h) < 2);
    const openedButton = await evaluate(
      `(()=>{const e=[...document.querySelectorAll('button[aria-expanded]')].find(e=>e.clientHeight && e.textContent.trim().startsWith('Opened Files'));e.dataset.testOpenedToggle='true';return '[data-test-opened-toggle]'})()`,
    );
    await click(openedButton);
    assert.equal(await metric(opened), null);
    await click(openedButton);
    assert.ok(Math.abs((await state()).o.h - restored.o.h) < 2);
    const final = await state();
    console.log("RESTORED", final);
    await focus(opened);
    await key("End", 35);
    await focus(commit);
    await key("End", 35);
    await delay(400);
    const extreme = await state();
    console.log("EXTREME BOTH MAX", extreme);
    assert.ok(
      extreme.tree.h >= 64 &&
        extreme.o.h >= 40 &&
        extreme.c.b <= height &&
        extreme.o.b <= height &&
        extreme.opened.hit &&
        extreme.commit.hit,
    );
    await focus(commit);
    await key("Home", 36);
    await focus(opened);
    await key("Home", 36);
    await delay(400);
    const bothMin = await state();
    assert.ok(
      bothMin.o.h >= 39 &&
        bothMin.o.h <= 42 &&
        bothMin.c.h >= 39 &&
        bothMin.c.h <= 42 &&
        bothMin.tree.h >= 64,
    );

    assert.ok(final.tree.h > 40 && final.c.b <= height && final.o.b <= height);
    // Actual work-tab controls, native checkout proof via isolated synthetic
    // IPC, and real RepositoryView keyed teardown as App does. The Review
    // surface is a fixture placeholder; this checks Repo ownership, not review.
    const repoA = JSON.stringify([
      "repository",
      "/synthetic/orbit-ui/.worktrees/nav",
    ]);
    const repoB = JSON.stringify([
      "repository",
      "/synthetic/orbit-other/.worktrees/nav",
    ]);
    const reviewId = JSON.stringify(["git.example.test", "demo/orbit-ui", 42]);
    const tabSelector = (id) =>
      `[data-work-tab=${JSON.stringify(id)}][role="tab"]`;
    const repoMarker = (id) =>
      `[data-rail-navigation-repo=${JSON.stringify(id)}]`;
    async function switchRepo(id) {
      await click(tabSelector(id));
      await until(
        () => metric(repoMarker(id)),
        "exact repository tab selected",
        10000,
      );
      await until(
        () => metric('.repo-workbench-split[data-repo-tab="changes"]'),
        "actual repository mounted",
        10000,
      );
    }
    async function reopenSections() {
      const all = '[role="switch"][aria-label="All files"]';
      await until(() => metric(all), "repository inventory switch", 10000);
      if (
        (await evaluate(
          `(()=>{const e=${select(all)};return e?.getAttribute('aria-checked')})()`,
        )) === "false"
      )
        await click(all);
      await until(() => metric("[data-inventory-path]"), "inventory", 10000);
      const expanded = await evaluate(
        `(()=>{const e=${select(folder)};return e?.getAttribute('aria-expanded')})()`,
      );
      if (expanded === "false") await click(folder);
      for (let i = 1; i <= 10; i++) {
        const p = `src/fixture-${String(i).padStart(3, "0")}.ts`;
        await click(`[data-inventory-path=${JSON.stringify(p)}] button`);
      }
      if (!(await metric(commit))) await click('button[aria-label="Commit"]');
      return {
        o: await metric(await body(opened)),
        c: await metric(await body(commit)),
      };
    }
    async function sizesNow() {
      return {
        o: (await metric(await body(opened))).h,
        c: (await metric(await body(commit))).h,
      };
    }
    const same = (a, b) => Math.abs(a.o - b.o) < 2 && Math.abs(a.c - b.c) < 2;
    await drag(opened, -48);
    await drag(commit, -72);
    const chosenA = await sizesNow();
    await switchRepo(repoB);
    await reopenSections();
    await focus(opened);
    await key("Home", 36);
    await focus(commit);
    await key("Home", 36);
    await drag(opened, -24);
    await drag(commit, -40);
    const chosenB = await sizesNow();
    assert.ok(!same(chosenA, chosenB), JSON.stringify({ chosenA, chosenB }));
    await click(tabSelector(reviewId));
    await until(
      () =>
        evaluate(
          `!!document.querySelector(${JSON.stringify(`[data-rail-navigation-away=${JSON.stringify(reviewId)}]`)})`,
        ),
      "exact review selected (repository removed)",
      10000,
    );
    assert.equal(await metric(opened), null);
    assert.equal(await metric(commit), null);
    await switchRepo(repoA);
    await reopenSections();
    const returnedA = await sizesNow();
    assert.ok(same(returnedA, chosenA), JSON.stringify({ chosenA, returnedA }));
    await switchRepo(repoB);
    await reopenSections();
    const returnedB = await sizesNow();
    assert.ok(same(returnedB, chosenB), JSON.stringify({ chosenB, returnedB }));
    evidence(
      "GE-APP-003",
      "repository-rail-section-heights-remembered-by-checkout-across-work-tabs",
      `${layout}/${palette}/${width}x${height}`,
    );
    evidence(
      "GE-APP-003",
      "repository-rail-vertical-separators-pointer-collapse-clamp-and-scroll-containers",
      `${layout}/${palette}/${width}x${height}`,
    );
  }
}
