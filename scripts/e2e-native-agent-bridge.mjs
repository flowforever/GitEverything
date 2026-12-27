// Direct normal Tauri IPC against an actual hosted application (not UI
// automation or a real provider). No application/capability config changes.
// The separate fake executable only controls the provider boundary.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const SYSTEM = "Synthetic E2E system. Read only.";
const MODEL = "fixture-model";
const NATIVE_ID = "00000000-0000-4000-8000-000000000042";
const IDS = {
  reviewOk: "e2e-review-bridge-ok",
  reviewError: "e2e-review-bridge-error",
  reviewHang: "e2e-review-bridge-cancel",
  session: "e2e-native-bridge-session",
};
const fixturePath = fileURLToPath(
  new URL("./e2e-native-agent-fixture.py", import.meta.url),
);

function sameRealPath(p) {
  assert.ok(
    path.isAbsolute(p) && path.normalize(p) === p,
    "Canonical absolute path required",
  );
  assert.equal(realpathSync(p), p, "Symlinked fixture paths refused");
  return p;
}

export function validateAgentFixtureRoot(root, home) {
  assert.ok(
    typeof root === "string" &&
      /^ge-native-e2e\.[A-Za-z0-9_-]+$/.test(path.basename(root)),
  );
  sameRealPath(root);
  assert.ok(lstatSync(root).isDirectory());
  assert.equal(lstatSync(root).mode & 0o077, 0, "Fixture root must be private");
  assert.equal(home, path.join(root, "home"));
  sameRealPath(home);
  assert.ok(lstatSync(home).isDirectory());
  return root;
}

// This function is also used by local process protocol tests; the app-native
// entry below separately requires hosted CI and the known main fixture path.
export function prepareAgentFixture(root, home) {
  root = validateAgentFixtureRoot(root, home);
  const base = path.join(root, "agent-bridge");
  const repo = path.join(base, "repo");
  const worktree = path.join(base, "worktree");
  const journal = path.join(base, "journal");
  const binary = path.join(base, "fixture-codex");
  mkdirSync(base, { mode: 0o700 }); // never reuse an existing/symlinked tree
  mkdirSync(repo, { mode: 0o700 });
  mkdirSync(journal, { mode: 0o700 });
  copyFileSync(fixturePath, binary);
  chmodSync(binary, 0o700);
  const env = {
    PATH: "/usr/bin:/bin",
    HOME: home,
    GE_NATIVE_DIR: root,
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_ALLOW_PROTOCOL: "file",
  };
  const git = (cwd, ...args) => {
    assert.ok(cwd === repo || cwd === worktree, "Unexpected Git path");
    sameRealPath(cwd);
    const r = spawnSync("/usr/bin/git", ["-C", cwd, ...args], {
      env,
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trimEnd();
  };
  git(repo, "init", "-b", "fixture");
  git(repo, "config", "user.name", "Synthetic Test");
  git(repo, "config", "user.email", "test@example.invalid");
  git(repo, "config", "commit.gpgsign", "false");
  writeFileSync(
    path.join(repo, "e2e-agent.txt"),
    "synthetic read-only baseline\n",
    { mode: 0o600 },
  );
  git(repo, "add", "e2e-agent.txt");
  git(repo, "commit", "-m", "synthetic fixture");
  git(repo, "worktree", "add", "--detach", worktree, "HEAD");
  sameRealPath(worktree);
  const state = (cwd) => ({
    head: git(cwd, "rev-parse", "HEAD"),
    index: git(cwd, "write-tree"),
    branch: git(cwd, "branch", "--show-current"),
    status: git(cwd, "status", "--porcelain=v1"),
    remote: git(cwd, "remote"),
    text: readFileSync(path.join(cwd, "e2e-agent.txt"), "utf8"),
  });
  const original = [state(repo), state(worktree)];
  assert.ok(original.every((s) => s.status === "" && s.remote === ""));
  assert.equal(original[0].head, original[1].head);
  assert.equal(original[1].branch, "");
  const journalEntry = (mode, suffix) => {
    const p = path.join(journal, mode + "." + suffix + ".json");
    if (!existsSync(p)) return null;
    sameRealPath(p);
    try {
      return JSON.parse(readFileSync(p, "utf8"));
    } catch (err) {
      if (err instanceof SyntaxError) return null;
      throw err;
    }
  };
  return {
    base,
    repo,
    worktree,
    journal,
    binary,
    env,
    git,
    journalEntry,
    assertUnchanged() {
      assert.deepEqual([state(repo), state(worktree)], original);
    },
    // Only remove exact directory we created; no broad user path cleanup.
    cleanup() {
      sameRealPath(base);
      rmSync(base, { recursive: true });
    },
  };
}

export function reviewArgs(fixture, mode, id) {
  assert.ok(["review-ok", "review-error", "review-hang"].includes(mode));
  return {
    kind: "codex",
    binPath: fixture.binary,
    model: MODEL,
    effort: "",
    systemPrompt: SYSTEM,
    userPrompt: mode,
    repoPath: fixture.worktree,
    repoAware: true,
    mcpSelf: false,
    timeoutSecs: 60,
    timeoutConfigurable: false,
    reviewId: id,
  };
}

export function sessionArgs(fixture, mode, id, nativeId = null) {
  assert.ok(["session-start", "session-resume", "session-hang"].includes(mode));
  const resume = mode === "session-resume" || mode === "session-hang";
  assert.equal(
    nativeId,
    resume ? NATIVE_ID : null,
    "Use only the returned synthetic native thread identity",
  );
  return {
    agent: "codex",
    binPath: fixture.binary,
    model: MODEL,
    effort: "",
    systemPrompt: SYSTEM,
    userPrompt: mode,
    worktreePath: fixture.worktree,
    sessionId: id,
    resume,
    fork: false,
    readOnly: true,
    web: false,
    isolation: "worktree",
    nativeSessionId: nativeId,
    mcpServers: [],
    mcpSelf: false,
    liveSteering: false,
  };
}

// Only a successful zombie observation or ENOENT proves a process dead.
// Linux can return ESRCH from an already-open /proc/PID/stat during reaping;
// re-read the same PID to distinguish that transient read race from live PID,
// inaccessible data or persistent failure. Never map ESRCH alone to dead.
export function processDeadFromStat(pid, readStat) {
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const stat = readStat("/proc/" + pid + "/stat", "utf8");
      assert.ok(stat.startsWith(pid + " ("), "Unexpected PID in process stat");
      const end = stat.lastIndexOf(")");
      assert.ok(end > 0 && /^[A-Za-z]$/.test(stat.slice(end + 2, end + 3)), "Unexpected process state");
      return stat.slice(end + 2, end + 3) === "Z";
    } catch (error) {
      if (error.code === "ENOENT") return true;
      if (error.code !== "ESRCH" || attempt === 2) throw error;
    }
  }
  throw new Error("Unreachable process observation");
}
export function processDead(pid) {
  return processDeadFromStat(pid, readFileSync);
}

