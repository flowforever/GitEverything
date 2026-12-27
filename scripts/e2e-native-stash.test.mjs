import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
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
