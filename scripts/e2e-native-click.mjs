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
