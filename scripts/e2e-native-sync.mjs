// Real native Fetch/Pull/Push with an isolated, local file:// bare remote.
// CLI writes seed ONLY disposable fixture data; the operation under test is
// always initiated via real app controls and independently checked with Git.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readLinuxNativeFixtureGit } from "./e2e-native-git-observer.mjs";
import { createNativeClick } from "./e2e-native-click.mjs";
import { activateLinuxNativeTab } from "./e2e-native-tab-navigation.mjs";

const gitAt = (dir, ...args) => {
  if (
    process.platform === "linux" &&
    ["status", "write-tree"].includes(args[0])
  )
    return readLinuxNativeFixtureGit(dir, args, true).trimEnd();
  const r = spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(r.status, 0, `Git fixture ${args[0]} failed: ${r.stderr}`);
  return r.stdout.trimEnd();
};
const write = (file, text) => writeFileSync(file, text, { encoding: "utf8" });

export function seedLocalSyncFixture({ root, repo }) {
  assert.equal(
    process.env.GIT_ALLOW_PROTOCOL,
    "file",
    "Git protocol allowlist must be file only",
  );
  assert.equal(
    realpathSync(repo),
    realpathSync(path.join(root, "FixtureCheckout")),
  );
  const bare = path.join(root, "FixtureRemote.git"),
    peer = path.join(root, "FixturePublisher");
  assert.ok(
    !existsSync(bare) && !existsSync(peer),
    "Remote fixture paths must be new",
  );
  const g = (...a) => gitAt(repo, ...a);
  assert.equal(g("remote"), "");
  assert.equal(g("status", "--porcelain"), "");
  assert.equal(g("branch", "--show-current"), "main");
  const mainHead = g("rev-parse", "HEAD"),
    url = pathToFileURL(bare).href;
  // Seeding starts from the current tested checkout only, with no external remote.
  gitAt(root, "init", "--bare", "--initial-branch=main", bare);
  assert.equal(
    realpathSync(bare),
    realpathSync(path.join(root, "FixtureRemote.git")),
  );
  g("remote", "add", "origin", url);
  assert.equal(g("remote", "get-url", "--all", "origin"), url);
  assert.equal(g("remote", "get-url", "--push", "--all", "origin"), url);
  g("push", "--set-upstream", "origin", "main");
  gitAt(root, "clone", "--branch", "main", url, peer);
  assert.equal(
    realpathSync(peer),
    realpathSync(path.join(root, "FixturePublisher")),
  );
  const p = (...a) => gitAt(peer, ...a);
  const b = (...a) => gitAt(bare, ...a);
  p("config", "user.name", "GitEverything fixture publisher");
  p("config", "user.email", "publisher@example.invalid");
  p("config", "commit.gpgsign", "false");
  p("config", "core.autocrlf", "false");
  assert.equal(b("rev-parse", "refs/heads/main"), mainHead);
  assert.equal(g("rev-parse", "refs/remotes/origin/main"), mainHead);
  assert.equal(p("rev-parse", "HEAD"), mainHead);
  const guard = () => {
    assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
    assert.equal(
      realpathSync(repo),
      realpathSync(path.join(root, "FixtureCheckout")),
    );
    assert.equal(
      realpathSync(bare),
      realpathSync(path.join(root, "FixtureRemote.git")),
    );
    assert.equal(
      realpathSync(peer),
      realpathSync(path.join(root, "FixturePublisher")),
    );
    assert.equal(g("remote"), "origin");
    assert.equal(g("remote", "get-url", "--all", "origin"), url);
    assert.equal(g("remote", "get-url", "--push", "--all", "origin"), url);
    assert.equal(p("remote", "get-url", "--all", "origin"), url);
    assert.equal(p("remote", "get-url", "--push", "--all", "origin"), url);
    assert.equal(g("branch", "--show-current"), "main");
    assert.equal(p("branch", "--show-current"), "main");
  };
  function publishFixture(text) {
    guard();
    assert.equal(p("status", "--porcelain"), "");
    write(path.join(peer, "sync-remote.txt"), text);
    p("add", "--", "sync-remote.txt");
    p("commit", "-m", "fixture publisher change");
    const head = p("rev-parse", "HEAD");
    p("push", "origin", "main"); // acts on the synthetic publisher, not app checkout
    assert.equal(b("rev-parse", "refs/heads/main"), head);
    return head;
  }
  return { g, p, b, guard, publishFixture, mainHead, url };
}

