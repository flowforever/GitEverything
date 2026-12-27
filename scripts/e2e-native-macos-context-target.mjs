// Controller for the isolated native Mac helper. Only the actual passive
// trusted DOM/viewport observation can release its one targeted click.
import assert from "node:assert/strict";
import { spawn,spawnSync } from "node:child_process";
import {lstatSync,realpathSync,readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
export const MAC_CONTEXT_ROW = '[data-row="unstaged:e2e-file.txt"]';
export const MAC_CONTEXT_CONFIRM = "confirmed-exact-conflict-row";
export function validMacViewport(v) {
  return (
    !!v &&
    [
      "x",
      "y",
      "screenX",
      "screenY",
      "innerWidth",
      "innerHeight",
      "outerWidth",
      "outerHeight",
      "devicePixelRatio",
    ].every((k) => typeof v[k] === "number" && Number.isFinite(v[k])) &&
    Number.isInteger(v.x) &&
    Number.isInteger(v.y) &&
    v.x >= 0 &&
    v.y >= 0 &&
    v.x < v.innerWidth &&
    v.y < v.innerHeight &&
    v.innerWidth >= 320 &&
    v.innerHeight >= 240 &&
    v.innerWidth <= 4096 &&
    v.innerHeight <= 4096 &&
    v.devicePixelRatio >= 1 &&
    v.devicePixelRatio <= 4
  );
}
export function trustedMacMove(input, point, selector = MAC_CONTEXT_ROW) {
  return (
    Array.isArray(input) &&
    input.some(
      (e) =>
        ["pointermove", "mousemove"].includes(e.type) &&
        e.trusted === true &&
        e.onExactRow === true &&
        e.selector === selector &&
        Number.isFinite(e.x) &&
        Number.isFinite(e.y) &&
        Math.abs(e.x - point.x) <= 1 &&
        Math.abs(e.y - point.y) <= 1,
    )
  );
}
export function exactMacHelperProof(observation, viewport, pid, phase) {
  if (!observation || !validMacViewport(viewport)) return false;
  const relative =
    viewport.outerWidth === 0 && viewport.outerHeight === 0 &&
    viewport.devicePixelRatio === 1;
  const observedSurplus=relative && viewport.innerWidth===1280 && viewport.innerHeight===768 &&
    observation.windowWidth===1280 && observation.windowHeight===800;
  const windowX = relative ? observation.windowX : viewport.screenX;
  const windowY = relative ? observation.windowY : viewport.screenY;
  return (
    observation.phase === phase &&
    observation.existingGrant === true &&
    observation.pid === pid &&
    Number.isInteger(observation.windowID) &&
    observation.windowID > 0 &&
    observation.accessRequested === false &&
    observation.permissionsChanged === false &&
    observation.globalInputPosted === false &&
    observation.coordinateMode ===
      (relative ? (observedSurplus?"owned-window-relative-zero-outer-observed-32":"owned-window-relative-zero-outer") : "dom-global-exact") &&
    Number.isFinite(windowX) &&
    Number.isFinite(windowY) &&
    [
      ["x", windowX + viewport.x],
      ["y", windowY + viewport.y],
      ["windowX", windowX],
      ["windowY", windowY],
      ["windowWidth", viewport.innerWidth],
      ["windowHeight", observedSurplus?800:viewport.innerHeight],
    ].every(
      ([k, v]) =>
        Number.isFinite(observation[k]) && Math.abs(observation[k] - v) <= 1,
    ) &&
    (relative || (
      Math.abs(observation.windowWidth - viewport.outerWidth) <= 1 &&
      Math.abs(observation.windowHeight - viewport.outerHeight) <= 1
    ))
  );
}
// Compile only this fixed test helper before any conflict-row interaction.
// The hosted #70 interpreter gave no stdout/stderr/status for 60s. A separate
// compile result distinguishes compiler startup from input / permission failure.
export function assertMacContextHelperPath(root,binary) {
  assert.equal(binary,path.join(root,"native-mac-context-helper"));
  assert.equal(path.basename(path.resolve(root)),path.basename(root));
}
export function prepareMacContextHelper(root,out) {
  assert.equal(process.platform,"darwin");
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.equal(process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,"desktop-stash-complete");
  assert.equal(realpathSync(root),root);assert.equal(root,realpathSync(process.env.GE_NATIVE_DIR));
  assert.equal(path.dirname(root),realpathSync(process.env.RUNNER_TEMP));
  assert.match(path.basename(root),/^ge-native-mac\.[A-Za-z0-9]+$/);
  const binary=path.join(root,"native-mac-context-helper");assertMacContextHelperPath(root,binary);
  try { lstatSync(binary); assert.fail("Refusing preexisting context helper"); }
  catch(e){if(e.code!=="ENOENT")throw e}
  const before=Date.now();
  const r=spawnSync("/usr/bin/xcrun",["swiftc","scripts/e2e-native-macos-context-target.swift","-o",binary],{encoding:"utf8",timeout:120000});
  const result={status:r.status,signal:r.signal??null,elapsedMs:Date.now()-before,stderr:String(r.stderr||r.error?.message||"").slice(-6000)};
  if(r.status===0){
    const st=lstatSync(binary);assert.ok(st.isFile()&&!st.isSymbolicLink()&&realpathSync(binary)===binary);
    result.sha256=createHash("sha256").update(readFileSync(binary)).digest("hex");
  }
  writeFileSync(path.join(out,"native-mac-context-helper-compile.json"),JSON.stringify(result,null,2)+"\n");
  assert.equal(r.status,0,result.stderr||"Native Mac test helper compilation failed");
  return {binary,sha256:result.sha256};
}

export async function postMacContextToExactTarget({
  helper,
  viewport,
  guardTarget,
  observeTrustedMove,
  diagnostic,
}) {
  assert.equal(process.platform, "darwin");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_OS, "macOS");
  assert.equal(
    process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,
    "desktop-stash-complete",
  );
  assert.ok(validMacViewport(viewport));
  const pid = Number(process.env.GE_NATIVE_PID);
  assert.ok(Number.isInteger(pid) && pid > 0);
  assert.equal(typeof diagnostic, "function");
  await guardTarget();
  assert.ok(helper&&/^[0-9a-f]{64}$/.test(helper.sha256));
  assertMacContextHelperPath(realpathSync(process.env.GE_NATIVE_DIR),helper.binary);
  const st=lstatSync(helper.binary);assert.ok(st.isFile()&&!st.isSymbolicLink()&&realpathSync(helper.binary)===helper.binary);
  assert.equal(createHash("sha256").update(readFileSync(helper.binary)).digest("hex"),helper.sha256,"compiled test helper changed");
  const child = spawn(
    helper.binary,
    [],
    {
      env: {
        ...process.env,
        GE_MAC_CONTEXT_TARGET_JSON: JSON.stringify(viewport),
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  const lines = createInterface({ input: child.stdout });
  const proofs = [];
  let stderr = "",
    status = null,
    procError = null;
  lines.on("line", (line) => {
    try {
      proofs.push(JSON.parse(line));
    } catch {
      procError = Error("Unexpected native context helper output");
    }
  });
  child.stderr.on("data", (data) => {
    stderr = (stderr + String(data)).slice(-4000);
  });
  child.on("error", (e) => {
    procError = e;
  });
  child.stdin.on("error", (e) => {
    procError = e;
  });
  child.on("close", (code, signal) => {
    status = { code, signal };
  });
  const phase = async (name, timeout) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (procError) throw procError;
      const found = proofs.find((p) => p?.phase === name);
      if (found) return found;
      if (status) throw Error("Mac native context helper blocked: " + stderr);
      await delay(100);
    }
    throw Error("Timed out: native Mac helper " + name);
  };
  let confirmed = false;
  try {
    const move = await phase("move-posted", 60000);
    assert.ok(exactMacHelperProof(move, viewport, pid, "move-posted"));
    const inputs = await observeTrustedMove();
    assert.ok(
      trustedMacMove(inputs, viewport),
      "No actual trusted pointer movement at exact Mac conflict row",
    );
    // Recheck actual focus, checkout, exact row and unchanged viewport after
    // movement. Helper independently rechecks current grant and owned window.
    await guardTarget();
    assert.equal(status, null, "Mac helper already stopped");
    child.stdin.end(MAC_CONTEXT_CONFIRM + "\n");
    confirmed = true;
    const click = await phase("context-posted", 10000);
    assert.ok(exactMacHelperProof(click, viewport, pid, "context-posted"));
    assert.equal(click.windowID, move.windowID, "Owned window changed");
    for (const field of ["x", "y", "windowX", "windowY", "windowWidth", "windowHeight", "coordinateMode"]) {
      assert.equal(click[field], move[field], "Owned window target changed: " + field);
    }
    const deadline = Date.now() + 3000;
    while (!status && Date.now() < deadline) await delay(60);
    assert.equal(status?.code, 0, stderr);
    return { move, click };
  } finally {
    if (!confirmed) child.stdin.destroy();
    if (!status) child.kill("SIGTERM");
    lines.close();
    diagnostic({ proofs, stderr, confirmed, status });
  }
}
