// Windows/macOS supplemental independent Diff candidate. The app's embedded
// WebDriver must deliver trusted events into the real WebView. No execute()
// dispatch/focus/selection changes, global focus forcing, or OS permission
// changes. This module never substitutes a keyboard-value write for actions.
import assert from "node:assert/strict";
import { openNativeDiffOptions } from "./e2e-native-diff-toolbar.mjs";
import { execFile, spawnSync } from "node:child_process";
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
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const FIRST = 4,
  SECOND = 28;
const files = ["a.txt", "b.txt"];
const platformNames = { win32: "Windows", darwin: "macOS" };
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fold = (p, platform = process.platform) =>
  platform === "win32" ? p.replace(/\\/g, "/").toLowerCase() : p;

function samePath(a, b, platform = process.platform) {
  return fold(realpathSync(a), platform) === fold(realpathSync(b), platform);
}
function directChild(parent, child, platform = process.platform) {
  assert.equal(
    fold(path.dirname(realpathSync(child)), platform),
    fold(realpathSync(parent), platform),
    "exact direct synthetic child",
  );
}
export function assertDesktopDiffIsolation({
  env = process.env,
  platform = process.platform,
  originalRepo,
} = {}) {
  assert.equal(env.GITHUB_ACTIONS, "true");
  assert.ok(
    platformNames[platform],
    "Windows/macOS embedded native driver only",
  );
  assert.equal(env.RUNNER_OS, platformNames[platform]);
  assert.equal(env.TAURI_WEBDRIVER_PORT, "4444");
  assert.equal(env.GIT_ALLOW_PROTOCOL, "file");
  assert.ok(
    env.RUNNER_TEMP &&
      env.GE_NATIVE_DIR &&
      env.GE_NATIVE_BIN &&
      env.GE_NATIVE_PROFILE &&
      env.GE_NATIVE_REPO,
  );
  const root = realpathSync(env.GE_NATIVE_DIR);
  directChild(env.RUNNER_TEMP, root, platform);
  assert.match(path.basename(root), /^ge-native-(?:e2e-|mac\.)/);
  assert.ok(
    samePath(env.GE_NATIVE_PROFILE, path.join(root, "profile"), platform),
  );
  assert.ok(
    samePath(
      env.GE_NATIVE_BIN,
      path.join(root, platform === "win32" ? "gitdesktop.exe" : "gitdesktop"),
      platform,
    ),
  );
  const repo = path.join(root, "home", "FixtureCheckout");
  assert.ok(samePath(env.GE_NATIVE_REPO, repo, platform));
  if (originalRepo) assert.ok(samePath(originalRepo, repo, platform));
  assert.ok(existsSync(path.join(repo, ".git")));
  // The existing native runner already proves the exact app owns the
  // exclusively loopback server and isolated profile. No remote connections.
  return {
    root,
    repo,
    fixtureRoot: path.join(root, "desktop-diff"),
    fixtureRepo: path.join(root, "desktop-diff", "home", "FixtureCheckout"),
    config: path.join(root, "desktop-diff-gitconfig"),
  };
}
function gitAt(repo, config, ...args) {
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
    ),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: config,
    GIT_ALLOW_PROTOCOL: "file",
    GIT_OPTIONAL_LOCKS: "0",
  };
  const r = spawnSync("git", ["-C", repo, ...args], {
    env,
    encoding: "utf8",
    timeout: 15000,
  });
  assert.equal(r.status, 0, `isolated Git ${args[0]}: ${r.stderr}`);
  return r.stdout;
}
export function desktopDiffSnapshot(repo, config) {
  const actual = realpathSync(repo);
  assert.ok(
    samePath(
      gitAt(repo, config, "rev-parse", "--show-toplevel").trim(),
      actual,
    ),
  );
  const names = gitAt(
    repo,
    config,
    "ls-files",
    "--cached",
    "--others",
    "--exclude-standard",
    "-z",
  )
    .split("\0")
    .filter(Boolean);
  const bytes = Object.fromEntries(
    [...new Set(names)].sort().map((name) => {
      const file = path.join(actual, name);
      assert.equal(fold(realpathSync(file)), fold(file), "no aliased files");
      assert.ok(fold(file).startsWith(fold(actual + path.sep)));
      return [name, sha(readFileSync(file))];
    }),
  );
  return {
    head: gitAt(repo, config, "rev-parse", "HEAD").trim(),
    branch: gitAt(repo, config, "branch", "--show-current").trim(),
    indexEntries: gitAt(repo, config, "ls-files", "--stage", "-z"),
    status: gitAt(
      repo,
      config,
      "status",
      "--porcelain=v1",
      "--untracked-files=all",
      "-z",
    ),
    workingDiff: sha(gitAt(repo, config, "diff", "--binary", "--no-ext-diff")),
    stagedDiff: sha(
      gitAt(repo, config, "diff", "--cached", "--binary", "--no-ext-diff"),
    ),
    remote: gitAt(repo, config, "remote", "-v"),
    bytes,
  };
}
const sourceLines = (file, version) =>
  Array.from({ length: 36 }, (_, i) => {
    const n = i + 1;
    return n === FIRST || (file === "a.txt" && n === SECOND)
      ? `${version}_${file[0]}_${String(n).padStart(2, "0")}_VALUE`
      : `context_${file[0]}_${String(n).padStart(2, "0")}`;
  }).join("\n") + "\n";
