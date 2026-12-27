// Native UI menu + OS clipboard evidence, only on a disposable hosted fixture.
// Never inspect an existing desktop clipboard. Replace it with a unique
// synthetic sentinel before each read. Do not launch editors or terminals.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { guardStashFixture } from "./e2e-native-stash.mjs";

const expectedRunner = { linux: "Linux", win32: "Windows", darwin: "macOS" };
const foldPath = (p) =>
  process.platform === "win32"
    ? p.replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "")
    : p.replace(/\/+$/, "");

export function assertNativeClipboardFixture({ env, platform, repo, git }) {
  assert.equal(env.GITHUB_ACTIONS, "true", "Only disposable hosted CI");
  assert.equal(
    env.RUNNER_OS,
    expectedRunner[platform],
    "Native platform identity",
  );
  assert.ok(expectedRunner[platform] && env.GE_NATIVE_DIR);
  if (platform === "linux") assert.ok(env.DISPLAY, "Private Xvfb required");
  const root = path.join(env.GE_NATIVE_DIR, "home");
  guardStashFixture({ repo, root, git });
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(
    realpathSync(repo),
    realpathSync(path.join(root, "FixtureCheckout")),
  );
}
export function clipboardCommand(platform, operation) {
  assert.ok(["read", "write"].includes(operation));
  if (platform === "linux")
    return [
      "xclip",
      ["-selection", "clipboard", operation === "read" ? "-o" : "-i"],
    ];
  if (platform === "darwin")
    return [operation === "read" ? "pbpaste" : "pbcopy", []];
  if (platform === "win32")
    return [
      "powershell.exe",
      [
        "-NoProfile",
        "-STA",
        "-NonInteractive",
        "-Command",
        "[Console]::InputEncoding=[Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); " +
          (operation === "read"
            ? "[Console]::Out.Write([string](Get-Clipboard -Raw))"
            : "Set-Clipboard -Value ([Console]::In.ReadToEnd())"),
      ],
    ];
  throw new Error("Unsupported native clipboard platform");
}
function clipboard(operation, value) {
  const [program, args] = clipboardCommand(process.platform, operation);
  const run = spawnSync(program, args, {
    encoding: "utf8",
    timeout: 10000,
    ...(operation === "write"
      ? { input: value, stdio: ["pipe", "ignore", "ignore"] }
      : {}),
  });
  assert.equal(
    run.status,
    0,
    "Isolated native clipboard " + operation + " failed",
  );
  return operation === "read" ? run.stdout : undefined;
}

