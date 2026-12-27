import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { seedNativeCloneFixture } from "./e2e-native-clone.mjs";
import {
  fixtureFile,
  fixtureGit,
  fixtureSnapshot,
  guardedSecondRepo,
  seedBranchGap,
  seedDiscardConflict,
  seedTwoStashes,
} from "./e2e-native-git-gap-fixtures.mjs";

function fixture(fn) {
  const root = mkdtempSync(path.join(os.tmpdir(), "native-gap-unit-")),
    repo = path.join(root, "FixtureCheckout");
  const keys = {
    GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
  };
  const previous = Object.fromEntries(
    Object.keys(keys).map((k) => [k, process.env[k]]),
  );
  Object.assign(process.env, keys);
  try {
    mkdirSync(repo);
    const g = (...args) => fixtureGit(repo, ...args);
    g("init", "-b", "main");
    g("config", "user.name", "Fixture");
    g("config", "user.email", "fixture@example.invalid");
    g("config", "commit.gpgsign", "false");
    writeFileSync(path.join(repo, "e2e-file.txt"), "original\n");
    g("add", "--", "e2e-file.txt");
    g("commit", "-m", "original");
    writeFileSync(
      path.join(repo, "e2e-file.txt"),
      "original protected dirty\n",
    );
    const original = fixtureSnapshot(repo, "e2e-file.txt");
    const clone = seedNativeCloneFixture({ root, repo });
    fixtureGit(clone.parent, "clone", "--", clone.url, "FixtureCloneSource");
    clone.verifyClone();
    fn({ root, repo, clone });
    assert.deepEqual(fixtureSnapshot(repo, "e2e-file.txt"), original);
  } finally {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(root, { recursive: true, force: true });
  }
}
test("real divergent history/dirty checkout fixture: dirty overlapping refusal preserves bytes/index/refs", () =>
  fixture((args) => {
    const f = seedBranchGap(args);
    const s = f.snapshot();
    assert.notEqual(f.old.head, s.head);
    assert.equal(f.g("rev-parse", "synthetic-older-branch"), f.old.head);
    writeFileSync(f.file, "dirty-overlap\n");
    const dirty = f.snapshot();
    assert.equal(dirty.status, " M " + fixtureFile);
    const refused = spawnSync(
      "git",
      [
        "--no-optional-locks",
        "-C",
        f.target,
        "checkout",
        "synthetic-older-branch",
      ],
      { encoding: "utf8" },
    );
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /would be overwritten/);
    assert.deepEqual(f.snapshot(), dirty);
    f.guard();
  }));
test("real two-stash fixture: pop newest leaves exact old sibling SHA and file bytes", () =>
  fixture((args) => {
    const f = seedTwoStashes(args);
    const [newer, older] = f.stashes;
    assert.equal(f.before.stash, newer.sha + "\n" + older.sha);
    f.g("stash", "pop", "stash@{0}");
    const after = f.snapshot();
    assert.equal(after.stash, older.sha);
    assert.equal(after.bytes, newer.content);
    assert.equal(after.index, f.before.index);
    assert.equal(after.status, " M " + fixtureFile);
    assert.equal(
      f.g("show", older.sha + ":" + fixtureFile),
      older.content.trimEnd(),
    );
    f.guard();
  }));
test("guard refuses checkout scope override, wrong original and substituted file", () =>
  fixture((args) => {
    assert.throws(() =>
      guardedSecondRepo({ ...args, repo: args.clone.target }),
    );
    process.env.GIT_INDEX_FILE = "/tmp/forbidden-fixture-index";
    try {
      assert.throws(() => guardedSecondRepo(args), /scope override/);
    } finally {
      delete process.env.GIT_INDEX_FILE;
    }
    const f = guardedSecondRepo(args);
    const old = f.file + ".saved";
    writeFileSync(old, "other\n");
    rmSync(f.file);
    symlinkSync(old, f.file);
    assert.throws(f.guard);
  }));

test("real conflict seed retains sibling stash, exact MERGE_HEAD and three staged blob IDs", () =>
  fixture((args) => {
    const f = seedTwoStashes(args);
    const [, older] = f.stashes;
    f.g("stash", "pop", "stash@{0}");
    const conflict = seedDiscardConflict(f, f.snapshot(), older);
    assert.equal(conflict.snapshot.stash, older.sha);
    assert.equal(conflict.stages.split("\n").length, 3);
    assert.match(conflict.snapshot.bytes, /^<<<<<<< HEAD/m);
    f.guard();
  }));

test("native branch cleanup observes without index writes or polling Git during the real Discard", () => {
  const source = readFileSync(
    new URL("./e2e-native-branch.mjs", import.meta.url),
    "utf8",
  );
  assert.match(source, /const git = stashObservationGit\(fixtureGit\)/);
  assert.doesNotMatch(source, /git\("write-tree"\)/);
  assert.match(
    source,
    /assert\.equal\(git\("ls-files", "--stage"\), indexEntries\)/,
  );
  assert.match(
    source,
    /const settled =\s*phase === "after-confirm" && !ui\.openTitles\.includes\(discard\)/,
  );
  assert.match(
    source,
    /const disk =\s*phase === "before-confirm" \|\| settled/,
  );
  assert.match(
    source,
    /assert\.deepEqual\(\s*finalDiscard\?\.disk,\s*\{\s*status: "",\s*branch: "main",\s*head,\s*indexEntries,\s*bytes: cleanBytes,/,
  );
  assert.match(
    source,
    /expectState\("main", false\);\s*await waitCleanUi\("main"\)/,
  );
  assert.equal((source.match(/"Discard all",/g) ?? []).length, 1);
});
