// Native smoke subchecks read/act against the real application GUI and compare
// exact local Git metadata. No production package or physical-device verdict.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { testNativeCommit } from "./e2e-native-commit.mjs";
import { testNativeRepoClipboard } from "./e2e-native-repo-clipboard.mjs";
import { testNativeStash } from "./e2e-native-stash.mjs";
import { runNativeSupplemental, validateNativeScenario, assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";
import { testNativeWorktree } from "./e2e-native-worktree.mjs";
import { testNativeBranch } from "./e2e-native-branch.mjs";
import { testNativeSync } from "./e2e-native-sync.mjs";
import { sourceIdentity } from "./e2e-source-identity.mjs";
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.env.RUNNER_OS, "Linux");
const dir = process.env.GE_NATIVE_DIR, repo = process.env.GE_NATIVE_REPO, out = process.env.GE_E2E_OUTPUT_DIR;
assert.ok(dir && repo === path.join(dir, "home", "FixtureCheckout") && out && process.env.DISPLAY);
const scenario = process.env.GE_NATIVE_SCENARIO || "core";
if (scenario !== "core") { if(scenario!=="repo-edge-native")validateNativeScenario(scenario); assertSupplementalIsolation(); }
const report = {
  schemaVersion: 1, platform: "linux", layer: "native",
  scope: "real Linux WebView/native dialog and Git fixture; partial subchecks, not installed package or physical proof",
  ...(scenario === "core" ? {} : { scenario, scope: "actual isolated Linux native supplemental partial subchecks; synthetic fixtures, no native pass until execution and independent audit" }),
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
const baseline = { head: git("rev-parse","HEAD"), index: git("write-tree"), branch: git("branch","--show-current"), file: readFileSync(path.join(repo,"e2e-file.txt"),"utf8") };
// The exact window-close journey requires a dirty fixture and stable Git,
// not another Stage/Unstage. Preserve its independent initial status.
const repoHandoffInitial=["app-window-handoff","int003-terminal","int003-research","int003-automation"].includes(scenario)?{...baseline,status:git("--no-optional-locks","status","--porcelain")}:null;
function assertRepoHandoffGitUnchanged(){
  assert.ok(repoHandoffInitial);
  assert.equal(git("rev-parse","HEAD"),repoHandoffInitial.head);
  assert.equal(git("write-tree"),repoHandoffInitial.index);
  assert.equal(git("branch","--show-current"),repoHandoffInitial.branch);
  assert.equal(git("--no-optional-locks","status","--porcelain"),repoHandoffInitial.status);
  assert.equal(readFileSync(path.join(repo,"e2e-file.txt"),"utf8"),repoHandoffInitial.file);
}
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
function xdotool(...args) {
  const r = spawnSync("xdotool", args, { encoding:"utf8", timeout:10000 });
  assert.equal(r.status,0,r.stderr); return r.stdout.trim();
}
let session;
const record = (id,name,details) => report.checks.push({ id,name,details,result:"passed" });
try {
  await until(async()=> (await call("GET","/status"))?.ready, "tauri-driver",30000);
  const init = await call("POST","/session",{capabilities:{alwaysMatch:{"tauri:options":{application:path.join(dir,"launch")}}}});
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
  if(scenario!=="repo-edge-native")record("GE-APP-001","real fresh-profile WebView starts",{tauri:true});
  if (!(await evalDom("return Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Open repository')"))) {
    await click("css selector",'[data-work-tab="repositories"]');
  }
  await until(()=>evalDom("return Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Open repository'&&!b.disabled)"),"Open repository button");
  // Start the actual app click then complete the native GTK folder picker on
  // the same disposable display. No test-only app IPC or mocked file picker.
  const open = click("xpath","//button[normalize-space(.)='Open repository']");
  // Keep a handler attached during the native dialog; still propagate at await.
  open.catch(()=>{});
  const picker = await until(async()=>{
    // Xvfb may have no EWMH window manager (_NET_ACTIVE_WINDOW is not
    // guaranteed). Search only the exact visible picker title and require
    // one matching window before focusing it.
    const matches=xdotool("search","--onlyvisible","--name","^Open repository$").split(/\s+/).filter(Boolean);
    return matches.length===1 ? matches[0] : null;
  },"native Open repository dialog");
  xdotool("windowfocus","--sync",picker);
  const nativeChoice=spawnSync("/usr/bin/python3", ["scripts/e2e-native-picker-linux.py"], {encoding:"utf8",timeout:60000});
  const pickerLog=(nativeChoice.stdout??"")+(nativeChoice.stderr??"");
  writeFileSync(path.join(out,"native-picker.log"),pickerLog);
  console.log(pickerLog.trim());
  assert.equal(nativeChoice.status,0,"Native picker failed to confirm exact fixture location");
  await open;
  // If the chooser closes without the exact fixture being open, keep visible
  // UI evidence immediately (including any transient validation notice).
  const afterPicker = await evalDom("return document.body.innerText.slice(0, 2000)");
  writeFileSync(path.join(out,"after-picker-visible.txt"),afterPicker);
  if(scenario==="repo-edge-native"){
    const {runEdgeUI}=await import("./e2e-native-owned-edge-host.mjs");
    await runEdgeUI({api,dom:evalDom,until,click,repo,out,record});
    report.networkIsolation=assertSupplementalIsolation();
  } else {
  await until(()=>evalDom("return Boolean(document.querySelector('[data-row=\"unstaged:e2e-file.txt\"]'))"),"actual local Changes row",35000);
  assert.equal(git("rev-parse","HEAD"),baseline.head);
  assert.equal(git("branch","--show-current"),baseline.branch);
  record("GE-REP-001","native folder picker opens actual checkout and Changes",{branch:baseline.branch,headUnchanged:true});
  await click("css selector",'[data-row="unstaged:e2e-file.txt"]');
  if (["app-window-handoff","int003-terminal","int003-research","int003-automation"].includes(scenario)) {
    assertRepoHandoffGitUnchanged();
    report[scenario==="app-window-handoff"?"repoHandoffSetup":"int003GapSetup"]={exactInitialGit:true,stageUnstageRepeated:false};
  } else {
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
  }
  const shot=await api("GET","/screenshot");
  if(typeof shot==="string") writeFileSync(path.join(out,"native-changes.png"),Buffer.from(shot,"base64"));
  if (scenario !== "core") {
    report.networkIsolation = await runNativeSupplemental(scenario, { api, dom: evalDom, call, getSession:()=>session, setSession:id=>{session=id}, until, git, baseline, repo, out, record });
    if(["app-window-handoff","int003-terminal","int003-research","int003-automation"].includes(scenario)){
      assertRepoHandoffGitUnchanged();
      report[scenario==="app-window-handoff"?"repoHandoffSetup":"int003GapSetup"].exactFinalGit=true;
    }
  } else {
  await testNativeCommit({ api, dom: evalDom, until, git, baseline, repo, out, record });
  await testNativeRepoClipboard({ api, dom: evalDom, until, git, repo, out, record });
  await testNativeStash({ api, dom: evalDom, until, git, repo, out, record });
  await testNativeWorktree({ api, dom: evalDom, until, git, repo, out, record });
  await testNativeBranch({ api, dom: evalDom, until, git, repo, out, record });
  await testNativeSync({ api, dom: evalDom, until, repo, out, record });
  }
  }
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
