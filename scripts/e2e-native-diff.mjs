// Hosted Linux WebKit candidate. Seed a second isolated checkout, never extend
// or rewrite the Stage/Unstage/Commit fixture. All tested interaction is native
// pointer/keyboard, with observations through read-only WebDriver DOM queries.
import assert from "node:assert/strict";
import { openNativeDiffOptions } from "./e2e-native-diff-toolbar.mjs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createNativeClick } from "./e2e-native-click.mjs";

export const DIFF_FIXTURE_NAME = "DiffFixture";
export const DIFF_FILES = ["a.txt", "b.txt"];
const FIRST = 4;
const SECOND = 28;
const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const isolatedGitEnvironment = () => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  ),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_ALLOW_PROTOCOL: "file",
  GIT_OPTIONAL_LOCKS: "0",
});
function gitAt(repo, ...args) {
  const r = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: isolatedGitEnvironment(),
    timeout: 10000,
  });
  assert.equal(r.status, 0, `Git fixture ${args[0]}: ${r.stderr}`);
  return r.stdout;
}
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function snapshotDiffFixture(repo) {
  const actual = realpathSync(repo);
  assert.equal(gitAt(actual, "rev-parse", "--show-toplevel").trim(), actual);
  const names = gitAt(
    actual,
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
  )
    .split("\0")
    .filter(Boolean);
  const files = Object.fromEntries(
    [...new Set(names)].sort().map((name) => {
      const file = path.join(actual, name);
      assert.equal(realpathSync(file), file, "No aliased fixture paths");
      assert.ok(file.startsWith(actual + path.sep));
      return [name, sha(readFileSync(file))];
    }),
  );
  return {
    head: gitAt(actual, "rev-parse", "HEAD").trim(),
    branch: gitAt(actual, "branch", "--show-current").trim(),
    index: gitAt(actual, "ls-files", "--stage", "-z"),
    workingDiff: sha(gitAt(actual, "diff", "--binary", "--no-ext-diff")),
    stagedDiff: sha(
      gitAt(actual, "diff", "--cached", "--binary", "--no-ext-diff"),
    ),
    status: gitAt(
      actual,
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
    ),
    remote: gitAt(actual, "remote", "-v"),
    files,
  };
}

export function seedNativeDiffFixture({ root, originalRepo }) {
  const actual = realpathSync(root);
  assert.equal(
    realpathSync(originalRepo),
    path.join(actual, "FixtureCheckout"),
  );
  const repo = path.join(actual, DIFF_FIXTURE_NAME);
  assert.ok(!existsSync(repo), "Refuse to overwrite another checkout");
  mkdirSync(repo, { mode: 0o700 });
  assert.equal(realpathSync(repo), repo);
  gitAt(repo, "init", "-b", "main", "--template=");
  gitAt(repo, "config", "user.name", "GitEverything native diff fixture");
  gitAt(repo, "config", "user.email", "native-diff@example.invalid");
  gitAt(repo, "config", "commit.gpgsign", "false");
  gitAt(repo, "config", "core.autocrlf", "false");
  const lines = (file, version) =>
    Array.from({ length: 36 }, (_, i) => {
      const n = i + 1;
      return n === FIRST || (file === "a.txt" && n === SECOND)
        ? `${version}_${file[0]}_${String(n).padStart(2, "0")}_VALUE`
        : `context_${file[0]}_${String(n).padStart(2, "0")}`;
    }).join("\n") + "\n";
  for (const file of DIFF_FILES)
    writeFileSync(path.join(repo, file), lines(file, "OLD"));
  gitAt(repo, "add", "--", ...DIFF_FILES);
  gitAt(repo, "commit", "-m", "synthetic native diff baseline");
  for (const file of DIFF_FILES)
    writeFileSync(path.join(repo, file), lines(file, "NEW"));
  const baseline = snapshotDiffFixture(repo);
  assert.equal(baseline.branch, "main");
  assert.equal(baseline.remote, "");
  assert.equal(baseline.status, " M a.txt\0 M b.txt\0");
  assert.equal(
    gitAt(repo, "diff", "--unified=0", "--", "a.txt")
      .split("\n")
      .filter((line) => line.startsWith("@@ ")).length,
    2,
  );
  const invariant = () => {
    assert.equal(realpathSync(repo), repo);
    assert.deepEqual(
      snapshotDiffFixture(repo),
      baseline,
      "Diff inspection cannot mutate fixture bytes, index or HEAD",
    );
  };
  return { repo, baseline, invariant };
}

