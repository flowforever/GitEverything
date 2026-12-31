// Actual Linux WebKit missed read-only scope tab mouse clicks despite DOM hit
// checks. Reuse the genuine, successful native Shift-only focus / Enter path,
// with exact current and destination scope. No synthetic input or retry.
import assert from "node:assert/strict";
import { nativeWorktreesKeys } from "./e2e-native-click.mjs";

// Pure read-only DOM observer, serialized into the actual WebDriver page.
export function nativeTabState(doc, computedStyle, route) {
  const visible = (e) => {
    if (
      !e ||
      !e.isConnected ||
      e.closest("[hidden],[aria-hidden='true'],[inert]")
    )
      return false;
    const r = e.getBoundingClientRect(),
      s = computedStyle(e);
    return (
      r.width > 0 &&
      r.height > 0 &&
      e.getClientRects().length > 0 &&
      s.visibility === "visible" &&
      s.display !== "none"
    );
  };
  const unique = (selector, match = () => true) => {
    const rows = [...doc.querySelectorAll(selector)].filter(
      (e) => visible(e) && match(e),
    );
    return rows.length === 1 ? rows[0] : null;
  };
  const workSelector = 'button[data-work-tab][role="tab"]';
  const active = unique(
    workSelector,
    (e) => e.getAttribute("aria-selected") === "true",
  );
  const activeId = active?.getAttribute("data-work-tab");
  const focus = doc.activeElement;
  const overlays =
    '[data-slot="dialog-content"],[data-slot="dropdown-menu-content"],[data-slot="popover-content"],[role="dialog"][aria-modal="true"]';
  const settled =
    doc.hasFocus() &&
    ![...doc.querySelectorAll(overlays)].some(visible) &&
    (focus === doc.body || visible(focus)) &&
    !focus?.closest(overlays);
  const panel = (id, tab) =>
    unique(
      '[role="tabpanel"]',
      (e) => e.id === id && e.getAttribute("aria-labelledby") === tab?.id,
    );
  const scopeSelector = 'button[data-slot="tabs-trigger"][role="tab"]';
  const repoPane = () => unique(".repo-workbench-split[data-repo-tab]");
  const changesReady = (pane) => {
    if (!pane || pane.getAttribute("data-repo-tab") !== "changes") return false;
    const switches = [
      ...pane.querySelectorAll('[role="switch"][aria-label="All files"]'),
    ].filter(visible);
    return (
      switches.length === 1 &&
      ["true", "false"].includes(switches[0].getAttribute("aria-checked"))
    );
  };
  let target,
    originReady = false,
    targetVisible = false,
    targetSelected = false,
    destinationFocusTransfer = false;
  if (route.kind === "changes") {
    target = unique(scopeSelector, (e) => e.textContent.trim() === "Changes");
    const origin = unique(
      scopeSelector,
      (e) =>
        e.textContent.trim() === "Worktrees" &&
        e.getAttribute("aria-selected") === "true",
    );
    const activeScope = unique(
      scopeSelector,
      (e) => e.getAttribute("aria-selected") === "true",
    );
    const pane = repoPane();
    const exactRepo =
      activeId === route.checkout && !!panel("work-repository-panel", active);
    targetSelected = exactRepo && target !== null && activeScope === target;
    originReady =
      exactRepo &&
      !!origin &&
      activeScope === origin &&
      pane?.getAttribute("data-repo-tab") === "worktrees" &&
      [...pane.querySelectorAll(".ge-worktrees-page")].some(visible) &&
      target?.getAttribute("aria-selected") === "false";
    targetVisible = targetSelected && changesReady(pane);
  } else {
    target = unique(
      workSelector,
      (e) => e.getAttribute("data-work-tab") === route.to,
    );
    const properPanel = (id) =>
      id === "repositories"
        ? "work-repositories-panel"
        : "work-repository-panel";
    targetSelected =
      activeId === route.to &&
      active === target &&
      target?.getAttribute("aria-selected") === "true";
    const destination = targetSelected && panel(properPanel(route.to), target);
    targetVisible =
      !!destination &&
      (route.to === "repositories" || changesReady(repoPane()));
    // Top-level tab activation may legitimately move focus on the native
    // Enter keydown. RepoList's layout effect focuses its filter, which can
    // be portaled outside the panel. Join that exact unique input to the
    // actual destination listbox; a reverse checkout may focus only its
    // own visible destination panel.
    if (targetVisible && settled && focus !== target && visible(focus)) {
      if (route.to === "repositories") {
        const filter = unique(
          'input.repositories-search-input[role="combobox"][aria-label="Filter repositories"][aria-controls="repo-list-listbox"]',
        );
        const listbox = unique(
          '[role="listbox"]',
          (e) => e.id === "repo-list-listbox",
        );
        destinationFocusTransfer =
          focus === filter && !!listbox && destination.contains(listbox);
      } else {
        destinationFocusTransfer = destination.contains(focus);
      }
    }
    originReady =
      activeId === route.from &&
      !!panel(properPanel(route.from), active) &&
      (route.from === "repositories" || changesReady(repoPane())) &&
      target?.getAttribute("aria-selected") === "false";
  }
  const eligible =
    !!target &&
    !target.disabled &&
    target.getAttribute("aria-disabled") !== "true";
  return {
    target,
    originReady: !!originReady && eligible && settled,
    targetVisible: !!targetVisible,
    targetSelected: !!targetSelected,
    targetFocused: focus === target && !!target && doc.hasFocus(),
    settled,
    eligible,
    destinationFocusTransfer,
  };
}

