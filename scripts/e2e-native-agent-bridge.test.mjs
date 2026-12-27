import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
  channelResult,
  prepareAgentFixture,
  processDead,
  processDeadFromStat,
  reviewArgs,
  sessionArgs,
  testNativeAgentBridge,
  validateAgentFixtureRoot,
} from "./e2e-native-agent-bridge.mjs";

function sandbox() {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-native-e2e."));
  const home = path.join(root, "home");
  mkdirSync(home, { mode: 0o700 });
  return { root, home };
}
function run(fixture, argv, input, cwd = fixture.worktree) {
  return spawnSync(fixture.binary, argv, {
    cwd,
    env: fixture.env,
    input,
    encoding: "utf8",
    timeout: 5000,
  });
}
const reviewArgv = (f) => [
  "--cd",
  f.worktree,
  "--ask-for-approval",
  "never",
  "--sandbox",
  "read-only",
  "-m",
  "fixture-model",
  "exec",
  "--json",
  "-",
];
const sessionArgv = (resume = false) => [
  "exec",
  "-s",
  "read-only",
  ...(resume ? ["resume", "00000000-0000-4000-8000-000000000042"] : []),
  "--skip-git-repo-check",
  "--json",
  "-m",
  "fixture-model",
  "-",
];
const system = "Synthetic E2E system. Read only.";
const events = (text) =>
  text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
const wait = async (fn) => {
  for (let i = 0; i < 100; i++) {
    const value = fn();
    if (value) return value;
    await delay(50);
  }
  throw new Error("fixture process startup/exit timed out");
};

test("local real synthetic CLI process emits ordered success, duplicate terminal and stderr-only failure; exact checkout unchanged", {
  skip: process.platform !== "linux",
}, () => {
  const { root, home } = sandbox();
  let f;
  try {
    f = prepareAgentFixture(root, home);
    const success = run(f, reviewArgv(f), system + "\n\nreview-ok");
    assert.equal(success.status, 0, success.stderr);
    const rows = events(success.stdout);
    assert.deepEqual(
      rows.map((x) => x.type),
      [
        "thread.started",
        "item.started",
        "item.completed",
        "turn.completed",
        "item.completed",
        "turn.completed",
      ],
    );
    assert.equal(rows[2].item.text, "Synthetic result review-ok");
    assert.equal(rows[4].item.text, "Synthetic late terminal");
    const start = f.journalEntry("review-ok", "started");
    assert.equal(start.cwd, f.worktree);
    assert.deepEqual(start.argv, reviewArgv(f));
    assert.equal(start.stdin, system + "\n\nreview-ok");
    assert.equal(processDead(start.pid), true);
    const failure = run(f, reviewArgv(f), system + "\n\nreview-error");
    assert.equal(failure.status, 7);
    assert.equal(failure.stdout, "");
    assert.equal(
      failure.stderr.trim(),
      "Synthetic CLI nonzero stderr without terminal",
    );
    f.assertUnchanged();
  } finally {
    f?.cleanup();
    rmSync(root, { recursive: true });
  }
});

test("local synthetic session first turn and exact native-ID resume validate read-only argv and distinct stdin; reject last-session and wrong context", {
  skip: process.platform !== "linux",
}, () => {
  const { root, home } = sandbox();
  let f;
  try {
    f = prepareAgentFixture(root, home);
    for (const [mode, resume] of [
      ["session-start", false],
      ["session-resume", true],
    ]) {
      const input = resume ? mode : system + "\n\n" + mode;
      const r = run(f, sessionArgv(resume), input);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(
        events(r.stdout)[0].thread_id,
        "00000000-0000-4000-8000-000000000042",
      );
      assert.deepEqual(
        f.journalEntry(mode, "started").argv,
        sessionArgv(resume),
      );
      assert.equal(f.journalEntry(mode, "started").stdin, input);
    }
    const bad = sessionArgv(true).map((v) =>
      v === "00000000-0000-4000-8000-000000000042" ? "--last" : v,
    );
    assert.equal(run(f, bad, "session-hang").status, 76);
    assert.equal(
      run(f, reviewArgv(f), system + "\n\nreview-hang", f.repo).status,
      76,
    );
    assert.equal(run(f, ["--version"], "").status, 76);
    assert.equal(f.journalEntry("review-hang", "started"), null);
    assert.equal(f.journalEntry("session-hang", "started"), null);
    f.assertUnchanged();
  } finally {
    f?.cleanup();
    rmSync(root, { recursive: true });
  }
});

