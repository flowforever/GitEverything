// Isolated actual GUI remote unavailable, rejection, and merge/Abort candidate.
// Requires successful native Clone in a fresh Linux supplemental scenario.
// No CLI operation under test. Fixture-only local commits/publisher/parking.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  NATIVE_SYNC_TOOLS_BUTTON,
  nativeSyncPushMenuItem,
  seedLocalSyncFixture,
} from "./e2e-native-sync.mjs";

const linuxTracked = "native-clone-proof.txt";
const localText = "Protected local committed conflict content\n";
const incomingText = "Protected incoming committed conflict content\n";
const sentinel = "native-sync-protected-untracked.txt";
const sentinelText = "Protected unrelated uncommitted synthetic bytes\n";
const git = (dir, ...args) => {
  // This includes synthetic fixture writes, whose required locks still work.
  // Verification commands must not refresh/write the index's optional cache.
  const r = spawnSync("git", ["--no-optional-locks", "-C", dir, ...args], {
    encoding: "utf8",
    timeout: 20000,
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
};
const exact = (p, isDir = true) => {
  const s = lstatSync(p);
  assert.ok(isDir ? s.isDirectory() : s.isFile());
  assert.ok(!s.isSymbolicLink());
  assert.equal(norm(realpathSync.native(p)), norm(path.resolve(p)));
};
const norm = (p) => process.platform === "win32" ? p.replaceAll("\\","/").toLowerCase() : p;
const absent = (p) => {
  try {
    lstatSync(p);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  throw Error("Unexpected path " + p);
};
const refs = (p) =>
  git(p, "for-each-ref", "--format=%(refname) %(objectname)")
    .split("\n")
    .filter(Boolean)
    .sort();
const snap = (p, proof) => ({
  head: git(p, "rev-parse", "HEAD"),
  branch: git(p, "branch", "--show-current"),
  index: git(p, "ls-files", "--stage"),
  status: git(p, "status", "--porcelain"),
  refs: refs(p),
  config: git(p, "config", "--local", "--list"),
  worktrees: git(p, "worktree", "list", "--porcelain"),
  file: readFileSync(path.join(p, proof)).toString("base64"),
});

export function prepareNativeSyncFailure({ root, repo, desktopPrimary = false }) {
  // Resolve with the OS native API (including Windows 8.3 names). Reject
  // redirected lexical roots before normalization; never relax exact scope.
  exact(root);
  exact(repo);
  root = realpathSync.native(root);
  assert.equal(norm(realpathSync.native(repo)),norm(path.join(root,"FixtureCheckout")));
  repo = realpathSync.native(repo);
  const tracked=desktopPrimary ? "e2e-file.txt" : linuxTracked;
  const parent = desktopPrimary ? root : path.join(root, "FixtureCloneParent");
  const clone = desktopPrimary ? repo : path.join(parent, "FixtureCloneSource");
  const peer = path.join(root, desktopPrimary ? "FixturePublisher" : "FixtureClonePublisher");
  const bare = path.join(root, desktopPrimary ? "FixtureRemote.git" : "FixtureCloneSource.git"),
    parked = path.join(root, desktopPrimary ? "FixtureRemoteOffline.git" : "FixtureCloneSourceOffline.git");
  // Existing clean primary repo is already the actual selected desktop
  // checkout. Seed a disposable local-only remote and independent publisher,
  // not a second native Clone/picker journey or a real provider.
  const primaryBytes=desktopPrimary ? readFileSync(path.join(repo,tracked),"utf8") : null;
  if(desktopPrimary){
    seedLocalSyncFixture({root,repo});
    // Baseline explicit symbolic remote HEAD just like the original clone,
    // so newer Git Fetch cannot legitimately add an untracked ref mid-test.
    git(repo,"symbolic-ref","refs/remotes/origin/HEAD","refs/remotes/origin/main");
  }
  const url = pathToFileURL(bare).href;
  let offline = false,
    phase = "baseline";
  const barePath = () => (offline ? parked : bare);
  const g = (...a) => git(clone, ...a),
    p = (...a) => git(peer, ...a),
    b = (...a) => git(barePath(), ...a);
  const structure = () => {
    assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
    for (const k of [
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_COMMON_DIR",
      "GIT_INDEX_FILE",
      "GIT_OBJECT_DIRECTORY",
      "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    ])
      assert.ok(!process.env[k], "Unexpected scope override " + k);
    assert.equal(norm(repo), norm(path.join(root, "FixtureCheckout")));
    exact(root);
    exact(parent);
    exact(barePath());
    absent(offline ? bare : parked);
    for (const [r, f] of [
      [repo, "e2e-file.txt"],
      [clone, tracked],
      [peer, tracked],
    ]) {
      exact(r);
      exact(path.join(r, ".git"));
      exact(path.join(r, f), false);
      assert.equal(norm(realpathSync.native(git(r, "rev-parse", "--show-toplevel"))), norm(r));
      assert.equal(
        norm(realpathSync.native(git(r, "rev-parse", "--absolute-git-dir"))),
        norm(path.join(r, ".git")),
      );
      assert.equal(git(r, "branch", "--show-current"), "main");
      assert.equal(
        git(r, "worktree", "list", "--porcelain")
          .split(/\r?\n/)
          .filter((l) => l.startsWith("worktree ")).length,
        1,
      );
    }
    assert.equal(b("rev-parse", "--is-bare-repository"), "true");
    assert.equal(
      norm(realpathSync.native(b("rev-parse", "--absolute-git-dir"))),
      norm(barePath()),
    );
    if(!desktopPrimary)assert.equal(
      git(repo, "remote"),
      "",
      "Original fixture must be remote-free",
    );
    for (const r of [clone, peer]) {
      assert.equal(git(r, "remote"), "origin");
      assert.equal(git(r, "remote", "get-url", "--all", "origin"), url);
      assert.equal(
        git(r, "remote", "get-url", "--push", "--all", "origin"),
        url,
      );
    }
  };
  structure();
  const original = snap(repo, "e2e-file.txt");
  const base = g("rev-parse", "HEAD");
  if(desktopPrimary)assert.equal(base,original.head);else assert.notEqual(base, original.head);
  assert.equal(g("rev-parse", "refs/remotes/origin/main"), base);
  assert.equal(b("rev-parse", "refs/heads/main"), base);
  assert.equal(p("rev-parse", "HEAD"), base);
  for (const r of [clone, peer]) {
    assert.equal(git(r, "status", "--porcelain"), "");
    assert.equal(git(r, "ls-files"), tracked);
    assert.equal(git(r, "stash", "list", "--format=%H"), "");
    assert.equal(
      readFileSync(path.join(r, tracked), "utf8"),
      desktopPrimary ? primaryBytes : "Synthetic independent clone proof\n",
    );
  }
  absent(path.join(clone, sentinel));
  for (const [k, v] of [
    ["user.name", "Synthetic remote fixture"],
    ["user.email", "sync@example.invalid"],
    ["commit.gpgsign", "false"],
    ["core.autocrlf", "false"],
  ])
    g("config", k, v);
  // CLI fixture precondition only. Local and incoming divergent commits are
  // intentionally independent of the actual GUI Sync operations under test.
  writeFileSync(path.join(clone, tracked), localText);
  g("add", "--", tracked);
  g("commit", "-m", "synthetic local divergence");
  const local = g("rev-parse", "HEAD");
  assert.equal(g("rev-parse", "HEAD^"), base);
  writeFileSync(path.join(clone, sentinel), sentinelText, { flag: "wx" });
  const baseline = snap(clone, tracked);
  assert.equal(baseline.status, "?? " + sentinel);
  let peerState = snap(peer, tracked),
    remoteRefs = refs(bare),
    remoteHead = base;
  const fetchedRefs = () =>
    baseline.refs
      .map((r) =>
        ["refs/remotes/origin/main", "refs/remotes/origin/HEAD"].includes(
          r.split(" ")[0],
        )
          ? r.split(" ")[0] + " " + remoteHead
          : r,
      )
      .sort();
  const fixed = () => {
    structure();
    if(!desktopPrimary)assert.deepEqual(snap(repo, "e2e-file.txt"), original);
    assert.deepEqual(snap(peer, tracked), peerState);
    assert.deepEqual(refs(barePath()), remoteRefs);
    assert.equal(b("rev-parse", "refs/heads/main"), remoteHead);
    exact(path.join(clone, sentinel), false);
    assert.equal(
      readFileSync(path.join(clone, sentinel), "utf8"),
      sentinelText,
    );
    assert.equal(g("stash", "list", "--format=%H"), "");
  };
  const guard = () => {
    fixed();
    assert.notEqual(phase, "conflict");
    assert.deepEqual(snap(clone, tracked), {
      ...baseline,
      refs:
        phase === "fetched" || phase === "aborted"
          ? fetchedRefs()
          : baseline.refs,
    });
    assert.equal(g("ls-files", "-u"), "");
    absent(path.join(clone, ".git", "MERGE_HEAD"));
  };
  const disconnect = () => {
    guard();
    assert.equal(phase, "baseline");
    assert.equal(offline, false);
    absent(parked);
    renameSync(bare, parked);
    offline = true;
    guard();
  };
  const reconnect = () => {
    guard();
    assert.equal(offline, true);
    absent(bare);
    renameSync(parked, bare);
    offline = false;
    guard();
  };
  const publishIncoming = () => {
    guard();
    assert.equal(offline, false);
    assert.equal(phase, "baseline");
    writeFileSync(path.join(peer, tracked), incomingText);
    p("add", "--", tracked);
    p("commit", "-m", "synthetic incoming divergence");
    remoteHead = p("rev-parse", "HEAD");
    assert.notEqual(remoteHead, local);
    assert.equal(p("rev-parse", "HEAD^"), base);
    p("push", "origin", "main");
    peerState = snap(peer, tracked);
    remoteRefs = refs(bare);
    phase = "diverged";
    guard();
    return remoteHead;
  };
  const acceptFetch = () => {
    assert.equal(phase, "diverged");
    assert.equal(offline, false);
    fixed();
    assert.equal(g("rev-parse", "refs/remotes/origin/main"), remoteHead);
    phase = "fetched";
    guard();
    assert.equal(
      g(
        "rev-list",
        "--left-right",
        "--count",
        "HEAD...refs/remotes/origin/main",
      ),
      "1\t1",
    );
  };
  const conflictExpected = () => {
    fixed();
    assert.equal(g("rev-parse", "HEAD"), local);
    assert.equal(g("rev-parse", "MERGE_HEAD"), remoteHead);
    assert.equal(g("rev-parse", "ORIG_HEAD"), local);
    assert.deepEqual(refs(clone), fetchedRefs());
    assert.equal(g("config", "--local", "--list"), baseline.config);
    assert.equal(
      g("status", "--porcelain"),
      "UU " + tracked + "\n?? " + sentinel,
    );
    const stageBlobs = [base, local, remoteHead].map((sha) =>
      g("rev-parse", sha + ":" + tracked),
    );
    assert.equal(
      g("ls-files", "--stage"),
      stageBlobs
        .map((sha, i) => "100644 " + sha + " " + (i + 1) + "\t" + tracked)
        .join("\n"),
    );
    const conflictFile = readFileSync(path.join(clone, tracked), "utf8");
    assert.ok(
      conflictFile.includes("<<<<<<<") &&
        conflictFile.includes("=======") &&
        conflictFile.includes(">>>>>>>") &&
        conflictFile.includes(localText.trimEnd()) &&
        conflictFile.includes(incomingText.trimEnd()),
    );
    return {
      stageBlobs,
      conflictFile,
      mergeHead: remoteHead,
      localHead: local,
    };
  };
  let conflict;
  const acceptConflict = () => {
    assert.equal(phase, "fetched");
    conflict = conflictExpected();
    phase = "conflict";
    return conflict;
  };
  const guardConflict = () => {
    assert.equal(phase, "conflict");
    assert.deepEqual(conflictExpected(), conflict);
  };
  const acceptAbort = () => {
    assert.equal(phase, "conflict");
    absent(path.join(clone, ".git", "MERGE_HEAD"));
    phase = "aborted";
    guard();
  };
  guard();
  return {
    clone,
    tracked,
    bare,
    parked,
    g,
    b,
    base,
    local,
    guard,
    disconnect,
    reconnect,
    publishIncoming,
    acceptFetch,
    acceptConflict,
    guardConflict,
    acceptAbort,
    get offline() {
      return offline;
    },
    get remoteHead() {
      return remoteHead;
    },
  };
}

export async function testNativeSyncFailure({
  api,
  dom,
  until,
  repo,
  out,
  record,
  desktopPrimary = false,
}) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  if(desktopPrimary){
    assert.ok(["win32","darwin"].includes(process.platform));
    assert.equal(process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,"desktop-sync-failure");
    const {assertHostedDesktopGit}=await import("./e2e-native-desktop-git-fixtures.mjs");
    assertHostedDesktopGit({repo,out}).guard();
  }else{
    assert.equal(process.platform, "linux");
    assert.equal(process.env.RUNNER_OS, "Linux");
    assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED, "1");
  }
  const f = prepareNativeSyncFailure({
    root: path.join(process.env.GE_NATIVE_DIR, "home"),
    repo,desktopPrimary,
  });
  const tracked=f.tracked;
  const tab = (p) =>
    "[data-work-tab=" + JSON.stringify(JSON.stringify(["repository", norm(p)])) + "]";
  const active = (p) =>
    dom(
      `return document.querySelector(${JSON.stringify(tab(p))})?.getAttribute("aria-selected")==="true"`,
    );
  let guard = f.guard;
  const click = createNativeClick({
    api,
    dom,
    until,
    guard: () => guard(),
    label: "isolated remote failure",
  });
  const exactClick = async (using, selector) => {
    assert.equal(await active(f.clone), true);
    return click(using, selector);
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
  const errors = () =>
    dom(
      `return [...document.querySelectorAll('[data-sonner-toast][data-type="error"][data-removed="false"][data-visible="true"]')].filter(n=>n.getClientRects().length>0).map(n=>n.innerText)`,
    );
  const noError = () =>
    until(
      async () => (await errors()).length === 0,
      "previous native error toast retired",
      30000,
    );
  const fetch = '[aria-label="Sync actions"] button[aria-label="Fetch"]';
  const push = nativeSyncPushMenuItem("Push — 1 commit to push to origin/main");
  const ready = (selector) =>
    until(
      () =>
        dom(
          `const n=document.querySelector(${JSON.stringify(selector)});return !!n&&n.getClientRects().length>0&&!n.disabled&&n.getAttribute("aria-disabled")!=="true"&&!n.querySelector('[role="status"]')`,
        ),
      "enabled actual control " + selector,
      60000,
    );
  const fetchClick = async () => {
    await ready(fetch);
    await exactClick("css selector", fetch);
  };
  const pushClick = async () => {
    await exactClick("css selector", NATIVE_SYNC_TOOLS_BUTTON);
    await ready(push);
    await exactClick("css selector", push);
  };
  const failure = async (label, regex) => {
    const message = await until(
      async () => {
        const e = await errors();
        return e.length === 1 && e[0];
      },
      "fresh actual " + label + " error",
      30000,
    );
    let raw = message;
    if (!regex.test(message)) {
      await exactClick(
        "xpath",
        '//*[@data-sonner-toast and @data-type="error" and @data-removed="false" and @data-visible="true"]//button[normalize-space(.)="Details"]',
      );
      raw = await until(
        () =>
          dom(
            `return document.querySelector('[data-slot="dialog-content"][data-open] pre')?.innerText`,
          ),
        "actual full Git error",
      );
      assert.match(raw, regex);
      await shot("native-sync-failure-" + label + "-details.png");
      await exactClick(
        "xpath",
        '//*[@data-slot="dialog-content" and @data-open]//button[normalize-space(.)="Close"]',
      );
      await until(
        () =>
          dom(
            `return !document.querySelector('[data-slot="dialog-content"][data-open]')`,
          ),
        "error details dismissed",
      );
    }
    assert.match(raw, regex);
    guard();
    writeFileSync(
      path.join(out, "native-sync-failure-" + label + ".json"),
      JSON.stringify(
        {
          message,
          raw,
          head: f.g("rev-parse", "HEAD"),
          tracking: f.g("rev-parse", "refs/remotes/origin/main"),
          remote: f.remoteHead,
        },
        null,
        2,
      ) + "\n",
    );
    await shot("native-sync-failure-" + label + ".png");
  };
  const settledFetch = () =>
    until(
      () =>
        dom(
          `const b=document.querySelector(${JSON.stringify(fetch)});return !!b&&b.getAttribute("title")?.includes("Last fetched")&&b.getAttribute("aria-disabled")!=="true"&&!b.querySelector('[role="status"]')`,
        ),
      "actual Fetch settled",
      60000,
    );
  assert.equal(await active(repo), true);
  await click("css selector", tab(f.clone));
  await until(() => active(f.clone), "exact fixture clone active");
  await until(() => dom("return document.hasFocus()"), "actual fixture focus");
  f.guard();
  if(desktopPrimary){
    // Same real refresh-current-page key chord used by the previously
    // successful desktop Sync flow; never mutate a renderer cache.
    const id=await exactClick("css selector",tab(f.clone));
    const text=(process.platform==="darwin"?"\uE03D":"\uE009")+"r\uE000";
    await api("POST","/element/"+id+"/value",{text,value:[...text]});
  }else{
    const refresh = spawnSync("xdotool", ["key", "--clearmodifiers", "ctrl+r"], {encoding:"utf8",timeout:10000});
    assert.equal(refresh.status,0,refresh.stderr);
  }
  await fetchClick();
  await settledFetch();
  f.guard();
  const unavailable =
    /does not appear to be a git repository|could not read from remote repository|no such file or directory/i;
  f.disconnect();
  try {
    await noError();
    await fetchClick();
    await failure("fetch-unavailable", unavailable);
    await noError();
    await pushClick();
    await failure("push-unavailable", unavailable);
  } finally {
    if (f.offline) f.reconnect();
  }
  f.guard();
  await ready(fetch);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  f.guard();
  record(
    "GE-GIT-002",
    "actual unavailable file-only remote Fetch and Push fail explicitly; reconnect leaves exact local and bare refs and uncommitted bytes unchanged",
    {
      fileOnly: true,
      explicitBothFailures: true,
      noQueuedWriteObservedAfterReconnect: true,
      reconnectObservationMs: 1100,
      exactLocalRefsIndexBytes: true,
      exactBareRefs: true,
    },
  );
  await noError();
  await fetchClick();
  await settledFetch();
  f.guard();
  const incoming = f.publishIncoming();
  assert.equal(
    f.g("rev-parse", "refs/remotes/origin/main"),
    f.base,
    "tracking moved before normal Push",
  );
  await noError();
  await pushClick();
  await failure(
    "push-non-fast-forward",
    /fetch first|non-fast-forward|remote contains work/i,
  );
  f.guard();
  record(
    "GE-GIT-002",
    "actual stale-tracking normal Push is rejected by divergent isolated remote without overwriting either branch or uncommitted bytes",
    {
      localHead: f.local,
      remoteHead: incoming,
      exactRefsAndIndex: true,
      uncommittedBytesUnchanged: true,
      noForce: true,
    },
  );
  await noError();
  await fetchClick();
  await until(
    () => f.g("rev-parse", "refs/remotes/origin/main") === incoming,
    "actual Fetch reveals divergence",
    60000,
  );
  f.acceptFetch();
  const pullDescription =
    "Pull — branch has diverged (1 commit behind origin/main); use Pull with rebase or merge from the menu";
  const pullSelector =
    '[aria-label="Sync actions"] button[aria-label=' +
    JSON.stringify(pullDescription) +
    "]";
  await until(
    () =>
      dom(
        `const b=document.querySelector(${JSON.stringify(pullSelector)});return !!b&&b.getClientRects().length>0&&(b.disabled||b.getAttribute("aria-disabled")==="true")`,
      ),
    "diverged fast-forward-only Pull held",
  );
  f.guard();
  await shot("native-sync-diverged-pull-held.png");
  await exactClick("css selector", 'button[aria-label="Pull options"]');
  await exactClick(
    "xpath",
    '//*[@role="menuitem" and normalize-space(.)="Pull with merge" and not(@aria-disabled="true")]',
  );
  await until(
    () =>
      existsSync(path.join(f.clone, ".git", "MERGE_HEAD")) &&
      f.g("ls-files", "-u").split("\n").length === 3,
    "actual conflict three stages",
    60000,
  );
  const conflict = f.acceptConflict();
  guard = f.guardConflict;
  await until(
    () =>
      dom(
        `const page=[...document.querySelectorAll('[data-repo-tab="changes"]')].find(n=>n.getClientRects().length>0);const bs=[...(page?.querySelectorAll("button")??[])].filter(n=>n.getClientRects().length>0);const abort=bs.find(n=>n.innerText.trim()==="Abort"),finish=bs.find(n=>n.innerText.trim()==="Finish merge");return !!page&&page.innerText.includes("Merging · 1 conflict")&&page.innerText.includes(${JSON.stringify(tracked)})&&!!abort&&!abort.disabled&&!!finish&&(finish.disabled||finish.getAttribute("aria-disabled")==="true")`,
      ),
    "actual conflict and disabled Finish merge",
  );
  guard();
  await shot("native-sync-real-conflict.png");
  const abort =
    '//button[normalize-space(.)="Abort" and not(@disabled) and not(@aria-disabled="true")]';
  const confirm = (label) =>
    '//*[@data-slot="dialog-content" and @data-open and .//*[@data-slot="dialog-title" and normalize-space(.)="Abort the merge?"]]//button[normalize-space(.)=' +
    JSON.stringify(label) +
    " and not(@disabled)]";
  await exactClick("xpath", abort);
  await exactClick("xpath", confirm("Keep going"));
  await until(
    () =>
      dom(
        `return !document.querySelector('[data-slot="dialog-content"][data-open]')`,
      ),
    "actual Abort cancellation",
  );
  guard();
  await shot("native-sync-abort-cancel-preserves-conflict.png");
  await exactClick("xpath", abort);
  await exactClick("xpath", confirm("Abort merge"));
  await until(
    () =>
      !existsSync(path.join(f.clone, ".git", "MERGE_HEAD")) &&
      f.g("ls-files", "-u") === "",
    "actual GUI Abort restores index",
    60000,
  );
  f.acceptAbort();
  guard = f.guard;
  await shot("native-sync-aborted-exact.png");
  writeFileSync(
    path.join(out, "native-sync-real-conflict.json"),
    JSON.stringify(conflict, null, 2) + "\n",
  );
  await click("css selector", tab(repo));
  await until(() => active(repo), "restore original checkout");
  f.guard();
  record(
    "GE-GIT-002",
    "actual diverged FF Pull held; explicit merge conflict preserves three exact blobs and unrelated uncommitted bytes, Cancel and Abort restore exact pre-merge index and local branch",
    {
      localHead: f.local,
      remoteHead: incoming,
      stageBlobs: conflict.stageBlobs,
      ffOnlyHeld: true,
      conflictCancelledAbortPreserved: true,
      explicitAbortRestored: true,
      uncommittedBytesUnchanged: true,
      remoteAndOriginalUnchanged: true,
    },
  );
}
