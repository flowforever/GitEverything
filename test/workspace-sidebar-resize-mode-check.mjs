import assert from "node:assert/strict";

export async function checkWorkspaceSidebarResizeMode({
  evaluate,
  send,
  until,
}) {
  const read = () =>
    evaluate(`(() => {
      const rail=document.querySelector(".work-vertical-tabs");
      const grip=rail.querySelector(".work-rail-resizer");
      const r=rail.getBoundingClientRect(), g=grip.getBoundingClientRect();
      const control=document.querySelector(".work-layout-controls");
      const host=document.querySelector(".work-titlebar-workspace-host");
      const anchor=[...document.querySelectorAll("[data-workspace-toolbar-align]")].find(e=>e.getClientRects().length);
      const chrome=getComputedStyle(control.closest(".work-vertical-chrome"));
      const state=JSON.parse(localStorage.getItem("giteverything.work-tab-layout"));
      return {collapsed:rail.hasAttribute("data-collapsed"),width:Number(grip.getAttribute("aria-valuenow")),
        visibleWidth:rail.offsetWidth,scale:r.width/rail.offsetWidth,
        grip:{x:g.x,y:g.y,w:g.width,h:g.height,right:g.right},railRight:r.right,
        selected:rail.querySelector('[data-work-tab][aria-selected="true"]')?.id,
        focused:document.activeElement===grip,
        stored:state,
        aligned:Math.abs(host.getBoundingClientRect().left-(rail.hasAttribute("data-collapsed")?
          Math.max(anchor.getBoundingClientRect().left,control.getBoundingClientRect().right+parseFloat(chrome.columnGap)*(parseFloat(chrome.zoom)||1)):anchor.getBoundingClientRect().left))<=1 &&
          host.getBoundingClientRect().left>=control.getBoundingClientRect().right+parseFloat(chrome.columnGap)*(parseFloat(chrome.zoom)||1)-1 &&
          (parseFloat(document.querySelector(".gd-desktop-content").style.getPropertyValue("--work-titlebar-content-inset"))||0)===0};
    })()`);
  const wait = async (collapsed, width, what) =>
    until(async () => {
      const s = await read();
      return s.collapsed === collapsed && s.width === width && s.aligned;
    }, what);
  const initial = await read();
  assert.equal(initial.collapsed, false);
  assert.ok(initial.width > 208 && initial.width < 400);
  assert.equal(initial.stored.railWidth, initial.width);
  assert.ok(initial.grip.w >= 7);
  // Focus the persistent separator, then exercise real pointer capture.
  await evaluate(
    'document.querySelector(".work-rail-resizer").focus({preventScroll:true})',
  );
  const press = async () => {
    const s = await read(),
      x = s.grip.x + s.grip.w / 2,
      y = s.grip.y + s.grip.h / 2;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      buttons: 1,
      clickCount: 1,
      x,
      y,
    });
    return { x, y, width: s.visibleWidth, scale: s.scale };
  };
  const move = (p, width) =>
    send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      button: "left",
      buttons: 1,
      x: p.x + (width - p.width) * p.scale,
      y: p.y,
    });
  const release = (p, width) =>
    send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      buttons: 0,
      clickCount: 1,
      x: p.x + (width - p.width) * p.scale,
      y: p.y,
    });
  let p = await press();
  await release(p, p.width);
  assert.deepEqual((await read()).stored, initial.stored);
  p = await press();
  await move(p, 196);
  await wait(true, 46, "compact drag preview at minimum");
  let s = await read();
  assert.deepEqual(s.stored, initial.stored);
  assert.equal(s.selected, initial.selected);
  assert.equal(s.focused, true);
  assert.equal(s.visibleWidth, 46);
  assert.ok(s.grip.x >= s.railRight - 1 && s.grip.right <= s.railRight + 8);
  await move(p, 220);
  await wait(true, 46, "compact preview hysteresis");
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
  await wait(false, initial.width, "escape restores expanded rail");
  await release(p, 220);
  assert.deepEqual((await read()).stored, initial.stored);
  p = await press();
  await move(p, 196);
  await wait(true, 46, "compact preview again");
  await release(p, 196);
  await until(
    async () => (await read()).stored.railCollapsed === true,
    "compact preference persisted",
  );
  assert.equal((await read()).stored.railWidth, initial.width);
  p = await press();
  await move(p, 231);
  await wait(true, 46, "compact reverse drag below expansion threshold");
  await move(p, 234);
  await wait(false, 234, "outward drag expands without releasing pointer");
  assert.equal((await read()).stored.railCollapsed, true);
  await move(p, 284);
  await wait(false, 284, "outward drag continuously resizes");
  await release(p, 284);
  await until(async () => {
    const saved = (await read()).stored;
    return saved.railCollapsed === false && saved.railWidth === 284;
  }, "expanded width persisted");
  assert.equal((await read()).selected, initial.selected);
  assert.equal((await read()).focused, true);
  // Restore the fixture's initial layout for the rest of its assertions.
  p = await press();
  await move(p, initial.width);
  await wait(false, initial.width, "original width preview restored");
  await release(p, initial.width);
  await until(
    async () =>
      JSON.stringify((await read()).stored) === JSON.stringify(initial.stored),
    "original layout restored",
  );
}
