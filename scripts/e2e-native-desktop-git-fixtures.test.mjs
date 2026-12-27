import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  desktopRightClick,
  validWindowsContextKeyProof,
} from "./e2e-native-desktop-git.mjs";
import {
  fileName,
  primaryGitFixture,
  seedDesktopConflict,
  seedDesktopHistory,
  seedDesktopTwoStashes,
} from "./e2e-native-desktop-git-fixtures.mjs";

function fixture(fn) {
  const root = mkdtempSync(
      path.join(realpathSync.native(os.tmpdir()), "ge-desktop-git-unit-"),
    ),
    repo = path.join(root, "home", "FixtureCheckout");
  const vars = {
    GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL:
      process.platform === "win32" ? path.join(root, "gitconfig") : "/dev/null",
  };
  const previous = Object.fromEntries(
    Object.keys(vars).map((k) => [k, process.env[k]]),
  );
  Object.assign(process.env, vars);
  try {
    mkdirSync(repo, { recursive: true });
    if (process.platform === "win32") writeFileSync(vars.GIT_CONFIG_GLOBAL, "");
    const g = (...args) => {
      const r = spawnSync("git", ["--no-optional-locks", "-C", repo, ...args], {
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trimEnd();
    };
    g("init", "-b", "main");
    g("config", "user.name", "Synthetic unit");
    g("config", "user.email", "fixture@example.invalid");
    g("config", "commit.gpgsign", "false");
    g("config", "core.autocrlf", "false");
    const file = path.join(repo, fileName);
    writeFileSync(file, "base\n");
    g("add", "--", fileName);
    g("commit", "-m", "fixture baseline");
    writeFileSync(file, "base\nchanged\n");
    g("add", "--", fileName);
    g("commit", "-m", "fixture main");
    fn({ root, repo, g, file });
  } finally {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(root, { recursive: true, force: true });
  }
}
test("real two-commit fixture: exact parent/branch/index and overlapping checkout refusal", () =>
  fixture((args) => {
    const f = primaryGitFixture(args),
      p = seedDesktopHistory(f);
    assert.equal(p.oldBytes, "base\n");
    assert.equal(f.g("rev-parse", p.branch), p.oldHead);
    writeFileSync(f.file, "protected dirty\n");
    const before = f.snapshot();
    const r = spawnSync(
      "git",
      ["--no-optional-locks", "-C", f.repo, "checkout", p.branch],
      { encoding: "utf8" },
    );
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /overwritten/);
    assert.deepEqual(f.snapshot(), before);
  }));
test("real two-stash setup refuses Apply/Pop, then latest Pop retains older SHA and conflict seed retains exact three stages", () =>
  fixture((args) => {
    const f = primaryGitFixture(args),
      s = seedDesktopTwoStashes(f);
    const [latest, sibling] = s.entries;
    for (const verb of ["apply", "pop"]) {
      const r = spawnSync(
        "git",
        ["--no-optional-locks", "-C", f.repo, "stash", verb, "stash@{0}"],
        { encoding: "utf8" },
      );
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /overwritten/);
      assert.deepEqual(f.snapshot(), s.before);
    }
    // Unit fixture only: CLI restoration/Pop here verifies synthetic preconditions,
    // and is deliberately NOT native GUI evidence.
    f.g("reset", "--hard", "HEAD");
    assert.deepEqual(f.snapshot(), s.clean);
    f.g("stash", "pop", "stash@{0}");
    const popped = f.snapshot();
    assert.equal(popped.bytes, latest.bytes);
    assert.equal(popped.stashes, sibling.sha);
    const conflict = seedDesktopConflict(f, popped, sibling);
    assert.equal(conflict.snapshot.stashes, sibling.sha);
    assert.equal(conflict.stages.split("\n").length, 3);
    assert.match(conflict.snapshot.bytes, /<<<<<<< HEAD/);
  }));
