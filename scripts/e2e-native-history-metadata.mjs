// Real native History/Tags/Compare/Blame journey after file-only Clone. Seed
// real local Git revisions before the actual user interaction; every read
// must retain exact checkout/index/refs and no mock IPC or external network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  fixtureFile,
  guardedSecondRepo,
} from "./e2e-native-git-gap-fixtures.mjs";
import { fixtureProcesses } from "./e2e-native-profile-restart.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";

export function seedHistoryMetadata(args) {
  const f = guardedSecondRepo(args);
  const old = f.snapshot();
  const historical =
    "Synthetic independent clone proof\nNativeHistoricalLine\n";
  writeFileSync(f.file, historical);
  f.g("add", "--", fixtureFile);
  f.g(
    "commit",
    "-m",
    "Native exact deep revision",
    "-m",
    "Native deep revision distinct body",
  );
  const deep = f.g("rev-parse", "HEAD");
  // 201 newer objects make this target provably outside the default 200-page.
  for (let n = 0; n < 201; n++)
    f.g("commit", "--allow-empty", "-m", "Native pagination entry " + n);
  f.g("tag", "native-history-tag", deep);
  f.g("branch", "native-compare-base");
  const latest =
    "Synthetic independent clone proof\nNativeHistoricalLine\nNativeNewestLine\n";
  writeFileSync(f.file, latest);
  f.g("add", "--", fixtureFile);
  f.g("commit", "-m", "Native newest exact revision");
  const current = f.snapshot();
  assert.equal(f.g("rev-list", "--count", deep + "..HEAD"), "202");
  assert.equal(f.g("rev-parse", "native-history-tag^{commit}"), deep);
  assert.equal(
    f.g("rev-list", "--left-right", "--count", "native-compare-base...main"),
    "0\t1",
  );
  assert.equal(f.g("show", deep + ":" + fixtureFile), historical.trimEnd());
  const protect = () => {
    f.guard();
    assert.deepEqual(f.snapshot(), current);
  };
  protect();
  return { ...f, deep, old, current, historical, latest, protect };
}

const enabled = ' and not(@disabled) and not(@aria-disabled="true")';
const filter =
  'input[placeholder="Filter loaded commits, or search all history"]';
