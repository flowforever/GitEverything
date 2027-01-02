// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-tools-int-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_TOOLS_INT_FIXTURE_DIST;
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
  if (process.env.GE_TOOLS_INT_REUSE === "1") {
    assert.ok(savedDist, "GE_TOOLS_INT_REUSE needs GE_TOOLS_INT_FIXTURE_DIST");
    await readFile(
      path.join(
        dist,
        "test/apple-repo-browser/tools-integrations-journey-fixture.html",
      ),
    );
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve(
            "test/apple-repo-browser/tools-integrations-journey-fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved Tools fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/tools-integrations-journey-fixture.html`;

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
  const locator = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const button = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===${JSON.stringify(name)}&&!!b.getClientRects().length)`;
  const containsButton = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.innerText.includes(${JSON.stringify(name)})&&!!b.getClientRects().length)`;
  const menu = (name) =>
    `[...document.querySelectorAll('[role="menuitem"]')].find(b=>b.innerText.trim().split("\\n")[0]===${JSON.stringify(name)}&&!!b.getClientRects().length)`;
  const row = (id) => locator(`[data-row="${id}"]`);
  const rowContains = (name) =>
    `[...document.querySelectorAll("[data-row]")].find(b=>b.innerText.includes(${JSON.stringify(name)})&&!!b.getClientRects().length)`;
  const trace = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureTrace??"[]")',
    );
  const calls = async (command) =>
    (await trace()).filter((x) => x.command === command);
  const clean = async () =>
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureViolation"),
      undefined,
    );
  const state = () =>
    evaluate(
      `({trace:JSON.parse(document.documentElement?.dataset.fixtureTrace??"[]"),violation:document.documentElement?.dataset.fixtureViolation,text:document.body?.innerText,buttons:[...document.querySelectorAll("button,[role=menuitem]")].filter(x=>!!x.getClientRects().length).map(x=>({text:x.innerText,aria:x.getAttribute("aria-label"),role:x.getAttribute("role"),row:x.getAttribute("data-row")}))})`,
    );
  async function click(expr, label) {
    const p = await until(
      () =>
        evaluate(
          `(()=>{const el=${expr};if(!el||el.disabled||el.getAttribute("aria-disabled")==="true")return null;el.scrollIntoView({block:"center",inline:"center"});const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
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
  const hasText = (s) =>
    until(
      () => evaluate(`document.body?.innerText.includes(${JSON.stringify(s)})`),
      s,
    );
  const key = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
  };
  const escape = () => key("Escape", "Escape", 27);
  const fill = async (expr, value) => {
    await click(expr, "input");
    await key("a", "KeyA", 65, 2);
    await send("Input.insertText", { text: value });
    assert.equal(await evaluate(`(${expr}).value`), value);
  };
  const tool = async (name) => {
    await click(button("Tools"), "repository Tools");
    await delay(250);
    await click(menu(name), name);
  };
  const control = (detail) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-tools-control",{detail:${JSON.stringify(detail)}}))`,
    );
  const url = fixture + "?mode=changes&theme=light";
  const project = "https://git.example.test/team/orbit-ui",
    repo = "/synthetic/orbit-ui/.worktrees/nav";
  const dialogButton = (name) =>
    `[...document.querySelectorAll('[role="dialog"] button')].find(b=>b.innerText.trim()===${JSON.stringify(name)})`;
  const dialog = () =>
    evaluate("document.querySelector('[role=\"dialog\"]')?.innerText");
  const runDialog = async () => {
    await click(
      locator('[aria-label="Run pipeline…"]'),
      "run pipeline control",
    );
    await until(
      async () =>
        ((await dialog()) ?? "").includes(
          "Run a new pipeline on a branch or tag",
        ),
      "pipeline ref confirmation",
    );
  };
  try {
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          'document.documentElement?.dataset.fixtureReady==="true" && !!document.querySelector(".repo-workbench")',
        ),
      "actual Repository Detail",
      30000,
    );
    assert.equal((await calls("open_in_terminal")).length, 0);
    await click(button("Tools"), "open Tools without selecting");
    await until(
      () => evaluate(`!!(${menu("Open in terminal")})`),
      "terminal action offered",
    );
    await escape();
    assert.equal((await calls("open_in_terminal")).length, 0);
    await tool("Open in terminal");
    await until(
      async () => (await calls("open_in_terminal")).length === 1,
      "exact synthetic terminal launch",
    );
    assert.deepEqual((await calls("open_in_terminal"))[0], {
      command: "open_in_terminal",
      path: repo,
      terminal: null,
      program: null,
      shellCommand: null,
    });
    await clean();
    evidence(
      "GE-INT-003",
      "tools-terminal-explicit-click-exact-checkout-no-shell-command-no-implicit-launch",
      "light",
    );

    await tool("Tasks");
    await hasText("Fixture task");
    const taskRow = row("fixture-task");
    await click(containsButton("Other repositories"), "other repositories");
    await until(
      () =>
        evaluate(
          `!!(${containsButton("Foreign task")})&& (${containsButton("Foreign task")}).getAttribute('aria-disabled')==='true'`,
        ),
      "foreign task explicitly disabled",
    );
    assert.equal((await calls("pty_open")).length, 0);
    await click(taskRow, "task");
    await until(
      () =>
        evaluate(
          `document.querySelector('[role="dialog"]')?.textContent.includes(${JSON.stringify(repo + "/scripts/inspect.sh")})`,
        ),
      "exact script confirm",
    );
    await click(dialogButton("Cancel"), "cancel task");
    await until(
      () => evaluate(`!document.querySelector('[role="dialog"]')`),
      "task confirm closed",
    );
    assert.equal((await calls("pty_open")).length, 0);
    assert.equal((await calls("fixture_scripts_config_saved")).length, 0);
    await click(taskRow, "task again");
    await fill(locator("#run-args"), '--label "hello world" | $FIXTURE');
    await click(dialogButton("Run"), "confirmed task");
    await hasText("Exited · 7");
    assert.equal((await calls("pty_open")).length, 1);
    await until(
      async () =>
        (await calls("fixture_scripts_config_saved")).some((x) =>
          x.config.tasks.some(
            (t) =>
              t.id === "fixture-task" &&
              t.args === "--preview" &&
              JSON.stringify(t.runConfirmedIn) ===
                JSON.stringify(["/synthetic/orbit-ui"]),
          ),
        ),
      "exact saved task confirmation and unchanged default argv",
    );
    await clean();
    evidence(
      "GE-INT-003",
      "scripts-user-scope-confirm-cancel-exact-argv-and-exit",
      "light",
    );
    const researchTab = `[...document.querySelectorAll('[role="tab"]')].find(x=>x.innerText.trim()==="Research"&&x.getClientRects().length)`;
    const topic = locator('[aria-label="Describe a topic to research"]');
    const researchSubmit = `[...document.querySelectorAll("button:not([role=tab])")].find(b=>b.innerText.trim()==="Research"&&b.getClientRects().length&&!b.disabled)`;
    const openResearch = async () => {
      await click(researchTab, "Research mode");
      await until(
        () => evaluate(`!!(${topic})`),
        "actual research topic input",
      );
    };
    // Agent/Research is now reached via the shared top toolbar AI Chat toggle,
    // rather than a Tools menu row. Exercise its visible, accessible state.
    const agentChat = locator('button[aria-label="AI Chat"]');
    await until(
      () =>
        evaluate(
          `(${agentChat})?.getAttribute("aria-expanded")==="false"&&(${agentChat})?.getAttribute("aria-pressed")==="false"`,
        ),
      "closed repository AI Chat",
    );
    await click(agentChat, "repository AI Chat");
    await until(
      () =>
        evaluate(
          `(${agentChat})?.getAttribute("aria-expanded")==="true"&&(${agentChat})?.getAttribute("aria-pressed")==="true"`,
        ),
      "selected repository AI Chat",
    );
    await openResearch();
    await fill(topic, "Fixture investigation");
    assert.equal((await calls("agent_session")).length, 0);
    await click(researchSubmit, "explicit research");
    await hasText("Fixture partial research");
    assert.equal((await calls("agent_session")).length, 1);
    await control("research-done");
    await hasText("Read-only result");
    assert.equal((await calls("research_save_report")).length, 0);
    await click(button("Save report"), "explicit report save");
    await hasText("Saved to");
    await until(
      () =>
        evaluate(
          'document.body?.textContent.includes(".gitdesktop/research/fixture-report.md")',
        ),
      "exact visible saved report path",
    );
    assert.equal((await calls("research_save_report")).length, 1);
    await click(button("Back"), "back to Agent surface");
    await openResearch();
    await fill(topic, "Fixture failure");
    await click(researchSubmit, "explicit research failure");
    await hasText("Fixture partial research");
    assert.equal((await calls("agent_session")).length, 2);
    await control("research-error");
    await hasText("Fixture research denied");
    assert.equal(await evaluate(`!!(${button("Save report")})`), false);
    assert.equal((await calls("research_save_report")).length, 1);
    await click(button("Back"), "back from failure");
    await openResearch();
    await fill(topic, "Fixture cancel");
    await click(researchSubmit, "explicit cancellable research");
    await hasText("Fixture partial research");
    assert.equal((await calls("agent_session")).length, 3);
    await click(button("Stop"), "stop exact research");
    await until(
      async () => (await calls("agent_review_cancel")).length === 1,
      "exact research stop IPC",
    );
    assert.equal(
      (await calls("agent_review_cancel"))[0].reviewId,
      (await calls("agent_session"))[2].sessionId,
    );
    await control("research-late-done");
    await hasText("Stopped");
    assert.equal(await evaluate(`!!(${button("Save report")})`), false);
    assert.doesNotMatch(
      (await state()).text,
      /Must not restore cancelled report/,
    );
    assert.equal((await calls("research_save_report")).length, 1);
    await clean();
    evidence(
      "GE-INT-003",
      "research-explicit-readonly-stream-save-and-failure-no-write",
      "light",
    );

    await tool("Findings");
    await hasText("No pipelines on feat/nav yet — showing master.");
    await hasText("From pipeline #12");
    await hasText("failed");
    await hasText("Fixture partial: one report could not be parsed.");
    await hasText(
      "Your GitLab sign-in can't read this project's job artifacts.",
    );
    await hasText("The reports from this pipeline have expired.");
    assert.doesNotMatch(
      (await state()).text,
      /No secrets detected in this pipeline|No code quality findings in this pipeline/,
    );
    assert.deepEqual(
      (await calls("forge_gl_pipeline_findings")).map((r) => [
        r.repoPath,
        r.limit,
      ]),
      [[repo, 100]],
    );
    await click(
      rowContains("fixture scanner.ts"),
      "critical finding from pipeline",
    );
    await hasText("Synthetic analyzer result from exact pipeline revision");
    await hasText("Fixture SAST scanner");
    await click(button("View file on GitLab"), "exact historical finding file");
    await until(
      async () => (await calls("plugin:opener|open_url")).length === 1,
      "exact blob opener",
    );
    assert.equal(
      (await calls("plugin:opener|open_url"))[0].url,
      project + "/-/blob/" + "c".repeat(40) + "/src/fixture%20scanner.ts#L7",
    );
    await clean();
    evidence(
      "GE-INT-004",
      "gitlab-artifact-findings-fallback-failed-source-partial-forbidden-expired-exact-blob",
      "light",
    );

    await click(
      containsButton("Load 100 more"),
      "expand findings report limit",
    );
    await until(
      async () =>
        (await calls("forge_gl_pipeline_findings")).some(
          (r) => r.limit === 200,
        ),
      "expanded read limit",
    );
    await hasText("later.ts");
    assert.equal(
      await evaluate(
        '[...document.querySelectorAll("[data-row]")].filter(x=>x.innerText.includes("fixture scanner.ts")).length',
      ),
      1,
    );
    await control("findings-fail");
    await click(
      locator('[aria-label="Refresh findings"]'),
      "refresh findings failure",
    );
    await until(
      () =>
        evaluate(
          'document.body.innerText.includes("Synthetic findings fetch unavailable")||document.body.innerText.includes("showing the last loaded")||document.body.innerText.includes("refresh findings")',
        ),
      "degraded findings notice",
    );
    await hasText("later.ts");
    await control("findings-ok");
    await click(
      locator('[aria-label="Refresh findings"]'),
      "refresh findings recovery",
    );
    await until(
      () =>
        evaluate(
          '!document.body.innerText.includes("Synthetic findings fetch unavailable")&&!document.body.innerText.includes("showing the last loaded")',
        ),
      "findings recovery",
    );
    await clean();
    evidence(
      "GE-INT-004",
      "findings-pagination-grows-single-pipeline-limit-and-refresh-failure-keeps-loaded-rows",
      "light",
    );

    await tool("Code TODOs");
    await hasText("Fixture inspect state");
    await hasText("Fixture preserve exact source");
    await click(row("src/fixture.ts:2"), "exact TODO source row");
    await hasText("Fixture author");
    await hasText("const first = true;");
    assert.ok(
      (await calls("git_blame")).some(
        (x) =>
          x.repoPath === repo && x.path === "src/fixture.ts" && x.rev === null,
      ),
    );
    // Initial and narrowed queries have distinct keys. Absence of FIXME
    // alone can mean a loading skeleton (observed in hosted attempt 1).
    // Hold the synthetic response so this race is deterministic, then require
    // the exact positive and negative rows from a settled real list.
    const todoRowsSettled = (degraded) =>
      evaluate(`(() => {
        const list = document.querySelector('[role="listbox"][aria-label="Code TODOs"]');
        const rows = [...(list?.querySelectorAll('[data-row]') ?? [])];
        const expected = [
          ["src/fixture.ts:2", "Fixture inspect state"],
          ["src/other.ts:1", "Fixture another source"],
        ];
        const chip = ${button("FIXME")};
        const rescan = document.querySelector('[aria-label="Rescan for TODOs"]');
        const notice = document.body?.innerText.includes("Couldn't rescan for TODOs — showing the last loaded results.");
        return !!list && !!chip && chip.getAttribute("aria-pressed") === "false" &&
          !!rescan && !rescan.disabled && rescan.getAttribute("aria-disabled") !== "true" &&
          rows.length === expected.length &&
          expected.every(([id, text]) => rows.some(r => r.dataset.row === id && r.innerText.includes(text))) &&
          !rows.some(r => r.dataset.row === "src/fixture.ts:3" || r.innerText.includes("Fixture preserve exact source")) &&
          notice === ${JSON.stringify(degraded)};
      })()`);
    const hasNarrowedScanAfter = async (count) =>
      (await calls("git_todo_scan"))
        .slice(count)
        .some(
          (x) =>
            x.repoPath === repo &&
            x.maxHits === 2000 &&
            JSON.stringify(x.markers) ===
              JSON.stringify(["TODO", "HACK", "BUG", "XXX"]),
        );
    const beforeNarrow = (await calls("git_todo_scan")).length;
    await control("todo-narrow-hold");
    await click(button("FIXME"), "remove FIXME marker from scan");
    await until(
      async () =>
        (await hasNarrowedScanAfter(beforeNarrow)) &&
        (await evaluate(
          'document.documentElement.dataset.fixtureNarrowedTodoPending === "true"',
        )),
      "exact narrowed backend scan held before response",
    );
    // Diagnostic observation, not a requirement that other valid future
    // implementations must unmount old rows while awaiting the new scan.
    console.log(
      "TODO narrowed scan pending; old negative-only exclusion and retained row",
      await evaluate(
        `({ excluded: !([...document.querySelectorAll("[data-row]")].some(x=>x.innerText.includes("Fixture preserve exact source"))), retained: !!(${row("src/fixture.ts:2")}) })`,
      ),
      "settled predicate",
      await todoRowsSettled(false),
    );
    await control("todo-narrow-release");
    await until(
      () => todoRowsSettled(false),
      "settled exact narrowed TODO and BUG rows, FIXME excluded",
    );
    const beforeFailure = (await calls("git_todo_scan")).length;
    await control("todo-fail");
    await click(locator('[aria-label="Rescan for TODOs"]'), "rescan failure");
    await until(
      async () =>
        (await hasNarrowedScanAfter(beforeFailure)) &&
        (await todoRowsSettled(true)),
      "failed exact narrowed rescan retains both rows with degraded notice",
    );
    const beforeRecovery = (await calls("git_todo_scan")).length;
    await control("todo-ok");
    await click(locator('[aria-label="Rescan for TODOs"]'), "rescan recovery");
    await until(
      async () =>
        (await hasNarrowedScanAfter(beforeRecovery)) &&
        (await todoRowsSettled(false)),
      "successful TODO rescan restores exact narrowed rows with no degraded notice",
    );
    await clean();
    evidence(
      "GE-INT-004",
      "code-todo-marker-scopes-native-read-exact-blame-and-degraded-rescan",
      "light",
    );

    await click(button("Actions"), "Actions tab");
    await hasText("Fixture failed pipeline");
    await hasText("Fixture running pipeline");
    await click(containsButton("Load more"), "next CI page");
    await hasText("Fixture successful pipeline");
    assert.equal(
      await evaluate(`document.querySelectorAll('[data-row="101"]').length`),
      1,
    );
    assert.doesNotMatch(
      (await state()).text,
      /Fixture stale duplicate should not render/,
    );
    assert.ok(
      (await calls("forge_ci_run_page")).some(
        (x) => x.page === 2 && x.repoPath === repo,
      ),
    );
    await click(row("102"), "running pipeline");
    await hasText("Fixture running job");
    await hasText("Logs appear here when this job finishes.");
    assert.equal((await calls("forge_ci_job_logs")).length, 0);
    await click(row("101"), "failed pipeline");
    await hasText("Fixture failed lint job");
    await click(button("Show logs"), "open archived job log");
    await hasText("Synthetic job logs expired");
    assert.ok(
      (await calls("forge_ci_job_logs")).every(
        (x) => x.jobId === "9007199254740993" && x.repoPath === repo,
      ),
    );
    await control("logs-ok");
    await click(button("Retry"), "retry archived logs");
    await hasText("Fixture exact archived lint log");
    await clean();
    evidence(
      "GE-INT-004",
      "ci-pipeline-pagination-dedup-running-job-no-log-read-exact-archived-job-id-retry",
      "light",
    );

    assert.equal((await calls("forge_ci_dispatch")).length, 0);
    await runDialog();
    await click(dialogButton("Cancel"), "cancel pipeline execution");
    await until(
      () => evaluate("!document.querySelector('[role=\"dialog\"]')"),
      "pipeline cancel closed",
    );
    assert.equal((await calls("forge_ci_dispatch")).length, 0);
    await runDialog();
    await fill(
      locator('[role="dialog"] input[placeholder="main"]'),
      "fixture-branch",
    );
    await click(button("Add variable"), "add pipeline variable");
    await fill(
      locator('[role="dialog"] input[aria-label="Variable name"]'),
      "FIXTURE_FLAG",
    );
    await fill(
      locator('[role="dialog"] input[aria-label="Value for FIXTURE_FLAG"]'),
      "read-demo",
    );
    await click(
      dialogButton("Run pipeline"),
      "explicit pipeline run confirmation",
    );
    await until(
      async () => (await calls("forge_ci_dispatch")).length === 1,
      "exact synthetic dispatch",
    );
    assert.deepEqual((await calls("forge_ci_dispatch"))[0], {
      command: "forge_ci_dispatch",
      repoPath: repo,
      workflow: "",
      gitRef: "fixture-branch",
      inputs: { FIXTURE_FLAG: "read-demo" },
    });
    await hasText("Pipeline started");
    await hasText("Fixture dispatched pipeline");
    assert.equal((await calls("forge_ci_dispatch")).length, 1);
    await clean();
    evidence(
      "GE-INT-003",
      "pipeline-command-cancel-and-explicit-exact-ref-variables-dispatch-synthetic-result",
      "light",
    );
    // Actual local PR command palette pathway: cancel and stale target refusal
    // must not claim or run, then exactly one deliberate local delivery.
    await click(button("Merge Requests"), "actual Merge Requests tab");
    await click(
      rowContains("Fixture local PR"),
      "select exact fixture local PR",
    );
    const openRunAutomation = async () => {
      await key("k", "KeyK", 75, 2);
      await fill(
        locator('[aria-label="Search commands"]'),
        "Run automations on this pull request",
      );
      await click(
        containsButton("Run automations on this pull request"),
        "actual command palette run automation",
      );
      await until(
        async () =>
          ((await dialog()) ?? "").includes(
            "Run automations on this pull request?",
          ) &&
          ((await dialog()) ?? "").includes("Fixture local PR") &&
          ((await dialog()) ?? "").includes(
            "The result is posted as a comment",
          ),
        "exact review and delivery confirmation",
      );
    };
    await openRunAutomation();
    await click(dialogButton("Cancel"), "cancel explicit automation");
    await until(
      () => evaluate(`!document.querySelector('[role="dialog"]')`),
      "cancel closed",
    );
    assert.equal((await calls("claim_automation_run")).length, 0);
    assert.equal((await calls("agent_review")).length, 0);
    assert.equal((await calls("fixture_local_pr_write")).length, 0);
    await openRunAutomation();
    await control("automation-delete-target");
    await click(dialogButton("Run"), "confirm stale target");
    await hasText("This pull request no longer exists.");
    assert.equal((await calls("claim_automation_run")).length, 0);
    assert.equal((await calls("agent_review")).length, 0);
    assert.equal((await calls("fixture_local_pr_write")).length, 0);
    await control("automation-restore-target");
    await openRunAutomation();
    await click(dialogButton("Run"), "confirm exact current target");
    await hasText(
      "Fixture review did not identify a bug in the supplied change.",
    );
    assert.equal((await calls("claim_automation_run")).length, 1);
    assert.equal((await calls("agent_review")).length, 1);
    await until(
      async () =>
        (await calls("fixture_local_pr_write")).some(
          (x) =>
            Array.isArray(x.value) &&
            x.value.some(
              (p) =>
                p.id === "fixture-local-pr" &&
                p.comments.length === 1 &&
                JSON.stringify(p.comments).includes(
                  "Fixture review did not identify a bug",
                ),
            ) &&
            x.value.some(
              (p) => p.id === "fixture-other-pr" && p.comments.length === 0,
            ),
        ),
      "exact local PR comment and unrelated PR untouched",
    );
    await tool("Automation history…");
    await hasText("Posted as a comment");
    await until(
      async () =>
        (await calls("fixture_automation_history_write")).some(
          (x) =>
            Array.isArray(x.value) &&
            x.value.some(
              (p) =>
                p.targetKind === "local" &&
                p.ref === "fixture-local-pr" &&
                p.title === "Fixture local PR" &&
                p.headSha === "a".repeat(40) &&
                p.trigger === "run-now" &&
                p.outcomes.some((o) => o.code === "delivered"),
            ),
        ),
      "exact delivered local automation history",
    );
    assert.equal((await calls("claim_automation_run")).length, 1);
    assert.equal((await calls("agent_review")).length, 1);
    await clean();
    evidence(
      "GE-INT-003",
      "automation-explicit-confirm-cancel-stale-target-and-exact-local-delivery",
      "light",
    );
    console.log("Repository Tools integration renderer journey passed");
  } catch (e) {
    console.error(JSON.stringify(await state(), null, 2));
    if (process.env.GE_TOOLS_INT_FAILURE_SCREENSHOT) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        process.env.GE_TOOLS_INT_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    }
    throw e;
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
