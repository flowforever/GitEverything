import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  liveSessionMembers,
  stopOwnedBrowser,
} from "./owned-browser-cleanup.mjs";

test("waits for actual orphaned child in owned detached session", async () => {
  const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-cleanup-test-"));
  const marker = path.join(scratch, "written-after-root-termination");
  const worker =
    "setTimeout(()=>require('node:fs').writeFileSync(process.argv[1],'finished'),500)";
  const driver = `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(worker)},process.argv[1]],{stdio:'ignore'}).unref();console.log('ready');setInterval(()=>{},1000)`;
  const browser = spawn(process.execPath, ["-e", driver, marker], {
    detached: true,
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await once(browser.stdout, "data");
    assert.ok(liveSessionMembers(browser.pid).length >= 2);
    await stopOwnedBrowser(browser);
    assert.equal(await readFile(marker, "utf8"), "finished");
    assert.deepEqual(liveSessionMembers(browser.pid), []);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test("rejects a child not launched in its own session without signalling it", async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"]);
  await once(child, "spawn");
  try {
    await assert.rejects(stopOwnedBrowser(child), /own session/);
    assert.equal(child.killed, false);
    assert.equal(child.exitCode, null);
  } finally {
    child.kill();
    await once(child, "exit");
  }
});

test("timeout is a failure while a live child still owns the session", async () => {
  const worker = "setTimeout(()=>{},1000)";
  const driver = `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(worker)}],{stdio:'ignore'}).unref();console.log('ready');setInterval(()=>{},1000)`;
  const browser = spawn(process.execPath, ["-e", driver], {
    detached: true,
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(browser.stdout, "data");
  await assert.rejects(
    stopOwnedBrowser(browser, { timeout: 100 }),
    /preserving fixture profile/,
  );
  assert.ok(liveSessionMembers(browser.pid).length > 0);
  await stopOwnedBrowser(browser);
  assert.deepEqual(liveSessionMembers(browser.pid), []);
});