export function seedDesktopDiffFixture({
  root,
  repo,
  fixtureRoot,
  fixtureRepo,
  config,
}) {
  // Each fixture is independent and named FixtureCheckout inside a distinct
  // private root so the Windows helper's original strict path guard remains
  // true. It never overwrites nor mutates the primary fixture.
  assert.ok(samePath(repo, path.join(root, "home", "FixtureCheckout")));
  assert.equal(fixtureRoot, path.join(root, "desktop-diff"));
  assert.equal(fixtureRepo, path.join(fixtureRoot, "home", "FixtureCheckout"));
  assert.equal(config, path.join(root, "desktop-diff-gitconfig"));
  assert.ok(
    !existsSync(fixtureRoot) && !existsSync(config),
    "refuse overwrite",
  );
  writeFileSync(config, "", { flag: "wx", mode: 0o600 });
  const original = desktopDiffSnapshot(repo, config);
  mkdirSync(fixtureRoot, { mode: 0o700 });
  mkdirSync(path.join(fixtureRoot, "home"), { mode: 0o700 });
  mkdirSync(fixtureRepo, { mode: 0o700 });
  directChild(root, fixtureRoot);
  directChild(path.join(fixtureRoot, "home"), fixtureRepo);
  gitAt(fixtureRepo, config, "init", "-b", "main", "--template=");
  for (const [key, value] of [
    ["user.name", "GitEverything desktop Diff synthetic"],
    ["user.email", "desktop-diff@example.invalid"],
    ["core.autocrlf", "false"],
    ["commit.gpgsign", "false"],
  ])
    gitAt(fixtureRepo, config, "config", key, value);
  for (const file of files)
    writeFileSync(path.join(fixtureRepo, file), sourceLines(file, "OLD"));
  gitAt(fixtureRepo, config, "add", "--", ...files);
  gitAt(fixtureRepo, config, "commit", "-m", "synthetic desktop Diff baseline");
  for (const file of files)
    writeFileSync(path.join(fixtureRepo, file), sourceLines(file, "NEW"));
  const baseline = desktopDiffSnapshot(fixtureRepo, config);
  assert.equal(baseline.remote, "");
  assert.equal(baseline.branch, "main");
  assert.equal(baseline.status, " M a.txt\0 M b.txt\0");
  const hunks = gitAt(fixtureRepo, config, "diff", "--unified=0", "--", "a.txt")
    .split("\n")
    .filter((l) => l.startsWith("@@ "));
  assert.equal(hunks.length, 2);
  assert.match(hunks[0], /^@@ -4 \+4 @@/);
  assert.match(hunks[1], /^@@ -28 \+28 @@/);
  assert.deepEqual(desktopDiffSnapshot(repo, config), original);
  writeFileSync(
    path.join(fixtureRoot, "baseline.json"),
    JSON.stringify(baseline),
    { flag: "wx" },
  );
  return {
    path: fixtureRepo,
    name: "DiffFixture",
    lastOpenedAt: new Date().toISOString(),
  };
}
export function loadDesktopDiffInvariant({
  root,
  repo,
  fixtureRoot,
  fixtureRepo,
  config,
}) {
  directChild(root, fixtureRoot);
  directChild(path.join(fixtureRoot, "home"), fixtureRepo);
  assert.equal(
    fold(realpathSync(config)),
    fold(path.join(realpathSync(root), "desktop-diff-gitconfig")),
  );
  assert.equal(readFileSync(config, "utf8"), "");
  const baseline = JSON.parse(
    readFileSync(path.join(fixtureRoot, "baseline.json"), "utf8"),
  );
  const original = desktopDiffSnapshot(repo, config);
  assert.equal(baseline.branch, "main");
  assert.equal(baseline.remote, "");
  assert.equal(baseline.status, " M a.txt\0 M b.txt\0");
  assert.deepEqual(
    baseline.bytes,
    Object.fromEntries(
      files.map((file) => [file, sha(sourceLines(file, "NEW"))]),
    ),
  );
  for (const file of files)
    assert.equal(
      gitAt(fixtureRepo, config, "show", "HEAD:" + file),
      sourceLines(file, "OLD"),
    );
  const guard = () => {
    assert.deepEqual(
      desktopDiffSnapshot(fixtureRepo, config),
      baseline,
      "native Diff must not change fixture Git state or file bytes",
    );
    assert.deepEqual(
      desktopDiffSnapshot(repo, config),
      original,
      "native Diff must not change prior stage/commit fixture",
    );
  };
  guard();
  return { guard, baseline };
}

