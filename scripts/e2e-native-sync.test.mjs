// Exercise fixture setup and scope guards on a real temporary Git repository.
// Does not count as native GUI coverage.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { seedLocalSyncFixture } from "./e2e-native-sync.mjs";

function inFixture(fn) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-sync-unit-"));
  const repo = path.join(root, "FixtureCheckout");
  const saved = { ...process.env };
  process.env.GIT_ALLOW_PROTOCOL = "file";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.GIT_CONFIG_GLOBAL =
    process.platform === "win32" ? "NUL" : "/dev/null";
  const g = (...args) => {
    const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trimEnd();
  };
  try {
    mkdirSync(repo);
    g("init", "-b", "main");
    g("config", "user.name", "Fixture");
    g("config", "user.email", "fixture@example.invalid");
    g("config", "commit.gpgsign", "false");
    g("config", "core.autocrlf", "false");
    writeFileSync(path.join(repo, "e2e-file.txt"), "base\n");
    g("add", "--", "e2e-file.txt");
    g("commit", "-m", "fixture baseline");
    fn({ root, repo, g });
  } finally {
    for (const key of [
      "GIT_ALLOW_PROTOCOL",
      "GIT_CONFIG_NOSYSTEM",
      "GIT_CONFIG_GLOBAL",
    ]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    rmSync(root, { recursive: true, force: true });
  }
}
test("real file-only fixture remote and publisher keep main HEAD and index unchanged before GUI Fetch", () =>
  inFixture(({ root, repo, g }) => {
    const head = g("rev-parse", "HEAD"),
      tree = g("write-tree");
    const f = seedLocalSyncFixture({ root, repo });
    assert.equal(f.mainHead, head);
    assert.match(f.url, /^file:/);
    const newHead = f.publishFixture("incoming fixture\n");
    assert.notEqual(newHead, head);
    assert.equal(f.b("rev-parse", "refs/heads/main"), newHead);
    assert.equal(g("rev-parse", "refs/remotes/origin/main"), head);
    assert.equal(g("rev-parse", "HEAD"), head);
    assert.equal(g("write-tree"), tree);
    assert.equal(
      readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
      "base\n",
    );
    assert.equal(g("status", "--porcelain"), "");
  }));
test("fixture refuses wrong checkout, non-file protocol, repeated setup or switched push target before writes", () =>
  inFixture(({ root, repo, g }) => {
    const other = path.join(root, "OtherCheckout");
    mkdirSync(other);
    assert.throws(() => seedLocalSyncFixture({ root, repo: other }));
    process.env.GIT_ALLOW_PROTOCOL = "https:file";
    assert.throws(() => seedLocalSyncFixture({ root, repo }), /file only/);
    process.env.GIT_ALLOW_PROTOCOL = "file";
    const f = seedLocalSyncFixture({ root, repo });
    assert.throws(() => seedLocalSyncFixture({ root, repo }), /must be new/);
    g(
      "remote",
      "set-url",
      "--push",
      "origin",
      "https://not-used.example.invalid/deny",
    );
    assert.throws(f.guard);
    assert.throws(() => f.publishFixture("never published"));
    assert.equal(f.b("rev-parse", "refs/heads/main"), f.mainHead);
  }));
