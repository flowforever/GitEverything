// Actual native Repositories / Clone UI. All Git writes outside the operation
// under test seed a separate disposable file:// source; the clone itself is
// performed only using production GUI controls.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createNativeClick } from "./e2e-native-click.mjs";
import { macWorktreeSelectedBackspace } from "./e2e-native-worktree-search.mjs";

const gitAt = (dir, ...args) => {
  const r = spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: 30000,
  });
  assert.equal(r.status, 0, `Clone fixture Git ${args[0]} failed: ${r.stderr}`);
  return r.stdout.trimEnd();
};
const proofFile = "native-clone-proof.txt";
const proofContents = "Synthetic independent clone proof\n";
const canonical = (p) =>
  process.platform === "win32"
    ? path.resolve(p).toLowerCase()
    : path.resolve(p);
const requireDirectChild = (root, dir) => {
  assert.equal(canonical(path.dirname(dir)), canonical(root));
  assert.ok(
    !lstatSync(dir).isSymbolicLink(),
    "Refusing symlinked fixture directory: " + dir,
  );
  assert.equal(
    canonical(realpathSync(dir)),
    canonical(path.join(root, path.basename(dir))),
  );
  assert.ok(statSync(dir).isDirectory());
};
const mustNotExist = (dir) => {
  try {
    lstatSync(dir);
  } catch (e) {
    if (e.code === "ENOENT") return;
    throw e;
  }
  throw Error("All clone fixture directories must be new: " + dir);
};
const sentinelContents =
  "Existing nonempty folder must survive refused clone\n";

