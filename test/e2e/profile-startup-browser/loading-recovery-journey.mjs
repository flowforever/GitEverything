import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// Actual App navigation and MR data states. Only the forge reads are held or
// failed at the synthetic native boundary; no synthetic DOM/state selection.
export async function verifyLoadingRecoveryJourney({
  fixture,
  send,
  evaluate,
  until,
  click,
  evidence,
  repos,
  calls,
  safe,
}) {
  const main = "/synthetic/orbit-ui";
  const repoId = JSON.stringify(["repository", main]);
  const id = (n) => JSON.stringify(["git.example.test", "team/orbit-ui", n]);
  const tab = (key) => `[data-work-tab=${JSON.stringify(key)}]`;
  const selected = () =>
    evaluate(
      `[...document.querySelectorAll('[data-work-tab][aria-selected=true]')].map(e=>e.dataset.workTab)`,
    );
  const body = () =>
    evaluate("document.querySelector('#work-mr-panel')?.innerText||''");
  const oldBody = "Resolve workspace packages against the source snapshot";
  const newBody = "Distinct replacement body for MR 141";
  const has = (selector) =>
    evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const pending = () =>
    has('#work-mr-panel [data-review-loading-section="conversation"]');
  const retry = () =>
    evaluate(
      `[...document.querySelectorAll('#work-mr-panel button')].some(e=>e.textContent.trim()==="Retry"&&!e.disabled&&e.getClientRects().length)`,
    );
  async function pointer(selector) {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled||!e.getClientRects().length)return null;e.scrollIntoView({block:"center",inline:"nearest"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y);return h&&(h===e||e.contains(h))?{x,y}:null})()`,
        ),
      "actual visible " + selector,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...point,
    });
  }
  const waitSelected = (key) =>
    until(
      async () => JSON.stringify(await selected()) === JSON.stringify([key]),
      "selected " + key,
    );
  await send("Page.navigate", {
    url: fixture + "?profile=loading-recovery&mode=changes",
  });
  await until(
    () => has(tab("repositories")),
    "actual App fresh initial workspace",
    90000,
  );
  await repos();
  await until(
    () =>
      evaluate(
        "document.querySelector('#work-repositories-panel')?.innerText.includes('Open repository')",
      ),
    "empty repository Welcome",
  );
  assert.equal(
    await evaluate("document.querySelectorAll('[data-repo-path]').length"),
    0,
  );
  await click("button", "Open repository");
  await waitSelected(repoId);
  await click("[role=tab]", "Merge Requests");
  await pointer('[data-row="remote:142"]');
  await waitSelected(id(142));
  await until(
    retry,
    "real MR first-load error (not a synthetic placeholder)",
    30000,
  );
  assert.equal(await pending(), false);
  assert.ok(!(await body()).includes(oldBody));
  assert.ok(!(await body()).includes(newBody));
  assert.ok((await calls()).some((c) => c.note === "first-load-error"));
  await evaluate('window.dispatchEvent(new Event("fixture-arm-mr-retry"))');
  await click("#work-mr-panel button", "Retry");
  await until(pending, "actual MR retry pending");
  assert.equal(await retry(), false);
  assert.ok(!(await body()).includes(oldBody));
  await until(
    async () => (await calls()).some((c) => c.note === "held-retry"),
    "exact held native read",
  );
  assert.equal(
    (await calls()).filter((c) => c.note === "held-retry").length,
    1,
  );
  await pointer(tab(repoId));
  await waitSelected(repoId);
  await pointer('[data-row="remote:141"]');
  await waitSelected(id(141));
  await until(
    async () => (await body()).includes(newBody),
    "actual distinct replacement detail",
  );
  assert.ok(!(await body()).includes(oldBody));
  await evaluate('window.dispatchEvent(new Event("fixture-release-mr-retry"))');
  await until(
    async () => (await calls()).some((c) => c.note === "released-retry"),
    "older response actually released",
  );
  // Observe settled UI after the late result, not just before it was received.
  await delay(600);
  assert.deepEqual(await selected(), [id(141)]);
  assert.ok((await body()).includes(newBody));
  assert.ok(!(await body()).includes(oldBody));
  await pointer(tab(id(142)));
  await waitSelected(id(142));
  await until(
    async () => (await body()).includes(oldBody),
    "exact recovered original detail",
  );
  assert.ok(!(await body()).includes(newBody));
  assert.equal(await pending(), false);
  assert.equal(await retry(), false);
  await safe();
  evidence(
    "GE-APP-009",
    "actual-app-empty-mr-error-retry-out-of-order-tab-isolation",
    "light/1440",
  );
}
