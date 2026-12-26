// Real native Fetch/Pull/Push with an isolated, local file:// bare remote.
// CLI writes seed ONLY disposable fixture data; the operation under test is
// always initiated via real app controls and independently checked with Git.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const gitAt = (dir, ...args) => {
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
  const clickSelector = async (selector) => {
    const id = await until(async () => {
      const result = await api("POST", "/element", {
        using: "css selector",
        value: selector,
      });
      return result?.["element-6066-11e4-a52e-4f735466cecf"];
    }, "actual workspace control " + selector);
    await api("POST", "/element/" + id + "/click", {});
  };
  // Origin was added by fixture setup after the prior remote-free tests.
  // Reopen through real workspace controls so the stale remotes query reads
  // the new fixture; no direct renderer state or query-cache mutation.
  const norm = (v) =>
    process.platform === "win32" ? v.replace(/\\/g, "/").toLowerCase() : v;
  const repoTab =
    "[data-work-tab=" +
    JSON.stringify(JSON.stringify(["repository", norm(repo)])) +
    "]";
  await clickSelector('[data-work-tab="repositories"]');
  await until(
    () =>
      dom(
        `return document.querySelector('[data-work-tab="repositories"]')?.getAttribute("aria-selected")==="true"`,
      ),
    "Repositories tab selected",
  );
  await clickSelector(repoTab);
  await until(
    () =>
      dom(
        `return document.querySelector(${JSON.stringify(repoTab)})?.getAttribute("aria-selected")==="true"`,
      ),
    "exact fixture checkout restored",
  );
  const syncButton = async (label) => {
    const selector =
      '[aria-label="Sync actions"] button[aria-label=' +
      JSON.stringify(label) +
      "]";
    await until(
      () =>
        dom(
          `const b=document.querySelector(${JSON.stringify(selector)}); return !!b && !b.disabled && b.getAttribute("aria-disabled") !== "true" && !b.querySelector('[role="status"]')`,
        ),
      "enabled actual sync " + label,
      60000,
    );
    const id = await until(async () => {
      const b = await api("POST", "/element", {
        using: "css selector",
        value: selector,
      });
      return b?.["element-6066-11e4-a52e-4f735466cecf"];
    }, "actual sync control " + label);
    guard();
    await api("POST", "/element/" + id + "/click", {});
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

  // Seed the next local commit; only the Push itself is tested here. The prior
  // native Commit journey already exercises actual GitEverything Commit.
  guard();
  assert.ok(!existsSync(own));
  write(own, "synthetic local publish\n");
  g("add", "--", "sync-local.txt");
  g("commit", "-m", "fixture local commit to push");
  const newHead = g("rev-parse", "HEAD");
  assert.equal(b("rev-parse", "refs/heads/main"), remoteHead);
  assert.notEqual(newHead, remoteHead);
  await syncButton("Push — 1 commit to push to origin/main");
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
  const id = await until(async () => {
    const d = await api("POST", "/element", {
      using: "xpath",
      value:
        "//*[@data-slot='dialog-content']//button[normalize-space(.)='Cancel']",
    });
    return d?.["element-6066-11e4-a52e-4f735466cecf"];
  }, "actual dirty Pull Cancel");
  await api("POST", "/element/" + id + "/click", {});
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
