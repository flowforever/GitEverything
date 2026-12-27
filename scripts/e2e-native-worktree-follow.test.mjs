import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fixtureGit, fixtureSnapshot } from "./e2e-native-git-gap-fixtures.mjs";
import {
  exactFollowStatus,
  followFiles,
  hookPatch,
  runFocusedFollowBatch,
} from "./e2e-native-worktree-follow.mjs";

test("hook batch accepts exactly distinct owned file names and rejects path escapes or duplicates", () => {
  assert.match(
    hookPatch(followFiles.slice(0, 2)).command,
    /\*\*\* Add File: e2e-follow-a.txt\n\+Synthetic observed e2e-follow-a.txt/,
  );
  for (const p of [
    [],
    ["../outside"],
    [followFiles[0], followFiles[0]],
    ["/absolute"],
  ])
    assert.throws(() => hookPatch(p));
});
test("real local Git files change independently and exact protected state detects unexpected rows", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "native-follow-guard-"));
  try {
    fixtureGit(root, "init", "-b", "main");
    fixtureGit(root, "config", "user.name", "Synthetic");
    fixtureGit(root, "config", "user.email", "fixture@example.invalid");
    fixtureGit(root, "config", "commit.gpgsign", "false");
    writeFileSync(path.join(root, "e2e-file.txt"), "baseline\n");
    fixtureGit(root, "add", "--", "e2e-file.txt");
    fixtureGit(root, "commit", "-m", "baseline");
    writeFileSync(path.join(root, "e2e-file.txt"), "manual changed\n");
    const before = fixtureSnapshot(root, "e2e-file.txt"),
      created = [];
    assert.equal(
      exactFollowStatus(before.status, before.status, created),
      true,
    );
    for (const p of followFiles.slice(0, 2)) {
      writeFileSync(path.join(root, p), "Synthetic observed " + p + "\n");
      created.push(p);
      const now = fixtureSnapshot(root, "e2e-file.txt");
      assert.equal(exactFollowStatus(now.status, before.status, created), true);
      for (const k of ["head", "branch", "index", "refs", "stash", "bytes"])
        assert.equal(now[k], before[k]);
    }
    writeFileSync(path.join(root, "unexpected.txt"), "unexpected\n");
    assert.equal(
      exactFollowStatus(
        fixtureSnapshot(root, "e2e-file.txt").status,
        before.status,
        created,
      ),
      false,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fresh native hook batch is issued only after probe completion and actual focus; interrupted probe never reused", async () => {
  const trace = [];
  const files = followFiles.slice(0, 2);
  const fake = {
    hook: (event, id, actual) => {
      assert.deepEqual(actual, files);
      trace.push([event, id]);
    },
    waitActive: async () => trace.push("active"),
    waitRecent: async () => trace.push("recent"),
    openFollow: async () => trace.push("activity-control"),
    focusFilter: async () => trace.push("user-focus-interrupts-prior-batches"),
    assertNoGit: async () => trace.push("no-git"),
    files,
  };
  await runFocusedFollowBatch(fake);
  assert.deepEqual(trace, [
    ["PreToolUse", "fixture-follow-probe"],
    "active",
    "no-git",
    "activity-control",
    ["PostToolUse", "fixture-follow-probe"],
    "recent",
    "user-focus-interrupts-prior-batches",
    ["PreToolUse", "fixture-follow-batch"],
    "active",
    "no-git",
    ["PostToolUse", "fixture-follow-batch"],
    "recent",
    "no-git",
  ]);
  assert.notEqual(trace[0][1], trace[7][1]);
  let reachedHook = false;
  await assert.rejects(
    runFocusedFollowBatch({
      ...fake,
      files: ["../outside"],
      hook: () => {
        reachedHook = true;
      },
    }),
  );
  assert.equal(reachedHook, false);
});
