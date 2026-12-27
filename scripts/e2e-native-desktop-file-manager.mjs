// Separate actual OS file-manager destination only. No editor/terminal rerun,
// no association changes, no OS navigation by observer, no physical proof.
import assert from "node:assert/strict";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {readFileSync,writeFileSync,realpathSync,lstatSync,readdirSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {fixtureSnapshot,fixtureGit} from "./e2e-native-git-gap-fixtures.mjs";
import {createNativeClick} from "./e2e-native-click.mjs";
import {assertExactIsolatedProfile,decodeScreenshot,normalizeFixturePath} from "./e2e-native-app-preferences-winmac.mjs";
import {verifyDesktopInstrumentation} from "./e2e-native-desktop-frozen-proof.mjs";
import {sourceIdentity} from "./e2e-source-identity.mjs";
import {openWindowsFreshRepo,canonicalLocalWindowsPath} from "./e2e-native-windows-fresh-repo.mjs";
import {prepareExternalRegistration} from "./e2e-native-desktop-external-dispatch.mjs";
const scenario="desktop-repo-file-manager",norm=(v)=>normalizeFixturePath(v);
const hash=p=>createHash("sha256").update(readFileSync(p)).digest("hex");
const write=(out,name,value)=>writeFileSync(path.join(out,name+".json"),JSON.stringify(value,null,2)+"\n");
function exactPath(a,b,platform){
 if(platform==="win32"){const x=canonicalLocalWindowsPath(a);return x!==null&&x===canonicalLocalWindowsPath(b)}
 return typeof a==="string"&&a.startsWith("/")&&a===b;
}
// Before requires complete absence (unknown Explorer/Finder window cannot
// establish absence). After requires one exact active native manager window.
export function exactManagerObservation(v,{phase,platform,repo,appPid,managerExe}){
 if(!v||v.phase!==phase||!Array.isArray(v.matches)||v.noObserverNavigation!==true||v.appPid!==appPid||!Number.isSafeInteger(v.unknown)||v.unknown!==0||!Number.isSafeInteger(v.shellObserved)||v.shellObserved<0||v.matches.length>v.shellObserved)return false;
 if(v.observer!==(platform==="win32"?"ShellWindows.Document.Folder.Self.Path":"FinderAX"))return false;
 if(platform==="darwin"&&(v.existingGrant!==true||v.accessRequested!==false))return false;
 if(phase==="before")return v.matches.length===0&&v.foregroundPid===appPid;
 if(phase!=="after"||v.matches.length!==1)return false;
 const m=v.matches[0];if(!m||!exactPath(m.path,repo,platform)||!Number.isSafeInteger(m.ownerPid)||m.ownerPid<=0||m.ownerPid===appPid||m.ownerPid!==v.foregroundPid||m.foreground!==true||m.visible!==true||!exactPath(m.ownerExe,managerExe,platform))return false;
 if(platform==="win32")return m.minimized===false&&["CabinetWClass","ExploreWClass"].includes(m.className)&&exactPath(m.shellExe,managerExe,platform)&&typeof m.hwnd==="string"&&/^[1-9][0-9]*$/.test(m.hwnd)&&m.hwnd===v.foregroundHwnd;
 if(!Array.isArray(m.windowIDs)||m.windowIDs.length!==1||!Number.isSafeInteger(m.windowIDs[0])||m.windowIDs[0]<=0||typeof m.documentURL!=="string")return false;
 try{const u=new URL(m.documentURL);return u.protocol==="file:"&&path.posix.normalize(fileURLToPath(u,{windows:false})).replace(/\/+$/,"")===repo}catch{return false}
}
function scope(){
 const e=process.env,win=process.platform==="win32";
 assert.ok(win||process.platform==="darwin");assert.equal(e.GITHUB_ACTIONS,"true");assert.equal(e.RUNNER_ENVIRONMENT,"github-hosted");assert.equal(e.RUNNER_OS,win?"Windows":"macOS");
 assert.equal(e.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch");assert.equal(e.GE_FROZEN_DESKTOP_SCENARIO,scenario);assert.equal(e.GE_FROZEN_DESKTOP_RUNTIME,"1");
 assert.equal(e.GIT_ALLOW_PROTOCOL,"file");assert.equal(e.GIT_CONFIG_NOSYSTEM,"1");
 for(const k of ["GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","GH_ENTERPRISE_TOKEN","GITHUB_ENTERPRISE_TOKEN","GITLAB_ACCESS_TOKEN","GLAB_ACCESS_TOKEN","GH_HOST","GL_HOST","GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","GIT_CONFIG","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS","GIT_CONFIG_SYSTEM"])assert.ok(!e[k],k);
 const root=realpathSync(e.GE_NATIVE_DIR),repo=path.join(root,"home","FixtureCheckout"),profile=path.join(root,"profile"),out=e.GE_E2E_OUTPUT_DIR;
 assert.equal(norm(path.dirname(root)),norm(realpathSync(e.RUNNER_TEMP)));assert.match(path.basename(root),win?/^ge-native-e2e-[a-f0-9]{32}$/:/^ge-native-mac\.[a-zA-Z0-9]+$/);
 assert.equal(norm(repo),norm(e.GE_NATIVE_REPO));assert.equal(norm(profile),norm(e.GE_NATIVE_PROFILE));
 for(const d of [root,repo,profile,path.join(root,"gh-config"),path.join(root,"glab-config"),out]){const s=lstatSync(d);assert.ok(s.isDirectory()&&!s.isSymbolicLink());assert.equal(norm(realpathSync(d)),norm(d))}
 assert.equal(norm(e.GH_CONFIG_DIR),norm(path.join(root,"gh-config")));assert.equal(norm(e.GLAB_CONFIG_DIR),norm(path.join(root,"glab-config")));
 assert.ok(!existsSync(path.join(e.GH_CONFIG_DIR,"hosts.yml")));assert.equal(norm(e.GIT_CONFIG_GLOBAL),norm(win?path.join(root,"gitconfig"):"/dev/null"));assert.equal(fixtureGit(repo,"remote"),"");
 assert.equal(e.HTTP_PROXY,"http://127.0.0.1:1");assert.equal(e.HTTPS_PROXY,e.HTTP_PROXY);assert.equal(e.ALL_PROXY,e.HTTP_PROXY);assert.equal(e.NO_PROXY,"127.0.0.1,localhost");
 return {root,repo,profile,out,win,helper:path.join(root,"file-manager-observer")};
}
function observe(f,phase){
 const e={...process.env,GE_FILE_MANAGER_PHASE:phase};
 const cmd=f.win?path.win32.join(process.env.WINDIR,"System32","WindowsPowerShell","v1.0","powershell.exe"):f.helper;
 const args=f.win?["-NoProfile","-STA","-NonInteractive","-File","scripts/e2e-native-file-manager-windows.ps1"]:[];
 const r=spawnSync(cmd,args,{env:e,encoding:"utf8",timeout:15000,windowsHide:true});
 let value=null;try{value=JSON.parse(r.stdout)}catch{}
 const proof={phase,observerExit:r.status,signal:r.signal,errorCode:r.error?.code??null,observerError:r.status===0?null:String(r.stderr??"").slice(0,1000),value};
 write(f.out,"file-manager-"+phase+"-observation",proof);
 return r.status===0?value:null;
}
function readSeed(f){
 const x=JSON.parse(readFileSync(path.join(f.root,"file-manager-seed.json"),"utf8"));assert.equal(x.registration.seededRegistrationOnly,!f.win);
 if(!f.win){const st=lstatSync(f.helper);assert.ok(st.isFile()&&!st.isSymbolicLink());assert.equal(hash(f.helper),x.helperSha256)}
 return x;
}
function seed(){
 const f=scope();assert.deepEqual(readdirSync(f.profile),[]);
 const registration=prepareExternalRegistration({profile:f.profile,repo:f.repo});const before=fixtureSnapshot(f.repo,"e2e-file.txt");
 let helperSha256=null;
 if(!f.win){
  const p=spawnSync("/usr/bin/xcrun",["swiftc","scripts/e2e-native-file-manager-macos.swift","-o",f.helper],{encoding:"utf8",timeout:120000});assert.equal(p.status,0,"Native read-only Finder observer compile failed");
  helperSha256=hash(f.helper);const proof=observe(f,"capability");assert.ok(proof?.existingGrant===true&&proof.accessRequested===false,"Finder exact AX capability unavailable; no permission or input requested");
 }
 writeFileSync(path.join(f.root,"file-manager-seed.json"),JSON.stringify({registration,before,helperSha256}),{flag:"wx"});
}
async function run(){
 const f=scope(),i=sourceIdentity(),platform=f.win?"windows":"macos",os=f.win?"win32":"darwin";
 const r=JSON.parse(readFileSync(path.join(f.out,f.win?"runtime-identity.json":"runtime-identity-seeded.json"),"utf8"));const prov=JSON.parse(readFileSync(path.join(f.out,"frozen-desktop-provenance.json"),"utf8"));
 verifyDesktopInstrumentation(f.out,JSON.parse(readFileSync(path.join(f.out,"test-instrumentation.json"),"utf8")));assert.equal(prov.scenario,scenario);assert.equal(r.pid,Number(process.env.GE_NATIVE_PID));assert.equal(r.sha256,prov.historicalBuild.binarySha256);assert.equal(r.listener,"127.0.0.1:4444");
 if(f.win){assert.equal(norm(r.path),norm(process.env.GE_NATIVE_BIN));assert.equal(norm(r.profile),norm(f.profile))}
 else {const id=readFileSync(path.join(f.out,"test-webview-id.txt"),"utf8").trim();assert.match(id,/^[0-9a-f]{32}$/);assert.equal(id,process.env.GE_NATIVE_WEBVIEW_ID);const log=readFileSync(path.join(f.out,"app-seeded.log"),"utf8").split(/\r?\n/);assert.ok(log.includes("GE_NATIVE_RUNTIME_PROFILE_APPLIED="+f.profile)&&log.includes("GE_NATIVE_WEBVIEW_ID_APPLIED="+id))}
 const seed=readSeed(f);const guard=()=>{scope();assert.deepEqual(readSeed(f),seed);assert.deepEqual(fixtureSnapshot(f.repo,"e2e-file.txt"),seed.before)};
 const report={schemaVersion:1,platform,scenario,layer:"native",scope:"actual native default OS folder destination only; no real IDE/terminal repeat, no physical or signed claim",sourceSha:i.sourceSha,sourceTree:i.sourceTree,sourceIdentity:i,githubRunId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,runtime:r,checks:[]};
 let session;
 const call=async(method,endpoint,body)=>{const r=await fetch("http://127.0.0.1:4444"+endpoint,{method,headers:{"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,JSON.stringify(j.value));return j.value};
 const api=(m,e,b)=>call(m,"/session/"+session+e,b);
 const until=async(fn,label,timeout=35000)=>{const deadline=Date.now()+timeout;let last;while(Date.now()<deadline){try{const v=await fn();if(v)return v}catch(e){last=e}await delay(150)}throw Error("Timed out "+label+(last?": "+last.message:""))};
 try{
  await until(async()=>(await call("GET","/status"))?.ready,"actual embedded driver",120000);
  const init=await call("POST","/session",{capabilities:{alwaysMatch:{browserName:"tauri","wdio:tauriServiceOptions":{windowLabel:"main"}}}});assert.ok(init.sessionId);session=init.sessionId;
  const dom=(script,args=[])=>api("POST","/execute/sync",{script,args});await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),"actual native WebView",120000);
  const resolved=await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});assertExactIsolatedProfile(f.root,f.profile,resolved);
  const click=createNativeClick({api,dom,until,guard,label:"desktop actual file manager"});const css=s=>click("css selector",s);
  const repos=async()=>{await css('[data-work-tab="repositories"]');await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'"),"actual Repositories")};
  await repos();if(f.win){const pre=await openWindowsFreshRepo({api,dom,until,click,repo:f.repo,out:f.out,profile:f.profile,guard});assert.equal(pre.registrationMode,seed.registration.registrationMode);await repos()}
  const rows=await until(async()=>{const rows=await dom("return [...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)");return rows.length===1&&norm(rows[0])===norm(f.repo)&&rows},"exact unique fixture repo row");
  const managerExe=f.win?path.win32.join(process.env.WINDIR,"explorer.exe"):"/System/Library/CoreServices/Finder.app/Contents/MacOS/Finder";
  const expected={phase:"before",platform:os,repo:f.repo,appPid:r.pid,managerExe};
  const before=observe(f,"before");assert.ok(exactManagerObservation(before,expected),"Exact native manager destination absence/foreground capability unavailable; no menu action");
  const action="[data-repo-path="+JSON.stringify(rows[0])+"] button[aria-label=\"Actions for FixtureCheckout\"]";
  await css(action);const menu="//*[@role='menuitem' and normalize-space(.)='Show in Explorer']";
  assert.equal(await dom("return [...document.querySelectorAll('[role=menuitem]')].filter(n=>n.textContent.trim()==='Show in Explorer'&&n.getClientRects().length>0).length"),1);
  writeFileSync(path.join(f.out,"file-manager-menu-before.png"),decodeScreenshot(await api("GET","/screenshot")));
  const again=observe(f,"before");assert.ok(exactManagerObservation(again,expected),"Manager changed before actual click");
  guard();await click("xpath",menu);
  // One actual user action. Only read-only OS observation follows; no retry,
  // no fallback app/window title or alternate shell command.
  let after=null;for(let n=0;n<12;n++){const v=observe(f,"after");if(exactManagerObservation(v,{...expected,phase:"after"})){after=v;break}await delay(300)}
  assert.ok(after,"Exact independent OS manager destination unverified; no alternate navigation");
  const a=lstatSync(after.matches[0].path,{bigint:true}),b=lstatSync(f.repo,{bigint:true});assert.ok(a.isDirectory()&&b.isDirectory()&&!a.isSymbolicLink()&&!b.isSymbolicLink()&&a.ino>0n&&a.ino===b.ino&&a.dev===b.dev);assert.equal(norm(realpathSync.native(after.matches[0].path)),norm(realpathSync.native(f.repo)));
  guard();const afterGit=fixtureSnapshot(f.repo,"e2e-file.txt");assert.deepEqual(afterGit,seed.before);
  report.checks.push({id:"GE-REP-006",name:"actual repository menu opens unique foreground native OS file manager at exact private checkout",result:"passed",details:{before,preClick:again,after,gitUnchanged:true,destinationInode:a.ino.toString(),destinationDevice:a.dev.toString(),sameNativeDirectory:true,managerMayReuseExistingProcess:true,noManagerParentPidClaim:true,nativeScreenshotNotClaimed:true,registration:seed.registration}});
  write(f.out,"file-manager-guard-report",{beforeGit:seed.before,afterGit,registration:seed.registration,before,after});report.outcome="subchecks-passed";
 }catch(e){report.outcome="failed";report.error=String(e.message);console.error(e);process.exitCode=1}
 finally{if(session)await call("DELETE","/session/"+session).catch(()=>{});write(f.out,"file-manager-evidence",report)}
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){assert.ok(["seed","run"].includes(process.argv[2]));if(process.argv[2]==="seed")seed();else await run()}
