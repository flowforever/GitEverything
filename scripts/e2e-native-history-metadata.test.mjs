import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { seedNativeCloneFixture } from "./e2e-native-clone.mjs";
import {
  fixtureFile,
  fixtureGit,
  fixtureSnapshot,
} from "./e2e-native-git-gap-fixtures.mjs";
import { seedHistoryMetadata } from "./e2e-native-history-metadata.mjs";

test("real native history fixture has exact off-page commit, tag target, compare branch, blame and guarded original bytes", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "native-history-unit-")),
    repo = path.join(root, "FixtureCheckout");
  const setting = {
    GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
  };
  const old = Object.fromEntries(
    Object.keys(setting).map((k) => [k, process.env[k]]),
  );
  try {
    Object.assign(process.env, setting);
    mkdirSync(repo);
    fixtureGit(repo, "init", "-b", "main");
    fixtureGit(repo, "config", "user.name", "Synthetic");
    fixtureGit(repo, "config", "user.email", "fixture@example.invalid");
    fixtureGit(repo, "config", "commit.gpgsign", "false");
    writeFileSync(path.join(repo, "e2e-file.txt"), "original\n");
    fixtureGit(repo, "add", "--", "e2e-file.txt");
    fixtureGit(repo, "commit", "-m", "original");
    const protectedBefore = fixtureSnapshot(repo, "e2e-file.txt");
    const clone = seedNativeCloneFixture({ root, repo });
    fixtureGit(clone.parent, "clone", "--", clone.url, "FixtureCloneSource");
    clone.verifyClone();
    const f = seedHistoryMetadata({ root, repo });
    f.protect();
    assert.equal(
      f.g("log", "--format=%H", "-n", "200").split("\n").includes(f.deep),
      false,
    );
    assert.equal(f.g("rev-parse", "native-history-tag^{commit}"), f.deep);
    assert.match(
      f.g("blame", "--porcelain", f.deep, "--", fixtureFile),
      /NativeHistoricalLine/,
    );
    assert.doesNotMatch(
      f.g("blame", "--porcelain", f.deep, "--", fixtureFile),
      /NativeNewestLine/,
    );
    assert.equal(
      f.g("rev-list", "--left-right", "--count", "native-compare-base...main"),
      "0\t1",
    );
    assert.deepEqual(fixtureSnapshot(repo, "e2e-file.txt"), protectedBefore);
    writeFileSync(f.file, "unexpected\n");
    assert.throws(f.protect);
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(root, { recursive: true, force: true });
  }
});
