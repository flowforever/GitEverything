// Native hosted WKWebView smoke. All actual Git changes come from app GUI;
// the single local repo entry is a documented synthetic settings fixture.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { testNativeCommit } from "./e2e-native-commit.mjs";
import { testNativeStash } from "./e2e-native-stash.mjs";
import { testNativeWorktree } from "./e2e-native-worktree.mjs";
import { testNativeBranch } from "./e2e-native-branch.mjs";
import { testNativeSync } from "./e2e-native-sync.mjs";
import { sourceIdentity } from "./e2e-source-identity.mjs";

assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.env.RUNNER_OS, "macOS");
const phase = process.argv[2];
assert.ok(["fresh", "seeded", "continuation"].includes(phase));
const continuation = phase === "continuation";
if (continuation) assert.equal(process.env.GE_MAC_CROSS_SUCCESSOR_REUSE, "true");
const {
  GE_NATIVE_DIR: dir,
  GE_NATIVE_REPO: repo,
  GE_NATIVE_PROFILE: profile,
  GE_E2E_OUTPUT_DIR: out,
} = process.env;
assert.equal(repo, path.join(dir, "home", "FixtureCheckout"));
assert.equal(profile, path.join(dir, "profile"));
const instrumentation = JSON.parse(
  readFileSync(path.join(out, "test-instrumentation.json"), "utf8"),
);
const report = {
  schemaVersion: 1,
  platform: "macos",
  layer: "native",
  phase,
  scope:
    "actual WKWebView in test-instrumented binary; seeded repo in second phase; no native picker, signed-package or physical proof",
  sourceSha: process.env.GITHUB_SHA,
  githubRunId: process.env.GITHUB_RUN_ID,
  instrumentation,
  nativePicker: "not-tested",
  checks: [],
};
const sha = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" });
assert.equal(sha.status, 0);
assert.equal(sha.stdout.trim(), report.sourceSha);
report.sourceIdentity = sourceIdentity();
report.sourceTree = report.sourceIdentity.sourceTree;
assert.equal(report.sourceIdentity.sourceSha, report.sourceSha);
// For ordinary feature PR CI, record actual source relation without refusing
// new product code. Full baseline admission independently requires equivalence.
if (continuation) {
  const stage = JSON.parse(readFileSync(path.join(out, "current-mac-sealed-stage.json"), "utf8"));
  const producer = stage.manifest.producerSource;
  assert.equal(stage.source.sourceSha, report.sourceSha);
  assert.equal(stage.source.sourceTree, report.sourceTree);
  assert.equal(stage.source.run, Number(report.githubRunId));
  assert.equal(producer.sourceSha, "936937602941c8b015f76659630b84c67088dabc");
  assert.equal(producer.sourceTree, "bef1278599a29e6f87e5e27e45d4c1cccd6f9d5c");
  assert.equal(producer.sourceSha, process.env.GE_MAC_PRIOR_SOURCE);
  assert.equal(producer.run, 52674307561);
  assert.equal(stage.upload.artifactId, 18211087065);
  assert.equal(instrumentation.sourceSha, producer.sourceSha);
  assert.equal(instrumentation.sourceTree, producer.sourceTree);
  report.producerSource = producer;
  report.scope = "actual WKWebView remaining worktree/branch/sync checks against exact retained producer app; synthetic equivalent setup only; prior nine rows not repeated or newly credited";
} else {
  assert.equal(instrumentation.sourceSha, report.sourceSha);
}
assert.equal(instrumentation.instrumented, true);
assert.equal(instrumentation.existingPackageIdentitiesUnchanged, true);
assert.equal(instrumentation.runtimeMacDataStoreIdentity, true);
const webviewIdentity = readFileSync(
  path.join(out, "test-webview-id.txt"),
  "utf8",
).trim();
assert.match(webviewIdentity, /^[0-9a-f]{32}$/);
assert.equal(process.env.GE_NATIVE_WEBVIEW_ID, webviewIdentity);
assert.ok(
  readFileSync(path.join(out, `app-${phase}.log`), "utf8")
    .split(/\r?\n/)
    .includes(`GE_NATIVE_WEBVIEW_ID_APPLIED=${webviewIdentity}`),
);
report.runtimeMacDataStoreIdentityApplied = true;
const git = (...args) => {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const baseline = {
  head: git("rev-parse", "HEAD"),
  index: git("write-tree"),
  branch: git("branch", "--show-current"),
  file: readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
};
const assertContinuationFixture = () => {
  assert.deepEqual(baseline, {
    head: "ef8877d7321df8e9a8ba5fe11dd31daae9fa7250",
    index: "942bfc1855f0a2bfe7e278d7756d7149da45057d",
    branch: "main",
    file: "base\nchanged\n",
  });
  assert.equal(git("rev-parse", "HEAD"), baseline.head);
  assert.equal(git("rev-parse", "HEAD^{tree}"), baseline.index);
  assert.equal(git("write-tree"), baseline.index);
  assert.equal(git("rev-parse", "HEAD^"), "cadfe9e5698cb32c80f037811533b793f3404403");
  assert.equal(git("rev-list", "--count", "HEAD"), "2");
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(git("for-each-ref", "--format=%(refname)", "refs/heads"), "refs/heads/main");
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(git("stash", "list", "--format=%H"), "");
  assert.equal(git("remote"), "");
  assert.equal(git("worktree", "list", "--porcelain").split(/\r?\n/).filter((l) => l.startsWith("worktree ")).length, 1);
  assert.equal(readFileSync(path.join(repo, "e2e-file.txt"), "utf8"), baseline.file);
};
if (continuation) assertContinuationFixture();
const call = async (method, endpoint, body) => {
  const r = await fetch("http://127.0.0.1:4444" + endpoint, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(35000),
  });
  if (r.status === 204) return null;
  const j = await r.json();
  assert.ok(
    r.ok && !j.value?.error,
    "WebDriver " + method + " " + endpoint + ": " + JSON.stringify(j.value),
  );
  return j.value;
};
async function until(fn, label, timeout = 25000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (e) {
      last = e;
    }
    await delay(150);
  }
  throw new Error("Timed out: " + label + (last ? "; " + last.message : ""));
}
let session;
const record = (id, name, details) =>
  report.checks.push({ id, name, details, result: "passed" });
