// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-clipboard-mr-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_CLIPBOARD_MR_FIXTURE_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
let server;
let chrome;
let socket;

async function until(fn, what, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

// Only localhost test fixtures are served; refuse any path outside the build.
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
};
try {
  if (process.env.GE_CLIPBOARD_MR_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_CLIPBOARD_MR_REUSE needs GE_CLIPBOARD_MR_FIXTURE_DIST",
    );
    await readFile(
      path.join(dist, "test/e2e/clipboard-mr-browser/fixture.html"),
    );
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/e2e/clipboard-mr-browser/fixture.html"),
        },
      },
    });
    if (savedDist) console.log(`Saved review fixture build: ${dist}`);
  }

  server = createServer(async (req, res) => {
    try {
      const requested = new URL(req.url, "http://127.0.0.1").pathname;
      const file = path.resolve(dist, "." + decodeURIComponent(requested));
      if (!file.startsWith(dist + path.sep)) throw new Error("outside build");
      const bytes = await readFile(file);
      res.writeHead(200, {
        "content-type": mime[path.extname(file)] ?? "application/octet-stream",
        "content-security-policy": "connect-src 'self'",
      });
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const fixture = `http://127.0.0.1:${server.address().port}/test/e2e/clipboard-mr-browser/fixture.html`;

  // The Ubuntu frontend runner has Google Chrome; CHROME_BIN also supports a
  // locally installed Chromium/headless-shell binary.
  chrome = spawn(
    process.env.CHROME_BIN || "google-chrome",
    [
      "--headless",
      "--no-sandbox",
      "--no-zygote",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-proxy-server",
      "--remote-debugging-port=0",
      `--user-data-dir=${path.join(scratch, "profile")}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let browserError;
  let stderr = "";
  chrome.on("error", (error) => {
    browserError = error;
  });
  chrome.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-16384);
  });
  const debuggerUrl = await until(() => {
    if (browserError) throw browserError;
    if (chrome.exitCode !== null) throw new Error(`Chrome exited: ${stderr}`);
    return stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
  }, "Chrome DevTools");
  const targets = await (
    await fetch(`http://${new URL(debuggerUrl).host}/json/list`)
  ).json();
  const page = targets.find((target) => target.type === "page");
  assert.ok(page, "Chrome did not start a test page");
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const requests = new Map();
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
    const request = requests.get(reply.id);
    if (!request) return;
    requests.delete(reply.id);
    if (reply.error) request.reject(new Error(JSON.stringify(reply.error)));
    else request.resolve(reply.result);
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const next = ++id;
      const timeout = setTimeout(() => {
        requests.delete(next);
        reject(new Error(`CDP timed out: ${method}`));
      }, 15000);
      requests.set(next, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id: next, method, params }));
    });
  }
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
    return result.value;
  }

  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const sq = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const button = (label) =>
    `[...document.querySelectorAll("button")].find(x=>x.getClientRects().length && x.innerText.trim()===${JSON.stringify(label)})`;
  async function click(expression, label) {
    const p = await until(
      () =>
        evaluate(`(() => {
      const el=${expression}; if(!el || el.disabled || el.getAttribute("aria-disabled")==="true")return null;
      el.scrollIntoView({block:"center",inline:"center"});
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null;
    })()`),
      "clickable " + label,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...p,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...p,
    });
  }
  async function key(key, code = key, modifiers = 0) {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      modifiers,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      modifiers,
    });
  }
  async function state() {
    return evaluate(`(() => ({
      calls:JSON.parse(document.documentElement?.dataset.fixtureCalls??"[]"),
      gate:document.documentElement?.dataset.fixtureGate,
      violation:document.documentElement?.dataset.fixtureViolation,
      landing:document.querySelector("[data-fixture-mr-landing]")?.getAttribute("data-fixture-mr-landing"),
      checkout:document.querySelector("[data-fixture-mr-checkout]")?.getAttribute("data-fixture-mr-checkout"),
      proposal:document.querySelector('[data-slot="dialog-content"][data-open] [data-watch-preview]')?.innerText,
      proposedUrl:document.querySelector('[data-slot="dialog-content"][data-open] input[aria-label="Merge request URL"]')?.value,
      text:document.body?.innerText??"",
      saved:JSON.parse(sessionStorage.getItem("clipboard-mr-fixture-settings-"+new URLSearchParams(location.search).get("variant"))??"{}").myWorkWatchedMergeRequests??null,
    }))()`);
  }
  const url = (n) =>
    "https://git.example.invalid/team/sub/project/-/merge_requests/" + n;
  const calls = (s, command, phase = "start") =>
    s.calls.filter((c) => c.command === command && c.phase === phase);
  const watchWrites = (s) =>
    calls(s, "plugin:store|set").filter((c) => c.args.key === "settings");
  const checks = (s, n) =>
    calls(s, "gitlab_work_watch_mr", "done").filter(
      (c) => c.args.url === url(n) && c.args.checkParticipation,
    );
  const closedDialog = () =>
    until(async () => !(await state()).proposal, "proposal closed");
  const preview = async (n) =>
    until(async () => {
      const s = await state();
      return (
        s.proposedUrl === url(n) &&
        s.proposal?.includes("Synthetic request " + n) &&
        s
      );
    }, "qualified proposal " + n);
  const exactLanding = async (n) =>
    until(async () => {
      const s = await state();
      return s.landing === url(n) && s.checkout === "/fixture/project";
    }, "exact opened MR " + n);
  const noProposal = async (msg) => {
    await delay(350);
    const s = await state();
    assert.equal(s.proposal, undefined, msg);
    assert.equal(s.violation, undefined);
  };
  async function event(name, detail) {
    await evaluate(
      `window.dispatchEvent(new CustomEvent(${JSON.stringify(name)},{detail:${JSON.stringify(detail)}}))`,
    );
  }
  async function copy(n, pulse = true) {
    const value = typeof n === "number" ? url(n) : n;
    const before = calls(
      await state(),
      "gitlab_work_clipboard_url",
      "done",
    ).length;
    await event("fixture-clipboard", { url: value, pulse });
    if (pulse)
      await until(
        async () =>
          calls(await state(), "gitlab_work_clipboard_url", "done").length >
          before,
        "native clipboard event " + value,
      );
  }
  async function qualify(n) {
    await copy(n);
    await exactLanding(n);
    await until(
      async () => checks(await state(), n).length > 0,
      "eligibility done " + n,
    );
  }
  async function refreshAccount(id) {
    const prior = calls(await state(), "gitlab_work_accounts", "done").length;
    await event("fixture-account", id);
    await click(sq('button[aria-label="Refresh"]'), "actual My Work Refresh");
    await until(async () => {
      const reads = calls(await state(), "gitlab_work_accounts", "done");
      return (
        reads.length > prior && reads.at(-1)?.args.accounts[0].accountId === id
      );
    }, "authenticated account refresh " + id);
  }
  const dialogButton = (label) =>
    `[...document.querySelectorAll('[data-slot="dialog-content"][data-open] button')].find(x=>x.innerText.trim()===${JSON.stringify(label)})`;
  try {
    for (const variant of ["light", "dark"]) {
      await send("Page.navigate", { url: fixture + "?variant=" + variant });
      await until(
        async () =>
          await evaluate(
            `location.search===${JSON.stringify("?variant=" + variant)} && !!document.querySelector("[data-my-work-url]")`,
          ),
        "loaded " + variant,
      );
      // Author, reviewer, assignee are independent returned fixture role
      // outcomes; renderer must consume nonparticipant false, not infer from
      // summary author. Unknown/invalid account and login mismatches fail.
      for (const [n, msg] of [
        [1, "author"],
        [2, "reviewer"],
        [3, "assignee"],
        [4, "missing roles"],
        [5, "invalid account ID"],
        [8, "different resolved host"],
      ]) {
        await qualify(n);
        await noProposal(msg + " cannot be offered");
        assert.equal(watchWrites(await state()).length, 0);
      }
      await event("fixture-hold", 17);
      await copy(17);
      await exactLanding(17);
      await until(
        async () => (await state()).gate === "17",
        "held wrong login",
      );
      await refreshAccount("42");
      const rereads = calls(
        await state(),
        "gitlab_work_clipboard_url",
        "done",
      ).length;
      await event("fixture-release-17", null);
      await until(async () => {
        const s = await state();
        return (
          checks(s, 17).length === 1 &&
          calls(s, "gitlab_work_clipboard_url", "done").length > rereads
        );
      }, "wrong login compared with fresh account");
      await noProposal(
        "fresh current account login does not match verified proposal",
      );
      for (const n of [6, 7]) {
        await copy(n);
        await exactLanding(n);
        await until(
          async () =>
            calls(await state(), "gitlab_work_watch_mr", "done").some(
              (c) => c.args.url === url(n),
            ),
          "exact MR resolved",
        );
        await noProposal(n === 6 ? "closed" : "already watched");
        assert.equal(checks(await state(), n).length, 0);
        assert.equal(watchWrites(await state()).length, 0);
      }
      const before = calls(
        await state(),
        "gitlab_work_watch_mr",
        "done",
      ).length;
      await copy(
        "https://git.shadow.invalid/team/sub/project/-/merge_requests/1",
      );
      await noProposal("unconfigured host");
      assert.equal(
        calls(await state(), "gitlab_work_watch_mr", "done").length,
        before,
      );
      evidence(
        "GE-MY-006",
        "actual-role-unknown-invalid-account-host-closed-duplicate-suppression",
        variant,
      );

      // Native read changes while async eligibility is waiting; even without
      // another focus event the real hook must re-read exact canonical URL.
      await event("fixture-hold", 9);
      await copy(9);
      await exactLanding(9);
      await until(
        async () => (await state()).gate === "9",
        "held role verification",
      );
      await copy(15, false);
      const reads = calls(
        await state(),
        "gitlab_work_clipboard_url",
        "done",
      ).length;
      await event("fixture-release-9", null);
      await until(async () => {
        const s = await state();
        return (
          checks(s, 9).length === 1 &&
          calls(s, "gitlab_work_clipboard_url", "done").length > reads
        );
      }, "canonical reread after delayed role");
      await noProposal("clipboard changed during verification");
      assert.equal(watchWrites(await state()).length, 0);
      await event("fixture-hold", 10);
      await copy(10);
      await exactLanding(10);
      await until(
        async () => (await state()).gate === "10",
        "held account verification",
      );
      const oldReads = calls(
        await state(),
        "gitlab_work_clipboard_url",
        "done",
      ).length;
      // Changed ID even though host and login are unchanged. The real queue
      // Refresh performs the account read; we do not write query cache.
      await refreshAccount("43");
      await event("fixture-release-10", null);
      await until(async () => {
        const s = await state();
        return (
          checks(s, 10).length === 1 &&
          calls(s, "gitlab_work_clipboard_url", "done").length > oldReads
        );
      }, "reread after account change");
      await noProposal("same host/login, changed account ID");
      assert.equal(watchWrites(await state()).length, 0);
      await refreshAccount("42");
      evidence(
        "GE-MY-006",
        "actual-slow-qualification-clipboard-and-same-login-account-change-suppression",
        variant,
      );

      // A verified proposal may be stale by the time the user presses Watch.
      // The real dialog performs a second eligibility read and refuses writes
      // for changed membership, account ID or closed state.
      for (const [n, message] of [
        [12, "Your account or merge request participation changed"],
        [13, "Your account or merge request participation changed"],
        [14, "This merge request is closed"],
      ]) {
        await qualify(n);
        await preview(n);
        assert.equal(watchWrites(await state()).length, 0);
        await click(dialogButton("Watch MR"), "explicit stale confirmation");
        await until(async () => {
          const s = await state();
          return checks(s, n).length === 2 && s.text.includes(message);
        }, "stale confirmation refused " + n);
        assert.equal(watchWrites(await state()).length, 0);
        await click(dialogButton("Not now"), "dismiss invalidated proposal");
        await closedDialog();
      }
      evidence(
        "GE-MY-006",
        "actual-watch-confirm-revalidates-role-account-and-closed-state",
        variant,
      );

      await qualify(11);
      const p = await preview(11);
      assert.ok(p.proposal.includes("Merged"));
      assert.equal(watchWrites(p).length, 0);
      assert.equal(
        await evaluate(
          `document.querySelector('[data-slot="dialog-content"][data-open] input[aria-label="Merge request URL"]').readOnly`,
        ),
        true,
      );
      await click(dialogButton("Watch MR"), "explicit verified Watch MR");
      await until(async () => {
        const s = await state();
        return (
          !s.proposal &&
          JSON.stringify(s.saved) === JSON.stringify([url(7), url(11)])
        );
      }, "only explicit exact watch saved");
      let s = await state();
      assert.equal(checks(s, 11).length, 2);
      assert.equal(watchWrites(s).length, 1);
      assert.deepEqual(
        watchWrites(s)[0].args.value.myWorkWatchedMergeRequests,
        [url(7), url(11)],
      );
      await copy(15);
      await exactLanding(15);
      await preview(15);
      assert.equal(watchWrites(await state()).length, 1);
      await click(dialogButton("Not now"), "decline other qualifying MR");
      await closedDialog();
      await copy(11);
      await exactLanding(11);
      await noProposal("saved duplicate");
      assert.equal(watchWrites(await state()).length, 1);
      const previous = await evaluate("performance.timeOrigin");
      await send("Page.reload");
      await until(
        () =>
          evaluate(
            "performance.timeOrigin!==" +
              previous +
              " && !!document.querySelector('[data-my-work-url]')",
          ),
        "actual reload saved watch",
      );
      s = await state();
      assert.deepEqual(s.saved, [url(7), url(11)]);
      assert.equal(watchWrites(s).length, 0);
      await copy(11);
      await exactLanding(11);
      await noProposal("saved duplicate after reload");
      assert.equal(checks(await state(), 11).length, 0);
      assert.equal(watchWrites(await state()).length, 0);
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-006",
        "actual-qualified-merged-explicit-confirm-watch-once-and-reload-no-duplicate",
        variant,
      );
    }
    console.log("Clipboard MR qualification renderer journeys passed");
  } catch (error) {
    const s = await state();
    console.error(
      JSON.stringify({ ...s, calls: s.calls.slice(-45) }, null, 2).slice(
        0,
        24000,
      ),
    );
    throw error;
  }
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = once(chrome, "exit", { signal: AbortSignal.timeout(5000) });
    chrome.kill();
    await exited;
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
