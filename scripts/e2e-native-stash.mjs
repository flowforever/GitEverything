// Real native Stash/Apply/Pop and tracked Discard cancellation/confirmation.
// Only a single synthetic tracked fixture file can be changed. No remote,
// untracked deletion, or command-line implementation of operations under test.
import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

// Git status is not inherently read-only: it may refresh and write the index
// cache with index.lock. Never let our observation process contend with the
// application's actual Git command. The production runner also disables
// optional locks, but the independent test CLI must do so explicitly.
export const stashObservationGit =
  (git) =>
  (...args) =>
    git("--no-optional-locks", ...args);

export function guardStashFixture({ repo, root, git }) {
  assert.equal(
    realpathSync(repo),
    realpathSync(path.join(root, "FixtureCheckout")),
  );
  assert.equal(
    realpathSync(path.join(repo, "e2e-file.txt")),
    path.join(realpathSync(repo), "e2e-file.txt"),
  );
  assert.equal(git("remote"), "");
  assert.equal(git("branch", "--show-current"), "main");
  const status = git("status", "--porcelain");
  assert.ok(
    status === "" || status === "M e2e-file.txt",
    "No writes outside the single tracked fixture",
  );
}

export async function testNativeStash({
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
  const guard = () => guardStashFixture({ repo, root, git });
  const file = path.join(repo, "e2e-file.txt");
  guard();
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(git("stash", "list", "--format=%H"), "");
  const head = git("rev-parse", "HEAD");
  // This fixture has exactly one tracked file, and begins clean. Compare the
  // complete stage-0 entry to HEAD's sole tree entry, then retain that exact
  // entry for every invariant. Unlike write-tree this takes no index lock.
  const index = git("rev-parse", "HEAD^{tree}");
  const indexEntries = git("ls-files", "--stage");
  const headEntry = /^(100644|100755) blob ([a-f0-9]{40})\te2e-file\.txt$/.exec(
    git("ls-tree", "-r", "HEAD"),
  );
  assert.ok(headEntry, "Exact single tracked HEAD entry");
  assert.equal(
    indexEntries,
    headEntry[1] + " " + headEntry[2] + " 0\te2e-file.txt",
  );
  const committed = readFileSync(file, "utf8");
  const changed = committed + "\ne2e synthetic stash content\n";
  assert.equal(git("show", "HEAD:e2e-file.txt"), committed.trimEnd());
  const invariant = () => {
    guard();
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("ls-files", "--stage"), indexEntries);
    assert.equal(git("rev-parse", "HEAD^{tree}"), index);
  };
  const dirty = () => {
    invariant();
    assert.equal(readFileSync(file, "utf8"), changed);
    assert.equal(git("status", "--porcelain"), "M e2e-file.txt");
  };
  const clean = () => {
    invariant();
    assert.equal(readFileSync(file, "utf8"), committed);
    assert.equal(git("status", "--porcelain"), "");
  };
  const readHit = (using, value) =>
    dom(`const using = ${JSON.stringify(using)}, locator = ${JSON.stringify(value)};
      const node = using === "xpath"
        ? document.evaluate(locator, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
        : document.querySelector(locator);
      if (!node) return { ready: false, reason: "missing" };
      const r = node.getBoundingClientRect(), style = getComputedStyle(node);
      const x = Math.floor((Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2);
      const y = Math.floor((Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2);
      const hit = document.elementFromPoint(x, y);
      return {
        ready: r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight &&
          style.visibility === "visible" && style.pointerEvents !== "none" && !node.disabled &&
          node.getAttribute("aria-disabled") !== "true" && !!hit && (hit === node || node.contains(hit)),
        label: node.textContent?.trim().slice(0, 120),
        hit: hit?.tagName, hitLabel: hit?.textContent?.trim().slice(0, 120),
        rect: [r.x, r.y, r.width, r.height],
      };`);
  const click = async (using, value) => {
    // Do not click through a closing animation, toast or overlay. Wait for
    // genuine hit-testing on the same selector that WebDriver will click.
    // Retry ONLY a driver-reported intercepted click (no action dispatched).
    // The fixture safety guard is checked again before each physical action.
    let last;
    for (let attempt = 1; attempt <= 3; attempt++) {
      await until(
        async () => {
          last = await readHit(using, value);
          return last?.ready;
        },
        "visible hit-test for stash control " + value,
        30000,
      );
      const result = await api("POST", "/element", { using, value });
      const id = result?.["element-6066-11e4-a52e-4f735466cecf"];
      assert.ok(id, "Missing real stash-control WebDriver element: " + value);
      guard();
      console.log(
        "Native stash click",
        JSON.stringify({ using, value, attempt, hit: last }),
      );
      try {
        await api("POST", "/element/" + id + "/click", {});
        return;
      } catch (error) {
        if (
          attempt === 3 ||
          !String(error.message).includes("element click intercepted")
        )
          throw new Error(
            "Real stash click failed for " +
              value +
              ": " +
              String(error.message),
            { cause: error },
          );
      }
    }
  };
  const branch = '//button[@aria-expanded and normalize-space(.)="main"]';
  const textButton = (name, scope = "") =>
    click(
      "xpath",
      scope +
        "//button[normalize-space(.)=" +
        JSON.stringify(name) +
        " and not(@disabled) and not(@aria-disabled='true')]",
    );
  const openBranchAction = async (name) => {
    await click("xpath", branch);
    await textButton(name);
  };
  const dialog = '[data-slot="dialog-content"][data-open]';
  const confirmIn = (title, label) =>
    textButton(
      label,
      "//*[@data-slot='dialog-content' and @data-open and .//*[normalize-space(.)=" +
        JSON.stringify(title) +
        "]]",
    );
  const hasTitle = (title) =>
    dom(
      `return [...document.querySelectorAll(${JSON.stringify(dialog)})].some(d => d.querySelector('[data-slot="dialog-title"]')?.textContent.trim() === ${JSON.stringify(title)})`,
    );
  const waitTitle = (title) =>
    until(() => hasTitle(title), "actual confirmation " + title);
  const awaitClosed = async (title) => {
    // data-open can disappear before a closing portal/focus restoration ends.
    // Treat cancellation and the next user operation as separate, settled
    // interactions. The next click still uses the real guarded WebDriver path.
    let since = 0;
    await until(
      async () => {
        const closed =
          await dom(`return ![...document.querySelectorAll('[data-slot="dialog-content"]')].some(d =>
        d.querySelector('[data-slot="dialog-title"]')?.textContent.trim() === ${JSON.stringify(title)} &&
        d.getClientRects().length > 0 && getComputedStyle(d).visibility !== 'hidden')`);
        if (!closed) {
          since = 0;
          return false;
        }
        since ||= Date.now();
        return Date.now() - since >= 200;
      },
      "settled closed " + title,
      30000,
    );
  };
  const row = '[data-row="unstaged:e2e-file.txt"]';
  const awaitDirtyRow = () =>
    until(
      () => dom(`return !!document.querySelector(${JSON.stringify(row)})`),
      "watcher renders exact dirty row",
      45000,
    );
  const awaitCleanRow = () =>
    until(
      () => dom(`return !document.querySelector(${JSON.stringify(row)})`),
      "clean changes row cleared",
      45000,
    );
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

  // Seed only ordinary synthetic unstaged content; the app watcher must load it.
  writeFileSync(file, changed);
  dirty();
  await awaitDirtyRow();
  const stashTitle = "Stash all changes?";
  await openBranchAction("Stash all changes…");
  await waitTitle(stashTitle);
  await confirmIn(stashTitle, "Cancel");
  await awaitClosed(stashTitle);
  dirty();
  assert.equal(git("stash", "list", "--format=%H"), "");

  // Confirmation must be required before the first actual stash.
  await openBranchAction("Stash all changes…");
  await waitTitle(stashTitle);
  await shot("native-stash-confirm.png");
  dirty();
  await confirmIn(stashTitle, "Stash changes");
  const stash = await until(
    () => {
      const sha = git("stash", "list", "--format=%H");
      return /^[a-f0-9]{40}$/.test(sha) && git("status", "--porcelain") === ""
        ? sha
        : null;
    },
    "actual stash object and clean checkout",
    60000,
  );
  await awaitClosed(stashTitle);
  clean();
  assert.equal(git("rev-parse", stash + "^1"), head);
  assert.equal(git("show", stash + ":e2e-file.txt"), changed.trimEnd());
  await awaitCleanRow();
  record(
    "GE-GIT-004",
    "actual stash confirmation cancel keeps tracked content; Stash creates exact object and restores HEAD file",
    {
      stash,
      head,
      index,
      cancelPreserved: true,
      stashContentExact: true,
      headIndexUnchanged: true,
    },
  );

  const openStashes = async () => {
    await openBranchAction("View stashes (1)…");
    await waitTitle("Stashes");
    const sel = "[data-stash=" + JSON.stringify(stash + ":0") + "]";
    await until(
      () =>
        dom(
          `return document.querySelectorAll(${JSON.stringify(sel)}).length===1`,
        ),
      "exact stash SHA and slot",
    );
    await click("css selector", sel);
  };
  const closeStashes = async () => {
    await click("css selector", dialog + ' button[data-slot="dialog-close"]');
    await awaitClosed("Stashes");
  };
  await openStashes();
  await shot("native-stash-exact-list.png");
  await click("css selector", 'button[aria-label="Apply stash@{0}"]');
  await waitTitle("Apply stash@{0}?");
  clean();
  assert.equal(git("stash", "list", "--format=%H"), stash);
  await confirmIn("Apply stash@{0}?", "Apply stash");
  await until(
    () => readFileSync(file, "utf8") === changed,
    "actual stash Apply content",
    60000,
  );
  await awaitClosed("Apply stash@{0}?");
  dirty();
  assert.equal(git("stash", "list", "--format=%H"), stash);
  await closeStashes();
  await awaitDirtyRow();
  record(
    "GE-GIT-004",
    "actual Apply restores tracked content and keeps exact stash object",
    {
      stash,
      exactContent: true,
      stashRetained: true,
      headIndexUnchanged: true,
    },
  );

  // Discard only the single modified *tracked* file in the disposable repo.
  // Cancellation preserves bytes and stash; confirm restores the committed file.
  const discard = async (withCancel) => {
    const title = "Discard all changes?";
    dirty();
    if (withCancel) {
      await openBranchAction("Discard all changes…");
      await waitTitle(title);
      await shot("native-discard-cancel-preview.png");
      await confirmIn(title, "Cancel");
      await awaitClosed(title);
      dirty();
      assert.equal(git("stash", "list", "--format=%H"), stash);
    }
    await openBranchAction("Discard all changes…");
    await waitTitle(title);
    dirty();
    // Independently observe the actual UI feedback and Git outcome. No
    // automatic action retry or refresh after confirmation; keep any error
    // toast, exact status and focus as diagnostic evidence on failure.
    const observations = [];
    const observe = async (phase) => {
      const ui = await dom(`return {
        openTitles:[...document.querySelectorAll('[data-slot="dialog-content"][data-open] [data-slot="dialog-title"]')].map(n=>n.textContent.trim()),
        notifications:[...document.querySelectorAll('[data-sonner-toast]')].map(n=>({type:n.getAttribute('data-type'),text:n.textContent.trim()})),
        focus:document.activeElement?.textContent?.trim().slice(0,120),
        documentFocused:document.hasFocus(),
        dirtyRow:!!document.querySelector(${JSON.stringify(row)})
      }`);
      // BranchSwitcher closes this exact dialog in doDiscardAll's finally,
      // after the actual app Git command settles. While it is open only read
      // the UI; no independent Git process may race the in-flight reset.
      const settled =
        phase === "after-confirm" && !ui.openTitles.includes(title);
      const status =
        phase === "before-confirm" || settled
          ? git("status", "--porcelain")
          : null;
      const state = { phase, status, settled, ui };
      if (
        !observations.length ||
        JSON.stringify(observations.at(-1).state) !== JSON.stringify(state)
      ) {
        observations.push({ at: new Date().toISOString(), state });
        writeFileSync(
          path.join(
            out,
            `native-discard-${withCancel ? "cancel-then-confirm" : "confirm"}-observations.json`,
          ),
          JSON.stringify(observations, null, 2) + "\n",
        );
      }
      return settled;
    };
    await observe("before-confirm");
    await confirmIn(title, "Discard all");
    await until(
      () => observe("after-confirm"),
      "actual tracked Discard command settled",
      60000,
    );
    const final = observations.at(-1)?.state;
    assert.equal(final?.settled, true);
    assert.equal(
      final?.status,
      "",
      "Actual tracked Discard did not clean: " +
        JSON.stringify(final?.ui.notifications),
    );

    await awaitClosed(title);
    clean();
    await awaitCleanRow();
  };
  await discard(true);
  assert.equal(git("stash", "list", "--format=%H"), stash);
  record(
    "GE-GIT-004",
    "actual tracked Discard cancel preserves content and confirm restores exact HEAD without touching stash",
    {
      stash,
      cancelPreserved: true,
      trackedRestored: true,
      headIndexUnchanged: true,
    },
  );

  await openStashes();
  await click("css selector", 'button[aria-label="Pop stash@{0}"]');
  await waitTitle("Pop stash@{0}?");
  clean();
  assert.equal(git("stash", "list", "--format=%H"), stash);
  await confirmIn("Pop stash@{0}?", "Pop stash");
  await until(
    () =>
      readFileSync(file, "utf8") === changed &&
      git("stash", "list", "--format=%H") === "",
    "actual Pop content and stack removed",
    60000,
  );
  await awaitClosed("Pop stash@{0}?");
  dirty();
  await closeStashes();
  await awaitDirtyRow();
  record(
    "GE-GIT-004",
    "actual Pop restores exact content and removes only intended stash",
    { stash, exactContent: true, stackEmpty: true, headIndexUnchanged: true },
  );

  // Restore clean fixture through real confirmed UI for following journeys.
  await discard(false);
  assert.equal(git("stash", "list", "--format=%H"), "");
}
