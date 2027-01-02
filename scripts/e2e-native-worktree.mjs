// Create/open/cancel removal/force-remove only a disposable linked checkout,
// through REAL native app controls. Git CLI below is strictly read-only;
// one synthetic untracked file is created inside the verified fixture.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { linuxNativeObserverOptions } from "./e2e-native-git-observer.mjs";
import {
  createNativeClick,
  nativeWorktreesKeys,
  openObservedNativeWorktreesKeyboard,
} from "./e2e-native-click.mjs";
import {
  clearNativeWorktreeSearch,
  macWorktreeSelectedBackspace,
  worktreeSearchSnapshot,
} from "./e2e-native-worktree-search.mjs";

const norm = (p) =>
  /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(p)
    ? p.replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "")
    : p.replace(/\/+$/, "");
const tabId = (p) => JSON.stringify(["repository", norm(p)]);

// Read only the exact visible inline Worktrees page and row. Menu actions
// live in a Base UI popup, not inside the old inline Remove button. Serialize
// this helper into the actual native WebView; it never clicks or changes Git.
export function nativeWorktreeRowMenu(
  doc,
  computedStyle,
  expectedPath,
  branch,
  windows,
  primary,
  open,
) {
  const visible = (element) => {
    if (!element || element.closest("[hidden], [aria-hidden='true'], [inert]"))
      return false;
    const rect = element.getBoundingClientRect();
    const style = computedStyle(element);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      element.getClientRects().length > 0 &&
      style.visibility === "visible" &&
      style.display !== "none" &&
      style.opacity !== "0"
    );
  };
  const normal = (p) =>
    (windows ? p.replace(/\\/g, "/").toLowerCase() : p).replace(/\/+$/, "");
  const only = (elements) => elements.length === 1 ? elements[0] : null;
  const disabled = (element) =>
    element.disabled || element.getAttribute("aria-disabled") === "true" ||
    element.hasAttribute("data-disabled");
  const exactId = (element) =>
    !!element.id &&
    only(Array.from(doc.querySelectorAll("[id]")).filter(n => n.id === element.id)) === element;
  if (
    Array.from(doc.querySelectorAll('[data-slot="dialog-content"][data-open]')).some(visible) ||
    doc.querySelector("#wt-new-branch")
  ) return null;
  const page = only(Array.from(doc.querySelectorAll(".ge-worktrees-page")).filter(visible));
  if (!page) return null;
  const row = only(Array.from(page.querySelectorAll("li.ge-worktree-row")).filter(r => {
    if (!visible(r)) return false;
    const path = only(Array.from(r.querySelectorAll("button[data-wt-page-path]")).filter(visible));
    return path && normal(path.getAttribute("data-wt-page-path")) === expectedPath;
  }));
  if (!row) return null;
  const pathButton = only(Array.from(row.querySelectorAll("button[data-wt-page-path]")).filter(visible));
  const branchLabel = only(Array.from(row.querySelectorAll("span[title]")).filter(n =>
    visible(n) && n.getAttribute("title") === branch && n.textContent.trim() === branch));
  const rowKind = only(Array.from(row.querySelectorAll("p")).filter(n =>
    visible(n) && n.textContent.trim() === (primary ? "Current · Primary" : "Linked")));
  if (!pathButton || !branchLabel || !rowKind ||
      (primary ? row.getAttribute("data-current") !== "true" || !disabled(pathButton) :
        row.getAttribute("data-current") === "true" || disabled(pathButton))) return null;
  const trigger = only(Array.from(row.querySelectorAll(
    'button[data-slot="dropdown-menu-trigger"][aria-haspopup="menu"]')).filter(n =>
    visible(n) && n.getAttribute("aria-label") === "Actions for " + branch));
  if (!trigger || !exactId(trigger) || disabled(trigger) ||
      trigger.getAttribute("aria-expanded") !== String(open)) return null;
  const repair = Array.from(page.querySelectorAll("button")).filter(n =>
    visible(n) && n.textContent.trim() === "Repair links");
  if (repair.length > 1 || repair.some(disabled)) return null;
  const result = {
    triggerId: trigger.id,
    rowPath: pathButton.getAttribute("data-wt-page-path"),
    repairAvailable: repair.length === 1,
  };
  const menus = Array.from(doc.querySelectorAll(
    '[data-slot="dropdown-menu-content"][data-open][role="menu"]')).filter(visible);
  if (!open) return menus.length === 0 ? result : null;
  const menu = only(menus);
  if (!menu || !exactId(menu) || trigger.getAttribute("aria-controls") !== menu.id ||
      (menu.getAttribute("aria-labelledby") && menu.getAttribute("aria-labelledby") !== trigger.id)) return null;
  const item = only(Array.from(menu.querySelectorAll(
    '[data-slot="dropdown-menu-item"][role="menuitem"]')).filter(n =>
    visible(n) && n.textContent.trim().startsWith("Remove worktree")));
  if (!item || !exactId(item) || item.getAttribute("data-variant") !== "destructive" ||
      item.textContent.trim() !== (primary ? "Remove worktree… (primary)" : "Remove worktree…") ||
      (primary ? item.getAttribute("aria-disabled") !== "true" : disabled(item))) return null;
  return {...result, menuId: menu.id, removeId: item.id, removeDisabled: primary};
}

