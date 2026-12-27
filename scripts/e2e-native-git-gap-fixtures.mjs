// Test-only isolated fixture helpers. CLI writes establish preconditions only;
// actual checkout/Pop/refusal assertions depend on real native WebDriver GUI.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
export const fixtureFile = "native-clone-proof.txt";
export function exactPath(p, dir = true) {
  const stat = lstatSync(p);
  assert.ok(
    !stat.isSymbolicLink() && (dir ? stat.isDirectory() : stat.isFile()),
  );
  assert.equal(realpathSync(p), path.resolve(p));
}
export function fixtureGit(p, ...args) {
  const r = spawnSync("git", ["--no-optional-locks", "-C", p, ...args], {
    encoding: "utf8",
    timeout: 15000,
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
}
export function fixtureSnapshot(p, file) {
  const g = (...args) => fixtureGit(p, ...args);
  return {
    branch: g("branch", "--show-current"),
    head: g("rev-parse", "HEAD"),
    refs: g("for-each-ref", "--format=%(refname) %(objectname)"),
    index: g("ls-files", "--stage"),
    status: g("status", "--porcelain"),
    stash: g("stash", "list", "--format=%H"),
    config: g("config", "--local", "--list"),
    bytes: readFileSync(path.join(p, file), "utf8"),
  };
}
export function guardedSecondRepo({ root, repo }) {
  assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
  for (const k of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_COMMON_DIR",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  ])
    assert.ok(!process.env[k], "Unexpected Git scope override " + k);
  exactPath(root);
  assert.equal(repo, path.join(root, "FixtureCheckout"));
  const target = path.join(root, "FixtureCloneParent", "FixtureCloneSource"),
    bare = path.join(root, "FixtureCloneSource.git");
  const g = (...args) => fixtureGit(target, ...args);
  const original = fixtureSnapshot(repo, "e2e-file.txt"),
    bareRefs = fixtureGit(
      bare,
      "for-each-ref",
      "--format=%(refname) %(objectname)",
    );
  const guard = () => {
    for (const p of [
      repo,
      path.join(repo, ".git"),
      path.dirname(target),
      target,
      path.join(target, ".git"),
      bare,
    ])
      exactPath(p);
    for (const p of [
      path.join(target, fixtureFile),
      path.join(repo, "e2e-file.txt"),
    ])
      exactPath(p, false);
    for (const p of [repo, target]) {
      assert.equal(fixtureGit(p, "rev-parse", "--show-toplevel"), p);
      assert.equal(
        fixtureGit(p, "rev-parse", "--absolute-git-dir"),
        path.join(p, ".git"),
      );
    }
    assert.equal(fixtureGit(bare, "rev-parse", "--is-bare-repository"), "true");
    assert.equal(g("remote"), "origin");
    assert.equal(
      g("remote", "get-url", "--all", "origin"),
      pathToFileURL(bare).href,
    );
    assert.equal(
      g("remote", "get-url", "--push", "--all", "origin"),
      pathToFileURL(bare).href,
    );
    assert.deepEqual(fixtureSnapshot(repo, "e2e-file.txt"), original);
    assert.equal(
      fixtureGit(bare, "for-each-ref", "--format=%(refname) %(objectname)"),
      bareRefs,
    );
  };
  guard();
  assert.equal(g("branch", "--show-current"), "main");
  assert.equal(g("status", "--porcelain"), "");
  assert.equal(g("stash", "list", "--format=%H"), "");
  assert.equal(g("ls-files"), fixtureFile);
  assert.equal(
    g("rev-parse", "HEAD"),
    fixtureGit(bare, "rev-parse", "refs/heads/main"),
  );
  assert.notEqual(g("rev-parse", "HEAD"), original.head);
  for (const [k, v] of [
    ["user.name", "Native gap fixture"],
    ["user.email", "fixture@example.invalid"],
    ["commit.gpgsign", "false"],
    ["core.autocrlf", "false"],
  ])
    g("config", k, v);
  return {
    target,
    g,
    guard,
    snapshot: () => fixtureSnapshot(target, fixtureFile),
    file: path.join(target, fixtureFile),
    original,
    bareRefs,
  };
}
export function seedBranchGap(args) {
  const f = guardedSecondRepo(args);
  const old = f.snapshot();
  writeFileSync(f.file, "Synthetic later main commit\n");
  f.g("add", "--", fixtureFile);
  f.g("commit", "-m", "Synthetic later main commit");
  const main = f.snapshot();
  assert.notEqual(main.head, old.head);
  assert.equal(main.status, "");
  f.g("branch", "synthetic-older-branch", old.head);
  return { ...f, old, main: f.snapshot() };
}
export function seedTwoStashes(args) {
  const f = guardedSecondRepo(args);
  const baseline = f.snapshot();
  const stashes = [];
  for (const label of ["older", "newer"]) {
    f.guard();
    const content = "Synthetic " + label + " stash exact bytes\n";
    writeFileSync(f.file, content);
    f.g(
      "stash",
      "push",
      "-m",
      "synthetic " + label + " successful-pop fixture",
      "--",
      fixtureFile,
    );
    const sha = f.g("rev-parse", "refs/stash");
    assert.equal(f.g("show", sha + ":" + fixtureFile), content.trimEnd());
    assert.equal(f.g("rev-parse", sha + "^1"), baseline.head);
    assert.equal(f.g("status", "--porcelain"), "");
    stashes.unshift({ sha, content });
  }
  assert.notEqual(stashes[0].sha, stashes[1].sha);
  f.guard();
  return { ...f, baseline, stashes, before: f.snapshot() };
}

// A real merge conflict is a precondition, not an operation-under-test.
export function seedDiscardConflict(f, after, sibling) {
  f.guard();
  assert.deepEqual(f.snapshot(), after);
  f.g("add", "--", fixtureFile);
  f.g("commit", "-m", "Synthetic popped content baseline");
  const main = f.g("rev-parse", "HEAD");
  f.g("checkout", "-b", "synthetic-discard-conflict", after.head);
  writeFileSync(f.file, "Synthetic conflicting other branch content\n");
  f.g("add", "--", fixtureFile);
  f.g("commit", "-m", "Synthetic conflicting branch");
  const other = f.g("rev-parse", "HEAD");
  f.g("checkout", "main");
  const merge = spawnSync(
    "git",
    [
      "--no-optional-locks",
      "-C",
      f.target,
      "merge",
      "--no-edit",
      "synthetic-discard-conflict",
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  assert.equal(merge.status, 1);
  assert.match(merge.stdout, /CONFLICT/);
  const snapshot = f.snapshot();
  assert.equal(snapshot.status, "UU " + fixtureFile);
  assert.equal(snapshot.head, main);
  assert.equal(f.g("rev-parse", "MERGE_HEAD"), other);
  assert.equal(snapshot.stash, sibling.sha);
  assert.equal(
    f.g("show", sibling.sha + ":" + fixtureFile),
    sibling.content.trimEnd(),
  );
  const stages = f.g("ls-files", "-u");
  assert.equal(stages.split("\n").length, 3);
  return { snapshot, stages, other };
}
