import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  nativeDiffPointer,
  seedNativeDiffFixture,
  snapshotDiffFixture,
} from "./e2e-native-diff.mjs";

function git(repo, ...args) {
  const result = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
      ),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_ALLOW_PROTOCOL: "file",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
function setup(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-native-diff-policy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const originalRepo = path.join(root, "FixtureCheckout");
  mkdirSync(originalRepo);
  git(originalRepo, "init", "-b", "main", "--template=");
  git(originalRepo, "config", "user.name", "test");
  git(originalRepo, "config", "user.email", "test@example.invalid");
  git(originalRepo, "config", "commit.gpgsign", "false");
  writeFileSync(path.join(originalRepo, "e2e-file.txt"), "base\n");
  git(originalRepo, "add", "--", "e2e-file.txt");
  git(originalRepo, "commit", "-m", "original test fixture");
  writeFileSync(path.join(originalRepo, "e2e-file.txt"), "base\nchanged\n");
  return { root, originalRepo };
}

test("native Diff seed produces independent exact two-hunk working comparison without changing original one-line stage/commit checkout", (t) => {
  const args = setup(t);
  const before = snapshotDiffFixture(args.originalRepo);
  const fixture = seedNativeDiffFixture(args);
  const { repo, baseline, invariant } = fixture;
  assert.notEqual(repo, args.originalRepo);
  assert.deepEqual(snapshotDiffFixture(args.originalRepo), before);
  assert.equal(baseline.status, " M a.txt\0 M b.txt\0");
  assert.equal(baseline.remote, "");
  const hunks = git(repo, "diff", "--unified=0", "--", "a.txt")
    .split("\n")
    .filter((l) => l.startsWith("@@ "));
  assert.match(hunks[0], /^@@ -4 \+4 @@/);
  assert.match(hunks[1], /^@@ -28 \+28 @@/);
  assert.equal(git(repo, "diff", "--cached", "--name-only"), "");
  invariant();
  assert.throws(() => seedNativeDiffFixture(args), /Refuse to overwrite/);
});
test("native Diff read-only invariant detects working bytes, index and HEAD mutations independently", (t) => {
  const args = setup(t);
  const fixture = seedNativeDiffFixture(args);
  const { repo, invariant } = fixture;
  const file = path.join(repo, "a.txt");
  const before = git(repo, "show", "HEAD:a.txt");
  writeFileSync(file, before);
  assert.throws(invariant, /Diff inspection cannot mutate/);
  git(repo, "checkout", "--", "a.txt");
  // Restore a known modified version, then stage it; HEAD remains unchanged.
  const current = git(repo, "show", "HEAD:a.txt")
    .replace("OLD_a_04_VALUE", "NEW_a_04_VALUE")
    .replace("OLD_a_28_VALUE", "NEW_a_28_VALUE");
  writeFileSync(file, current);
  invariant();
  git(repo, "add", "--", "a.txt");
  assert.throws(invariant, /Diff inspection cannot mutate/);
  git(repo, "commit", "-m", "negative control");
  assert.throws(invariant, /Diff inspection cannot mutate/);
});
test("native Diff seed refuses a checkout identity outside the selected synthetic FixtureCheckout", (t) => {
  const { root, originalRepo } = setup(t);
  const outside = path.join(root, "alternate");
  mkdirSync(outside);
  assert.throws(() => seedNativeDiffFixture({ root, originalRepo: outside }));
  assert.equal(snapshotDiffFixture(originalRepo).status, " M e2e-file.txt\0");
});
test("native pointer payload is a genuine WebDriver viewport move and one button press/release; rejects invalid or negative coordinates", () => {
  const payload = nativeDiffPointer(105, 220);
  assert.deepEqual(payload.actions[0].actions, [
    { type: "pointerMove", duration: 0, origin: "viewport", x: 105, y: 220 },
    { type: "pointerDown", button: 0 },
    { type: "pointerUp", button: 0 },
  ]);
  for (const point of [
    [-1, 0],
    [0, -1],
    [1.1, 2],
    [NaN, 3],
  ])
    assert.throws(() => nativeDiffPointer(...point));
});
