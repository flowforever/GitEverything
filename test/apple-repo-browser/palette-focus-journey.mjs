import assert from "node:assert/strict";

// Real RepositoryView + SettingsScreen + CommandPalette, only local synthetic
// Tauri store/Git read boundary. Actual CDP input; no state writes or .focus().
export async function verifyPaletteFocus({ fixture, send, evaluate, until }) {
  const dialog = '[role="dialog"] input[aria-label="Search commands"]';
  const origin = () =>
    evaluate(`(() => {const e=document.activeElement;
    const s=getSelection();return {tag:e?.tagName,aria:e?.getAttribute("aria-label"),row:e?.getAttribute("data-row"),className:typeof e?.className==="string"?e.className:null,
      value:e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement?e.value:null,
      start:e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement?e.selectionStart:null,
      end:e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement?e.selectionEnd:null,
      sel:s?.focusNode?.parentElement?.closest(".diff-line-content-raw,.diff-line-syntax-raw")?.textContent??null,
      offset:s?.focusOffset??null,anchorOffset:s?.anchorOffset??null,collapsed:s?.isCollapsed??null,
      text:s?.toString()??null,documentFocused:document.hasFocus()};})()`);
  const selected = () =>
    evaluate(
      `[...document.querySelectorAll('[data-row][aria-selected=true]')].map(x=>x.dataset.row)`,
    );
  const point = (expr) =>
    evaluate(
      `(() => {const nodes=[...(${expr})].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&!e.disabled&&e.getAttribute("aria-disabled")!=="true"});if(nodes.length!==1)return null;const e=nodes[0];e.scrollIntoView({block:"center",inline:"center"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
    );
  async function click(expr, label, button = "left") {
    const pos = await until(() => point(expr), label);
    for (const type of ["mousePressed", "mouseReleased"])
      await send("Input.dispatchMouseEvent", {
        type,
        ...pos,
        button,
        clickCount: 1,
      });
  }
  const css = (s) => `document.querySelectorAll(${JSON.stringify(s)})`;
  const button = (s) =>
    `[...document.querySelectorAll("button")].filter(e=>e.innerText.trim()===${JSON.stringify(s)})`;
  const keys = {
    Escape: 27,
    ArrowLeft: 37,
    ArrowRight: 39,
    ArrowDown: 40,
    Tab: 9,
    Enter: 13,
    Backspace: 8,
  };
  async function key(k, modifiers = 0) {
    const letter = k.length === 1 && /[a-z]/.test(k);
    const params = {
      key: k,
      code: letter ? "Key" + k.toUpperCase() : k === "," ? "Comma" : k,
      windowsVirtualKeyCode: letter
        ? k.toUpperCase().charCodeAt(0)
        : k === ","
          ? 188
          : keys[k],
      modifiers,
    };
    await send("Input.dispatchKeyEvent", { type: "keyDown", ...params });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...params });
  }
  const open = async (chord = "f") => {
    await key(chord, 2);
    await until(
      () =>
        evaluate(`document.activeElement?.matches(${JSON.stringify(dialog)})`),
      "actual command palette search focused",
    );
  };
  const close = async () => {
    await key("Escape");
    await until(
      () => evaluate(`!document.querySelector(${JSON.stringify(dialog)})`),
      "palette closed",
    );
  };
  const noPalette = () =>
    evaluate(`!document.querySelector(${JSON.stringify(dialog)})`);
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const theme = process.env.GE_APP008_THEME ?? "light";
  assert.ok(["light", "dark"].includes(theme));
  const url =
    fixture + "?mode=changes&docs=1&palette-focus-demo=1&theme=" + theme;
  console.log("Current APP008 actual theme", theme);
  function evidence(check, details = {}) {
    console.log(
      "CURRENT_PRODUCT_RENDERER_CHECK " +
        JSON.stringify({
          case: "GE-APP-008",
          check,
          variant: theme,
          ...details,
          result: "passed",
        }),
    );
    console.log(
      "GE_RENDERER_CHECK " +
        JSON.stringify({ id: "GE-APP-008", check, variant: theme }),
    );
  }
  await send("Page.navigate", { url });
  await until(
    () =>
      evaluate(
        `location.href===${JSON.stringify(url)}&&document.documentElement?.dataset.fixtureReady==="true"&&!!document.querySelector('[data-row="unstaged:src/navigation/resolve.ts"]')`,
      ),
    "real repo Changes",
    30000,
  );
  // The refactored Repo reads the extension registry even with no extensions.
  // Verify the exact isolated read occurred; do not mask any other Host IPC.
  await until(
    () =>
      evaluate(
        `JSON.parse(document.documentElement.dataset.fixtureTrace??"[]").some(r=>r.command==="fixture_read_extension_registry")`,
      ),
    "actual empty extension registry read",
  );
  const row = '[data-row="unstaged:src/navigation/resolve.ts"]';
  await click(css(row), "exact file row");
  const initial = await origin();
  assert.equal(initial.row, "unstaged:src/navigation/resolve.ts");
  await open("k");
  await close();
  await until(
    async () => (await origin()).row === initial.row,
    "exact original default palette focus",
  );
  // Real configured key assignment steals the actual existing Focus filter chord.
  await key(",", 2);
  await until(
    () =>
      evaluate(
        '!!document.querySelector("input[aria-label=\\"Filter shortcuts\\"]")',
      ),
    "actual Keyboard settings",
  );
  await click(css('input[aria-label="Filter shortcuts"]'), "shortcut filter");
  await send("Input.insertText", { text: "Command palette" });
  await click(
    css('button[aria-label^="Shortcut for Command palette:"]'),
    "record actual palette shortcut",
  );
  await key("f", 2);
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes('was taken from "Focus the filter", which is now unbound.')`,
      ),
    "exact binding conflict warning",
  );
  await click(button("Save changes"), "save actual keyboard settings");
  const saved = await until(
    () =>
      evaluate(
        `(()=>{const rows=JSON.parse(document.documentElement.dataset.fixtureTrace??"[]").filter(r=>r.command==="fixture_hotkey_settings_write");const hotkeys=rows.at(-1)?.value?.hotkeys;return hotkeys?.["command-palette"]==="mod+f"&&hotkeys["focus-filter"]===null?hotkeys:null})()`,
      ),
    "exact persisted new binding and displaced null",
  );
  assert.deepEqual(saved, { "command-palette": "mod+f", "focus-filter": null });
  await key("Escape");
  await until(
    () =>
      evaluate(
        `!document.querySelector('input[aria-label="Filter shortcuts"]')&&!!document.querySelector(${JSON.stringify(row)})`,
      ),
    "actual return to repository",
  );
  await click(css(row), "exact selected file after settings");
  await key("k", 2);
  assert.equal(await noPalette(), true, "old binding must not open palette");
  await open();
  await close();
  await until(
    async () => (await origin()).row === initial.row,
    "new binding restores exact row",
  );
  // The unchanged synthetic checkout starts with zero staged files and its
  // actual Commit disclosure collapsed; expand without staging or committing.
  await click(
    css(
      'section[aria-label="Commit form"] button[aria-label="Commit"][aria-expanded="false"]',
    ),
    "expand actual private commit form",
  );
  // Real editable field: use the actual commit title control and ordinary caret.
  const input = await until(
    () =>
      evaluate(
        `[...document.querySelectorAll("input,textarea")].filter(e=>e.getBoundingClientRect().width&&e.getBoundingClientRect().height).map(e=>({label:e.getAttribute("aria-label"),placeholder:e.getAttribute("placeholder"),tag:e.tagName})).find(x=>/commit|summary|title/i.test(String(x.label)+" "+String(x.placeholder)))`,
      ),
    "actual commit title",
  );
  console.log("APP008 real editable candidate", JSON.stringify(input));
  const inputExpr = `[...document.querySelectorAll("input,textarea")].filter(e=>e.tagName===${JSON.stringify(input.tag)}&&e.getAttribute("aria-label")===${JSON.stringify(input.label)}&&e.getAttribute("placeholder")===${JSON.stringify(input.placeholder)})`;
  await click(inputExpr, "commit draft");
  await send("Input.insertText", { text: "private fixture draft" });
  await key("ArrowLeft");
  const draft = await origin();
  assert.equal(draft.value, "private fixture draft");
  assert.equal(draft.start, draft.value.length - 1);
  await open();
  await close();
  await until(async () => {
    const a = await origin();
    return (
      a.value === draft.value &&
      a.start === draft.start &&
      a.end === draft.end &&
      a.tag === draft.tag
    );
  }, "exact editable draft and caret restored");
  await key("ArrowLeft");
  assert.equal((await origin()).start, draft.start - 1);
  evidence("actual-settings-remap-conflict-palette-draft-and-row-focus", {
    saved,
    draft,
  });
  // Native menu keyboard precedence: actual file context menu, bare navigation
  // must remain inside menu, not open palette or change selected file.
  await click(css(row), "exact file context menu", "right");
  await until(
    () => evaluate('!!document.querySelector("[role=menu] [role=menuitem]")'),
    "real file context menu",
  );
  await key("ArrowDown");
  assert.equal(await noPalette(), true);
  const menuFocused = await evaluate(
    '!!document.activeElement?.closest("[role=menu]")',
  );
  assert.equal(menuFocused, true);
  await key("Escape");
  await until(
    () => evaluate('!document.querySelector("[role=menu]")'),
    "menu dismisses normally",
  );
  assert.deepEqual(await selected(), ["unstaged:src/navigation/resolve.ts"]);
  evidence("actual-file-context-menu-key-precedence", {});
  // Actual readonly unified/split code glyph and caret; exact code selection cannot be
  // replaced by FileRow or by a similar-looking element.
  const glyph = await until(
    () =>
      evaluate(
        `(()=>{for(const e of document.querySelectorAll(".diff-line-content-raw,.diff-line-syntax-raw")){const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);for(let t=w.nextNode();t;t=w.nextNode()){if(t.length<5||t.parentElement.closest("button,a,svg"))continue;const range=document.createRange();range.setStart(t,2);range.setEnd(t,3);const r=range.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(r.width&&r.height&&e.contains(document.elementFromPoint(x,y)))return {x,y};}}return null;})()`,
      ),
    "actual visible code glyph",
  );
  for (const type of ["mousePressed", "mouseReleased"])
    await send("Input.dispatchMouseEvent", {
      type,
      ...glyph,
      button: "left",
      clickCount: 1,
    });
  await until(async () => Boolean((await origin()).sel), "actual code caret");
  const code = await origin();
  assert.ok(
    typeof code.sel === "string" && code.sel.length >= 5,
    JSON.stringify(code),
  );
  await key("ArrowRight");
  const advanced = await origin();
  assert.equal(advanced.sel, code.sel);
  assert.notEqual(advanced.offset, code.offset);
  console.log("APP008 actual code before palette", JSON.stringify(advanced));
  await open();
  await close();
  console.log(
    "APP008 actual code immediately after palette",
    JSON.stringify(await origin()),
  );
  const restored = await until(async () => {
    const a = await origin();
    return a.sel === advanced.sel &&
      a.offset === advanced.offset &&
      a.collapsed === advanced.collapsed
      ? a
      : null;
  }, "actual code caret origin after palette");
  assert.equal(restored.tag, advanced.tag);
  await key("ArrowRight");
  const next = await origin();
  assert.equal(next.sel, restored.sel);
  assert.notEqual(next.offset, restored.offset);
  assert.deepEqual(await selected(), ["unstaged:src/navigation/resolve.ts"]);
  // A genuine backwards range is a different Selection from a collapsed
  // caret; verify its actual direction, bytes and next focus after cancel.
  await key("ArrowLeft", 8);
  const selectedCode = await origin();
  assert.equal(selectedCode.sel, next.sel);
  assert.equal(selectedCode.collapsed, false);
  assert.equal(selectedCode.anchorOffset, next.offset);
  assert.equal(selectedCode.offset, next.offset - 1);
  assert.equal(selectedCode.text.length, 1);
  await open();
  await close();
  const rangeRestored = await until(async () => {
    const a = await origin();
    return a.sel === selectedCode.sel &&
      a.anchorOffset === selectedCode.anchorOffset &&
      a.offset === selectedCode.offset &&
      a.text === selectedCode.text &&
      !a.collapsed
      ? a
      : null;
  }, "actual backward code selection restored");
  assert.equal(rangeRestored.tag, selectedCode.tag);
  evidence("actual-code-backwards-selection-preserved", {
    selectedCode,
    rangeRestored,
  });
  assert.equal(
    await evaluate("document.documentElement.dataset.fixtureViolation"),
    undefined,
  );
  evidence("actual-code-caret-preserved-by-remapped-palette", {
    advanced,
    restored,
    next,
  });
}
