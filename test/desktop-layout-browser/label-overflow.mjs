import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

/** Real My Works rows, synthetic forge data; no remote writes or row clicks. */
export async function verifyWorkLabelOverflow({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const selector = (number) =>
    `[data-my-work-url$="/${number}"] [data-work-label-overflow]`;
  const inspect = (number) =>
    evaluate(`(() => {
    const strip=document.querySelector(${JSON.stringify(selector(number))});
    if(!strip)return null;
    const s=getComputedStyle(strip),r=strip.getBoundingClientRect(),row=strip.closest('[data-my-work-url]'), badges=[...strip.querySelectorAll('[data-slot="badge"]')];
    return {x:r.x+r.width/2,y:r.y+r.height/2,width:strip.clientWidth,range:strip.scrollWidth-strip.clientWidth,scroll:strip.scrollLeft,height:r.height,rowHeight:row.getBoundingClientRect().height,wrap:s.flexWrap,bar:s.scrollbarWidth,overflow:s.overflowX,labels:badges.map(b=>b.innerText),tab:strip.tabIndex};
  })()`);
  const move = (x, y) =>
    send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  for (const [layout, dark, width] of [
    ["vertical", false, 1440],
    ["compact", true, 1024],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const uri =
      fixture +
      `?page=mywork&layout=${layout}&dark=${dark ? 1 : 0}&label-overflow=1`;
    await send("Page.navigate", { url: uri });
    await until(async () => {
      const a = await inspect(142),
        b = await inspect(138),
        c = await inspect(96);
      return a?.range > 0 && b?.range > 0 && c?.labels.length === 1;
    }, "real MR label strips");
    await move(4, 4);
    const a = await inspect(142),
      b = await inspect(138),
      small = await inspect(96);
    assert.ok(a.range > 0 && b.range > 0 && small.range === 0);
    assert.equal(a.wrap, "nowrap");
    assert.equal(a.overflow, "auto");
    assert.equal(a.bar, "none");
    assert.equal(a.tab, -1);
    assert.equal(a.labels.length, 12);
    await move(small.x, small.y);
    await delay(260);
    assert.equal((await inspect(96)).scroll, 0);
    await move(a.x, a.y);
    const started = await until(async () => {
      const x = await inspect(142);
      return x.scroll > 8 ? x : null;
    }, "actual hovering label movement");
    assert.equal(started.height, a.height);
    assert.equal(started.rowHeight, a.rowHeight);
    assert.equal((await inspect(138)).scroll, 0);
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: a.x,
      y: a.y,
      deltaX: 120,
      deltaY: 0,
    });
    const manual = await until(async () => {
      const x = await inspect(142);
      return x.scroll > started.scroll + 55 ? x : null;
    }, "actual native horizontal wheel");
    await delay(500);
    const cancelled = await inspect(142);
    assert.ok(
      Math.abs(cancelled.scroll - manual.scroll) <= 1,
      JSON.stringify({ manual, cancelled }),
    );
    assert.equal(cancelled.rowHeight, a.rowHeight);
    await move(4, 4);
    await until(
      async () => (await inspect(142)).scroll === 0,
      "reset on leaving",
    );
    await move(b.x, b.y);
    await until(
      async () => (await inspect(138)).scroll > 8,
      "independent second row movement",
    );
    assert.equal((await inspect(142)).scroll, 0);
    await move(4, 4);
    await move(a.x, a.y);
    await until(
      async () => (await inspect(142)).scroll > 8,
      "resume after re-entering",
    );
    await move(4, 4);
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await move(a.x, a.y);
    await delay(500);
    assert.equal((await inspect(142)).scroll, 0);
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: a.x,
      y: a.y,
      deltaX: 100,
      deltaY: 0,
    });
    await until(
      async () => (await inspect(142)).scroll > 20,
      "manual horizontal scroll under reduced motion",
    );
    await move(4, 4);
    await send("Emulation.setEmulatedMedia", { features: [] });
    evidence(
      "GE-MY-001",
      "mr-list-overflow-labels-native-manual-motion",
      layout + "/" + (dark ? "dark" : "light"),
    );
  }
}
