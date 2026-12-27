// Local real Git fixture contracts, no native GUI proof.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { prepareCrossRepoCreate } from "./e2e-native-cross-repo-create.mjs";

function fixture(run) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-cross-repo-create-"));
  const env = [
    "GIT_ALLOW_PROTOCOL",
    "GIT_CONFIG_NOSYSTEM",
    "GIT_CONFIG_GLOBAL",
  ];
  const before = env.map((k) => process.env[k]);
  process.env.GIT_ALLOW_PROTOCOL = "file";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.GIT_CONFIG_GLOBAL =
    process.platform === "win32" ? "NUL" : "/dev/null";
  const repo = path.join(root, "FixtureCheckout");
  const pub = path.join(root, "Publisher");
  const bare = path.join(root, "FixtureCloneSource.git");
  const dest = path.join(root, "FixtureCloneParent");
  const target = path.join(dest, "FixtureCloneSource");
  const raw = (dir, ...args) =>
    spawnSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      timeout: 10000,
    });
  const git = (dir, ...args) => {
    const r = raw(dir, ...args);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trimEnd();
  };
  try {
    for (const dir of [repo, pub, dest]) mkdirSync(dir);
    for (const [dir, file, text] of [
      [repo, "e2e-file.txt", "Original baseline\n"],
      [pub, "native-clone-proof.txt", "Synthetic independent clone proof\n"],
    ]) {
      git(dir, "init", "-b", "main");
      for (const [k, v] of [
        ["user.name", "Synthetic"],
        ["user.email", "fixture@example.invalid"],
        ["core.autocrlf", "false"],
        ["commit.gpgsign", "false"],
      ])
        git(dir, "config", k, v);
      writeFileSync(path.join(dir, file), text);
      git(dir, "add", "--", file);
      git(dir, "commit", "-m", "fixture baseline");
    }
    git(root, "init", "--bare", "--initial-branch=main", bare);
    git(pub, "push", pathToFileURL(bare).href, "main");
    git(dest, "clone", "--", pathToFileURL(bare).href, "FixtureCloneSource");
    writeFileSync(
      path.join(repo, "e2e-file.txt"),
      "Protected original dirty bytes\n",
    );
    run({ root, repo, bare, target, git, raw });
  } finally {
    env.forEach((k, i) => {
      if (before[i] === undefined) delete process.env[k];
      else process.env[k] = before[i];
    });
    rmSync(root, { recursive: true, force: true });
  }
}
test("strict verifier accepts only exact same branch GUI-equivalent Git metadata across two roots", () =>
  fixture((ctx) => {
    const f = prepareCrossRepoCreate(ctx);
    const [a, b] = f.cases;
    assert.throws(() => f.acceptCreated(a));
    assert.doesNotThrow(f.guard);
    // CLI setup here only models completed metadata for the guard contract.
    for (const c of [a, b]) {
      ctx.git(
        c.repo,
        "worktree",
        "add",
        "-b",
        "e2e-cross-repo-same-name",
        c.linked,
        "main",
      );
      const proof = f.acceptCreated(c);
      assert.equal(proof.head, c.before.head);
      assert.equal(proof.tree, c.before.headTree);
      assert.doesNotThrow(f.guard);
    }
    assert.equal(
      ctx.git(a.linked, "branch", "--show-current"),
      ctx.git(b.linked, "branch", "--show-current"),
    );
    assert.notEqual(
      ctx.git(a.linked, "rev-parse", "HEAD"),
      ctx.git(b.linked, "rev-parse", "HEAD"),
    );
  }));
test("guard refuses wrong repository, wrong base, unexpected path or sibling creation", () => {
  fixture((ctx) => {
    const f = prepareCrossRepoCreate(ctx);
    const [a, b] = f.cases;
    ctx.git(
      b.repo,
      "worktree",
      "add",
      "-b",
      "e2e-cross-repo-same-name",
      a.linked,
      "main",
    );
    assert.throws(() => f.acceptCreated(a));
  });
  fixture((ctx) => {
    const f = prepareCrossRepoCreate(ctx);
    const [a] = f.cases;
    ctx.git(
      a.repo,
      "worktree",
      "add",
      "-b",
      "unexpected-branch",
      a.linked,
      "main",
    );
    assert.throws(() => f.acceptCreated(a));
  });
  fixture((ctx) => {
    const f = prepareCrossRepoCreate(ctx);
    const [a, b] = f.cases;
    ctx.git(
      a.repo,
      "worktree",
      "add",
      "-b",
      "e2e-cross-repo-same-name",
      a.linked,
      "main",
    );
    ctx.git(
      b.repo,
      "worktree",
      "add",
      "-b",
      "e2e-cross-repo-same-name",
      b.linked,
      "main",
    );
    assert.throws(() => f.acceptCreated(a));
  });
  fixture((ctx) => {
    const f = prepareCrossRepoCreate(ctx);
    const [a] = f.cases;
    const other = ctx.git(
      a.repo,
      "commit-tree",
      a.before.headTree,
      "-p",
      a.before.head,
      "-m",
      "wrong base",
    );
    ctx.git(
      a.repo,
      "worktree",
      "add",
      "-b",
      "e2e-cross-repo-same-name",
      a.linked,
      other,
    );
    assert.throws(() => f.acceptCreated(a));
  });
  fixture((ctx) => {
    const f = prepareCrossRepoCreate(ctx);
    const [a] = f.cases;
    ctx.git(
      a.repo,
      "worktree",
      "add",
      "-b",
      "e2e-cross-repo-same-name",
      path.join(ctx.root, "WrongPath"),
      "main",
    );
    assert.throws(() => f.acceptCreated(a));
  });
});
test("previously accepted checkout cannot be tampered with while next repo is opened", () =>
  fixture((ctx) => {
    const f = prepareCrossRepoCreate(ctx);
    const [a, b] = f.cases;
    ctx.git(
      a.repo,
      "worktree",
      "add",
      "-b",
      "e2e-cross-repo-same-name",
      a.linked,
      "main",
    );
    f.acceptCreated(a);
    writeFileSync(path.join(a.linked, a.proof), "tampered");
    assert.throws(f.guard);
    ctx.git(
      b.repo,
      "worktree",
      "add",
      "-b",
      "e2e-cross-repo-same-name",
      b.linked,
      "main",
    );
    assert.throws(() => f.acceptCreated(b));
  }));
test("candidate refuses dirty clone, remote original, wrong scope and pre-existing target", () => {
  fixture((ctx) => {
    writeFileSync(path.join(ctx.target, "native-clone-proof.txt"), "dirty");
    assert.throws(() => prepareCrossRepoCreate(ctx));
  });
  fixture((ctx) => {
    ctx.git(
      ctx.repo,
      "remote",
      "add",
      "origin",
      "https://example.invalid/forbidden",
    );
    assert.throws(() => prepareCrossRepoCreate(ctx));
  });
  fixture((ctx) =>
    assert.throws(() => prepareCrossRepoCreate({ ...ctx, repo: ctx.target })),
  );
  fixture((ctx) => {
    mkdirSync(path.join(ctx.root, "FixtureCrossRepoClone"));
    assert.throws(() => prepareCrossRepoCreate(ctx));
  });
});
