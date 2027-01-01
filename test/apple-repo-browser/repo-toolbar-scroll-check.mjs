// Actual RepositoryView toolbar (synthetic pins only). A single horizontal
// viewport must retain the full 32px row, including focus and the editor action.
export async function checkRepoToolbarScroll({
  assert,
  evaluate,
  send,
  until,
  fixture,
  evidence,
}) {
  const metrics = () =>
    evaluate(`(() => {
      const n=document.querySelector(".ge-repo-navigation");
      const g=n?.querySelector(".ge-repo-segments");
      const toolbar=n?.closest(".ge-repo-toolbar");
      if(!n||!g||!toolbar)return null;
      const r=n.getBoundingClientRect(), style=getComputedStyle(n);
      const rowControl=e=>{
        if(!e)return null;
        const q=e.getBoundingClientRect(), x=q.left+q.width/2,y=q.top+q.height/2;
        return {left:q.left,right:q.right,top:q.top,bottom:q.bottom,height:q.height,
          fits:q.left>=r.left-1&&q.right<=r.right+1&&q.top>=r.top-1&&q.bottom<=r.bottom+1,
          hit:e.contains(document.elementFromPoint(x,y))};
      };
      return {x:r.x,y:r.y,w:r.width,h:r.height,clientHeight:n.clientHeight,
        scrollHeight:n.scrollHeight,clientWidth:n.clientWidth,scrollWidth:n.scrollWidth,
        scrollLeft:n.scrollLeft,scrollTop:n.scrollTop,scrollbar:style.scrollbarWidth,
        overflowX:style.overflowX,overflowY:style.overflowY,
        innerOverflow:getComputedStyle(g).overflowX,innerRange:g.scrollWidth-g.clientWidth,
        toolbarHeight:toolbar.getBoundingClientRect().height,toolbarTop:toolbar.scrollTop,
        pageTop:document.scrollingElement.scrollTop,
        active:rowControl(g.querySelector(".ge-repo-segment[data-active]")),
        lastActive:g.querySelector(".ge-repo-segment[data-active]")===[...g.querySelectorAll(".ge-repo-segment")].at(-1),
        editor:rowControl(n.querySelector(":scope > button")),
        editorFocused:document.activeElement===n.querySelector(":scope > button"),
        editorFocusOutline:n.querySelector(":scope > button")?getComputedStyle(n.querySelector(":scope > button")).outlineStyle:null,
        editorFocusOffset:n.querySelector(":scope > button")?getComputedStyle(n.querySelector(":scope > button")).outlineOffset:null};
    })()`);
  const assertRow = (r) => {
    assert.ok(r, "actual repository navigation viewport");
    assert.ok(
      r.clientHeight === 32 &&
        Math.abs(r.h - 32) <= 1 &&
        Math.abs(r.toolbarHeight - 36) <= 1 &&
        r.scrollHeight <= r.clientHeight + 1 &&
        r.scrollTop === 0 &&
        r.overflowX === "auto" &&
        r.overflowY === "hidden" &&
        r.scrollbar === "none" &&
        r.innerOverflow === "visible" &&
        r.innerRange <= 1,
      JSON.stringify(r),
    );
  };
  for (const [layout, palette, width, narrow] of [
    ["horizontal", "light", 860, true],
    ["vertical", "light", 1024, true],
    ["compact", "dark", 900, true],
    ["horizontal", "dark", 1440, false],
  ]) {
    const url =
      fixture +
      `?docs=1&history-scroll=1&mode=changes&repo-toolbar-overflow=1&layout=${layout}&palette=${palette}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(`location.href===${JSON.stringify(url)} &&
          document.querySelector(".ge-repo-navigation .ge-repo-segment[data-active]")!==null &&
          document.querySelector(".ge-repo-navigation > button")!==null`),
      "real repo navigation with pinned editor",
      30000,
    );
    await evaluate(
      `document.querySelector(".ge-repo-segment[data-active]").focus({preventScroll:true});true`,
    );
    const start = await metrics();
    assertRow(start);
    assert.ok(start.active.fits && start.active.hit, JSON.stringify(start));
    if (narrow) {
      assert.ok(
        start.scrollWidth > start.clientWidth + 2,
        JSON.stringify(start),
      );
      const x = start.x + start.w / 2;
      const y = start.y + start.h / 2;
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x,
        y,
        deltaX: 240,
        deltaY: 0,
      });
      const scrolled = await until(async () => {
        const r = await metrics();
        return r?.scrollLeft > start.scrollLeft && r;
      }, "trusted horizontal wheel moves repository navigation");
      assertRow(scrolled);
      assert.equal(scrolled.pageTop, start.pageTop);
      assert.equal(scrolled.toolbarTop, start.toolbarTop);
      // Select an off-screen real tab, as a command/tool may do; the active
      // child must reveal itself without scrolling any vertical ancestor.
      await evaluate(`(() => {
        const n=document.querySelector(".ge-repo-navigation");
        n.scrollLeft=0;
        [...n.querySelectorAll(".ge-repo-segment")].at(-1).click();
        return true;
      })()`);
      const selected = await until(async () => {
        const r = await metrics();
        return (
          r?.scrollLeft > 0 &&
          r.lastActive &&
          r.active?.fits &&
          r.active.hit &&
          r
        );
      }, "active repository tab revealed horizontally");
      assertRow(selected);
      assert.equal(selected.pageTop, start.pageTop);
      assert.equal(selected.toolbarTop, start.toolbarTop);
    } else {
      // A selected late tab must stay reachable when an existing wide window
      // becomes narrow; a subsequent resize must not collapse the control row.
      await evaluate(
        `[...document.querySelectorAll(".ge-repo-segment")].at(-1).click();true`,
      );
      await until(async () => {
        const r = await metrics();
        return r?.lastActive && r.active?.fits && r;
      }, "selected late tab before resize");
      await send("Emulation.setDeviceMetricsOverride", {
        width: 860,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const resized = await until(async () => {
        const r = await metrics();
        return (
          r?.scrollWidth > r.clientWidth + 2 &&
          r.scrollLeft > 0 &&
          r.lastActive &&
          r.active?.fits &&
          r.active.hit &&
          r
        );
      }, "resize reveals existing active tab");
      assertRow(resized);
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const restored = await until(async () => {
        const r = await metrics();
        return r?.lastActive && r.active?.fits && r.active.hit && r;
      }, "restored wide toolbar");
      assertRow(restored);
    }
    // Keyboard traversal from the final selected tab reaches the adjacent
    // pinned editor action and its full hit target, without revealing bars.
    await evaluate(`(() => {
      const n=document.querySelector(".ge-repo-navigation"), tabs=[...n.querySelectorAll(".ge-repo-segment")];
      tabs.at(-1).focus({preventScroll:true});
      return true;
    })()`);
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    const focused = await until(async () => {
      const r = await metrics();
      return r?.editorFocused && r.editor?.fits && r.editor.hit && r;
    }, "pinned editor keyboard focus stays fully visible");
    assertRow(focused);
    assert.equal(focused.editorFocusOutline, "solid");
    assert.equal(focused.editorFocusOffset, "-2px");
    assert.equal(focused.pageTop, start.pageTop);
    assert.equal(focused.toolbarTop, start.toolbarTop);
    evidence(
      "GE-APP-007",
      "repo-toolbar-single-horizontal-scroll-viewport",
      `${layout}/${palette}/${width}`,
    );
  }
}
