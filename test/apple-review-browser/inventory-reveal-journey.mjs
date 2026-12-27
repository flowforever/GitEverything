// Actual production MR All Files inventory journey. The fixture supplies only
// its immutable synthetic source listing/bytes at the existing Tauri boundary.
// Every click/type/selection is real Chromium input; no DOM state edits.
import assert from "node:assert/strict";

export async function verifyInventoryReveal({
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
    `[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.getClientRects().length&&!e.closest('[inert],[hidden],[aria-hidden=true]')&&getComputedStyle(e).visibility==="visible")`;
  const point = async (selector) =>
    until(
      () =>
        evaluate(
          `(()=>{const a=${find(selector)};if(a.length!==1)return null;const e=a[0],r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "actual inventory hit " + selector,
      15000,
    );
  const click = async (selector) => {
    const pos = await point(selector);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...pos });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...pos,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...pos,
    });
  };
  const button = (name) => "button[aria-label=" + JSON.stringify(name) + "]";
  const folder = (path) =>
    "button[data-file-tree-key=" + JSON.stringify("folder:" + path) + "]";
  const file = (path) => "button[data-path=" + JSON.stringify(path) + "]";
  const filter = 'input[aria-label="Filter files by path"]';
  const source = "src/navigation/workspace.ts";
  const current = () =>
    evaluate(
      "document.querySelector('[data-flow-current=\"true\"]')?.dataset.reviewFlowPath",
    );
  const currentIs = (path) =>
    until(
      async () => (await current()) === path,
      "exact current file " + path,
      30000,
    );
  const count = async (path, number, expanded) => {
    const result = await evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(folder(path))}),badge=e?.querySelector("[data-changed-folder-count]");return e?{description:e.getAttribute("aria-description"),count:badge?.getAttribute("data-changed-folder-count"),text:badge?.textContent,expanded:e.getAttribute("aria-expanded")}:null})()`,
    );
    assert.deepEqual(
      result,
      {
        description: "Changed files: " + number,
        count: String(number),
        text: String(number),
        expanded: String(expanded),
      },
      "exact recursive count/state for " + path,
    );
  };
  const absent = async (path) =>
    assert.equal(
      await evaluate(`!!document.querySelector(${JSON.stringify(file(path))})`),
      false,
      "unrelated leaf stays unmounted " + path,
    );
  const assertExactAncestors = async () => {
    await count("src", 103, true);
    await count("src/navigation", 2, true);
    await count("src/components", 1, false);
    await count("src/large", 100, false);
    await absent("src/components/FileHeader.tsx");
    await absent("src/large/example-000.ts");
    assert.equal(
      await evaluate(
        `document.querySelector(${JSON.stringify(file(source))})?.getAttribute("aria-selected")`,
      ),
      "true",
    );
    assert.equal(
      await evaluate(
        `document.querySelector(${JSON.stringify(file(source))})?.innerText.includes("Unchanged")`,
      ),
      true,
    );
  };
  const selectedExactSource = async () => {
    const text =
      "export type WorkspacePath = string;\n" +
      Array.from(
        { length: 48 },
        (_, i) => `export const entry${i + 1} = "workspace-${i + 1}";`,
      ).join("\n");
    await currentIs(source);
    await until(
      () =>
        evaluate(
          `(()=>{const current=document.querySelector('[data-flow-current="true"][data-review-flow-path=${JSON.stringify(source)}]');const m=current?.querySelector('[data-diff-file-path=${JSON.stringify(source)}][data-diff-head-sha="${"a".repeat(40)}"][data-diff-after-revision="${"a".repeat(40)}"][data-diff-content-side="new"]');return m?.querySelector("pre")?.textContent===${JSON.stringify(text)}})()`,
        ),
      "actual exact immutable opened unchanged source",
      30000,
    );
  };
  await until(
    () =>
      evaluate(
        `location.href===${JSON.stringify(url)}&&document.getElementById("root")?.dataset.fixtureInit==="ready"&&!!document.querySelector(${JSON.stringify(button("File scope: MR changes"))})`,
      ),
    "actual production MR inventory",
    30000,
  );
  // In changed-only inventory the 103 expanded rows push the root README
  // outside the viewport; collapse through the real toolbar before clicking.
  if (
    await evaluate(`(${find(button("Collapse all directories"))}).length===1`)
  )
    await click(button("Collapse all directories"));
  await click(file("README.md"));
  await currentIs("README.md");
  await click(button("File scope: MR changes"));
  await until(
    () =>
      evaluate(
        '!!document.querySelector(\'[role="tree"][aria-label="All files"] [data-file-tree-key="folder:src"] [data-changed-folder-count]\')',
      ),
    "settled All Files inventory",
  );
  // 104 changed files (103 below src plus root README), three unchanged
  // inventory files (workspace/types/AGENTS). Folder defaults closed.
  await count("src", 103, false);
  await absent("src/navigation/resolve.ts");
  await absent("src/navigation/workspace.ts");
  assert.equal(
    await evaluate(
      `document.querySelector(${JSON.stringify(file("AGENTS.md"))})?.innerText.includes("Unchanged")`,
    ),
    true,
  );
  assert.equal(
    await evaluate(
      `!!document.querySelector(${JSON.stringify(file("AGENTS.md"))}+" [data-changed-folder-count]")`,
    ),
    false,
  );
  await currentIs("README.md");
  await click(folder("src"));
  await count("src", 103, true);
  await count("src/navigation", 2, false);
  await count("src/components", 1, false);
  await count("src/large", 100, false);
  await absent("src/navigation/resolve.ts");
  await currentIs("README.md");
  await click(folder("src/navigation"));
  await count("src/navigation", 2, true);
  assert.equal(
    await evaluate(
      `document.querySelector(${JSON.stringify(file("src/navigation/types.ts"))})?.innerText.includes("Unchanged")`,
    ),
    true,
  );
  assert.equal(
    await evaluate(
      `!!document.querySelector(${JSON.stringify(file("src/navigation/resolve.ts"))})`,
    ),
    true,
  );
  await currentIs("README.md");
  await click(button("Collapse all directories"));
  await count("src", 103, false);
  await click(filter);
  await send("Input.insertText", { text: "workspace.ts" });
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(filter)})?.value==="workspace.ts"&&!!document.querySelector(${JSON.stringify(file(source))})&&document.querySelectorAll('[role="tree"] button[data-path]').length===1`,
      ),
    "actual filtered exact unchanged file only",
  );
  await currentIs("README.md");
  // Clicking from the filtered inventory must open the precise source without
  // substituting another changed diff; the explicit reveal clears the filter
  // and restores only target ancestors, not all search-expanded branches.
  await click(file(source));
  await selectedExactSource();
  assert.equal(
    await evaluate(`document.querySelector(${JSON.stringify(filter)})?.value`),
    "workspace.ts",
  );
  await click(button("Reveal current file"));
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(filter)})?.value===""&&document.querySelector(${JSON.stringify(folder("src/navigation"))})?.getAttribute("aria-expanded")==="true"`,
      ),
    "actual reveal clears filter and opens current ancestors",
  );
  await assertExactAncestors();
  await selectedExactSource();
  await click(button("Collapse all directories"));
  await count("src", 103, false);
  await selectedExactSource();
  await click(button("Reveal current file"));
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(folder("src/navigation"))})?.getAttribute("aria-expanded")==="true"`,
      ),
    "actual reveal only selected ancestors again",
  );
  await assertExactAncestors();
  await selectedExactSource();
  console.log(
    "actual All Files recursive counts and reveal",
    layout,
    JSON.stringify({
      changed: 103,
      navigation: 2,
      large: 100,
      components: 1,
      exactSource: source,
    }),
  );
}