// W3C Actions are sent to the already validated, window-bound embedded driver.
// These may not be trusted on every driver/OS: the separate observer MUST
// confirm the actual event sequence, otherwise evidence fails closed.
const keys = {
  ArrowRight: "\uE014",
  ArrowUp: "\uE013",
  ArrowDown: "\uE015",
  " ": "\uE00D",
  Escape: "\uE00C",
  x: "x",
};
export function desktopDiffKeys(key, shift = false) {
  assert.ok(Object.hasOwn(keys, key));
  assert.equal(typeof shift, "boolean");
  const sequence = [];
  if (shift) sequence.push({ type: "keyDown", value: "\uE008" });
  sequence.push(
    { type: "keyDown", value: keys[key] },
    { type: "keyUp", value: keys[key] },
  );
  if (shift) sequence.push({ type: "keyUp", value: "\uE008" });
  return {
    actions: [{ type: "key", id: "desktop-diff-keyboard", actions: sequence }],
  };
}
export function desktopDiffPointer(x, y) {
  assert.ok(Number.isInteger(x) && x >= 0 && Number.isInteger(y) && y >= 0);
  return {
    actions: [
      {
        type: "pointer",
        id: "desktop-diff-pointer",
        parameters: { pointerType: "mouse" },
        actions: [
          { type: "pointerMove", origin: "viewport", duration: 0, x, y },
          { type: "pointerDown", button: 0 },
          { type: "pointerUp", button: 0 },
        ],
      },
    ],
  };
}
export function assertDesktopDiffTrusted(
  events,
  { key, shift = false, point, target, afterTarget } = {},
) {
  assert.ok(Array.isArray(events));
  assert.ok(events.length > 0, "no delivered driver events");
  assert.ok(
    events.every((e) => e.trusted === true),
    "driver delivered untrusted/synthetic DOM input",
  );
  if (key !== undefined) {
    const relevant = events.filter((e) => e.key === key);
    assert.deepEqual(
      relevant.map((e) => e.type),
      ["keydown", "keyup"],
      "exact trusted key press/release",
    );
    assert.ok(
      relevant.every((e) => e.shift === shift && !e.ctrl && !e.alt && !e.meta),
      "exact modifiers",
    );
    // A list navigation key changes focus synchronously. Keydown must
    // originate from the exact row; keyup may be delivered to the next row.
    if (target) {
      assert.equal(relevant[0].target, target, "keydown reached wrong control");
      assert.ok(
        [target, afterTarget ?? target].includes(relevant[1].target),
        "keyup reached unrelated control",
      );
    }
    const keyboardEvents = events.filter(
      (e) => e.type === "keydown" || e.type === "keyup",
    );
    assert.deepEqual(
      keyboardEvents.map((e) => [e.type, e.key]),
      shift
        ? [
            ["keydown", "Shift"],
            ["keydown", key],
            ["keyup", key],
            ["keyup", "Shift"],
          ]
        : [
            ["keydown", key],
            ["keyup", key],
          ],
      "exact keyboard sequence, including modifiers",
    );
    return;
  }
  assert.ok(point && target);
  const mouse = events.filter((e) => ["mousedown", "mouseup"].includes(e.type));
  assert.deepEqual(
    mouse.map((e) => e.type),
    ["mousedown", "mouseup"],
  );
  assert.ok(
    mouse.every(
      (e) =>
        e.button === 0 &&
        e.target === target &&
        Math.abs(e.x - point.x) <= 2 &&
        Math.abs(e.y - point.y) <= 2,
    ),
    "actual pointer hit wrong coordinates/target",
  );
}