export async function testNativeHistoryMetadata(args) {
  assertSupplementalIsolation();
  const { api, dom, until, repo, out, record } = args;
  const f = seedHistoryMetadata({
    root: path.join(process.env.GE_NATIVE_DIR, "home"),
    repo,
  });
  const active = () =>
    dom(
      "return document.querySelector(" +
        JSON.stringify(
          "[data-work-tab=" +
            JSON.stringify(JSON.stringify(["repository", f.target])) +
            "]",
        ) +
        ")?.getAttribute('aria-selected')==='true'",
    );
  const click = createNativeClick({
    api,
    dom,
    until,
    guard: f.protect,
    label: "native history metadata",
  });
  const css = (s) => click("css selector", s);
  const text = (s) =>
    click(
      "xpath",
      "//button[normalize-space(.)=" + JSON.stringify(s) + enabled + "]",
    );
  const menu = (s) =>
    click(
      "xpath",
      '//*[@role="menuitem" and normalize-space(.)=' + JSON.stringify(s) + "]",
    );
  const root = realpathSync(process.env.GE_NATIVE_DIR),
    bin = realpathSync(process.env.GE_NATIVE_BIN);
  const xd = (...args) => {
    const r = spawnSync("xdotool", args, { encoding: "utf8", timeout: 10000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const guardInput = async () => {
    f.protect();
    const owned = fixtureProcesses({ root, bin });
    assert.equal(owned.length, 1);
    assert.equal(await dom("return document.hasFocus()"), true);
    assert.equal(xd("getwindowpid", xd("getactivewindow")), owned[0].pid);
  };
  const key = async (...keys) => {
    await guardInput();
    xd("key", "--clearmodifiers", ...keys);
  };
  const clear = async (s) => {
    await css(s);
    await key("ctrl+a");
    await until(
      () =>
        dom(
          "const n=document.querySelector(" +
            JSON.stringify(s) +
            ");return n===document.activeElement&&n.selectionStart===0&&n.selectionEnd===n.value.length",
        ),
      "exact focused history input selection",
    );
    await key("BackSpace");
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(s) +
            ")?.value===''",
        ),
      "actual cleared input",
    );
  };
  const input = async (s, value) => {
    await css(s);
    await guardInput();
    assert.equal(
      await dom(
        "const n=document.querySelector(" +
          JSON.stringify(s) +
          ");return !!n&&n===document.activeElement&&n.value===''",
      ),
      true,
      "Exact focused empty history field required",
    );
    // Actual run #70 received lowercase "native..." when the W3C value
    // command was asked for uppercase "Native...". Use the already verified
    // real X11 text path with the exact owned WebView/field, not DOM mutation.
    xd("type", "--clearmodifiers", "--", value);
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(s) +
            ")?.value===" +
            JSON.stringify(value),
        ),
      "exact entered native history query",
    );
  };
  const tool = async (label) => {
    await css('button[aria-label="Repository tools"]');
    await input('input[aria-label="Find a tool"]', label);
    // Tool rows also render keyboard shortcut text (observed #76 Tags
    // Ctrl+8). Match the actual exact label span inside its real item,
    // never require the whole row to equal the title.
    await click(
      "xpath",
      "//*[@data-slot='dropdown-menu-item'][.//span[normalize-space(.)=" +
        JSON.stringify(label) +
        "]]",
    );
  };
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    );
    writeFileSync(path.join(out, "native-history-" + name + ".png"), png);
  };
  const clipboardRead = () =>
    spawnSync("xclip", ["-selection", "clipboard", "-o"], {
      encoding: "utf8",
      timeout: 10000,
    });
  const clipboardSeed = () => {
    const sentinel = "native-history-" + randomUUID();
    const r = spawnSync("xclip", ["-selection", "clipboard", "-i"], {
      input: sentinel,
      stdio: ["pipe", "ignore", "ignore"],
      timeout: 10000,
    });
    assert.equal(r.status, 0);
    assert.equal(clipboardRead().stdout, sentinel);
  };
  await css(
    "[data-work-tab=" +
      JSON.stringify(JSON.stringify(["repository", f.target])) +
      "]",
  );
  await until(active, "actual synthetic clone tab exact selected");
  await text("View history");
  await until(
    () =>
      dom("return !!document.querySelector(" + JSON.stringify(filter) + ")"),
    "actual History surface",
  );
  const deepRow = "[data-hash=" + JSON.stringify(f.deep) + "]";
  assert.equal(
    await dom(
      "return !!document.querySelector(" + JSON.stringify(deepRow) + ")",
    ),
    false,
  );
  const prefix = f.deep.slice(0, 9);
  await input(filter, prefix);
  // XPath string literals cannot use JSON's backslash-escaped embedded quotes.
  assert.match(prefix, /^[0-9a-f]+$/);
  await click(
    "xpath",
    "//button[normalize-space(.)='Search all history for \"" +
      prefix +
      "\"'" +
      enabled +
      "]",
  );
  await until(
    () =>
      dom(
        "return document.querySelector(" +
          JSON.stringify(deepRow) +
          ")?.innerText.includes('Native exact deep revision')",
      ),
    "actual full-history prefix finds exact off-page SHA",
  );
  await css(deepRow);
  await until(
    () =>
      dom(
        "const n=document.querySelector('[aria-label=\"Commit details\"]');return !!n&&n.innerText.includes('Native exact deep revision')&&n.innerText.includes('Native deep revision distinct body')",
      ),
    "actual historical commit details exact",
  );
  clipboardSeed();
  await css('button[aria-label="Copy commit SHA"]');
  await until(() => {
    const r = clipboardRead();
    return r.status === 0 && r.stdout === f.deep;
  }, "actual OS clipboard exact immutable SHA");
  await css(
    "button.ge-history-file[title=" + JSON.stringify(fixtureFile) + "]",
  );
  await until(
    () =>
      dom(
        "return document.querySelector('[data-mr-review-scroller]')?.innerText.includes('NativeHistoricalLine')",
      ),
    "actual deep file Diff exact historical bytes",
  );
  assert.equal(
    await dom(
      "return document.querySelector('[data-mr-review-scroller]')?.innerText.includes('NativeNewestLine')",
    ),
    false,
  );
  f.protect();
  await shot("deep-copy");
  record(
    "GE-GIT-005",
    "actual native History full-prefix search finds exact off-page SHA, copy native clipboard exact full SHA and historical file Diff",
    { deep: f.deep, newer: 202, head: f.current.head, gitUnchanged: true },
  );
  const historicalFile =
    "button[data-path=" + JSON.stringify(fixtureFile) + "]";
  const id = await css(historicalFile);
  f.protect();
  await api("POST", "/actions", {
    actions: [
      {
        type: "pointer",
        id: "native-history-blame",
        parameters: { pointerType: "mouse" },
        actions: [
          {
            type: "pointerMove",
            duration: 0,
            origin: { "element-6066-11e4-a52e-4f735466cecf": id },
            x: 0,
            y: 0,
          },
          { type: "pointerDown", button: 2 },
          { type: "pointerUp", button: 2 },
        ],
      },
    ],
  });
  await api("DELETE", "/actions");
  await menu("Blame…");
  await until(
    () =>
      dom(
        "const d=[...document.querySelectorAll('[role=dialog]')].find(n=>n.innerText.includes(" +
          JSON.stringify("Blame: " + fixtureFile + " @ " + f.deep.slice(0, 7)) +
          "));return !!d&&d.innerText.includes('NativeHistoricalLine')&&!d.innerText.includes('NativeNewestLine')",
      ),
    "actual exact historical Blame",
  );
  f.protect();
  await shot("blame");
  await key("Escape");
  await until(
    () =>
      dom(
        "return ![...document.querySelectorAll('[role=dialog]')].some(n=>n.innerText.includes(" +
          JSON.stringify("Blame: " + fixtureFile) +
          "))&&document.querySelector('[data-mr-review-scroller]')?.innerText.includes('NativeHistoricalLine')",
      ),
    "actual Blame closes preserving historical Diff",
  );
  record(
    "GE-GIT-005",
    "actual native historical Blame exact selected revision excludes latest-only content and returns to unchanged Diff",
    { deep: f.deep, gitUnchanged: true },
  );
  await clear(filter);
  // Actual native scroll, scoped to the currently focused History list; no
  // document scroll injection or fabricated loaded count.
  await until(
    () =>
      dom(
        "return [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Load more (200 loaded)')",
      ),
    "actual next-page control",
  );
  const loc = await api("POST", "/element", {
    using: "xpath",
    value: '//button[normalize-space(.)="Load more (200 loaded)"]',
  });
  const loadId = loc?.["element-6066-11e4-a52e-4f735466cecf"];
  assert.ok(loadId);
  f.protect();
  await api("POST", "/element/" + loadId + "/click", {}); // WebDriver scrolls real element into view.
  await until(
    () =>
      dom(
        "return ![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Load more (200 loaded)')",
      ),
    "actual next page completed",
  );
  await input(filter, "Native exact deep revision");
  await until(
    () =>
      dom(
        "return document.querySelector(" +
          JSON.stringify(deepRow) +
          ")?.innerText.includes('Native exact deep revision')",
      ),
    "actual appended local History filter exact commit",
  );
  f.protect();
  await shot("page");
  record(
    "GE-GIT-005",
    "actual native History Load more then exact local filter finds previously off-page commit",
    { deep: f.deep, gitUnchanged: true },
  );
  await tool("Tags");
  const tag = '[data-row="native-history-tag"]',
    tf = 'input[aria-label="Filter tags"]';
  await until(
    () => dom("return !!document.querySelector(" + JSON.stringify(tf) + ")"),
    "actual Tags surface",
  );
  await input(tf, "native-history-tag");
  await until(
    () =>
      dom(
        "return !!document.querySelector(" +
          JSON.stringify(tag + ' [title="' + f.deep + '"]') +
          ")",
      ),
    "actual precise tag target SHA",
  );
  await css(tag);
  await clear(tf);
  await until(
    () =>
      dom(
        "return document.querySelector(" +
          JSON.stringify(tag) +
          ")?.classList.contains('bg-accent')",
      ),
    "tag retains exact selection after filter",
  );
  f.protect();
  await shot("tag");
  record(
    "GE-GIT-005",
    "actual native Tags filter exact historical tag target SHA and selected row persists",
    { tag: "native-history-tag", deep: f.deep, gitUnchanged: true },
  );
  await tool("Compare");
  await css('[aria-label="Compare with branch"]');
  await input('input[placeholder="Filter branches…"]', "native-compare-base");
  await click(
    "xpath",
    '//*[@data-slot="combobox-item"][.//span[normalize-space(.)="native-compare-base"]]',
  );
  await until(
    () =>
      dom(
        "const b=document.querySelector('[aria-label=\"Compare with branch\"]');const list=document.querySelector('[role=listbox][aria-label=\"Compare selection\"]');return b?.innerText.trim()==='native-compare-base'&&list?.innerText.includes('1 ahead')&&list?.innerText.includes('Native newest exact revision')",
      ),
    "actual native local branch compare exact one-commit divergence",
  );
  f.protect();
  await shot("compare");
  record(
    "GE-GIT-005",
    "actual native Compare selects exact local branch and displays independent Git one-ahead commit",
    {
      base: f.g("rev-parse", "native-compare-base"),
      head: f.current.head,
      gitUnchanged: true,
    },
  );
}
