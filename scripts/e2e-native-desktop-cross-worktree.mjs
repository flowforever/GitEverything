// Actual native Win/mac Worktree Create/Open in two independent local repos.
// The secondary root is preseeded, never cloned; no provider or network. The
// Mac recents fixture is documented separately and does not prove native picker.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  DESKTOP_CROSS_BRANCH,
  hostedCrossWorktreeFixture,
} from "./e2e-native-desktop-cross-worktree-fixtures.mjs";
import { normalizeFixturePath as norm } from "./e2e-native-desktop-git-fixtures.mjs";
import { macWorktreeSelectedBackspace } from "./e2e-native-worktree-search.mjs";

const button = (label) =>
  '//*[@data-slot="dialog-content" and @data-open]//button[normalize-space(.)=' +
  JSON.stringify(label) +
  ' and not(@disabled) and not(@aria-disabled="true")]';
const dlg = '[data-slot="dialog-content"][data-open]';
const w3cKeys = (api, id, text) =>
  api("POST", "/element/" + id + "/value", { text, value: [...text] });
export async function replaceDesktopWorktreeField({
  selector,
  value,
  api,
  dom,
  until,
  click,
  guard,
  active,
  windowsBackspace,
  platform = process.platform,
}) {
  assert.ok(["win32", "darwin"].includes(platform));
  assert.equal(typeof value, "string");
  assert.ok(value.length);
  const snapshot = () =>
    dom(
      `const s=${JSON.stringify(selector)},nodes=[...document.querySelectorAll(s)].filter(n=>n.getClientRects().length>0);if(nodes.length!==1)return {count:nodes.length};const n=nodes[0];return {count:1,firstMatch:document.querySelector(s)===n,value:n.value,focused:document.hasFocus()&&document.activeElement===n,start:n.selectionStart,end:n.selectionEnd};`,
    );
  const id = await click("css selector", selector);
  const initial = await until(async () => {
    const s = await snapshot();
    return s.count === 1 && s.firstMatch && s.focused ? s : false;
  }, "actual focused Worktree form field");
  guard();
  assert.equal(await active(), true);
  if (initial.value.length) {
    await w3cKeys(
      api,
      id,
      (platform === "darwin" ? "\uE03D" : "\uE009") + "a\uE000",
    );
    const fully = (s) =>
      s.count === 1 &&
      s.firstMatch &&
      s.focused &&
      s.value === initial.value &&
      s.start === 0 &&
      s.end === initial.value.length;
    await until(
      async () => fully(await snapshot()),
      "exact actual selected Worktree input value",
    );
    guard();
    assert.equal(await active(), true);
    assert.ok(
      fully(await snapshot()),
      "Exact selected range changed before native deletion",
    );
    if (platform === "win32") windowsBackspace();
    else await macWorktreeSelectedBackspace(api, id);
    await until(async () => {
      const s = await snapshot();
      return s.count === 1 && s.firstMatch && s.focused && s.value === "";
    }, "actual committed empty Worktree input");
  }
  guard();
  assert.equal(await active(), true);
  await w3cKeys(api, id, value);
  await until(async () => {
    const s = await snapshot();
    return s.count === 1 && s.firstMatch && s.focused && s.value === value;
  }, "actual exact typed Worktree form value");
}
export async function testNativeDesktopCrossWorktree(args) {
  const { api, dom, until, repo, out, record } = args,
    f = hostedCrossWorktreeFixture({ repo, out });
  const tab = (key) => "[data-work-tab=" + JSON.stringify(key) + "]";
  const repoTab = (p) => tab(JSON.stringify(["repository", norm(p)]));
  const active = (selector) =>
    dom(
      `return [...document.querySelectorAll(${JSON.stringify(selector)})].filter(n=>n.getClientRects().length>0&&n.getAttribute("aria-selected")==="true").length===1`,
    );
  const click = createNativeClick({
    api,
    dom,
    until,
    guard: f.guard,
    label: "desktop cross-repo worktree",
  });
  const shot = async (name, data) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(path.join(out, name + ".png"), png);
    if (data)
      writeFileSync(
        path.join(out, name + ".json"),
        JSON.stringify(data, null, 2) + "\n",
      );
  };
  const all = tab("all-worktrees");
  assert.equal(await active(repoTab(repo)), true);
  await click("css selector", tab("repositories"));
  await until(() => active(tab("repositories")), "actual Repositories");
  if (process.platform === "win32") {
    const pickerOut = path.join(out, "desktop-cross-second-picker");
    mkdirSync(pickerOut);
    const opening = click(
      "xpath",
      '//button[normalize-space(.)="Open repository"]',
    );
    opening.catch(() => {});
    // Exact nested home/FixtureCheckout satisfies the unchanged, proven
    // Native HWND picker guard; actual PID and executable remain original.
    const result = await promisify(execFile)(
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
          GE_NATIVE_DIR: path.join(f.root, "desktop-worktrees"),
          GE_NATIVE_REPO: f.second,
          GE_E2E_OUTPUT_DIR: pickerOut,
        },
      },
    ).then(
      ({ stdout, stderr }) => ({ status: 0, stdout, stderr }),
      (e) => ({
        status: e.code,
        stdout: e.stdout,
        stderr: e.stderr ?? e.message,
      }),
    );
    const log = (result.stdout ?? "") + (result.stderr ?? "");
    writeFileSync(path.join(pickerOut, "native-picker.log"), log);
    assert.equal(result.status, 0, log);
    await opening;
  } else {
    // Actual seeded path record, not a native Folder picker assertion.
    const row = await until(async () => {
      const paths = await dom(
        "return [...document.querySelectorAll('[data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)",
      );
      const matches = paths.filter((p) => norm(p) === norm(f.second));
      return matches.length === 1 ? matches[0] : false;
    }, "actual exact seeded secondary Repo row");
    await click(
      "css selector",
      "[data-repo-path=" + JSON.stringify(row) + "] [role=option]",
    );
  }
  await until(
    () => active(repoTab(f.second)),
    "exact independent secondary Repo tab",
  );
  f.guard();
  await shot("native-desktop-cross-secondary-open", {
    path: f.second,
    primary: f.repo,
    nativePicker: process.platform === "win32",
  });
  const windowsBackspace = () => {
    const r = spawnSync(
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
      r.status,
      0,
      r.stderr || String(r.error || "Native Backspace failed"),
    );
  };
  const proofs = [];
  for (const c of f.cases) {
    if (!(await active(repoTab(c.repo))))
      await click("css selector", repoTab(c.repo));
    await until(
      () => active(repoTab(c.repo)),
      "exact current primary " + c.owner,
    );
    const exact = async (using, value) => {
      assert.equal(await active(repoTab(c.repo)), true);
      return click(using, value);
    };
    const visible = () =>
      dom(
        "return [...document.querySelectorAll('[data-repo-tab=\"worktrees\"] .ge-worktrees-page')].some(n=>n.getClientRects().length>0)",
      );
    if (!(await visible()))
      await exact(
        "xpath",
        '//button[normalize-space(.)="Worktrees" and not(ancestor::*[@hidden or contains(@style,"display: none")])]',
      );
    await until(visible, "actual Worktrees page");
    await until(
      () =>
        dom(
          "return [...document.querySelectorAll('button[aria-expanded]')].some(b=>b.getClientRects().length>0&&b.textContent.trim()==='main')",
        ),
      "actual main branch toolbar",
    );
    const createButton =
      '//div[@data-repo-tab="worktrees" and not(ancestor::*[@hidden or contains(@style,"display: none")])]//button[normalize-space(.)="New worktree" and not(@disabled)]';
    await exact("xpath", createButton);
    const type = (selector, value) =>
      replaceDesktopWorktreeField({
        selector,
        value,
        api,
        dom,
        until,
        click: exact,
        guard: f.guard,
        active: () => active(repoTab(c.repo)),
        windowsBackspace,
      });
    await until(
      () => dom("return !!document.querySelector('#wt-new-branch')"),
      "actual new Worktree form",
    );
    await type("#wt-new-branch", DESKTOP_CROSS_BRANCH);
    await until(
      () => dom("return !!document.querySelector('#wt-path')?.value"),
      "actual derived worktree folder",
    );
    await type("#wt-path", c.linked);
    const form = await until(async () => {
      const v = await dom(
        `const d=document.querySelector(${JSON.stringify(dlg)});return {title:d?.querySelector('[data-slot="dialog-title"]')?.textContent.trim(),branch:document.querySelector('#wt-new-branch')?.value,base:document.querySelector('#wt-base')?.innerText.trim(),folder:document.querySelector('#wt-path')?.value,full:document.querySelector('#wt-path-full')?.textContent,button:[...(d?.querySelectorAll("button")??[])].some(b=>b.innerText.trim()==="Create worktree"&&!b.disabled&&b.getAttribute("aria-disabled")!=="true")}`,
      );
      return v.title === "New worktree" &&
        v.branch === DESKTOP_CROSS_BRANCH &&
        v.base === "main" &&
        v.folder === c.linked &&
        typeof v.full === "string" &&
        norm(v.full) === norm(c.linked) &&
        v.button
        ? v
        : false;
    }, "explicit exact base/branch/folder/preview");
    f.guard();
    await shot("native-desktop-cross-" + c.owner + "-confirm", {
      repo: c.repo,
      form,
    });
    await exact("xpath", button("Create worktree"));
    await until(
      () => {
        try {
          return lstatSync(path.join(c.linked, ".git")).isFile();
        } catch {
          return false;
        }
      },
      "actual GUI created linked checkout",
      60000,
    );
    await until(
      () =>
        dom(
          `const d=document.querySelector(${JSON.stringify(dlg)});return !!d&&!!d.querySelector('button[data-slot="dialog-close"]')&&!d.querySelector('#wt-new-branch')`,
        ),
      "actual Worktree create settled",
      30000,
    );
    const proof = f.acceptCreated(c);
    proofs.push({ repo: c.repo, linked: c.linked, owner: c.owner, ...proof });
    f.guard();
    await exact("css selector", dlg + ' button[data-slot="dialog-close"]');
    await until(
      () => dom(`return !document.querySelector(${JSON.stringify(dlg)})`),
      "actual list dialog closed",
    );
    await until(async () => {
      const r = await dom(
        "return [...document.querySelectorAll('button[data-wt-page-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.wtPagePath)",
      );
      return r.some((p) => norm(p) === norm(c.linked));
    }, "actual exact created linked row in its primary");
    await shot("native-desktop-cross-" + c.owner + "-created", { form, proof });
    f.guard();
  }
  assert.notEqual(proofs[0].head, proofs[1].head);
  assert.notEqual(norm(proofs[0].gitDir), norm(proofs[1].gitDir));
  await click("css selector", tab("repositories"));
  await until(() => active(tab("repositories")), "actual Repositories");
  await click("css selector", 'button[aria-label="Manage all worktrees"]');
  await until(() => active(all), "actual global Worktrees");
  await click("css selector", 'button[aria-label="Refresh worktrees"]');
  const rows = () =>
    dom(
      `const page=[...document.querySelectorAll('section[aria-label="All worktrees"]')].find(n=>n.getClientRects().length>0);return page&&[...page.querySelectorAll('button[data-wt-page-path]')].filter(n=>n.getClientRects().length>0).map(n=>({path:n.dataset.wtPagePath,text:n.closest("li").innerText,titles:[...n.closest("li").querySelectorAll("[title]")].map(x=>x.title)}))`,
    );
  const exactRows = async () => {
    const v = await rows();
    return v?.length === 2 &&
      proofs.every(
        (p) =>
          v.filter(
            (row) =>
              norm(row.path) === norm(p.linked) &&
              row.text.includes(DESKTOP_CROSS_BRANCH) &&
              row.text.includes("Linked") &&
              row.text.includes("Clean") &&
              row.titles.includes(p.head),
          ).length === 1,
      )
      ? v
      : false;
  };
  const global = await until(
    exactRows,
    "exact two independent globally linked rows",
  );
  await shot("native-desktop-cross-global", { proofs, global });
  for (const c of f.cases) {
    assert.equal(await active(all), true);
    const current = await until(exactRows, "exact two rows before open");
    const p = current.find((row) => norm(row.path) === norm(c.linked)).path;
    await click(
      "css selector",
      "section[aria-label='All worktrees'] button[data-wt-page-path=" +
        JSON.stringify(p) +
        "]",
    );
    await until(
      () => active(repoTab(c.linked)),
      "actual exact independent linked checkout active",
    );
    f.guard();
    await shot("native-desktop-cross-" + c.owner + "-opened", {
      repo: c.repo,
      linked: c.linked,
    });
    await click("css selector", all);
    await until(() => active(all), "actual return to global manager");
  }
  await click("css selector", repoTab(f.repo));
  await until(() => active(repoTab(f.repo)), "restore original primary");
  f.guard();
  record(
    "GE-WT-001",
    "actual GUI Create same-name branch in two independent repositories; exact HEAD/index, global list and both opened checkout identities",
    {
      sameBranch: DESKTOP_CROSS_BRANCH,
      separateGitDirs: true,
      distinctRepoHeads: true,
      exactBothCreated: true,
      exactBothTabs: true,
      globalLinkedOnly: true,
      mainStatesUnchanged: true,
      secondRepoNativePicker: process.platform === "win32",
    },
  );
}