const observerName = "__geDesktopDiffInputObserver";
const observerCode = `
  if(window.${observerName}) throw Error("unexpected pre-existing input observer");
  const observations=[];
  const identify=node=>{
    if(!(node instanceof Element))return "";
    const diff=node.closest("[data-gd-diff-row-focus]");
    if(diff){
      const file=diff.closest("[data-local-diff-shell]")?.dataset.diffFilePath??"";
      const side=node.closest(".diff-line-old-content")?"old":node.closest(".diff-line-new-content")?"new":"host";
      return "diff:"+file+":"+side;
    }
    const row=node.closest("[data-row]");if(row)return "row:"+row.dataset.row;
    const tab=node.closest("[data-work-tab]");if(tab)return "tab:"+tab.dataset.workTab;
    const repo=node.closest("[data-repo-path]");if(repo)return "repo:"+repo.dataset.repoPath;
    const control=node.closest("button,label,input,[role=radio],[role=option]")??node;
    return "control:"+ (control.getAttribute("aria-label")??control.textContent?.trim().slice(0,100)??"");
  };
  const observe=e=>observations.push({
    type:e.type,trusted:e.isTrusted,key:e.key,shift:e.shiftKey,ctrl:e.ctrlKey,alt:e.altKey,meta:e.metaKey,
    button:e.button,x:e.clientX,y:e.clientY,target:identify(e.target)
  });
  for(const type of ["mousedown","mouseup","keydown","keyup"])document.addEventListener(type,observe,true);
  window.${observerName}={observations,identify,remove:()=>{for(const type of ["mousedown","mouseup","keydown","keyup"])document.removeEventListener(type,observe,true);delete window.${observerName};}};
  return true;
`;
function tabIdentity(p, platform = process.platform) {
  return JSON.stringify(["repository", fold(p, platform)]);
}

