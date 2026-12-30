import assert from "node:assert/strict";

// Real production MR renderer, only the reversed two-hunk synthetic source
// differs. CDP physical mouse/key input, no direct DOM mutation or navigation
// actions. Keep this a focused supplemental runner, not a whole Case marker.
export async function verifyTwoCodeHunks({ fixture, send, evaluate, until }) {
  const file = "src/navigation/resolve.ts";
  const selected = () =>
    evaluate(
      "document.querySelector('[data-review-flow-path][data-flow-current=true]')?.dataset.reviewFlowPath",
    );
  const hit = (selector) =>
    evaluate(
      `(() => {const nodes=[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height}); if(nodes.length!==1)return null;const e=nodes[0],r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
    );
  async function click(point) {
    assert.ok(point && Number.isFinite(point.x) && Number.isFinite(point.y));
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        ...point,
        button: "left",
        clickCount: 1,
      });
  }
  async function key(reverse = false) {
    const params = {
      key: " ",
      code: "Space",
      text: " ",
      windowsVirtualKeyCode: 32,
      modifiers: reverse ? 8 : 0,
    };
    await send("Input.dispatchKeyEvent", { type: "keyDown", ...params });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...params });
  }
  const marker = () =>
    evaluate(`(() => {
    const parent=document.querySelector('[data-flow-current=true]');
    const markers=[...(parent?.querySelectorAll('[data-gd-focus-kind=change]')??[])];
    if(markers.length!==1)return null;
    const e=markers[0],row=e.closest('tr[data-line]');
    return row?{text:row.textContent,line:e.querySelector('[data-line-num]')?.getAttribute('data-line-num')??null}:null;
  })()`);
  for (const [layout, theme] of [
    ["vertical", "light"],
    ["compact", "dark"],
  ]) {
    const url =
      fixture +
      `?mode=design-diff&layout=${layout}&theme=${theme}&docs=1&code-hunk-demo=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && document.getElementById("root")?.dataset.fixtureInit==="ready" && !!document.querySelector('[data-mr-review-scroller] tr[data-line]')`,
        ),
      "exact MR review ready",
      30000,
    );
    if (!(await hit('button[data-path="src/navigation/resolve.ts"]'))) {
      const expand = await hit('button[aria-label="Expand file list"]');
      if (expand) await click(expand);
    }
    await click(
      await until(
        () => hit('button[data-path="src/navigation/resolve.ts"]'),
        "exact source row",
      ),
    );
    await until(
      async () => (await selected()) === file,
      "exact current comparison",
    );
    const state = await until(async () => {
      const value = await marker();
      return value &&
        value.text.includes("const firstHunk = baseOne;") &&
        value.text.includes("const firstHunk = targetOne;")
        ? value
        : null;
    }, "first change marked on actual code");
    assert.equal(state.line, "13");
    // Real glyph click in unchanged code immediately before the first hunk.
    const point = await until(
      () =>
        evaluate(`(() => {
      const p=document.querySelector('[data-flow-current=true]');
      for(const e of p?.querySelectorAll('.diff-line-new-content')??[]){
        if(!e.textContent.includes('const entry11 =')) continue;
        const r=e.getBoundingClientRect(),x=r.x+Math.min(25,r.width/3),y=r.y+r.height/2;
        if(r.width&&r.height&&e.contains(document.elementFromPoint(x,y)))return {x,y};
      }
      return null;
    })()`),
      "visible exact context glyph",
    );
    await click(point);
    await key();
    const first = await until(async () => {
      const m = await marker();
      return m?.line === "13" &&
        m.text.includes("const firstHunk = baseOne;") &&
        m.text.includes("const firstHunk = targetOne;")
        ? m
        : null;
    }, "Space lands first code hunk");
    await key();
    const second = await until(async () => {
      const m = await marker();
      return m?.line === "45" &&
        m.text.includes("const secondHunk = baseTwo;") &&
        m.text.includes("const secondHunk = targetTwo;")
        ? m
        : null;
    }, "Space lands distinct second code hunk");
    assert.notEqual(first.line, second.line);
    assert.equal(await selected(), file);
    await key();
    assert.deepEqual(await marker(), second);
    await key(true);
    await until(
      async () => JSON.stringify(await marker()) === JSON.stringify(first),
      "Shift+Space returns exact first code hunk",
    );
    await key(true);
    assert.deepEqual(await marker(), first);
    assert.equal(await selected(), file);
    console.log(
      "GE_RENDERER_CHECK " +
        JSON.stringify({
          id: "GE-DIF-007",
          check: "actual-code-two-distinct-hunks-space-shift-space",
          variant: `${layout}/${theme}`,
        }),
    );
    console.log(
      "CURRENT_PRODUCT_RENDERER_CHECK " +
        JSON.stringify({
          case: "GE-DIF-007",
          check: "actual-code-two-distinct-hunks-space-shift-space",
          variant: `${layout}/${theme}`,
          first,
          second,
          selected: file,
          result: "passed",
        }),
    );
  }
}
