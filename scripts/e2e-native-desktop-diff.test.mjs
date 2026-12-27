import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  assertDesktopDiffIsolation,
  assertDesktopDiffTrusted,
  desktopDiffKeys,
  desktopDiffPointer,
  desktopDiffSnapshot,
  loadDesktopDiffInvariant,
  seedDesktopDiffFixture,
} from "./e2e-native-desktop-diff.mjs";

function git(repo, ...args) {
  const r = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
      ),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
      GIT_ALLOW_PROTOCOL: "file",
    },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
function fixture(t) {
  const temp = mkdtempSync(path.join(os.tmpdir(), "ge-desktop-diff-policy-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, "ge-native-mac.test"),
    repo = path.join(root, "home", "FixtureCheckout");
  mkdirSync(repo, { recursive: true });
  mkdirSync(path.join(root, "profile"));
  writeFileSync(
    path.join(root, "gitdesktop"),
    "fake path identity only; no native claim",
  );
  git(repo, "init", "-b", "main", "--template=");
  git(repo, "config", "user.name", "test");
  git(repo, "config", "user.email", "test@example.invalid");
  git(repo, "config", "commit.gpgsign", "false");
  git(repo, "config", "core.autocrlf", "false");
  writeFileSync(path.join(repo, "e2e-file.txt"), "base\n");
  git(repo, "add", "--", "e2e-file.txt");
  git(repo, "commit", "-m", "original synthetic baseline");
  writeFileSync(path.join(repo, "e2e-file.txt"), "base\nchanged\n");
  const env = {
    GITHUB_ACTIONS: "true",
    RUNNER_OS: "macOS",
    RUNNER_TEMP: temp,
    GE_NATIVE_DIR: root,
    GE_NATIVE_REPO: repo,
    GE_NATIVE_PROFILE: path.join(root, "profile"),
    GE_NATIVE_BIN: path.join(root, "gitdesktop"),
    TAURI_WEBDRIVER_PORT: "4444",
    GIT_ALLOW_PROTOCOL: "file",
  };
  const ctx = assertDesktopDiffIsolation({
    env,
    platform: "darwin",
    originalRepo: repo,
  });
  return { ctx, env };
}
test("desktop Diff guard binds hosted platform, exact runner root, profile, repo and driver port", (t) => {
  const { env, ctx } = fixture(t);
  const check = (
    overrides = {},
    platform = "darwin",
    originalRepo = ctx.repo,
  ) =>
    assertDesktopDiffIsolation({
      env: { ...env, ...overrides },
      platform,
      originalRepo,
    });
  assert.equal(
    check().fixtureRepo,
    path.join(ctx.root, "desktop-diff", "home", "FixtureCheckout"),
  );
  for (const overrides of [
    { GITHUB_ACTIONS: "false" },
    { RUNNER_OS: "Windows" },
    { GIT_ALLOW_PROTOCOL: "https" },
    { TAURI_WEBDRIVER_PORT: "9999" },
    { GE_NATIVE_BIN: env.GE_NATIVE_PROFILE },
    { GE_NATIVE_PROFILE: env.GE_NATIVE_REPO },
    { GE_NATIVE_REPO: env.GE_NATIVE_PROFILE },
  ]) {
    assert.throws(() => check(overrides));
  }
  assert.throws(() => check({}, "linux"));
  assert.throws(() => check({}, "darwin", env.GE_NATIVE_PROFILE));
});
test("second fixture has exact two hunks and does not touch original; independent persisted manifest reload catches changes", (t) => {
  const { ctx } = fixture(t);
  const before = git(ctx.repo, "diff", "--binary");
  const recent = seedDesktopDiffFixture(ctx);
  assert.equal(recent.path, ctx.fixtureRepo);
  assert.notEqual(ctx.fixtureRepo, ctx.repo);
  assert.equal(git(ctx.repo, "diff", "--binary"), before);
  const { guard, baseline } = loadDesktopDiffInvariant(ctx);
  assert.equal(baseline.status, " M a.txt\0 M b.txt\0");
  assert.equal(baseline.remote, "");
  assert.match(
    git(ctx.fixtureRepo, "diff", "--unified=0", "--", "a.txt"),
    /@@ -4 \+4 @@[\s\S]*@@ -28 \+28 @@/,
  );
  guard();
  assert.throws(() => seedDesktopDiffFixture(ctx), /refuse overwrite/);
  writeFileSync(path.join(ctx.repo, "e2e-file.txt"), "wrong primary fixture\n");
  assert.throws(guard, /prior stage\/commit fixture/);
  writeFileSync(path.join(ctx.repo, "e2e-file.txt"), "base\nchanged\n");
  guard();
  git(ctx.fixtureRepo, "add", "--", "a.txt");
  assert.throws(guard, /must not change fixture Git/);
  assert.throws(() => loadDesktopDiffInvariant(ctx));
  assert.notEqual(
    desktopDiffSnapshot(ctx.fixtureRepo, ctx.config).indexEntries,
    baseline.indexEntries,
  );
});
test("W3C action payloads use balanced key, modifier and native viewport pointer actions", () => {
  assert.deepEqual(desktopDiffKeys("ArrowRight", true).actions[0].actions, [
    { type: "keyDown", value: "\uE008" },
    { type: "keyDown", value: "\uE014" },
    { type: "keyUp", value: "\uE014" },
    { type: "keyUp", value: "\uE008" },
  ]);
  assert.deepEqual(desktopDiffKeys(" ").actions[0].actions, [
    { type: "keyDown", value: "\uE00D" },
    { type: "keyUp", value: "\uE00D" },
  ]);
  assert.deepEqual(desktopDiffPointer(21, 34).actions[0].actions, [
    { type: "pointerMove", origin: "viewport", duration: 0, x: 21, y: 34 },
    { type: "pointerDown", button: 0 },
    { type: "pointerUp", button: 0 },
  ]);
  assert.throws(() => desktopDiffKeys("Delete"));
  assert.throws(() => desktopDiffKeys("ArrowRight", "yes"));
  assert.throws(() => desktopDiffPointer(-1, 34));
  assert.throws(() => desktopDiffPointer(1.5, 34));
});
const k = (type, key, target, shift = false) => ({
  type,
  key,
  target,
  shift,
  trusted: true,
  alt: false,
  ctrl: false,
  meta: false,
});
test("actual receipt policy fails closed for synthetic, missing, duplicate or misdirected keyboard actions", () => {
  const opts = {
    key: "ArrowDown",
    target: "row:unstaged:a.txt",
    afterTarget: "row:unstaged:b.txt",
  };
  const list = [
    k("keydown", "ArrowDown", opts.target),
    k("keyup", "ArrowDown", opts.afterTarget),
  ];
  assertDesktopDiffTrusted(list, opts);
  for (const bad of [
    [{ ...list[0], trusted: false }, list[1]],
    [list[0]],
    [...list, list[1]],
    [list[1], list[0]],
    [{ ...list[0], target: "wrong" }, list[1]],
    [list[0], { ...list[1], target: "other" }],
    [{ ...list[0], shift: true }, list[1]],
    [{ ...list[0], ctrl: true }, list[1]],
    [...list, k("keydown", "x", opts.target)],
  ])
    assert.throws(() => assertDesktopDiffTrusted(bad, opts));
  const shifted = [
    k("keydown", "Shift", "diff:a.txt:host", true),
    k("keydown", "ArrowRight", "diff:a.txt:host", true),
    k("keyup", "ArrowRight", "diff:a.txt:host", true),
    k("keyup", "Shift", "diff:a.txt:host"),
  ];
  assertDesktopDiffTrusted(shifted, {
    key: "ArrowRight",
    shift: true,
    target: "diff:a.txt:host",
  });
  assert.throws(() =>
    assertDesktopDiffTrusted(shifted.slice(1), {
      key: "ArrowRight",
      shift: true,
      target: "diff:a.txt:host",
    }),
  );
});
test("native pointer receipt requires trusted exact hit target, button and coordinate; no fake or partial receipt", () => {
  const opts = { point: { x: 10, y: 20 }, target: "diff:a.txt:old" };
  const down = {
    type: "mousedown",
    button: 0,
    x: 10,
    y: 20,
    target: opts.target,
    trusted: true,
  };
  const up = { ...down, type: "mouseup" };
  assertDesktopDiffTrusted([down, up], opts);
  for (const bad of [
    [],
    [down],
    [{ ...down, trusted: false }, up],
    [{ ...down, target: "wrong" }, up],
    [down, { ...up, button: 1 }],
    [down, { ...up, x: 100 }],
    [down, up, up],
  ])
    assert.throws(() => assertDesktopDiffTrusted(bad, opts));
});
