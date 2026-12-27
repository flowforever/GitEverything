import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  nativeDiffPointer,
  seedNativeDiffFixture,
  snapshotDiffFixture,
} from "./e2e-native-diff.mjs";

function git(repo, ...args) {
  const result = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
      ),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_ALLOW_PROTOCOL: "file",
    },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
function setup(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-native-diff-policy-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const originalRepo = path.join(root, "FixtureCheckout");
  mkdirSync(originalRepo);
  git(originalRepo, "init", "-b", "main", "--template=");
  git(originalRepo, "config", "user.name", "test");
  git(originalRepo, "config", "user.email", "test@example.invalid");
  git(originalRepo, "config", "commit.gpgsign", "false");
  writeFileSync(path.join(originalRepo, "e2e-file.txt"), "base\n");
  git(originalRepo, "add", "--", "e2e-file.txt");
  git(originalRepo, "commit", "-m", "original test fixture");
  writeFileSync(path.join(originalRepo, "e2e-file.txt"), "base\nchanged\n");
  return { root, originalRepo };
}

test("native Diff seed produces independent exact two-hunk working comparison without changing original one-line stage/commit checkout", (t) => {
  const args = setup(t);
  const before = snapshotDiffFixture(args.originalRepo);
  const fixture = seedNativeDiffFixture(args);
  const { repo, baseline, invariant } = fixture;
  assert.notEqual(repo, args.originalRepo);
  assert.deepEqual(snapshotDiffFixture(args.originalRepo), before);
  assert.equal(baseline.status, " M a.txt\0 M b.txt\0");
  assert.equal(baseline.remote, "");
  const hunks = git(repo, "diff", "--unified=0", "--", "a.txt")
    .split("\n")
    .filter((l) => l.startsWith("@@ "));
  assert.match(hunks[0], /^@@ -4 \+4 @@/);
  assert.match(hunks[1], /^@@ -28 \+28 @@/);
  assert.equal(git(repo, "diff", "--cached", "--name-only"), "");
  invariant();
  assert.throws(() => seedNativeDiffFixture(args), /Refuse to overwrite/);
});
test("native Diff read-only invariant detects working bytes, index and HEAD mutations independently", (t) => {
  const args = setup(t);
  const fixture = seedNativeDiffFixture(args);
  const { repo, invariant } = fixture;
  const file = path.join(repo, "a.txt");
  const before = git(repo, "show", "HEAD:a.txt");
  writeFileSync(file, before);
  assert.throws(invariant, /Diff inspection cannot mutate/);
  git(repo, "checkout", "--", "a.txt");
  // Restore a known modified version, then stage it; HEAD remains unchanged.
  const current = git(repo, "show", "HEAD:a.txt")
    .replace("OLD_a_04_VALUE", "NEW_a_04_VALUE")
    .replace("OLD_a_28_VALUE", "NEW_a_28_VALUE");
  writeFileSync(file, current);
  invariant();
  git(repo, "add", "--", "a.txt");
  assert.throws(invariant, /Diff inspection cannot mutate/);
  git(repo, "commit", "-m", "negative control");
  assert.throws(invariant, /Diff inspection cannot mutate/);
});
test("native Diff seed refuses a checkout identity outside the selected synthetic FixtureCheckout", (t) => {
  const { root, originalRepo } = setup(t);
  const outside = path.join(root, "alternate");
  mkdirSync(outside);
  assert.throws(() => seedNativeDiffFixture({ root, originalRepo: outside }));
  assert.equal(snapshotDiffFixture(originalRepo).status, " M e2e-file.txt\0");
});
test("native pointer payload is a genuine WebDriver viewport move and one button press/release; rejects invalid or negative coordinates", () => {
  const payload = nativeDiffPointer(105, 220);
  assert.deepEqual(payload.actions[0].actions, [
    { type: "pointerMove", duration: 0, origin: "viewport", x: 105, y: 220 },
    { type: "pointerDown", button: 0 },
    { type: "pointerUp", button: 0 },
  ]);
  for (const point of [
    [-1, 0],
    [0, -1],
    [1.1, 2],
    [NaN, 3],
  ])
    assert.throws(() => nativeDiffPointer(...point));
});

