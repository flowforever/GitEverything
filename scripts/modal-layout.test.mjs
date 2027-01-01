// Regression contract for app-level modal rendering. Keep this outside the
// vendored UI primitives so a re-vendor cannot restore zoomed modal content.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../src/App.css", import.meta.url), "utf8");
const slot = '[data-slot="dialog-content"]';

function rulesFor(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...css.matchAll(new RegExp(escaped + "\\s*\\{([^{}]*)\\}", "g"))]
    .map((match) => match[1])
    .join("\n");
}

test("modal content never scales or translates during entrance or exit", () => {
  const shared = rulesFor(slot);
  for (const property of ["animation", "transform"]) {
    assert.match(shared, new RegExp(property + ": none;"));
  }
  for (const property of ["translate", "scale"]) {
    assert.match(shared, new RegExp(property + ": initial;"));
  }
  assert.match(shared, /--tw-translate-x: 0px;/);
  assert.match(shared, /--tw-translate-y: 0px;/);
  assert.doesNotMatch(shared, /backdrop-filter|opacity|filter:/);
});

test("the portal is a viewport grid, not a fixed intrinsic-height popup", () => {
  const windowLayer = rulesFor(
    ':is([data-slot="dialog-portal"], [data-slot="sheet-portal"])',
  );
  assert.match(windowLayer, /position: fixed;\s*inset: 0;/);
  assert.match(windowLayer, /z-index: 100;/);
  assert.match(windowLayer, /pointer-events: none;/);
  const portal = rulesFor('[data-slot="dialog-portal"]');
  assert.match(portal, /display: grid;/);
  assert.match(portal, /grid-template: minmax\(0, 1fr\) \/ minmax\(0, 1fr\);/);
  assert.match(portal, /place-items: center;/);
  assert.match(portal, /pointer-events: none;/);
  assert.match(
    rulesFor('[data-slot="dialog-portal"] > *'),
    /grid-area: 1 \/ 1;/,
  );

  const shared = rulesFor(slot);
  assert.match(shared, /position: relative;/);
  assert.match(shared, /left: auto;\s*right: auto;/);
  assert.match(shared, /margin: 0;/);
  assert.match(shared, /pointer-events: auto;/);
  // Without opposing fixed insets, even height:auto fits short content.
  const centered = rulesFor(
    slot + ':is([class~="top-1/2"], [class~="inset-0"])',
  );
  assert.match(centered, /top: auto;\s*bottom: auto;/);
  assert.match(rulesFor(slot + '[class~="h-fit"]'), /height: auto;/);
  assert.doesNotMatch(shared + centered, /height: fit-content;/);
});

test("pinned palettes keep their top inset; tall dialogs can override the cap", () => {
  const pinned = rulesFor(
    slot + ':not([class~="top-1/2"], [class~="inset-0"])',
  );
  assert.match(pinned, /align-self: start;/);
  assert.doesNotMatch(pinned, /top:|bottom:|height:/);
  // The default cap and scroll belong to the components layer. Explicit
  // height, maximum height and body scroller utilities remain authoritative.
  assert.match(
    css,
    /@layer components\s*\{\s*\[data-slot="dialog-content"\]\s*\{\s*max-height: calc\(100% - 2rem\);\s*overflow-y: auto;/,
  );
});
