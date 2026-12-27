// Actual Repositories entry actions, native picker/clone via strict synthetic
// IPC, real validation, recents persistence, and exact active repository tabs.
import assert from "node:assert/strict";

export async function verifyOpenCloneJourney({
  fixture,
  send,
  evaluate,
  until,
  evidence,
}) {
  const local = "/E2E/local-checkout";
  const invalid = "/E2E/non-repo";
  const parent = "/E2E/clone-destination";
  const clone = parent + "/example-repo";
  const url = "https://git.example.test/demo/example-repo.git";
  const dialog = '[role="dialog"]';
  const calls = () =>
    evaluate(
      'JSON.parse(document.documentElement.dataset.fixtureOpenCloneCalls ?? "[]")',
    );
  const wait = (expr, label) => until(() => evaluate(expr), label);
  const click = async (selector, text) => {
    const point = await until(
      () =>
        evaluate(`(()=>{
      const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>(${text ? "e.innerText.trim()===" + JSON.stringify(text) : "true"})&&!e.disabled&&e.getAttribute("aria-disabled")!=="true");
      if(!e)return null;
      e.scrollIntoView({block:"nearest"});
      const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      return r.width&&r.height&&e.contains(document.elementFromPoint(x,y))?{x,y}:null;
    })()`),
      "visible " + (text || selector),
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
  const input = async (selector, value, replace = false) => {
    await click(selector);
    if (replace) {
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "a",
        code: "KeyA",
        modifiers: 2,
        windowsVirtualKeyCode: 65,
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "a",
        code: "KeyA",
        modifiers: 2,
        windowsVirtualKeyCode: 65,
      });
    }
    await send("Input.insertText", { text: value });
    await wait(
      `document.querySelector(${JSON.stringify(selector)}).value===${JSON.stringify(value)}`,
      "exact typed " + selector,
    );
  };
  const actions = '[aria-label="Repository actions"] button';
  const open = () => click(actions, "Open repository");
  const startClone = () => click(actions, "Clone");
  const btn = (text) => click(dialog + " button", text);
  const repos = () => click("#work-tab-repositories");
  const tabIds = () =>
    evaluate(
      '[...document.querySelectorAll("[data-document-kind=repository]")].map(e=>e.dataset.workDocument)',
    );
  const noNewRecents = async () =>
    assert.ok(
      !(await calls()).some(
        (x) =>
          x.command === "plugin:store|save" &&
          x.args.some((r) => [local, clone, invalid].includes(r.path)),
      ),
    );
  const landing = async (path) => {
    const id = JSON.stringify(["repository", path]);
    await wait(
      `document.querySelector("[data-fixture-actual-repo-landing]")?.dataset.fixtureActualRepoLanding===${JSON.stringify(path)} && document.querySelector("[data-fixture-actual-repo-landing]")?.dataset.fixtureActualRepoTab==="changes" && [...document.querySelectorAll("[data-document-kind=repository]")].some(t=>t.dataset.workDocument===${JSON.stringify(id)}&&t.querySelector("[role=tab]")?.getAttribute("aria-selected")==="true")`,
      "selected exact repository " + path,
    );
  };
  const setupClone = async () => {
    await startClone();
    await click(dialog + ' [role="tab"]', "URL");
    await input(
      dialog + ' input[placeholder="https://github.com/user/repo.git"]',
      url,
    );
    await input(
      dialog + ' input[placeholder="Choose a folder to clone into…"]',
      parent,
      true,
    );
    await wait(
      `[...document.querySelectorAll(${JSON.stringify(dialog + " p span")})].some(e=>e.textContent===${JSON.stringify(clone)} && e.getBoundingClientRect().height>0)`,
      "exact clone destination preview",
    );
  };
  const operations = async () =>
    (await calls()).filter((x) =>
      [
        "clone_repo",
        "validate_repo",
        "forge_clone",
        "git_clone",
        "create_repo",
      ].includes(x.command),
    );
  for (const [layout, dark, width] of [
    ["vertical", 0, 1440],
    ["compact", 1, 1024],
  ]) {
    const variant = layout + "/" + (dark ? "dark" : "light");
    const page =
      fixture +
      `?page=repositories&open-clone-e2e=1&folder-grid=1&layout=${layout}&dark=${dark}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url: page });
    await wait(
      `location.href===${JSON.stringify(page)} && !!document.querySelector(${JSON.stringify(actions)})`,
      "actual repositories toolbar",
    );
    const before = await tabIds();
    await open();
    await until(
      async () => (await calls()).some((x) => x.outcome === "cancelled"),
      "picker cancellation",
    );
    assert.deepEqual(await operations(), []);
    assert.deepEqual(await tabIds(), before);
    await noNewRecents();
    await open();
    await wait(
      `document.body.innerText.includes(${JSON.stringify(invalid + " is not a git repository")})`,
      "visible invalid repo error",
    );
    assert.deepEqual(await operations(), [
      {
        command: "validate_repo",
        args: { path: invalid },
        outcome: "notARepo",
      },
    ]);
    assert.deepEqual(await tabIds(), before);
    await noNewRecents();
    await open();
    await landing(local);
    const localId = JSON.stringify(["repository", local]);
    assert.deepEqual(new Set(await tabIds()), new Set([...before, localId]));
    assert.ok(
      (await calls()).some(
        (x) => x.command === "plugin:store|save" && x.args[0].path === local,
      ),
    );
    await repos();
    await wait(
      `!!document.querySelector('[data-repo-path="${local}"]')`,
      "local checkout listed",
    );
    await wait(
      `document.querySelector('[data-repo-path="${local}"] .repositories-branch')?.getAttribute("title")==="local-main"`,
      "exact local checkout branch",
    );
    evidence(
      "GE-REP-001",
      "real-picker-cancel-invalid-no-row-then-exact-open",
      variant,
    );
    await setupClone();
    await btn("Cancel");
    await wait("!document.querySelector('[role=dialog]')", "cancel clone");
    assert.ok(!(await operations()).some((x) => x.command === "clone_repo"));
    const beforeClone = await tabIds();
    await setupClone();
    await btn("Clone");
    await wait(
      'document.body.innerText.includes("E2E clone refused")&&!!document.querySelector("[role=dialog]")',
      "clone failure remains editable",
    );
    const cloneArgs = {
      url,
      parentDir: parent,
      dirName: null,
      recurseSubmodules: false,
    };
    assert.deepEqual((await operations()).slice(-1), [
      { command: "clone_repo", args: cloneArgs, outcome: "refused" },
    ]);
    assert.deepEqual(await tabIds(), beforeClone);
    assert.ok(
      !(await calls()).some(
        (x) =>
          x.command === "plugin:store|save" &&
          x.args.some((r) => r.path === clone),
      ),
    );
    await btn("Clone");
    await landing(clone);
    await wait(
      "!document.querySelector('[role=dialog]')",
      "successful clone closes",
    );
    assert.deepEqual((await operations()).slice(-3), [
      { command: "clone_repo", args: cloneArgs, outcome: "refused" },
      { command: "clone_repo", args: cloneArgs, outcome: "cloned" },
      { command: "validate_repo", args: { path: clone }, outcome: "validated" },
    ]);
    const cloneId = JSON.stringify(["repository", clone]);
    assert.deepEqual(
      new Set(await tabIds()),
      new Set([...beforeClone, cloneId]),
    );
    const saved = (await calls())
      .filter((x) => x.command === "plugin:store|save")
      .at(-1).args;
    assert.equal(saved[0].path, clone);
    assert.equal(saved.filter((r) => r.path === local).length, 1);
    assert.equal(saved.filter((r) => r.path === clone).length, 1);
    assert.ok(!saved.some((r) => r.path === invalid));
    await repos();
    await wait(
      `!!document.querySelector('[data-repo-path="${clone}"]')&&!!document.querySelector('[data-repo-path="${local}"]')`,
      "both exact saved repositories listed",
    );
    await wait(
      `document.querySelector('[data-repo-path="${clone}"] .repositories-branch')?.getAttribute("title")==="remote-main" && document.querySelector('[data-repo-path="${local}"] .repositories-branch')?.getAttribute("title")==="local-main"`,
      "distinct exact checkout branches",
    );
    evidence(
      "GE-REP-001",
      "real-url-clone-cancel-refusal-and-exact-retry-opens",
      variant,
    );
  }
}
