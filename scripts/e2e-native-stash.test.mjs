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
import { guardStashFixture, stashObservationGit } from "./e2e-native-stash.mjs";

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

test("stash observer reports exact real Git state without optional index writes", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-stash-observer-"));
  const repo = path.join(root, "FixtureCheckout");
  mkdirSync(repo);
  const trace = path.join(root, "read-only-trace.json");
  const git = (...args) => {
    const r = spawnSync("git", ["-C", repo, ...args], {
      encoding: "utf8",
      env: { ...process.env, GIT_TRACE2_EVENT: trace },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  try {
    git("init", "-b", "main");
    git("config", "user.name", "Synthetic");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.autocrlf", "false");
    const tracked = path.join(repo, "e2e-file.txt");
    writeFileSync(tracked, "base\n");
    git("add", "e2e-file.txt");
    git("commit", "-m", "fixture");
    const index = path.join(repo, ".git", "index");
    const bytes = readFileSync(index);
    writeFileSync(tracked, "changed\n");
    writeFileSync(trace, "");
    const observed = stashObservationGit(git);
    assert.equal(observed("status", "--porcelain"), "M e2e-file.txt");
    assert.equal(
      observed("ls-files", "--stage"),
      git("--no-optional-locks", "ls-files", "--stage"),
    );
    assert.deepEqual(readFileSync(index), bytes);
    const events = readFileSync(trace, "utf8")
      .split("\n")
      .filter(Boolean)
      .map(JSON.parse);
    assert.ok(
      events.some(
        (e) =>
          e.event === "start" &&
          e.argv.includes("--no-optional-locks") &&
          e.argv.includes("status"),
      ),
    );
    assert.ok(
      !events.some(
        (e) =>
          e.label === "do_write_index" || e.msg?.endsWith("/.git/index.lock"),
      ),
      "Observation must not write the index cache",
    );
    // Even if another process already holds a legitimate lock, observation
    // neither deletes it nor takes a second lock. Product failures must remain
    // observable; this simulates only the read-only inspector.
    const lock = path.join(repo, ".git", "index.lock");
    writeFileSync(lock, "synthetic other writer", { flag: "wx" });
    assert.equal(observed("status", "--porcelain"), "M e2e-file.txt");
    assert.equal(readFileSync(lock, "utf8"), "synthetic other writer");
    assert.deepEqual(readFileSync(index), bytes);
    assert.equal(readFileSync(tracked, "utf8"), "changed\n");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
