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
import {
  fixtureActivityMs,
  matchesNativeGlobalRows,
  seedNativeGlobalWorktrees,
} from "./e2e-native-global-worktrees.mjs";

function fixture(run) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-global-worktrees-"));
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
test("two real fixture Git roots share exact branch but different linked git dirs and deterministic HEAD ordering", () =>
  fixture(({ root, repo, git }) => {
    const f = seedNativeGlobalWorktrees({ root, repo });
    const [a, b] = f.cases;
    assert.equal(
      git(a.linked, "branch", "--show-current"),
      "e2e-global-same-branch",
    );
    assert.equal(
      git(b.linked, "branch", "--show-current"),
      "e2e-global-same-branch",
    );
    assert.ok(a.time < b.time);
    assert.notEqual(a.head, b.head);
    assert.notEqual(
      git(a.linked, "rev-parse", "--git-common-dir"),
      git(b.linked, "rev-parse", "--git-common-dir"),
    );
    assert.equal(
      readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
      "Protected original dirty bytes\n",
    );
    f.guard();
  }));
test("guard rejects changed dirty bytes, branch/ref identity or linked checkout data", () => {
  for (const damage of [
    ({ repo }) =>
      writeFileSync(
        path.join(repo, "e2e-file.txt"),
        "unexpected original bytes\n",
      ),
    ({ git }, f) => git(f.cases[0].repo, "branch", "unexpected"),
    ({}, f) =>
      writeFileSync(
        path.join(f.cases[1].linked, "native-clone-proof.txt"),
        "unexpected linked bytes\n",
      ),
  ])
    fixture((ctx) => {
      const f = seedNativeGlobalWorktrees(ctx);
      damage(ctx, f);
      assert.throws(f.guard);
    });
});
test("seed refuses external Git protocols, wrong repo, existing worktree path, or dirty clone", () => {
  fixture((ctx) => {
    process.env.GIT_ALLOW_PROTOCOL = "https";
    assert.throws(() => seedNativeGlobalWorktrees(ctx));
  });
  fixture((ctx) =>
    assert.throws(() =>
      seedNativeGlobalWorktrees({ ...ctx, repo: ctx.target }),
    ),
  );
  fixture((ctx) => {
    mkdirSync(path.join(ctx.root, "FixtureGlobalLinkedOriginal"));
    assert.throws(() => seedNativeGlobalWorktrees(ctx));
  });
  fixture((ctx) => {
    writeFileSync(
      path.join(ctx.target, "native-clone-proof.txt"),
      "unexpected dirty clone\n",
    );
    assert.throws(() => seedNativeGlobalWorktrees(ctx));
  });
});
test(
  "symlinked clone root refused before fixture paths created",
  { skip: process.platform === "win32" },
  () =>
    fixture((ctx) => {
      const moved = path.join(ctx.root, "MovedClone");
      renameSync(ctx.target, moved);
      symlinkSync(moved, ctx.target);
      assert.throws(() => seedNativeGlobalWorktrees(ctx));
    }),
);

// Scope transition contract only: local CLI demonstrates exact fixture removal
// metadata; this does not stand in for the actual native GUI Remove proof.
test("dirty and clean removal accept only the exact completed path; branch refs and sibling remain", () =>
  fixture((ctx) => {
    const f = seedNativeGlobalWorktrees(ctx);
    const [clean, dirty] = f.cases;
    assert.throws(() => f.acceptRemoved(dirty));
    f.seedDirty(dirty);
    assert.equal(
      ctx.git(dirty.linked, "status", "--porcelain"),
      "?? global-fixture-dirty.txt",
    );
    assert.throws(() => f.seedDirty(dirty));
    f.guard();
    const refused = ctx.raw(dirty.repo, "worktree", "remove", dirty.linked);
    assert.notEqual(refused.status, 0);
    f.guard();
    ctx.git(dirty.repo, "worktree", "remove", "--force", dirty.linked);
    f.acceptRemoved(dirty);
    assert.equal(
      ctx.git(dirty.repo, "rev-parse", "refs/heads/e2e-global-same-branch"),
      dirty.head,
    );
    f.guard();
    assert.throws(() => f.acceptRemoved(clean));
    ctx.git(clean.repo, "worktree", "remove", clean.linked);
    f.acceptRemoved(clean);
    assert.equal(
      ctx.git(clean.repo, "rev-parse", "refs/heads/e2e-global-same-branch"),
      clean.head,
    );
    f.guard();
  }));
test("unexpected sibling deletion or altered protected dirty bytes fails closed", () => {
  fixture((ctx) => {
    const f = seedNativeGlobalWorktrees(ctx);
    const [a, b] = f.cases;
    ctx.git(a.repo, "worktree", "remove", a.linked);
    assert.throws(() => f.acceptRemoved(b));
    assert.throws(f.guard);
  });
  fixture((ctx) => {
    const f = seedNativeGlobalWorktrees(ctx);
    const [, b] = f.cases;
    f.seedDirty(b);
    writeFileSync(
      path.join(b.linked, "global-fixture-dirty.txt"),
      "unexpected",
    );
    assert.throws(f.guard);
  });
});

// The actual failed screenshot showed correct HEAD order but Last updated
// reflected current Git activity. This test makes their ordering opposite
// and rejects using either timestamp for the other field.
test("exact global row validator separates HEAD sort from index mtime and rejects wrong rows", () =>
  fixture((ctx) => {
    const f = seedNativeGlobalWorktrees(ctx);
    const [older, newer] = f.cases;
    assert.ok(older.time < newer.time);
    assert.ok(older.activityMs > newer.activityMs);
    assert.equal(fixtureActivityMs(older.gitDir), older.activityMs);
    assert.equal(fixtureActivityMs(newer.gitDir), newer.activityMs);
    f.guard();
    f.guard();
    assert.equal(fixtureActivityMs(older.gitDir), older.activityMs);
    assert.equal(fixtureActivityMs(newer.gitDir), newer.activityMs);
    const expected = [newer, older];
    const activity = expected.map((c) => c.activityMs);
    const state = {
      visiblePages: 1,
      visibleFields: 1,
      value: "",
      sort: "newest",
      paths: expected.map((c) => c.linked),
      labels: expected.map(
        (c) =>
          path.basename(c.repo) +
          " e2e-global-same-branch " +
          c.head.slice(0, 7),
      ),
      heads: expected.map((c) => [c.head]),
      dates: activity.map((ms) => new Date(ms).toISOString()),
      emptyMessage: false,
      text: "Showing 2 of 2 linked worktrees",
    };
    assert.equal(
      matchesNativeGlobalRows(state, expected, "", "newest", activity),
      true,
    );
    const bad = [
      {
        ...state,
        dates: expected.map((c) => new Date(c.time * 1000).toISOString()),
      },
      { ...state, paths: [...state.paths].reverse() },
      { ...state, heads: [[older.head], [newer.head]] },
      { ...state, labels: [state.labels[1], state.labels[0]] },
      { ...state, text: "Showing 1 of 2 linked worktrees" },
    ];
    for (const row of bad)
      assert.equal(
        matchesNativeGlobalRows(row, expected, "", "newest", activity),
        false,
      );
  }));