test("local synthetic hanging review and session really start a group child with no terminal before controlled cancellation", {
  skip: process.platform !== "linux",
}, async () => {
  const { root, home } = sandbox();
  let f;
  try {
    f = prepareAgentFixture(root, home);
    for (const [mode, argv, input] of [
      ["review-hang", reviewArgv(f), system + "\n\nreview-hang"],
      ["session-hang", sessionArgv(true), "session-hang"],
    ]) {
      const child = spawn(f.binary, argv, {
        cwd: f.worktree,
        env: f.env,
        detached: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      const exited = once(child, "exit");
      let output = "",
        err = "";
      child.stdout.on("data", (c) => {
        output += c;
      });
      child.stderr.on("data", (c) => {
        err += c;
      });
      child.stdin.end(input);
      try {
        const ready = await wait(() => f.journalEntry(mode, "ready"));
        const leader = f.journalEntry(mode, "started");
        const grandchild = f.journalEntry(mode, "child");
        assert.equal(child.pid, ready.pid);
        assert.equal(child.pid, leader.pgid);
        assert.equal(grandchild.pid, ready.childPid);
        assert.equal(grandchild.pgid, child.pid);
        assert.equal(processDead(grandchild.pid), false);
        await wait(() => output.includes("item.started"));
        assert.ok(!output.includes("turn.completed"));
        // This local kill proves fixture behavior and teardown only; the
        // hosted case must independently observe actual Tauri cancellation.
        process.kill(-child.pid, "SIGKILL");
        assert.deepEqual(await exited, [null, "SIGKILL"], err);
        await wait(() => processDead(grandchild.pid));
        assert.ok(!output.includes("turn.completed"));
      } finally {
        if (child.exitCode === null && child.signalCode === null) {
          process.kill(-child.pid, "SIGKILL");
          await exited;
        }
      }
    }
    f.assertUnchanged();
  } finally {
    f?.cleanup();
    rmSync(root, { recursive: true });
  }
});

test("raw channel validator rejects missing/duplicate/no-end/error and retains out-of-order indexed arrival", () => {
  const e = { kind: "tool", tool: "read", target: "synthetic" };
  const done = {
    kind: "done",
    text: "Synthetic",
    isError: false,
    costUsd: null,
  };
  const r = {
    settled: true,
    error: null,
    returned: done,
    endIndex: 2,
    raw: [
      { index: 1, message: done },
      { index: 0, message: e },
    ],
  };
  assert.deepEqual(channelResult(r), {
    events: [e, done],
    returned: done,
    arrivalIndexes: [1, 0],
  });
  for (const bad of [
    { ...r, settled: false },
    { ...r, error: "denied" },
    { ...r, endIndex: null },
    { ...r, raw: r.raw.slice(1) },
    { ...r, raw: [...r.raw, r.raw[0]] },
    {
      ...r,
      raw: [
        { index: 2, message: e },
        { index: 1, message: done },
      ],
    },
  ])
    assert.throws(() => channelResult(bad));
});

test("fixture guard refuses nonmatching root/home, symlink and repeat creation; native command refuses non-hosted", {
  skip: process.platform !== "linux",
}, async () => {
  const { root, home } = sandbox();
  const other = sandbox();
  let f;
  const saved = process.env.GITHUB_ACTIONS;
  try {
    assert.throws(() => validateAgentFixtureRoot(other.root, home));
    const symlink = path.join(root, "ge-native-e2e.alias");
    symlinkSync(other.root, symlink);
    assert.throws(() => validateAgentFixtureRoot(symlink, other.home));
    assert.throws(() => validateAgentFixtureRoot(os.tmpdir(), home));
    f = prepareAgentFixture(root, home);
    assert.throws(() => prepareAgentFixture(root, home));
    const rv = reviewArgs(f, "review-ok", "test-id");
    assert.equal(rv.binPath, f.binary);
    assert.equal(rv.repoPath, f.worktree);
    const ss = sessionArgs(
      f,
      "session-hang",
      "test-id",
      "00000000-0000-4000-8000-000000000042",
    );
    assert.equal(ss.readOnly, true);
    assert.equal(ss.resume, true);
    assert.equal(ss.liveSteering, false);
    assert.equal(ss.worktreePath, f.worktree);
    process.env.GITHUB_ACTIONS = "false";
    await assert.rejects(() => testNativeAgentBridge({}), /Expected values/);
  } finally {
    if (saved === undefined) delete process.env.GITHUB_ACTIONS;
    else process.env.GITHUB_ACTIONS = saved;
    f?.cleanup();
    rmSync(root, { recursive: true });
    rmSync(other.root, { recursive: true });
  }
});

test("transient proc read ESRCH must re-observe exact PID; only absence or zombie proves death", () => {
  const pid=123, err=code=>Object.assign(new Error(code),{code});
  const check=(sequence)=>{
    let calls=0;
    const result=()=>processDeadFromStat(pid,(file,enc)=>{
      assert.equal(file,"/proc/123/stat");assert.equal(enc,"utf8");
      const value=sequence[calls++];
      if (value instanceof Error) throw value;
      return value;
    });
    return {result,calls:()=>calls};
  };
  for(const [values,expected] of [
    [[err("ESRCH"),err("ENOENT")],true],
    [[err("ESRCH"),"123 (fixture) Z 1 123"],true],
    [[err("ESRCH"),"123 (fixture) S 1 123"],false],
  ]) {
    const observer=check(values);assert.equal(observer.result(),expected);assert.equal(observer.calls(),2);
  }
  for(const values of [[err("ESRCH"),err("ESRCH"),err("ESRCH")],[err("EACCES")],["456 (wrong PID) Z 1 123"],["123 (fixture) ? 1 123"]]) {
    assert.throws(check(values).result);
  }
});