export async function testNativeRepoClipboard({
  api,
  dom,
  until,
  git,
  repo,
  out,
  record,
}) {
  const guard = () =>
    assertNativeClipboardFixture({
      env: process.env,
      platform: process.platform,
      repo,
      git,
    });
  guard();
  const head = git("rev-parse", "HEAD"),
    index = git("write-tree");
  const invariant = () => {
    guard();
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("write-tree"), index);
  };
  const click = async (using, value) => {
    const hit = async () =>
      dom(`const q=${JSON.stringify(value)}, using=${JSON.stringify(using)};
      const node=using==="xpath"?document.evaluate(q,document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue:document.querySelector(q);
      if(!node)return false; const r=node.getBoundingClientRect(), h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return r.width>0&&r.height>0&&!node.disabled&&node.getAttribute("aria-disabled")!=="true"&&!!h&&(h===node||node.contains(h));`);
    await until(hit, "actual visible clipboard action " + value);
    const e = await api("POST", "/element", { using, value });
    const id = e?.["element-6066-11e4-a52e-4f735466cecf"];
    assert.ok(id);
    invariant();
    await api("POST", "/element/" + id + "/click", {});
  };
  const repoTab = JSON.stringify(["repository", foldPath(repo)]);
  const selected = (id) =>
    dom(
      `return [...document.querySelectorAll("[data-work-tab][role=tab]")].some(b=>b.dataset.workTab===${JSON.stringify(id)}&&b.getAttribute("aria-selected")==="true")`,
    );
  assert.equal(await selected(repoTab), true);
  await click("css selector", 'button[data-work-tab="repositories"]');
  await until(
    () => selected("repositories"),
    "actual Repositories tab selected",
  );
  const actualRow = await until(
    () =>
      dom(`const want=${JSON.stringify(foldPath(repo))};
    return [...document.querySelectorAll("[data-repo-path]")].find(e=>{
      const p=e.dataset.repoPath,r=e.getBoundingClientRect();
      const norm=${process.platform === "win32" ? 'p.replace(/\\\\/g,"/").toLowerCase().replace(/\\/+$/,"")' : 'p.replace(/\\/+$/,"")'};
      return norm===want&&r.width>0&&r.height>0;})?.dataset.repoPath??null;`),
    "exact visible repository row",
  );
  assert.equal(foldPath(actualRow), foldPath(repo));
  const card = "[data-repo-path=" + JSON.stringify(actualRow) + "]";
  const actionButton =
    card + ' button[aria-label="Actions for FixtureCheckout"]';
  const openCopy = async (label, expected) => {
    invariant();
    const sentinel = "GE-E2E-clipboard-sentinel-" + randomUUID();
    clipboard("write", sentinel);
    await until(
      () => clipboard("read") === sentinel,
      "synthetic clipboard seed",
    );
    await click("css selector", actionButton);
    await click(
      "xpath",
      '//*[@role="menuitem" and normalize-space(.)=' +
        JSON.stringify(label) +
        "]",
    );
    await until(
      () => clipboard("read") === expected,
      "actual native clipboard exact copied text",
    );
    await until(
      () =>
        dom(
          'return ![...document.querySelectorAll("[role=menu]")].some(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0)',
        ),
      "repository menu closed",
    );
  };
  try {
    await openCopy("Copy repo name", "FixtureCheckout");
    await openCopy("Copy repo path", actualRow);
    invariant();
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(png.length > 1000);
    writeFileSync(path.join(out, "native-repo-clipboard.png"), png);
  } finally {
    // Do not read or restore any pre-test clipboard content.
    clipboard("write", "GE-E2E-clipboard-test-finished");
  }
  const original = await until(
    () =>
      dom(
        `return [...document.querySelectorAll("[data-work-tab][role=tab]")].find(b=>b.dataset.workTab===${JSON.stringify(repoTab)})?.id??null`,
      ),
    "original exact tab",
  );
  await click("css selector", "button[id=" + JSON.stringify(original) + "]");
  await until(() => selected(repoTab), "original repo tab restored");
  // Reopening can retain All Files, whose ordinary inventory does not show
  // the Changes-only empty state needed by the following Stash/Branch tests.
  // Choose the actual scope while the independently verified checkout is clean.
  const scope =
    '[data-repo-tab="changes"] [role="switch"][aria-label="All files"]';
  await until(
    () => dom(`return !!document.querySelector(${JSON.stringify(scope)})`),
    "actual original repository file scope",
  );
  if (
    await dom(
      `return document.querySelector(${JSON.stringify(scope)}).getAttribute('aria-checked')==='true'`,
    )
  ) {
    invariant();
    await click("css selector", scope + '[aria-checked="true"]');
  }
  await until(
    () =>
      dom(
        `return document.querySelector(${JSON.stringify(scope)})?.getAttribute('aria-checked')==='false'`,
      ),
    "original repo Changes-only scope",
  );
  await until(
    () =>
      dom(
        'return [...document.querySelectorAll("p,span,div")].some(e=>e.textContent.trim()==="No local changes"&&e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0)',
      ),
    "original local repository controls",
  );
  invariant();
  record(
    "GE-REP-006",
    "actual native repository context menu copies exact name and checkout path to the OS clipboard",
    {
      repoIdentityExact: true,
      nameExact: true,
      pathExact: true,
      syntheticClipboardSentinel: true,
      headIndexUnchanged: true,
    },
  );
}