// The generic installless Node guard runs without dependencies. The E2E
// catalog and native fixture guard jobs install exact locked dependencies
// and require execution; a missing/broken installed dependency cannot pass.
let jsdomPath;
try {
  jsdomPath = import.meta.resolve("jsdom");
} catch (error) {
  if (process.env.GE_E2E_EXPECT_DEPS === "1" || error.code !== "ERR_MODULE_NOT_FOUND") throw error;
}
const JSDOM = jsdomPath ? (await import(jsdomPath)).JSDOM : undefined;
const domTest = (title, fn) => test(title, {skip: JSDOM ? false : "installless guard; E2E catalog enforces installed DOM tests"}, fn);
import {
  nativeDiffOptionsLocator,
  nativeDiffToolbarReady,
  openNativeDiffOptions,
} from "./e2e-native-diff-toolbar.mjs";

const header =
  '<header data-review-file-header><div class="review-continuous-header-controls"><button aria-label="Diff options">options</button></div></header>';
const shell = (file = "a.txt", staging = "unstaged") =>
  '<div data-local-diff-shell="true" data-repo-search-staging="' +
  staging +
  '" ' +
  (file ? 'data-diff-file-path="' + file + '"' : "") +
  "></div>";
const continuous = (file = "a.txt", staging = "unstaged", active = true) =>
  '<section data-flow-current="' +
  active +
  '">' +
  header +
  shell(file, staging) +
  "</section>";
const paged = (file = "a.txt", staging = "unstaged", active = true) =>
  '<div class="review-paged-frame"><div class="review-paged-sheet">' +
  header +
  '<div class="review-paged-viewport"><div><section data-flow-current="' +
  active +
  '">' +
  shell(file, staging) +
  "</section></div></div></div></div>";

function toolbarFixture(markup) {
  const window = new JSDOM(markup, { runScripts: "outside-only" }).window;
  for (const button of window.document.querySelectorAll("button")) {
    // Unit guard only: model a nonzero visible rectangle so the selector
    // predicate, not JSDOM's absence of layout, decides the match.
    button.getBoundingClientRect = () => ({ width: 20, height: 20 });
  }
  const evaluate = (code) => window.Function(code)();
  return { window, evaluate };
}
domTest("exact current toolbar locator covers actual header portal shape in paged and continuous review, unlike old body-descendant locator", () => {
  const locator = nativeDiffOptionsLocator("a.txt");
  for (const [markup, oldCount] of [
    [paged(), 0],
    [continuous(), 1],
  ]) {
    const { window, evaluate } = toolbarFixture(
      markup + continuous("b.txt", "unstaged", false),
    );
    assert.equal(
      window.document.querySelectorAll(
        '[data-flow-current="true"] button[aria-label^="Diff options"]',
      ).length,
      oldCount,
    );
    assert.equal(window.document.querySelectorAll(locator).length, 1);
    assert.equal(evaluate(nativeDiffToolbarReady(locator)), true);
    window.close();
  }
});

domTest("Diff toolbar guard rejects stale/fetching wrong path, staged side, invalid file, inert/hidden, disabled and ambiguous duplicate active controls", async () => {
  assert.throws(() => nativeDiffOptionsLocator("other.txt"));
  for (const markup of [
    paged("b.txt"),
    paged("a.txt", "staged"),
    paged("", "unstaged"),
    paged("a.txt", "unstaged", false),
    "<div inert>" + paged() + "</div>",
    '<div aria-hidden="true">' + paged() + "</div>",
    paged().replace("<button ", "<button disabled "),
    paged() + continuous(),
  ]) {
    const { window, evaluate } = toolbarFixture(markup);
    let clicks = 0;
    await assert.rejects(
      openNativeDiffOptions({
        file: "a.txt",
        dom: async (code) => evaluate(code),
        until: async (fn) => {
          assert.equal(await fn(), true);
        },
        sel: async () => {
          clicks++;
        },
      }),
    );
    assert.equal(clicks, 0);
    window.close();
  }
});

domTest("Diff toolbar dispatches only exact current file locator after read-only predicate; no global fallback", async () => {
  const { window, evaluate } = toolbarFixture(paged());
  const calls = [];
  await openNativeDiffOptions({
    file: "a.txt",
    dom: async (code) => {
      assert.ok(!code.includes(".click("));
      calls.push("observe");
      return evaluate(code);
    },
    until: async (fn) => {
      assert.equal(await fn(), true);
    },
    sel: async (locator) => {
      assert.equal(locator, nativeDiffOptionsLocator("a.txt"));
      calls.push("native click");
    },
  });
  assert.deepEqual(calls, ["observe", "native click"]);
  window.close();
});
