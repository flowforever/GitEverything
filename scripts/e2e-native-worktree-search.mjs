// WebKit WebDriver /clear empties a controlled input's DOM value transiently
// without committing React state. Never use it for the final filter reset.
// Inspect only the actual visible Worktrees page (hidden Activity peers exist).
import assert from "node:assert/strict";

export function worktreeSearchSnapshot(dom, selector) {
  return dom(`const selector=${JSON.stringify(selector)};
    const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible"&&!n.closest("[hidden]");
    const pages=[...document.querySelectorAll(".ge-worktrees-page")].filter(visible);
    if(pages.length!==1)return {visiblePages:pages.length};
    const page=pages[0],fields=[...page.querySelectorAll(selector)].filter(visible);
    if(fields.length!==1)return {visiblePages:1,visibleFields:fields.length};
    const field=fields[0];
    return {visiblePages:1,visibleFields:1,firstMatch:document.querySelector(selector)===field,
      value:field.value,focused:document.hasFocus()&&document.activeElement===field,
      selectionStart:field.selectionStart,selectionEnd:field.selectionEnd,
      paths:[...page.querySelectorAll("button[data-wt-page-path]")].filter(visible).map(n=>n.getAttribute("data-wt-page-path")),
      emptyMessage:page.innerText.includes("No matching worktrees.")};`);
}

// The macOS embedded WebDriver can move the selection to the ending caret
// before a separate element/value request. Repeat the actual select-all and
// release its modifier before Backspace in ONE request on the same proven field.
// No DOM input mutation, /clear, OS-level key injection or fallback retries.
export function macWorktreeSelectedBackspace(api, id) {
  assert.ok(typeof id === "string" && id.length > 0);
  const text = "\uE03Da\uE000\uE003";
  return api("POST", "/element/" + id + "/value", { text, value: [...text] });
}

const exactPaths = (actual, expected) => {
  if (!Array.isArray(actual) || actual.length !== expected.length) return false;
  const sorted = [...expected].sort();
  return [...actual].sort().every((p, i) => p === sorted[i]);
};

export async function clearNativeWorktreeSearch({
  snapshot,
  click,
  guard,
  isActive,
  selectAll,
  backspace,
  until,
  expectedValue,
  currentPaths,
  expectedPaths,
  observe = () => {},
}) {
  assert.ok(expectedValue.length > 0 && expectedPaths.length >= 2);
  assert.equal(new Set(expectedPaths).size, expectedPaths.length);
  const before = await snapshot();
  observe("before", before);
  assert.equal(before.visiblePages, 1);
  assert.equal(before.visibleFields, 1);
  assert.equal(before.firstMatch, true, "Do not click a hidden Activity field");
  assert.equal(before.value, expectedValue);
  assert.ok(exactPaths(before.paths, currentPaths));
  assert.equal(before.emptyMessage, currentPaths.length === 0);
  assert.equal(await isActive(), true);
  const id = await click();
  guard();
  const focused = await snapshot();
  observe("focused", focused);
  assert.equal(focused.visiblePages, 1);
  assert.equal(focused.visibleFields, 1);
  assert.equal(focused.firstMatch, true);
  assert.equal(
    focused.focused,
    true,
    "Only the exact visible search receives keys",
  );
  assert.equal(
    focused.value,
    expectedValue,
    "No WebDriver clear before real keys",
  );
  assert.equal(await isActive(), true);
  await selectAll(id);
  // Confirm selection is actual native keyboard result, not DOM state injection.
  let selected;
  await until(async () => {
    selected = await snapshot();
    return (
      selected.focused === true &&
      selected.value === expectedValue &&
      selected.selectionStart === 0 &&
      selected.selectionEnd === expectedValue.length
    );
  }, "actual Worktree search select-all");
  observe("selected", selected);
  guard();
  assert.equal(await isActive(), true);
  const preDelete = await snapshot();
  assert.equal(preDelete.visiblePages, 1);
  assert.equal(preDelete.visibleFields, 1);
  assert.equal(preDelete.firstMatch, true);
  assert.ok(exactPaths(preDelete.paths, currentPaths));
  assert.equal(preDelete.focused, true);
  assert.equal(preDelete.value, expectedValue);
  assert.equal(preDelete.selectionStart, 0);
  assert.equal(preDelete.selectionEnd, expectedValue.length);
  await backspace(id);
  // A transient empty native input or hidden stale row alone is insufficient.
  // Require consecutive observations of the actual full restored row set.
  let consecutive = 0;
  let after;
  await until(async () => {
    after = await snapshot();
    observe("afterKeyboard", after);
    const ready =
      after.visiblePages === 1 &&
      after.visibleFields === 1 &&
      after.value === "" &&
      after.emptyMessage === false &&
      exactPaths(after.paths, expectedPaths) &&
      (await isActive());
    consecutive = ready ? consecutive + 1 : 0;
    return consecutive >= 2;
  }, "cleared Worktree search restores exact visible rows");
  observe("restored", after);
}
