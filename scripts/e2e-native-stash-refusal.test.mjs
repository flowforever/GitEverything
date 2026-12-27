// Local real Git fixture contracts, no native GUI proof.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { seedNativeStashRefusal } from "./e2e-native-stash-refusal.mjs";

function fixture(run) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-stash-refusal-"));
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
test("real isolated Git demonstrates failed Apply and Pop retain both objects and exact dirty index/working bytes", () =>
  fixture(({ root, repo, target, raw }) => {
    const f = seedNativeStashRefusal({ root, repo });
    for (const verb of ["apply", "pop"]) {
      const r = raw(target, "stash", verb, "stash@{0}");
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /would be overwritten by merge/i);
      f.guard();
    }
    assert.equal(
      readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
      "Protected original dirty bytes\n",
    );
  }));
test("guard fails closed on altered working bytes, changed stash list, staged blob or remote identity", () => {
  for (const damage of [
    ({ target }) =>
      writeFileSync(
        path.join(target, "native-clone-proof.txt"),
        "unexpected\n",
      ),
    ({ target, git }) => git(target, "stash", "drop", "stash@{1}"),
    ({ target, git }) => git(target, "add", "--", "native-clone-proof.txt"),
    ({ target, git }) =>
      git(
        target,
        "remote",
        "set-url",
        "origin",
        "https://example.invalid/forbidden",
      ),
  ])
    fixture((ctx) => {
      const f = seedNativeStashRefusal(ctx);
      damage(ctx);
      assert.throws(f.guard);
    });
});
test("seed rejects wrong original checkout, non-file protocol, or existing dirty clone", () => {
  fixture((ctx) =>
    assert.throws(() => seedNativeStashRefusal({ ...ctx, repo: ctx.target })),
  );
  fixture((ctx) => {
    process.env.GIT_ALLOW_PROTOCOL = "https";
    assert.throws(() => seedNativeStashRefusal(ctx));
  });
  fixture((ctx) => {
    writeFileSync(
      path.join(ctx.target, "native-clone-proof.txt"),
      "existing dirty content\n",
    );
    assert.throws(() => seedNativeStashRefusal(ctx));
  });
});
test(
  "seed refuses symlinked fixture checkout before setup",
  { skip: process.platform === "win32" },
  () =>
    fixture((ctx) => {
      const link = path.join(ctx.root, "link");
      symlinkSync(ctx.repo, link);
      assert.throws(() => seedNativeStashRefusal({ ...ctx, repo: link }));
    }),
);
