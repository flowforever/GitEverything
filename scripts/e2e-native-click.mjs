// A native WebDriver click can be intercepted by a closing dialog/transition.
// Wait on the same exact selector and retry only explicit not-dispatched
// interception, never invoke DOM click or retry a potentially dispatched action.
import assert from "node:assert/strict";
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
export function createNativeClick({ api, dom, until, guard, label }) {
  assert.equal(typeof guard, "function");
  return async (using, value) => {
    assert.ok(["xpath", "css selector"].includes(using));
    let hit;
    for (let attempt = 1; attempt <= 3; attempt++) {
      await until(
        async () => {
          hit =
            await dom(`const using = ${JSON.stringify(using)}, locator = ${JSON.stringify(value)};
          const node = using === "xpath" ? document.evaluate(locator, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue : document.querySelector(locator);
          if (!node) return {ready:false,reason:"missing"};
          const r=node.getBoundingClientRect(), style=getComputedStyle(node);
          const x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2), y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2);
          const target=document.elementFromPoint(x,y);
          return {ready:r.width>0&&r.height>0&&r.right>0&&r.bottom>0&&r.left<innerWidth&&r.top<innerHeight&&style.visibility==="visible"&&style.pointerEvents!=="none"&&!node.disabled&&node.getAttribute("aria-disabled")!=="true"&&!!target&&(target===node||node.contains(target)),label:node.textContent?.trim().slice(0,120),hit:target?.tagName,hitLabel:target?.textContent?.trim().slice(0,120),rect:[r.x,r.y,r.width,r.height]};`);
          return hit?.ready;
        },
        "actual visible hit target " + label + " " + value,
        30000,
      );
      const result = await api("POST", "/element", { using, value });
      const id = result?.[ELEMENT];
      assert.ok(id, "Exact WebDriver element missing: " + value);
      guard();
      console.log(
        "Native " + label + " click",
        JSON.stringify({ using, value, attempt, hit }),
      );
      try {
        await api("POST", "/element/" + id + "/click", {});
        return id;
      } catch (error) {
        if (
          attempt === 3 ||
          !/"error"\s*:\s*"element click intercepted"/.test(
            String(error.message),
          )
        )
          throw new Error(
            "Real " +
              label +
              " click failed for " +
              value +
              ": " +
              String(error.message),
            { cause: error },
          );
      }
    }
  };
}

// Linux Worktrees uses the W3C keyboard path, not another mouse attempt.
// Keep the exact WebDriver reference through the focus-only modifier phase
// and one activation, with native fixture and passive focus checks before
// each command. No command error is retryable.
export function nativeWorktreesKeys({
  api,
  guard,
  verify,
  locator = {
    using: "xpath",
    value:
      '//button[@data-slot="tabs-trigger" and normalize-space(.)="Worktrees" and not(@disabled) and not(@aria-disabled="true")]',
  },
  label = "Worktrees",
}) {
  const { using, value } = locator;
  assert.ok(["xpath", "css selector"].includes(using));
  assert.equal(typeof value, "string");
  let id;
  let phase = 0;
  return async (step) => {
    assert.equal(step, phase === 0 ? "focus" : "enter");
    assert.ok(phase < 2);
    phase++;
    if (step === "focus") {
      const result = await api("POST", "/element", { using, value });
      id = result?.[ELEMENT];
      assert.ok(id, "Exact WebDriver " + label + " element missing");
    }
    guard();
    assert.equal(
      await verify({ [ELEMENT]: id }, step),
      true,
      "Exact " + label + " keyboard witness/focus changed before native keys",
    );
    // W3C Element Send Keys releases modifiers at command completion.
    // The actual Linux WebKit driver delivered NULL as an extra key pair;
    // omit it rather than accepting any unknown trusted input.
    const text = step === "focus" ? "\uE008" : "\uE007";
    await api("POST", "/element/" + id + "/value", { text, value: [...text] });
  };
}

function assertKeyboardEvidence(state, step) {
  assert.equal(state?.framesSettled, true);
  assert.equal(state.foreignEvents, 0, "foreign trusted Worktrees input");
  assert.equal(state.unexpectedEvents, 0, "unexpected trusted Worktrees input");
  assert.equal(state.shiftDown, 1, "missing exact trusted Shift focus key");
  assert.equal(state.shiftUp, 1, "missing exact trusted Shift release");
  if (step === "focus") {
    assert.equal(state.enterDown, 0);
    assert.equal(state.enterUp, 0);
    assert.equal(state.keyboardClicks, 0);
    assert.equal(state.changesReady, true, "focus changed the Changes page");
    assert.equal(state.worktrees, false);
    assert.equal(state.targetFocused, true, "real Worktrees focus unavailable");
  } else {
    assert.equal(state.enterDown, 1, "missing exact trusted Enter activation");
    assert.equal(state.enterUp, 1, "missing exact trusted Enter release");
    assert.ok(state.keyboardClicks <= 1, "repeat Worktrees activation");
    assert.equal(state.worktrees, true, "actual Worktrees page not selected");
  }
}

export async function openObservedNativeWorktreesKeyboard({
  until,
  guard,
  isActive,
  visibleWorktrees,
  ready,
  arm,
  keys,
  settle,
  observe,
  clear,
}) {
  if (await visibleWorktrees()) {
    assert.equal(
      await isActive(),
      true,
      "native Worktrees checkout not active",
    );
    guard();
    return;
  }
  await until(
    async () => (await isActive()) && (await ready()),
    "settled exact Changes navigation and foreground focus",
  );
  guard();
  assert.equal(await isActive(), true);
  assert.equal(
    await arm(),
    true,
    "exact native Worktrees keyboard witness not armed",
  );
  try {
    await keys("focus");
    await settle();
    const focus = await until(async () => {
      const state = await observe();
      return state?.framesSettled === true && state;
    }, "actual native Worktrees keyboard focus observation");
    console.log(
      "Native Worktrees keyboard focus witness",
      JSON.stringify(focus),
    );
    assertKeyboardEvidence(focus, "focus");
    assert.equal(await isActive(), true);
    guard();
    await keys("enter");
    await settle();
    let last;
    const activated = await until(async () => {
      const state = await observe();
      if (!state?.framesSettled) return false;
      last = state;
      // Surface actual invalid delivery immediately rather than waiting or
      // attempting another action. A complete truthful navigation is needed.
      return (
        (state.worktrees || state.foreignEvents || state.unexpectedEvents) &&
        state
      );
    }, "actual visible Worktrees page after trusted native Enter").catch(
      (error) => {
        console.log(
          "Native Worktrees keyboard activation timeout witness",
          JSON.stringify(last ?? null),
        );
        throw error;
      },
    );
    console.log(
      "Native Worktrees keyboard activation witness",
      JSON.stringify(activated),
    );
    assertKeyboardEvidence(activated, "enter");
    assert.equal(await isActive(), true, "native Worktrees switched checkout");
    guard();
  } finally {
    await clear();
  }
}
