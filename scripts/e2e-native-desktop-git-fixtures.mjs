import {verifyDesktopInstrumentation} from "./e2e-native-desktop-frozen-proof.mjs";
// Windows/macOS supplemental fixture safety. No user repository, remote, real
// provider or package is involved. CLI writes below seed only preconditions;
// operations under test are exclusively performed through real GUI.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { assertDesktopDiffIsolation } from "./e2e-native-desktop-diff.mjs";
export const fileName = "e2e-file.txt";
export const normalizeFixturePath = (p, platform = process.platform) =>
  platform === "win32" ? p.replace(/\\/g, "/").toLowerCase() : p;
const norm = normalizeFixturePath;
function exactNode(p, dir = true) {
  const s = lstatSync(p);
  assert.ok(!s.isSymbolicLink() && (dir ? s.isDirectory() : s.isFile()));
  assert.equal(norm(realpathSync(p)), norm(path.resolve(p)));
}
function gitResult(repo, args) {
  return spawnSync("git", ["--no-optional-locks", "-C", repo, ...args], {
    encoding: "utf8",
    timeout: 20000,
  });
}
export function primaryGitFixture({ root, repo, env = process.env }) {
  assert.equal(env.GIT_ALLOW_PROTOCOL, "file");
  assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
  for (const key of [
    "GH_TOKEN",
    "GITHUB_TOKEN",
    "GH_ENTERPRISE_TOKEN",
    "GITHUB_ENTERPRISE_TOKEN",
    "GITLAB_TOKEN",
    "GLAB_TOKEN",
  ])
    assert.equal(
      env[key],
      undefined,
      "Inherited authentication is not allowed in native fixture",
    );

  const expectedGlobal =
    process.platform === "win32" ? path.join(root, "gitconfig") : "/dev/null";
  assert.equal(
    norm(env.GIT_CONFIG_GLOBAL),
    norm(expectedGlobal),
    "exact fixture global Git config",
  );
  for (const k of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_PARAMETERS",
    "GIT_CONFIG_SYSTEM",
  ])
    assert.equal(env[k], undefined, "Unexpected Git scope override " + k);
  assert.equal(norm(repo), norm(path.join(root, "home", "FixtureCheckout")));
  const file = path.join(repo, fileName),
    g = (...args) => {
      const r = gitResult(repo, args);
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trimEnd();
    };
  const guard = () => {
    for (const p of [
      root,
      path.join(root, "home"),
      repo,
      path.join(repo, ".git"),
    ])
      exactNode(p);
    exactNode(file, false);
    if (process.platform === "win32") {
      exactNode(expectedGlobal, false);
      assert.equal(
        readFileSync(expectedGlobal).length,
        0,
        "fixture Git config must be empty",
      );
    }

    assert.equal(
      norm(realpathSync(g("rev-parse", "--show-toplevel"))),
      norm(repo),
    );
    assert.equal(
      norm(realpathSync(g("rev-parse", "--absolute-git-dir"))),
      norm(path.join(repo, ".git")),
    );
    assert.equal(g("remote"), "");
    assert.equal(g("ls-files", "--others", "--exclude-standard"), "");
    const files = [...new Set(g("ls-files").split("\n"))];
    assert.deepEqual(files, [fileName]);
    assert.equal(
      g("worktree", "list", "--porcelain")
        .split("\n")
        .filter((l) => l.startsWith("worktree ")).length,
      1,
    );
    assert.ok(
      !g("config", "--local", "--list").includes("core.hookspath="),
      "No custom hooks",
    );
    assert.deepEqual(
      readdirSync(repo).sort(),
      [".git", fileName].sort(),
      "Only the fixture file may exist",
    );
  };
  guard();
  const snapshot = () => {
    guard();
    return {
      branch: g("branch", "--show-current"),
      head: g("rev-parse", "HEAD"),
      index: g("ls-files", "--stage"),
      status: g("status", "--porcelain"),
      refs: g("for-each-ref", "--format=%(refname) %(objectname)"),
      stashes: g("stash", "list", "--format=%H"),
      bytes: readFileSync(file, "utf8"),
      config: g("config", "--local", "--list"),
    };
  };
  const clean = snapshot();
  assert.equal(clean.branch, "main");
  assert.equal(clean.status, "");
  assert.equal(clean.stashes, "");
  const headTree = g("ls-tree", "-r", "HEAD");
  const row = /^(100644|100755) blob ([a-f0-9]{40})\te2e-file\.txt$/.exec(
    headTree,
  );
  assert.ok(row);
  assert.equal(clean.index, row[1] + " " + row[2] + " 0\t" + fileName);
  assert.equal(clean.bytes.trimEnd(), g("show", "HEAD:" + fileName));
  return { root, repo, g, file, guard, snapshot, clean };
}
export function assertHostedDesktopGit({ repo, out }) {
  const f = assertDesktopDiffIsolation({ originalRepo: repo });
  assert.equal(
    norm(process.env.GD_SETTINGS_DIR),
    norm(path.join(f.root, "profile")),
  );
  const i = JSON.parse(
    readFileSync(path.join(out, "test-instrumentation.json"), "utf8"),
  );
  verifyDesktopInstrumentation(out,i);
  assert.equal(i.instrumented, true);
  assert.equal(i.existingPackageIdentitiesUnchanged, true);
  if (process.platform === "darwin")
    assert.equal(i.runtimeMacDataStoreIdentity, true);
  // Runner already proved exact app owns exclusively loopback driver port.
  // Do not launch another executable or touch global OS settings.
  return primaryGitFixture({ root: f.root, repo: f.repo });
}
export function seedDesktopHistory(f) {
  f.guard();
  const main = f.snapshot();
  assert.equal(main.branch, "main");
  assert.equal(main.status, "");
  const oldHead = f.g("rev-parse", "HEAD^");
  assert.notEqual(oldHead, main.head);
  assert.notEqual(f.g("show", oldHead + ":" + fileName), main.bytes.trimEnd());
  const branch = "e2e-desktop-overlap-target";
  assert.ok(!main.refs.includes("refs/heads/" + branch));
  f.g("branch", branch, oldHead);
  const after = f.snapshot();
  assert.equal(after.head, main.head);
  assert.equal(after.index, main.index);
  assert.equal(after.bytes, main.bytes);
  return {
    main: after,
    oldHead,
    oldBytes: f.g("show", oldHead + ":" + fileName) + "\n",
    oldIndex: f
      .g("ls-tree", oldHead)
      .replace(" blob ", " ")
      .replace("\t", " 0\t"),
    branch,
  };
}
export function seedDesktopTwoStashes(f) {
  f.guard();
  const initial = f.snapshot();
  assert.equal(initial.status, "");
  assert.equal(initial.stashes, "");
  assert.equal(initial.branch, "main");
  const entries = [];
  for (const name of ["older", "newer"]) {
    f.guard();
    const bytes = "Synthetic desktop " + name + " stash fixture\n";
    writeFileSync(f.file, bytes);
    f.g(
      "stash",
      "push",
      "-m",
      "Synthetic " + name + " desktop stash",
      "--",
      fileName,
    );
    const sha = f.g("rev-parse", "refs/stash");
    assert.equal(f.g("show", sha + ":" + fileName), bytes.trimEnd());
    assert.equal(f.g("rev-parse", sha + "^1"), initial.head);
    entries.unshift({ sha, bytes });
    assert.equal(f.snapshot().status, "");
  }
  assert.notEqual(entries[0].sha, entries[1].sha);
  const clean = f.snapshot();
  assert.equal(clean.index, initial.index);
  assert.equal(clean.bytes, initial.bytes);
  writeFileSync(f.file, "Protected staged desktop refusal\n");
  f.g("add", "--", fileName);
  writeFileSync(f.file, "Protected unstaged desktop refusal\n");
  const before = f.snapshot();
  assert.equal(before.status, "MM " + fileName);
  assert.equal(f.g("show", ":" + fileName), "Protected staged desktop refusal");
  assert.equal(before.stashes, entries.map((e) => e.sha).join("\n"));
  return { initial, clean, before, entries };
}
export function seedDesktopConflict(f, popped, sibling) {
  assert.deepEqual(f.snapshot(), popped);
  f.guard();
  f.g("add", "--", fileName);
  f.g("commit", "-m", "Synthetic desktop popped content");
  const main = f.g("rev-parse", "HEAD");
  f.g("checkout", "-b", "e2e-desktop-discard-conflict", popped.head);
  writeFileSync(f.file, "Synthetic desktop conflicting branch\n");
  f.g("add", "--", fileName);
  f.g("commit", "-m", "Synthetic desktop conflicting branch");
  const other = f.g("rev-parse", "HEAD");
  f.g("checkout", "main");
  const merge = gitResult(f.repo, [
    "merge",
    "--no-edit",
    "e2e-desktop-discard-conflict",
  ]);
  assert.equal(merge.status, 1);
  assert.match(merge.stdout, /CONFLICT/);
  const snapshot = f.snapshot();
  assert.equal(snapshot.status, "UU " + fileName);
  assert.equal(snapshot.head, main);
  assert.equal(f.g("rev-parse", "MERGE_HEAD"), other);
  assert.equal(snapshot.stashes, sibling.sha);
  const stages = f.g("ls-files", "-u");
  assert.equal(stages.split("\n").length, 3);
  return { snapshot, stages, other };
}