// Inline New worktree now closes after successful creation. A missing form
// alone is insufficient: the actual new linked row and Repair links control
// must be visible on the same inline page. Git creation checks still follow.
export function nativeWorktreeCreationComplete(
  doc, computedStyle, expectedPath, branch, windows, rowState = nativeWorktreeRowMenu,
) {
  return rowState(doc, computedStyle, expectedPath, branch, windows, false, false)?.repairAvailable === true;
}

// The actual destructive confirmation must identify our exact linked path and
// branch before any cancel or confirm button is used, never the primary.
export function nativeWorktreeRemovalDialog(doc, computedStyle, expectedPath, branch, windows) {
  const visible = n => n && n.getClientRects().length > 0 &&
    !n.closest("[hidden], [aria-hidden='true'], [inert]") &&
    computedStyle(n).visibility === "visible" && computedStyle(n).display !== "none" &&
    computedStyle(n).opacity !== "0";
  const normal = p => (windows ? p.replace(/\\/g, "/").toLowerCase() : p).replace(/\/+$/, "");
  const dialogs = Array.from(doc.querySelectorAll('[data-slot="dialog-content"][data-open]')).filter(visible);
  if (dialogs.length !== 1) return false;
  const d = dialogs[0], title = d.querySelector('[data-slot="dialog-title"]');
  if (!visible(title) || title.textContent.trim() !== "Delete this worktree?") return false;
  const paths = Array.from(d.querySelectorAll("span")).filter(n => visible(n) && normal(n.textContent) === expectedPath);
  const branches = Array.from(d.querySelectorAll('[data-slot="dialog-description"] span')).filter(n =>
    visible(n) && n.textContent.trim() === branch);
  return paths.length === 1 && branches.length === 1;
}

export async function testNativeWorktree(args) {
  await testOneNativeWorktree(args, "dirty");
  await testOneNativeWorktree(args, "clean");
}

