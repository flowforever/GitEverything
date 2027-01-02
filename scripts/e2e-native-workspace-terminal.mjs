// Signed-package acceptance driver. It deliberately requires independently
// qualified native picker/consent/keyboard adapters; DOM is passive observation
// only. Never use direct IPC to start, write, resize, close or identify a PTY.
// Wire this into the existing published-package smoke after the signed product
// containing Terminal exists. Missing platform adapters are UNVERIFIED.
import assert from "node:assert/strict";

export async function testNativeWorkspaceTerminal(env) {
  const {
    click,
    dom,
    until,
    guard,
    repo,
    platform,
    pickExactCheckout,
    confirmExactTerminalStart,
    sendTrustedTerminalLine,
    captureProcessIdentity,
    assertProcessExited,
    captureProcessTree,
    closeAndReopenExactCheckout,
    shot,
    record,
  } = env;
  for (const [name, fn] of Object.entries({
    click,
    dom,
    until,
    guard,
    pickExactCheckout,
    confirmExactTerminalStart,
    sendTrustedTerminalLine,
    captureProcessIdentity,
    assertProcessExited,
    captureProcessTree,
    closeAndReopenExactCheckout,
    shot,
    record,
  }))
    assert.equal(
      typeof fn,
      "function",
      "Unqualified native Terminal adapter: " + name,
    );
  assert.ok(["linux", "darwin", "win32"].includes(platform));
  assert.equal(typeof repo, "string");
  // The caller's actual Git fixture guard must reject any non-synthetic repo.
  await guard();
  const terminalTab = '//button[@role="tab" and normalize-space(.)="Terminal"]';
  const changesTab = '//button[@role="tab" and normalize-space(.)="Changes"]';
  const chooser = 'select[aria-label="Shell profile"]';
  const start = 'button[aria-label="New terminal"]';
  const tabs =
    '[role="tablist"][aria-label="Terminal sessions"] [data-terminal-session] [role="tab"]';
  const visibleGrid = () =>
    dom(`
    const visible=e=>e&&e.getClientRects().length>0&&!e.closest("[hidden],[aria-hidden='true'],[inert]");
    const grids=[...document.querySelectorAll('[aria-label="Interactive terminal"] .xterm-rows')].filter(visible);
    return grids.length===1?Array.from(grids[0].children,r=>r.textContent.trimEnd()):null;
  `);
  const tabCount = () =>
    dom(
      `return [...document.querySelectorAll(${JSON.stringify(tabs)})].filter(e=>e.getClientRects().length>0).length;`,
    );
  const openTab = async () => {
    await guard();
    await click("xpath", terminalTab);
    await until(
      () =>
        dom(
          `return !!document.querySelector(${JSON.stringify(chooser)})?.getClientRects().length`,
        ),
      "visible Terminal child tab",
    );
  };
  const rows = async () => (await visibleGrid()) ?? [];
  const exact = (line) =>
    until(
      async () => (await rows()).includes(line),
      "actual xterm output " + line,
    );
  const shellIdentity = async (prefix) => {
    // Construct output markers at runtime; echoed command text cannot match.
    const line =
      platform === "win32"
        ? `Write-Output ('GE_'+ '${prefix}_PID='+ $PID); Write-Output ('GE_'+ '${prefix}_CWD='+ (Get-Location).Path)`
        : `printf 'GE_%s_PID=%s\\n' '${prefix}' "$$"; printf 'GE_%s_CWD=%s\\n' '${prefix}' "$PWD"`;
    await sendTrustedTerminalLine(line);
    const identity = await until(async () => {
      const output = await rows();
      const p = output.filter((x) =>
        new RegExp("^GE_" + prefix + "_PID=[0-9]+$").test(x),
      );
      const cwd = output.filter((x) => x.startsWith("GE_" + prefix + "_CWD="));
      return p.length === 1 && cwd.length === 1
        ? {
            pid: Number(p[0].split("=")[1]),
            cwd: cwd[0].slice(cwd[0].indexOf("=") + 1),
          }
        : null;
    }, "actual shell PID and cwd");
    const normalize = (p) =>
      platform === "win32" ? p.replaceAll("\\", "/").toLowerCase() : p;
    assert.equal(normalize(identity.cwd), normalize(repo));
    return identity;
  };
  await openTab();
  assert.equal(
    await tabCount(),
    0,
    "opening Terminal should not start a shell",
  );
  // Real select through normal keyboard adapter. It must verify displayed value;
  // no DOM value assignment.
  assert.equal(typeof env.selectNativeShellProfile, "function");
  const profile = platform === "win32" ? "powershell" : "bash";
  await env.selectNativeShellProfile(chooser, profile);
  const startShell = async (count) => {
    await guard();
    await click("css selector", start);
    if (count === 1) {
      await pickExactCheckout(
        repo,
        "Select the exact open Repo or Worktree for Terminal",
      );
      await confirmExactTerminalStart(repo, profile);
    } // Second explicit click must reuse only this checkout/window authorization; any modal blocks and fails.
    await until(
      async () => (await tabCount()) === count,
      "new distinct terminal tab",
    );
    await until(
      async () =>
        !!(await visibleGrid()) &&
        (await dom(
          "return [...document.querySelectorAll('[data-terminal-session][data-phase=running]')].some(row=>row.querySelector('[role=tab][aria-selected=true]')&&row.getClientRects().length);",
        )),
      "actual rendered xterm grid and native running receipt",
    );
  };
  await startShell(1);
  const a = await shellIdentity("A");
  const aProcess = await captureProcessIdentity(a.pid);
  assert.ok(aProcess, "exact live shell process ownership");
  const numbered =
    platform === "win32"
      ? "1..8 | ForEach-Object { Write-Output ('GE_'+'A_SEQ='+$_); Start-Sleep -Seconds 1 }"
      : "for i in 1 2 3 4 5 6 7 8; do printf 'GE_%s_SEQ=%s\\n' A \"$i\"; sleep 1; done";
  await sendTrustedTerminalLine(numbered);
  await exact("GE_A_SEQ=1");
  await click("xpath", changesTab);
  // Actual App page hidden, not simply a blurred active terminal. Do not
  // send shell input or inspect hidden renderer contents during this wait.
  await new Promise((r) => setTimeout(r, 9500));
  await openTab();
  const restored = await rows();
  const expected = Array.from({ length: 8 }, (_, i) => "GE_A_SEQ=" + (i + 1));
  assert.deepEqual(
    restored.filter((line) => /^GE_A_SEQ=[1-8]$/.test(line)),
    expected,
  );
  const resumed = await shellIdentity("A_RETURN");
  assert.equal(resumed.pid, a.pid);
  assert.deepEqual(await captureProcessIdentity(resumed.pid), aProcess);
  await shot("workspace-terminal-hidden-output.png");
  await startShell(2);
  const b = await shellIdentity("B");
  assert.notEqual(b.pid, a.pid);
  const bProcess = await captureProcessIdentity(b.pid);
  assert.ok(bProcess);
  assert.ok(
    !(await rows()).some((line) => line.startsWith("GE_A_SEQ=")),
    "no cross-session output",
  );
  await sendTrustedTerminalLine(
    platform === "win32"
      ? "Write-Output ('GE_'+'B_RESPONSIVE')"
      : "printf 'GE_%s\\n' B_RESPONSIVE",
  );
  await exact("GE_B_RESPONSIVE");
  // Windows close-under-output exercises actual ConPTY close/drain. Other
  // platforms may run the same bounded process teardown case.
  const burst =
    platform === "win32"
      ? "1..300 | ForEach-Object { Write-Output ('GE_'+'B_DRAIN='+$_); Start-Sleep -Milliseconds 30 }"
      : 'i=0; while [ "$i" -lt 300 ]; do i=$((i+1)); printf \'GE_%s_DRAIN=%s\\n\' B "$i"; sleep 0.03; done';
  await sendTrustedTerminalLine(burst);
  await exact("GE_B_DRAIN=1");
  const bTree = await captureProcessTree(bProcess);
  assert.ok(
    Array.isArray(bTree) && bTree.length >= 1,
    "exact owned live shell process tree",
  );
  const closeButtons = 'button[aria-label^="Close terminal "]';
  // Current session close control is bound to the selected actual tab container,
  // not a guessed index or any unrelated tab.
  const selectedClose =
    '//*[contains(@aria-label,"Terminal sessions") and @role="tablist"]/*[.//*[@role="tab" and @aria-selected="true"]]//button[starts-with(@aria-label,"Close terminal ")]';
  assert.equal(
    await dom(
      `return document.querySelectorAll(${JSON.stringify(closeButtons)}).length;`,
    ),
    2,
  );
  await click("xpath", selectedClose);
  await until(
    () =>
      dom(
        'return [...document.querySelectorAll(\'[data-slot="dialog-title"]\')].some(x=>x.getClientRects().length&&x.textContent.trim()==="Close running terminal?")',
      ),
    "visible actual close confirmation",
  );
  await click(
    "xpath",
    '//*[@data-slot="dialog-content" and @data-open]//button[normalize-space(.)="Close terminal"]',
  );
  await until(
    async () => (await tabCount()) === 1,
    "one terminal remains after confirmed close",
  );
  // Must be read-only native process observation, exact PID creation identity
  // or owned native handle, bounded deadline and no pid-only reuse ambiguity.
  await assertProcessExited(bProcess, 10000);
  for (const owned of bTree) await assertProcessExited(owned, 10000);
  const stillA = await shellIdentity("A_STILL");
  assert.equal(stillA.pid, a.pid);
  assert.deepEqual(await captureProcessIdentity(stillA.pid), aProcess);
  await shot("workspace-terminal-close-under-output.png");
  await click("xpath", selectedClose);
  await click(
    "xpath",
    '//*[@data-slot="dialog-content" and @data-open]//button[normalize-space(.)="Close terminal"]',
  );
  await until(
    async () => (await tabCount()) === 0,
    "no remaining terminal tabs",
  );
  await assertProcessExited(aProcess, 10000);
  // Close and re-open the actual Repo/Worktree document, not merely its
  // subtab. The previous volatile approval must no longer be valid.
  await closeAndReopenExactCheckout(repo);
  await openTab();
  assert.equal(await tabCount(), 0);
  await env.selectNativeShellProfile(chooser, profile);
  await startShell(1); // Native picker and consent required again.
  const c = await shellIdentity("AFTER_REOPEN");
  const cProcess = await captureProcessIdentity(c.pid);
  assert.ok(cProcess);
  await click("xpath", selectedClose);
  await click(
    "xpath",
    '//*[@data-slot="dialog-content" and @data-open]//button[normalize-space(.)="Close terminal"]',
  );
  await until(async () => (await tabCount()) === 0, "reopened terminal closed");
  await assertProcessExited(cProcess, 10000);
  await guard();
  record("workspace-terminal-native", {
    platform,
    hiddenOutputOrdered: true,
    sameShellIdentity: true,
    independentSessions: true,
    closeUnderOutput: true,
    secondTabReusedConsent: true,
    closedDocumentReauthorization: true,
  });
}