function terminal(event) {
  return event?.kind === "done" || event?.kind === "error";
}

export function channelResult(state) {
  assert.ok(
    state?.settled && !state.error,
    "Native invoke failed: " + state?.error,
  );
  assert.ok(Array.isArray(state.raw) && Number.isSafeInteger(state.endIndex));
  const sorted = [...state.raw].sort((a, b) => a.index - b.index);
  assert.deepEqual(
    sorted.map((r) => r.index),
    Array.from({ length: state.endIndex }, (_, i) => i),
    "Native channel indexed events missing or duplicated",
  );
  return {
    events: sorted.map((r) => r.message),
    returned: state.returned,
    arrivalIndexes: state.raw.map((r) => r.index),
  };
}

// Use the actual main WebView's registered IPC function and standard Tauri
// Channel transport token. The fixture keeps raw message indexes and end;
// the product JS Channel reordering/gate/UI is separate renderer evidence.
const KEY = "__geSyntheticAgentBridgeNative";
export async function testNativeAgentBridge({ dom, until, record, out }) {
  assert.equal(process.platform, "linux");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_OS, "Linux");
  const root = validateAgentFixtureRoot(
    process.env.GE_NATIVE_DIR,
    process.env.HOME,
  );
  assert.ok(root.startsWith(sameRealPath(process.env.RUNNER_TEMP) + path.sep));
  assert.equal(
    process.env.GE_NATIVE_REPO,
    path.join(root, "home", "FixtureCheckout"),
  );
  sameRealPath(process.env.GE_NATIVE_REPO);
  sameRealPath(path.resolve(out));
  const fixture = prepareAgentFixture(root, process.env.HOME);
  const results = {};
  let activeId = null;
  let activeKey = null;
  const readState = (key) =>
    dom("return window[arguments[0]]?.[arguments[1]] ?? null", [KEY, key]);
  const cancel = (id) =>
    dom(
      "const i=window.__TAURI_INTERNALS__; return i.invoke('agent_review_cancel',{reviewId:arguments[0]})",
      [id],
    );
  const start = async (key, command, args, id) => {
    assert.ok(command === "agent_review" || command === "agent_session");
    assert.equal(args.binPath, fixture.binary);
    assert.ok((args.repoPath ?? args.worktreePath) === fixture.worktree);
    assert.equal(activeId, null);
    activeId = id;
    activeKey = key;
    const started = await dom(
      `
      const [rootKey,key,command,args]=arguments;
      const i=window.__TAURI_INTERNALS__;
      if (!i || typeof i.invoke!=="function" || typeof i.transformCallback!=="function") return false;
      const all=window[rootKey]??=Object.create(null);
      if (all[key]) return false;
      const state=all[key]={raw:[],endIndex:null,settled:false,error:null,returned:null};
      const callback=i.transformCallback(raw=>{
        if ("end" in raw) state.endIndex=raw.index;
        else state.raw.push({index:raw.index,message:raw.message});
      });
      state.callback=callback;
      void i.invoke(command,{...args,onEvent:"__CHANNEL__:"+callback}).then(
        value=>{state.returned=value;state.settled=true;},
        error=>{state.error=String(error);state.settled=true;}
      );
      return true;
    `,
      [KEY, key, command, args],
    );
    assert.equal(started, true, "Normal Tauri native IPC channel unavailable");
  };
  const finish = async (key) => {
    const state = await until(
      async () => {
        const s = await readState(key);
        if (s?.settled && s.error) throw new Error(s.error);
        return s?.settled &&
          Number.isSafeInteger(s.endIndex) &&
          s.raw.length >= s.endIndex
          ? s
          : null;
      },
      "native invoked result and channel end " + key,
      30000,
    );
    const result = channelResult(state);
    await dom(
      "window.__TAURI_INTERNALS__.unregisterCallback(window[arguments[0]][arguments[1]].callback); delete window[arguments[0]][arguments[1]]; return true",
      [KEY, key],
    );
    activeId = null;
    activeKey = null;
    results[key] = result;
    fixture.assertUnchanged();
    return result;
  };
  const assertStarted = async (mode) => {
    const started = await until(
      () => fixture.journalEntry(mode, "started"),
      "actual child start " + mode,
    );
    assert.equal(started.cwd, fixture.worktree);
    assert.equal(
      started.pid,
      started.pgid,
      "App must start a dedicated process group",
    );
    return started;
  };
  const cancelRunning = async (mode, id, key) => {
    const leader = await assertStarted(mode);
    const ready = await until(
      () => fixture.journalEntry(mode, "ready"),
      "actual child processes ready",
    );
    const child = await until(
      () => fixture.journalEntry(mode, "child"),
      "actual process group child",
    );
    assert.equal(leader.pid, ready.pid);
    assert.equal(child.pid, ready.childPid);
    assert.equal(child.pgid, leader.pgid);
    assert.equal(child.cwd, fixture.worktree);
    assert.equal(processDead(leader.pid), false);
    assert.equal(processDead(child.pid), false);
    await until(
      async () =>
        (await readState(key))?.raw.some((r) => r.message?.kind === "tool"),
      "real native stream tool before cancel",
    );
    await cancel(id);
    const result = await finish(key);
    assert.equal(result.returned, null);
    assert.ok(
      !result.events.some(terminal),
      "Cancelled process must not emit terminal",
    );
    await until(
      () => processDead(leader.pid) && processDead(child.pid),
      "real child process group reaped",
    );
    return {
      leaderPid: leader.pid,
      childPid: child.pid,
      groupGone: true,
      noTerminal: true,
    };
  };
  const recordNative = (id, name, details) =>
    record(id, name, {
      ...details,
      entry: "direct-native-ipc",
      syntheticProvider: true,
      noUserFiles: true,
      notUiOrRealProvider: true,
    });
  try {
    await start(
      "review-ok",
      "agent_review",
      reviewArgs(fixture, "review-ok", IDS.reviewOk),
      IDS.reviewOk,
    );
    const review = await finish("review-ok");
    const reviewChild = await assertStarted("review-ok");
    assert.equal(review.events[0]?.kind, "nativeSession");
    assert.equal(review.events[0]?.id, "review-fixture-id");
    assert.deepEqual(review.events[1], {
      kind: "tool",
      tool: "read",
      target: "cat e2e-agent.txt",
    });
    assert.deepEqual(
      review.events.filter(terminal).map((e) => e.text),
      ["Synthetic result review-ok", "Synthetic late terminal"],
    );
    assert.deepEqual(review.returned, review.events[2]);
    assert.equal(review.returned.isError, false);
    assert.equal(review.returned.costUsd, null);
    await until(() => processDead(reviewChild.pid), "real review child reaped");
    recordNative(
      "GE-AI-002",
      "native agent review exact checkout read-only argv/stdin ordered terminal return and child exit",
      {
        rawEvents: review.events.length,
        returnedFirstTerminal: true,
        exactNativeProcess: true,
      },
    );
    await start(
      "review-error",
      "agent_review",
      reviewArgs(fixture, "review-error", IDS.reviewError),
      IDS.reviewError,
    );
    const failure = await finish("review-error");
    await assertStarted("review-error");
    assert.deepEqual(failure.events, [
      {
        kind: "error",
        message: "Synthetic CLI nonzero stderr without terminal",
        partialText: null,
        timedOut: false,
      },
    ]);
    assert.deepEqual(failure.returned, failure.events[0]);
    recordNative(
      "GE-AI-002",
      "native agent nonzero stderr-only process becomes exact error not successful terminal",
      { error: true, noSuccess: true },
    );
    await start(
      "review-hang",
      "agent_review",
      reviewArgs(fixture, "review-hang", IDS.reviewHang),
      IDS.reviewHang,
    );
    const cancellation = await cancelRunning(
      "review-hang",
      IDS.reviewHang,
      "review-hang",
    );
    recordNative(
      "GE-AI-002",
      "native review cancel after streamed event kills exact real process group without terminal",
      cancellation,
    );

    await start(
      "session-start",
      "agent_session",
      sessionArgs(fixture, "session-start", IDS.session),
      IDS.session,
    );
    const first = await finish("session-start");
    await assertStarted("session-start");
    assert.deepEqual(first.events[0], { kind: "nativeSession", id: NATIVE_ID });
    assert.equal(first.returned.text, "Synthetic result session-start");
    await start(
      "session-hang",
      "agent_session",
      sessionArgs(fixture, "session-hang", IDS.session, first.events[0].id),
      IDS.session,
    );
    const sessionCancelled = await cancelRunning(
      "session-hang",
      IDS.session,
      "session-hang",
    );
    // Reuse exact app session ID and native thread after cancellation. The new
    // turn must actually launch and complete; a stale permit must not kill it.
    await start(
      "session-resume",
      "agent_session",
      sessionArgs(fixture, "session-resume", IDS.session, first.events[0].id),
      IDS.session,
    );
    const resumed = await finish("session-resume");
    const launched = await assertStarted("session-resume");
    assert.deepEqual(resumed.events[0], {
      kind: "nativeSession",
      id: NATIVE_ID,
    });
    assert.equal(resumed.returned.text, "Synthetic result session-resume");
    assert.ok(
      launched.argv.includes(NATIVE_ID) && !launched.argv.includes("--last"),
    );
    assert.equal(launched.stdin, "session-resume");
    const hang = await assertStarted("session-hang");
    assert.ok(hang.argv.includes(NATIVE_ID) && !hang.argv.includes("--last"));
    fixture.assertUnchanged();
    recordNative(
      "GE-AG-003",
      "native read-only session exact thread and linked checkout resume after cancel distinct process no stale permit",
      {
        ...sessionCancelled,
        exactNativeThread: true,
        originalAppSessionReused: true,
        originalCheckoutUnchanged: true,
      },
    );
    const traces = Object.fromEntries(
      readdirSync(fixture.journal).map((name) => [
        name,
        JSON.parse(readFileSync(path.join(fixture.journal, name), "utf8")),
      ]),
    );
    writeFileSync(
      path.join(out, "native-agent-bridge.json"),
      JSON.stringify(
        {
          scope:
            "direct native IPC with explicit synthetic local executable, no provider/UI",
          results,
          traces,
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    let settled = activeId === null;
    if (activeId) {
      await cancel(activeId).catch(() => {});
      // A failed assertion must not delete a running process's fixture. An
      // empty journal is not proof: native setup could still be pending.
      if (activeKey) {
        for (let i = 0; i < 100; i++) {
          const state = await readState(activeKey).catch(() => null);
          if (state?.settled) {
            settled = true;
            break;
          }
          await delay(100);
        }
      }
    }
    const processRecords = readdirSync(fixture.journal)
      .filter((name) => /\.(started|child)\.json$/.test(name))
      .map((name) =>
        JSON.parse(readFileSync(path.join(fixture.journal, name), "utf8")),
      );
    // Fake executable self-exits after 45s. If bridge cleanup failed, leave
    // fixture intact rather than signal unknown/recycled PIDs or remove CWD.
    if (settled && processRecords.every((r) => processDead(r.pid)))
      fixture.cleanup();
    else
      throw new Error(
        "Synthetic agent process cleanup unverified; fixture retained",
      );
  }
}
