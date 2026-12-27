// Actual Repository header sync actions, refusal/recovery controls and the
// Tools-hosted named Push dialog. The backend is deliberately synthetic and
// strict: no real network remote or user checkout is reachable.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function verifySyncJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const repo = "/synthetic/orbit-ui/.worktrees/nav";
  const oldTip = "a13b92e".padEnd(40, "1");
  const remoteTip = "f00dbabe".padEnd(40, "2");
  const localTip = "cafe9876".padEnd(40, "3");
  const fetchButton = 'button[aria-label="Fetch"]';
  const pullButton =
    'button[aria-label^="Pull"]:not([aria-label="Pull options"])';
  const toolsButton = 'button[aria-label="Repository tools"]';
  const dialog = '[role="dialog"]';
  const source = '[data-row="unstaged:src/navigation/source-map.ts"]';
  const calls = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureSyncCalls??"[]")',
    );
  const state = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureSyncRead??"{}")',
    );
  const expectCalls = async (expected) => {
    const actual = await calls();
    assert.deepEqual(
      actual.map(({ command, outcome }) => [command, outcome]),
      expected,
    );
    assert.ok(actual.every((call) => call.payload.repoPath === repo));
    return actual;
  };
  const exists = (selector) =>
    `!!document.querySelector(${JSON.stringify(selector)})`;
  const enabled = (selector) =>
    `(() => {const e=document.querySelector(${JSON.stringify(selector)});return !!e&&!e.disabled&&e.getAttribute("aria-disabled")!=="true";})()`;
  const held = (selector) =>
    `(() => {const e=document.querySelector(${JSON.stringify(selector)});return !!e&&(e.disabled||e.getAttribute("aria-disabled")==="true");})()`;
  const labelIncludes = (selector, needle) =>
    `document.querySelector(${JSON.stringify(selector)})?.getAttribute("aria-label")?.includes(${JSON.stringify(needle)})`;
  const dialogContains = (text) =>
    `document.querySelector(${JSON.stringify(dialog)})?.innerText.includes(${JSON.stringify(text)})`;
  const toastContains = (text) =>
    `[...document.querySelectorAll("[data-sonner-toast]")].some(e=>e.innerText.includes(${JSON.stringify(text)}))`;
  const actualClick = async (css, text, allowHeld = false) => {
    const point = await until(
      () =>
        evaluate(`(() => {
      const nodes=[...document.querySelectorAll(${JSON.stringify(css)})];
      const el=nodes.find(e=>${text ? "e.innerText.trim()===" + JSON.stringify(text) + ' || [...e.querySelectorAll("span")].some(s=>s.innerText.trim()===' + JSON.stringify(text) + ")" : "true"});
      if(!el||(!${allowHeld}&&(el.disabled||el.getAttribute("aria-disabled")==="true")))return null;
      el.scrollIntoView({block:"nearest",inline:"nearest"});
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);
      return r.width>0&&r.height>0&&hit&&(el.contains(hit)||(${allowHeld}&&hit.contains(el)))?{x,y}:null;
    })()`),
      "visible sync control " + (text || css),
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
  };
  const waitState = async (test, what) =>
    until(async () => test(await state()), what);
  const sameWorking = async (before) => {
    assert.deepEqual((await state()).entries, before);
    assert.ok(
      await evaluate(
        `${exists(source)} && document.querySelector('[data-diff-file-path="src/navigation/source-map.ts"]')?.innerText.includes("mapPackageSource")`,
      ),
      "local modification must still be visible in the real working diff",
    );
  };
  const checkPullArgs = (transactions) => {
    for (const call of transactions.filter(
      (x) => x.command === "git_pull" || x.command === "git_pull_autostash",
    ))
      assert.deepEqual(call.payload, { repoPath: repo, mode: "ffOnly" });
  };
  const enterPush = async () => {
    await actualClick(toolsButton);
    await actualClick('[role="menuitem"]', "Push");
    await until(
      () =>
        evaluate(
          `${dialogContains("Push destination")} && ${dialogContains("origin/review-nav")} && ${dialogContains("Push to origin/review-nav")}`,
        ),
      "real explicit push destination dialog",
    );
  };
  const setOffline = async (offline) => {
    await send("Network.enable");
    await send("Network.emulateNetworkConditions", {
      offline,
      latency: 0,
      downloadThroughput: offline ? 0 : -1,
      uploadThroughput: offline ? 0 : -1,
    });
    await until(
      () => evaluate(`navigator.onLine===${!offline}`),
      "actual Chromium network state",
    );
  };

  for (const [layout, palette, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
  ]) {
    const variant = layout + "/" + palette;
    const root =
      fixture +
      `?mode=changes&docs=1&layout=${layout}&palette=${palette}&sync-e2e=`;
    const navigate = async (phase) => {
      const url = root + phase;
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await until(
        async () => {
          const s = await state();
          return (
            s.head?.name === "feat/nav" &&
            (await evaluate(
              `location.href===${JSON.stringify(url)} && ${enabled(fetchButton)} && ${exists(pullButton)} && ${exists(source)}`,
            ))
          );
        },
        "actual tracked checkout toolbar and changed file " + phase,
        30000,
      );
      await actualClick(source);
      await until(
        () =>
          evaluate(
            'document.querySelector(\'[data-diff-file-path="src/navigation/source-map.ts"]\')?.innerText.includes("mapPackageSource")',
          ),
        "actual local Diff",
      );
      assert.deepEqual(
        await calls(),
        [],
        "auto-fetch disabled: no unsolicited sync",
      );
      return await state();
    };

    try {
      const before = await navigate("pull");
      assert.equal(before.head.oid, oldTip);
      assert.equal(before.head.upstream, "origin/feat/nav");
      assert.equal(before.head.behind, 0);
      await actualClick(fetchButton);
      await until(
        () =>
          evaluate(
            `${toastContains("could not resolve host")} || ${toastContains("Couldn't reach git.example.test")}`,
          ),
        "actual Fetch network error toast",
      );
      let trace = await expectCalls([["git_fetch", "network-refused"]]);
      assert.deepEqual(trace[0].payload, { repoPath: repo });
      assert.equal(trace[0].state.trackingTip, oldTip);
      await waitState(
        (s) => s.head.behind === 0 && s.head.oid === oldTip,
        "network refusal cannot advance local state",
      );
      await sameWorking(before.entries);
      await actualClick(fetchButton);
      await until(
        () =>
          evaluate(
            `${enabled(pullButton)} && ${labelIncludes(pullButton, "1 commit to pull from origin/feat/nav")}`,
          ),
        "actual Pull indicates fetched tracking revision",
      );
      await waitState(
        (s) =>
          s.head.behind === 1 &&
          s.trackingTip === remoteTip &&
          s.head.oid === oldTip,
        "Fetch refreshes tracking ref without changing HEAD",
      );
      trace = await expectCalls([
        ["git_fetch", "network-refused"],
        ["git_fetch", "fetched"],
      ]);
      assert.ok(trace.every((t) => Object.keys(t.payload).length === 1));
      await sameWorking(before.entries);
      evidence(
        "GE-GIT-002",
        "real-fetch-network-refusal-then-tracking-refresh",
        variant,
      );

      const fetchTrace = [
        ["git_fetch", "network-refused"],
        ["git_fetch", "fetched"],
      ];
      await actualClick(pullButton);
      await until(
        () =>
          evaluate(
            `${dialogContains("Stash your changes and pull?")} && ${dialogContains("uncommitted changes")} && ${dialogContains("stash is kept as a backup")}`,
          ),
        "actual dirty Pull recovery modal",
      );
      await actualClick(dialog + " button", "Cancel");
      await until(
        () => evaluate(`!${dialogContains("Stash your changes and pull?")}`),
        "cancel dirty Pull recovery",
      );
      trace = await expectCalls([...fetchTrace, ["git_pull", "dirty-refused"]]);
      checkPullArgs(trace);
      assert.equal(trace.at(-1).state.head.oid, oldTip);
      assert.equal(trace.at(-1).state.stashRuns, 0);
      await sameWorking(before.entries);
      await actualClick(pullButton);
      await until(
        () => evaluate(dialogContains("Stash your changes and pull?")),
        "actual subsequent dirty Pull refusal",
      );
      await actualClick(dialog + " button", "Stash and reapply");
      await until(
        () => evaluate(toastContains("Pulled and reapplied your changes.")),
        "actual explicitly requested recovery success",
      );
      await waitState(
        (s) =>
          s.head.oid === remoteTip &&
          s.head.behind === 0 &&
          s.trackingTip === remoteTip &&
          s.stashRuns === 1,
        "actual Pull/refetch after confirmed reapply",
      );
      trace = await expectCalls([
        ...fetchTrace,
        ["git_pull", "dirty-refused"],
        ["git_pull", "dirty-refused"],
        ["git_pull_autostash", "reapplied"],
      ]);
      checkPullArgs(trace);
      assert.deepEqual(trace.at(-1).state.entries, before.entries);
      await sameWorking(before.entries);
      evidence(
        "GE-GIT-002",
        "real-pull-dirty-refusal-cancel-and-explicit-reapply",
        variant,
      );

      const pushInitial = await navigate("push");
      assert.equal(pushInitial.head.oid, localTip);
      assert.equal(pushInitial.head.upstream, "origin/review-nav");
      assert.equal(pushInitial.head.ahead, 1);
      await enterPush();
      await setOffline(true);
      await until(
        () =>
          evaluate(
            `${dialogContains("Push to origin/review-nav (you're offline)")} && [...document.querySelectorAll(${JSON.stringify(dialog + " button")})].some(e=>e.innerText.trim()==="Push to origin/review-nav (you're offline)"&&e.disabled)`,
          ),
        "offline holds already-open exact push destination",
      );
      await actualClick(
        dialog + " button",
        "Push to origin/review-nav (you're offline)",
        true,
      );
      await actualClick(dialog + " button", "Cancel");
      await until(
        () => evaluate(`${held(fetchButton)} && ${held(pullButton)}`),
        "actual offline Fetch/Pull disabled",
      );
      assert.ok(
        await evaluate(
          `[document.querySelector(${JSON.stringify(fetchButton)}),document.querySelector(${JSON.stringify(pullButton)})].every(e=>document.getElementById(e.getAttribute("aria-describedby"))?.innerText.includes("You're offline"))`,
        ),
        "offline refusal reason should be accessible, not just visual",
      );
      await actualClick(fetchButton, undefined, true);
      await actualClick(pullButton, undefined, true);
      await expectCalls([]);
      await setOffline(false);
      await until(
        () => evaluate(`${enabled(fetchButton)} && ${enabled(pullButton)}`),
        "reconnect unlocks manual sync",
      );
      await delay(400);
      await expectCalls([]); // refused while offline; nothing queued on reconnect.
      await sameWorking(pushInitial.entries);
      await enterPush();
      await actualClick(dialog + " button", "Push to origin/review-nav");
      await until(
        () => evaluate(toastContains("Push refused: remote branch advanced")),
        "actual rejected Push error",
      );
      trace = await expectCalls([["git_push", "remote-refused"]]);
      const args = {
        repoPath: repo,
        setUpstream: false,
        force: false,
        branch: "feat/nav",
        remote: "origin",
        remoteBranch: "review-nav",
      };
      assert.deepEqual(trace[0].payload, args);
      assert.equal(trace[0].state.remoteTip, oldTip);
      assert.equal(trace[0].state.head.oid, localTip);
      await sameWorking(pushInitial.entries);
      await enterPush();
      await actualClick(dialog + " button", "Push to origin/review-nav");
      await until(
        () => evaluate(toastContains("Pushed feat/nav to origin/review-nav")),
        "actual exact destination Push success",
      );
      await waitState(
        (s) =>
          s.remoteTip === localTip &&
          s.trackingTip === localTip &&
          s.head.ahead === 0 &&
          s.head.oid === localTip,
        "actual pushed ref refresh",
      );
      trace = await expectCalls([
        ["git_push", "remote-refused"],
        ["git_push", "pushed"],
      ]);
      assert.ok(
        trace.every((t) => JSON.stringify(t.payload) === JSON.stringify(args)),
        "both pushes must keep the exact named branch/remote and non-force safety",
      );
      await sameWorking(pushInitial.entries);
      evidence(
        "GE-GIT-002",
        "real-push-named-destination-offline-no-queued-write-and-retry",
        variant,
      );

      const diverged = await navigate("diverged");
      assert.equal(diverged.head.behind, 1);
      assert.equal(diverged.head.ahead, 1);
      await until(
        () =>
          evaluate(
            `${held(pullButton)} && ${labelIncludes(pullButton, "branch has diverged")} && ${labelIncludes(pullButton, "origin/feat/nav")}`,
          ),
        "actual ff-only Pull held with divergence explanation",
      );
      await actualClick(pullButton, undefined, true);
      await expectCalls([]);
      await actualClick('button[aria-label="Pull options"]');
      await until(
        () =>
          evaluate(
            '[...document.querySelectorAll(\'[role="menuitem"]\')].some(e=>e.innerText.includes("Pull with rebase")) && [...document.querySelectorAll(\'[role="menuitem"]\')].some(e=>e.innerText.includes("Pull with merge"))',
          ),
        "real explicit reconciliation choices",
      );
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await expectCalls([]);
      assert.equal((await state()).head.oid, diverged.head.oid);
      await sameWorking(diverged.entries);
      evidence(
        "GE-GIT-002",
        "real-diverged-fast-forward-pull-held-no-write",
        variant,
      );
    } catch (error) {
      const snapshot = await evaluate(
        `(() => ({url:location.href,calls:JSON.parse(document.documentElement?.dataset.fixtureSyncCalls??"[]"),status:JSON.parse(document.documentElement?.dataset.fixtureSyncRead??"{}"),body:document.body?.innerText.slice(0,2600)}))()`,
      ).catch(() => null);
      console.error("Sync journey failed:", JSON.stringify(snapshot));
      throw error;
    } finally {
      // Do not leave this shared Chromium suite offline.
      if (!(await evaluate("navigator.onLine").catch(() => true)))
        await setOffline(false);
    }
  }
}
