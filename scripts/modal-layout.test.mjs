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
  for (const property of ["animation", "transform", "translate", "scale"]) {
    assert.match(shared, new RegExp(property + ": none;"));
  }
  assert.match(shared, /--tw-translate-x: 0px;/);
  assert.match(shared, /--tw-translate-y: 0px;/);
  assert.doesNotMatch(shared, /backdrop-filter|opacity|filter:/);
});

test("layout centering preserves top-pinned search dialogs and explicit height utilities", () => {
  const horizontal = rulesFor(slot + '[class~="left-1/2"]');
  assert.match(
    horizontal,
    /left: 0;\s*right: 0;\s*margin-left: auto;\s*margin-right: auto;/,
  );
  const vertical = rulesFor(slot + '[class~="top-1/2"]');
  assert.match(
    vertical,
    /top: 0;\s*bottom: 0;\s*margin-top: auto;\s*margin-bottom: auto;/,
  );
  // The default intrinsic height belongs in the components layer: height
  // utilities on full-height dialogs (history, settings, etc.) still win.
  assert.match(
    css,
    /@layer components\s*\{\s*\[data-slot="dialog-content"\]\[class~="top-1\/2"\]\s*\{\s*height: fit-content;/,
  );
  assert.doesNotMatch(rulesFor(slot), /(?:top|bottom|height):/);
});
