import assert from "node:assert/strict";
import test from "node:test";
import { nativeWorktreeCreationComplete } from "./e2e-native-worktree.mjs";

const dialogSelector = '[data-slot="dialog-content"][data-open]';
const titleSelector = '[data-slot="dialog-title"]';
const listSelector = '[role="listbox"][aria-label="Worktrees"]';
const element = ({
  textContent = "",
  hidden = false,
  measured = true,
  visibility = "visible",
  display = "block",
} = {}) => ({
  textContent,
  closest: (selector) => {
    assert.equal(selector, "[hidden], [aria-hidden='true'], [inert]");
    return hidden ? {} : null;
  },
  getBoundingClientRect: () => ({
    width: measured ? 100 : 0,
    height: measured ? 20 : 0,
  }),
  getClientRects: () => (measured ? [{}] : []),
  style: { visibility, display },
});
const dialog = ({
  title = element({ textContent: "Worktrees" }),
  list = element(),
  ...options
} = {}) => ({
  ...element(options),
  querySelector: (selector) => {
    if (selector === titleSelector) return title;
    assert.equal(selector, listSelector);
    return list;
  },
});
const documentWith = (dialogs, createForm) => ({
  querySelectorAll: (selector) => {
    assert.equal(selector, dialogSelector);
    return dialogs;
  },
  querySelector: (selector) => {
    assert.equal(selector, "#wt-new-branch");
    return createForm ? {} : null;
  },
});
const computedStyle = (item) => item.style;
const complete = (doc) => nativeWorktreeCreationComplete(doc, computedStyle);

test("partial linked checkout does not complete a pending Create dialog", () => {
  const pending = dialog({
    title: element({ textContent: "New worktree" }),
    list: null,
  });
  assert.equal(complete(documentWith([pending], true)), false);
  assert.equal(complete(documentWith([dialog()], true)), false);
  assert.equal(complete(documentWith([dialog()], false)), true);
});

test("completion requires one visible open dialog, exact visible title and listbox", () => {
  const cases = [
    documentWith([], false),
    documentWith([dialog(), dialog()], false),
    documentWith([dialog({ hidden: true })], false),
    documentWith([dialog({ measured: false })], false),
    documentWith(
      [dialog({ title: element({ textContent: "New worktree" }) })],
      false,
    ),
    documentWith(
      [dialog({ title: element({ textContent: "Worktrees", visibility: "hidden" }) })],
      false,
    ),
    documentWith([dialog({ list: null })], false),
    documentWith(
      [dialog({ list: element({ display: "none" }) })],
      false,
    ),
    documentWith([dialog({ list: element({ measured: false }) })], false),
  ];
  for (const doc of cases) assert.equal(complete(doc), false);
  assert.equal(
    complete(documentWith([dialog({ hidden: true }), dialog()], false)),
    true,
  );
});

test("the exact serialized WebDriver predicate observes pending to complete", () => {
  const script =
    "return (" +
    nativeWorktreeCreationComplete.toString() +
    ")(document, element => window.getComputedStyle(element));";
  const run = new Function("document", "window", script);
  const win = { getComputedStyle: computedStyle };
  assert.equal(run(documentWith([dialog({ list: null })], true), win), false);
  assert.equal(run(documentWith([dialog()], false), win), true);
});