export async function testNativeDesktopDiff({
  api,
  dom,
  until,
  repo: originalRepo,
  out,
  record,
}) {
  const ctx = assertDesktopDiffIsolation({ originalRepo });
  if (process.platform === "win32" && !existsSync(ctx.fixtureRoot))
    seedDesktopDiffFixture(ctx);
  // macOS's existing seeded phase must create and register this second
  // fixture before app startup. Never modify the live settings store or
  // pretend a seeded repo entry is native folder-picker coverage.
  assert.ok(
    existsSync(ctx.fixtureRoot),
    "prepare desktop Diff fixture before macOS seeded launch",
  );
  const { guard, baseline } = loadDesktopDiffInvariant(ctx);
  const actual = ctx.fixtureRepo;
  const platform = process.platform === "win32" ? "windows" : "macos";
  const scope = '[data-flow-current="true"] [data-gd-diff-row-focus]';
  assert.equal(
    await dom(
      "return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'",
    ),
    true,
  );
  assert.equal(await dom(observerCode), true);
  const count = () => dom(`return window.${observerName}.observations.length`);
  const observed = (offset) =>
    dom(`return window.${observerName}.observations.slice(${offset})`);
  async function input(payload, expected) {
    guard();
    const before = await count();
    assert.equal(
      await dom("return document.hasFocus()"),
      true,
      "fixture WebView must already have focus; no OS focus forcing",
    );
    await api("POST", "/actions", payload);
    await api("DELETE", "/actions");
    await until(async () => {
      const list = await observed(before);
      return expected.key !== undefined
        ? list.some((e) => e.type === "keyup" && e.key === expected.key) &&
            (!expected.shift ||
              list.some((e) => e.type === "keyup" && e.key === "Shift"))
        : list.some((e) => e.type === "mouseup");
    }, "actual driver input arrived and all modifiers released");
    // A release callback may arrive after the first keyup; include any duplicate
    // or late event in the exact sequence assertion rather than ignoring it.
    await delay(70);
    assertDesktopDiffTrusted(await observed(before), expected);
    guard();
  }
  const key = (value, shift = false, target, afterTarget) =>
    input(desktopDiffKeys(value, shift), {
      key: value,
      shift,
      target,
      afterTarget,
    });
  const clickPoint = (point) =>
    input(desktopDiffPointer(point.x, point.y), {
      point,
      target: point.target,
    });
  const click = async (using, locator) => {
    const point = await until(
      () =>
        dom(`const using=${JSON.stringify(using)}, q=${JSON.stringify(locator)};
      const candidates=using==="xpath"?(()=>{const result=document.evaluate(q,document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null);return Array.from({length:result.snapshotLength},(_,i)=>result.snapshotItem(i));})():[...document.querySelectorAll(q)];
      const visible=candidates.filter(n=>n instanceof Element&&n.getClientRects().length&&!n.closest("[inert],[hidden],[aria-hidden=true]")&&!n.disabled&&n.getAttribute("aria-disabled")!=="true");
      if(visible.length!==1)return null;
      const el=visible[0],r=el.getBoundingClientRect(),x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2),y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2),hit=document.elementFromPoint(x,y);
      if(!hit||!el.contains(hit))return null;
      return{x,y,target:window.${observerName}.identify(hit)};`),
      "exact visible driver click " + locator,
    );
    await clickPoint(point);
  };
  const sel = (q) => click("css selector", q);
  const selected = (id) =>
    dom(
      `return [...document.querySelectorAll("[data-work-tab]")].filter(n=>n.dataset.workTab===${JSON.stringify(id)}&&n.getAttribute("aria-selected")==="true"&&!n.closest("[inert],[hidden]")).length===1`,
    );
  const openRepoTab = (p) =>
    sel("[data-work-tab=" + JSON.stringify(tabIdentity(p)) + "]");
  const shot = async (name) => {
    guard();
    const bytes = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      bytes.length > 1000 &&
        bytes
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    const filename = "native-" + platform + "-diff-" + name + ".png";
    writeFileSync(path.join(out, filename), bytes);
    return { filename, sha256: sha(bytes) };
  };

  try {
    await sel('[data-work-tab="repositories"]');
    await until(() => selected("repositories"), "actual Repositories selected");
    if (process.platform === "win32") {
      const pickerOut = path.join(out, "desktop-diff-picker");
      mkdirSync(pickerOut, { recursive: false });
      const opening = click(
        "xpath",
        "//button[normalize-space(.)='Open repository']",
      );
      opening.catch(() => {});
      // Reuse the already verified native Common Item Dialog helper, with
      // its original exact nested home/FixtureCheckout guard. Actual app PID
      // and executable are unchanged; evidence goes into a separate folder.
      const picker = await promisify(execFile)(
        "powershell.exe",
        [
          "-NoProfile",
          "-STA",
          "-NonInteractive",
          "-File",
          "scripts/e2e-native-picker-windows.ps1",
        ],
        {
          encoding: "utf8",
          timeout: 60000,
          env: {
            ...process.env,
            GE_NATIVE_DIR: ctx.fixtureRoot,
            GE_NATIVE_REPO: actual,
            GE_E2E_OUTPUT_DIR: pickerOut,
          },
        },
      ).then(
        ({ stdout, stderr }) => ({ status: 0, stdout, stderr }),
        (error) => ({
          status: error.code,
          stdout: error.stdout,
          stderr: error.stderr ?? error.message,
        }),
      );
      const log = (picker.stdout ?? "") + (picker.stderr ?? "");
      writeFileSync(path.join(pickerOut, "native-picker.log"), log);
      assert.equal(picker.status, 0, log);
      await opening;
    } else {
      // Exact pre-seeded path, like the existing hosted WKWebView smoke.
      const actualPath = await until(
        () =>
          dom(`const fold=p=>p.replace(/\\\\/g,"/");const want=${JSON.stringify(actual)};
        const rows=[...document.querySelectorAll("[data-repo-path]")].filter(e=>fold(e.dataset.repoPath)===fold(want)&&e.getClientRects().length&&!e.closest("[inert],[hidden]"));return rows.length===1?rows[0].dataset.repoPath:null;`),
        "exact seeded Diff checkout row",
      );
      assert.ok(samePath(actualPath, actual));
      await sel(
        "[data-repo-path=" + JSON.stringify(actualPath) + '] [role="option"]',
      );
    }
    await until(
      () => selected(tabIdentity(actual)),
      "exact independent Diff tab",
    );
    const fileRow = (name) => '[data-row="unstaged:' + name + '"]';
    const currentFile = (name) =>
      until(
        () =>
          dom(
            `const nodes=[...document.querySelectorAll('[data-flow-current="true"] [data-local-diff-shell]')].filter(n=>!n.closest('[inert],[hidden],[aria-hidden=true]')&&n.getBoundingClientRect().width>0);return nodes.length===1&&nodes[0].dataset.diffFilePath===${JSON.stringify(name)};`,
          ),
        "actual immutable selected file " + name,
      );
    await sel(fileRow("a.txt"));
    await currentFile("a.txt");
    const split = () =>
      dom(
        `const host=document.querySelector(${JSON.stringify(scope)});return !!host?.querySelector('.diff-line-old-content')&&!!host?.querySelector('.diff-line-new-content');`,
      );
    const originallySplit = await split();
    if (!originallySplit) {
      await openNativeDiffOptions({ dom, until, sel, file: "a.txt" });
      await click("xpath", "//label[normalize-space(.)='Split']");
      await until(split, "actual Split layout");
      await key("Escape");
    }
    await until(split, "actual old/new distinct native Diff panes");

    async function glyph(side, token) {
      const point = await until(
        () =>
          dom(`const hosts=[...document.querySelectorAll(${JSON.stringify(scope)})].filter(n=>!n.closest("[inert],[hidden],[aria-hidden=true]"));
        if(hosts.length!==1)return null;
        const token=${JSON.stringify(token)},matching=[...hosts[0].querySelectorAll('.diff-line-'+${JSON.stringify(side)}+'-content')].filter(n=>n.textContent.includes(token));
        if(matching.length!==1)return null;
        const offset=matching[0].textContent.indexOf(token)+token.length-4,walker=document.createTreeWalker(matching[0],NodeFilter.SHOW_TEXT);
        let consumed=0;
        for(let n=walker.nextNode();n;n=walker.nextNode()){
          const i=offset-consumed;consumed+=n.length;if(i<0||i>=n.length)continue;
          const range=document.createRange();range.setStart(n,i);range.setEnd(n,i+1);
          const rect=range.getBoundingClientRect(),x=Math.floor(rect.left+rect.width/2),y=Math.floor(rect.top+rect.height/2),hit=document.elementFromPoint(x,y);
          if(rect.width&&rect.height&&hit&&matching[0].contains(hit))return {x,y,target:window.${observerName}.identify(hit)};
        }return null;`),
        "exact visible real " + side + " glyph " + token,
      );
      assert.equal(point.target, "diff:a.txt:" + side);
      await clickPoint(point);
    }
    const caret = () =>
      dom(`const host=document.querySelector(${JSON.stringify(scope)}),s=getSelection(),p=s?.focusNode?.parentElement,region=p?.closest('.diff-line-old-content,.diff-line-new-content');
      let offset=null;if(s?.focusNode&&region){const range=document.createRange();range.selectNodeContents(region);range.setEnd(s.focusNode,s.focusOffset);offset=range.toString().length;}
      return {focused:!!host&&document.activeElement===host,readOnly:!!host&&!host.isContentEditable&&!p?.isContentEditable,visible:!!host?.querySelector('[data-rendered-text-caret]:not([hidden])'),side:p?.closest('.diff-line-old-content')?"old":p?.closest('.diff-line-new-content')?"new":null,collapsed:s?.isCollapsed,offset,text:region?.textContent??"",selected:s?.toString()??""};`);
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
        "actual read-only caret " + side + " " + token,
      );
    const caretShots = [];
    for (const [side, token] of [
      ["old", "OLD_a_04_VALUE"],
      ["new", "NEW_a_04_VALUE"],
    ]) {
      await glyph(side, token);
      const before = await expectCaret(side, token);
      await key("ArrowRight", false, "diff:a.txt:host");
      await until(async () => {
        const c = await caret();
        return (
          c.side === side &&
          c.collapsed &&
          c.visible &&
          c.offset === before.offset + 1
        );
      }, "exact actual character movement");
      await key("ArrowRight", true, "diff:a.txt:host");
      await until(async () => {
        const c = await caret();
        return c.side === side && !c.collapsed && c.selected.length === 1;
      }, "exact one-character read-only selection");
      await key("ArrowRight", false, "diff:a.txt:host");
      await expectCaret(side, token);
      await key("x", false, "diff:a.txt:host");
      await expectCaret(side, token);
      guard();
      caretShots.push(await shot("caret-" + side));
    }
    record(
      "GE-DIF-008",
      "embedded native WebView trusted split sides read-only caret and selection",
      {
        platform,
        driverInputTrusted: true,
        actualWidgetFocus: true,
        headUnchanged: true,
        indexEntriesUnchanged: true,
        workingFileBytesUnchanged: true,
        originalCheckoutUnchanged: true,
        screenshots: caretShots,
        nativePicker:
          process.platform === "win32"
            ? "actual verified separate common item dialog"
            : "not-tested: preseeded exact repo row",
      },
    );
    const marker = (line) =>
      dom(
        `const host=document.querySelector(${JSON.stringify(scope)}),m=host?.querySelector('[data-gd-focus-kind="change"]'),row=m?.closest('tr[data-line]');const nums=[...row?.querySelectorAll('[data-line-num],[data-line-new-num],[data-line-old-num]')??[]].map(n=>Number(n.getAttribute('data-line-num')??n.getAttribute('data-line-new-num')??n.getAttribute('data-line-old-num')));return nums.includes(${line})&&!!row?.querySelector('.diff-line-content-operator[data-operator="+"]')&&!!row?.querySelector('.diff-line-content-operator[data-operator="-"]');`,
      );
    await glyph("new", "NEW_a_04_VALUE");
    await expectCaret("new", "NEW_a_04_VALUE");
    await key(" ", false, "diff:a.txt:host");
    await until(() => marker(SECOND), "native Space exact line 28");
    await currentFile("a.txt");
    await delay(220);
    assert.equal(await marker(SECOND), true);
    const secondShot = await shot("hunk-second");
    await key(" ", false, "diff:a.txt:host");
    await delay(350);
    assert.equal(await marker(SECOND), true);
    await currentFile("a.txt");
    await key(" ", true, "diff:a.txt:host");
    await until(() => marker(FIRST), "native Shift+Space exact line 4");
    await currentFile("a.txt");
    await delay(220);
    assert.equal(await marker(FIRST), true);
    const firstShot = await shot("hunk-first");
    await sel(fileRow("a.txt"));
    const focusedFile = (name) =>
      dom(
        `return document.activeElement?.closest(${JSON.stringify(fileRow(name))})!=null;`,
      );
    await until(() => focusedFile("a.txt"), "actual a.txt list focus");
    await key("ArrowDown", false, "row:unstaged:a.txt", "row:unstaged:b.txt");
    await until(() => focusedFile("b.txt"), "actual next changed file focus");
    await currentFile("b.txt");
    const nextShot = await shot("next-file");
    await key("ArrowUp", false, "row:unstaged:b.txt", "row:unstaged:a.txt");
    await until(
      () => focusedFile("a.txt"),
      "actual previous changed file focus",
    );
    await currentFile("a.txt");
    const previousShot = await shot("previous-file");
    guard();
    record(
      "GE-DIF-007",
      "embedded native WebView trusted Space/Shift+Space hunk and Up/Down file navigation",
      {
        platform,
        driverInputTrusted: true,
        sourceLines: [FIRST, SECOND],
        nextFile: "b.txt",
        previousFile: "a.txt",
        head: baseline.head,
        indexEntriesUnchanged: true,
        workingFileBytesUnchanged: true,
        originalCheckoutUnchanged: true,
        screenshots: [firstShot, secondShot, nextShot, previousShot],
      },
    );
    if (!originallySplit) {
      await openNativeDiffOptions({ dom, until, sel, file: "a.txt" });
      await click("xpath", "//label[normalize-space(.)='Unified']");
      await until(
        async () => !(await split()),
        "restore initial Unified preference",
      );
      await key("Escape");
    }
    await openRepoTab(originalRepo);
    await until(
      () => selected(tabIdentity(originalRepo)),
      "original fixture tab restored",
    );
    guard();
  } finally {
    const events = await observed(0).catch(() => []);
    writeFileSync(
      path.join(out, "native-" + platform + "-diff-input-observations.json"),
      JSON.stringify(events, null, 2) + "\n",
    );
    await dom(`window.${observerName}?.remove(); return true;`).catch(() => {});
  }
}

// The existing macOS offline seeded-profile setup can call this before its
// second app launch and include the returned exact recentRepo entry. No
// live settings write and no OS picker/TCC claim.
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  assert.equal(process.argv[2], "prepare");
  const ctx = assertDesktopDiffIsolation();
  assert.equal(
    process.platform,
    "darwin",
    "prepare only for macOS seeded phase",
  );
  const recentRepo = seedDesktopDiffFixture(ctx);
  console.log(JSON.stringify(recentRepo));
}
