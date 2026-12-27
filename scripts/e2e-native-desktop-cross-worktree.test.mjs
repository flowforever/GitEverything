import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { replaceDesktopWorktreeField } from "./e2e-native-desktop-cross-worktree.mjs";
import {
  DESKTOP_CROSS_BRANCH,
  prepareDesktopCrossWorktree,
  secondRepo,
  seedDesktopSecondRepo,
} from "./e2e-native-desktop-cross-worktree-fixtures.mjs";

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
test("real independent Git roots with same basename and branch; exact linked metadata and primary invariant", () =>
  fixture((args) => {
    const f = prepareDesktopCrossWorktree(args);
    assert.notEqual(f.cases[0].baseline.head, f.cases[1].baseline.head);
    assert.equal(
      path.basename(f.cases[0].repo),
      path.basename(f.cases[1].repo),
    );
    const proofs = [];
    for (const c of f.cases) {
      f.guard(); // Unit fixture verification ONLY, no native evidence.
      g(
        c.repo,
        "worktree",
        "add",
        "-b",
        DESKTOP_CROSS_BRANCH,
        c.linked,
        "main",
      );
      proofs.push(f.acceptCreated(c));
      f.guard();
    }
    assert.notEqual(proofs[0].gitDir, proofs[1].gitDir);
    assert.notEqual(proofs[0].head, proofs[1].head);
  }));
test("rejects pre-existing destination, changed primary and unexpected remote", () =>
  fixture((args) => {
    const f = prepareDesktopCrossWorktree(args);
    const c = f.cases[0];
    mkdirSync(c.linked);
    assert.throws(f.guard);
    rmSync(c.linked, { recursive: true });
    g(c.repo, "remote", "add", "origin", "file:///not-a-real-repo");
    assert.throws(f.guard);
    g(c.repo, "remote", "remove", "origin");
    writeFileSync(path.join(c.repo, "e2e-file.txt"), "tampered\n");
    assert.throws(f.guard);
    assert.throws(
      () => seedDesktopSecondRepo(args.root),
      /Unexpected existing/,
    );
  }));
test("rejects a same-name branch created under the wrong owner", () =>
  fixture((args) => {
    const f = prepareDesktopCrossWorktree(args),
      [a, b] = f.cases;
    g(b.repo, "worktree", "add", "-b", DESKTOP_CROSS_BRANCH, a.linked, "main");
    assert.throws(() => f.acceptCreated(a));
  }));
test("desktop field uses exact committed native selection, no clear or DOM mutation; lost focus blocks deletion", async () => {
  for (const platform of ["win32", "darwin"]) {
    let s = {
      count: 1,
      firstMatch: true,
      focused: true,
      value: "old",
      start: 3,
      end: 3,
    };
    const calls = [];
    const api = async (method, endpoint, payload) => {
      calls.push(payload.text);
      if (payload.text.includes("a\uE000")) {
        s = { ...s, start: 0, end: 3 };
        if (payload.text.endsWith("\uE003"))
          s = { ...s, value: "", start: 0, end: 0 };
      } else
        s = {
          ...s,
          value: payload.text,
          start: payload.text.length,
          end: payload.text.length,
        };
    };
    const args = {
      selector: "#wt-path",
      value: "new",
      platform,
      api,
      dom: async () => s,
      until: async (fn) => {
        const v = await fn();
        assert.ok(v);
        return v;
      },
      click: async () => "id",
      guard: () => {},
      active: async () => true,
      windowsBackspace: () => {
        calls.push("native-backspace");
        s = { ...s, value: "", start: 0, end: 0 };
      },
    };
    await replaceDesktopWorktreeField(args);
    assert.equal(s.value, "new");
    assert.deepEqual(
      calls,
      platform === "win32"
        ? ["\uE009a\uE000", "native-backspace", "new"]
        : ["\uE03Da\uE000", "\uE03Da\uE000\uE003", "new"],
    );
    s = { ...s, focused: false, value: "old" };
    await assert.rejects(replaceDesktopWorktreeField(args));
  }
});
