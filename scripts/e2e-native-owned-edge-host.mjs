import assert from "node:assert/strict";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readFileSync,writeFileSync,lstatSync,realpathSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {setTimeout as delay} from "node:timers/promises";
import {fixtureGit,fixtureSnapshot} from "./e2e-native-git-gap-fixtures.mjs";
import {EDGE_FILES,runOwnedEdgeJourney} from "./e2e-native-owned-edge-journey.mjs";
import {sendOwnedNativeWheel} from "./e2e-native-owned-edge-transport.mjs";
import {createNativeClick} from "./e2e-native-click.mjs";
import {assertExactIsolatedProfile,decodeScreenshot,normalizeFixturePath} from "./e2e-native-app-preferences-winmac.mjs";
import {verifyDesktopInstrumentation} from "./e2e-native-desktop-frozen-proof.mjs";
import {sourceIdentity} from "./e2e-source-identity.mjs";
import {openWindowsFreshRepo} from "./e2e-native-windows-fresh-repo.mjs";
import {prepareExternalRegistration} from "./e2e-native-desktop-external-dispatch.mjs";
import {assertSupplementalIsolation} from "./e2e-native-supplemental.mjs";
const norm=normalizeFixturePath,hash=p=>createHash("sha256").update(readFileSync(p)).digest("hex");
const write=(p,x)=>writeFileSync(p,JSON.stringify(x,null,2)+"\n",{flag:"wx"});
function scope(){
 const e=process.env,linux=process.platform==="linux",win=process.platform==="win32";
 assert.ok(linux||win||process.platform==="darwin");assert.equal(e.GITHUB_ACTIONS,"true");assert.equal(e.RUNNER_ENVIRONMENT,"github-hosted");assert.equal(e.RUNNER_OS,linux?"Linux":win?"Windows":"macOS");
 if(linux&&e.GE_NATIVE_NETWORK_ISOLATED==="1")assertSupplementalIsolation();else {assert.equal(e.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch")}
 assert.equal(linux?e.GE_NATIVE_SCENARIO:e.GE_FROZEN_DESKTOP_SCENARIO,linux?"repo-edge-native":"desktop-repo-edge-native");
 assert.equal(e.GIT_ALLOW_PROTOCOL,"file");assert.equal(e.GIT_CONFIG_NOSYSTEM,"1");
 for(const name of ["GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","GIT_CONFIG","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS"])assert.ok(!e[name],name);
 if(linux&&e.GE_NATIVE_NETWORK_ISOLATED==="1")assert.equal(e.GIT_CONFIG_SYSTEM,"/dev/null");else assert.ok(!e.GIT_CONFIG_SYSTEM);
 const root=realpathSync(e.GE_NATIVE_DIR),repo=path.join(root,"home","FixtureCheckout"),out=e.GE_E2E_OUTPUT_DIR,profile=path.join(root,"profile"),helper=path.join(root,"owned-edge-macos");
 assert.equal(norm(path.dirname(root)),norm(realpathSync(e.RUNNER_TEMP)));assert.match(path.basename(root),linux?/^ge-native-e2e\.[A-Za-z0-9]+$/:win?/^ge-native-e2e-[a-f0-9]{32}$/:/^ge-native-mac\.[A-Za-z0-9]+$/);
 assert.equal(norm(repo),norm(e.GE_NATIVE_REPO));assert.equal(norm(path.join(root,win?"gitdesktop.exe":"gitdesktop")),norm(e.GE_NATIVE_BIN));
 for(const p of [root,repo,out,...(linux?[]:[profile])]){const s=lstatSync(p);assert.ok(s.isDirectory()&&!s.isSymbolicLink());assert.equal(norm(realpathSync(p)),norm(p))}
 assert.equal(fixtureGit(repo,"remote"),"");
 return {root,repo,out,profile,helper,linux,win};
}
const text=(file,version)=>Array.from({length:80},(_,i)=>version+" native edge "+file+" row "+String(i+1).padStart(3,"0")).join("\n")+"\n";
function snapshot(repo){return ["e2e-file.txt",...EDGE_FILES].map(file=>({file,snapshot:fixtureSnapshot(repo,file)}))}
function seed(){
 const f=scope();const git=(...a)=>fixtureGit(f.repo,...a);
 for(const file of EDGE_FILES)writeFileSync(path.join(f.repo,file),text(file,"OLD"),{flag:"wx"});
 git("add","--",...EDGE_FILES);git("commit","-m","isolated edge fixture baseline");
 for(const file of EDGE_FILES)writeFileSync(path.join(f.repo,file),text(file,"NEW"));
 // No unrelated dirty file in edge navigation ordering. The seed is the only
 // place this controlled original fixture is restored, before any app launch.
 writeFileSync(path.join(f.repo,"e2e-file.txt"),git("show","HEAD:e2e-file.txt")+"\n");
 let registration=null,helperSha256=null;
 if(!f.linux){registration=prepareExternalRegistration({profile:f.profile,repo:f.repo});if(!f.win){const p=spawnSync("/usr/bin/xcrun",["swiftc","test/e2e/native/owned-edge-macos.swift","-o",f.helper],{encoding:"utf8",timeout:120000});assert.equal(p.status,0,p.stderr);helperSha256=hash(f.helper)}}
 assert.equal(git("status","--porcelain"),EDGE_FILES.map(file=>" M "+file).join("\n"));
 write(path.join(f.root,"owned-edge-seed.json"),{before:snapshot(f.repo),registration,helperSha256});
}
function verifySeed(f){
 const seed=JSON.parse(readFileSync(path.join(f.root,"owned-edge-seed.json"),"utf8"));
 assert.deepEqual(snapshot(f.repo),seed.before);
 assert.equal(fixtureGit(f.repo,"status","--porcelain"),EDGE_FILES.map(file=>" M "+file).join("\n"));
 for(const file of EDGE_FILES){assert.equal(readFileSync(path.join(f.repo,file),"utf8"),text(file,"NEW"));assert.equal(fixtureGit(f.repo,"show","HEAD:"+file)+"\n",text(file,"OLD"))}
 if(!f.linux&&!f.win)assert.equal(hash(f.helper),seed.helperSha256);
 return seed;
}
export async function runEdgeUI({api,dom,until,click,record,repo,out}){
 const f=scope();assert.equal(repo,f.repo);assert.equal(out,f.out);
 const coastOnly=process.env.GE_OWNED_EDGE_COAST_ONLY==="1";if(coastOnly)assert.ok(f.win,"declining native amplitude is Windows-only");
 if(f.linux)assertSupplementalIsolation();
 const seed=verifySeed(f),guard=()=>{scope();if(f.linux)assertSupplementalIsolation();assert.deepEqual(verifySeed(f),seed)};
 await until(()=>dom('const tab=arguments[0];const v=n=>n.getClientRects().length>0&&!n.closest("[inert],[hidden],[aria-hidden=true]");const active=[...document.querySelectorAll("[data-work-tab][aria-selected=true]")].filter(v).map(n=>n.dataset.workTab);const rows=[...document.querySelectorAll("[data-row]")].filter(n=>v(n)&&n.dataset.row.startsWith("unstaged:")).map(n=>n.dataset.row).sort();return active.length===1&&active[0]===tab&&JSON.stringify(rows)===JSON.stringify(arguments[1]);',[JSON.stringify(["repository",norm(repo)]),EDGE_FILES.map(x=>"unstaged:"+x)]),"exact active checkout and all three ordered fixture changed files");
 await click("css selector",'[data-row="unstaged:a-edge.txt"]');
 await click("css selector",'button[role="radio"][aria-label="Single file"]');
 await until(()=>dom('return document.querySelector(\'button[role="radio"][aria-label="Single file"]\')?.getAttribute("aria-checked")==="true"'),"actual Single file mode");
 await runOwnedEdgeJourney({dom,until,guard,record,coastOnly,burst:x=>sendOwnedNativeWheel({api,...x,pid:f.linux?null:Number(process.env.GE_NATIVE_PID)}),
 screenshot:async label=>writeFileSync(path.join(out,"owned-edge-"+label+".png"),decodeScreenshot(await api("GET","/screenshot")),{flag:"wx"}),
 traceFile:e=>write(path.join(out,"owned-edge-"+e.phase+".json"),e)});
 guard();write(path.join(out,"owned-edge-final-git.json"),{before:seed.before,after:snapshot(repo)});
}
async function desktop(){
 const f=scope();assert.ok(!f.linux);
 const seed=verifySeed(f),guard=()=>{scope();assert.deepEqual(verifySeed(f),seed)},id=sourceIdentity();
 const runtime=JSON.parse(readFileSync(path.join(f.out,f.win?"runtime-identity.json":"runtime-identity-seeded.json"),"utf8")),prov=JSON.parse(readFileSync(path.join(f.out,"frozen-desktop-provenance.json"),"utf8"));
 verifyDesktopInstrumentation(f.out,JSON.parse(readFileSync(path.join(f.out,"test-instrumentation.json"),"utf8")));
 assert.equal(prov.scenario,"desktop-repo-edge-native");assert.equal(runtime.pid,Number(process.env.GE_NATIVE_PID));assert.equal(runtime.sha256,prov.historicalBuild.binarySha256);assert.equal(runtime.listener,"127.0.0.1:4444");
 if(f.win){assert.equal(norm(runtime.path),norm(process.env.GE_NATIVE_BIN));assert.equal(norm(runtime.profile),norm(f.profile))}
 else {const web=readFileSync(path.join(f.out,"test-webview-id.txt"),"utf8").trim();assert.match(web,/^[a-f0-9]{32}$/);assert.equal(web,process.env.GE_NATIVE_WEBVIEW_ID);const log=readFileSync(path.join(f.out,"app-seeded.log"),"utf8").split(/\r?\n/);assert.ok(log.includes("GE_NATIVE_RUNTIME_PROFILE_APPLIED="+f.profile)&&log.includes("GE_NATIVE_WEBVIEW_ID_APPLIED="+web))}
 const report={schemaVersion:1,platform:f.win?"windows":"macos",scenario:"desktop-repo-edge-native",layer:"native",sourceSha:id.sourceSha,sourceTree:id.sourceTree,sourceIdentity:id,githubRunId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,runtime,checks:[]};
 let session;
 const call=async(method,endpoint,body)=>{const r=await fetch("http://127.0.0.1:4444"+endpoint,{method,headers:{"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,JSON.stringify(j.value));return j.value};
 const api=(m,e,b)=>call(m,"/session/"+session+e,b),dom=(script,args=[])=>api("POST","/execute/sync",{script,args});
 const until=async(fn,label,timeout=35000)=>{const end=Date.now()+timeout;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await delay(150)}throw Error("Timed out "+label+(last?": "+last.message:""))};
 try{
 await until(async()=>(await call("GET","/status"))?.ready,"actual embedded driver",120000);
 const init=await call("POST","/session",{capabilities:{alwaysMatch:{browserName:"tauri","wdio:tauriServiceOptions":{windowLabel:"main"}}}});assert.ok(init.sessionId);session=init.sessionId;
 await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),"actual native WebView",120000);
 const resolved=await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});assertExactIsolatedProfile(f.root,f.profile,resolved);
 const click=createNativeClick({api,dom,until,guard,label:"desktop actual owned edge"});
 const repos=async()=>{await click("css selector",'[data-work-tab="repositories"]');await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'"),"actual Repositories")};
 await repos();
 if(f.win){const pre=await openWindowsFreshRepo({api,dom,until,click,repo:f.repo,out:f.out,profile:f.profile,guard});assert.equal(pre.registrationMode,seed.registration.registrationMode)}
 else {
 const rows=await until(async()=>{const r=await dom("return [...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)");return r.length===1&&norm(r[0])===norm(f.repo)&&r},"exact fixture repo row");
 const selector="[data-repo-path="+JSON.stringify(rows[0])+'] [role="option"]';
 await until(()=>dom('const matches=[...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest("[inert],[hidden],[aria-hidden=true]"));return matches.length===1;',[selector]),"exact visible repository option");
 await click("css selector",selector);
 }
 await runEdgeUI({api,dom,until,click,repo:f.repo,out:f.out,record:(id,name,details)=>report.checks.push({id,name,details,result:"passed"})});report.outcome="subchecks-passed";
 }catch(e){report.outcome="failed";report.error=String(e.message);console.error(e);process.exitCode=1;if(session){try{writeFileSync(path.join(f.out,"owned-edge-failure.png"),decodeScreenshot(await api("GET","/screenshot")),{flag:"wx"})}catch{}}}
 finally{if(session)await call("DELETE","/session/"+session).catch(()=>{});write(path.join(f.out,"owned-edge-native-evidence.json"),report)}
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){assert.ok(["seed","run"].includes(process.argv[2]));if(process.argv[2]==="seed")seed();else await desktop()}