try {
  await until(
    async () => (await call("GET", "/status"))?.ready,
    "embedded macOS WebDriver",
  );
  const init = await call("POST", "/session", {
    capabilities: {
      alwaysMatch: {
        browserName: "tauri",
        "wdio:tauriServiceOptions": { windowLabel: "main" },
      },
    },
  });
  assert.ok(init.sessionId);
  session = init.sessionId;
  const api = (method, endpoint, body) =>
    call(method, "/session/" + session + endpoint, body);
  const dom = (script, args = []) =>
    api("POST", "/execute/sync", { script, args });
  const click = async (selector) => {
    const id = await until(
      async () =>
        (
          await api("POST", "/element", {
            using: "css selector",
            value: selector,
          })
        )?.["element-6066-11e4-a52e-4f735466cecf"],
      "element " + selector,
    );
    await api("POST", "/element/" + id + "/click", {});
  };
  const screenshot = async (name) => {
    const b = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      b.length > 1000 &&
        b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      "actual native PNG screenshot",
    );
    writeFileSync(path.join(out, name), b);
  };
  const readinessStarted = Date.now();
  report.readinessAttempts = [];
  await until(
    async () => {
      try {
        const ready = await dom(
          "return Boolean(window.__TAURI_INTERNALS__) && document.readyState === 'complete'",
        );
        report.readinessAttempts.push({
          elapsedMs: Date.now() - readinessStarted,
          ready: ready === true,
        });
        return ready === true;
      } catch (error) {
        const attempt = {
          elapsedMs: Date.now() - readinessStarted,
          ready: false,
          error: String(error.message),
        };
        report.readinessAttempts.push(attempt);
        console.warn(
          "WKWebView readiness probe failed",
          JSON.stringify(attempt),
        );
        throw error;
      }
    },
    "native WKWebView",
    // On hosted Intel, the first embedded execute can time out while the
    // native screenshot already shows the product UI. Retry only this
    // read-only readiness predicate within a bounded startup window.
    // Every actual GUI and Git assertion still must pass.
    120000,
  );
  // Read-only platform diagnostic: confirm actual resolver honors the isolated
  // configuration before accepting any fixture-store evidence.
  const resolved = await api("POST", "/execute/async", {
    script:
      "const done=arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",
    args: [],
  });
  assert.equal(typeof resolved, "string", JSON.stringify(resolved));
  assert.equal(realpathSync(resolved), realpathSync(profile));
  if (
    !(await dom(
      "return Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Open repository')",
    ))
  )
    await click('[data-work-tab="repositories"]');
  await until(
    () =>
      dom(
        "return Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Open repository'&&!b.disabled)",
      ),
    "Repositories UI",
  );
  if (phase === "fresh") {
    assert.equal(
      await dom("return document.querySelectorAll('[data-repo-path]').length"),
      0,
    );
    await screenshot("native-fresh.png");
    record("GE-APP-001", "real isolated fresh-profile WKWebView starts", {
      tauri: true,
      appDataIsolated: true,
      emptyRepoList: true,
    });
  } else {
    const selector =
      "[data-repo-path=" + JSON.stringify(repo) + '] [role="option"]';
    await until(
      () =>
        dom("return document.querySelectorAll(arguments[0]).length===1", [
          selector,
        ]),
      "exact fixture repository row",
    );
    await screenshot("native-repositories.png");
    await click(selector);
    if (continuation) {
      const expectedTab = JSON.stringify(["repository", repo]);
      await until(() => dom(`return [...document.querySelectorAll('[data-work-tab][role="tab"]')].some(b=>b.getAttribute("data-work-tab")===${JSON.stringify(expectedTab)}&&b.getAttribute("aria-selected")==="true"&&b.getClientRects().length>0)`), "exact active fixture repository tab");
      assertContinuationFixture();
      report.fixtureEquivalent = {
        setupOnly: true, priorRowsCredited: false, head: baseline.head,
        tree: baseline.index, parent: "cadfe9e5698cb32c80f037811533b793f3404403",
        branch: "main", file: baseline.file, clean: true, noRemote: true,
        noStash: true, primaryOnly: true, exactActiveRepo: true,
      };
      await testNativeWorktree({ api, dom, until, git, repo, out, record });
      await testNativeBranch({ api, dom, until, git, repo, out, record });
      await testNativeSync({ api, dom, until, repo, out, record });
    } else {
    await until(
      () =>
        dom(
          "return Boolean(document.querySelector('[data-row=\"unstaged:e2e-file.txt\"]'))",
        ),
      "real Changes row",
      35000,
    );
    assert.equal(git("rev-parse", "HEAD"), baseline.head);
    assert.equal(git("branch", "--show-current"), baseline.branch);
    record("GE-REP-001", "real Repositories card opens seeded local checkout", {
      nativePicker: false,
      branch: baseline.branch,
      headUnchanged: true,
    });
    await click('[data-row="unstaged:e2e-file.txt"]');
    await click('button[aria-label="Stage e2e-file.txt"]');
    await until(
      () => git("diff", "--cached", "--name-only") === "e2e-file.txt",
      "stage Git index",
    );
    assert.equal(git("show", ":e2e-file.txt"), "base\nchanged");
    assert.equal(git("rev-parse", "HEAD"), baseline.head);
    assert.equal(
      readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
      baseline.file,
    );
    assert.equal(git("branch", "--show-current"), baseline.branch);
    record("GE-GIT-001", "real macOS GUI Stage changes only index", {
      branchUnchanged: true,
      exactIndex: true,
      headUnchanged: true,
      workingFileUnchanged: true,
    });
    await until(
      () =>
        dom(
          "return Boolean(document.querySelector('[data-row=\"staged:e2e-file.txt\"]'))",
        ),
      "staged row",
    );
    await screenshot("native-staged.png");
    await click('[data-row="staged:e2e-file.txt"]');
    await click('button[aria-label="Unstage e2e-file.txt"]');
    await until(() => git("write-tree") === baseline.index, "index restored");
    assert.equal(
      readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
      baseline.file,
    );
    assert.equal(git("rev-parse", "HEAD"), baseline.head);
    assert.equal(git("branch", "--show-current"), baseline.branch);
    record(
      "GE-GIT-001",
      "real macOS GUI Unstage preserves working file and HEAD",
      {
        indexRestored: true,
        branchUnchanged: true,
        workingFileUnchanged: true,
        headUnchanged: true,
      },
    );
    await screenshot("native-changes.png");
    await testNativeCommit({
      api,
      dom,
      until,
      git,
      baseline,
      repo,
      out,
      record,
    });
    await testNativeStash({ api, dom, until, git, repo, out, record });
    await testNativeWorktree({ api, dom, until, git, repo, out, record });
    await testNativeBranch({ api, dom, until, git, repo, out, record });
    await testNativeSync({ api, dom, until, repo, out, record });
    }
  }
  report.outcome = "subchecks-passed";
} catch (e) {
  report.outcome = "failed";
  report.error = String(e.message);
  console.error(report.error);
  if (session)
    try {
      const shot = await call("GET", "/session/" + session + "/screenshot");
      if (typeof shot === "string")
        writeFileSync(
          path.join(out, "native-" + phase + "-failure.png"),
          Buffer.from(shot, "base64"),
        );
    } catch {}
  process.exitCode = 1;
} finally {
  report.completedAt = new Date().toISOString();
  writeFileSync(
    path.join(out, "native-" + phase + "-case-evidence.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  if (session) await call("DELETE", "/session/" + session).catch(() => {});
}
