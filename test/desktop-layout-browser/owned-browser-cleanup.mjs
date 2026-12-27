// Linux-only, matching chromeTreeRss in the renderer performance fixture.
// A detached spawn gets its own session; reparented Chromium children retain
// that session even after the browser PID exits. Never signal unrelated PIDs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

export function liveSessionMembers(session) {
  assert.equal(process.platform, "linux");
  assert.ok(Number.isSafeInteger(session) && session > 1);
  const result = spawnSync("ps", ["-eo", "pid=,sid=,stat="], {
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const rows = result.stdout
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, sid, state, ...rest] = line.trim().split(/\s+/);
      assert.match(pid, /^\d+$/);
      assert.match(sid, /^\d+$/);
      assert.ok(state && rest.length === 0);
      return { pid: Number(pid), sid: Number(sid), state };
    });
  // Zombies cannot execute or create profile files. Do not wait forever for
  // the container's init process to reap them.
  return rows.filter((r) => r.sid === session && !/^[ZX]/.test(r.state));
}

export async function stopOwnedBrowser(browser, { timeout = 20000 } = {}) {
  if (!browser?.pid) return; // failed spawn, no browser process to wait for
  const session = browser.pid;
  assert.ok(Number.isSafeInteger(session) && session > 1);
  const members = liveSessionMembers(session);
  if (browser.exitCode === null && browser.signalCode === null) {
    assert.ok(
      members.some((r) => r.pid === session),
      "Browser was not launched in its own session",
    );
    // Signal only the exact ChildProcess we spawned. Chromium coordinates
    // shutdown with its renderer/GPU/utility processes.
    browser.kill("SIGTERM");
  }
  const deadline = Date.now() + timeout;
  let remaining;
  do {
    remaining = liveSessionMembers(session);
    if (
      (browser.exitCode !== null || browser.signalCode !== null) &&
      remaining.length === 0
    )
      return;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error(
    "Owned Chromium session still live; preserving fixture profile: " +
      JSON.stringify({
        session,
        remaining,
        exitCode: browser.exitCode,
        signalCode: browser.signalCode,
      }),
  );
}
