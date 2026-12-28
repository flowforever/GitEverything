// These are source/fixture contracts only: CLI seeds a disposable local clone
// for verifier tests; never count these as native GUI evidence.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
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
import {
  assertNativeCloneIsolation,
  replaceNativeCloneInput,
  seedNativeCloneFixture,
} from "./e2e-native-clone.mjs";

function fixture(fn) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-native-clone-unit-"));
  const repo = path.join(root, "FixtureCheckout");
  const previous = Object.fromEntries(
    ["GIT_ALLOW_PROTOCOL", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM"].map(
      (k) => [k, process.env[k]],
    ),
  );
  process.env.GIT_ALLOW_PROTOCOL = "file";
  process.env.GIT_CONFIG_GLOBAL =
    process.platform === "win32" ? "NUL" : "/dev/null";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  const git = (dir, ...args) =>
    spawnSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      timeout: 10000,
    });
  const g = (...args) => {
    const r = git(repo, ...args);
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
    writeFileSync(path.join(repo, "e2e-file.txt"), "original native fixture\n");
    g("add", "--", "e2e-file.txt");
    g("commit", "-m", "original checkout");
    // Guard must preserve local modifications and staged state too.
    writeFileSync(path.join(repo, "e2e-file.txt"), "user-like dirty fixture\n");
    g("add", "--", "e2e-file.txt");
    writeFileSync(
      path.join(repo, "e2e-file.txt"),
      "user-like unstaged fixture\n",
    );
    fn({ root, repo, g, git });
  } finally {
    for (const [k, v] of Object.entries(previous)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(root, { recursive: true, force: true });
  }
}

test("file-only source with same branch distinct HEAD verifies clean clone index and leaves original dirty bytes intact", () =>
  fixture(({ root, repo, g, git }) => {
    const before = {
      head: g("rev-parse", "HEAD"),
      index: g("write-tree"),
      status: g("status", "--porcelain"),
      file: readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
    };
    const f = seedNativeCloneFixture({ root, repo });
    assert.match(f.url, /^file:/);
    assert.notEqual(f.head, before.head);
    assert.ok(!existsSync(f.target));
    const failure = git(
      f.rejectedParent,
      "clone",
      "--",
      f.url,
      "FixtureCloneSource",
    );
    assert.notEqual(failure.status, 0);
    assert.match(failure.stderr, /already exists|not an empty directory/i);
    f.guard();
    const cloned = git(f.parent, "clone", "--", f.url, "FixtureCloneSource");
    assert.equal(cloned.status, 0, cloned.stderr);
    const verified = f.verifyClone();
    assert.equal(verified.branch, "main");
    assert.equal(verified.originalHead, before.head);
    assert.equal(verified.sourceHead, f.head);
    assert.equal(verified.tree, f.tree);
    assert.deepEqual(
      {
        head: g("rev-parse", "HEAD"),
        index: g("write-tree"),
        status: g("status", "--porcelain"),
        file: readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
      },
      before,
    );
    writeFileSync(path.join(f.target, "native-clone-proof.txt"), "wrong\n");
    assert.throws(f.verifyClone);
  }));

test("fixture refuses wrong checkout, protocol, stale destinations, modified original and changed source", () =>
  fixture(({ root, repo, g, git }) => {
    assert.throws(() => seedNativeCloneFixture({ root, repo: root }));
    process.env.GIT_ALLOW_PROTOCOL = "file:https";
    assert.throws(() => seedNativeCloneFixture({ root, repo }), /file-only/);
    process.env.GIT_ALLOW_PROTOCOL = "file";
    const f = seedNativeCloneFixture({ root, repo });
    assert.throws(() => seedNativeCloneFixture({ root, repo }), /must be new/);
    const changed = git(
      f.publisher,
      "remote",
      "set-url",
      "--push",
      "origin",
      "https://invalid.example.test/deny",
    );
    assert.equal(changed.status, 0, changed.stderr);
    assert.throws(f.guard);
    assert.equal(
      git(f.publisher, "remote", "set-url", "--push", "origin", f.url).status,
      0,
    );
    f.guard();
    writeFileSync(path.join(repo, "e2e-file.txt"), "new unexpected content\n");
    assert.throws(f.guard, /Original checkout/);
  }));