export function seedNativeCloneFixture({ root, repo }) {
  assert.equal(
    process.env.GIT_ALLOW_PROTOCOL,
    "file",
    "Clone fixture requires file-only Git protocol",
  );
  root = realpathSync(root);
  assert.ok(
    !lstatSync(repo).isSymbolicLink(),
    "Refusing symlinked original checkout",
  );
  repo = realpathSync(repo);
  assert.equal(canonical(repo), canonical(path.join(root, "FixtureCheckout")));
  requireDirectChild(root, repo);
  const g = (...args) => gitAt(repo, ...args);
  const baseline = () => ({
    head: g("rev-parse", "HEAD"),
    branch: g("branch", "--show-current"),
    index: g("write-tree"),
    status: g("status", "--porcelain"),
    refs: g("for-each-ref", "--format=%(refname) %(objectname)"),
    file: readFileSync(path.join(repo, "e2e-file.txt")).toString("base64"),
    config: g("config", "--local", "--list"),
  });
  const before = baseline();
  assert.equal(
    before.branch,
    "main",
    "Native fixture uses main in both repos with distinct HEADs",
  );
  const source = path.join(root, "FixtureCloneSource.git");
  const publisher = path.join(root, "FixtureClonePublisher");
  const parent = path.join(root, "FixtureCloneParent");
  const rejectedParent = path.join(root, "FixtureCloneRefusal");
  const name = "FixtureCloneSource";
  const target = path.join(parent, name);
  const rejected = path.join(rejectedParent, name);
  for (const dir of [source, publisher, parent, rejectedParent])
    mustNotExist(dir);
  gitAt(root, "init", "--bare", "--initial-branch=main", source);
  mkdirSync(publisher);
  const p = (...args) => gitAt(publisher, ...args);
  p("init", "-b", "main");
  for (const [key, value] of [
    ["user.name", "GitEverything isolated clone publisher"],
    ["user.email", "clone@example.invalid"],
    ["commit.gpgsign", "false"],
    ["core.autocrlf", "false"],
  ])
    p("config", key, value);
  writeFileSync(path.join(publisher, proofFile), proofContents);
  p("add", "--", proofFile);
  p("commit", "-m", "independent native clone evidence");
  const url = pathToFileURL(source).href;
  p("remote", "add", "origin", url);
  p("push", "origin", "main");
  const b = (...args) => gitAt(source, ...args);
  const head = p("rev-parse", "HEAD");
  const tree = p("rev-parse", "HEAD^{tree}");
  assert.notEqual(head, before.head);
  assert.equal(b("rev-parse", "refs/heads/main"), head);
  const sourceRefs = b("for-each-ref", "--format=%(refname) %(objectname)");
  const publisherTree = p("write-tree");
  assert.equal(p("status", "--porcelain"), "");
  mkdirSync(parent);
  mkdirSync(rejectedParent);
  mkdirSync(rejected);
  const sentinel = path.join(rejected, "do-not-overwrite.txt");
  writeFileSync(sentinel, sentinelContents);
  const guard = () => {
    assert.equal(process.env.GIT_ALLOW_PROTOCOL, "file");
    requireDirectChild(root, repo);
    for (const dir of [source, publisher, parent, rejectedParent])
      requireDirectChild(root, dir);
    requireDirectChild(rejectedParent, rejected);
    assert.ok(
      lstatSync(sentinel).isFile() && !lstatSync(sentinel).isSymbolicLink(),
    );
    let targetExists = true;
    try {
      lstatSync(target);
    } catch (e) {
      if (e.code === "ENOENT") targetExists = false;
      else throw e;
    }
    if (targetExists) requireDirectChild(parent, target);
    assert.equal(p("remote", "get-url", "--all", "origin"), url);
    assert.equal(p("remote", "get-url", "--push", "--all", "origin"), url);
    assert.equal(p("rev-parse", "HEAD"), head);
    assert.equal(b("rev-parse", "refs/heads/main"), head);
    assert.equal(
      b("for-each-ref", "--format=%(refname) %(objectname)"),
      sourceRefs,
    );
    assert.equal(p("write-tree"), publisherTree);
    assert.equal(p("status", "--porcelain"), "");
    assert.equal(
      readFileSync(path.join(publisher, proofFile), "utf8"),
      proofContents,
    );
    assert.deepEqual(
      baseline(),
      before,
      "Original checkout must remain byte/refs/index identical",
    );
    assert.equal(readFileSync(sentinel, "utf8"), sentinelContents);
    assert.deepEqual(
      readdirSync(rejected),
      ["do-not-overwrite.txt"],
      "Rejected destination must remain unmodified",
    );
  };
  const verifyClone = () => {
    guard();
    requireDirectChild(parent, target);
    const c = (...args) => gitAt(target, ...args);
    assert.equal(
      realpathSync(c("rev-parse", "--show-toplevel")),
      realpathSync(target),
    );
    assert.equal(c("branch", "--show-current"), "main");
    assert.equal(c("rev-parse", "HEAD"), head);
    assert.equal(c("rev-parse", "HEAD^{tree}"), tree);
    assert.equal(c("write-tree"), tree);
    assert.equal(c("status", "--porcelain"), "");
    assert.equal(c("rev-parse", "refs/remotes/origin/main"), head);
    assert.equal(c("remote", "get-url", "--all", "origin"), url);
    assert.equal(c("remote", "get-url", "--push", "--all", "origin"), url);
    // Windows clone may honor default core.autocrlf from Git for Windows;
    // verify blob and content modulo CRLF checkout normalization.
    assert.equal(c("show", "HEAD:" + proofFile), proofContents.trimEnd());
    assert.equal(
      readFileSync(path.join(target, proofFile), "utf8").replace(/\r\n/g, "\n"),
      proofContents,
    );
    assert.notEqual(
      realpathSync(c("rev-parse", "--absolute-git-dir")),
      realpathSync(g("rev-parse", "--absolute-git-dir")),
    );
    return {
      head,
      tree,
      branch: "main",
      sourceHead: b("rev-parse", "refs/heads/main"),
      originalHead: before.head,
    };
  };
  guard();
  return {
    source,
    publisher,
    parent,
    rejectedParent,
    target,
    rejected,
    url,
    head,
    tree,
    before,
    guard,
    verifyClone,
  };
}

/** Replace exactly the visible native input using committed keyboard events;
 * no programmatic DOM state updates or transient WebDriver /clear. */
