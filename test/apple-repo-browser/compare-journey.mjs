// Real local-branch Compare operation reached through the repository's Tools
// menu and actual CompareBranchCombobox. The IPC fixture refuses Git writes.
import assert from "node:assert/strict";

export async function verifyLocalCompareJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const repo = "/synthetic/orbit-ui/.worktrees/nav";
  const trigger = '[aria-label="Compare with branch"]';
  const filter = 'input[placeholder="Filter branches…"]';
  const reads = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureCompareReads??"[]")',
    );
  const hasRead = async (command, fields) =>
    (await reads()).some(
      (entry) =>
        entry.command === command &&
        entry.payload.repoPath === repo &&
        Object.entries(fields).every(([k, v]) => entry.payload[k] === v),
    );
  const actualClick = async (css, exactText) => {
    const point = await until(
      () =>
        evaluate(`(() => {
        const nodes=[...document.querySelectorAll(${JSON.stringify(css)})];
        const el=nodes.find(e=>${exactText ? "(e.innerText.trim()===" + JSON.stringify(exactText) + ' || [...e.querySelectorAll("span")].some(s=>s.innerText.trim()===' + JSON.stringify(exactText) + "))" : "true"} &&
          !e.disabled && e.getAttribute("aria-disabled")!=="true");
        if(!el)return null;
        el.scrollIntoView({block:"nearest",inline:"nearest"});
        const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        const hit=document.elementFromPoint(x,y);
        return r.width>0&&r.height>0&&hit&&el.contains(hit)?{x,y}:null;
      })()`),
      "visible Compare control " + (exactText || css),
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
  const verifyComparison = async (base, path, uniqueText, subjectWord) => {
    const pair = { base, compare: "feat/nav" };
    await until(
      async () =>
        (await hasRead("git_compare_branches", pair)) &&
        (await hasRead("git_branch_diff_files", pair)) &&
        (await hasRead("git_merge_base", pair)) &&
        (await hasRead("git_branch_file_diff", { ...pair, filePath: path })) &&
        (await evaluate(`(() => {
          const picker=document.querySelector(${JSON.stringify(trigger)});
          const list=document.querySelector('[role="listbox"][aria-label="Compare selection"]');
          const files=document.querySelector('[role="listbox"][aria-label="Changed files"]');
          const row=files?.querySelector(${JSON.stringify('[data-path="' + path + '"]')});
          return picker?.innerText.trim()===${JSON.stringify(base)} &&
            list?.innerText.includes(${JSON.stringify("E2E " + subjectWord + " compare ahead")}) &&
            list?.innerText.includes(${JSON.stringify("E2E " + subjectWord + " compare behind")}) &&
            list?.innerText.includes("1 ahead") && list?.innerText.includes("1 behind") &&
            list.querySelector('[data-row="all"]')?.getAttribute("aria-selected")==="true" &&
            files?.querySelectorAll('[data-path]').length===1 &&
            row?.getAttribute("aria-selected")==="true" &&
            document.querySelector(".ge-repo-detail-pane")?.innerText.includes(${JSON.stringify(uniqueText)});
        })()`)),
      "exact pair and actual distinct comparison Diff " + base,
      30000,
    );
  };

  for (const [layout, palette, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
  ]) {
    const variant = layout + "/" + palette;
    const url =
      fixture +
      `?mode=history&docs=1&compare-e2e=1&layout=${layout}&palette=${palette}`;
    try {
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await until(
        () =>
          evaluate(
            `location.href===${JSON.stringify(url)} && document.querySelector("[data-docs-repo-tab]")?.dataset.docsRepoTab==="history" && !!document.querySelector('button[aria-label="Repository tools"]')`,
          ),
        "actual repository route before opening Compare",
      );
      await actualClick('button[aria-label="Repository tools"]');
      await actualClick('[role="menuitem"]', "Compare");
      await until(
        () =>
          evaluate(
            'document.querySelector("[data-docs-repo-tab]")?.dataset.docsRepoTab==="compare"',
          ),
        "actual Tools menu selected Compare tab",
      );
      await verifyComparison(
        "master",
        "src/navigation/source-map.ts",
        "masterCompareOnly",
        "master",
      );
      await actualClick(trigger);
      await until(
        () =>
          evaluate(
            `!!document.querySelector(${JSON.stringify(filter)}) && [...document.querySelectorAll('[role="option"]')].some(e=>e.innerText.includes("release/next"))`,
          ),
        "actual compare target popup",
      );
      const names = await evaluate(
        `[...document.querySelectorAll('[role="option"]')].map(e=>e.innerText)`,
      );
      assert.ok(names.some((name) => name.includes("release/next-hotfix")));
      assert.ok(names.some((name) => name.includes("master")));
      assert.equal(
        names.some(
          (name) =>
            name.includes("archived/hidden") ||
            name.includes("gd/session/hidden") ||
            name === "feat/nav",
        ),
        false,
        "current, archived and internal session branches are not selectable",
      );
      // Real input and option selection: distinguish the local slashed ref
      // from a similar prefix and never reinterpret it as a remote.
      await actualClick(filter);
      await send("Input.insertText", { text: "release/next" });
      await until(
        () =>
          evaluate(
            `document.querySelector(${JSON.stringify(filter)})?.value==="release/next" && [...document.querySelectorAll('[role="option"]')].some(e=>e.innerText.includes("release/next-hotfix"))`,
          ),
        "actual branch filter matches both similar names",
      );
      await actualClick('[role="option"]', "release/next");
      await verifyComparison(
        "release/next",
        "src/navigation/resolve.ts",
        "releaseNextCompareOnly",
        "release",
      );
      assert.equal(
        await evaluate(
          'document.querySelector(".ge-repo-detail-pane")?.innerText.includes("masterCompareOnly")',
        ),
        false,
        "old comparison content must not persist after new target settles",
      );
      const calls = await reads();
      const pairCalls = calls.filter((x) =>
        [
          "git_compare_branches",
          "git_branch_diff_files",
          "git_branch_file_diff",
          "git_merge_base",
        ].includes(x.command),
      );
      assert.ok(pairCalls.length >= 8);
      assert.ok(
        pairCalls.every(
          (x) =>
            x.payload.repoPath === repo &&
            ["master", "release/next"].includes(x.payload.base) &&
            x.payload.compare === "feat/nav",
        ),
      );
      assert.deepEqual(
        await evaluate(
          'JSON.parse(document.documentElement.dataset.fixtureCompareWrites??"[]")',
        ),
        [],
        "compare selection must not attempt checkout, fetch or any other Git write",
      );
      const head = await evaluate(
        'JSON.parse(document.documentElement.dataset.fixtureCompareHead??"{}")',
      );
      assert.equal(head.name, "feat/nav");
      assert.equal(head.oid, "a13b92e".padEnd(40, "1"));
      evidence(
        "GE-GIT-005",
        "real-local-branch-compare-exact-refs-no-write",
        variant,
      );
    } catch (error) {
      const state = await evaluate(
        `(() => ({url:location.href,reads:JSON.parse(document.documentElement?.dataset.fixtureCompareReads??"[]"),writes:JSON.parse(document.documentElement?.dataset.fixtureCompareWrites??"[]"),body:document.body?.innerText.slice(0,2400)}))()`,
      ).catch(() => null);
      console.error("Compare journey failed:", JSON.stringify(state));
      throw error;
    }
  }
}
