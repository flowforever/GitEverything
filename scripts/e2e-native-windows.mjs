import {verifyDesktopInstrumentation} from "./e2e-native-desktop-frozen-proof.mjs";
// Native smoke subchecks read/act against the real application GUI and compare
// exact local Git metadata. No production package or physical-device verdict.
import assert from "node:assert/strict";
import { spawnSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFileSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { testNativeCommit } from "./e2e-native-commit.mjs";
import { testNativeRepoClipboard } from "./e2e-native-repo-clipboard.mjs";
import { testNativeStash } from "./e2e-native-stash.mjs";
import { testNativeWorktree } from "./e2e-native-worktree.mjs";
import { testNativeBranch } from "./e2e-native-branch.mjs";
import { testNativeSync } from "./e2e-native-sync.mjs";
import { sourceIdentity } from "./e2e-source-identity.mjs";
import { runDesktopGitSupplemental } from "./e2e-native-desktop-git.mjs";
import { runWindowsPickerClone } from "./e2e-native-windows-picker-clone.mjs";
const desktopGitScenario=process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO??"";
const saveOnly=process.env.GE_NATIVE_DIAGNOSTIC_SAVE_ONLY==="1";
if(saveOnly)assert.equal(desktopGitScenario,"desktop-diagnostics-export");
assert.ok(["","desktop-branch-history","desktop-stash-complete","desktop-worktree-cross-repo","desktop-global-worktrees","desktop-picker-clone","desktop-diagnostics","desktop-sync-failure","desktop-worktree-follow","desktop-diagnostics-export","desktop-security-preview","desktop-preferences"].includes(desktopGitScenario));
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.env.RUNNER_OS, "Windows");
const dir = process.env.GE_NATIVE_DIR, repo = process.env.GE_NATIVE_REPO, out = process.env.GE_E2E_OUTPUT_DIR, profile = process.env.GE_NATIVE_PROFILE;
assert.ok(dir && repo === path.join(dir, "home", "FixtureCheckout") && profile === path.join(dir,"profile") && out && process.env.GE_NATIVE_BIN);
const report = {
  schemaVersion: 1, platform: "windows", layer: "native",
  ...(desktopGitScenario ? {scenario:desktopGitScenario} : {}),
  scope: "real Windows WebView2/native dialog and Git fixture in test-instrumented binary; partial subchecks, not installed package or physical proof",
  instrumentation: JSON.parse(readFileSync(path.join(out,"test-instrumentation.json"),"utf8")),
  githubRunId: process.env.GITHUB_RUN_ID ?? null,
  sourceSha: process.env.GITHUB_SHA, checks: []
};
const git = (...args) => {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr); return r.stdout.trim();
};
const tested = spawnSync("git", ["rev-parse","HEAD"], {encoding:"utf8"});
assert.equal(tested.status,0);
assert.match(report.sourceSha ?? "",/^[a-f0-9]{40}$/);
assert.equal(tested.stdout.trim(), report.sourceSha, "Runner checkout must equal claimed source SHA");
report.sourceIdentity=sourceIdentity();
report.sourceTree=report.sourceIdentity.sourceTree;
assert.equal(report.sourceIdentity.sourceSha,report.sourceSha);
// For ordinary feature PR CI, record actual source relation without refusing
// new product code. Full baseline admission independently requires equivalence.
report.historicalBuildSource=verifyDesktopInstrumentation(out,report.instrumentation);
assert.equal(report.instrumentation.instrumented, true);
assert.equal(report.instrumentation.existingPackageIdentitiesUnchanged, true);
const baseline = { head: git("rev-parse","HEAD"), index: git("write-tree"), branch: git("branch","--show-current"), file: readFileSync(path.join(repo,"e2e-file.txt"),"utf8") };
const call = async (method, endpoint, body) => {
  const r = await fetch("http://127.0.0.1:4444" + endpoint, {
    method, headers: {"content-type":"application/json"}, ...(body === undefined ? {} : {body:JSON.stringify(body)}),
    signal: AbortSignal.timeout(35000)
  });
  if (r.status === 204) return null;
  const j = await r.json(); assert.ok(r.ok && !j.value?.error, "WebDriver " + method + " " + endpoint + ": " + JSON.stringify(j.value)); return j.value;
};
async function until(fn, label, timeout = 25000) {
  const deadline = Date.now()+timeout;
  let last;
  while(Date.now()<deadline) {
    try { const value = await fn(); if(value) return value; } catch(e) { last=e; }
    await delay(150);
  }
  throw new Error("Timed out: " + label + (last ? "; " + last.message : ""));
}
let session;
const record = (id,name,details) => report.checks.push({ id,name,details,result:"passed" });
try {
  await until(async()=> (await call("GET","/status"))?.ready, "embedded WebDriver server",30000);
  const init = await call("POST","/session",{capabilities:{alwaysMatch:{"browserName":"tauri","wdio:tauriServiceOptions":{"windowLabel":"main"}}}});
  assert.ok(init.sessionId); session=init.sessionId;
  const api = (method, endpoint, body) => call(method, "/session/"+session+endpoint, body);
  const evalDom = (script,args=[]) => api("POST","/execute/sync",{script,args});
  async function element(using,value) {
    return until(async()=> {
      const v=await api("POST","/element",{using,value});
      return v?.["element-6066-11e4-a52e-4f735466cecf"] ?? null;
    }, "DOM element "+value);
  }
  async function click(using,value) { const id=await element(using,value); await api("POST","/element/"+id+"/click",{}); }
  await until(()=>evalDom("return Boolean(window.__TAURI_INTERNALS__) && document.readyState === 'complete'"),"native WebView");
  // Real read-only native Path API; assert test config actually took
  // effect before treating startup or fixture operations as evidence.
  const resolved=await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});
  assert.equal(typeof resolved,"string",JSON.stringify(resolved));
  assert.equal(realpathSync(resolved).toLowerCase(),realpathSync(profile).toLowerCase());
  if(saveOnly){
    report.saveOnly=true;report.priorPassedScenarioReplay=false;report.rangeRetentionRegenerationRequiredForSaveSetup=true;report.priorRangeRetentionCreditRepeated=false;
    // Exact failed Save subcheck only. Startup/private fixture and report
    // generation are prerequisites; no Repo picker, Stage, Unstage or Commit.
    const {testNativeDiagnosticsPrivacy}=await import("./e2e-native-diagnostics-privacy.mjs");
    await testNativeDiagnosticsPrivacy({api,dom:evalDom,until,record,exportOnly:true,saveOnly:true});
    assert.equal(git("rev-parse","HEAD"),baseline.head);
    assert.equal(git("write-tree"),baseline.index);
    assert.equal(git("branch","--show-current"),baseline.branch);
    assert.equal(readFileSync(path.join(repo,"e2e-file.txt"),"utf8"),baseline.file);
    report.gitUnchanged=true;
  }else{
  record("GE-APP-001","real fresh-profile WebView starts",{tauri:true,appDataIsolated:true});
  if (!(await evalDom("return Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Open repository')"))) {
    await click("css selector",'[data-work-tab="repositories"]');
  }
  await until(()=>evalDom("return Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Open repository'&&!b.disabled)"),"Open repository button");
  // Start the app's real Open repository action, complete the native Windows
  // Common Item Dialog using its visible UI Automation controls. No mocked IPC.
  const open = click("xpath","//button[normalize-space(.)='Open repository']");
  open.catch(()=>{});
  // Do not block Node's event loop while waiting for the native dialog;
  // the WebDriver click above needs the same loop to dispatch its request.
  const nativeChoice = await promisify(execFile)("powershell.exe",
    ["-NoProfile","-STA","-NonInteractive","-File","scripts/e2e-native-picker-windows.ps1"],
    {encoding:"utf8",timeout:60000}).then(
      ({stdout,stderr}) => ({status:0,stdout,stderr}),
      (error) => ({status:error.code,stdout:error.stdout,stderr:error.stderr ?? error.message})
    );
  const pickerLog=(nativeChoice.stdout??"")+(nativeChoice.stderr??"");
  writeFileSync(path.join(out,"native-picker.log"),pickerLog);
  console.log(pickerLog.trim());
  assert.equal(nativeChoice.status,0,"Native picker failed to confirm exact fixture location");
  await open;
  // If the chooser closes without the exact fixture being open, keep visible
  // UI evidence immediately (including any transient validation notice).
  const afterPicker = await evalDom("return document.body.innerText.slice(0, 2000)");
  writeFileSync(path.join(out,"after-picker-visible.txt"),afterPicker);
  await until(()=>evalDom("return Boolean(document.querySelector('[data-row=\"unstaged:e2e-file.txt\"]'))"),"actual local Changes row",35000);
  assert.equal(git("rev-parse","HEAD"),baseline.head);
  assert.equal(git("branch","--show-current"),baseline.branch);
  record("GE-REP-001","native folder picker opens actual checkout and Changes",{branch:baseline.branch,headUnchanged:true});
  await click("css selector",'[data-row="unstaged:e2e-file.txt"]');
  await click("css selector",'button[aria-label="Stage e2e-file.txt"]');
  await until(()=>git("diff","--cached","--name-only")==="e2e-file.txt","Git index stage");
  assert.equal(git("show",":e2e-file.txt"),"base\nchanged");
  assert.equal(git("rev-parse","HEAD"),baseline.head);
  assert.equal(readFileSync(path.join(repo,"e2e-file.txt"),"utf8"),baseline.file);
  assert.equal(git("branch","--show-current"),baseline.branch);
  record("GE-GIT-001","real GUI Stage changes only index",{exactIndex:true,headUnchanged:true,workingFileUnchanged:true,branchUnchanged:true});
  await until(()=>evalDom("return Boolean(document.querySelector('[data-row=\"staged:e2e-file.txt\"]'))"),"staged row");
  await click("css selector",'[data-row="staged:e2e-file.txt"]');
  await click("css selector",'button[aria-label="Unstage e2e-file.txt"]');
  await until(()=>git("write-tree")===baseline.index,"Git index restored");
  assert.equal(readFileSync(path.join(repo,"e2e-file.txt"),"utf8"),baseline.file);
  assert.equal(git("rev-parse","HEAD"),baseline.head);
  assert.equal(git("branch","--show-current"),baseline.branch);
  record("GE-GIT-001","real GUI Unstage preserves working file and HEAD",{indexRestored:true,workingFileUnchanged:true,headUnchanged:true,branchUnchanged:true});
  const shot=await api("GET","/screenshot");
  if(typeof shot==="string") writeFileSync(path.join(out,"native-changes.png"),Buffer.from(shot,"base64"));
  if (desktopGitScenario === "desktop-preferences") {
    const { testNativeAppPreferencesWinMac } = await import("./e2e-native-app-preferences-winmac.mjs");
    await testNativeAppPreferencesWinMac({ api, dom: evalDom, until, git, repo, out, record });
  } else {
  await testNativeCommit({ api, dom: evalDom, until, git, baseline, repo, out, record });
  if (["desktop-diagnostics","desktop-diagnostics-export"].includes(desktopGitScenario)) {
    const {testNativeDiagnosticsPrivacy}=await import("./e2e-native-diagnostics-privacy.mjs");
    await testNativeDiagnosticsPrivacy({api,dom:evalDom,until,record,exportOnly:desktopGitScenario==="desktop-diagnostics-export"});
  } else if (desktopGitScenario === "desktop-sync-failure") {
    const {testNativeSyncFailure}=await import("./e2e-native-sync-failure.mjs");
    await testNativeSyncFailure({api,dom:evalDom,until,repo,out,record,desktopPrimary:true});
  } else if (desktopGitScenario === "desktop-worktree-follow") {
    const {testNativeDesktopFollow}=await import("./e2e-native-desktop-follow.mjs");
    await testNativeDesktopFollow({api,dom:evalDom,until,repo,out,record});
  } else if (desktopGitScenario === "desktop-security-preview") {
    const {testDesktopSecurePreview}=await import("./e2e-native-desktop-security-preview.mjs");
    await testDesktopSecurePreview({api,dom:evalDom,until,repo,out,record});
  } else if (desktopGitScenario === "desktop-picker-clone") {
    await runWindowsPickerClone({api,dom:evalDom,until,repo,out,record});
  } else if (desktopGitScenario) {
    await runDesktopGitSupplemental(desktopGitScenario,{api,dom:evalDom,until,git,repo,out,record});
  } else {
  await testNativeRepoClipboard({ api, dom: evalDom, until, git, repo, out, record });
  await testNativeStash({ api, dom: evalDom, until, git, repo, out, record });
  await testNativeWorktree({ api, dom: evalDom, until, git, repo, out, record });
  await testNativeBranch({ api, dom: evalDom, until, git, repo, out, record });
  await testNativeSync({ api, dom: evalDom, until, repo, out, record });
  }
  } // non-preferences native journey
  } // ordinary full candidate journey
  report.outcome="subchecks-passed";
} catch(e) {
  report.outcome="failed"; report.error=String(e.message);
  console.error(report.error);
  if(session) {
    try { const shot=await call("GET","/session/"+session+"/screenshot"); if(typeof shot==="string") writeFileSync(path.join(out,"native-failure.png"),Buffer.from(shot,"base64")); } catch {}
  }
  process.exitCode=1;
} finally {
  report.completedAt=new Date().toISOString();
  writeFileSync(path.join(out,"native-case-evidence.json"),JSON.stringify(report,null,2)+"\n");
  if(session) await call("DELETE","/session/"+session).catch(()=>{});
}
