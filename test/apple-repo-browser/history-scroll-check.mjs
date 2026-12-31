// Drive actual RepositoryView from the pinned View history tab. Only the IPC
// responses are synthetic; the real flex ancestors, portals, rails and
// virtualizers own the scroll geometry.
export async function checkHistoryScroll({
  assert,
  evaluate,
  send,
  until,
  fixture,
  delay,
  evidence,
}) {
  const list = ".ge-history-list [data-multiselect]";
  const overview = ".ge-history-overview [data-slot=scroll-area-viewport]";
  const rail = ".ge-commit-detail .ge-file-list-rail";
  const tree = `${rail} [data-review-file-tree-viewport], ${rail} [data-slot=scroll-area-viewport]`;
  const diff = ".ge-commit-detail [data-mr-review-scroller]";
  const firstHash = "a13b92e".padEnd(40, "1");
  const secondHash = "6d1ea77".padEnd(40, "1");
  const firstFile = "src/fixture-001.ts";

  const visible = (selector) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.clientHeight > 0 && e.clientWidth > 0 && !e.closest('[inert]'))`;
  const metric = (selector) =>
    evaluate(
      `(()=>{const e=${visible(selector)};if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left,y:r.top,width:r.width,height:r.height,bottom:r.bottom,top:e.scrollTop,max:e.scrollHeight-e.clientHeight,overflow:getComputedStyle(e).overflowY,body:document.scrollingElement.scrollTop};})()`,
    );
  const box = (selector) =>
    evaluate(
      `(()=>{const e=${visible(selector)};if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})()`,
    );
  const namedBox = (label) =>
    evaluate(
      `(()=>{const e=[...document.querySelectorAll('button')].find(b=>b.getClientRects().length && !b.closest('[inert]') && b.textContent.trim()===${JSON.stringify(label)});if(!e)return null;const r=e.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,hit:e.contains(document.elementFromPoint(x,y))};})()`,
    );
  async function clickAt(point) {
    assert.ok(point, "missing visible hit target");
    if (point.hit !== undefined)
      assert.equal(point.hit, true, "named control must be reachable");
    const { x, y } = point;
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  }
  async function key(key, windowsVirtualKeyCode) {
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      code: key,
      windowsVirtualKeyCode,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code: key,
      windowsVirtualKeyCode,
    });
  }
  async function wheel(selector, amount) {
    const item = await until(() => metric(selector), selector);
    const target = {
      x: item.x + item.width / 2,
      y: item.y + Math.min(30, item.height / 2),
    };
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      ...target,
      deltaX: 0,
      deltaY: amount,
    });
  }
  async function bounding(selector) {
    const item = await until(() => metric(selector), selector);
    assert.ok(
      item.height > 36 &&
        item.max > 100 &&
        ["auto", "scroll"].includes(item.overflow),
      JSON.stringify({ selector, item }),
    );
    assert.ok(
      item.y >= 0 && item.bottom <= height + 1,
      JSON.stringify({ selector, item }),
    );
    return item;
  }
  async function scrollEnd(selector, amount = 20000) {
    await bounding(selector);
    await wheel(selector, amount);
    return until(
      async () => {
        const m = await metric(selector);
        return m && (amount > 0 ? m.top >= m.max - 4 : m.top <= 4) && m;
      },
      "wheel to " + (amount > 0 ? "end " : "start ") + selector,
    );
  }
  async function expectSameScroll(selector, offset) {
    const item = await metric(selector);
    assert.ok(
      item && Math.abs(item.top - offset) <= 4 && item.body === 0,
      JSON.stringify({ selector, offset, item }),
    );
  }
  const selectFile = (hash, path) =>
    until(
      () =>
        evaluate(
          `[...document.querySelectorAll('[data-diff-file-path]')].some(e=>e.clientHeight && !e.closest('[inert]') && e.dataset.diffFilePath===${JSON.stringify(path)} && e.closest('.ge-commit-detail')?.querySelector('[title="Copy full hash"]')?.textContent.trim()===${JSON.stringify(hash.slice(0, 7))})`,
        ),
      "exact selected commit diff " + path,
      30000,
    );

  let height;
  for (const [layout, palette, width, viewHeight, detached] of [
    ["vertical", "light", 1440, 900, false],
    ["compact", "dark", 1024, 768, false],
    ["horizontal", "light", 1440, 900, false],
    ["detached", "dark", 1024, 768, true],
  ]) {
    height = viewHeight;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const url =
      fixture +
      `?docs=1&history-scroll=1&mode=changes&layout=${layout}&palette=${palette}` +
      (detached ? "&detached=1" : "");
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && document.querySelector('.repo-workbench-split[data-repo-tab="changes"]') !== null`,
        ),
      "real repository workspace",
      30000,
    );
    const historyTab = await until(
      () => namedBox("View history"),
      "View history",
    );
    assert.equal(
      historyTab.hit,
      true,
      "View history must be directly reachable in compact chrome",
    );
    await clickAt({ x: historyTab.x, y: historyTab.y });
    await until(
      () =>
        evaluate(
          "!!document.querySelector('.repo-workbench-split[data-repo-tab=history] .ge-history-row')",
        ),
      "History",
    );
    const historyBottom = await scrollEnd(list);
    assert.ok(
      await box('.ge-history-row[data-index="119"]'),
      "last history commit is rendered",
    );
    await scrollEnd(list, -20000);

    await clickAt(
      await until(
        () => box(`.ge-history-row[data-hash="${firstHash}"]`),
        "first commit row",
      ),
    );
    await until(
      () =>
        evaluate(
          "document.querySelectorAll('.ge-history-overview .ge-history-file').length===240",
        ),
      "long commit overview",
    );
    const overviewBottom = await scrollEnd(overview);
    const historyTop = (await metric(list)).top;
    await wheel(list, 420);
    await until(
      async () => (await metric(list)).top > historyTop + 100,
      "independent history wheel",
    );
    await expectSameScroll(overview, overviewBottom.top);
    await scrollEnd(list, -20000);
    await expectSameScroll(overview, overviewBottom.top);

    await clickAt(
      await until(
        () => namedBox("Open commit changes"),
        "open long commit changes",
      ),
    );
    await selectFile(firstHash, firstFile);
    // A narrow pane's file rail may be width-forced to its collapsed strip.
    const expand = await box(
      '.ge-commit-detail button[aria-label="Expand file list"]',
    );
    if (expand) await clickAt(expand);
    await bounding(tree);
    await bounding(diff);
    const fileBottom = await scrollEnd(tree);
    await expectSameScroll(diff, 0);
    const lastFile = "src/fixture-240.ts";
    await clickAt(
      await until(
        () => box(`${rail} [data-path="${lastFile}"]`),
        "last changed file reachable",
      ),
    );
    await selectFile(firstHash, lastFile);
    const fileOffset = (await metric(tree)).top;
    assert.ok(fileOffset >= fileBottom.max - 8);
    const diffBottom = await scrollEnd(diff);
    await expectSameScroll(tree, fileOffset);
    const historyOffset = (await metric(list)).top;
    assert.ok(historyOffset <= 4);
    // Exercise existing keyboard navigation on the actual diff scroller.
    await evaluate(`(${visible(diff)}).focus({preventScroll:true})`);
    await key("PageUp", 33);
    await until(
      async () => (await metric(diff)).top < diffBottom.top - 100,
      "keyboard PageUp in diff",
    );
    await expectSameScroll(tree, fileOffset);

    await clickAt(
      await until(
        () => box(`.ge-history-row[data-hash="${firstHash}"]`),
        "return to commit row",
      ),
    );
    await key("ArrowDown", 40);
    await until(
      () =>
        evaluate(
          `document.activeElement?.getAttribute('data-hash')===${JSON.stringify(secondHash)} && document.querySelectorAll('.ge-history-overview .ge-history-file').length===100`,
        ),
      "keyboard second commit and its own overview",
    );
    await expectSameScroll(overview, 0);
    await scrollEnd(overview);
    await clickAt(
      await until(() => namedBox("Open commit changes"), "next commit changes"),
    );
    await selectFile(secondHash, firstFile);
    const expandAgain = await box(
      '.ge-commit-detail button[aria-label="Expand file list"]',
    );
    if (expandAgain) await clickAt(expandAgain);
    const secondFilesBottom = await scrollEnd(tree);
    await scrollEnd(diff);
    await expectSameScroll(tree, secondFilesBottom.top);
    await clickAt(
      await until(() => namedBox("Back to commit details"), "Back toolbar"),
    );
    await until(
      () =>
        evaluate(
          "document.querySelectorAll('.ge-history-overview .ge-history-file').length===100",
        ),
      "back to selected commit",
    );
    await bounding(overview);
    if (layout === "vertical") {
      // Resize without leaving the selected commit; the viewport shrinks,
      // not the available scroll range.
      height = 768;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1024,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await delay(150);
      await bounding(list);
      await scrollEnd(overview);
    }
    evidence(
      "GE-GIT-005",
      "repo-history-independent-scroll",
      `${layout}/${palette}/${width}x${viewHeight}`,
    );
    console.log("History scroll", layout, palette, width, viewHeight, {
      history: historyBottom,
      overview: overviewBottom,
      virtualFiles: fileBottom,
      diff: diffBottom,
      nonVirtualFiles: secondFilesBottom,
    });
  }
}