// The production RepoHeader passes renderTools to SyncControls. In that
// route Push is intentionally a menuitem, not a Sync actions toolbar button.
// Require the actual enabled destination/count description before sending.
export const NATIVE_SYNC_TOOLS_BUTTON = 'button[aria-label="Repository tools"]';
export const nativeSyncPushMenuItem = (description) =>
  '[role="menu"][aria-label="Repository tools"] [role="menuitem"][aria-description=' +
  JSON.stringify(description) +
  ']:not([aria-disabled="true"]):not([aria-busy="true"])';

export async function testNativeSync({ api, dom, until, repo, out, record }) {
  const root = path.join(process.env.GE_NATIVE_DIR, "home");
  const { g, p, b, guard, publishFixture, mainHead } = seedLocalSyncFixture({
    root,
    repo,
  });
  const target = path.join(repo, "sync-remote.txt"),
    own = path.join(repo, "sync-local.txt");
  const initialFile = readFileSync(path.join(repo, "e2e-file.txt"), "utf8");
  const startIndex = g("write-tree");
  const click = createNativeClick({ api, dom, until, guard, label: "sync" });
  const clickSelector = (selector) => click("css selector", selector);
  // Origin was added by fixture setup after the prior remote-free tests.
  // Restore the intended workspace, then refresh local repository data via
  // the actual user shortcut if the remote cache still shows Publish. Reopen
  // alone can reuse the fresh 1s cached no-origin answer: successful remotes
  // reads do not poll. Never invoke Fetch or mutate the renderer cache to seed
  // this precondition.
  const norm = (v) =>
    process.platform === "win32" ? v.replace(/\\/g, "/").toLowerCase() : v;
  const repoKey = JSON.stringify(["repository", norm(repo)]);
  const repoTab = "[data-work-tab=" + JSON.stringify(repoKey) + "]";
  const selectWorkTab = (from, to, selector, focusSelected = false) =>
    process.platform === "linux"
      ? activateLinuxNativeTab({
          api,
          dom,
          until,
          guard,
          route: { kind: "work-tab", from, to },
          focusSelected,
        })
      : clickSelector(selector);
  await selectWorkTab(
    repoKey,
    "repositories",
    '[data-work-tab="repositories"]',
  );
  await until(
    () =>
      dom(
        `return document.querySelector('[data-work-tab="repositories"]')?.getAttribute("aria-selected")==="true"`,
      ),
    "Repositories tab selected",
  );
  await selectWorkTab("repositories", repoKey, repoTab);
  await until(
    () =>
      dom(
        `return document.querySelector(${JSON.stringify(repoTab)})?.getAttribute("aria-selected")==="true"`,
      ),
    "exact fixture checkout restored",
  );
  const setupState = async () => {
    const view = await dom(
      `const bar=document.querySelector('[aria-label="Sync actions"]');const fetch=bar?.querySelector('button[aria-label="Fetch"]');const publish=[...document.querySelectorAll('button')].some(b=>b.innerText.trim()==="Publish repository…"&&b.getClientRects().length);return {selected:document.querySelector(${JSON.stringify(repoTab)})?.getAttribute("aria-selected")==="true",focused:document.hasFocus(),modal:!!document.querySelector('[role="dialog"][data-open]'),fetchVisible:!!fetch&&fetch.getClientRects().length>0,publishVisible:publish}`,
    );
    return {
      view,
      head: g("rev-parse", "HEAD"),
      tracking: g("rev-parse", "refs/remotes/origin/main"),
      remote: b("rev-parse", "refs/heads/main"),
      index: g("write-tree"),
      status: g("status", "--porcelain"),
    };
  };
  const observeSetup = {};
  const saveSetup = (stage, state) => {
    observeSetup[stage] = state;
    writeFileSync(
      path.join(out, "native-sync-remote-setup.json"),
      JSON.stringify(observeSetup, null, 2) + "\n",
    );
  };
  const beforeRefresh = await until(async () => {
    const state = await setupState();
    return (
      state.view.selected &&
      !state.view.modal &&
      (state.view.fetchVisible || state.view.publishVisible) &&
      state
    );
  }, "actual repository remote setup UI");
  saveSetup("before", beforeRefresh);
  assert.equal(beforeRefresh.head, mainHead);
  assert.equal(beforeRefresh.tracking, mainHead);
  assert.equal(beforeRefresh.remote, mainHead);
  assert.equal(beforeRefresh.index, startIndex);
  assert.equal(beforeRefresh.status, "");
  if (beforeRefresh.view.publishVisible && !beforeRefresh.view.fetchVisible) {
    // Real Ctrl/Cmd+R calls RepositoryView's refresh-current-page action,
    // invalidating all repository reads (including remotes); it's not F5
    // Fetch. In Linux WebKit use the same native keyboard path already used
    // by Worktree. Other platforms use the WebDriver key chord.
    const focusedTab = await selectWorkTab(repoKey, repoKey, repoTab, true);
    await until(
      () => dom("return document.hasFocus()"),
      "focused actual repository before refresh",
    );
    guard();
    if (process.platform === "linux") {
      const keys = spawnSync("xdotool", ["key", "--clearmodifiers", "ctrl+r"], {
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(keys.status, 0, keys.stderr);
    } else {
      const text =
        (process.platform === "darwin" ? "\uE03D" : "\uE009") + "r\uE000";
      await api("POST", "/element/" + focusedTab + "/value", {
        text,
        value: [...text],
      });
    }
    saveSetup("shortcutSent", {
      kind: "refresh-current-page",
      platform: process.platform,
    });
  }
  const afterRefresh = await until(
    async () => {
      const state = await setupState();
      return (
        state.view.selected &&
        state.view.fetchVisible &&
        !state.view.publishVisible &&
        state
      );
    },
    "actual sync toolbar after external origin setup",
    30000,
  );
  saveSetup("after", afterRefresh);
  for (const key of ["head", "tracking", "remote", "index", "status"])
    assert.equal(
      afterRefresh[key],
      beforeRefresh[key],
      "read-only setup refresh changed " + key,
    );
  assert.equal(
    readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
    initialFile,
  );
  assert.ok(!existsSync(target));
  const syncButton = async (label) => {
    const selector =
      '[aria-label="Sync actions"] button[aria-label=' +
      JSON.stringify(label) +
      "]";
    const observations = [];
    await until(
      async () => {
        const sample = await dom(
          `const toolbar=document.querySelector('[aria-label="Sync actions"]');const b=document.querySelector(${JSON.stringify(selector)});return {ready:!!b&&!b.disabled&&b.getAttribute('aria-disabled')!=='true'&&!b.querySelector('[role="status"]'),buttons:[...(toolbar?.querySelectorAll('button')??[])].map(x=>({label:x.getAttribute('aria-label'),disabled:x.disabled||x.getAttribute('aria-disabled')==='true',title:x.getAttribute('title')}))}`,
        );
        const state = {
          ...sample,
          head: g("rev-parse", "HEAD"),
          tracking: g("rev-parse", "refs/remotes/origin/main"),
          remote: b("rev-parse", "refs/heads/main"),
          status: g("status", "--porcelain"),
        };
        if (
          !observations.length ||
          JSON.stringify(observations.at(-1).state) !== JSON.stringify(state)
        ) {
          observations.push({ at: new Date().toISOString(), state });
          writeFileSync(
            path.join(
              out,
              "native-sync-" +
                label.split(" ")[0].toLowerCase() +
                "-observations.json",
            ),
            JSON.stringify(observations, null, 2) + "\n",
          );
        }
        return sample.ready;
      },
      "enabled actual sync " + label,
      60000,
    );
    await clickSelector(selector);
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
  // Establish fresh automatic-fetch timestamp with an explicit baseline Fetch
  // while the remote is still unchanged; prevent an on-open auto-fetch from
  // manufacturing the later test's observed fetch. Check old tracking ref
  // immediately before pressing the actual Fetch button.
  await syncButton("Fetch");
  await until(
    () =>
      dom(
        `const b=document.querySelector('[aria-label="Sync actions"] button[aria-label="Fetch"]');return !!b && b.getAttribute("title")?.includes("Last fetched") && b.getAttribute("aria-disabled")!=="true" && !b.disabled`,
      ),
    "baseline explicit Fetch settled",
    60000,
  );
  assert.equal(g("rev-parse", "HEAD"), mainHead);
  assert.equal(g("write-tree"), startIndex);
  const remoteHead = publishFixture("remote first content\n");
  assert.equal(
    g("rev-parse", "refs/remotes/origin/main"),
    mainHead,
    "tracking ref moved before GUI Fetch",
  );
  assert.ok(!existsSync(target));
  await syncButton("Fetch");
  await until(
    () => g("rev-parse", "refs/remotes/origin/main") === remoteHead,
    "GUI Fetch exact tracking ref",
    60000,
  );
  assert.equal(g("rev-parse", "HEAD"), mainHead);
  assert.equal(g("write-tree"), startIndex);
  assert.equal(g("status", "--porcelain"), "");
  assert.ok(!existsSync(target));
  await shot("native-sync-fetch.png");
  record(
    "GE-GIT-002",
    "actual GUI Fetch changes exact remote-tracking ref only",
    {
      oldHead: mainHead,
      remoteHead,
      indexUnchanged: true,
      workingTreeUnchanged: true,
    },
  );

  await syncButton("Pull — 1 commit to pull from origin/main");
  await until(
    () => g("rev-parse", "HEAD") === remoteHead,
    "GUI Pull exact fast-forward",
    60000,
  );
  assert.equal(g("status", "--porcelain"), "");
  assert.equal(readFileSync(target, "utf8"), "remote first content\n");
  assert.equal(
    readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
    initialFile,
  );
  assert.equal(b("rev-parse", "refs/heads/main"), remoteHead);
  await shot("native-sync-pull.png");
  record(
    "GE-GIT-002",
    "actual GUI fast-forward Pull reaches exact remote SHA and preserves unrelated file",
    { remoteHead, cleanIndex: true, unrelatedFilePreserved: true },
  );

  // Prepare the next commit using the same actual app workflow as a user.
  // A CLI-created commit is valid fixture setup but the native app can still
  // display an older ahead/behind snapshot. Real Stage and Commit remove
  // that test dependency while strengthening exact parent/tree assertions.
  const scope =
    '[data-repo-tab="changes"] [role="switch"][aria-label="All files"]';
  await until(
    () =>
      dom(
        `return document.querySelector(${JSON.stringify(scope)})?.getAttribute('aria-checked')!==null && !!document.querySelector(${JSON.stringify(scope)})`,
      ),
    "actual Changes scope switch before sync commit",
  );
  if (
    await dom(
      `return document.querySelector(${JSON.stringify(scope)}).getAttribute('aria-checked')==='true'`,
    )
  )
    await clickSelector(scope + '[aria-checked="true"]');
  await until(
    () =>
      dom(
        `return document.querySelector(${JSON.stringify(scope)})?.getAttribute('aria-checked')==='false' && document.querySelector('[data-repo-tab="changes"]')?.innerText.includes('No local changes')`,
      ),
    "actual Changes-only clean state before sync commit",
  );
  guard();
  assert.ok(!existsSync(own));
  assert.equal(g("status", "--porcelain"), "");
  assert.equal(g("rev-parse", "HEAD"), remoteHead);
  write(own, "synthetic local publish\n");
  assert.equal(g("status", "--porcelain"), "?? sync-local.txt");
  const row = '[data-row="unstaged:sync-local.txt"]';
  await until(
    () => dom(`return !!document.querySelector(${JSON.stringify(row)})`),
    "real watched untracked sync file",
    45000,
  );
  await clickSelector(row);
  await clickSelector('button[aria-label="Stage sync-local.txt"]');
  await until(
    () => g("diff", "--cached", "--name-only") === "sync-local.txt",
    "actual staged sync file",
  );
  assert.equal(g("show", ":sync-local.txt"), "synthetic local publish");
  const stagedTree = g("write-tree");
  const form = 'section[aria-label="Commit form"]';
  const toggle = form + ' button[aria-label="Commit"]';
  await until(
    () => dom(`return !!document.querySelector(${JSON.stringify(toggle)})`),
    "actual sync Commit form",
  );
  if (
    await dom(
      `return document.querySelector(${JSON.stringify(toggle)}).getAttribute('aria-expanded')==='false'`,
    )
  )
    await clickSelector(toggle);
  const title = form + ' input[placeholder="Commit title"]';
  await until(
    () =>
      dom(
        `return document.querySelector(${JSON.stringify(title)})?.value===''`,
      ),
    "empty sync Commit title",
  );
  const field = await clickSelector(title);
  const message = "fixture local commit to push";
  guard();
  await api("POST", "/element/" + field + "/value", {
    text: message,
    value: [...message],
  });
  await until(
    () =>
      dom(
        `return document.querySelector(${JSON.stringify(title)})?.value===${JSON.stringify(message)}`,
      ),
    "exact typed sync Commit title",
  );
  assert.equal(g("write-tree"), stagedTree);
  assert.equal(g("rev-parse", "HEAD"), remoteHead);
  assert.equal(b("rev-parse", "refs/heads/main"), remoteHead);
  await click(
    "xpath",
    '//section[@aria-label="Commit form"]//button[normalize-space(.)="Commit (1) to main" and not(@disabled) and not(@aria-disabled="true")]',
  );
  await until(
    () => g("rev-parse", "HEAD") !== remoteHead,
    "actual sync Commit landed",
  );
  const newHead = g("rev-parse", "HEAD");
  assert.deepEqual(g("rev-list", "--parents", "-n1", newHead).split(" "), [
    newHead,
    remoteHead,
  ]);
  assert.equal(g("log", "-1", "--format=%s"), message);
  assert.equal(
    g("diff-tree", "--no-commit-id", "--name-only", "-r", newHead),
    "sync-local.txt",
  );
  assert.equal(g("rev-parse", newHead + "^{tree}"), stagedTree);
  assert.equal(g("status", "--porcelain"), "");
  assert.equal(b("rev-parse", "refs/heads/main"), remoteHead);
  assert.notEqual(newHead, remoteHead);
  await shot("native-sync-local-commit.png");
  // Exact Git proof before pressing the actual Tools-hosted Push, which is
  // intentionally absent from the Sync actions button cluster. Merely opening
  // Tools must not change the fixture remote, local HEAD, or working contents.
  const pushDescription = "Push — 1 commit to push to origin/main";
  const pushItem = nativeSyncPushMenuItem(pushDescription);
  assert.equal(
    g("rev-list", "--left-right", "--count", "HEAD...refs/remotes/origin/main"),
    "1\t0",
  );
  await clickSelector(NATIVE_SYNC_TOOLS_BUTTON);
  const pushObservations = [];
  await until(
    async () => {
      const sample = await dom(
        `const menu=document.querySelector('[role="menu"][aria-label="Repository tools"]'); const rows=[...(menu?.querySelectorAll('[role="menuitem"]')??[])]; const exact=[...document.querySelectorAll(${JSON.stringify(pushItem)})]; return {ready:exact.length===1&&exact[0].getClientRects().length>0,menu:!!menu,items:rows.map(x=>({text:x.innerText,description:x.getAttribute("aria-description"),disabled:x.getAttribute("aria-disabled")==="true",busy:x.getAttribute("aria-busy")==="true"}))}`,
      );
      const state = {
        ...sample,
        head: g("rev-parse", "HEAD"),
        tracking: g("rev-parse", "refs/remotes/origin/main"),
        remote: b("rev-parse", "refs/heads/main"),
        status: g("status", "--porcelain"),
      };
      if (
        !pushObservations.length ||
        JSON.stringify(pushObservations.at(-1).state) !== JSON.stringify(state)
      ) {
        pushObservations.push({ at: new Date().toISOString(), state });
        writeFileSync(
          path.join(out, "native-sync-push-observations.json"),
          JSON.stringify(pushObservations, null, 2) + "\n",
        );
      }
      return sample.ready;
    },
    "enabled actual Tools Push — 1 commit to push to origin/main",
    60000,
  );
  assert.equal(g("rev-parse", "HEAD"), newHead);
  assert.equal(g("rev-parse", "refs/remotes/origin/main"), remoteHead);
  assert.equal(b("rev-parse", "refs/heads/main"), remoteHead);
  assert.equal(g("status", "--porcelain"), "");
  await shot("native-sync-push-menu.png");
  await clickSelector(pushItem);
  await until(
    () => b("rev-parse", "refs/heads/main") === newHead,
    "GUI Push exact fixture remote branch",
    60000,
  );
  assert.equal(g("rev-parse", "HEAD"), newHead);
  assert.equal(g("status", "--porcelain"), "");
  assert.equal(
    b("show", "refs/heads/main:sync-local.txt"),
    "synthetic local publish",
  );
  await shot("native-sync-push.png");
  record(
    "GE-GIT-002",
    "actual GUI Push updates only isolated remote branch to exact local commit",
    {
      remoteFrom: remoteHead,
      remoteTo: newHead,
      localHeadUnchanged: true,
      remoteContentExact: true,
    },
  );

  // Advance the isolated publisher, then make a conflicting UNCOMMITTED change.
  guard();
  p("pull", "--ff-only", "origin", "main");
  assert.equal(p("rev-parse", "HEAD"), newHead);
  const conflictHead = publishFixture("remote second content\n");
  write(target, "local uncommitted data must survive\n");
  const beforeIndex = g("write-tree");
  assert.equal(g("status", "--porcelain"), " M sync-remote.txt");
  await syncButton("Fetch");
  await until(
    () => g("rev-parse", "refs/remotes/origin/main") === conflictHead,
    "GUI Fetch incoming conflicting content",
    60000,
  );
  await syncButton("Pull — 1 commit to pull from origin/main");
  const dialog = '[data-slot="dialog-content"][data-open]';
  await until(
    () =>
      dom(
        `const d=document.querySelector(${JSON.stringify(dialog)});return !!d && d.innerText.includes("Stash and reapply") && d.innerText.includes("Cancel")`,
      ),
    "dirty Pull recovery confirmation",
    60000,
  );
  await shot("native-sync-dirty-refusal.png");
  await click(
    "xpath",
    "//*[@data-slot='dialog-content' and @data-open]//button[normalize-space(.)='Cancel']",
  );
  await until(
    () => dom(`return !document.querySelector(${JSON.stringify(dialog)})`),
    "dirty Pull cancellation",
  );
  assert.equal(g("rev-parse", "HEAD"), newHead);
  assert.equal(g("write-tree"), beforeIndex);
  assert.equal(g("status", "--porcelain"), " M sync-remote.txt");
  assert.equal(
    readFileSync(target, "utf8"),
    "local uncommitted data must survive\n",
  );
  assert.equal(readFileSync(own, "utf8"), "synthetic local publish\n");
  assert.equal(g("stash", "list"), "");
  assert.equal(b("rev-parse", "refs/heads/main"), conflictHead);
  record(
    "GE-GIT-002",
    "actual dirty Pull cancellation preserves HEAD index uncommitted file and no stash",
    {
      localHead: newHead,
      remoteHead: conflictHead,
      headUnchanged: true,
      indexUnchanged: true,
      dirtyFilePreserved: true,
      noStash: true,
    },
  );
}
