// Actual native branch switch protection using a branch created by the prior
// real Worktree journey and left in this isolated, remote-free fixture.
import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";
import { stashObservationGit } from "./e2e-native-stash.mjs";

export async function testNativeBranch({
  api,
  dom,
  until,
  git: fixtureGit,
  repo,
  out,
  record,
}) {
  const git = stashObservationGit(fixtureGit);
  const root = path.join(process.env.GE_NATIVE_DIR, "home");
  const branch = "e2e-native-linked-clean";
  const file = path.join(repo, "e2e-file.txt");
  assert.equal(
    realpathSync(repo),
    realpathSync(path.join(root, "FixtureCheckout")),
  );
  assert.equal(
    realpathSync(file),
    path.join(realpathSync(repo), "e2e-file.txt"),
  );
  const head = git("rev-parse", "HEAD"),
    index = git("rev-parse", "HEAD^{tree}");
  const indexEntries = git("ls-files", "--stage");
  const headEntry = /^(100644|100755) blob ([a-f0-9]{40})\te2e-file\.txt$/.exec(
    git("ls-tree", "-r", "HEAD"),
  );
  assert.ok(headEntry, "Exact single tracked HEAD entry");
  assert.equal(
    indexEntries,
    headEntry[1] + " " + headEntry[2] + " 0\te2e-file.txt",
  );
  const cleanBytes = readFileSync(file, "utf8");
  const dirtyBytes = cleanBytes + "\ne2e branch-switch tracked fixture\n";
  const guard = () => {
    assert.equal(git("remote"), "");
    assert.equal(
      git("worktree", "list", "--porcelain")
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree ")).length,
      1,
    );
    assert.ok(["main", branch].includes(git("branch", "--show-current")));
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("rev-parse", "refs/heads/" + branch), head);
    assert.equal(git("rev-parse", "refs/heads/main"), head);
    assert.equal(git("ls-files", "--stage"), indexEntries);
    assert.equal(git("rev-parse", "HEAD^{tree}"), index);
    assert.equal(git("stash", "list", "--format=%H"), "");
    assert.ok(["", "M e2e-file.txt"].includes(git("status", "--porcelain")));
  };
  guard();
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(git("status", "--porcelain"), "");
  const expectState = (name, dirty) => {
    guard();
    assert.equal(git("branch", "--show-current"), name);
    assert.equal(git("status", "--porcelain"), dirty ? "M e2e-file.txt" : "");
    assert.equal(readFileSync(file, "utf8"), dirty ? dirtyBytes : cleanBytes);
  };
  const click = createNativeClick({ api, dom, until, guard, label: "branch" });
  const textButton = (name, scope = "") =>
    click(
      "xpath",
      scope +
        "//button[normalize-space(.)=" +
        JSON.stringify(name) +
        " and not(@disabled) and not(@aria-disabled='true')]",
    );
  const dialog = '[data-slot="dialog-content"][data-open]';
  const hasTitle = (title) =>
    dom(
      `return [...document.querySelectorAll(${JSON.stringify(dialog)})].some(d=>d.querySelector('[data-slot="dialog-title"]')?.textContent.trim()===${JSON.stringify(title)})`,
    );
  const title = "You have changes in progress";
  const choose = (label) =>
    textButton(
      label,
      "//*[@data-slot='dialog-content' and @data-open and .//*[normalize-space(.)=" +
        JSON.stringify(title) +
        "]]",
    );
  const openBranch = async (from) =>
    click(
      "xpath",
      "//button[@aria-expanded and normalize-space(.)=" +
        JSON.stringify(from) +
        "]",
    );
  const selectBranch = async (from, to) => {
    await openBranch(from);
    const selector = "button[data-row=" + JSON.stringify(to) + "]";
    await until(
      () =>
        dom(
          `return document.querySelectorAll(${JSON.stringify(selector)}).length===1`,
        ),
      "exact branch row " + to,
    );
    await click("css selector", selector);
  };
  const waitBranch = (name) =>
    until(
      () => git("branch", "--show-current") === name,
      "actual Git branch switch " + name,
      60000,
    );
  // A Git checkout has returned before the active renderer may have settled.
  // Require the *visible* branch trigger and Changes panel to agree with Git
  // and the active checkout. Never seed a change while an older branch or
  // closing menu is still transitioning. The dirty-row deadline stays 45s;
  // no refetch, focus manipulation, or navigation after the edit to force it.
  const repoKey =
    process.platform === "win32"
      ? repo.replace(/\\/g, "/").toLowerCase()
      : repo;
  const expectedTab = JSON.stringify(["repository", repoKey]);
  const observations = [];
  const inspect = (name) =>
    dom(`
    const visible = n => !!n && !n.closest("[hidden]") && n.getClientRects().length>0 && getComputedStyle(n).visibility==="visible" && n.getBoundingClientRect().width>0 && n.getBoundingClientRect().height>0;
    const tab = [...document.querySelectorAll('[data-work-tab][role="tab"]')].filter(visible).find(n=>n.getAttribute('data-work-tab')===${JSON.stringify(expectedTab)});
    const trigger = [...document.querySelectorAll('button[aria-expanded]')].filter(visible).find(n=>n.textContent.trim()===${JSON.stringify(name)});
    const pane = [...document.querySelectorAll('[data-repo-tab="changes"]')].find(visible);
    const rows = [...(pane?.querySelectorAll('[data-row]')??[])].filter(visible).map(n=>({key:n.getAttribute('data-row'),text:n.innerText?.slice(0,100)}));
    const scope = [...(pane?.querySelectorAll('[role="switch"][aria-label="All files"]')??[])].filter(visible);
    return {focused:document.hasFocus(),visibility:document.visibilityState,tabActive:tab?.getAttribute('aria-selected')==='true',branchReady:!!trigger && trigger.getAttribute('aria-expanded')==='false' && !trigger.disabled && trigger.getAttribute('aria-disabled')!=='true',changesVisible:!!pane,scopeAllFiles:scope.length===1?scope[0].getAttribute('aria-checked'):null,clean:!!pane && pane.innerText.includes('No local changes'),rows};`);
  const ready = (o) =>
    o?.visibility === "visible" &&
    o.tabActive &&
    o.branchReady &&
    o.changesVisible;
  const readState = async (phase, name) => {
    const o = await inspect(name);
    const last = observations.at(-1);
    if (
      last?.phase !== phase ||
      JSON.stringify(last.state) !== JSON.stringify(o) ||
      Date.now() - last.at >= 1000
    ) {
      observations.push({ phase, name, at: Date.now(), state: o });
      writeFileSync(
        path.join(out, "native-branch-observations.json"),
        JSON.stringify(observations, null, 2) + "\n",
      );
    }
    return o;
  };
  const waitCleanUi = async (name) => {
    // Some embedded WebDriver sessions leave focus at the closing branch
    // popover. One physical click on the already-selected Changes tab is
    // permitted before seeding an edit, never after an edit to force a poll.
    let initial = await until(
      async () => {
        const state = await readState("before-clean-ui", name);
        return ready(state) && state.scopeAllFiles !== null ? state : false;
      },
      "actual visible scope switch before edit " + name,
      30000,
    );
    if (initial.scopeAllFiles === "true") {
      // Worktree entry can retain All Files and render ordinary inventory
      // rows instead of Changes-only data-row keys. Select the actual scope
      // for this watcher journey before creating any working-file change.
      await click(
        "css selector",
        '[data-repo-tab="changes"] [role="switch"][aria-label="All files"][aria-checked="true"]',
      );
      initial = await until(
        async () => {
          const state = await readState("changes-only-scope", name);
          return ready(state) && state.scopeAllFiles === "false"
            ? state
            : false;
        },
        "actual Changes-only file scope " + name,
        30000,
      );
    }
    if (!initial.focused) await textButton("Changes");
    let stableSince = 0;
    await until(
      async () => {
        const o = await readState("wait-clean-ui", name);
        if (
          !ready(o) ||
          !o.focused ||
          o.scopeAllFiles !== "false" ||
          !o.clean ||
          o.rows.some(
            (r) =>
              r.key?.startsWith("unstaged:") || r.key?.startsWith("staged:"),
          )
        ) {
          stableSince = 0;
          return false;
        }
        stableSince ||= Date.now();
        return Date.now() - stableSince >= 300;
      },
      "actual visible settled clean branch " + name,
      30000,
    );
  };
  const waitDirtyRow = async (name) => {
    const started = Date.now();
    await until(
      async () => {
        const o = await readState("wait-dirty-row", name);
        return (
          ready(o) &&
          o.scopeAllFiles === "false" &&
          o.rows.filter((r) => r.key === "unstaged:e2e-file.txt").length === 1
        );
      },
      "actual visible watched tracked row on " + name,
      45000,
    );
    console.log(
      "Native branch watched exact row elapsed ms",
      Date.now() - started,
      name,
    );
  };
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(path.join(out, name), png);
  };
  // Prior real Worktree test removed linked checkout and retained exact branch.
  await textButton("Changes");
  await waitCleanUi("main");
  await selectBranch("main", branch);
  await waitBranch(branch);
  expectState(branch, false);
  await waitCleanUi(branch);
  await selectBranch(branch, "main");
  await waitBranch("main");
  expectState("main", false);
  await waitCleanUi("main");
  record(
    "GE-GIT-003",
    "actual clean switch to exact retained branch and back; same-head checkout preserved",
    { branch, head, index, returnedMain: true },
  );

  // Seed only the synthetic tracked file; dirty-state watcher is required.
  writeFileSync(file, dirtyBytes);
  expectState("main", true);
  await waitDirtyRow("main");
  await selectBranch("main", branch);
  await until(() => hasTitle(title), "dirty switch confirmation");
  assert.equal(
    await dom(
      `return [...document.querySelectorAll(${JSON.stringify(dialog)})].some(d => d.querySelector('[data-slot="dialog-description"]')?.textContent.includes(${JSON.stringify(branch)}))`,
    ),
    true,
  );
  await shot("native-branch-dirty-confirm.png");
  expectState("main", true);
  await choose("Cancel");
  await until(
    async () => !(await hasTitle(title)),
    "cancel closed branch confirmation",
  );
  expectState("main", true);
  record(
    "GE-GIT-003",
    "actual dirty branch switch cancel keeps exact tracked bytes, branch, HEAD and index; no stash",
    { branch, head, index, cancelPreserved: true },
  );

  // Explicit Bring changes is supported for this *same-head* branch pair.
  await selectBranch("main", branch);
  await until(() => hasTitle(title), "dirty bring confirmation");
  expectState("main", true);
  await choose("Bring changes");
  await waitBranch(branch);
  expectState(branch, true);
  await waitDirtyRow(branch);
  await selectBranch(branch, "main");
  await until(() => hasTitle(title), "dirty return confirmation");
  await choose("Bring changes");
  await waitBranch("main");
  expectState("main", true);
  await waitDirtyRow("main");
  record(
    "GE-GIT-003",
    "actual explicit Bring changes switches same-head branch and back without dropping/stashing tracked bytes",
    {
      branch,
      head,
      index,
      returnedMain: true,
      exactDirtyBytes: true,
      noStash: true,
    },
  );
  // Return to exact prior fixture for subsequent sync tests via real UI.
  await openBranch("main");
  await textButton("Discard all changes…");
  const discard = "Discard all changes?";
  await until(
    () => hasTitle(discard),
    "discard synthetic tracked branch test edit",
  );
  expectState("main", true);
  // The actual dialog closes only after doDiscardAll settles. Avoid a
  // competing Git observation while that real command is in flight, and
  // retain its UI feedback and exact disk state if it does not succeed.
  const discardObservations = [];
  const observeDiscard = async (phase) => {
    const ui = await dom(`return {
      openTitles:[...document.querySelectorAll('[data-slot="dialog-content"][data-open] [data-slot="dialog-title"]')].map(n=>n.textContent.trim()),
      notifications:[...document.querySelectorAll('[data-sonner-toast]')].map(n=>({type:n.getAttribute('data-type'),text:n.textContent.trim()})),
      focus:document.activeElement?.textContent?.trim().slice(0,120),
      documentFocused:document.hasFocus(),
      dirtyRows:[...document.querySelectorAll('[data-repo-tab="changes"] [data-row]')].map(n=>n.getAttribute('data-row'))
    }`);
    const settled =
      phase === "after-confirm" && !ui.openTitles.includes(discard);
    const disk =
      phase === "before-confirm" || settled
        ? {
            status: git("status", "--porcelain"),
            branch: git("branch", "--show-current"),
            head: git("rev-parse", "HEAD"),
            indexEntries: git("ls-files", "--stage"),
            bytes: readFileSync(file, "utf8"),
          }
        : null;
    const state = { phase, settled, ui, disk };
    if (
      !discardObservations.length ||
      JSON.stringify(discardObservations.at(-1).state) !== JSON.stringify(state)
    ) {
      discardObservations.push({ at: new Date().toISOString(), state });
      writeFileSync(
        path.join(out, "native-branch-discard-observations.json"),
        JSON.stringify(discardObservations, null, 2) + "\n",
      );
    }
    return settled;
  };
  await observeDiscard("before-confirm");
  await textButton(
    "Discard all",
    "//*[@data-slot='dialog-content' and @data-open and .//*[normalize-space(.)='Discard all changes?']]",
  );
  await until(
    () => observeDiscard("after-confirm"),
    "actual branch Discard command settled",
    60000,
  );
  const finalDiscard = discardObservations.at(-1)?.state;
  assert.equal(finalDiscard?.settled, true);
  assert.deepEqual(
    finalDiscard?.disk,
    {
      status: "",
      branch: "main",
      head,
      indexEntries,
      bytes: cleanBytes,
    },
    "Actual branch Discard did not restore exact fixture: " +
      JSON.stringify(finalDiscard?.ui.notifications),
  );
  expectState("main", false);
  await waitCleanUi("main");
}
