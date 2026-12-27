import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { seedDesktopSecondRepo } from "./e2e-native-desktop-cross-worktree-fixtures.mjs";
import { seedDesktopGlobalWorktrees } from "./e2e-native-desktop-global-worktrees.mjs";

const g = (repo, ...args) => {
  const r = spawnSync("git", ["--no-optional-locks", "-C", repo, ...args], {
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
};
function fixture(fn) {
  const root = mkdtempSync(
      path.join(realpathSync.native(os.tmpdir()), "ge-cross-desktop-unit-"),
    ),
    repo = path.join(root, "home", "FixtureCheckout");
  const vars = {
    GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL:
      process.platform === "win32" ? path.join(root, "gitconfig") : "/dev/null",
  };
  const prev = Object.fromEntries(
    Object.keys(vars).map((k) => [k, process.env[k]]),
  );
  Object.assign(process.env, vars);
  try {
    mkdirSync(repo, { recursive: true });
    if (process.platform === "win32") writeFileSync(vars.GIT_CONFIG_GLOBAL, "");
    g(repo, "init", "-b", "main");
    g(repo, "config", "user.name", "Synthetic");
    g(repo, "config", "user.email", "fixture@example.invalid");
    g(repo, "config", "commit.gpgsign", "false");
    g(repo, "config", "core.autocrlf", "false");
    writeFileSync(
      path.join(repo, "e2e-file.txt"),
      "original synthetic fixture\n",
    );
    g(repo, "add", "--", "e2e-file.txt");
    g(repo, "commit", "-m", "original fixture");
    seedDesktopSecondRepo(root);
    fn({ root, repo });
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(root, { recursive: true, force: true });
  }
}
test("real independent same-name linked checkouts with reverse HEAD and activity order; exact removal keeps both primaries and branch refs", () =>
  fixture((args) => {
    const f = seedDesktopGlobalWorktrees(args);
    const [older, newer] = f.cases;
    assert.ok(older.time < newer.time && older.activityMs > newer.activityMs);
    assert.notEqual(older.head, newer.head);
    assert.notEqual(older.gitDir, newer.gitDir);
    f.guard();
    // Fixture unit proof only, not a claim GUI performed the remove.
    f.seedDirty(newer);
    assert.throws(() => f.acceptRemoved(newer));
    assert.equal(
      g(newer.linked, "status", "--porcelain"),
      "?? global-fixture-dirty.txt",
    );
    g(newer.repo, "worktree", "remove", "--force", newer.linked);
    f.acceptRemoved(newer);
    assert.equal(existsSync(newer.gitDir), false);
    assert.ok(existsSync(older.linked));
    assert.equal(
      g(newer.repo, "rev-parse", "refs/heads/e2e-global-same-branch"),
      newer.head,
    );
    g(older.repo, "worktree", "remove", older.linked);
    f.acceptRemoved(older);
    f.guard();
    assert.equal(
      g(older.repo, "rev-parse", "refs/heads/e2e-global-same-branch"),
      older.head,
    );
  }));
test("rejects stale destination, changed sibling, wrong root and unexpected remotes", () =>
  fixture((args) => {
    const f = seedDesktopGlobalWorktrees(args);
    const [older, newer] = f.cases;
    g(newer.repo, "remote", "add", "origin", "file:///no-real-remote");
    assert.throws(f.guard);
    g(newer.repo, "remote", "remove", "origin");
    writeFileSync(
      path.join(older.linked, "global-fixture-dirty.txt"),
      "unexpected bytes",
    );
    assert.throws(f.guard);
    rmSync(path.join(older.linked, "global-fixture-dirty.txt"));
    f.guard();
    assert.throws(() => seedDesktopGlobalWorktrees(args));
    assert.throws(() =>
      seedDesktopGlobalWorktrees({ ...args, repo: args.root }),
    );
  }));
