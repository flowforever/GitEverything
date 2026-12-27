import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

// Full production src/main/ App/ RepositoryView/ RemotePrView navigation.
// Only fixture Git/forge/profile native reads are synthetic.
export async function verifyWorkspaceTabJourney({
  fixture,
  send,
  evaluate,
  until,
  click,
  evidence,
  repos,
  read,
  calls,
  safe,
}) {
  const main = "/synthetic/orbit-ui";
  const repoId = JSON.stringify(["repository", main]);
  const mrId = JSON.stringify(["git.example.test", "team/orbit-ui", 142]);
  const title = "Resolve workspace entry against source mapping";
  const tabSelector = (id) => `[data-work-tab=${JSON.stringify(id)}]`;
  const count = (id) =>
    evaluate(
      `document.querySelectorAll(${JSON.stringify(tabSelector(id))}).length`,
    );
  const visible = (selector) =>
    evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});return !!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility==="visible"})()`,
    );
  const selected = () =>
    evaluate(
      `[...document.querySelectorAll('[data-work-tab][aria-selected="true"]')].map(e=>e.dataset.workTab)`,
    );
  async function select(id, panel) {
    await until(
      async () =>
        JSON.stringify(await selected()) === JSON.stringify([id]) &&
        (await visible(panel)),
      "selected exact " + id + " and visible panel " + panel,
      30000,
    );
  }
  async function pointer(selector) {
    const p = await until(
      () =>
        evaluate(
          `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||!e.getClientRects().length||e.disabled)return null;e.scrollIntoView({block:"center",inline:"nearest"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y);return h&&(h===e||e.contains(h))?{x,y}:null})()`,
        ),
      "click exact " + selector,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...p,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...p,
      button: "left",
      clickCount: 1,
    });
  }
  async function key(key, code = key, modifiers = 0, virtual) {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      modifiers,
      ...(virtual
        ? { windowsVirtualKeyCode: virtual, nativeVirtualKeyCode: virtual }
        : {}),
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      modifiers,
      ...(virtual
        ? { windowsVirtualKeyCode: virtual, nativeVirtualKeyCode: virtual }
        : {}),
    });
  }
  async function chooseTab(id, panel) {
    await pointer(tabSelector(id));
    await select(id, panel);
  }
  async function activeStyle() {
    // Move away to distinguish persistent inactive paint from allowed hover.
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: 1390,
      y: 680,
    });
    await delay(300);
    const out = await evaluate(
      `(()=>{const selected=document.querySelector('[data-work-tab][aria-selected="true"]');const group=selected?.closest('[data-glass-group="workspace"]');if(!group||!group.hasAttribute('data-glass-ready'))return null;const wrappers=[...group.querySelectorAll('.work-document-pill')].filter(e=>e.getClientRects().length);const active=selected.closest('.work-document-pill')||selected;const layer=group.querySelector('[data-glass-selection]');const l=layer?.getBoundingClientRect(),a=active.getBoundingClientRect();return {inactive:wrappers.filter(e=>!e.classList.contains('is-current')).map(e=>({background:getComputedStyle(e).backgroundColor,image:getComputedStyle(e).backgroundImage})),n:group.querySelectorAll('[data-glass-selection]').length,layerVisible:!!l&&l.width>0&&l.height>0&&Math.abs(l.left-a.left)<3&&Math.abs(l.top-a.top)<3&&Math.abs(l.width-a.width)<4,active:active.classList.contains('is-current')};})()`,
    );
    assert.ok(
      out &&
        out.active &&
        out.n === 1 &&
        out.layerVisible &&
        out.inactive.length > 0,
      JSON.stringify(out),
    );
    assert.ok(
      out.inactive.every(
        (x) => x.background === "rgba(0, 0, 0, 0)" && x.image === "none",
      ),
      JSON.stringify(out),
    );
  }
  await send("Page.navigate", {
    url: fixture + "?profile=workspace-tabs&mode=changes",
  });
  await until(
    () => visible(tabSelector("repositories")),
    "actual App initial workspace",
    90000,
  );
  await repos();
  await click("button", "Open repository");
  await select(repoId, "#work-repository-panel");
  assert.equal(await count(repoId), 1);
  await click("[role=tab]", "Merge Requests");
  await until(
    () => visible('#work-repository-panel [data-repo-tab="pulls"]'),
    "real Repo MR list",
  );
  await until(
    () =>
      evaluate(
        `[...document.querySelectorAll('[data-row]')].some(e=>e.dataset.row==="remote:142"&&e.textContent.includes(${JSON.stringify(title)}))`,
      ),
    "exact MR row",
  );
  await pointer('[data-row="remote:142"]');
  await select(mrId, "#work-mr-panel");
  await until(
    () =>
      evaluate(
        `document.querySelector('#work-mr-panel')?.innerText.includes(${JSON.stringify(title)})&&document.querySelector('#work-mr-panel')?.innerText.includes("Resolve workspace packages against the source snapshot")`,
      ),
    "actual exact MR title and body",
    30000,
  );
  assert.equal(await count(mrId), 1);
  await pointer('#work-mr-panel [data-review-section="commits"]');
  await until(
    () =>
      evaluate(
        `document.querySelector('#work-mr-panel [data-review-section="commits"]')?.getAttribute("aria-pressed")==="true"`,
      ),
    "actual MR commits selected",
  );
  await chooseTab("home", "#work-home-panel");
  await chooseTab("repositories", "#work-repositories-panel");
  await chooseTab(repoId, "#work-repository-panel");
  await until(
    () => visible('#work-repository-panel [data-repo-tab="pulls"]'),
    "Repo Pulls restored after workspace switch",
  );
  await chooseTab(mrId, "#work-mr-panel");
  await until(
    () =>
      evaluate(
        `document.querySelector('#work-mr-panel [data-review-section="commits"]')?.getAttribute("aria-pressed")==="true"`,
      ),
    "exact MR section restored",
  );
  await key(",", "Comma", 2, 188);
  await select("settings", "#work-settings-panel");
  await key("F1", "F1", 0, 112);
  await select("help", "#work-help-panel");
  await key("F1", "F1", 0, 112);
  assert.equal(await count("help"), 1);
  await chooseTab("settings", "#work-settings-panel");
  await key(",", "Comma", 2, 188);
  assert.equal(await count("settings"), 1);
  await pointer('[data-rail-item="appearance"]');
  await until(
    () => visible("input[type=radio][value=horizontal]"),
    "actual Appearance controls",
  );
  await pointer("input[type=radio][value=horizontal]");
  await until(
    () =>
      evaluate(
        `document.querySelector('.work-layout-toggle')?.dataset.layout==="horizontal"`,
      ),
    "actual horizontal layout",
  );
  await chooseTab(mrId, "#work-mr-panel");
  await activeStyle();
  await chooseTab(repoId, "#work-repository-panel");
  await activeStyle();
  await pointer('button[aria-label="Close Help tab"]');
  await until(
    async () => (await count("help")) === 0,
    "background Help closed",
  );
  assert.deepEqual(await selected(), [repoId]);
  await pointer('[data-row="remote:142"]');
  await select(mrId, "#work-mr-panel");
  assert.equal(await count(mrId), 1);
  await chooseTab("settings", "#work-settings-panel");
  await pointer("input[type=radio][value=compact]");
  await until(
    () =>
      evaluate(
        `document.querySelector('.work-layout-toggle')?.dataset.layout==="compact"`,
      ),
    "actual compact layout",
  );
  await chooseTab(mrId, "#work-mr-panel");
  await activeStyle();
  // Actual close shortcut in compact mode: no synthetic direct store dispatch.
  await key("w", "KeyW", 2, 87);
  await until(
    async () => (await count(mrId)) === 0,
    "compact MR closed by Ctrl+W",
  );
  assert.equal(await count(repoId), 1);
  await chooseTab(repoId, "#work-repository-panel");
  await pointer('[data-row="remote:142"]');
  await select(mrId, "#work-mr-panel");
  assert.equal(await count(mrId), 1);
  await chooseTab("settings", "#work-settings-panel");
  await pointer("input[type=radio][value=vertical]");
  await until(
    () =>
      evaluate(
        `document.querySelector('.work-layout-toggle')?.dataset.layout==="vertical"`,
      ),
    "actual vertical layout",
  );
  await chooseTab(mrId, "#work-mr-panel");
  await activeStyle();
  await pointer('button[aria-label="Close team/orbit-ui !142"]');
  await until(async () => (await count(mrId)) === 0, "active MR closed");
  assert.equal(await count(repoId), 1);
  await chooseTab(repoId, "#work-repository-panel");
  await pointer('button[aria-label="Close repository orbit-ui"]');
  await until(async () => (await count(repoId)) === 0, "exact repo tab closed");
  assert.equal(
    (await read("workspace-tabs"))["settings.json"].settings.recentRepos.filter(
      (x) => x.path === main,
    ).length,
    1,
  );
  await safe();
  const used = (await calls()).filter(
    (c) => c.note === "exact-tab-mr-read" && c.command === "forge_pr_view",
  );
  assert.ok(
    used.length > 0 &&
      used.every(
        (c) =>
          c.args.repoPath === main ||
          c.args.repoPath === main + "/.worktrees/nav",
      ),
  );
  evidence(
    "GE-APP-004",
    "actual-app-workspace-tabs-open-restore-dedup-close-inactive-glass",
    "light/horizontal-compact-vertical",
  );
}