async function testOneNativeWorktree(
  { api, dom, until, git, repo, out, record },
  mode,
) {
  assert.ok(["dirty", "clean"].includes(mode));
  const clean = mode === "clean";
  const root = path.join(process.env.GE_NATIVE_DIR, "home");
  assert.equal(
    realpathSync(repo),
    realpathSync(path.join(root, "FixtureCheckout")),
  );
  const linkedName = clean ? "FixtureLinkedClean" : "FixtureLinked";
  const linked = path.join(root, linkedName);
  const expectedRepo = norm(path.join(realpathSync(root), "FixtureCheckout"));
  const expectedLinked = norm(path.join(realpathSync(root), linkedName));
  const branch = clean ? "e2e-native-linked-clean" : "e2e-native-linked";
  const dirty = path.join(linked, "e2e-dirty.txt");
  const dirtyText = "fixture dirty changes; removal confirmation test\n";
  assert.ok(!existsSync(linked));
  assert.equal(git("remote"), "");
  assert.equal(git("branch", "--show-current"), "main");
  assert.equal(git("status", "--porcelain"), "");
  const head = git("rev-parse", "HEAD"),
    tree = git("write-tree");
  const before = git("worktree", "list", "--porcelain");
  assert.equal(
    before.split(/\r?\n/).filter((l) => l.startsWith("worktree ")).length,
    1,
  );
  assert.ok(!git("branch", "--list", branch));
  const mainContent = readFileSync(path.join(repo, "e2e-file.txt"), "utf8");

  const element = async (using, value) =>
    until(async () => {
      const e = await api("POST", "/element", { using, value });
      return e?.["element-6066-11e4-a52e-4f735466cecf"];
    }, "exact Worktree control " + value);
  // Every real click still acts only inside the original disposable fixture;
  // verify the main checkout remains clean and one allowed linked path exists
  // at most, even when a closing dialog makes the first click intercepted.
  const guard = () => {
    assert.equal(
      realpathSync(repo),
      realpathSync(path.join(root, "FixtureCheckout")),
    );
    assert.equal(git("remote"), "");
    assert.equal(git("branch", "--show-current"), "main");
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(git("write-tree"), tree);
    assert.equal(git("status", "--porcelain"), "");
    const paths = git("worktree", "list", "--porcelain")
      .split(/\r?\n/)
      .filter((l) => l.startsWith("worktree "))
      .map((l) => norm(realpathSync(l.slice(9))));
    assert.ok(paths.length === 1 || paths.length === 2);
    assert.ok(paths.includes(expectedRepo));
    assert.ok(paths.every((p) => p === expectedRepo || p === expectedLinked));
    if (paths.includes(expectedLinked)) {
      assert.equal(norm(realpathSync(linked)), expectedLinked);
      const r = spawnSync("git", ["-C", linked, "rev-parse", "HEAD"], {
        encoding: "utf8",
      });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.trim(), head);
      const b = spawnSync("git", ["-C", linked, "branch", "--show-current"], {
        encoding: "utf8",
      });
      assert.equal(b.status, 0, b.stderr);
      assert.equal(b.stdout.trim(), branch);
      const st = spawnSync(
        "git",
        ["-C", linked, "status", "--porcelain"],
        process.platform === "linux"
          ? linuxNativeObserverOptions({ encoding: "utf8" })
          : { encoding: "utf8" },
      );
      assert.equal(st.status, 0, st.stderr);
      assert.ok(
        clean
          ? st.stdout.trim() === ""
          : ["", "?? e2e-dirty.txt"].includes(st.stdout.trim()),
      );
      if (st.stdout.trim() === "?? e2e-dirty.txt") {
        assert.equal(
          norm(realpathSync(dirty)),
          norm(path.join(expectedLinked, "e2e-dirty.txt")),
        );
        assert.equal(readFileSync(dirty, "utf8"), dirtyText);
      }
    }
  };
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "worktree",
  });
  const textButton = (text, scope = "") =>
    click(
      "xpath",
      (scope || "") +
        "//button[normalize-space(.)=" +
        JSON.stringify(text) +
        " and not(@disabled) and not(@aria-disabled='true')]",
    );
  const type = async (selector, value) => {
    const id = await element("css selector", selector);
    guard();
    if (
      (await dom(
        "return document.querySelector(" + JSON.stringify(selector) + ").value",
      )) !== ""
    ) {
      assert.notEqual(
        selector,
        '[aria-label="Search worktrees"]',
        "Worktree search must be empty through real keys before typing",
      );
      await api("POST", "/element/" + id + "/clear", {});
    }
    const clicked = await click("css selector", selector);
    guard();
    await api("POST", "/element/" + clicked + "/value", {
      text: value,
      value: [...value],
    });
    await until(
      () =>
        dom(
          "return document.querySelector(" +
            JSON.stringify(selector) +
            ").value===" +
            JSON.stringify(value),
        ),
      "exact typed Worktree value",
    );
  };
  const shot = async (name) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(
      path.join(out, clean ? name.replace(".png", "-clean.png") : name),
      png,
    );
  };
  const buttonForTab = (wanted) =>
    `return Array.from(document.querySelectorAll('[data-work-tab][role="tab"]')).find(b=>b.getAttribute('data-work-tab')===${JSON.stringify(wanted)})?.id??null`;
  const isActive = (wanted) =>
    dom(
      `return Array.from(document.querySelectorAll('[data-work-tab][role="tab"]')).some(b=>b.getAttribute('data-work-tab')===${JSON.stringify(wanted)}&&b.getAttribute('aria-selected')==='true')`,
    );
  assert.equal(await isActive(tabId(repo)), true);
  // React Activity keeps hidden panels mounted. Mere DOM presence is not
  // proof that the Worktrees tab is visible, especially after Stash returns
  // to Changes. Require a rendered, non-empty page before its controls.
  const legacyVisibleWorktrees = () =>
    dom(`
    return [...document.querySelectorAll(".ge-worktrees-page")].some(page => {
      const r=page.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(page).visibility === "visible" &&
        !page.closest("[hidden]") && page.getClientRects().length > 0;
    });`);
  const visibleWorktrees = () => dom(navigationState + "return worktrees;");
  // This passive witness is confined to the native test page. It observes
  // real trusted input in the capture phase and never dispatches a DOM event,
  // changes an application store, or touches Git. Prior native mouse delivery
  // reached foreign targets despite an exact DOM hit. Use real keyboard focus
  // and activation, and retain bounded diagnostic event summaries.
  const witnessKey = "__geNativeWorktreesKeyboardWitnessV1";
  const navigationState = `
    const visible = e => {
      if (!e || !e.isConnected || e.closest("[hidden],[aria-hidden='true']")) return false;
      const r=e.getBoundingClientRect(), s=getComputedStyle(e);
      return r.width>0&&r.height>0&&e.getClientRects().length>0&&s.visibility==="visible"&&s.display!=="none";
    };
    const overlays='[data-slot="dialog-content"],[data-slot="dropdown-menu-content"],[data-slot="popover-content"],[role="dialog"][aria-modal="true"]';
    const focus=document.activeElement;
    const focusReady=document.hasFocus()&&![...document.querySelectorAll(overlays)].some(visible)&&
      (focus===document.body||visible(focus))&&!focus?.closest(overlays);
    const pages=[...document.querySelectorAll(".repo-workbench-split[data-repo-tab]")].filter(visible);
    const triggers=[...document.querySelectorAll('button[data-slot="tabs-trigger"]')].filter(visible);
    const named=name=>triggers.filter(b=>b.textContent.trim()===name);
    const targets=named("Worktrees"), changes=named("Changes");
    const target=targets.length===1?targets[0]:null;
    const targetReady=!!target&&target.getAttribute("role")==="tab"&&
      !target.disabled&&target.getAttribute("aria-disabled")!=="true";
    const worktrees=pages.length===1&&pages[0].getAttribute("data-repo-tab")==="worktrees"&&
      target?.getAttribute("aria-selected")==="true"&&[...pages[0].querySelectorAll(".ge-worktrees-page")].some(visible);
    const changesReady=focusReady&&pages.length===1&&pages[0].getAttribute("data-repo-tab")==="changes"&&
      changes.length===1&&changes[0].getAttribute("aria-selected")==="true"&&targetReady&&
      target.getAttribute("aria-selected")==="false"&&!worktrees;
  `;
  const openWorktrees = async () => {
    if (process.platform !== "linux") {
      if (!(await legacyVisibleWorktrees())) await textButton("Worktrees");
      await until(legacyVisibleWorktrees, "actual visible Worktrees page");
      return;
    }
    const keys = nativeWorktreesKeys({
      api,
      guard,
      verify: (reference, step) =>
        api("POST", "/execute/sync", {
          script:
            navigationState +
            `
            const witness=window[${JSON.stringify(witnessKey)}];
            const active=[...document.querySelectorAll('[data-work-tab][role="tab"]')].filter(b=>visible(b)&&b.getAttribute("aria-selected")==="true");
            if(active.length!==1||active[0].getAttribute("data-work-tab")!==${JSON.stringify(tabId(repo))}||
              !changesReady||!witness||witness.target!==target||arguments[0]!==target||
              witness.foreignEvents!==0||witness.unexpectedEvents!==0)return false;
            if(arguments[1]==="focus")return witness.phase==="focus"&&witness.shiftDown===0&&witness.shiftUp===0&&
              witness.enterDown===0&&witness.enterUp===0&&witness.keyboardClicks===0;
            if(arguments[1]!=="enter"||witness.phase!=="focus"||focus!==target||
              witness.shiftDown!==1||witness.shiftUp!==1||witness.enterDown!==0||witness.enterUp!==0||
              witness.keyboardClicks!==0)return false;
            witness.phase="enter";
            return true;
            `,
          args: [reference, step],
        }),
    });
    await openObservedNativeWorktreesKeyboard({
      until,
      guard,
      isActive: () =>
        dom(
          navigationState +
            `
            const active=[...document.querySelectorAll('[data-work-tab][role="tab"]')].filter(b=>visible(b)&&b.getAttribute("aria-selected")==="true");
            return active.length===1&&active[0].getAttribute("data-work-tab")===${JSON.stringify(tabId(repo))};
            `,
        ),
      visibleWorktrees,
      ready: () => dom(navigationState + "return changesReady;"),
      arm: () =>
        dom(
          navigationState +
            `
        const key=${JSON.stringify(witnessKey)};
        if(!changesReady||Object.hasOwn(window,key))return false;
        const witness={target,phase:"focus",framesSettled:false,foreignEvents:0,unexpectedEvents:0,
          shiftDown:0,shiftUp:0,enterDown:0,enterUp:0,keyboardClicks:0,events:[]};
        const types=["keydown","keyup","pointerdown","pointerup","mousedown","mouseup","click"];
        const observe=e=>{
          if(!e.isTrusted)return;
          const exact=e.composedPath().includes(witness.target), focused=document.activeElement===witness.target;
          const key=e.key==="Shift"||e.key==="Enter"?e.key:"other";
          if(witness.events.length<16)witness.events.push({
            type:e.type,key,exact,focused,target:e.target?.tagName??"none",
            role:e.target?.getAttribute?.("role")?.slice(0,32)??null
          });
          if(!exact||!focused){witness.foreignEvents++;return;}
          if(e.type==="click"&&witness.phase==="enter"&&e.detail===0){witness.keyboardClicks++;return;}
          if(e.type!=="keydown"&&e.type!=="keyup"||e.repeat||e.ctrlKey||e.altKey||e.metaKey){witness.unexpectedEvents++;return;}
          if(witness.phase==="focus"&&key==="Shift"){
            if(e.type==="keydown")witness.shiftDown++;else witness.shiftUp++;
          }else if(witness.phase==="enter"&&key==="Enter"&&!e.shiftKey){
            if(e.type==="keydown")witness.enterDown++;else witness.enterUp++;
          }else witness.unexpectedEvents++;
        };
        witness.dispose=()=>{for(const type of types)window.removeEventListener(type,observe,true);};
        for(const type of types)window.addEventListener(type,observe,{capture:true,passive:true});
        window[key]=witness;
        return true;
      `,
        ),
      keys,
      settle: async () =>
        assert.equal(
          await dom(`
        const witness=window[${JSON.stringify(witnessKey)}];
        if(!witness)return false;
        witness.framesSettled=false;
        requestAnimationFrame(()=>requestAnimationFrame(()=>{witness.framesSettled=true;}));
        return true;
      `),
          true,
          "native Worktrees paint witness unavailable",
        ),
      observe: () =>
        dom(
          navigationState +
            `
        const witness=window[${JSON.stringify(witnessKey)}];
        if(!witness)return null;
        return {framesSettled:witness.framesSettled,foreignEvents:witness.foreignEvents,unexpectedEvents:witness.unexpectedEvents,
          shiftDown:witness.shiftDown,shiftUp:witness.shiftUp,enterDown:witness.enterDown,enterUp:witness.enterUp,
          keyboardClicks:witness.keyboardClicks,changesReady,worktrees,targetFocused:focus===target&&target===witness.target,
          events:witness.events};
      `,
        ),
      clear: async () =>
        assert.equal(
          await dom(`
        const key=${JSON.stringify(witnessKey)};
        const witness=window[key];
        if(!witness)return false;
        witness.dispose();delete window[key];return true;
      `),
          true,
          "native Worktrees keyboard witness not cleared",
        ),
    });
  };
  await openWorktrees();
  // Prove the real primary-row menu action is disabled, never select it.
  const rowState = (expectedPath, name, primary, open) =>
    dom(
      "return (" + nativeWorktreeRowMenu.toString() +
      ")(document, element => window.getComputedStyle(element)," +
      [expectedPath, name, process.platform === "win32", primary, open].map(v => JSON.stringify(v)).join(",") + ");",
    );
  const byId = (id) => '[id=' + JSON.stringify(id) + ']';
  const openRowMenu = async (expectedPath, name, primary) => {
    assert.equal(await isActive(tabId(repo)), true);
    guard();
    const beforeMenu = await until(
      () => rowState(expectedPath, name, primary, false),
      "exact visible closed Worktree row menu " + name,
    );
    await click("css selector", byId(beforeMenu.triggerId));
    const opened = await until(
      () => rowState(expectedPath, name, primary, true),
      "exact visible owned Worktree popup " + name,
    );
    assert.equal(opened.triggerId, beforeMenu.triggerId);
    return opened;
  };
  const primaryMenu = await openRowMenu(expectedRepo, "main", true);
  assert.equal(primaryMenu.removeDisabled, true);
  assert.equal(primaryMenu.repairAvailable, false, "Repair links requires a linked checkout");
  await shot("native-worktree-primary-protected.png");
  // Close the exact same visible menu trigger; do not click any menu item.
  await click("css selector", byId(primaryMenu.triggerId));
  const closedPrimary = await until(
    () => rowState(expectedRepo, "main", true, false),
    "primary menu closed without a removal dialog",
  );
  assert.equal(closedPrimary.triggerId, primaryMenu.triggerId);
  assert.equal(git("worktree", "list", "--porcelain"), before);
  guard();
  await until(
    () =>
      dom(`
    const button=[...document.querySelectorAll(".ge-worktrees-page button")].find(b=>b.textContent.trim()==="New worktree" && b.getClientRects().length>0);
    if(!button || button.disabled)return false;
    const r=button.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return r.width>0 && r.height>0 && !!hit && (hit===button || button.contains(hit));
  `),
    "actual visible New worktree button hit target",
  );
  await textButton("New worktree");
  await until(
    () =>
      dom(
        "const d=[...document.querySelectorAll('[data-slot=\"dialog-content\"][data-open]')].filter(x=>x.getClientRects().length>0); return d.length===1&&d[0].querySelector('[data-slot=\"dialog-title\"]')?.textContent.trim()==='New worktree'&&Boolean(d[0].querySelector('#wt-new-branch'))&&Boolean(d[0].querySelector('#wt-path'))&&!d[0].querySelector('[aria-label=\"Back to worktrees\"]')",
      ),
    "actual New worktree dialog",
  );
  await type("#wt-new-branch", branch);
  // The path is derived after branch typing; explicitly overwrite the
  // visible value with our safe, not-yet-existing fixture destination.
  await until(
    () => dom("return document.querySelector('#wt-path').value.length>0"),
    "derived path resolved",
  );
  await type("#wt-path", linked);
  await until(
    () =>
      dom(
        "return document.querySelector('#wt-base')?.innerText.trim()==='main'",
      ),
    "exact base main",
  );
  await shot("native-worktree-create.png");
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("worktree", "list", "--porcelain"), before);
  await textButton(
    "Create worktree",
    "//*[@data-slot='dialog-content' and @data-open]",
  );
  await until(
    () =>
      dom(
        "return (" +
          nativeWorktreeCreationComplete.toString() +
          ")(document, element => window.getComputedStyle(element)," +
          [expectedLinked, branch, process.platform === "win32"].map(v => JSON.stringify(v)).join(",") +
          ",(" + nativeWorktreeRowMenu.toString() + "));",
      ),
    "actual Worktree creation mutation completed in exact visible inline row",
    60000,
  );
  await until(
    () =>
      existsSync(path.join(linked, ".git")) &&
      git("worktree", "list", "--porcelain")
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree ")).length === 2,
    "actual linked checkout creation",
  );
  const linkedGit = (...args) => {
    const r = spawnSync(
      "git",
      ["-C", linked, ...args],
      process.platform === "linux"
        ? linuxNativeObserverOptions({ encoding: "utf8" })
        : { encoding: "utf8" },
    );
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  assert.equal(realpathSync(linked), realpathSync(path.join(root, linkedName)));
  assert.equal(linkedGit("branch", "--show-current"), branch);
  assert.equal(linkedGit("rev-parse", "HEAD"), head);
  assert.equal(linkedGit("status", "--porcelain"), "");
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("write-tree"), tree);
  assert.equal(git("status", "--porcelain"), "");
  const linkedNorm = norm(linked);
  const rowPath = await until(
    () =>
      dom(
        `return Array.from(document.querySelectorAll("button[data-wt-page-path]")).map(b=>b.getAttribute("data-wt-page-path")).find(p=>${process.platform === "win32" ? 'p.replace(/\\\\/g,"/").toLowerCase()' : "p"}===${JSON.stringify(linkedNorm)})??null`,
      ),
    "exact linked row",
  );
  await shot("native-worktree-created.png");
  if (clean) {
    const search = '[aria-label="Search worktrees"]';
    const unfiltered = await worktreeSearchSnapshot(dom, search);
    assert.equal(unfiltered.value, "");
    assert.equal(unfiltered.paths.length, 2);
    assert.deepEqual(
      unfiltered.paths.map(norm).sort(),
      [expectedRepo, expectedLinked].sort(),
    );
    const unfilteredPaths = unfiltered.paths;
    const snapshot = () => worktreeSearchSnapshot(dom, search);
    await type(search, branch);
    await until(async () => {
      const state = await snapshot();
      return (
        state.value === branch &&
        state.paths?.length === 1 &&
        state.paths[0] === rowPath &&
        !state.emptyMessage
      );
    }, "exact filtered visible clean Worktree row");
    const noMatch = "no-matching-fixture-branch-20261227";
    // Selecting all before replacing the filter avoids the WebKit /clear
    // path entirely, including the previously successful text replacement.
    const keyboard = (key) => {
      const keys = spawnSync("xdotool", ["key", "--clearmodifiers", key], {
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(keys.status, 0, keys.stderr);
    };
    const wdKeys = (id, text) =>
      api("POST", "/element/" + id + "/value", {
        text,
        value: [...text],
      });
    const clearFilter = async (value, visiblePaths, evidenceFile) => {
      const observations = {};
      await clearNativeWorktreeSearch({
        snapshot,
        click: () => click("css selector", search),
        guard,
        isActive: () => isActive(tabId(repo)),
        expectedValue: value,
        currentPaths: visiblePaths,
        expectedPaths: unfilteredPaths,
        selectAll: (id) =>
          process.platform === "linux"
            ? keyboard("ctrl+a")
            : wdKeys(
                id,
                (process.platform === "darwin" ? "\uE03D" : "\uE009") +
                  "a\uE000",
              ),
        backspace: (id) => {
          if (process.platform === "linux") return keyboard("BackSpace");
          if (process.platform === "darwin") {
            observations.deletionMethod = "single-W3C-Meta-A-Null-Backspace";
            return macWorktreeSelectedBackspace(api, id);
          }
          assert.equal(process.platform, "win32");
          // Windows embedded WebDriver reset the selection at the start of
          // the next /value request. The preceding actual Ctrl+A selection
          // is verified by clearNativeWorktreeSearch; preserve it with one
          // guarded native key, not another element/value or /clear call.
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
          observations.nativeBackspace = {
            status: key.status,
            stdout: key.stdout,
            stderr: key.stderr,
          };
          writeFileSync(
            path.join(out, evidenceFile),
            JSON.stringify(observations, null, 2) + "\n",
          );
          assert.equal(
            key.status,
            0,
            key.stderr || String(key.error || "Native Backspace failed"),
          );
          console.log(key.stdout?.trim());
        },
        until,
        observe: (stage, state) => {
          observations[stage] = state;
          writeFileSync(
            path.join(out, evidenceFile),
            JSON.stringify(observations, null, 2) + "\n",
          );
        },
      });
    };
    await clearFilter(branch, [rowPath], "native-worktree-search-replace.json");
    // The input is now empty from actual key events; typing cannot call /clear.
    await type(search, noMatch);
    await until(async () => {
      const state = await snapshot();
      return (
        state.value === noMatch &&
        state.paths?.length === 0 &&
        state.emptyMessage
      );
    }, "no phantom visible Worktree matches");
    await clearFilter(noMatch, [], "native-worktree-search-clear.json");
  }
  await click(
    "css selector",
    "button[data-wt-page-path=" + JSON.stringify(rowPath) + "]",
  );
  await until(
    () => isActive(tabId(linked)),
    "exact linked Repository tab active",
  );
  await shot("native-worktree-opened.png");
  if (!clean)
    record(
      "GE-WT-001",
      "real GUI creates worktree on exact branch, opens exact checkout tab",
      { branch, head, mainIndexUnchanged: true, linkedHeadVerified: true },
    );

  // Only inside this verified new linked path, create synthetic dirty data.
  assert.ok(!existsSync(dirty));
  if (!clean) writeFileSync(dirty, dirtyText, { flag: "wx" });
  assert.equal(
    linkedGit("status", "--porcelain"),
    clean ? "" : "?? e2e-dirty.txt",
  );
  const origTab = await until(
    () => dom(buttonForTab(tabId(repo))),
    "exact original repo tab",
  );
  await click("css selector", "button[id=" + JSON.stringify(origTab) + "]");
  await until(() => isActive(tabId(repo)), "main Repository tab active");
  await openWorktrees();
  const dialog =
    "//*[@data-slot='dialog-content' and @data-open and .//*[@data-slot='dialog-title' and normalize-space(.)='Delete this worktree?']]";
  const exactRemovalDialog = () =>
    dom(
      "return (" + nativeWorktreeRemovalDialog.toString() +
      ")(document, element => window.getComputedStyle(element)," +
      [expectedLinked, branch, process.platform === "win32"].map(v => JSON.stringify(v)).join(",") + ");",
    );
  const remove = async () => {
    const menu = await openRowMenu(expectedLinked, branch, false);
    assert.equal(menu.removeDisabled, false);
    assert.equal(menu.repairAvailable, true);
    assert.equal(norm(menu.rowPath), expectedLinked);
    assert.deepEqual(await rowState(expectedLinked, branch, false, true), menu);
    await click("css selector", byId(menu.removeId));
    await until(exactRemovalDialog, "actual exact linked Worktree removal dialog");
  };
  const preview = () =>
    until(
      () =>
        dom(
          "return Array.from(document.querySelectorAll('[data-slot=\"dialog-content\"][data-open] [aria-label=\"Files with uncommitted changes\"] li')).some(li=>li.innerText.includes('e2e-dirty.txt'))",
        ),
      "dirty exact-file removal preview",
    );
  if (clean) {
    await remove();
    await until(
      () =>
        dom(
          `const dlg = document.querySelector('[data-slot="dialog-content"][data-open]'); const remove = Array.from(dlg?.querySelectorAll("button") ?? []).find(b => b.innerText.trim() === "Remove worktree"); return !!remove && !remove.disabled && remove.getAttribute("aria-disabled") !== "true" && !dlg.querySelector('[aria-label="Files with uncommitted changes"]') && !dlg.innerText.includes("Checking for uncommitted changes")`,
        ),
      "actual verified clean removal preview",
    );
    await shot("native-worktree-remove-preview.png");
    assert.equal(
      realpathSync(linked),
      realpathSync(path.join(root, linkedName)),
    );
    assert.equal(linkedGit("status", "--porcelain"), "");
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(await exactRemovalDialog(), true);
    await textButton("Remove worktree", dialog);
  } else {
    await remove();
    await preview();
    await shot("native-worktree-remove-preview.png");
    assert.equal(await exactRemovalDialog(), true);
    await textButton("Cancel", dialog);
    await until(
      () =>
        dom(
          "return !document.querySelector('[data-slot=\"dialog-content\"][data-open]')",
        ),
      "Cancel closes dirty preview",
    );
    assert.equal(readFileSync(dirty, "utf8"), dirtyText);
    assert.equal(linkedGit("status", "--porcelain"), "?? e2e-dirty.txt");
    assert.equal(
      git("worktree", "list", "--porcelain")
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree ")).length,
      2,
    );
    // Reopen and explicitly confirm the force removal of only OUR test checkout.
    await remove();
    await preview();
    assert.equal(
      realpathSync(linked),
      realpathSync(path.join(root, linkedName)),
    );
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.equal(linkedGit("branch", "--show-current"), branch);
    assert.equal(await exactRemovalDialog(), true);
    await textButton("Force remove", dialog);
  }
  await until(
    () =>
      !existsSync(linked) &&
      git("worktree", "list", "--porcelain")
        .split(/\r?\n/)
        .filter((l) => l.startsWith("worktree ")).length === 1,
    "actual linked checkout removed",
    60000,
  );
  assert.equal(git("rev-parse", "refs/heads/" + branch), head);
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("write-tree"), tree);
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(
    readFileSync(path.join(repo, "e2e-file.txt"), "utf8"),
    mainContent,
  );
  await until(
    () =>
      dom(
        `return !Array.from(document.querySelectorAll("button[data-wt-page-path]")).some(b=>b.getAttribute("data-wt-page-path")===${JSON.stringify(rowPath)})`,
      ),
    "removed row absent",
  );
  const afterRemoval = await until(
    () => rowState(expectedRepo, "main", true, false),
    "actual primary inline row after removal",
  );
  assert.equal(afterRemoval.repairAvailable, false, "Repair links disappears after last linked checkout removal");
  await shot("native-worktree-removed.png");
  record(
    "GE-WT-002",
    clean
      ? "real clean linked-worktree removal preserves primary checkout and branch; primary removal disabled"
      : "real dirty linked-worktree preview cancel preserves data; explicit force remove keeps main checkout and branch",
    {
      ...(clean
        ? {
            primaryRemovalDisabled: true,
            cleanPreviewVerified: true,
            branchBeforeRemoval: branch,
            repoSearchExact: true,
            noPhantomSearchMatch: true,
            searchClearRestored: true,
          }
        : { cancelPreservedDirtyFile: true }),
      mainHeadUnchanged: true,
      mainIndexUnchanged: true,
      branchRetained: true,
      linkedRemoved: true,
    },
  );
}
