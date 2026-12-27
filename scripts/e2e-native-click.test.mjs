import assert from "node:assert/strict";
import { test } from "node:test";
import { createNativeClick } from "./e2e-native-click.mjs";

function fixture({
  interceptions = 0,
  failure,
  blocked = false,
  failGuard = false,
} = {}) {
  const calls = [];
  let clicks = 0,
    guards = 0;
  const run = createNativeClick({
    label: "fixture",
    guard: () => {
      guards++;
      if (failGuard) throw Error("wrong fixture");
    },
    dom: async (script) => {
      assert.ok(script.includes("document.elementFromPoint"));
      assert.ok(!script.includes(".click("));
      calls.push("hit");
      return { ready: !blocked };
    },
    until: async (fn) => {
      if (!(await fn())) throw Error("not visible");
    },
    api: async (method, endpoint, body) => {
      calls.push(endpoint);
      if (endpoint === "/element") {
        assert.equal(method, "POST");
        assert.deepEqual(body, { using: "css selector", value: "#fixture" });
        return { "element-6066-11e4-a52e-4f735466cecf": "actual" };
      }
      clicks++;
      if (failure) throw Error(failure);
      if (clicks <= interceptions)
        throw Error('WebDriver: {"error":"element click intercepted"}');
    },
  });
  return {
    run: () => run("css selector", "#fixture"),
    calls,
    counts: () => ({ clicks, guards }),
  };
}
test("same real selector is hit-tested and fixture checked for each intercepted retry", async () => {
  const f = fixture({ interceptions: 2 });
  assert.equal(await f.run(), "actual");
  assert.deepEqual(f.counts(), { clicks: 3, guards: 3 });
  assert.deepEqual(f.calls, [
    "hit",
    "/element",
    "/element/actual/click",
    "hit",
    "/element",
    "/element/actual/click",
    "hit",
    "/element",
    "/element/actual/click",
  ]);
});
test("never repeats arbitrary click failures or exceeds the bounds", async () => {
  for (const [input, count] of [
    [{ interceptions: 3 }, 3],
    [{ failure: "socket closed after dispatch" }, 1],
    [{ failure: "element click intercepted in unrelated message" }, 1],
  ]) {
    const f = fixture(input);
    await assert.rejects(f.run());
    assert.equal(f.counts().clicks, count);
  }
});
test("invisible controls and invalid fixture never click", async () => {
  for (const input of [{ blocked: true }, { failGuard: true }]) {
    const f = fixture(input);
    await assert.rejects(f.run());
    assert.equal(f.counts().clicks, 0);
  }
});

import {
  clearNativeWorktreeSearch,
  macWorktreeSelectedBackspace,
  worktreeSearchSnapshot,
} from "./e2e-native-worktree-search.mjs";

function clearFixture({
  snapshots = [],
  inactive = false,
  badGuard = false,
} = {}) {
  const expectedValue = "no-matching-fixture-branch";
  const expectedPaths = ["/fixture/main", "/fixture/linked"];
  const before = {
    visiblePages: 1,
    visibleFields: 1,
    firstMatch: true,
    value: expectedValue,
    focused: false,
    paths: [],
    emptyMessage: true,
  };
  const focused = { ...before, focused: true };
  const selected = {
    ...focused,
    selectionStart: 0,
    selectionEnd: expectedValue.length,
  };
  const restored = {
    ...focused,
    value: "",
    paths: expectedPaths,
    emptyMessage: false,
  };
  const states = snapshots.length
    ? [...snapshots]
    : [
        before,
        focused,
        selected,
        selected,
        { ...focused, value: "" }, // old WebKit transient, no row/state change
        restored,
        focused,
        restored,
        restored,
      ];
  const calls = [];
  const run = () =>
    clearNativeWorktreeSearch({
      snapshot: async () => {
        calls.push("snapshot");
        return states.shift() ?? before;
      },
      click: async () => {
        calls.push("click");
        return "visible-input";
      },
      guard: () => {
        calls.push("guard");
        if (badGuard) throw Error("bad fixture");
      },
      isActive: async () => !inactive,
      selectAll: async (id) => {
        assert.equal(id, "visible-input");
        calls.push("real-select-all");
      },
      backspace: async (id) => {
        assert.equal(id, "visible-input");
        calls.push("real-backspace");
      },
      until: async (fn) => {
        for (let i = 0; i < 10; i++) if (await fn()) return;
        throw Error("timed out");
      },
      expectedValue,
      currentPaths: [],
      expectedPaths,
      observe: (stage) => calls.push(stage),
    });
  return { run, calls, before, focused, selected, restored };
}

