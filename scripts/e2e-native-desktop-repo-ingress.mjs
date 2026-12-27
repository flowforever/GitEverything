// Separate actual Windows native ingress/restart/scan scenario. No product
// source change, no stage/commit rerun, no seeded recentRepos, no formal credit.
import assert from "node:assert/strict";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {execFile,spawnSync} from "node:child_process";
import {promisify} from "node:util";
import {readFileSync,writeFileSync,realpathSync,existsSync,lstatSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
import {createNativeClick} from "./e2e-native-click.mjs";
import {seedAutoScan} from "./e2e-native-auto-scan.mjs";
import {fixtureSnapshot} from "./e2e-native-git-gap-fixtures.mjs";
import {assertPickerCloneIsolation} from "./e2e-native-windows-picker-clone.mjs";
import {verifyDesktopInstrumentation} from "./e2e-native-desktop-frozen-proof.mjs";
import {sourceIdentity} from "./e2e-source-identity.mjs";
import {decodeScreenshot,assertExactIsolatedProfile} from "./e2e-native-app-preferences-winmac.mjs";

export const norm=(p)=>p.replaceAll("\\","/").toLowerCase().replace(/\/+$/,"");
export function exactPathSet(actual,expected) {
  if (!Array.isArray(actual)||actual.some(x=>typeof x!=="string" || !/^[A-Za-z]:[\\/]/.test(x))) return false;
  const a=actual.map(norm),e=expected.map(norm);
  return new Set(a).size===a.length && new Set(e).size===e.length &&
    JSON.stringify(a.sort())===JSON.stringify(e.sort());
}
export function assertIngressRuntime(env=process.env,platform=process.platform) {
  assert.equal(platform,"win32"); assert.equal(env.GITHUB_ACTIONS,"true");
  assert.equal(env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.equal(env.RUNNER_OS,"Windows");
  assert.equal(env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");
  assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.equal(env.GE_FROZEN_DESKTOP_RUNTIME,"1");
  assert.equal(env.GE_FROZEN_DESKTOP_SCENARIO,"desktop-repo-ingress");
  assert.ok(!env.GE_NATIVE_PICKER_GAP_MODE && !env.GE_NATIVE_SCAN_PICKER_MODE);
  const root=assertPickerCloneIsolation(env);
  assert.equal(norm(path.dirname(root)),norm(realpathSync(env.RUNNER_TEMP)));
  assert.match(path.basename(root),/^ge-native-e2e-[a-f0-9]{32}$/);
  assert.equal(norm(env.GE_NATIVE_REPO),norm(path.join(root,"home","FixtureCheckout")));
  assert.equal(norm(env.GE_NATIVE_PROFILE),norm(path.join(root,"profile")));
  assert.equal(norm(realpathSync(env.GE_NATIVE_BIN)),norm(path.join(root,"gitdesktop.exe")));
  assert.ok(!lstatSync(env.GE_NATIVE_BIN).isSymbolicLink());
  assert.match(env.GE_NATIVE_PID,/^[1-9][0-9]*$/);
  return root;
}
function bodyText(s) {return String(s??"");}
export function exactRepoAndRow(s,repo) {
  const tab=JSON.stringify(["repository",norm(repo)]);
  return s?.selected?.length===1 && s.selected[0]===tab && s.repoTabs===1 &&
    s?.rows?.length===1 && s.rows[0]==="unstaged:e2e-file.txt";
}
export function verifyCloseProof(close,previous){
  assert.equal(close.pid,previous.pid);assert.ok(Number.isSafeInteger(close.hwnd)&&close.hwnd>0);
  assert.equal(close.operation,"native CloseMainWindow (WM_CLOSE)");
  assert.equal(close.graceful,true);assert.equal(close.exitCode,0);
  assert.equal(close.remainingProcessCount,0);assert.equal(close.remainingListenerCount,0);
}
export function validateRestartBoundary(previous,current) {
  assert.equal(previous.schemaVersion,1); assert.equal(previous.phase,"before");
  assert.equal(previous.outcome,"subchecks-passed");
  assert.equal(previous.sourceSha,current.sourceSha);assert.equal(previous.sourceTree,current.sourceTree);
  assert.equal(previous.githubRunId,current.githubRunId);
  assert.equal(previous.attempt,current.attempt);
  assert.equal(previous.profile,current.profile);
  assert.equal(previous.binarySha256,current.binarySha256);
  assert.notEqual(previous.pid,current.pid);
  assert.equal(previous.checks.filter(x=>x.name==="fresh actual native picker registers exact checkout").length,1);
  assert.equal(previous.checks.filter(x=>x.name==="actual close-to-tray off persisted before native close").length,1);
  assert.deepEqual(previous.git,current.git);
}
const fetchWD=async(method,endpoint,body)=>{
  const r=await fetch("http://127.0.0.1:4444"+endpoint,{method,headers:{"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});
  if(r.status===204)return null;
  const j=await r.json();assert.ok(r.ok&&!j.value?.error,JSON.stringify(j.value));return j.value;
};
async function until(fn,label,ms=35000){
  const deadline=Date.now()+ms;let last;
  while(Date.now()<deadline){try{const v=await fn();if(v)return v}catch(e){last=e} await delay(150)}
  throw Error("Timed out "+label+(last?": "+last.message:""));
}
const screenshot=async(api,out,name)=>writeFileSync(path.join(out,name+".png"),decodeScreenshot(await api("GET","/screenshot")));
async function picker({click,out,mode,scan=false}){
  const opening=click("xpath", scan?"//button[normalize-space(.)='Auto Scan']":"//button[normalize-space(.)='Open repository']");
  opening.catch(()=>{});
  const r=await promisify(execFile)("powershell.exe",["-NoProfile","-STA","-NonInteractive","-File","scripts/e2e-native-picker-windows.ps1"],{
    encoding:"utf8",timeout:60000,env:{...process.env,...(scan?{GE_NATIVE_SCAN_PICKER_MODE:mode}:{})}
  }).then(x=>({status:0,...x}),e=>({status:e.code,stdout:e.stdout,stderr:e.stderr??e.message}));
  const log=bodyText(r.stdout)+bodyText(r.stderr);
  writeFileSync(path.join(out,scan?"ingress-scan-"+mode+".log":"ingress-picker.log"),log);
  assert.equal(r.status,0,"Verified exact native picker failed");
  assert.match(log,/Verified native dialog HWND \d+ PID \d+/);
  if(scan&&mode==="cancel")assert.match(log,/Windows native folder picker cancelled exact fixture dialog/);
  else {
    assert.match(log,/Verified native Folder edit ID=1152 HWND=/);
    assert.match(log,/Windows native folder picker accepted exact fixture path/);
    if(scan)assert.match(log,/Auto Scan exact native dialog title Choose a folder to scan for Git repositories; selected fixture /);
  }
  await opening;
}
async function scan({api,dom,until,repo,out,record,root,paths,baseGuard}){
  const f=seedAutoScan(path.join(root,"home"),repo);
  const guard=()=>{baseGuard();f.guard()};
  const click=createNativeClick({api,dom,until,guard,label:"Windows Auto Scan"});
  const text=s=>click("xpath","//button[normalize-space(.)="+JSON.stringify(s)+"]");
  const css=s=>click("css selector",s);
  const tabs=()=>dom("return [...document.querySelectorAll('[data-work-tab][role=tab]')].map(n=>n.dataset.workTab)");
  await css('[data-work-tab="repositories"]');
  await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'"),"Repositories active");
  const initialTabs=await tabs();
  assert.ok(exactPathSet(paths(),[repo]));
  await picker({click,out,mode:"cancel",scan:true});
  assert.ok(exactPathSet(paths(),[repo]));assert.deepEqual(await tabs(),initialTabs);guard();
  await picker({click,out,mode:"select",scan:true});
  const dialog='[data-slot="dialog-content"][data-open]';
  await until(()=>dom("const d=document.querySelector(arguments[0]);return d?.innerText.includes('Auto Scan results')&&d.innerText.includes('Available to add: 2')",[dialog]),"two main repo results");
  const cb=name=>dialog+" [role=checkbox][aria-label="+JSON.stringify(name)+"]";
  const first="FixtureScanAlpha · FixtureScanAlpha",nested="FixtureScanNested · FixtureScanAlpha/FixtureScanNested";
  await until(()=>dom("return document.querySelectorAll(arguments[0]).length===1&&document.querySelectorAll(arguments[1]).length===1",[cb(first),cb(nested)]),"exact two scan controls");
  assert.ok(exactPathSet(paths(),[repo]));
  await screenshot(api,out,"ingress-scan-preview");
  await css(cb(nested));await text("Add selected (1)");
  await until(()=>exactPathSet(paths(),[repo,f.nested]),"persist exact nested selection only");
  assert.deepEqual(await tabs(),initialTabs);guard();
  await screenshot(api,out,"ingress-scan-selected");
  record("GE-REP-002","actual Windows Auto Scan cancels then selects exact parent and adds only selected nested main",{nested:f.nested,notAdded:f.first,linkedExcluded:true,bareExcluded:true,noNewTabs:true,gitUnchanged:true});
  await text("Add all (1)");
  await until(()=>exactPathSet(paths(),[repo,f.nested,f.first]),"remaining exact main registration");
  assert.deepEqual(await tabs(),initialTabs);guard();
  await text("Done");
  await picker({click,out,mode:"rescan",scan:true});
  await until(()=>dom("const d=document.querySelector(arguments[0]);return d?.innerText.includes('No new repositories to add.')",[dialog]),"actual duplicate rescan no new repository");
  assert.ok(exactPathSet(paths(),[repo,f.first,f.nested]));assert.deepEqual(await tabs(),initialTabs);guard();
  await screenshot(api,out,"ingress-scan-no-duplicates");
  record("GE-REP-002","actual Windows Auto Scan remaining batch and duplicate rescan preserve linked/bare/nonGit and original tabs",{paths:[f.first,f.nested],noDuplicates:true,noGitWrites:true,noNewTabs:true});
}
async function run(phase){
  assert.ok(["before","after"].includes(phase));
  const root=assertIngressRuntime(),repo=process.env.GE_NATIVE_REPO,profile=process.env.GE_NATIVE_PROFILE,out=process.env.GE_E2E_OUTPUT_DIR;
  const identity=sourceIdentity();
  const instrumentation=JSON.parse(readFileSync(path.join(out,"test-instrumentation.json"),"utf8"));
  const hist=verifyDesktopInstrumentation(out,instrumentation);
  const provenance=JSON.parse(readFileSync(path.join(out,"frozen-desktop-provenance.json"),"utf8"));
  const runtime=JSON.parse(readFileSync(path.join(out,"runtime-identity-"+phase+".json"),"utf8"));
  assert.equal(runtime.pid,Number(process.env.GE_NATIVE_PID));
  assert.equal(norm(runtime.path),norm(process.env.GE_NATIVE_BIN));
  assert.equal(norm(runtime.profile),norm(profile));
  assert.equal(runtime.listener,"127.0.0.1:4444");
  assert.equal(runtime.sha256,provenance.historicalBuild.binarySha256);
  const initial=fixtureSnapshot(repo,"e2e-file.txt");
  assert.equal(initial.branch,"main");assert.equal(initial.status," M e2e-file.txt");assert.equal(initial.bytes,"base\nchanged\n");
  const guard=()=>{assertIngressRuntime();assert.deepEqual(fixtureSnapshot(repo,"e2e-file.txt"),initial)};
  const report={schemaVersion:1,platform:"windows",phase,layer:"native",scope:"historical instrumented Windows GUI, candidate-only, no signed or physical claim",sourceSha:identity.sourceSha,sourceTree:identity.sourceTree,githubRunId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,profile,pid:runtime.pid,binarySha256:runtime.sha256,git:initial,historicalBuildSource:hist,checks:[]};
  const record=(id,name,details)=>report.checks.push({id,name,details,result:"passed"});
  let session;
  try{
    await until(async()=>(await fetchWD("GET","/status"))?.ready,"actual embedded driver");
    const init=await fetchWD("POST","/session",{capabilities:{alwaysMatch:{browserName:"tauri","wdio:tauriServiceOptions":{windowLabel:"main"}}}});
    assert.ok(init.sessionId);session=init.sessionId;
    const api=(m,e,b)=>fetchWD(m,"/session/"+session+e,b);
    const dom=(script,args=[])=>api("POST","/execute/sync",{script,args});
    await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),"actual WebView2 ready");
    const actual=await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});
    assertExactIsolatedProfile(root,profile,actual);
    const disk=()=>JSON.parse(readFileSync(path.join(profile,"settings.json"),"utf8")).settings;
    const paths=()=>disk().recentRepos.map(x=>x.path);
    const click=createNativeClick({api,dom,until,guard,label:"desktop repository ingress"});
    const css=s=>click("css selector",s);
    const selected=()=>dom("return [...document.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.workTab)");
    const state=()=>dom("return {selected:[...document.querySelectorAll('[data-work-tab][aria-selected=true]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.workTab),repoTabs:[...document.querySelectorAll('[data-work-tab][role=tab]')].filter(n=>n.dataset.workTab===arguments[0]&&n.getClientRects().length>0).length,rows:[...document.querySelectorAll('[data-row]')].filter(n=>n.getClientRects().length>0&&n.getAttribute('data-row').startsWith('unstaged:')).map(n=>n.getAttribute('data-row'))}",[JSON.stringify(["repository",norm(repo)])]);
    await css('[data-work-tab="repositories"]');
    await until(()=>dom("return Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Open repository'&&!b.disabled)"),"Welcome/Repositories visible");
    if(phase==="before"){
      assert.equal(await dom("return document.querySelectorAll('[data-repo-path]').length"),0);
      await screenshot(api,out,"ingress-fresh");
      await picker({click,out,mode:"valid"});
      await until(async()=>exactRepoAndRow(await state(),repo),"actual exact checkout opened");
      await until(()=>exactPathSet(paths(),[repo]),"actual registration persisted");
      guard();await screenshot(api,out,"ingress-before");
      record("GE-APP-001","fresh actual native picker registers exact checkout",{emptyRepoList:true,exactPath:repo,selected:true,gitUnchanged:true});
      await css('[data-work-tab="repositories"]');
      await css('button[aria-label="More repository actions"]');
      await click("xpath","//*[@role='menuitem' and normalize-space(.)='Settings']");
      await until(async()=>JSON.stringify(await selected())===JSON.stringify(["settings"]),"Settings entered");
      await css('nav[aria-label="Settings sections"] button[data-rail-item="general"]');
      assert.equal(disk().closeToTray,true);
      await click("xpath","//label[normalize-space(.)='Keep running in the tray when the window is closed']");
      await click("xpath","//button[normalize-space(.)='Save changes']");
      await until(()=>disk().closeToTray===false,"actual preference persisted");
      await until(()=>dom("return ![...document.querySelectorAll('button')].some(n=>n.textContent.trim()==='Save changes'&&n.getClientRects().length>0)"),"save footer retired");
      guard();await screenshot(api,out,"ingress-pre-close");
      record("GE-APP-001","actual close-to-tray off persisted before native close",{closeToTray:false,registrationExact:true});
    }else{
      const previous=JSON.parse(readFileSync(path.join(out,"ingress-before.json"),"utf8"));
      validateRestartBoundary(previous,report);
      const close=JSON.parse(readFileSync(path.join(out,"ingress-native-close.json"),"utf8"));
      verifyCloseProof(close,previous);
      assert.equal(disk().closeToTray,false);assert.ok(exactPathSet(paths(),[repo]));
      const row=await until(async()=>{const r=await dom("return [...document.querySelectorAll('[data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)");return exactPathSet(r,[repo])&&r},"durable repository row");
      assert.ok(exactPathSet(row,[repo]));
      await css("[data-repo-path="+JSON.stringify(row[0])+"] [role=option]");
      await until(async()=>exactRepoAndRow(await state(),repo),"actual reopened exact durable checkout");
      guard();await screenshot(api,out,"ingress-restarted");
      record("GE-APP-001","actual native normal close and new process reopen same profile and exact durable checkout",{previousPid:previous.pid,newPid:runtime.pid,closeProof:close,registeredPath:repo,gitUnchanged:true,uniqueProcess:true});
      await scan({api,dom,until,repo,out,record,root,paths,baseGuard:guard});
    }
    guard();report.outcome="subchecks-passed";
  }catch(e){report.outcome="failed";report.error=String(e.message);process.exitCode=1;console.error(e);if(session){try{await screenshot((m,e,b)=>fetchWD(m,"/session/"+session+e,b),out,"ingress-"+phase+"-failure")}catch{}}}
  finally{if(session)await fetchWD("DELETE","/session/"+session).catch(()=>{});writeFileSync(path.join(out,"ingress-"+phase+".json"),JSON.stringify(report,null,2)+"\n")}
}
if (process.argv[1] && path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))) await run(process.argv[2]);