test("guard refuses remote, unexpected env override, symlink and foreign root", () =>
  fixture((args) => {
    assert.throws(() =>
      primaryGitFixture({ ...args, root: path.dirname(args.root) }),
    );
    const before = process.env.GIT_INDEX_FILE;
    try {
      process.env.GIT_INDEX_FILE = path.join(args.root, "foreign");
      assert.throws(() => primaryGitFixture(args));
    } finally {
      if (before === undefined) delete process.env.GIT_INDEX_FILE;
      else process.env.GIT_INDEX_FILE = before;
    }
    const f = primaryGitFixture(args);
    f.g("remote", "add", "origin", "file:///not-a-real-remote");
    assert.throws(f.guard);
    f.g("remote", "remove", "origin");
    if (process.platform !== "win32") {
      const other = path.join(args.root, "alias");
      writeFileSync(other, "x");
      rmSync(args.file);
      symlinkSync(other, args.file);
      assert.throws(f.guard);
    }
  }));
test("real WebDriver context gesture uses exact element origin and right mouse down/up only", () => {
  assert.deepEqual(desktopRightClick("fixture-element").actions[0].actions, [
    {
      type: "pointerMove",
      origin: { "element-6066-11e4-a52e-4f735466cecf": "fixture-element" },
      duration: 0,
      x: 0,
      y: 0,
    },
    { type: "pointerDown", button: 2 },
    { type: "pointerUp", button: 2 },
  ]);
  assert.throws(() => desktopRightClick(""));
  assert.throws(() => desktopRightClick({ x: 1, y: 2 }));
  assert.throws(() => desktopRightClick("x".repeat(1025)));
});

test("Windows native key proof requires trusted exact keydown and resulting exact context menu", () => {
  const selector = '[data-row="unstaged:e2e-file.txt"]';
  const event = {
      trusted: true,
      onExactRow: true,
      selector,
      type: "contextmenu",
      button: 0,
    },
    key = {
      trusted: true,
      onExactRow: true,
      selector,
      type: "keydown",
      key: "ContextMenu",
    };
  assert.equal(validWindowsContextKeyProof(event, [key], selector), true);
  assert.equal(
    validWindowsContextKeyProof({ ...event, button: 2 }, [key], selector),
    true,
  );
  // Shape observed in actual 15th hosted WebView2 native-key telemetry.
  const keyboardMenu = { ...event, button: -1 };
  const keyboardInputs = [
    { ...key, code: "" },
    { ...key, type: "keyup", code: "" },
    keyboardMenu,
  ];
  assert.equal(
    validWindowsContextKeyProof(keyboardMenu, keyboardInputs, selector),
    true,
  );
  assert.equal(validWindowsContextKeyProof(keyboardMenu, [], selector), false);
  assert.equal(
    validWindowsContextKeyProof(
      keyboardMenu,
      [{ ...key, trusted: false }],
      selector,
    ),
    false,
  );
  assert.equal(
    validWindowsContextKeyProof(
      { ...keyboardMenu, trusted: false },
      keyboardInputs,
      selector,
    ),
    false,
  );
  for (const bad of [
    { trusted: false },
    { onExactRow: false },
    { selector: "wrong" },
    { type: "pointerdown" },
    { button: 1 },
    { button: -2 },
  ])
    assert.equal(
      validWindowsContextKeyProof({ ...event, ...bad }, [key], selector),
      false,
    );
  for (const bad of [
    { trusted: false },
    { onExactRow: false },
    { selector: "wrong" },
    { type: "pointerdown" },
    { key: "Enter" },
  ])
    assert.equal(
      validWindowsContextKeyProof(event, [{ ...key, ...bad }], selector),
      false,
    );
  assert.equal(validWindowsContextKeyProof(event, [], selector), false);
});
test("Windows hosted native key helper only sends fixed VK_APPS to exact already-foreground fixture", () => {
  const source = readFileSync(
    new URL("./e2e-native-context-key-windows.ps1", import.meta.url),
    "utf8",
  );
  assert.match(source, /desktop-stash-complete/);
  assert.match(source, /Fixture process executable differs/);
  assert.match(
    source,
    /Get-Item -LiteralPath \$p -Force -ErrorAction Stop\)\.Attributes -band \[IO\.FileAttributes\]::ReparsePoint/,
  );
  assert.match(source, /GetForegroundWindow\(\)==hwnd/);
  assert.match(source, /if\(!ExactForeground\(hwnd,pid\)\)/);
  assert.match(
    source,
    /keybd_event\(0x5D,0,1,UIntPtr.Zero\);\s*keybd_event\(0x5D,0,3,UIntPtr.Zero\);/,
  );
  assert.doesNotMatch(
    source,
    /SetForegroundWindow|SetFocus|SendKeys|mouse_event/,
  );
});