// A single key release is not a second activation. Permit only the exact
// observed post-click release into the already selected owned destination.
// No other foreign key, pointer, modifier, repeat or early release passes.
export function nativeTabTransferredEnterRelease({
  route,
  state,
  witness,
  event,
  activeElement,
}) {
  return (
    route.kind === "work-tab" &&
    state.targetSelected === true &&
    state.targetVisible === true &&
    state.destinationFocusTransfer === true &&
    event.isTrusted === true &&
    event.type === "keyup" &&
    event.key === "Enter" &&
    event.target === activeElement &&
    !event.repeat &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey &&
    witness.phase === "enter" &&
    witness.shiftDown === 1 &&
    witness.shiftUp === 1 &&
    witness.enterDown === 1 &&
    witness.keyboardClicks === 1 &&
    witness.enterUp === 0 &&
    witness.transferredRelease === 0 &&
    witness.foreignEvents === 0 &&
    witness.unexpectedEvents === 0
  );
}

export function verifyNativeTabEvidence(state, phase, selected = false) {
  assert.equal(state?.framesSettled, true);
  assert.equal(state.foreignEvents, 0, "foreign trusted native tab input");
  assert.equal(
    state.unexpectedEvents,
    0,
    "unexpected trusted native tab input",
  );
  assert.equal(state.shiftDown, 1, "missing exact trusted Shift down");
  assert.equal(state.shiftUp, 1, "missing exact trusted Shift up");
  if (phase === "focus") {
    assert.equal(state.enterDown, 0);
    assert.equal(state.enterUp, 0);
    assert.equal(state.keyboardClicks, 0);
    assert.equal(state.transferredRelease, 0);
    assert.equal(state.targetFocused, true, "exact native tab not focused");
    assert.equal(
      state.targetSelected,
      selected,
      "focus changed exact selected tab",
    );
    assert.equal(
      selected ? state.targetVisible : state.originReady,
      true,
      "focus changed actual prior scope",
    );
  } else {
    assert.equal(state.enterDown, 1, "missing exact trusted Enter down");
    assert.equal(state.enterUp, 1, "missing exact trusted Enter up");
    assert.ok(state.keyboardClicks <= 1, "duplicate native tab activation");
    assert.ok(
      state.transferredRelease === 0 ||
        (state.transferredRelease === 1 && state.keyboardClicks === 1),
      "invalid transferred native Enter release",
    );
    assert.equal(state.targetSelected, true, "wrong selected native tab");
    assert.equal(
      state.targetVisible,
      true,
      "actual native tab content/scope not ready",
    );
  }
}

