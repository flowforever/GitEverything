// Exercise the actual Repositories Auto Scan button, result modal, validation,
// registration and reload. Only the native folder-picker/scan/validation and
// store transport are synthetic; the real settings writer owns persistence.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function verifyAutoScanJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const root = "/Projects";
  const known = [
    root + "/orbit-ui",
    root + "/api-gateway",
    root + "/design-system",
  ];
  const team = root + "/team/checkout";
  const personal = root + "/personal/checkout";
  const nested = team + "/nested-repo";
  const alias = root + "/orbit-ui-alias";
  const bare = root + "/backup.git";
  const dialog = '[role="dialog"]';
  const checkbox = (name) => `[role="checkbox"][aria-label="${name}"]`;
  const teamBox = checkbox("checkout · team/checkout");
  const personalBox = checkbox("checkout · personal/checkout");
  const nestedBox = checkbox("nested-repo · team/checkout/nested-repo");
  const aliasBox = checkbox("orbit-ui-alias · orbit-ui-alias");
  const bareBox = checkbox("backup.git · backup.git");
  const reads = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureScanReads??"[]")',
    );
  const saved = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureScanSaved??"[]")',
    );
  const calls = async (command) =>
    (await reads()).filter((x) => x.command === command);
  const tabs = () =>
    evaluate(
      '[...document.querySelectorAll("[data-work-tab]")].map(e=>[e.getAttribute("data-work-tab"),e.getAttribute("aria-selected")])',
    );
  const row = (path) => '[data-repo-path="' + path + '"]';
  const hasRow = (path) =>
    `!!document.querySelector(${JSON.stringify(row(path))})`;
  const actualClick = async (css, text) => {
    const point = await until(
      () =>
        evaluate(`(() => {
      const el=[...document.querySelectorAll(${JSON.stringify(css)})].find(e=>${text ? "e.innerText.trim()===" + JSON.stringify(text) : "true"}&&!e.disabled&&e.getAttribute("aria-disabled")!=="true");
      if(!el)return null;
      el.scrollIntoView({block:"nearest",inline:"nearest"});
      const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);
      return r.width>0&&r.height>0&&hit&&el.contains(hit)?{x,y}:null;
    })()`),
      "visible Auto Scan control " + (text || css),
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
  const button = (text) => actualClick(dialog + " button", text);
  const dialogText = (text) =>
    `document.querySelector(${JSON.stringify(dialog)})?.innerText.includes(${JSON.stringify(text)})`;
  const exactValidation = async (paths) => {
    const seen = (await calls("validate_repo")).map((x) => x.args.path);
    assert.deepEqual(
      seen,
      paths,
      "only precise selected/submitted checkouts can be validated",
    );
  };
  const noGitWrites = async () => {
    assert.ok(
      !(await reads()).some((x) =>
        [
          "forge_clone",
          "git_clone",
          "git_worktree_add",
          "git_checkout_branch",
        ].includes(x.command),
      ),
      "Auto Scan attempted a clone, checkout, or Git mutation",
    );
  };
  const checkCommitted = async (paths) => {
    const snapshots = await saved();
    const recent = snapshots.at(-1);
    assert.ok(recent, "actual mocked native store saved settings");
    assert.deepEqual(
      recent.map((x) => x.path),
      [...known, ...paths],
      "only precise eligible checkout paths persisted, existing order retained",
    );
    for (const entry of recent.filter((x) => paths.includes(x.path)))
      assert.equal(
        entry.lastOpenedAt,
        "",
        "Auto Scan must not pretend an added repo was opened",
      );
    return recent;
  };
  const waitScanOpen = async () => {
    await actualClick("button", "Auto Scan");
    await until(
      () =>
        evaluate(
          `${dialogText("Auto Scan results")} && ${dialogText("Available to add: 3")}`,
        ),
      "actual scan modal with eligible rows",
    );
  };
  for (const [layout, dark, width] of [
    ["vertical", "0", 1440],
    ["compact", "1", 1024],
  ]) {
    const variant = layout + "/" + (dark === "1" ? "dark" : "light");
    const url =
      fixture + `?page=repositories&layout=${layout}&dark=${dark}&scan-e2e=1`;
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
            `location.href===${JSON.stringify(url)} && ${known.map(hasRow).join(" && ")} && [...document.querySelectorAll("button")].some(e=>e.innerText.trim()==="Auto Scan")`,
          ),
        "actual Repositories list before scanning",
        30000,
      );
      const beforeTabs = await tabs();
      assert.ok(beforeTabs.length > 0);
      assert.equal(
        await evaluate(
          `!!document.querySelector(${JSON.stringify(row(team))})`,
        ),
        false,
      );
      await actualClick("button", "Auto Scan");
      await until(
        async () => (await calls("plugin:dialog|open")).length === 1,
        "actual cancelled folder-picker IPC",
      );
      await delay(250);
      assert.equal(
        (await calls("scan_local_repositories")).length,
        0,
        "cancelled picker must not scan",
      );
      assert.equal(
        await evaluate(`!!document.querySelector(${JSON.stringify(dialog)})`),
        false,
      );
      assert.deepEqual(await tabs(), beforeTabs);
      await waitScanOpen();
      assert.equal((await calls("scan_local_repositories")).length, 1);
      assert.equal((await calls("scan_local_repositories"))[0].args.path, root);
      assert.ok(
        await evaluate(
          `${dialogText("Scan stopped at its safety limit")} && ${dialogText("Some paths could not be read and were skipped")}`,
        ),
      );
      assert.equal(
        await evaluate(
          `!!document.querySelector(${JSON.stringify(checkbox("orbit-ui · orbit-ui"))}) || !!document.querySelector(${JSON.stringify(aliasBox)})`,
        ),
        false,
        "known checkout and filesystem-identity alias must be hidden",
      );
      assert.ok(
        (await calls("local_checkout_directory_keys")).some(
          (x) =>
            x.args.paths.includes(alias) && x.args.paths.includes(known[0]),
        ),
        "actual checkout directory identity query proved alias equivalence",
      );
      assert.equal(
        await evaluate(
          `document.querySelector(${JSON.stringify(bareBox)})?.getAttribute("aria-disabled")==="true"`,
        ),
        true,
        "defensive bare result may not be registered",
      );
      await exactValidation([]);
      assert.deepEqual(await tabs(), beforeTabs);
      evidence(
        "GE-REP-002",
        "real-auto-scan-cancel-identity-dedup-and-partial-warning",
        variant,
      );

      // Actual same-name checkbox selection then the real settings writer.
      await actualClick(teamBox);
      await button("Add selected (1)");
      await until(
        () =>
          evaluate(
            `${dialogText("Repositories added: 1.")} && !document.querySelector(${JSON.stringify(teamBox)}) && !!document.querySelector(${JSON.stringify(personalBox)})`,
          ),
        "selected checkout saved, same-name sibling remains",
      );
      await exactValidation([team]);
      await checkCommitted([team]);
      assert.deepEqual(await tabs(), beforeTabs);
      await button("Add all (2)");
      await until(
        () =>
          evaluate(
            `${dialogText("Repositories added: 2.")} && ${dialogText("Could not add: 1. You can retry.")} && document.querySelector(${JSON.stringify(nestedBox)})?.getAttribute("aria-checked")==="true" && !document.querySelector(${JSON.stringify(personalBox)})`,
          ),
        "bulk add retains successful sibling and rejects mismatched validation root",
      );
      await exactValidation([team, personal, nested]);
      await checkCommitted([team, personal]);
      assert.deepEqual(await tabs(), beforeTabs);
      await button("Add selected (1)");
      await until(
        () =>
          evaluate(
            `${dialogText("Repositories added: 3.")} && !${dialogText("Could not add: 1. You can retry.")} && !document.querySelector(${JSON.stringify(nestedBox)})`,
          ),
        "only failed exact nested path retried and registered",
      );
      await exactValidation([team, personal, nested, nested]);
      await checkCommitted([team, personal, nested]);
      await noGitWrites();
      await button("Done");
      await until(
        () =>
          evaluate(
            `!document.querySelector(${JSON.stringify(dialog)}) && ${[...known, team, personal, nested].map(hasRow).join(" && ")}`,
          ),
        "actual UI exposes precise registered repository paths",
      );
      assert.equal(
        await evaluate(
          `!!document.querySelector(${JSON.stringify(row(alias))}) || !!document.querySelector(${JSON.stringify(row(bare))})`,
        ),
        false,
      );
      assert.deepEqual(
        await tabs(),
        beforeTabs,
        "Auto Scan must not open repository tabs",
      );
      evidence(
        "GE-REP-002",
        "real-auto-scan-same-name-selected-batch-retry-exact-store",
        variant,
      );

      // Browser reload does not execute a test-only setState. Seed comes from
      // the mocked native store's saved records; the real UI must render them.
      await send("Page.reload");
      await until(
        () =>
          evaluate(
            `location.href===${JSON.stringify(url)} && ${[...known, team, personal, nested].map(hasRow).join(" && ")}`,
          ),
        "registered exact paths restored from persistent settings",
        30000,
      );
      assert.deepEqual(await tabs(), beforeTabs);
      await actualClick("button", "Auto Scan");
      await until(
        async () => (await calls("plugin:dialog|open")).length === 1,
        "actual cancelled picker on fresh reload",
      );
      await delay(200);
      await actualClick("button", "Auto Scan");
      await until(
        () =>
          evaluate(
            `${dialogText("Available to add: 0")} && !!document.querySelector(${JSON.stringify(bareBox)})`,
          ),
        "all valid saved checkouts excluded after reload; only defensive bare remains",
      );
      assert.equal(
        await evaluate(
          `[...document.querySelectorAll(${JSON.stringify(dialog + " button")})].some(e=>e.innerText.trim()==="Add all (0)"&&e.disabled)`,
        ),
        true,
      );
      await exactValidation([]);
      await noGitWrites();
      await button("Done");
      assert.deepEqual(await tabs(), beforeTabs);
      evidence(
        "GE-REP-002",
        "real-auto-scan-reload-dedup-and-no-new-tabs-or-clone",
        variant,
      );
    } catch (error) {
      const state = await evaluate(
        `(() => ({url:location.href,reads:JSON.parse(document.documentElement?.dataset.fixtureScanReads??"[]"),saved:JSON.parse(document.documentElement?.dataset.fixtureScanSaved??"[]"),body:document.body?.innerText.slice(0,1800)}))()`,
      ).catch(() => null);
      console.error("Auto Scan journey failed:", JSON.stringify(state));
      throw error;
    }
  }
}
