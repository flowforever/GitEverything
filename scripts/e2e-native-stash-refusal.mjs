// Actual GUI failed Apply/Pop of two exact synthetic stash objects.
// Requires the successful independent file-only Clone fixture first. The
// original native fixture is not mutated; CLI seeds preconditions only.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createNativeClick } from "./e2e-native-click.mjs";

const file = "native-clone-proof.txt";
const baselineText = "Synthetic independent clone proof\n";
const stagedText = "Protected staged refusal fixture\n";
const workingText = "Protected unstaged refusal fixture\n";
const norm = (v) =>
  process.platform === "win32" ? v.replace(/\\/g, "/").toLowerCase() : v;
const gitAt = (dir, ...args) => {
  const r = spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: 20000,
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
};
function exactNode(p, directory = true) {
  const st = lstatSync(p);
  assert.ok(directory ? st.isDirectory() : st.isFile());
  assert.ok(!st.isSymbolicLink());
  assert.equal(norm(realpathSync(p)), norm(path.resolve(p)));
}
function snapshot(repo, filename) {
  const g = (...args) => gitAt(repo, ...args);
  return {
    branch: g("branch", "--show-current"),
    head: g("rev-parse", "HEAD"),
    index: g("write-tree"),
    indexEntries: g("ls-files", "--stage"),
    status: g("status", "--porcelain"),
    refs: g("for-each-ref", "--format=%(refname) %(objectname)"),
    stashes: g("stash", "list", "--format=%H"),
    config: g("config", "--local", "--list"),
    unmerged: g("ls-files", "-u"),
    bytes: readFileSync(path.join(repo, filename)).toString("base64"),
  };
}