export async function activateLinuxNativeTab({
  api,
  dom,
  until,
  guard,
  route,
  focusSelected = false,
}) {
  assert.equal(process.platform, "linux");
  assert.ok(route.kind === "changes" || route.kind === "work-tab");
  const isCheckout = (key) => {
    if (typeof key !== "string") return false;
    try {
      const parsed = JSON.parse(key);
      return (
        Array.isArray(parsed) &&
        parsed.length === 2 &&
        parsed[0] === "repository" &&
        typeof parsed[1] === "string" &&
        parsed[1].startsWith("/") &&
        JSON.stringify(parsed) === key
      );
    } catch {
      return false;
    }
  };
  if (route.kind === "changes") assert.ok(isCheckout(route.checkout));
  else
    assert.ok(
      (isCheckout(route.from) && route.to === "repositories") ||
        (route.from === "repositories" && isCheckout(route.to)) ||
        (focusSelected && isCheckout(route.from) && route.from === route.to),
      "unsupported native read-only tab transition",
    );
  const label =
    route.kind === "changes"
      ? "Changes"
      : route.to === "repositories"
        ? "Repositories"
        : "fixture checkout";
  const locator =
    route.kind === "changes"
      ? {
          using: "xpath",
          value:
            '//button[@data-slot="tabs-trigger" and @role="tab" and normalize-space(.)="Changes" and not(@disabled) and not(@aria-disabled="true")]',
        }
      : {
          using: "css selector",
          value:
            'button[role="tab"][data-work-tab=' +
            JSON.stringify(route.to) +
            "]",
        };
  const key = "__geNativeExactTabKeyboardV1";
  const prelude = `const state=(${nativeTabState.toString()})(document,e=>getComputedStyle(e),${JSON.stringify(route)});const target=state.target;`;
  const read = () =>
    dom(prelude + "const {target: omittedTarget,...plain}=state;return plain;");
  const selected = !!(await read()).targetSelected;
  if (selected && !focusSelected) {
    await until(
      async () => (await read()).targetVisible,
      "actual visible selected " + label + " scope",
    );
    guard();
    return;
  }
  await until(async () => {
    const s = await read();
    return s.settled && (selected ? s.targetVisible : s.originReady);
  }, "actual settled origin for " + label);
  guard();
  assert.equal(
    await dom(
      prelude +
        `
    const key=${JSON.stringify(key)};
    if(!state.settled||!(${selected}?state.targetVisible:state.originReady)||Object.hasOwn(window,key))return false;
    const witness={target,phase:"focus",framesSettled:false,foreignEvents:0,unexpectedEvents:0,shiftDown:0,shiftUp:0,enterDown:0,enterUp:0,keyboardClicks:0,transferredRelease:0,events:[]};
    const types=["keydown","keyup","pointerdown","pointerup","mousedown","mouseup","click"];
    const notice=e=>{
      if(!e.isTrusted)return;
      const exact=e.composedPath().includes(witness.target),focused=document.activeElement===witness.target;
      const key=e.key==="Shift"||e.key==="Enter"?e.key:"other";
      if(witness.events.length<16)witness.events.push({type:e.type,key,exact,focused,target:e.target?.tagName??"none"});
      if(!exact||!focused){
        const current=(${nativeTabState.toString()})(document,e=>getComputedStyle(e),${JSON.stringify(route)});
        const allowed=(${nativeTabTransferredEnterRelease.toString()})({route:${JSON.stringify(route)},state:current,witness,event:e,activeElement:document.activeElement});
        if(allowed){witness.enterUp++;witness.transferredRelease++;return;}
        witness.foreignEvents++;return;
      }
      if(e.type==="click"&&witness.phase==="enter"&&e.detail===0){witness.keyboardClicks++;return;}
      if(e.type!=="keydown"&&e.type!=="keyup"||e.repeat||e.ctrlKey||e.altKey||e.metaKey){witness.unexpectedEvents++;return;}
      if(witness.phase==="focus"&&key==="Shift"){if(e.type==="keydown")witness.shiftDown++;else witness.shiftUp++;}
      else if(witness.phase==="enter"&&key==="Enter"&&!e.shiftKey){if(e.type==="keydown")witness.enterDown++;else witness.enterUp++;}
      else witness.unexpectedEvents++;
    };
    witness.dispose=()=>{for(const type of types)window.removeEventListener(type,notice,true);};
    for(const type of types)window.addEventListener(type,notice,{capture:true,passive:true});
    window[key]=witness;return true;
  `,
    ),
    true,
    "exact native tab witness not armed",
  );
  const keys = nativeWorktreesKeys({
    api,
    guard,
    locator,
    label,
    verify: (reference, step) =>
      api("POST", "/execute/sync", {
        script:
          prelude +
          `
    const w=window[${JSON.stringify(key)}];
    if(!state.settled||!w||w.target!==target||arguments[0]!==target||
      w.foreignEvents!==0||w.unexpectedEvents!==0||
      !( ${selected}?state.targetVisible:state.originReady))return false;
    if(arguments[1]==="focus")return w.phase==="focus"&&w.shiftDown===0&&w.shiftUp===0&&w.enterDown===0&&w.enterUp===0&&w.keyboardClicks===0&&w.transferredRelease===0;
    if(arguments[1]!=="enter"||${selected}||w.phase!=="focus"||!state.targetFocused||w.shiftDown!==1||w.shiftUp!==1||w.enterDown!==0||w.enterUp!==0||w.keyboardClicks!==0||w.transferredRelease!==0)return false;
    w.phase="enter";return true;
  `,
        args: [reference, step],
      }),
  });
  const settle = async () =>
    assert.equal(
      await dom(`
    const w=window[${JSON.stringify(key)}];if(!w)return false;w.framesSettled=false;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{w.framesSettled=true;}));return true;
  `),
      true,
    );
  const observe = () =>
    dom(
      prelude +
        `
    const w=window[${JSON.stringify(key)}];if(!w)return null;
    const {target: omittedTarget,...plain}=state;
    return {...plain,targetFocused:state.targetFocused&&state.target===w.target,framesSettled:w.framesSettled,foreignEvents:w.foreignEvents,unexpectedEvents:w.unexpectedEvents,shiftDown:w.shiftDown,shiftUp:w.shiftUp,enterDown:w.enterDown,enterUp:w.enterUp,keyboardClicks:w.keyboardClicks,transferredRelease:w.transferredRelease,events:w.events};
  `,
    );
  try {
    await keys("focus");
    await settle();
    const focused = await until(
      async () => {
        const s = await observe();
        return s?.framesSettled && s;
      },
      "actual native " + label + " focus",
    );
    console.log("Native " + label + " focus witness", JSON.stringify(focused));
    verifyNativeTabEvidence(focused, "focus", selected);
    guard();
    if (selected) return;
    await keys("enter");
    await settle();
    let last;
    const activated = await until(
      async () => {
        const s = await observe();
        if (!s?.framesSettled) return false;
        last = s;
        return (s.targetVisible || s.foreignEvents || s.unexpectedEvents) && s;
      },
      "actual native " + label + " selected content/scope",
    ).catch((e) => {
      console.log(
        "Native " + label + " activation timeout witness",
        JSON.stringify(last ?? null),
      );
      throw e;
    });
    console.log(
      "Native " + label + " activation witness",
      JSON.stringify(activated),
    );
    verifyNativeTabEvidence(activated, "enter");
    guard();
  } finally {
    assert.equal(
      await dom(
        `const key=${JSON.stringify(key)},w=window[key];if(!w)return false;w.dispose();delete window[key];return true;`,
      ),
      true,
    );
  }
}
