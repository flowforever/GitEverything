// The generated-script parse and protocol checks remain unconditional in
// e2e-native-click.test.mjs (installless Quality). The real DOM runtime
// check requires jsdom and is mandatory in frontend.yml's enforced roster.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activateLinuxNativeTab,
  nativeTabState,
  nativeTabTransferredEnterRelease,
} from "./e2e-native-tab-navigation.mjs";

let JSDOM;
let skip = false;
try {
  ({ JSDOM } = await import("jsdom"));
} catch (err) {
  if (
    process.env.GD_EXPECT_DEPS ||
    err?.code !== "ERR_MODULE_NOT_FOUND" ||
    !String(err?.message).startsWith(
      "Cannot find package 'jsdom' imported from",
    )
  )
    throw err;
  skip =
    "needs node_modules — frontend.yml's installed step is the enforced run";
}

test("generated native tab scripts execute on real DOM and reject synthetic input", {
  skip,
}, async () => {
  const fixture = new JSDOM(
    '<button id="repo" role="tab" aria-selected="true"></button><div id="work-repository-panel" role="tabpanel" aria-labelledby="repo"><button id="origin" data-slot="tabs-trigger" role="tab" aria-selected="true">Worktrees</button><button id="target" data-slot="tabs-trigger" role="tab" aria-selected="false">Changes</button><div class="repo-workbench-split" data-repo-tab="worktrees"><div class="ge-worktrees-page"></div></div></div>',
    { runScripts: "outside-only", pretendToBeVisual: true },
  );
  const { window } = fixture;
  const { document } = window;
  const checkout = '["repository","/fixture"]';
  document.getElementById("repo").setAttribute("data-work-tab", checkout);
  // JSDOM has actual DOM/focus/events but no layout engine. Only supply
  // fixture geometry, not selection, keyboard, witness or trusted events.
  window.Element.prototype.getBoundingClientRect = () => ({
    width: 100,
    height: 30,
  });
  window.Element.prototype.getClientRects = () => [{}];
  const target = document.getElementById("target");
  document.getElementById("origin").focus();
  const ref = { "element-6066-11e4-a52e-4f735466cecf": "held" };
  const calls = [];
  const evaluate = (script, ...args) => window.Function(script)(...args);
  try {
    await assert.rejects(
      activateLinuxNativeTab({
        route: { kind: "changes", checkout },
        guard: () => {},
        until: async (fn) => {
          for (let i = 0; i < 20; i++) {
            const result = await fn();
            if (result) return result;
            await new Promise((r) => setTimeout(r, 10));
          }
          throw Error("fixture timeout");
        },
        dom: async (script) => evaluate(script),
        api: async (_, endpoint, body) => {
          calls.push(endpoint);
          if (endpoint === "/element") return ref;
          if (endpoint === "/execute/sync") {
            assert.deepEqual(body.args, [ref, "focus"]);
            return evaluate(body.script, target, "focus");
          }
          assert.equal(endpoint, "/element/held/value");
          assert.equal(body.text, "\uE008");
          target.focus();
          for (const type of ["keydown", "keyup"]) {
            const event = new window.KeyboardEvent(type, {
              key: "Shift",
              bubbles: true,
            });
            assert.equal(event.isTrusted, false);
            target.dispatchEvent(event);
          }
        },
      }),
      /missing exact trusted Shift down/,
    );
    assert.deepEqual(calls, [
      "/element",
      "/execute/sync",
      "/element/held/value",
    ]);
    assert.equal(Object.hasOwn(window, "__geNativeExactTabKeyboardV1"), false);
  } finally {
    window.close();
  }
});

test("actual DOM selected Repositories filter focus is linked to its own listbox; reverse checkout owns focus", {
  skip,
}, () => {
  const fixture = new JSDOM(
    '<button id="repo" role="tab" aria-selected="false"></button><button id="repos" role="tab" data-work-tab="repositories" aria-selected="true"></button><input id="filter" class="repositories-search-input" role="combobox" aria-label="Filter repositories" aria-controls="repo-list-listbox"><div id="work-repositories-panel" role="tabpanel" aria-labelledby="repos"><div id="repo-list-listbox" role="listbox"></div></div><input id="other">',
    { runScripts: "outside-only", pretendToBeVisual: true },
  );
  const { window } = fixture,
    { document } = window;
  const checkout = '["repository","/fixture"]';
  const repo = document.getElementById("repo"),
    repos = document.getElementById("repos"),
    filter = document.getElementById("filter"),
    list = document.getElementById("repo-list-listbox");
  repo.setAttribute("data-work-tab", checkout);
  window.Element.prototype.getBoundingClientRect = () => ({
    width: 100,
    height: 30,
  });
  window.Element.prototype.getClientRects = () => [{}];
  const style = (e) => window.getComputedStyle(e);
  const route = { kind: "work-tab", from: checkout, to: "repositories" };
  try {
    filter.focus();
    let state = nativeTabState(document, style, route);
    assert.equal(state.targetVisible, true);
    assert.equal(state.destinationFocusTransfer, true);
    // The filter may be portaled outside the panel, but must uniquely
    // control the real visible listbox inside the selected destination.
    assert.equal(
      document.getElementById("work-repositories-panel").contains(filter),
      false,
    );
    const witness = {
      phase: "enter",
      shiftDown: 1,
      shiftUp: 1,
      enterDown: 1,
      keyboardClicks: 1,
      enterUp: 0,
      transferredRelease: 0,
      foreignEvents: 0,
      unexpectedEvents: 0,
    };
    const event = {
      isTrusted: true,
      type: "keyup",
      key: "Enter",
      target: filter,
      repeat: false,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
    };
    const check = () =>
      nativeTabTransferredEnterRelease({
        route,
        state: nativeTabState(document, style, route),
        witness,
        event,
        activeElement: document.activeElement,
      });
    assert.equal(check(), true);
    filter.setAttribute("aria-controls", "foreign");
    assert.equal(check(), false);
    filter.setAttribute("aria-controls", "repo-list-listbox");
    document.body.append(list);
    assert.equal(check(), false);
    document.getElementById("work-repositories-panel").append(list);
    const second = filter.cloneNode();
    document.body.append(second);
    assert.equal(check(), false);
    second.remove();
    document.getElementById("other").focus();
    assert.equal(check(), false);
    repos.setAttribute("aria-selected", "false");
    repo.setAttribute("aria-selected", "true");
    const panel = document.getElementById("work-repositories-panel");
    panel.remove();
    const next = document.createElement("div");
    next.id = "work-repository-panel";
    next.setAttribute("role", "tabpanel");
    next.setAttribute("aria-labelledby", "repo");
    next.innerHTML =
      '<div class="repo-workbench-split" data-repo-tab="changes"><button role="switch" aria-label="All files" aria-checked="false"></button><input id="owned"></div>';
    document.body.append(next);
    const owned = document.getElementById("owned");
    owned.focus();
    const reverse = { kind: "work-tab", from: "repositories", to: checkout };
    state = nativeTabState(document, style, reverse);
    assert.equal(state.targetVisible, true);
    assert.equal(state.destinationFocusTransfer, true);
    assert.equal(
      nativeTabTransferredEnterRelease({
        route: reverse,
        state,
        witness,
        event: { ...event, target: owned },
        activeElement: document.activeElement,
      }),
      true,
    );
    document.getElementById("other").focus();
    assert.equal(
      nativeTabState(document, style, reverse).destinationFocusTransfer,
      false,
    );
  } finally {
    window.close();
  }
});