test("preexisting or redirected fixture destinations fail closed before any clone setup", () =>
  fixture(({ root, repo }) => {
    mkdirSync(path.join(root, "FixtureCloneParent"));
    assert.throws(() => seedNativeCloneFixture({ root, repo }), /must be new/);
    assert.ok(!existsSync(path.join(root, "FixtureCloneSource.git")));
    if (process.platform !== "win32") {
      rmSync(path.join(root, "FixtureCloneParent"), { recursive: true });
      symlinkSync(
        path.join(root, "missing"),
        path.join(root, "FixtureCloneParent"),
      );
      assert.throws(
        () => seedNativeCloneFixture({ root, repo }),
        /must be new/,
      );
      assert.ok(!existsSync(path.join(root, "FixtureCloneSource.git")));
    }
  }));

test("native app must be launched with isolated unauthenticated gh config and file protocol", () =>
  fixture(({ root }) => {
    const gh = path.join(root, "gh-config");
    mkdirSync(gh);
    const env = {
      GITHUB_ACTIONS: "true",
      GIT_ALLOW_PROTOCOL: "file",
      GE_NATIVE_DIR: root,
      GH_CONFIG_DIR: gh,
    };
    assert.ok(assertNativeCloneIsolation(env));
    for (const bad of [
      { ...env, GH_TOKEN: "synthetic refusal only" },
      { ...env, GH_CONFIG_DIR: root },
      { ...env, GIT_ALLOW_PROTOCOL: "file:https" },
      { ...env, GH_HOST: "example.invalid" },
    ])
      assert.throws(() => assertNativeCloneIsolation(bad));
    writeFileSync(path.join(gh, "hosts.yml"), "synthetic account marker only");
    assert.throws(() => assertNativeCloneIsolation(env), /must be new/);
  }));

const state = (value, start = value.length, end = start) => ({
  count: 1,
  firstMatch: true,
  focused: true,
  value,
  start,
  end,
});
function inputTest(snapshots, platform = "win32") {
  let index = 0;
  const events = [];
  const run = () =>
    replaceNativeCloneInput({
      platform,
      selector: "input[placeholder='fixture']",
      value: "new exact value",
      dom: async () => snapshots[index++] ?? snapshots.at(-1),
      click: async () => {
        events.push("click");
        return "fixture-input";
      },
      guard: () => events.push("guard"),
      api: async (method, endpoint, payload) => {
        assert.equal(method, "POST");
        assert.equal(endpoint, "/element/fixture-input/value");
        events.push(payload.text);
      },
      windowsBackspace: () => events.push("native-windows-backspace"),
      keyboard: (key) => events.push("native-" + key),
      until: async (fn) => {
        for (let i = 0; i < 7; i++) {
          const v = await fn();
          if (v) return v;
        }
        throw Error("native input timeout");
      },
    });
  return { run, events };
}
test("Windows input replacement holds exact selected range and uses guarded native deletion, not a second W3C Backspace", async () => {
  const field = "old value";
  const f = inputTest([
    state(field),
    state(field, 0, field.length),
    state(field, 0, field.length),
    state(""),
    state("new exact value"),
  ]);
  await f.run();
  assert.ok(f.events.includes("\uE009a\uE000"));
  assert.equal(
    f.events.filter((v) => v === "native-windows-backspace").length,
    1,
  );
  assert.ok(!f.events.includes("\uE003"));
  assert.ok(f.events.includes("new exact value"));
});
test("lost selection or partial native delete refuses typing any new path", async () => {
  const field = "old value";
  const selected = state(field, 0, field.length);
  const bad = inputTest([state(field), selected, state(field)]);
  await assert.rejects(bad.run(), /Lost exact native selection/);
  assert.ok(!bad.events.includes("native-windows-backspace"));
  assert.ok(!bad.events.includes("new exact value"));
  const partial = inputTest([
    state(field),
    selected,
    selected,
    state(field.slice(0, -1)),
  ]);
  await assert.rejects(partial.run(), /native input timeout/);
  assert.equal(
    partial.events.filter((v) => v === "native-windows-backspace").length,
    1,
  );
  assert.ok(!partial.events.includes("new exact value"));
});

test("Mac clone input verifies selection then exact hosted single Meta+A+Backspace chord before typing", async () => {
  const field="old exact value";
  const selected=state(field,0,field.length);
  const f=inputTest([state(field),selected,selected,state(""),state("new exact value")],"darwin");
  await f.run();
  assert.equal(f.events.filter(x=>x==="\uE03Da\uE000").length,1);
  assert.equal(f.events.filter(x=>x==="\uE03Da\uE000\uE003").length,1);
  assert.ok(!f.events.includes("\uE003"));
  assert.ok(f.events.includes("new exact value"));
  const bad=inputTest([state(field),selected,state(field)],"darwin");
  await assert.rejects(bad.run(),/Lost exact native selection/);
  assert.ok(!bad.events.includes("\uE03Da\uE000\uE003"));
  assert.ok(!bad.events.includes("new exact value"));
});