export async function replaceNativeCloneInput({
  dom,
  api,
  until,
  click,
  guard,
  selector,
  value,
  keyboard,
  windowsBackspace,
  platform = process.platform,
}) {
  const snapshot = () =>
    dom(
      `const fields=[...document.querySelectorAll(${JSON.stringify(selector)})].filter(n=>n.getClientRects().length>0);if(fields.length!==1)return {count:fields.length};const f=fields[0];return {count:1,firstMatch:document.querySelector(${JSON.stringify(selector)})===f,value:f.value,focused:document.hasFocus()&&document.activeElement===f,start:f.selectionStart,end:f.selectionEnd};`,
    );
  const id = await click("css selector", selector);
  const initial = await until(async () => {
    const s = await snapshot();
    return s.count === 1 && s.firstMatch && s.focused && s;
  }, "focused exact Clone input");
  const wdKeys = (text) =>
    api("POST", "/element/" + id + "/value", { text, value: [...text] });
  guard();
  if (initial.value.length) {
    if (platform === "linux") keyboard("ctrl+a");
    else
      await wdKeys((platform === "darwin" ? "\uE03D" : "\uE009") + "a\uE000");
    await until(async () => {
      const s = await snapshot();
      return (
        s.count === 1 &&
        s.firstMatch &&
        s.focused &&
        s.value === initial.value &&
        s.start === 0 &&
        s.end === initial.value.length
      );
    }, "selected exact prior Clone field value");
    guard();
    const selected = await snapshot();
    assert.ok(
      selected.count === 1 &&
        selected.firstMatch &&
        selected.focused &&
        selected.value === initial.value &&
        selected.start === 0 &&
        selected.end === initial.value.length,
      "Lost exact native selection before deleting",
    );
    if (platform === "linux") keyboard("BackSpace");
    else if (platform === "win32") {
      assert.equal(typeof windowsBackspace, "function");
      windowsBackspace();
    } else {
      assert.equal(platform,"darwin");
      // Reuse the exact previously hosted Mac one-command selection/delete
      // transport; prior separate /value reset the selected range.
      await macWorktreeSelectedBackspace(api,id);
    }
    await until(async () => {
      const s = await snapshot();
      return s.count === 1 && s.firstMatch && s.focused && s.value === "";
    }, "committed empty Clone field");
  }
  guard();
  await wdKeys(value);
  await until(async () => {
    const s = await snapshot();
    return s.count === 1 && s.firstMatch && s.focused && s.value === value;
  }, "exact typed Clone field");
  return id;
}

export function assertNativeCloneIsolation(env = process.env) {
  assert.equal(env.GITHUB_ACTIONS, "true");
  assert.equal(env.GIT_ALLOW_PROTOCOL, "file");
  assert.ok(env.GE_NATIVE_DIR && env.GH_CONFIG_DIR);
  // Launch the actual app with an empty isolated gh configuration directory
  // and no tokens, because opening its real Clone dialog briefly initializes
  // the GitHub picker before URL is selected. Never inspect token contents.
  const nativeDir = realpathSync(env.GE_NATIVE_DIR);
  const ghConfig = realpathSync(env.GH_CONFIG_DIR);
  assert.equal(
    canonical(ghConfig),
    canonical(path.join(nativeDir, "gh-config")),
  );
  assert.ok(!lstatSync(env.GH_CONFIG_DIR).isSymbolicLink());
  mustNotExist(path.join(ghConfig, "hosts.yml"));
  assert.ok(
    !env.GH_HOST || env.GH_HOST === "github.com",
    "Unexpected provider host",
  );
  for (const name of [
    "GH_TOKEN",
    "GITHUB_TOKEN",
    "GH_ENTERPRISE_TOKEN",
    "GITHUB_ENTERPRISE_TOKEN",
    "GITLAB_TOKEN",
    "GLAB_TOKEN",
  ])
    assert.ok(
      !env[name],
      "Native clone requires no authenticated provider token: " + name,
    );
  return nativeDir;
}