function run(program, args, options = {}) {
  const r = spawnSync(program, args, {
    encoding: "utf8",
    timeout: 20000,
    ...options,
  });
  assert.equal(r.status, 0, `${program}: ${r.stderr}`);
  return r.stdout?.trim() ?? "";
}

export function nativeDiffPointer(x, y) {
  assert.ok(Number.isInteger(x) && x >= 0 && Number.isInteger(y) && y >= 0);
  return {
    actions: [
      {
        type: "pointer",
        id: "native-diff-pointer",
        parameters: { pointerType: "mouse" },
        actions: [
          { type: "pointerMove", duration: 0, origin: "viewport", x, y },
          { type: "pointerDown", button: 0 },
          { type: "pointerUp", button: 0 },
        ],
      },
    ],
  };
}

export async function testNativeDiff({
  api,
  dom,
  until,
  repo: originalRepo,
  out,
  record,
}) {
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_OS, "Linux");
  assert.equal(process.platform, "linux");
  assert.ok(
    process.env.DISPLAY &&
      process.env.GE_NATIVE_DIR &&
      process.env.GE_NATIVE_BIN,
  );
  assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
  const root = path.join(process.env.GE_NATIVE_DIR, "home");
  assert.equal(realpathSync(process.env.HOME), realpathSync(root));
  const original = snapshotDiffFixture(originalRepo);
  const { repo, baseline, invariant } = seedNativeDiffFixture({
    root,
    originalRepo,
  });
  const guard = () => {
    invariant();
    assert.deepEqual(
      snapshotDiffFixture(originalRepo),
      original,
      "Original stage/commit checkout remains byte-for-byte and Git-state unchanged",
    );
  };
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "Diff fixture",
  });
  const sel = (selector) => click("css selector", selector);
  const tab = (p) =>
    "[data-work-tab=" + JSON.stringify(JSON.stringify(["repository", p])) + "]";
  const selected = (selector) =>
    dom(
      `return document.querySelector(${JSON.stringify(selector)})?.getAttribute("aria-selected")==="true"`,
    );
  const windowId = () => {
    const id = run("xdotool", ["getactivewindow"]);
    assert.match(id, /^\d+$/);
    const pid = run("xdotool", ["getwindowpid", id]);
    assert.match(pid, /^\d+$/);
    assert.equal(
      realpathSync("/proc/" + pid + "/exe"),
      realpathSync(process.env.GE_NATIVE_BIN),
      "Keyboard/screenshot must target the actual synthetic app",
    );
    return id;
  };
  const key = (value) => {
    guard();
    const id = windowId();
    assert.ok(
      [
        "space",
        "shift+space",
        "Right",
        "shift+Right",
        "Down",
        "Up",
        "x",
        "Escape",
      ].includes(value),
    );
    run("xdotool", ["key", "--clearmodifiers", value]);
    assert.equal(windowId(), id);
  };
  const shot = async (name) => {
    guard();
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(png.length > 1000 && png.subarray(0, 8).equals(pngMagic));
    writeFileSync(path.join(out, name + ".png"), png);
    const id = windowId();
    const file = path.join(out, name + "-native-window.png");
    run("import", ["-window", id, file]);
    const native = readFileSync(file);
    assert.ok(native.length > 1000 && native.subarray(0, 8).equals(pngMagic));
  };

  // Open the distinct fixture through the real GUI and actual native picker.
  await sel('[data-work-tab="repositories"]');
  await until(
    () => selected('[data-work-tab="repositories"]'),
    "Repositories selected",
  );
  const opening = click(
    "xpath",
    "//button[normalize-space(.)='Open repository']",
  );
  opening.catch(() => {});
  // Keep the event loop free until the native folder dialog really exists:
  // WebDriver click is asynchronous and only resolves after picker acceptance.
  await until(() => {
    const found = spawnSync(
      "xdotool",
      ["search", "--onlyvisible", "--name", "^Open repository$"],
      { encoding: "utf8", timeout: 5000 },
    );
    return found.status === 0 && found.stdout.trim().split(/\s+/).length === 1;
  }, "actual isolated GTK Open repository window");

  const picker = spawnSync(
    "/usr/bin/python3",
    ["scripts/e2e-native-diff-picker-linux.py"],
    {
      env: { ...process.env, GE_NATIVE_DIFF_REPO: repo },
      encoding: "utf8",
      timeout: 90000,
    },
  );
  const pickerLog = (picker.stdout ?? "") + (picker.stderr ?? "");
  writeFileSync(path.join(out, "native-diff-picker.log"), pickerLog);
  assert.equal(picker.status, 0, pickerLog);
  await opening;
  await until(
    () => selected(tab(repo)),
    "exact separate Diff checkout selected",
  );
  const fileRow = (name) => '[data-row="unstaged:' + name + '"]';
  const current = '[data-flow-current="true"] [data-local-diff-shell]';
  const currentFile = async (name) =>
    until(
      () =>
        dom(
          `const nodes=[...document.querySelectorAll(${JSON.stringify(current)})].filter(n=>!n.closest('[inert],[hidden],[aria-hidden=true]')&&n.getBoundingClientRect().width>0);return nodes.length===1&&nodes[0].dataset.diffFilePath===${JSON.stringify(name)}`,
        ),
      "exact active real Diff path " + name,
    );
  await sel(fileRow("a.txt"));
  await currentFile("a.txt");
  // Product default may be Unified. Use the actual Diff options control, not
  // a settings-store seed, and require two separate split sides.
  const splitRendered = () =>
    dom(
      `const host=document.querySelector('[data-flow-current="true"] [data-gd-diff-row-focus]');return !!host?.querySelector('.diff-line-old-content')&&!!host?.querySelector('.diff-line-new-content');`,
    );
  const originallySplit = await splitRendered();
  if (!originallySplit) {
    await openNativeDiffOptions({ dom, until, sel, file: "a.txt" });
    await click("xpath", "//label[normalize-space(.)='Split']");
    await until(splitRendered, "actual split old/new renderer");
    key("Escape");
  }
  await until(splitRendered, "split diff available on actual window");

  // Choose exact visible text segments, not an arbitrary cell centre/padding.
  const scope = '[data-flow-current="true"] [data-gd-diff-row-focus]';
  const glyph = async (side, token) => {
    const point = await until(
      () =>
        dom(`const hosts=[...document.querySelectorAll(${JSON.stringify(scope)})].filter(n=>!n.closest('[inert],[hidden],[aria-hidden=true]'));
      if(hosts.length!==1)return null;
      const matching=[...hosts[0].querySelectorAll('.diff-line-'+${JSON.stringify(side)}+'-content')].filter(e=>e.textContent.includes(${JSON.stringify(token)}));
      if(matching.length!==1)return null;
      // The old/new token can be split by intraline highlight spans; find a
      // known glyph in the shared VALUE suffix using cumulative text offsets.
      const token=${JSON.stringify(token)}, offset=matching[0].textContent.indexOf(token)+token.length-4;
      const walker=document.createTreeWalker(matching[0],NodeFilter.SHOW_TEXT);
      let consumed=0;
      for(let t=walker.nextNode(); t; t=walker.nextNode()){
        const i=offset-consumed;consumed+=t.length;
        if(i<0||i>=t.length)continue;
        const r=document.createRange();r.setStart(t,i);r.setEnd(t,i+1);
        const box=r.getBoundingClientRect(),x=Math.floor(box.left+box.width/2),y=Math.floor(box.top+box.height/2);
        if(box.width>0&&box.height>0&&x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&matching[0].contains(document.elementFromPoint(x,y)))return {x,y};
      }return null;`),
      "exact visible glyph " + side + " " + token,
    );
    guard();
    windowId();
    await api("POST", "/actions", nativeDiffPointer(point.x, point.y));
    await api("DELETE", "/actions");
  };
  const caret = () =>
    dom(`const host=document.querySelector(${JSON.stringify(scope)}), s=getSelection(), p=s?.focusNode?.parentElement;
    const region=p?.closest('.diff-line-old-content,.diff-line-new-content');
    let offset=null;if(region&&s.focusNode){const range=document.createRange();range.selectNodeContents(region);range.setEnd(s.focusNode,s.focusOffset);offset=range.toString().length;}
    return {
    focused:!!host&&document.activeElement===host, readOnly:!!host&&!host.isContentEditable&&!p?.isContentEditable,
    visible:!!host?.querySelector('[data-rendered-text-caret]:not([hidden])'),
    side:p?.closest('.diff-line-old-content')?'old':p?.closest('.diff-line-new-content')?'new':null,
    collapsed:s?.isCollapsed, offset, selected:s?.toString()??"", text:p?.closest('td')?.textContent??""
  };`);
  const expectCaret = (side, token) =>
    until(
      async () => {
        const c = await caret();
        return (
          c.focused &&
          c.readOnly &&
          c.visible &&
          c.side === side &&
          c.collapsed &&
          c.text.includes(token) &&
          c
        );
      },
      "actual visible read-only caret " + side + " " + token,
    );
  for (const [side, token] of [
    ["old", "OLD_a_04_VALUE"],
    ["new", "NEW_a_04_VALUE"],
  ]) {
    await glyph(side, token);
    const before = await expectCaret(side, token);
    key("Right");
    await until(async () => {
      const c = await caret();
      return (
        c.side === side &&
        c.collapsed &&
        c.offset === before.offset + 1 &&
        c.visible
      );
    }, "read-only caret ArrowRight exact offset");
    key("shift+Right");
    await until(async () => {
      const c = await caret();
      return c.side === side && !c.collapsed && c.selected.length === 1;
    }, "read-only one-character selection");
    key("Right");
    await expectCaret(side, token);
    key("x");
    await expectCaret(side, token);
    guard();
    await delay(180);
    await expectCaret(side, token);
    await shot("native-diff-caret-" + side);
  }
  record(
    "GE-DIF-008",
    "native WebKit split old/new read-only caret and exact keyboard selection",
    {
      actualNativePointer: true,
      actualX11Keyboard: true,
      oldAndNew: true,
      headUnchanged: true,
      indexEntriesUnchanged: true,
      workingFileBytesUnchanged: true,
    },
  );

  // The production row marker encodes source line. Both hunks are known from
  // the independent real Git fixture, never derived from marker itself.
  function marker(line) {
    return dom(`const host=document.querySelector(${JSON.stringify(scope)}), marker=host?.querySelector('[data-gd-focus-kind="change"]');
      const row=marker?.closest('tr[data-line]'); const nums=[...row?.querySelectorAll('[data-line-num],[data-line-new-num],[data-line-old-num]')??[]].map(n=>Number(n.getAttribute('data-line-num')??n.getAttribute('data-line-new-num')??n.getAttribute('data-line-old-num')));
      return nums.includes(${line})&&!!row?.querySelector('.diff-line-content-operator[data-operator="+"]')&&!!row?.querySelector('.diff-line-content-operator[data-operator="-"]');`);
  }
  // Start at first change through native click; Space goes to line 28, reverse
  // returns to line 4. At boundary repeated Space stays in current file per
  // current product; file-list Up/Down are the separate file-navigation path.
  await glyph("new", "NEW_a_04_VALUE");
  await expectCaret("new", "NEW_a_04_VALUE");
  key("space");
  await until(() => marker(SECOND), "Space exact second source hunk");
  await currentFile("a.txt");
  await delay(220);
  assert.equal(await marker(SECOND), true);
  await shot("native-diff-hunk-second");
  key("space");
  await delay(350);
  assert.equal(await marker(SECOND), true);
  await currentFile("a.txt");
  key("shift+space");
  await until(() => marker(FIRST), "Shift+Space exact first source hunk");
  await currentFile("a.txt");
  await delay(220);
  assert.equal(await marker(FIRST), true);
  await shot("native-diff-hunk-first");

  await sel(fileRow("a.txt"));
  await until(
    () =>
      dom(
        `return document.activeElement?.closest(${JSON.stringify(fileRow("a.txt"))})!=null`,
      ),
    "actual a.txt list focus",
  );
  key("Down");
  await until(
    () =>
      dom(
        `return document.activeElement?.closest(${JSON.stringify(fileRow("b.txt"))})!=null`,
      ),
    "next changed file row focused",
  );
  await currentFile("b.txt");
  await shot("native-diff-next-file");
  key("Up");
  await until(
    () =>
      dom(
        `return document.activeElement?.closest(${JSON.stringify(fileRow("a.txt"))})!=null`,
      ),
    "previous changed file row focused",
  );
  await currentFile("a.txt");
  await shot("native-diff-previous-file");
  guard();
  record(
    "GE-DIF-007",
    "native WebKit Space/Shift+Space exact hunks and Up/Down changed file",
    {
      firstSourceLine: FIRST,
      secondSourceLine: SECOND,
      nextFile: "b.txt",
      previousFile: "a.txt",
      head: baseline.head,
      indexEntriesUnchanged: true,
      workingFileBytesUnchanged: true,
      originalCheckoutUnchanged: true,
    },
  );

  if (!originallySplit) {
    await openNativeDiffOptions({ dom, until, sel, file: "a.txt" });
    await click("xpath", "//label[normalize-space(.)='Unified']");
    await until(
      async () => !(await splitRendered()),
      "restore original Unified preference via actual UI",
    );
    key("Escape");
  }

  // Return the main native runner to its original exact checkout so subsequent
  // existing stage/commit/worktree cases cannot run against this second repo.
  await sel(tab(originalRepo));
  await until(
    () => selected(tab(originalRepo)),
    "original synthetic checkout restored",
  );
  guard();
}
