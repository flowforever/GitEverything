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

// Linux Worktrees owns its retry decision outside this helper. Even an
// intercepted WebDriver command is terminal here; no generic retry loop.
export async function clickObservedWorktreesOnce({ api, guard, verify }) {
  const using = "xpath";
  const value =
    '//button[@data-slot="tabs-trigger" and normalize-space(.)="Worktrees" and not(@disabled) and not(@aria-disabled="true")]';
  const result = await api("POST", "/element", { using, value });
  const id = result?.[ELEMENT];
  assert.ok(id, "Exact WebDriver Worktrees element missing");
  guard();
  assert.equal(
    await verify({ [ELEMENT]: id }),
    true,
    "Exact Worktrees witness/hit target changed before native click",
  );
  await api("POST", "/element/" + id + "/click", {});
}

// Worktrees is a read-only idempotent tab, not a Git action. A successful
// WebDriver command alone is not proof that WebKit delivered the click.
// Never retry an observed (or ambiguous) trusted input; only one attempt
// may be repeated after an explicit zero-event witness with the exact
// original active Changes page, unchanged focus and settled overlay.
export async function openObservedNativeWorktrees({
  until,
  guard,
  isActive,
  visibleWorktrees,
  ready,
  arm,
  click,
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
  const prepare = async () => {
    await until(
      async () => (await isActive()) && (await ready()),
      "settled exact Changes navigation and foreground focus",
    );
    guard();
    assert.equal(await isActive(), true);
  };
  const noDispatch = (state) => {
    assert.equal(
      state.trustedEvents,
      0,
      "trusted native input arrived before retry",
    );
    assert.equal(state.foreignEvents, 0);
    assert.equal(state.exactClicks, 0);
    assert.equal(
      state.worktrees,
      false,
      "page changed without observed trusted click",
    );
    assert.equal(
      state.changesReady,
      true,
      "navigation state changed without trusted delivery",
    );
    assert.equal(
      state.focusUnchanged,
      true,
      "ambiguous native focus change without click",
    );
  };
  await prepare();
  assert.equal(await arm(), true, "exact native Worktrees witness not armed");
  try {
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt === 2) {
        await prepare();
        // Keep the same passive listener alive across the retry boundary:
        // a delayed trusted event cannot silently disappear with a reset.
        noDispatch(await observe());
      }
      await click();
      await settle();
      const initial = await until(async () => {
        const state = await observe();
        return state?.framesSettled === true && state;
      }, "actual native Worktrees click observation");
      console.log(
        "Native Worktrees click witness",
        JSON.stringify({ attempt, ...initial }),
      );
      assert.equal(
        initial.foreignEvents,
        0,
        "trusted input reached a foreign target",
      );
      assert.ok(
        initial.exactClicks <= 1,
        "unexpected repeat trusted Worktrees click",
      );
      if (initial.trustedEvents > 0) {
        // If delivery occurred (or even a partial trusted input was seen),
        // the real navigation must complete without another click.
        const final = await until(async () => {
          const state = await observe();
          return state?.worktrees === true && state;
        }, "actual visible Worktrees page after trusted native input");
        console.log(
          "Native Worktrees final click witness",
          JSON.stringify({ attempt, ...final }),
        );
        assert.equal(final.foreignEvents, 0);
        assert.equal(
          final.exactClicks,
          1,
          "missing exact trusted Worktrees click",
        );
        assert.equal(
          await isActive(),
          true,
          "native Worktrees switched checkout",
        );
        guard();
        return;
      }
      noDispatch(initial);
      assert.equal(
        await isActive(),
        true,
        "checkout changed without trusted delivery",
      );
      guard();
      assert.equal(
        attempt,
        1,
        "native driver did not deliver the one allowed Worktrees retry",
      );
    }
  } finally {
    await clear();
  }
  throw new Error("unreachable native Worktrees navigation");
}