export async function testNativeClone({ api, dom, until, repo, out, record }) {
  const nativeDir = assertNativeCloneIsolation();
  const root = path.join(nativeDir, "home");
  requireDirectChild(nativeDir, root);
  const f = seedNativeCloneFixture({ root, repo });
  const guard = () => {
    assertNativeCloneIsolation();
    f.guard();
  };
  const click = createNativeClick({ api, dom, until, guard, label: "clone" });
  const keyboard = (key) => {
    const r = spawnSync("xdotool", ["key", "--clearmodifiers", key], {
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(r.status, 0, r.stderr);
  };
  const windowsBackspace = () => {
    const key = spawnSync(
      "pwsh",
      [
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-File",
        "scripts/e2e-native-backspace-windows.ps1",
      ],
      { encoding: "utf8", timeout: 15000, windowsHide: true },
    );
    assert.equal(
      key.status,
      0,
      key.stderr || String(key.error || "Native Backspace failed"),
    );
    console.log(key.stdout?.trim());
  };
  const norm = (v) =>
    process.platform === "win32" ? v.replace(/\\/g, "/").toLowerCase() : v;
  const tabId = (p) => JSON.stringify(["repository", norm(p)]);
  const tab = (p) => "[data-work-tab=" + JSON.stringify(tabId(p)) + "]";
  const tabs = () =>
    dom(
      'return [...document.querySelectorAll("[data-work-tab]")].map(n=>n.dataset.workTab).filter(id=>id?.startsWith("[\\\"repository\\\","))',
    );
  const active = (p) =>
    dom(
      `return document.querySelector(${JSON.stringify(tab(p))})?.getAttribute("aria-selected")==="true"`,
    );
  const dialog = '[data-slot="dialog-content"][data-open]';
  const fieldUrl =
    dialog + ' input[placeholder="https://github.com/user/repo.git"]';
  const fieldPath =
    dialog + ' input[placeholder="Choose a folder to clone into…"]';
  const input = (selector, value) =>
    replaceNativeCloneInput({
      dom,
      api,
      until,
      click,
      guard,
      selector,
      value,
      keyboard,
      windowsBackspace,
    });
  const clickText = (text) =>
    click(
      "xpath",
      `//*[@data-slot='dialog-content' and @data-open]//button[normalize-space(.)=${JSON.stringify(text)} and not(@disabled) and not(@aria-disabled='true')]`,
    );
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(path.join(out, name), png);
  };
  const goRepos = async () => {
    await click("css selector", '[data-work-tab="repositories"]');
    await until(
      () =>
        dom(
          'return document.querySelector(\'[data-work-tab="repositories"]\')?.getAttribute("aria-selected")==="true"',
        ),
      "actual Repositories tab",
    );
  };
  await until(() => active(repo), "original fixture checkout before Clone");
  const beforeTabs = await tabs();
  assert.ok(beforeTabs.includes(tabId(repo)));
  assert.ok(!beforeTabs.includes(tabId(f.target)));
  const assertCloneForm = async (parent) => {
    const state = await dom(
      `const d=document.querySelector(${JSON.stringify(dialog)}); const checkbox=[...(d?.querySelectorAll("label")??[])].find(n=>n.innerText.trim()==="Clone submodules")?.querySelector('[role="checkbox"]');return {url:document.querySelector(${JSON.stringify(fieldUrl)})?.value,destination:document.querySelector(${JSON.stringify(fieldPath)})?.value,submodules:checkbox?.getAttribute("aria-checked")};`,
    );
    assert.deepEqual(state, {
      url: f.url,
      destination: parent,
      submodules: "false",
    });
    guard();
  };
  const setup = async (parent) => {
    await click(
      "xpath",
      '//*[@aria-label="Repository actions"]//button[normalize-space(.)="Clone" and not(@disabled)]',
    );
    await until(
      () =>
        dom(
          `return document.querySelector(${JSON.stringify(dialog)})?.innerText.includes("Clone a repository")`,
        ),
      "actual Clone dialog",
    );
    await click(
      "xpath",
      '//*[@data-slot="dialog-content" and @data-open]//*[@role="tab" and normalize-space(.)="URL"]',
    );
    await input(fieldUrl, f.url);
    await input(fieldPath, parent);
    await until(
      () =>
        dom(
          `const d=document.querySelector(${JSON.stringify(dialog)});const expected=${JSON.stringify(norm(path.join(parent, "FixtureCloneSource")))};return !!d&&[...d.querySelectorAll('p span')].some(e=>${process.platform === "win32" ? 'e.textContent.replace(/\\\\/g,"/").toLowerCase()' : "e.textContent"}===expected&&e.getClientRects().length>0)`,
        ),
      "exact clone destination preview",
    );
    await assertCloneForm(parent);
  };
  await goRepos();
  await setup(f.parent);
  await shot("native-clone-cancel-ready.png");
  await clickText("Cancel");
  await until(
    () => dom(`return !document.querySelector(${JSON.stringify(dialog)})`),
    "native Clone cancel",
  );
  guard();
  assert.ok(!existsSync(f.target));
  assert.deepEqual(await tabs(), beforeTabs);
  await setup(f.rejectedParent);
  await assertCloneForm(f.rejectedParent);
  await clickText("Clone");
  // Git refuses nonempty existing destinations. Never treat a generic failure
  // (e.g. file protocol refused) as this expected refusal. No bypass if the
  // actual UI/backend cannot clone file://.
  await until(
    () =>
      dom(
        `return !!document.querySelector(${JSON.stringify(dialog)})&&[...document.querySelectorAll('[data-sonner-toast]')].some(t=>/already exists|not an empty directory/i.test(t.innerText))`,
      ),
    "visible existing nonempty clone destination refusal",
    60000,
  );
  await shot("native-clone-refused.png");
  guard();
  assert.ok(!existsSync(f.target));
  assert.deepEqual(await tabs(), beforeTabs);
  await input(fieldPath, f.parent);
  await assertCloneForm(f.parent);
  await clickText("Clone");
  await until(
    async () =>
      existsSync(path.join(f.target, ".git")) && (await active(f.target)),
    "actual clone opens exact new checkout",
    60000,
  );
  await until(
    () => dom(`return !document.querySelector(${JSON.stringify(dialog)})`),
    "successful Clone dialog closes",
  );
  const exact = f.verifyClone();
  assert.deepEqual(
    new Set(await tabs()),
    new Set([...beforeTabs, tabId(f.target)]),
  );
  assert.equal((await tabs()).filter((id) => id === tabId(f.target)).length, 1);
  assert.ok(!(await tabs()).includes(tabId(f.rejected)));
  await shot("native-clone-opened.png");
  // Repositories lists the successfully validated clone once, and never the
  // refused destination. Reopening it must reuse its exact document tab.
  await goRepos();
  const prior = await tabs();
  const search = 'input[placeholder="Search name, owner, or path"]';
  await input(search, "FixtureCloneSource");
  const rows = async () =>
    dom(
      `return [...document.querySelectorAll('[data-repo-path]')].filter(e=>e.getClientRects().length>0).map(e=>e.dataset.repoPath)`,
    );
  let listed;
  await until(async () => {
    listed = await rows();
    return (
      listed.filter((p) => norm(p) === norm(f.target)).length === 1 &&
      !listed.some((p) => norm(p) === norm(f.rejected))
    );
  }, "actual recents contains exact clone once and not refused path");
  const exactPath = listed.find((p) => norm(p) === norm(f.target));
  await click(
    "css selector",
    "[data-repo-path=" + JSON.stringify(exactPath) + "] [role=option]",
  );
  await until(
    () => active(f.target),
    "real Repositories reopen selects same clone",
  );
  assert.deepEqual(await tabs(), prior);
  f.verifyClone();
  await click("css selector", tab(repo));
  await until(() => active(repo), "restore original fixture checkout tab");
  guard();
  await shot("native-clone-restored-original.png");
  record(
    "GE-REP-001",
    "actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout",
    {
      ...exact,
      cancelledNoPath: true,
      refusedPathUnchanged: true,
      noInvalidTabOrRecent: true,
      exactCloneIndex: true,
      sameBranchDistinctIdentity: true,
      originalCheckoutUnchanged: true,
      repeatReusesTab: true,
      originalTabRestored: true,
    },
  );
}