export function seedNativeStashRefusal({ root, repo }) {
  assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
  root = realpathSync(root);
  assert.equal(
    norm(realpathSync(repo)),
    norm(path.join(root, "FixtureCheckout")),
  );
  const parent = path.join(root, "FixtureCloneParent");
  const target = path.join(parent, "FixtureCloneSource");
  const bare = path.join(root, "FixtureCloneSource.git");
  const g = (...args) => gitAt(target, ...args);
  const remote = (...args) => gitAt(bare, ...args);
  const url = pathToFileURL(bare).href;
  const pathsGuard = () => {
    assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
    for (const key of [
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_COMMON_DIR",
      "GIT_INDEX_FILE",
      "GIT_OBJECT_DIRECTORY",
      "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    ])
      assert.ok(!process.env[key], "Unexpected Git scope override " + key);
    for (const d of [
      repo,
      parent,
      target,
      bare,
      path.join(target, ".git"),
      path.join(repo, ".git"),
    ])
      exactNode(d);
    exactNode(path.join(target, file), false);
    exactNode(path.join(repo, "e2e-file.txt"), false);
    assert.equal(
      norm(realpathSync(gitAt(repo, "rev-parse", "--absolute-git-dir"))),
      norm(path.join(repo, ".git")),
    );
    assert.equal(
      norm(realpathSync(gitAt(repo, "rev-parse", "--show-toplevel"))),
      norm(repo),
    );
    assert.equal(
      norm(realpathSync(remote("rev-parse", "--absolute-git-dir"))),
      norm(bare),
    );
    assert.equal(remote("rev-parse", "--is-bare-repository"), "true");
    assert.equal(
      norm(realpathSync(g("rev-parse", "--show-toplevel"))),
      norm(target),
    );
    assert.equal(
      norm(realpathSync(g("rev-parse", "--absolute-git-dir"))),
      norm(path.join(target, ".git")),
    );
    assert.equal(g("branch", "--show-current"), "main");
    assert.equal(g("remote"), "origin");
    assert.equal(g("remote", "get-url", "--all", "origin"), url);
    assert.equal(g("remote", "get-url", "--push", "--all", "origin"), url);
  };
  pathsGuard();
  const original = snapshot(repo, "e2e-file.txt");
  const bareRefs = remote("for-each-ref", "--format=%(refname) %(objectname)");
  const structuralGuard = () => {
    pathsGuard();
    assert.deepEqual(snapshot(repo, "e2e-file.txt"), original);
    assert.equal(
      remote("for-each-ref", "--format=%(refname) %(objectname)"),
      bareRefs,
    );
  };
  structuralGuard();
  const head = g("rev-parse", "HEAD");
  assert.notEqual(head, original.head);
  assert.equal(head, remote("rev-parse", "refs/heads/main"));
  assert.equal(g("rev-parse", "refs/remotes/origin/main"), head);
  assert.equal(g("status", "--porcelain"), "");
  assert.equal(g("stash", "list", "--format=%H"), "");
  assert.equal(g("ls-files"), file);
  assert.equal(
    readFileSync(path.join(target, file), "utf8").replace(/\r\n/g, "\n"),
    baselineText,
  );
  for (const [k, v] of [
    ["user.name", "Synthetic native stash fixture"],
    ["user.email", "fixture@example.invalid"],
    ["commit.gpgsign", "false"],
    ["core.autocrlf", "false"],
  ])
    g("config", k, v);
  // Two distinct stashes seed the exact failure under test, not evidence of
  // successful GUI stash creation (that is a separate native journey).
  const entries = [];
  for (const label of ["older", "newer"]) {
    structuralGuard();
    const content = "Synthetic " + label + " conflicting stash\n";
    writeFileSync(path.join(target, file), content);
    g(
      "stash",
      "push",
      "-m",
      "synthetic " + label + " refusal fixture",
      "--",
      file,
    );
    const sha = g("rev-parse", "refs/stash");
    assert.equal(g("show", sha + ":" + file), content.trimEnd());
    assert.equal(g("rev-parse", sha + "^1"), head);
    entries.unshift({ sha, content });
    assert.equal(g("status", "--porcelain"), "");
  }
  assert.notEqual(entries[0].sha, entries[1].sha);
  structuralGuard();
  writeFileSync(path.join(target, file), stagedText);
  g("add", "--", file);
  writeFileSync(path.join(target, file), workingText);
  const before = snapshot(target, file);
  assert.equal(before.status, "MM " + file);
  assert.equal(before.head, head);
  assert.equal(before.unmerged, "");
  assert.equal(g("show", ":" + file), stagedText.trimEnd());
  assert.equal(before.stashes, entries.map((e) => e.sha).join("\n"));
  const guard = () => {
    structuralGuard();
    assert.deepEqual(
      snapshot(target, file),
      before,
      "Refused operation must retain exact refs, index/stages, both stash objects and working bytes",
    );
    for (const e of entries)
      assert.equal(g("show", e.sha + ":" + file), e.content.trimEnd());
  };
  guard();
  return { target, head, before, entries, guard };
}

export async function testNativeStashRefusal({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.ok(["Linux", "Windows", "macOS"].includes(process.env.RUNNER_OS));
  const root = path.join(process.env.GE_NATIVE_DIR, "home");
  const f = seedNativeStashRefusal({ root, repo });
  const tab = (p) =>
    "[data-work-tab=" +
    JSON.stringify(JSON.stringify(["repository", norm(p)])) +
    "]";
  const active = (p) =>
    dom(
      `return document.querySelector(${JSON.stringify(tab(p))})?.getAttribute("aria-selected")==="true"`,
    );
  const click = createNativeClick({
    api,
    dom,
    until,
    guard: f.guard,
    label: "stash refusal",
  });
  const exactClick = async (using, locator) => {
    assert.equal(await active(f.target), true);
    return click(using, locator);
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
  assert.equal(await active(repo), true);
  const focusedTab = await click("css selector", tab(f.target));
  await until(() => active(f.target), "actual isolated second clone selected");
  const branch =
    '//button[@aria-expanded and normalize-space(.)="main" and not(ancestor::*[@hidden or contains(@style,"display: none")])]';
  const views =
    '//button[normalize-space(.)="View stashes (2)…" and not(@disabled) and not(@aria-disabled="true")]';
  // CLI seeds the two stashes; real repo refresh invalidates stale stash-count
  // from the prior Clone journey. Use actual entry point and no internal query.
  // If count is still stale, fail closed instead of writing absent controls.
  await until(
    () => dom("return document.hasFocus()"),
    "actual clone tab focus",
  );
  f.guard();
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
  await exactClick("xpath", branch);
  await exactClick("xpath", views);
  const stashRows = () =>
    dom(
      'return [...document.querySelectorAll("[data-stash]")].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute("data-stash"))',
    );
  const wanted = f.entries.map((e, i) => e.sha + ":" + i);
  const stackVisible = async () =>
    JSON.stringify(await stashRows()) === JSON.stringify(wanted);
  await until(stackVisible, "exact two visible SHA/slot stash rows");
  const row = "[data-stash=" + JSON.stringify(wanted[0]) + "]";
  await exactClick("css selector", row);
  const errors = () =>
    dom(
      `return [...document.querySelectorAll('[data-sonner-toast][data-type="error"][data-removed="false"][data-visible="true"]')].filter(n=>n.getClientRects().length>0).map(n=>n.innerText)`,
    );
  for (const verb of ["Apply", "Pop"]) {
    const button = verb + " stash@{0}";
    const title = button + "?";
    const label = verb + " stash";
    await until(stackVisible, "exact two stash rows before " + verb);
    f.guard();
    await exactClick(
      "css selector",
      "button[aria-label=" + JSON.stringify(button) + "]",
    );
    const prompt =
      '//*[@data-slot="dialog-content" and @data-open and .//*[@data-slot="dialog-title" and normalize-space(.)=' +
      JSON.stringify(title) +
      "]]";
    await until(
      async () => (await errors()).length === 0,
      "no preceding visible error before " + verb,
      30000,
    );
    await exactClick(
      "xpath",
      prompt +
        "//button[normalize-space(.)=" +
        JSON.stringify(label) +
        " and not(@disabled)]",
    );
    // Require a fresh, specific overwrite refusal from the real Git command,
    // never a generic toast or the earlier error from the other operation.
    let error;
    await until(
      async () => {
        const observed = await errors();
        error = observed.length === 1 ? observed[0] : "";
        return /would be overwritten by merge/i.test(error);
      },
      "fresh actual " + verb + " overwrite refusal",
      30000,
    );
    assert.equal(await active(f.target), true);
    await until(stackVisible, "both exact stash rows retained after " + verb);
    f.guard();
    writeFileSync(
      path.join(out, "native-stash-refused-" + verb.toLowerCase() + ".json"),
      JSON.stringify(
        {
          error,
          expectedStashes: wanted,
          actualStashes: await stashRows(),
          before: f.before,
        },
        null,
        2,
      ) + "\n",
    );
    await shot("native-stash-refused-" + verb.toLowerCase() + ".png");
    record(
      "GE-GIT-004",
      "actual failed " +
        verb +
        " refuses to overwrite exact staged and unstaged bytes; both stash objects retained",
      {
        stash: f.entries[0].sha,
        siblingStash: f.entries[1].sha,
        localHead: f.head,
        exactIndex: f.before.index,
        refsUnchanged: true,
        stagedAndWorkingBytesUnchanged: true,
        bothStashesRetained: true,
        noUnmergedEntries: true,
        originalCheckoutUnchanged: true,
        specificOverwriteRefusal: true,
      },
    );
  }
  // Closing the stash modal is a real button interaction; return to the
  // earlier fixture. New clone remains disposable, with protected data intact.
  await exactClick(
    "css selector",
    '[data-slot="dialog-content"][data-open] button[data-slot="dialog-close"]',
  );
  await click("css selector", tab(repo));
  await until(() => active(repo), "restore original fixture checkout");
  f.guard();
}
