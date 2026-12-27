// Actual production file rail state retention, using the real browser hit
// targets, typing, scrolling and drag. No assigning scrollTop, focus or input
// value from JS. Test-only fixture uses the existing exact synthetic MR head.
import assert from "node:assert/strict";

export async function verifyRailRetention({
  evaluate,
  send,
  until,
  fixture,
  layout,
  theme,
  width,
  height,
}) {
  const url =
    fixture +
    `?mode=design-diff&layout=${layout}&theme=${theme}&docs=1&prefs-demo=1&rail-demo=1`;
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url });
  const find = (selector) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.getClientRects().length&&!e.closest('[inert],[hidden],[aria-hidden=true]')&&getComputedStyle(e).visibility==='visible')`;
  const point = async (selector) =>
    until(
      () =>
        evaluate(
          `(()=>{const a=${find(selector)};if(a.length!==1)return null;const e=a[0],r=e.getBoundingClientRect();const x=(Math.max(0,r.left)+Math.min(innerWidth,r.right))/2,y=(Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "exact real hit target " + selector,
      15000,
    );
  const move = (position) =>
    send("Input.dispatchMouseEvent", { type: "mouseMoved", ...position });
  const click = async (selector) => {
    const at = await point(selector);
    await move(at);
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...at,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...at,
    });
  };
  const filter = 'input[aria-label="Filter files by path"]';
  const tree = '[role="tree"] [data-slot="scroll-area-viewport"]';
  const selectedPath = "src/large/example-025.ts";
  const row = "button[data-path=" + JSON.stringify(selectedPath) + "]";
  const collapse = 'button[aria-label="Collapse file list"]';
  const expand = 'button[aria-label="Expand file list"]';
  const pin = 'button[aria-label="Pin file list"]';
  const grip = '[role="separator"][aria-label="Resize file list"]';
  await until(
    () =>
      evaluate(
        `location.href===${JSON.stringify(url)} && document.getElementById("root")?.dataset.fixtureInit==="ready" && !!document.querySelector(${JSON.stringify(filter)})`,
      ),
    "actual production file rail",
    30000,
  );
  await click(filter);
  await send("Input.insertText", { text: "src/large/example-" });
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(filter)})?.value==="src/large/example-" && document.querySelectorAll('[role="tree"] button[data-path^="src/large/example-"]').length===100`,
      ),
    "actual retained filter with 100 matching files",
  );
  const scrollPoint = await point(tree);
  await move(scrollPoint);
  await send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    ...scrollPoint,
    deltaX: 0,
    deltaY: 510,
  });
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(tree)})?.scrollTop>300`,
      ),
    "real browser wheel scrolls file list",
  );
  await click(row);
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(row)})?.getAttribute("aria-selected")==="true" && !!document.querySelector('[data-flow-current="true"][data-review-flow-path=${JSON.stringify(selectedPath)}] tr[data-line]')`,
      ),
    "actual selected exact snapshot file",
    30000,
  );
  // The test stores only reference identities; all application state and scroll
  // were produced by the actual UI above.
  await evaluate(
    `window.geRailRetention={filter:document.querySelector(${JSON.stringify(filter)}),viewport:document.querySelector(${JSON.stringify(tree)}),row:document.querySelector(${JSON.stringify(row)})};true`,
  );
  const read = () =>
    evaluate(
      `(()=>{const f=document.querySelector(${JSON.stringify(filter)}),v=document.querySelector(${JSON.stringify(tree)}),r=document.querySelector(${JSON.stringify(row)}),a=f?.closest('aside'),h=document.querySelector(${JSON.stringify(grip)});return {filter:f?.value,scroll:v?.scrollTop,selected:r?.getAttribute("aria-selected"),current:document.querySelector('[data-flow-current="true"]')?.dataset.reviewFlowPath,width:a?.getBoundingClientRect().width,grip:h?.getBoundingClientRect().width,same:window.geRailRetention?.filter===f&&window.geRailRetention?.viewport===v&&window.geRailRetention?.row===r}})()`,
    );
  const before = await read();
  assert.equal(before.filter, "src/large/example-");
  assert.equal(before.selected, "true");
  assert.ok(before.scroll > 300, JSON.stringify(before));
  const retained = async (label) => {
    const info = await read();
    assert.equal(info.same, true, label + " retains actual DOM nodes");
    assert.equal(info.filter, before.filter, label + " filter");
    assert.equal(info.selected, "true", label + " selection");
    assert.equal(info.current, selectedPath, label + " current immutable file");
    assert.ok(
      Math.abs(info.scroll - before.scroll) <= 2,
      label + " exact scroll position " + JSON.stringify({ before, info }),
    );
    return info;
  };
  await click(collapse);
  await until(
    () =>
      evaluate(
        'document.querySelector(\'[data-rail-flyout-layer="tree"]\')?.getAttribute("aria-hidden")==="true"',
      ),
    "collapsed file list",
  );
  await move(await point(expand));
  await until(
    () =>
      evaluate(
        "!!document.querySelector('[data-rail-flyout-layer=\"tree\"][data-rail-flyout-visible]')",
      ),
    "actual hover file list",
  );
  await retained("hover");
  await click(pin);
  await until(
    () =>
      evaluate(
        `!!document.querySelector(${JSON.stringify(grip)})&&!document.querySelector('[data-rail-flyout-visible]')`,
      ),
    "actual pinned resize grip",
  );
  const pinned = await retained("pin");
  const start = await point(grip);
  await move(start);
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    button: "left",
    buttons: 1,
    clickCount: 1,
    ...start,
  });
  const end = { x: start.x + 64, y: start.y };
  await send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    button: "left",
    buttons: 1,
    ...end,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    button: "left",
    buttons: 0,
    clickCount: 1,
    ...end,
  });
  await until(
    async () => Math.abs((await read()).width - pinned.width - 64) <= 3,
    "actual pointer dragged width by 64px",
  );
  const resized = await retained("resize");
  await move({ x: 1, y: 1 });
  await until(
    () =>
      evaluate(
        `getComputedStyle(document.querySelector(${JSON.stringify(grip)}),"::after").backgroundColor==="rgba(0, 0, 0, 0)"`,
      ),
    "no unnecessary resting vertical line after actual resize",
  );
  await click(collapse);
  await until(
    () =>
      evaluate(
        'document.querySelector(\'[data-rail-flyout-layer="tree"]\')?.getAttribute("aria-hidden")==="true"',
      ),
    "collapsed resized rail",
  );
  await move(await point(expand));
  await until(
    () =>
      evaluate(
        "!!document.querySelector('[data-rail-flyout-layer=\"tree\"][data-rail-flyout-visible]')",
      ),
    "hover resized rail",
  );
  await retained("second hover");
  await click(pin);
  await until(
    () => evaluate(`!!document.querySelector(${JSON.stringify(grip)})`),
    "pin resized rail",
  );
  const restored = await retained("resized repin");
  assert.equal(restored.width, resized.width, "chosen width restored exactly");
  console.log(
    "actual file rail retention " +
      layout +
      " " +
      JSON.stringify({ before, pinned, resized, restored }),
  );
}