test("native clear uses exact focus, native selection and deletion, then two stable visible rows", async () => {
  const f = clearFixture();
  await f.run();
  assert.equal(f.calls.filter((c) => c === "real-select-all").length, 1);
  assert.equal(f.calls.filter((c) => c === "real-backspace").length, 1);
  assert.equal(f.calls.filter((c) => c === "afterKeyboard").length, 5);
  assert.equal(f.calls.at(-1), "restored");
});

test("transient empty DOM without restored visible rows is rejected", async () => {
  const { before, focused, selected } = clearFixture();
  const f = clearFixture({
    snapshots: [before, focused, selected, selected, { ...focused, value: "" }],
  });
  await assert.rejects(f.run(), /timed out/);
  assert.equal(f.calls.includes("restored"), false);
});

test("a selected field losing its range to single-character deletion never counts as restored", async () => {
  const { before, focused, selected } = clearFixture();
  // Actual macOS #350 and Windows #351 artifacts showed selection 0..23 before the
  // second element/value request, then only its last character disappeared.
  const truncated = {
    ...focused,
    value: focused.value.slice(0, -1),
    selectionStart: focused.value.length - 1,
    selectionEnd: focused.value.length - 1,
  };
  const f = clearFixture({
    snapshots: [before, focused, selected, selected, truncated, truncated],
  });
  await assert.rejects(f.run(), /timed out/);
  assert.equal(f.calls.filter((c) => c === "real-backspace").length, 1);
  assert.equal(f.calls.includes("restored"), false);
});

test("hidden input, unfocused field, inactive tab, or invalid fixture never receives native keys", async () => {
  const { before } = clearFixture();
  for (const f of [
    clearFixture({ snapshots: [{ ...before, firstMatch: false }] }),
    clearFixture({ snapshots: [before, before] }),
    clearFixture({ inactive: true }),
    clearFixture({ badGuard: true }),
  ]) {
    await assert.rejects(f.run());
    assert.equal(f.calls.includes("real-select-all"), false);
    assert.equal(f.calls.includes("real-backspace"), false);
  }
});

test("delete never dispatches without full native selection", async () => {
  const { before, focused } = clearFixture();
  const f = clearFixture({ snapshots: [before, focused, focused] });
  await assert.rejects(f.run(), /timed out/);
  assert.equal(f.calls.includes("real-select-all"), true);
  assert.equal(f.calls.includes("real-backspace"), false);
});

test("visible snapshot is read-only and filters Activity-hidden peers", async () => {
  await worktreeSearchSnapshot(async (script) => {
    assert.match(script, /getClientRects/);
    assert.match(script, /document\.hasFocus/);
    assert.match(script, /selectionStart/);
    assert.match(script, /page\.querySelectorAll/);
    assert.doesNotMatch(script, /\.click\(|\.dispatchEvent\(|\.value\s*=[^=]/);
    return {};
  }, '[aria-label="Search worktrees"]');
});

test("macOS selected Backspace uses one W3C request, with actual select-all and modifier release before deletion", async () => {
  const calls = [];
  await macWorktreeSelectedBackspace(
    async (...args) => calls.push(args),
    "exact-visible-field",
  );
  assert.deepEqual(calls, [
    [
      "POST",
      "/element/exact-visible-field/value",
      {
        text: "\uE03Da\uE000\uE003",
        value: ["\uE03D", "a", "\uE000", "\uE003"],
      },
    ],
  ]);
});

test("delete refuses changed visible page or filtered row after successful select-all", async () => {
  const { before, focused, selected } = clearFixture();
  for (const unsafe of [
    { ...selected, visiblePages: 2 },
    { ...selected, firstMatch: false },
    { ...selected, paths: ["/fixture/unexpected"] },
  ]) {
    const f = clearFixture({ snapshots: [before, focused, selected, unsafe] });
    await assert.rejects(f.run());
    assert.equal(f.calls.includes("real-backspace"), false);
  }
});
