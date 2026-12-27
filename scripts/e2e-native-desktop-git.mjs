// Actual Win/mac instrumented WebView user journeys. Reuse existing core
// Commit/Stash/Branch/Worktree checks in the same isolated scenario; no claim
// of platform evidence until hosted jobs execute. No real external remotes.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { testNativeBranch } from "./e2e-native-branch.mjs";
import { createNativeClick } from "./e2e-native-click.mjs";
import {
  assertHostedDesktopGit,
  fileName,
  normalizeFixturePath,
  seedDesktopConflict,
  seedDesktopHistory,
  seedDesktopTwoStashes,
} from "./e2e-native-desktop-git-fixtures.mjs";
import {
  postMacContextToExactTarget,
  prepareMacContextHelper,
  trustedMacMove,
  validMacViewport,
} from "./e2e-native-macos-context-target.mjs";
import { testNativeStash } from "./e2e-native-stash.mjs";
import { testNativeWorktree } from "./e2e-native-worktree.mjs";

const enabled = ' and not(@disabled) and not(@aria-disabled="true")';
const dialogue = '[data-slot="dialog-content"][data-open]';
export function desktopRightClick(elementId) {
  assert.equal(typeof elementId, "string");
  assert.ok(elementId.length > 0 && elementId.length <= 1024);
  return {
    actions: [
      {
        type: "pointer",
        id: "desktop-git-right-click",
        parameters: { pointerType: "mouse" },
        actions: [
          {
            type: "pointerMove",
            origin: { "element-6066-11e4-a52e-4f735466cecf": elementId },
            duration: 0,
            x: 0,
            y: 0,
          },
          { type: "pointerDown", button: 2 },
          { type: "pointerUp", button: 2 },
        ],
      },
    ],
  };
}
export function validWindowsContextKeyProof(proof, inputs, selector) {
  return (
    proof?.trusted === true &&
    proof.onExactRow === true &&
    proof.selector === selector &&
    proof.type === "contextmenu" &&
    // WebView2 emits button=-1 for the actual keyboard-origin contextmenu
    // after VK_APPS, rather than a physical mouse button. This exception
    // applies only to the separately guarded trusted ContextMenu key path.
    [-1, 0, 2].includes(proof.button) &&
    Array.isArray(inputs) &&
    inputs.some(
      (e) =>
        e.type === "keydown" &&
        e.trusted === true &&
        e.onExactRow === true &&
        e.selector === selector &&
        (e.key === "ContextMenu" || e.code === "ContextMenu"),
    )
  );
}
async function harness(args, label) {
  const { api, dom, until, repo, out } = args,
    f = assertHostedDesktopGit({ repo, out });
  const tab =
    "[data-work-tab=" +
    JSON.stringify(JSON.stringify(["repository", normalizeFixturePath(repo)])) +
    "]";
  const active = () =>
    dom(
      "return document.querySelector(" +
        JSON.stringify(tab) +
        ")?.getAttribute('aria-selected')==='true'",
    );
  const click = createNativeClick({ api, dom, until, guard: f.guard, label });
  const exact = async (using, value) => {
    assert.equal(await active(), true, "Only exact synthetic active checkout");
    return click(using, value);
  };
  const text = (name, scope = "") =>
    exact(
      "xpath",
      scope +
        "//button[normalize-space(.)=" +
        JSON.stringify(name) +
        enabled +
        "]",
    );
  const confirm = (title, name) =>
    text(
      name,
      '//*[@data-slot="dialog-content" and @data-open and .//*[@data-slot="dialog-title" and normalize-space(.)=' +
        JSON.stringify(title) +
        "]]",
    );
  const refresh = async () => {
    const id = await exact("css selector", tab);
    await until(
      () => dom("return document.hasFocus()"),
      "focused exact fixture tab",
    );
    f.guard();
    const text =
      (process.platform === "darwin" ? "\uE03D" : "\uE009") + "r\uE000";
    await api("POST", "/element/" + id + "/value", { text, value: [...text] });
  };
  const changesOnly = async () => {
    await text("Changes");
    const selector =
      '[data-repo-tab="changes"] [role="switch"][aria-label="All files"]';
    const scope = () =>
      dom(
        "return [...document.querySelectorAll(" +
          JSON.stringify(selector) +
          ")].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute('aria-checked'))",
      );
    const v = await until(async () => {
      const s = await scope();
      return s.length === 1 && ["true", "false"].includes(s[0]) ? s[0] : false;
    }, "unique actual file scope");
    if (v === "true")
      await exact("css selector", selector + '[aria-checked="true"]');
    await until(
      async () => JSON.stringify(await scope()) === '["false"]',
      "actual Changes-only scope",
    );
  };
  const right = async (selector) => {
    // The actual Twelfth Windows artifact 17960885146 demonstrates that
    // embedded W3C right-pointer down/up events are synthetic (isTrusted=false)
    // and omit contextmenu. Do not retry W3C on Windows. Use the focused file
    // row's standard native Context Menu key, exactly scoped to the fixture.
    const nativeWindowsKey = process.platform === "win32";
    const nativeMacContext = process.platform === "darwin";
    if (nativeWindowsKey || nativeMacContext) {
      assert.equal(
        process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,
        "desktop-stash-complete",
      );
      assert.equal(selector, '[data-row="unstaged:' + fileName + '"]');
      await exact("css selector", selector);
      await until(
        () =>
          dom(
            `const r=document.querySelector(${JSON.stringify(selector)});return document.hasFocus()&&!!r&&document.activeElement===r&&r.getAttribute("aria-selected")==="true"&&r.getClientRects().length>0;`,
          ),
        "exact actual focused selected conflict row for native Context Menu",
      );
    }
    // Prove actual visible target and hit point in exact active fixture, then
    // invoke W3C physical mouse. Never synthesize a contextmenu DOM event.
    const point = await until(async () => {
      const hit = await dom(
        `const rows=[...document.querySelectorAll(${JSON.stringify(selector)})].filter(n=>n.getClientRects().length>0&&getComputedStyle(n).visibility==="visible");if(rows.length!==1)return null;const r=rows[0].getBoundingClientRect(),x=Math.floor(r.left+r.width/2),y=Math.floor(r.top+r.height/2),hit=document.elementFromPoint(x,y);return x>=0&&x<innerWidth&&y>=0&&y<innerHeight&&hit&&rows[0].contains(hit)?{x,y}:null`,
      );
      return hit;
    }, "exact visible native right-click target");
    assert.equal(await active(), true);
    assert.equal(await dom("return document.hasFocus()"), true);
    f.guard();
    // Use the exact WebDriver element-origin path proven by the hosted Linux
    // History/Changes journey. Both eleventh desktop reports timed out on
    // viewport-origin /actions, so don't synthesize a DOM event or assert a
    // product failure from transport. If this path also cannot deliver a
    // trusted event, preserve the diagnostic and fail the native case.
    const element = await api("POST", "/element", {
      using: "css selector",
      value: selector,
    });
    const elementId = element?.["element-6066-11e4-a52e-4f735466cecf"];
    assert.ok(elementId, "Exact native context target element missing");
    // Passive evidence listener only: no synthetic dispatch, focus, selection,
    // or internal app state writes. A driver that cannot deliver a trusted
    // native contextmenu to the exact row is an explicit hosted blocker.
    const nonce = String(Date.now()) + ":" + selector;
    const installed = await dom(
      `const key=${JSON.stringify(nonce)},selector=${JSON.stringify(selector)};if(window.__geDesktopGitContextProof)return false;const rows=[...document.querySelectorAll(selector)].filter(n=>n.getClientRects().length>0);if(rows.length!==1)return false;const target=rows[0];const evidence={key,event:null,inputs:[]};const listener=e=>{const data={type:e.type,trusted:e.isTrusted,button:e.button,key:e.key,code:e.code,onExactRow:e.composedPath().includes(target),selector,x:e.clientX,y:e.clientY};if(evidence.inputs.length<30)evidence.inputs.push(data);if(e.type==="contextmenu")evidence.event=data;};window.__geDesktopGitContextProof={evidence,listener};for(const type of ["pointermove","mousemove","pointerdown","pointerup","mousedown","mouseup","keydown","keyup","contextmenu"])document.addEventListener(type,listener,{capture:true,passive:true});return true`,
    );
    assert.equal(installed, true);
    try {
      // No arbitrary coordinates, no OS activation; check the same exact
      // visible row remains under its center and the focused fixture is active.
      assert.equal(await active(), true);
      assert.equal(
        await dom(
          `const node=document.querySelector(${JSON.stringify(selector)});return document.hasFocus()&&!!node&&node.contains(document.elementFromPoint(${point.x},${point.y}));`,
        ),
        true,
      );
      f.guard();
      if (nativeWindowsKey) {
        assert.equal(
          await dom(
            `const r=document.querySelector(${JSON.stringify(selector)});return !!r&&document.hasFocus()&&document.activeElement===r&&r.getAttribute("aria-selected")==="true";`,
          ),
          true,
        );
        const key = spawnSync(
          "pwsh",
          [
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-File",
            "scripts/e2e-native-context-key-windows.ps1",
          ],
          { encoding: "utf8", timeout: 15000, windowsHide: true },
        );
        assert.equal(
          key.status,
          0,
          key.stderr || String(key.error || "Native Context Menu key failed"),
        );
        console.log(key.stdout?.trim());
      } else if (nativeMacContext) {
        // Twelfth native WKWebView artifact17960992015 proves its embedded
        // W3C events are untrusted. Separate actual probe17961308649 observed
        // a grant only for its own process. The helper must recheck itself.
        // WKWebView screenX/Y are not reliable (actual failed raw showed
        // y=1080 and both outer dimensions zero). Read the existing native
        // main-window geometry; never infer a titlebar offset.
        const viewportSnapshot = () =>
          api("POST", "/execute/async", {args:[],script:`
            const done=arguments[arguments.length-1];
            const t=window.__TAURI_INTERNALS__;
            const label=t?.metadata?.currentWindow?.label;
            const observe=()=>{const r=document.querySelector(${JSON.stringify(selector)});
              if(!r||!document.hasFocus()||document.activeElement!==r||r.getAttribute("aria-selected")!=="true"||!r.contains(document.elementFromPoint(${point.x},${point.y})))return null;
              return {x:${point.x},y:${point.y},screenX:window.screenX,screenY:window.screenY,innerWidth:window.innerWidth,innerHeight:window.innerHeight,outerWidth:window.outerWidth,outerHeight:window.outerHeight,devicePixelRatio:window.devicePixelRatio};};
            const before=observe();
            if(label!=="main"||!before){done(null);return;}
            const read=key=>t.invoke("plugin:window|"+key,{label});
            Promise.all(["inner_position","inner_size","outer_position","outer_size","scale_factor"].map(read)).then(([ip,is,op,os,scale])=>{
              const after=observe();
              if(!after||JSON.stringify(before)!==JSON.stringify(after)){done(null);return;}
              done({...after,nativeWindow:{label,scale,innerX:ip?.x,innerY:ip?.y,innerWidth:is?.width,innerHeight:is?.height,outerX:op?.x,outerY:op?.y,outerWidth:os?.width,outerHeight:os?.height}});
            },()=>done(null));`});
        const viewport = await viewportSnapshot();
        assert.ok(
          validMacViewport(viewport),
          "No exact focused Mac viewport geometry",
        );
        const guardTarget = async () => {
          assert.equal(await active(), true);
          assert.deepEqual(
            await viewportSnapshot(),
            viewport,
            "Mac exact target geometry/focus changed",
          );
          f.guard();
        };
        const readInputs = () =>
          dom(
            `return window.__geDesktopGitContextProof?.evidence?.key===${JSON.stringify(nonce)}?window.__geDesktopGitContextProof.evidence.inputs:null`,
          );
        await postMacContextToExactTarget({
          helper:args.macContextHelper,
          viewport,
          guardTarget,
          observeTrustedMove: () =>
            until(
              async () => {
                const inputs = await readInputs();
                return trustedMacMove(inputs, point, selector) ? inputs : false;
              },
              "actual trusted Mac movement at exact focused conflict row",
              9000,
            ),
          diagnostic: (data) =>
            writeFileSync(
              path.join(
                out,
                "native-desktop-mac-context-helper-" + Date.now() + ".json",
              ),
              JSON.stringify({ selector, viewport, ...data }, null, 2) + "\n",
            ),
        });
      } else {
        await api("POST", "/actions", desktopRightClick(elementId));
        await api("DELETE", "/actions");
      }
      const proof = await until(
        () =>
          dom(
            `return window.__geDesktopGitContextProof?.evidence?.key===${JSON.stringify(nonce)}?window.__geDesktopGitContextProof.evidence.event:null`,
          ),
        "actual native contextmenu event",
        10000,
      );
      assert.equal(proof.trusted, true);
      assert.equal(proof.onExactRow, true);
      if (nativeWindowsKey) {
        const inputs = await dom(
          `return window.__geDesktopGitContextProof?.evidence?.key===${JSON.stringify(nonce)}?window.__geDesktopGitContextProof.evidence.inputs:null`,
        );
        assert.ok(
          validWindowsContextKeyProof(proof, inputs, selector),
          "No trustworthy exact native Context Menu key and resulting event",
        );
      } else assert.equal(proof.button, 2);
      assert.equal(proof.selector, selector);
    } finally {
      const observation = await dom(
        `const p=window.__geDesktopGitContextProof;if(p?.evidence?.key===${JSON.stringify(nonce)}){for(const type of ["pointermove","mousemove","pointerdown","pointerup","mousedown","mouseup","keydown","keyup","contextmenu"])document.removeEventListener(type,p.listener,true);delete window.__geDesktopGitContextProof;return p.evidence;}return null`,
      );
      writeFileSync(
        path.join(out, "native-desktop-context-" + Date.now() + ".json"),
        JSON.stringify(
          {
            selector,
            point,
            origin: nativeWindowsKey
              ? "windows-native-vk-apps"
              : nativeMacContext
                ? "macos-targeted-quartz-pid"
                : "exact-element",
            observation,
          },
          null,
          2,
        ) + "\n",
      );
    }
  };
  const shot = async (name, data) => {
    f.guard();
    const img = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      img.length > 1000 &&
        img
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(path.join(out, name + ".png"), img);
    writeFileSync(
      path.join(out, name + ".json"),
      JSON.stringify(data, null, 2) + "\n",
    );
  };
  const errors = () =>
    dom(
      `return [...document.querySelectorAll('[data-sonner-toast][data-type="error"][data-removed="false"][data-visible="true"]')].filter(n=>n.getClientRects().length>0).map(n=>n.innerText)`,
    );
  return {
    f,
    active,
    exact,
    text,
    confirm,
    refresh,
    changesOnly,
    right,
    shot,
    errors,
  };
}
export async function testNativeDesktopHistoryGap(args) {
  const { dom, until, record } = args;
  const { f, exact, text, confirm, refresh, changesOnly, right, shot } =
    await harness(args, "desktop-history-gap");
  const p = seedDesktopHistory(f);
  await refresh();
  await text("View history");
  const row = "[data-hash=" + JSON.stringify(p.oldHead) + "]",
    title = "Check out commit " + p.oldHead.slice(0, 7) + "?";
  const ask = async () => {
    if (["win32", "darwin"].includes(process.platform)) {
      // Eleventh hosted Windows WebView2 returned from W3C /actions
      // without delivering a trusted contextmenu (raw artifact 17958936263).
      // Use the existing History -> exact Commit Detail -> Commit actions
      // user route instead. This does not assert Windows right-click support.
      // Both routes use the same checkoutCommitConfirm and exact hash mutation.
      // Twelfth Windows raw screenshot 17960436802 verified the selected
      // old row, but the actual pane is HistoryCommitOverview, not yet the
      // CommitDetailView. Its explicit "Open commit changes" is the real
      // user entry, and a second click after Cancel may already be in detail.
      const detailReady = () =>
        dom(
          `const selected=[...document.querySelectorAll(${JSON.stringify(row)})].filter(n=>n.getClientRects().length>0);const hosts=[...document.querySelectorAll('[data-commit-detail-focus-host]')].filter(n=>n.getClientRects().length>0);const headers=hosts.length===1?[...hosts[0].querySelectorAll('header[data-repo-search-toolbar]')].filter(n=>n.getClientRects().length>0):[];return selected.length===1&&selected[0].classList.contains('bg-accent')&&headers.length===1&&[...headers[0].querySelectorAll('button[title="Copy full hash"]')].filter(n=>n.getClientRects().length>0&&n.innerText.trim()===${JSON.stringify(p.oldHead.slice(0, 7))}).length===1&&[...headers[0].querySelectorAll('button[aria-label="Commit actions"]')].filter(n=>n.getClientRects().length>0&&!n.disabled).length===1;`,
        );
      if (!(await detailReady())) {
        await exact("css selector", row);
        await until(
          () =>
            dom(
              `const selected=[...document.querySelectorAll(${JSON.stringify(row)})].filter(n=>n.getClientRects().length>0);const sections=[...document.querySelectorAll('section[aria-label="Commit details"]')].filter(n=>n.getClientRects().length>0);if(selected.length!==1||!selected[0].classList.contains('bg-accent')||sections.length!==1)return false;const s=sections[0];const hash=[...s.querySelectorAll('span.font-mono')].filter(n=>n.getClientRects().length>0&&n.textContent.trim()===${JSON.stringify(p.oldHead.slice(0, 12))});const button=[...s.querySelectorAll('button')].filter(n=>n.getClientRects().length>0&&!n.disabled&&n.getAttribute("aria-disabled")!=="true"&&n.textContent.trim()==="Open commit changes");return hash.length===1&&button.length===1;`,
            ),
          "exact selected History full SHA and visible 12-character preview hash",
        );
        await exact(
          "xpath",
          '//section[@aria-label="Commit details"]//button[normalize-space(.)="Open commit changes" and not(@disabled)]',
        );
        await until(
          detailReady,
          "exact History selection and visible Commit Detail hash/actions",
        );
      }
      assert.equal(await detailReady(), true);
      await exact(
        "css selector",
        '[data-commit-detail-focus-host] header[data-repo-search-toolbar] button[aria-label="Commit actions"]',
      );
    } else {
      await right(row);
    }
    await exact(
      "xpath",
      '//*[@role="menuitem" and normalize-space(.)="Checkout commit"]',
    );
  };
  await ask();
  await confirm(title, "Cancel");
  assert.deepEqual(f.snapshot(), p.main);
  await ask();
  await confirm(title, "Check out commit");
  await until(
    () =>
      f.g("rev-parse", "HEAD") === p.oldHead &&
      f.g("branch", "--show-current") === "",
    "actual native detached checkout",
    60000,
  );
  const detached = f.snapshot();
  assert.equal(detached.head, p.oldHead);
  assert.equal(detached.index, p.oldIndex);
  assert.equal(detached.bytes, p.oldBytes);
  assert.equal(detached.refs, p.main.refs);
  assert.equal(detached.status, "");
  assert.equal(detached.stashes, "");
  const detachedLabel = "detached @ " + p.oldHead.slice(0, 7);
  const trigger =
    "//button[@aria-expanded and .//span[normalize-space(.)=" +
    JSON.stringify(detachedLabel) +
    "]]";
  const label = await until(
    () =>
      dom(
        `return [...document.querySelectorAll('button[aria-expanded]')].filter(b=>b.getClientRects().length>0&&b.getAttribute("aria-expanded")==="false"&&[...b.querySelectorAll("span")].some(s=>s.textContent.trim()===${JSON.stringify(detachedLabel)})).length===1`,
      ),
    "exact visible detached trigger",
  );
  assert.equal(label, true);
  await shot("native-desktop-history-detached", {
    before: p.main,
    after: detached,
    label: detachedLabel,
    checkoutEntry: ["win32", "darwin"].includes(process.platform)
      ? "history-commit-detail-actions"
      : "history-row-contextmenu",
    cancelPreserved: true,
  });
  record(
    "GE-GIT-003",
    "actual History checkout cancel and confirmed exact detached commit",
    {
      main: p.main.head,
      detachedHead: p.oldHead,
      checkoutEntry: ["win32", "darwin"].includes(process.platform)
        ? "history-commit-detail-actions"
        : "history-row-contextmenu",
      cancelPreserved: true,
      exactDetachedBytes: true,
      refsUnchanged: true,
    },
  );
  await exact("xpath", trigger);
  await exact("css selector", 'button[data-row="main"]');
  await until(
    () =>
      f.g("branch", "--show-current") === "main" &&
      f.g("rev-parse", "HEAD") === p.main.head,
    "actual return to exact main",
    60000,
  );
  assert.deepEqual(f.snapshot(), p.main);
  await changesOnly();
  await until(
    () => dom("return document.hasFocus()"),
    "focused Changes before dirty edit",
  );
  writeFileSync(f.file, "Protected desktop overlapping dirty bytes\n");
  const dirty = f.snapshot();
  assert.equal(dirty.status, " M " + fileName);
  assert.equal(dirty.index, p.main.index);
  await until(
    () =>
      dom(
        "return !!document.querySelector('[data-row=\"unstaged:" +
          fileName +
          "\"]')",
      ),
    "actual dirty row without forced refresh",
    45000,
  );
  const select = async () => {
    await exact(
      "xpath",
      '//button[@aria-expanded and normalize-space(.)="main"]',
    );
    await exact(
      "css selector",
      "button[data-row=" + JSON.stringify(p.branch) + "]",
    );
  };
  await select();
  await confirm("You have changes in progress", "Bring changes");
  await until(
    () =>
      dom(
        `return [...document.querySelectorAll('[data-slot=dialog-content][data-open]')].some(d=>d.innerText.includes("Bringing changes didn't work — git would overwrite them. Stash and switch instead.")&&[...d.querySelectorAll("button")].some(b=>b.textContent.trim()==="Bring changes"&&(b.disabled||b.getAttribute("aria-disabled")==="true")))`,
      ),
    "actual dirty checkout refusal disables retry",
    40000,
  );
  assert.deepEqual(f.snapshot(), dirty);
  await shot("native-desktop-branch-overlap-refusal", {
    before: dirty,
    after: f.snapshot(),
    target: p.oldHead,
  });
  await confirm("You have changes in progress", "Cancel");
  assert.deepEqual(f.snapshot(), dirty);
  record(
    "GE-GIT-003",
    "actual dirty different-HEAD Bring changes refusal and Cancel retain exact branch, index, refs and working bytes",
    {
      head: p.main.head,
      target: p.oldHead,
      exactDirtyBytes: true,
      refsAndIndexUnchanged: true,
      noStash: true,
      disabledBringAfterRefusal: true,
    },
  );
}
export async function testNativeDesktopStashGap(args) {
  const { dom, until, record } = args;
  const { f, exact, confirm, refresh, changesOnly, right, shot, errors } =
    await harness(args, "desktop-stash-gap");
  const s = seedDesktopTwoStashes(f),
    [latest, sibling] = s.entries;
  await refresh();
  const openStashes = async () => {
    await exact(
      "xpath",
      '//button[@aria-expanded and normalize-space(.)="main"]',
    );
    await exact("xpath", '//button[normalize-space(.)="View stashes (2)…"]');
  };
  const rows = () =>
    dom(
      "return [...document.querySelectorAll('[data-stash]')].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute('data-stash'))",
    );
  const expected = [latest.sha + ":0", sibling.sha + ":1"];
  const exactStack = async () =>
    JSON.stringify(await rows()) === JSON.stringify(expected);
  await openStashes();
  await until(exactStack, "actual exact two stash SHA rows");
  await exact(
    "css selector",
    "[data-stash=" + JSON.stringify(expected[0]) + "]",
  );
  for (const verb of ["Apply", "Pop"]) {
    assert.deepEqual(f.snapshot(), s.before);
    await until(exactStack, "both exact stash entries before " + verb);
    await until(
      async () => (await errors()).length === 0,
      "no stale visible refusal",
      30000,
    );
    await exact(
      "css selector",
      "button[aria-label=" + JSON.stringify(verb + " stash@{0}") + "]",
    );
    await confirm(verb + " stash@{0}?", verb + " stash");
    const error = await until(
      async () => {
        const e = await errors();
        return e.length === 1 && /would be overwritten by merge/i.test(e[0])
          ? e[0]
          : false;
      },
      "actual overwrite refusal " + verb,
      40000,
    );
    assert.deepEqual(f.snapshot(), s.before);
    await until(exactStack, "both exact stashes retained after " + verb);
    for (const e of s.entries)
      assert.equal(f.g("show", e.sha + ":" + fileName), e.bytes.trimEnd());
    await shot("native-desktop-stash-refused-" + verb.toLowerCase(), {
      before: s.before,
      after: f.snapshot(),
      expected,
      actual: await rows(),
      error,
    });
    record(
      "GE-GIT-004",
      "actual failed " +
        verb +
        " refuses to overwrite exact staged and unstaged bytes; both stash objects retained",
      {
        stash: latest.sha,
        siblingStash: sibling.sha,
        localHead: s.before.head,
        exactIndex: s.before.index,
        refsUnchanged: true,
        stagedAndWorkingBytesUnchanged: true,
        bothStashesRetained: true,
        noUnmergedEntries: true,
        specificOverwriteRefusal: true,
      },
    );
  }
  await exact("css selector", dialogue + ' button[data-slot="dialog-close"]');
  // Dispose only the synthetic staged/unstaged bytes through actual confirmed
  // Discard. Cancel first and retain both stash identities, never Git reset.
  await exact(
    "xpath",
    '//button[@aria-expanded and normalize-space(.)="main"]',
  );
  await exact("xpath", '//button[normalize-space(.)="Discard all changes…"]');
  await confirm("Discard all changes?", "Cancel");
  assert.deepEqual(f.snapshot(), s.before);
  await exact(
    "xpath",
    '//button[@aria-expanded and normalize-space(.)="main"]',
  );
  await exact("xpath", '//button[normalize-space(.)="Discard all changes…"]');
  await confirm("Discard all changes?", "Discard all");
  await until(
    async () =>
      !(await dom(
        `return [...document.querySelectorAll('${dialogue}')].some(d=>d.innerText.includes("Discard all changes?"))`,
      )),
    "actual Discard settled",
    60000,
  );
  assert.deepEqual(f.snapshot(), s.clean);
  await openStashes();
  await until(exactStack, "exact two retained clean stashes");
  await exact(
    "css selector",
    "[data-stash=" + JSON.stringify(expected[0]) + "]",
  );
  await exact("css selector", 'button[aria-label="Pop stash@{0}"]');
  await confirm("Pop stash@{0}?", "Cancel");
  assert.deepEqual(f.snapshot(), s.clean);
  assert.deepEqual(await rows(), expected);
  await exact("css selector", 'button[aria-label="Pop stash@{0}"]');
  await confirm("Pop stash@{0}?", "Pop stash");
  await until(
    () => f.g("stash", "list", "--format=%H") === sibling.sha,
    "actual selected stash Pop",
    60000,
  );
  await until(
    async () =>
      JSON.stringify(await rows()) === JSON.stringify([sibling.sha + ":0"]),
    "actual sibling now top",
  );
  const popped = f.snapshot();
  assert.equal(popped.head, s.clean.head);
  assert.equal(popped.index, s.clean.index);
  assert.equal(popped.bytes, latest.bytes);
  assert.equal(popped.status, " M " + fileName);
  assert.equal(
    popped.refs,
    s.clean.refs.replace(
      "refs/stash " + latest.sha,
      "refs/stash " + sibling.sha,
    ),
  );
  assert.equal(
    f.g("show", sibling.sha + ":" + fileName),
    sibling.bytes.trimEnd(),
  );
  await shot("native-desktop-two-stash-pop", {
    before: s.clean,
    after: popped,
    latest,
    sibling,
    rows: await rows(),
  });
  record(
    "GE-GIT-004",
    "actual exact newest stash Pop preserves older sibling object and slot, Cancel preserves both",
    {
      popped: latest.sha,
      retained: sibling.sha,
      exactDirtyBytes: true,
      indexAndBranchUnchanged: true,
      cancelPreserved: true,
      siblingBytesUnchanged: true,
    },
  );
  await exact("css selector", dialogue + ' button[data-slot="dialog-close"]');
  const conflict = seedDesktopConflict(f, popped, sibling);
  await refresh();
  await changesOnly();
  await until(
    () =>
      dom(
        `return [...document.querySelectorAll('[data-repo-tab="changes"]')].some(n=>n.getClientRects().length>0&&n.innerText.includes("Merging")&&n.innerText.includes("1 conflict")&&[...n.querySelectorAll("button")].some(b=>b.textContent.trim()==="Finish merge"&&(b.disabled||b.getAttribute("aria-disabled")==="true")))`,
      ),
    "actual conflict and disabled Finish merge",
  );
  assert.deepEqual(f.snapshot(), conflict.snapshot);
  await right('[data-row="unstaged:' + fileName + '"]');
  await exact(
    "xpath",
    '//*[@role="menuitem" and normalize-space(.)="Discard changes…"]',
  );
  await confirm("Discard changes?", "Discard");
  const err = await until(
    async () => {
      const e = await errors();
      return e.length === 1 &&
        e[0].includes(
          "it's conflicted now, so resolve it in the conflict editor first",
        ) &&
        e[0].includes("Nothing was discarded.")
        ? e[0]
        : false;
    },
    "actual per-file Discard conflict refusal",
    40000,
  );
  assert.deepEqual(f.snapshot(), conflict.snapshot);
  assert.equal(f.g("ls-files", "-u"), conflict.stages);
  assert.equal(f.g("rev-parse", "MERGE_HEAD"), conflict.other);
  assert.equal(
    f.g("show", sibling.sha + ":" + fileName),
    sibling.bytes.trimEnd(),
  );
  await shot("native-desktop-conflict-discard-refused", {
    before: conflict,
    after: f.snapshot(),
    sibling,
    error: err,
  });
  record(
    "GE-GIT-004",
    "actual conflicted per-file Discard refusal preserves all three unmerged index stages, exact conflict bytes and sibling stash",
    {
      head: conflict.snapshot.head,
      mergeHead: conflict.other,
      retainedStash: sibling.sha,
      indexStagesUnchanged: true,
      workingBytesUnchanged: true,
      specificRefusal: true,
    },
  );
}
export async function runDesktopGitSupplemental(scenario, args) {
  const host=assertHostedDesktopGit({ repo: args.repo, out: args.out });
  if (scenario === "desktop-branch-history") {
    // Existing real Worktree creates the same-HEAD branch; existing real branch
    // journey proves same-HEAD clean and dirty Bring/Cancel in this exact job.
    await testNativeWorktree(args);
    await testNativeBranch(args);
    await testNativeDesktopHistoryGap(args);
  } else if (scenario === "desktop-worktree-cross-repo") {
    const { testNativeDesktopCrossWorktree } = await import(
      "./e2e-native-desktop-cross-worktree.mjs"
    );
    await testNativeDesktopCrossWorktree(args);
  } else if (scenario === "desktop-global-worktrees") {
    const { testNativeDesktopGlobalWorktrees } = await import(
      "./e2e-native-desktop-global-worktrees.mjs"
    );
    await testNativeDesktopGlobalWorktrees(args);
  } else if (scenario === "desktop-stash-complete") {
    // Existing real stash create/apply/pop/discard success first, then exact
    // multi-stash sibling/refusal and conflicted Discard in same native job.
    // Compile the Mac-only helper before the journey rather than at the
    // focused conflict row; preserve existing trusted-input proof.
    const macContextHelper=process.platform==="darwin"?prepareMacContextHelper(host.root,args.out):undefined;
    await testNativeStash(args);
    await testNativeDesktopStashGap({...args,macContextHelper});
  } else throw new Error("Unknown desktop Git supplemental scenario");
}
