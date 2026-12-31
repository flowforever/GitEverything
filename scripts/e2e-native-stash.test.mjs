import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  statSync,
  utimesSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  nativeFixtureIndexTree,
  readLinuxNativeFixtureGit,
} from "./e2e-native-git-observer.mjs";
import { guardStashFixture } from "./e2e-native-stash.mjs";

test("actual fixture guard permits only clean or modified single tracked file", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-stash-fixture-"));
  const repo = path.join(root, "FixtureCheckout");
  mkdirSync(repo);
  const git = (...args) => {
    const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const guard = () => guardStashFixture({ repo, root, git });
  try {
    git("init", "-b", "main");
    git("config", "user.name", "Test fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.autocrlf", "false");
    const file = path.join(repo, "e2e-file.txt");
    writeFileSync(file, "base\n");
    git("add", "e2e-file.txt");
    git("commit", "-m", "fixture");
    guard();
    writeFileSync(file, "base\nchanged\n");
    guard();
    git("add", "e2e-file.txt");
    assert.throws(guard, /No writes outside/);
    git("reset", "--", "e2e-file.txt");
    const other = path.join(repo, "unexpected");
    writeFileSync(other, "untracked");
    assert.throws(guard, /No writes outside/);
    rmSync(other);
    git("remote", "add", "origin", "https://example.invalid/not-a-real-remote");
    assert.throws(guard);
    git("remote", "remove", "origin");
    git("switch", "-c", "wrong-branch");
    assert.throws(guard);
    git("switch", "main");
    guard();
    assert.throws(() =>
      guardStashFixture({ repo, root: path.dirname(root), git }),
    );
    // Symlink substitution must fail before any write. Windows runner symlink
    // permission is irrelevant to the guard unit test; hosted Linux runs it.
    if (process.platform !== "win32") {
      rmSync(file);
      const outside = path.join(root, "outside.txt");
      writeFileSync(outside, "never touch");
      symlinkSync(outside, file);
      assert.throws(guard);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Linux native observer reads actual locked index/status without acquiring or changing the real lock", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-native-observer-"));
  const repo = path.join(root, "FixtureCheckout");
  mkdirSync(repo);
  const git = (...args) => {
    const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const read = (...args) => readLinuxNativeFixtureGit(repo, args).trim();
  try {
    git("init", "-b", "main");
    git("config", "user.name", "Test fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.autocrlf", "false");
    const file = path.join(repo, "e2e-file.txt");
    writeFileSync(file, "base\n");
    git("add", "e2e-file.txt");
    git("commit", "-m", "fixture");
    const expected = git("write-tree");
    assert.equal(read("write-tree"), expected);
    const index = path.join(repo, ".git", "index"),
      lock = index + ".lock";
    // Force a stat-only mismatch. The read-only status must not refresh the
    // index even when unlocked; an ordinary Git status demonstrably does.
    const oldTime = new Date(Date.now() - 10000);
    utimesSync(file, oldTime, oldTime);
    const beforeRefresh = readFileSync(index);
    assert.equal(read("status", "--porcelain"), "");
    assert.deepEqual(readFileSync(index), beforeRefresh);
    const normal = spawnSync("git", ["-C", repo, "status", "--porcelain"], {
      encoding: "utf8",
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "1" },
    });
    assert.equal(normal.status, 0, normal.stderr);
    assert.equal(normal.stdout, "");
    assert.notDeepEqual(readFileSync(index), beforeRefresh);
    writeFileSync(file, "base\nchanged\n");
    const prior = readFileSync(index);
    const priorStat = statSync(index);
    writeFileSync(lock, "held by independent fixture writer", { flag: "wx" });
    const lockStat = statSync(lock);
    assert.equal(read("status", "--porcelain"), "M e2e-file.txt");
    assert.equal(read("write-tree"), expected);
    assert.deepEqual(readFileSync(index), prior);
    assert.equal(statSync(index).mtimeMs, priorStat.mtimeMs);
    assert.equal(statSync(index).ino, priorStat.ino);
    assert.equal(
      readFileSync(lock, "utf8"),
      "held by independent fixture writer",
    );
    assert.equal(statSync(lock).ino, lockStat.ino);
    // Only the test owns this lock and removes it after proving custody.
    rmSync(lock);
    git("add", "e2e-file.txt");
    const staged = git("write-tree");
    assert.notEqual(staged, expected);
    assert.equal(read("write-tree"), staged);
    writeFileSync(path.join(repo, "sync-remote.txt"), "remote fixture\n");
    writeFileSync(path.join(repo, "sync-local.txt"), "local fixture\n");
    git("add", "sync-remote.txt", "sync-local.txt");
    const syncTree = git("write-tree");
    assert.equal(
      readLinuxNativeFixtureGit(repo, ["write-tree"], true).trim(),
      syncTree,
    );
    assert.throws(
      () => read("write-tree"),
      /unexpected native fixture index entry/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Linux native index observer rejects wrong mode, stage, path, missing or duplicate entry", () => {
  const oid = "a".repeat(40),
    row = "100644 " + oid + " 0\te2e-file.txt\0";
  for (const input of [
    "",
    row.replace("100644", "100755"),
    row.replace(" 0\t", " 1\t"),
    row.replace("e2e-file", "foreign"),
    row + row,
    row.slice(0, -1),
  ])
    assert.throws(() => nativeFixtureIndexTree(input));
  assert.throws(() =>
    nativeFixtureIndexTree(row.replace("e2e-file", "sync-local"), true),
  );
});
