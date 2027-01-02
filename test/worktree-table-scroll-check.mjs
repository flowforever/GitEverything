import assert from "node:assert/strict";

export async function checkWorktreeTableScroll({ evaluate, send, until }) {
  const viewport = 'document.querySelector("[data-worktree-table-scroll]")';
  const sample = () =>
    evaluate(`(() => {
      const v = ${viewport}, shell = v.closest(".ge-worktrees-table");
      const head = v.querySelector(".ge-worktrees-heading"), row = v.querySelector("li");
      const root = v.parentElement;
      const vertical = root.querySelector('[data-slot="scroll-area-scrollbar"][data-orientation="vertical"]');
      const horizontal = root.querySelector('[data-slot="scroll-area-scrollbar"][data-orientation="horizontal"]');
      const rect = el => { const r = el.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}; };
      const vr=rect(v), hr=rect(head), rr=rect(row), sr=rect(shell);
      const track = e => e && ({...rect(e),opacity:getComputedStyle(e).opacity,pointer:getComputedStyle(e).pointerEvents});
      return {vr,hr,rr,sr,vertical:track(vertical),horizontal:track(horizontal),
        headerBackground:getComputedStyle(head).backgroundColor,
        headerRadius:getComputedStyle(head).borderRadius,
        viewportPadding:getComputedStyle(v).padding,
        outerOverflow:getComputedStyle(shell).overflow,
        outerScroll:shell.scrollHeight-shell.clientHeight,
        heightOverflow:v.scrollHeight-v.clientHeight,widthOverflow:v.scrollWidth-v.clientWidth,
        top:v.scrollTop,left:v.scrollLeft,
        leakedRow:!!document.elementFromPoint(vr.x+24,vr.y-2)?.closest(".ge-worktree-row"),
        viewportCount:shell.querySelectorAll("[data-worktree-table-scroll]").length};
    })()`);
  await evaluate(
    `(() => { const v=${viewport}; v.scrollTop=0;v.scrollLeft=0;document.activeElement?.blur?.(); })()`,
  );
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
  await until(async () => {
    const s = await sample();
    return s.vertical?.opacity === "0" && s.vertical.pointer === "none";
  }, "idle worktree track hidden");
  const top = await sample();
  assert.equal(top.outerOverflow, "hidden");
  assert.equal(top.outerScroll, 0);
  assert.equal(top.viewportCount, 1);
  assert.equal(top.viewportPadding, "0px");
  assert.equal(top.headerRadius, "0px");
  assert.ok(top.heightOverflow > 115);
  assert.ok(top.vr.y > top.sr.y);
  assert.ok(Math.abs(top.hr.y - top.vr.y) <= 1);
  assert.ok(top.vertical.x >= top.vr.right - 1);
  assert.ok(top.vertical.right < top.sr.right);
  assert.ok(top.vertical.y > top.sr.y);
  assert.ok(top.vertical.bottom < top.sr.bottom);
  await send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: top.vr.x + 25,
    y: top.vr.y + 50,
  });
  await until(
    async () => (await sample()).vertical?.opacity === "1",
    "hover exposes worktree track",
  );
  await send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x: top.vr.x + 25,
    y: top.vr.y + 50,
    deltaY: 115,
    deltaX: 0,
  });
  await until(async () => (await sample()).top > 0, "real worktree wheel");
  const scroll = await sample();
  assert.ok(Math.abs(scroll.hr.y - top.hr.y) <= 1);
  assert.ok(Math.abs(scroll.hr.x - scroll.rr.x) <= 1);
  assert.ok(Math.abs(scroll.hr.w - scroll.rr.w) <= 1);
  assert.equal(scroll.leakedRow, false);
  assert.notEqual(scroll.headerBackground, "rgba(0, 0, 0, 0)");
  if (scroll.widthOverflow > 0) {
    assert.ok(scroll.horizontal);
    assert.ok(scroll.horizontal.y >= scroll.vr.bottom - 1);
    assert.ok(scroll.horizontal.bottom < scroll.sr.bottom);
    await evaluate(`${viewport}.scrollLeft=80`);
    await until(
      async () => (await sample()).left > 0,
      "worktree horizontal scroll",
    );
    const x = await sample();
    assert.ok(Math.abs(x.hr.x - x.rr.x) <= 1);
    assert.ok(Math.abs(x.hr.w - x.rr.w) <= 1);
    assert.ok(Math.abs(x.hr.y - top.hr.y) <= 1);
    await evaluate(`${viewport}.scrollLeft=0`);
  }
  // A real pointer press on the reserved track must work, not just wheel.
  const track = (await sample()).vertical;
  const beforeDrag = (await sample()).top;
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    button: "left",
    clickCount: 1,
    x: track.x + track.w / 2,
    y: track.bottom - 3,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    button: "left",
    clickCount: 1,
    x: track.x + track.w / 2,
    y: track.bottom - 3,
  });
  await until(
    async () => (await sample()).top > beforeDrag,
    "worktree scrollbar track click",
  );
  const thumb = await evaluate(
    `(() => {const r=${viewport}.parentElement.querySelector('[data-orientation="vertical"] [data-slot="scroll-area-thumb"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
  );
  const beforeThumb = (await sample()).top;
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    button: "left",
    buttons: 1,
    clickCount: 1,
    x: thumb.x,
    y: thumb.y,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    button: "left",
    buttons: 1,
    x: thumb.x,
    y: thumb.y - 50,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    button: "left",
    buttons: 0,
    clickCount: 1,
    x: thumb.x,
    y: thumb.y - 50,
  });
  await until(
    async () => (await sample()).top < beforeThumb,
    "worktree scrollbar thumb drag",
  );
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
  // Begin before the table, then enter the actual viewport through native
  // sequential keyboard focus. A Tab followed by scripted viewport.focus()
  // inherits the previous focus modality and can miss :focus-visible.
  const start = await evaluate(`(() => {
    const v=${viewport};
    if(v.tabIndex !== 0) return false;
    const stops=[...document.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')].filter(el =>
      el.tabIndex===0 && !el.matches(':disabled,[aria-disabled="true"]') &&
      !el.closest('[inert],[hidden],[aria-hidden="true"]') &&
      !el.contains(v) && (el.compareDocumentPosition(v)&Node.DOCUMENT_POSITION_FOLLOWING) &&
      el.getClientRects().length>0 && getComputedStyle(el).visibility==='visible' &&
      (!el.checkVisibility || el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))
    );
    for(const el of stops.reverse()){
      el.focus({preventScroll:true});
      if(document.activeElement===el) return true;
    }
    return false;
  })()`);
  assert.equal(start, true, "worktree keyboard traversal has an actual preceding tab stop");
  await until(
    async () => (await sample()).vertical?.opacity === "0",
    "worktree track idle before keyboard traversal",
  );
  let focused = false;
  for (let step = 0; step < 64 && !focused; step++) {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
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
    focused = await evaluate(`document.activeElement === ${viewport}`);
  }
  assert.equal(focused, true, "native Tab reaches the worktree viewport");
  await until(
    async () =>
      (await evaluate(`${viewport}.matches(":focus-visible")`)) &&
      (await sample()).vertical?.opacity === "1",
    "keyboard focus exposes worktree track",
  );
  assert.equal(await evaluate(`${viewport}.matches(":focus-visible")`), true);
  await evaluate(
    `(() => {const v=${viewport};v.blur();v.scrollTop=0;v.scrollLeft=0;})()`,
  );
  await until(
    async () => (await sample()).vertical?.opacity === "0",
    "worktree track returns to idle",
  );
}
