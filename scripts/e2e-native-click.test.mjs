import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createNativeClick,
  nativeWorktreesKeys,
  openObservedNativeWorktreesKeyboard,
} from "./e2e-native-click.mjs";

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

test("Linux Worktrees native keys hold one exact element reference and use only Shift then Enter", async () => {
  const calls = [];
  const reference = { "element-6066-11e4-a52e-4f735466cecf": "held" };
  const keys = nativeWorktreesKeys({
    guard: () => calls.push("guard"),
    verify: async (value, step) => {
      assert.deepEqual(value, reference);
      calls.push(step);
      return true;
    },
    api: async (method, endpoint, body) => {
      assert.equal(method, "POST");
      calls.push(endpoint);
      if (endpoint === "/element") {
        assert.ok(body.value.includes('@data-slot="tabs-trigger"'));
        assert.ok(body.value.includes('normalize-space(.)="Worktrees"'));
        return reference;
      }
      assert.equal(endpoint, "/element/held/value");
      assert.equal(
        body.text,
        calls.includes("enter") ? "\uE007" : "\uE008",
      );
      assert.deepEqual(body.value, [...body.text]);
      assert.equal(body.text.includes("\uE000"), false);
    },
  });
  await keys("focus");
  await keys("enter");
  await assert.rejects(keys("enter"));
  assert.deepEqual(calls, [
    "/element",
    "guard",
    "focus",
    "/element/held/value",
    "guard",
    "enter",
    "/element/held/value",
  ]);
});
test("Linux Worktrees keys stop on stale focus or native error, never mouse fallback", async () => {
  for (const mode of ["guard", "focus", "enter", "native"]) {
    const calls = [];
    const keys = nativeWorktreesKeys({
      guard: () => {
        if (mode === "guard") throw new Error("foreign checkout");
      },
      verify: async (_, step) => step !== mode,
      api: async (_, endpoint) => {
        calls.push(endpoint);
        if (endpoint === "/element")
          return { "element-6066-11e4-a52e-4f735466cecf": "held" };
        if (mode === "native") throw new Error("native key failed");
      },
    });
    if (mode === "enter") {
      await keys("focus");
      await assert.rejects(keys("enter"));
    } else await assert.rejects(keys("focus"));
    assert.deepEqual(
      calls,
      mode === "native" || mode === "enter"
        ? ["/element", "/element/held/value"]
        : ["/element"],
    );
  }
});

const focusedState = {
  framesSettled: true,
  foreignEvents: 0,
  unexpectedEvents: 0,
  shiftDown: 1,
  shiftUp: 1,
  enterDown: 0,
  enterUp: 0,
  keyboardClicks: 0,
  changesReady: true,
  worktrees: false,
  targetFocused: true,
  events: [],
};
const activatedState = {
  ...focusedState,
  enterDown: 1,
  enterUp: 1,
  keyboardClicks: 1,
  changesReady: false,
  worktrees: true,
};
function keyboardFixture(
  states,
  {
    active = true,
    ready = true,
    visible = false,
    guardError = false,
    keyError = null,
  } = {},
) {
  const calls = [];
  const run = () =>
    openObservedNativeWorktreesKeyboard({
      until: async (fn, label) => {
        const result = await fn();
        if (!result) throw new Error(label);
        return result;
      },
      guard: () => {
        if (guardError) throw new Error("foreign checkout");
      },
      isActive: async () => (typeof active === "function" ? active() : active),
      visibleWorktrees: async () => visible,
      ready: async () => ready,
      arm: async () => {
        calls.push("arm");
        return true;
      },
      keys: async (step) => {
        calls.push(step);
        if (step === keyError) throw new Error("native key failure");
      },
      settle: async () => {},
      observe: async () => states.shift() ?? focusedState,
      clear: async () => {
        calls.push("clear");
      },
    });
  return { run, calls };
}
test("Linux Worktrees requires real Shift focus then actual trusted Enter and selected page", async () => {
  const f = keyboardFixture([focusedState, activatedState]);
  await f.run();
  assert.deepEqual(f.calls, ["arm", "focus", "enter", "clear"]);
  const existing = keyboardFixture([], { visible: true });
  await existing.run();
  assert.deepEqual(existing.calls, []);
});
test("Linux Worktrees refuses missing, foreign, ambiguous focus or navigation during modifier-only key", async () => {
  for (const state of [
    { ...focusedState, shiftDown: 0 },
    { ...focusedState, shiftUp: 0 },
    { ...focusedState, foreignEvents: 1 },
    { ...focusedState, unexpectedEvents: 1 },
    // Actual WebKit NULL gave an extra trusted down/up pair on the correct
    // target. Even with complete Shift/focus evidence it must be rejected.
    { ...focusedState, unexpectedEvents: 2 },
    { ...focusedState, targetFocused: false },
    { ...focusedState, changesReady: false },
    { ...focusedState, worktrees: true },
    { ...focusedState, enterDown: 1 },
  ]) {
    const f = keyboardFixture([state]);
    await assert.rejects(f.run());
    assert.deepEqual(f.calls, ["arm", "focus", "clear"]);
  }
});
test("Linux Worktrees refuses missing Enter, foreign keys, duplicate activation and missing actual page", async () => {
  for (const state of [
    { ...activatedState, enterDown: 0 },
    { ...activatedState, enterUp: 0 },
    { ...activatedState, foreignEvents: 1 },
    { ...activatedState, unexpectedEvents: 1 },
    { ...activatedState, keyboardClicks: 2 },
    { ...activatedState, worktrees: false },
  ]) {
    const f = keyboardFixture([focusedState, state]);
    await assert.rejects(f.run());
    assert.deepEqual(f.calls, ["arm", "focus", "enter", "clear"]);
  }
});
test("Linux Worktrees exact active checkout and settled focus required; native failures do not retry", async () => {
  for (const opts of [
    { active: false },
    { ready: false },
    { guardError: true },
  ]) {
    const f = keyboardFixture([], opts);
    await assert.rejects(f.run());
    assert.deepEqual(f.calls, []);
  }
  let checks = 0;
  const switched = keyboardFixture([focusedState, activatedState], {
    active: () => ++checks < 4,
  });
  await assert.rejects(switched.run(), /switched checkout/);
  assert.deepEqual(switched.calls, ["arm", "focus", "enter", "clear"]);
  for (const step of ["focus", "enter"]) {
    const f = keyboardFixture([focusedState], { keyError: step });
    await assert.rejects(f.run());
    assert.deepEqual(
      f.calls,
      step === "focus"
        ? ["arm", "focus", "clear"]
        : ["arm", "focus", "enter", "clear"],
    );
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
