// The embedded toolbar is portaled into the active ReviewFileHeader. In paged
// layout this header is a sibling of the scroll viewport, not inside its body.
// Keep the locator tied to one exact ready unstaged fixture file in either
// layout; never fall back to a global first toolbar or click a stale tab.
import assert from "node:assert/strict";

export function nativeDiffOptionsLocator(file) {
  assert.ok(
    ["a.txt", "b.txt"].includes(file),
    "Exact synthetic Diff file only",
  );
  const body = 'section[data-flow-current="true"]';
  const shell =
    '[data-local-diff-shell][data-repo-search-staging="unstaged"][data-diff-file-path=' +
    JSON.stringify(file) +
    "]";
  const header = " > header[data-review-file-header]";
  const options = ' button[aria-label^="Diff options"]';
  return [
    body + ":has(" + shell + ")" + header + options,
    ".review-paged-sheet:has(> .review-paged-viewport " +
      body +
      " " +
      shell +
      ")" +
      header +
      options,
  ].join(", ");
}

export function nativeDiffToolbarReady(selector) {
  // Observation only. The click helper independently checks its actual hit
  // target and dispatches real native pointer input.
  return `const matches=[...document.querySelectorAll(${JSON.stringify(selector)})];
    if(matches.length!==1)return false;
    const n=matches[0], r=n.getBoundingClientRect();
    return !n.closest('[inert],[hidden],[aria-hidden="true"]') &&
      r.width>0 && r.height>0 && getComputedStyle(n).visibility==="visible" &&
      !n.disabled && n.getAttribute("aria-disabled")!=="true";`;
}

export async function openNativeDiffOptions({ dom, until, sel, file }) {
  const selector = nativeDiffOptionsLocator(file);
  await until(
    () => dom(nativeDiffToolbarReady(selector)),
    "one exact current unstaged Diff toolbar for " + file,
  );
  return sel(selector);
}
