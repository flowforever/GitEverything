import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ChromeStartupTimeout,
  devToolsFromProfile,
  retryOwnedStartup,
  startOwnedChrome,
  stopOwnedChrome,
} from "./owned-chrome-startup.mjs";

const quiet = () => {};

test("fresh private DevToolsActivePort accepts only local browser route", () => {
  assert.equal(
    devToolsFromProfile("9222\n/devtools/browser/abc-def\n"),
    "ws://127.0.0.1:9222/devtools/browser/abc-def",
  );
  for (const bad of [
    "0\n/devtools/browser/abc",
    "65536\n/devtools/browser/abc",
    "1234\n/devtools/page/abc",
    "1234\nhttps://outside.test",
    "1234\n/devtools/browser/abc?foo=1",
    "1234\n/devtools/browser/abc\nextra",
  ])
    assert.equal(devToolsFromProfile(bad), null);
});

test("one classified startup timeout may retry, but only with a new attempt", async () => {
  const seen = [];
  const result = await retryOwnedStartup(async (attempt) => {
    seen.push(attempt);
    if (attempt === 0) throw new ChromeStartupTimeout("no DevTools");
    return "ready";
  }, quiet);
  assert.equal(result, "ready");
  assert.deepEqual(seen, [0, 1]);
});

test("two startup timeouts and non-startup failure remain fatal", async () => {
  let calls = 0;
  await assert.rejects(
    retryOwnedStartup(async () => {
      calls++;
      throw new ChromeStartupTimeout("no DevTools");
    }, quiet),
    ChromeStartupTimeout,
  );
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(
    retryOwnedStartup(async () => {
      calls++;
      throw new Error("application assertion");
    }, quiet),
    /application assertion/,
  );
  assert.equal(calls, 1);
});

test("owned child fallback reads a unique profile and stops only its own process", {
  skip: process.platform !== "linux",
}, async () => {
  const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-chrome-unit-"));
  const binary = path.join(scratch, "fake-chrome");
  const prior = process.env.CHROME_BIN;
  const server = createServer((request, response) => {
    assert.equal(request.url, "/json/list");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify([
        {
          type: "page",
          webSocketDebuggerUrl: `ws://127.0.0.1:${server.address().port}/devtools/page/abc123`,
        },
      ]),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  let owned;
  try {
    // No browser build, network or real profile. A tiny child implements just
    // the on-disk startup handshake and remains alive until owned cleanup.
    await writeFile(
      binary,
      String.raw`#!/usr/bin/env node
const fs=require("node:fs");
const path=require("node:path");
const profile=process.argv.find(a=>a.startsWith("--user-data-dir=")).slice(16);
fs.writeFileSync(path.join(path.dirname(profile),"profile-receipt"),profile);
fs.writeFileSync(path.join(profile,"DevToolsActivePort"),"${port}\n/devtools/browser/abc-def\n");
setInterval(()=>{},1000);
`,
      { mode: 0o700 },
    );
    process.env.CHROME_BIN = binary;
    owned = await startOwnedChrome(scratch);
    assert.equal(
      owned.debuggerUrl,
      `ws://127.0.0.1:${port}/devtools/browser/abc-def`,
    );
    assert.equal(
      owned.page.webSocketDebuggerUrl,
      `ws://127.0.0.1:${port}/devtools/page/abc123`,
    );
    const profile = await readFile(
      path.join(scratch, "profile-receipt"),
      "utf8",
    );
    assert.equal(path.dirname(profile), scratch);
    assert.match(path.basename(profile), /^profile-0-.+/);
    assert.equal(owned.child.exitCode, null);
    await stopOwnedChrome(owned);
    assert.ok(owned.child.exitCode !== null || owned.child.signalCode !== null);
  } finally {
    await stopOwnedChrome(owned);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    if (prior === undefined) delete process.env.CHROME_BIN;
    else process.env.CHROME_BIN = prior;
    await rm(scratch, { recursive: true, force: true });
  }
});
