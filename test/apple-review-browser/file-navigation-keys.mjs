import assert from "node:assert/strict";

// Actual CDP keyboard/mouse input on the production Review shell. No
// synthetic DOM events, direct action dispatch or product store writes.
export async function verifyFileNavigationKeys({
  fixture,
  send,
  evaluate,
  until,
}) {
  const group = '[role="group"][aria-label="File navigation"]';
  const current = () =>
    evaluate(
      `document.querySelector('[data-review-flow-path][data-flow-current=true]')?.dataset.reviewFlowPath`,
    );
  const expectFile = (path) =>
    until(async () => (await current()) === path, `exact current file ${path}`);
  const keyCodes = {
    Tab: 9,
    ArrowLeft: 37,
    ArrowUp: 38,
    ArrowRight: 39,
    ArrowDown: 40,
    Escape: 27,
  };
  async function key(key, modifiers = 0) {
    const params = {
      key,
      ...(key === " " ? { text: " " } : {}),
      code: key === " " ? "Space" : key,
      windowsVirtualKeyCode: key === " " ? 32 : keyCodes[key],
      modifiers,
    };
    await send("Input.dispatchKeyEvent", { type: "keyDown", ...params });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...params });
  }
  async function click(selector) {
    const point = await evaluate(
      `(() => {const nodes=[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.getBoundingClientRect().width&&e.getBoundingClientRect().height); if(nodes.length!==1)return {count:nodes.length};const e=nodes[0],r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
    );
    assert.ok(
      point?.x && point?.y,
      `unique visible ${selector}: ${JSON.stringify(point)}`,
    );
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", {
        type,
        ...point,
        button: "left",
        clickCount: 1,
      });
    }
  }
  const order = [
    "src/components/FileHeader.tsx",
    "src/navigation/resolve.ts",
    "src/navigation/snapshot.ts",
    "README.md",
  ];
  for (const [layout, theme, width, height] of [
    ["vertical", "light", 1440, 900],
    ["compact", "dark", 1440, 900],
    ["horizontal", "light", 1440, 900],
    ["compact", "dark", 1024, 768],
  ]) {
    const url =
      fixture + `?mode=design-diff&layout=${layout}&theme=${theme}&docs=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && document.getElementById("root")?.dataset.fixtureInit==="ready" && !!document.querySelector("[data-mr-review-scroller] tr[data-line]")`,
        ),
      "real MR diff",
      30000,
    );
    if (
      !(await evaluate(
        `!!document.querySelector(${JSON.stringify(group)})?.getBoundingClientRect().width`,
      ))
    ) {
      await click('button[aria-label="Expand file list"]');
    }
    await until(
      () =>
        evaluate(
          `!!document.querySelector(${JSON.stringify(group)})?.getBoundingClientRect().width && document.querySelector(${JSON.stringify(group)})?.tabIndex===0`,
        ),
      "focusable file navigation group",
    );
    const groupGeometry = () =>
      evaluate(
        `(() => {const r=document.querySelector(${JSON.stringify(group)}).getBoundingClientRect();return {width:r.width,height:r.height};})()`,
      );
    const idleGeometry = await groupGeometry();
    assert.equal(
      await evaluate(
        `(() => { const nav=document.querySelector(${JSON.stringify(group)}); return !!nav?.closest("[data-review-file-header]") && ["Previous changed file","Next changed file","Back in file history","Forward in file history"].every(label=>[...document.querySelectorAll("button")].filter(e=>e.getAttribute("aria-label")===label && !e.closest("[inert]")).length===1); })()`,
      ),
      true,
      "one file-navigation group in active file header",
    );
    // Enter through the actual tab order rather than invoking element.focus().
    for (
      let i = 0;
      i < 100 &&
      !(await evaluate(
        `document.activeElement?.matches(${JSON.stringify(group)})`,
      ));
      i++
    )
      await key("Tab");
    const focused = () =>
      evaluate(`document.activeElement?.matches(${JSON.stringify(group)})`);
    assert.equal(
      await focused(),
      true,
      `Tab reaches local file navigation: ${layout}/${width}`,
    );
    assert.deepEqual(
      await groupGeometry(),
      idleGeometry,
      "focus must not resize the toolbar",
    );
    assert.ok(
      await evaluate(
        `(() => {const s=getComputedStyle(document.activeElement);return s.outlineStyle==="solid" && parseFloat(s.outlineWidth)>=2})()`,
      ),
      "visible keyboard focus outline",
    );
    let previous = await current();
    assert.ok(order.includes(previous), `exact fixture selection: ${previous}`);
    while (previous !== order[0]) {
      const expected = order[order.indexOf(previous) - 1];
      await key("ArrowUp");
      await expectFile(expected);
      assert.equal(await focused(), true);
      previous = expected;
    }
    await key("ArrowUp");
    assert.equal(await current(), order[0]);
    await key("ArrowDown");
    await expectFile(order[1]);
    await key("ArrowLeft");
    await expectFile(order[0]);
    assert.equal(await focused(), true);
    await key("ArrowRight");
    await expectFile(order[1]);
    assert.equal(await focused(), true);
    await key("ArrowDown");
    await expectFile(order[2]);
    await key("ArrowUp");
    await expectFile(order[1]);
    assert.equal(await focused(), true);
    await key("ArrowDown", 8);
    assert.equal(await current(), order[1]); // Shift+Down is not navigation.
    const backPoint = await evaluate(
      `(() => {const r=document.querySelector('button[aria-label="Back in file history"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        ...backPoint,
        button: "right",
        clickCount: 1,
      });
    await until(
      () =>
        evaluate(
          `document.querySelector('button[aria-label="Back in file history"]')?.getAttribute("aria-expanded")==="true"`,
        ),
      "right-click history popover",
    );
    assert.equal(await current(), order[1]);
    assert.ok(
      await evaluate(
        `[...document.querySelectorAll('[role="dialog"]')].some(e=>e.textContent.includes("Back history") && e.querySelector("button[title]"))`,
      ),
    );
    await key("Escape");
    await until(
      () =>
        evaluate(
          `document.querySelector('button[aria-label="Back in file history"]')?.getAttribute("aria-expanded")==="false"`,
        ),
      "closed history popover",
    );
    console.log(
      "GE_RENDERER_CHECK " +
        JSON.stringify({
          id: "GE-DIF-007",
          check: "active-header-file-controls-and-right-click-history",
          variant: `${layout}/${theme}/${width}`,
        }),
    );

    await click('input[aria-label="Filter files by path"]');
    await send("Input.insertText", { text: "src" });
    await key("ArrowLeft");
    assert.equal(await evaluate("document.activeElement?.selectionStart"), 2);
    await key("ArrowRight");
    assert.deepEqual(
      await evaluate(
        `({active:document.activeElement?.getAttribute("aria-label"),value:document.activeElement?.value,offset:document.activeElement?.selectionStart})`,
      ),
      { active: "Filter files by path", value: "src", offset: 3 },
    );
    assert.equal(await current(), order[1]);
    await key(" ");
    assert.equal(await evaluate("document.activeElement.value"), "src ");
    assert.equal(await current(), order[1]);
    await key("Escape");
    assert.equal(await current(), order[1]);
    const folder = '[role="treeitem"][aria-label="src"]';
    // Clicking the folder and Left/Right manipulate only the independent tree.
    await click(folder);
    let expanded = await evaluate(
      `document.querySelector(${JSON.stringify(folder)})?.getAttribute("aria-expanded")`,
    );
    await key(expanded === "true" ? "ArrowLeft" : "ArrowRight");
    assert.equal(
      await evaluate(
        `document.querySelector(${JSON.stringify(folder)})?.getAttribute("aria-expanded")`,
      ),
      expanded === "true" ? "false" : "true",
    );
    assert.equal(await current(), order[1]);
    // Narrow panes may select the app's existing split fallback. On the three
    // wide layouts require real glyph caret movement on BOTH rendered sides.
    if (width >= 1440) {
      for (const side of ["old", "new"]) {
        const point = await evaluate(
          `(() => {let nodes=[...document.querySelectorAll('[data-flow-current=true] .diff-line-${side}-content')];for(const region of nodes){const walk=document.createTreeWalker(region,NodeFilter.SHOW_TEXT);for(let text=walk.nextNode();text;text=walk.nextNode()){if(text.length<4||text.parentElement.closest('button,a,svg'))continue;const range=document.createRange();range.setStart(text,1);range.setEnd(text,2);const r=range.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;if(r.height&&r.top>70&&r.bottom<innerHeight-5&&region.contains(document.elementFromPoint(x,y)))return {x,y}}}return null})()`,
        );
        assert.ok(point, `visible ${side} glyph: ${layout}`);
        for (const type of ["mousePressed", "mouseReleased"])
          await send("Input.dispatchMouseEvent", {
            type,
            ...point,
            button: "left",
            clickCount: 1,
          });
        const read = () =>
          evaluate(
            `(() => {const s=getSelection(),e=s.focusNode?.parentElement;return {side:e?.closest(".diff-line-old-content")?"old":e?.closest(".diff-line-new-content")?"new":null,offset:s.focusOffset,text:s.toString(),collapsed:s.isCollapsed}})()`,
          );
        await until(
          async () => (await read()).side === side,
          `real caret ${side}`,
        );
        const before = await read();
        await key("ArrowRight");
        const moved = await read();
        assert.equal(moved.side, side);
        assert.equal(moved.collapsed, true);
        assert.notEqual(
          moved.offset,
          before.offset,
          "bare arrow moves the actual caret",
        );
        assert.equal(await current(), order[1]);
        await key("ArrowDown");
        assert.equal((await read()).side, side);
        assert.equal(await current(), order[1]);
        await key("ArrowRight", 8);
        const selected = await read();
        assert.equal(selected.side, side);
        assert.equal(selected.collapsed, false);
        assert.ok(selected.text.length);
        assert.equal(await current(), order[1]);
      }
      // The last readonly code caret selection is genuinely collapsed by a
      // bare arrow. Space must target the actual only changed hunk, not page
      // to another changed file at either boundary.
      await key("ArrowLeft");
      await key(" ");
      const marked = () =>
        evaluate(
          `(() => {const e=document.querySelector('[data-flow-current=true] [data-gd-focus-kind=change]');return e?.closest("tr[data-line]")?.textContent??""})()`,
        );
      await until(
        async () =>
          /workspace = (baseSnapshot|targetSnapshot)/.test(await marked()),
        "exact code hunk focus",
      );
      const hunk = await marked();
      await key(" ");
      await key(" ", 8);
      assert.equal(await marked(), hunk);
      assert.equal(await current(), order[1]);
      console.log(
        "GE_RENDERER_CHECK " +
          JSON.stringify({
            id: "GE-DIF-007",
            check: "actual-code-space-hunk-boundary-no-file-page",
            variant: `${layout}/${theme}`,
          }),
      );
    }
    console.log(
      "GE_RENDERER_CHECK " +
        JSON.stringify({
          id: "GE-DIF-007",
          check: "focused-file-navigation-arrows-tree-filter-caret-precedence",
          variant: `${layout}/${theme}/${width}`,
        }),
    );
    console.log(
      "Real Chromium local file navigation keyboard precedence passed:",
      layout,
      theme,
      width,
    );
  }
  // All Files has unchanged exact-source leaves between changed files.
  // The toolbar arrows skip those leaves for changed-file selection, while
  // history intentionally restores the unchanged source and file-list scope.
  const allUrl =
    fixture +
    "?mode=design-diff&layout=vertical&theme=light&docs=1&rail-demo=1";
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: allUrl });
  await until(
    () =>
      evaluate(
        `location.href===${JSON.stringify(allUrl)} && document.getElementById("root")?.dataset.fixtureInit==="ready" && !!document.querySelector('button[aria-label="File scope: MR changes"]:not([disabled])')`,
      ),
    "real MR source inventory",
    30000,
  );
  const origin = await current();
  assert.ok(order.includes(origin));
  await click('button[aria-label="File scope: MR changes"]');
  await until(
    () =>
      evaluate(
        `!!document.querySelector('button[aria-label="File scope: All files"][aria-pressed=true]')`,
      ),
    "All Files scope",
  );
  await click('button[aria-label="Switch to flat list"]');
  const unchanged = "src/navigation/types.ts";
  await until(
    () =>
      evaluate(`!!document.querySelector('button[data-path="${unchanged}"]')`),
    "exact unchanged tree leaf",
  );
  await click(`button[data-path="${unchanged}"]`);
  await expectFile(unchanged);
  for (
    let i = 0;
    i < 100 &&
    !(await evaluate(
      `document.activeElement?.matches(${JSON.stringify(group)})`,
    ));
    i++
  )
    await key("Tab");
  assert.equal(
    await evaluate(`document.activeElement?.matches(${JSON.stringify(group)})`),
    true,
  );
  await key("ArrowUp");
  await expectFile(order[2]); // preceding changed snapshot.ts
  await key("ArrowLeft");
  await expectFile(unchanged);
  await key("ArrowDown");
  await expectFile(order[3]); // skips unchanged workspace.ts and AGENTS.md
  await key("ArrowLeft");
  await expectFile(unchanged);
  await key("ArrowRight");
  await expectFile(order[3]);
  await key("ArrowLeft");
  await expectFile(unchanged);
  // Back to the previous file selected before the unchanged visit. Scope may
  // have been explicitly toggled on that visit; assert exact retention.
  await key("ArrowLeft");
  await expectFile(origin);
  assert.equal(
    await evaluate(
      `document.querySelector('button[aria-label="File scope: All files"]')?.getAttribute("aria-pressed")`,
    ),
    "true",
  );
  await key("ArrowRight");
  await expectFile(unchanged);
  assert.equal(
    await evaluate(
      `document.querySelector('button[aria-label="File scope: All files"]')?.getAttribute("aria-pressed")`,
    ),
    "true",
  );
  console.log(
    "GE_RENDERER_CHECK " +
      JSON.stringify({
        id: "GE-DIF-007",
        check: "all-files-arrow-skips-unchanged-and-history-restores-source",
        variant: "vertical/light",
      }),
  );
  // Separate exact Markdown comparison with two changed paragraphs.
  const url =
    fixture +
    "?mode=design-diff&layout=vertical&theme=light&docs=1&prefs-demo=1";
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url });
  await until(
    () =>
      evaluate(
        `location.href===${JSON.stringify(url)} && document.getElementById("root")?.dataset.fixtureInit==="ready" && !!document.querySelector('button[data-path="README.md"]')`,
      ),
    "real Markdown fixture",
    30000,
  );
  await click('input[aria-label="Filter files by path"]');
  await send("Input.insertText", { text: "README.md" });
  await until(
    () =>
      evaluate(
        `(() => { const e=document.querySelector('button[data-path="README.md"]'); if(!e)return false;const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)); })()`,
      ),
    "exact filtered README row",
  );
  await click('button[data-path="README.md"]');
  await expectFile("README.md");
  await until(
    () =>
      evaluate(
        "!!document.querySelector('[data-flow-current=true] [data-markdown-comparison] [data-markdown-change]')",
      ),
    "rendered Markdown diff",
  );
  for (const side of ["old", "new"]) {
    const point = await evaluate(
      `(() => {const nodes=[...document.querySelectorAll('[data-flow-current=true] [data-markdown-text-region="${side}"][data-markdown-change]')];for(const region of nodes){const walk=document.createTreeWalker(region,NodeFilter.SHOW_TEXT);for(let text=walk.nextNode();text;text=walk.nextNode()){if(text.length<4||text.parentElement.closest('button,a,svg'))continue;const range=document.createRange();range.setStart(text,1);range.setEnd(text,2);const r=range.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(r.height&&r.top>70&&r.bottom<innerHeight-5&&region.contains(document.elementFromPoint(x,y)))return {x,y};}}return null})()`,
    );
    assert.ok(point, `visible Markdown ${side} glyph`);
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        ...point,
        button: "left",
        clickCount: 1,
      });
    const caret = () =>
      evaluate(
        `(() => {const s=getSelection();return {side:s.focusNode?.parentElement.closest("[data-markdown-text-region]")?.dataset.markdownTextRegion,offset:s.focusOffset,collapsed:s.isCollapsed}})()`,
      );
    await until(
      async () => (await caret()).side === side,
      `Markdown ${side} caret`,
    );
    const before = await caret();
    await key("ArrowRight");
    const moved = await caret();
    assert.equal(moved.side, side);
    assert.equal(moved.collapsed, true);
    assert.notEqual(moved.offset, before.offset);
    assert.equal(await current(), "README.md");
  }
  // The last real glyph click leaves the readonly comparison focused. Space
  // goes to the next changed paragraph; Shift+Space reverses, never changing
  // the selected file. No programmatic focus or direct navigation action.
  await key(" ");
  await key(" ");
  await until(
    () =>
      evaluate(
        "/second paragraph/.test(document.querySelector('[data-markdown-nav-current]')?.textContent??'')",
      ),
    "Space reaches second Markdown hunk",
  );
  await key(" ", 8);
  await until(
    () =>
      evaluate(
        "/first paragraph/.test(document.querySelector('[data-markdown-nav-current]')?.textContent??'')",
      ),
    "Shift+Space returns to first Markdown hunk",
  );
  assert.equal(await current(), "README.md");
  console.log(
    "GE_RENDERER_CHECK " +
      JSON.stringify({
        id: "GE-DIF-007",
        check: "actual-markdown-both-side-bare-caret-and-space-reverse",
        variant: "vertical/light",
      }),
  );
  console.log(
    "Real Chromium Markdown bare-arrow caret and Space/Shift+Space precedence passed.",
  );
}
