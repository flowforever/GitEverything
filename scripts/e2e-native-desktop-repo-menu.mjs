// Desktop native repository menu business anchor only. Seed local registry
// *before first launch* as explicit precondition, NOT actual picker evidence.
// All alias/default menu actions use actual W3C input. No external app launch,
// provider account, clipboard rerun, product or formal admission claim.
import assert from "node:assert/strict";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {sourceIdentity} from "./e2e-source-identity.mjs";
import {readFileSync,writeFileSync,realpathSync,existsSync,lstatSync} from "node:fs";
import {seedRepoIdentity,sameOrigin,otherOrigin,repositoryIdentityMenuSelector} from "./e2e-native-repo-identity.mjs";
import {fixtureSnapshot,fixtureGit} from "./e2e-native-git-gap-fixtures.mjs";
import {createNativeClick} from "./e2e-native-click.mjs";
import {assertExactIsolatedProfile,decodeScreenshot,normalizeFixturePath} from "./e2e-native-app-preferences-winmac.mjs";
import {verifyDesktopInstrumentation} from "./e2e-native-desktop-frozen-proof.mjs";
const n=p=>normalizeFixturePath(p);
const scenario="desktop-repo-menu";
export function menuFixturePaths(root){
 return ["Alpha","Beta","Gamma"].map(v=>path.join(root,"home","FixtureScanParent",v,"CommonRepo"));
}
export function exactMenuPaths(actual,expected){
 if(!Array.isArray(actual)||actual.some(p=>typeof p!=="string"||!path.isAbsolute(p)))return false;
 const a=actual.map(n),e=expected.map(n);
 return new Set(a).size===a.length&&JSON.stringify(a.sort())===JSON.stringify(e.sort());
}
export function exactMenuDefaults(rows,paths,expected){
 return paths.every(p=>{const r=rows.filter(r=>n(r.path)===n(p));return r.length===1&&r[0].reviewDefaultFor===expected[n(p)]});
}
function one(rows,p){const found=rows.filter(r=>n(r.path)===n(p));assert.equal(found.length,1);return found[0]}
function scope(env=process.env,platform=process.platform){
 assert.ok(["win32","darwin"].includes(platform));assert.equal(env.GITHUB_ACTIONS,"true");
 assert.equal(env.RUNNER_ENVIRONMENT,"github-hosted");assert.equal(env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");
 assert.equal(env.GITHUB_EVENT_NAME,"workflow_dispatch");assert.equal(env.RUNNER_OS,platform==="win32"?"Windows":"macOS");
 assert.equal(env.GE_FROZEN_DESKTOP_SCENARIO,scenario);
 assert.equal(env.GIT_ALLOW_PROTOCOL,"file");assert.equal(env.GIT_CONFIG_NOSYSTEM,"1");
 for(const k of ["GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","GH_ENTERPRISE_TOKEN","GITHUB_ENTERPRISE_TOKEN","GITLAB_ACCESS_TOKEN","GLAB_ACCESS_TOKEN","GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS"])assert.ok(!env[k],k);
 const root=realpathSync(env.GE_NATIVE_DIR),repo=path.join(root,"home","FixtureCheckout"),profile=path.join(root,"profile");
 assert.equal(n(path.dirname(root)),n(realpathSync(env.RUNNER_TEMP)));
 assert.equal(n(env.GE_NATIVE_REPO),n(repo));assert.equal(n(env.GE_NATIVE_PROFILE),n(profile));
 const cfg=platform==="win32"?path.join(root,"gitconfig"):"/dev/null";
 assert.equal(n(env.GIT_CONFIG_GLOBAL),n(cfg));
 if(platform==="win32")assert.equal(readFileSync(cfg).length,0);
 for(const dir of [root,repo,profile,path.join(root,"gh-config"),path.join(root,"glab-config")]){
  assert.equal(n(realpathSync(dir)),n(dir));assert.ok(lstatSync(dir).isDirectory()&&!lstatSync(dir).isSymbolicLink());
 }
 assert.equal(n(env.GH_CONFIG_DIR),n(path.join(root,"gh-config")));assert.equal(n(env.GLAB_CONFIG_DIR),n(path.join(root,"glab-config")));
 assert.ok(!existsSync(path.join(env.GH_CONFIG_DIR,"hosts.yml")));
 assert.equal(env.HTTP_PROXY,"http://127.0.0.1:1");assert.equal(env.HTTPS_PROXY,env.HTTP_PROXY);assert.equal(env.ALL_PROXY,env.HTTP_PROXY);assert.equal(env.NO_PROXY,"127.0.0.1,localhost");
 return {root,repo,profile,paths:menuFixturePaths(root)};
}
function readGit(f){
 return [fixtureSnapshot(f.repo,"e2e-file.txt"),...f.paths.map(p=>fixtureSnapshot(p,"identity-proof.txt")),fixtureSnapshot(path.join(f.root,"home","FixtureScanParent","LinkedAlpha"),"identity-proof.txt")];
}
export function seedDesktopMenu(){
 const f=scope();
 assert.ok(!existsSync(path.join(f.profile,"settings.json")));
 const fixture=seedRepoIdentity(path.join(f.root,"home"),f.repo);
 assert.deepEqual(fixture.repos,f.paths);fixture.guard();
 const snapshot=readGit(f);
 const seed=[f.repo,...f.paths].map(p=>({path:p,name:path.basename(p),lastOpenedAt:"2026-01-01T00:00:00.000Z"}));
 // Never preseed the feature under test: alias, review origin or default absent.
 writeFileSync(path.join(f.profile,"settings.json"),JSON.stringify({settings:{recentRepos:seed}}),{flag:"wx"});
 writeFileSync(path.join(f.root,"menu-fixture-before.json"),JSON.stringify({paths:f.paths,snapshot,seededRegistrationOnly:true}),{flag:"wx"});
}
export async function runDesktopRepoMenu({api,dom,until,repo,out,record}){
 const f=scope();assert.equal(n(repo),n(f.repo));
 assert.equal(process.env.GE_FROZEN_DESKTOP_RUNTIME,"1");
 const instrumentation=JSON.parse(readFileSync(path.join(out,"test-instrumentation.json"),"utf8"));
 verifyDesktopInstrumentation(out,instrumentation);
 assert.equal(instrumentation.instrumented,true);
 const proof=JSON.parse(readFileSync(path.join(out,"frozen-desktop-provenance.json"),"utf8"));
 assert.equal(proof.scenario,scenario);
 const raw=JSON.parse(readFileSync(path.join(f.root,"menu-fixture-before.json"),"utf8"));
 assert.equal(raw.seededRegistrationOnly,true);assert.deepEqual(raw.paths,f.paths);
 const [a,b,c]=f.paths;
 const guard=()=>{scope();assert.deepEqual(readGit(f),raw.snapshot);assert.equal(fixtureGit(a,"remote","get-url","origin"),"https://forge-a.example.invalid/team/CommonRepo.git");assert.equal(fixtureGit(c,"remote","get-url","origin"),"https://forge-b.example.invalid:8443/team/CommonRepo.git")};
 guard();
 const resolved=await api("POST","/execute/async",{script:"const done=arguments[arguments.length-1];window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory',{directory:14}).then(done,e=>done({error:String(e)}))",args:[]});
 assertExactIsolatedProfile(f.root,f.profile,resolved);
 const disk=()=>JSON.parse(readFileSync(path.join(f.profile,"settings.json"),"utf8")).settings.recentRepos;
 const click=createNativeClick({api,dom,until,guard,label:"desktop exact repository menu"});
 const css=s=>click("css selector",s),menu=s=>click("xpath",repositoryIdentityMenuSelector(s));
 const rows=()=>dom("return [...document.querySelectorAll('#repo-list-listbox [data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.dataset.repoPath)");
 const row=async p=>{const actual=await rows(),matches=actual.filter(q=>n(q)===n(p));assert.equal(matches.length,1);return "[data-repo-path="+JSON.stringify(matches[0])+"]"};
 const action=async(p,name)=>css((await row(p))+" button[aria-label="+JSON.stringify("Actions for "+name)+"]");
 const shot=async(name)=>writeFileSync(path.join(out,name+".png"),decodeScreenshot(await api("GET","/screenshot")));
 await css('[data-work-tab="repositories"]');
 await until(()=>dom("return document.querySelector('[data-work-tab=repositories]')?.getAttribute('aria-selected')==='true'"),"actual Repositories active");
 await until(async()=>exactMenuPaths(await rows(),[f.repo,a,b,c]),"exact four distinct visible repo cards");
 await until(()=>exactMenuPaths(disk().map(x=>x.path),[f.repo,a,b,c]),"exact isolated recent repos");
 assert.ok(disk().every(x=>!x.alias&&!x.reviewDefaultFor));
 await until(()=>f.paths.every((p,i)=>one(disk(),p).reviewOrigin===(i===2?otherOrigin:sameOrigin)),"actual product-derived host/namespace/port");
 await action(a,"CommonRepo");await menu("Use as default Review clone");
 await until(()=>exactMenuDefaults(disk(),f.paths,{[n(a)]:sameOrigin}),"exact host A explicit selection");
 await action(c,"CommonRepo");await menu("Use as default Review clone");
 await until(()=>exactMenuDefaults(disk(),f.paths,{[n(a)]:sameOrigin,[n(c)]:otherOrigin}),"separate host/port default");
 await action(b,"CommonRepo");await menu("Use as default Review clone");
 await until(()=>exactMenuDefaults(disk(),f.paths,{[n(b)]:sameOrigin,[n(c)]:otherOrigin}),"same-origin transfer only clears prior path");
 guard();await shot("desktop-repo-menu-defaults");
 record("GE-REP-006","actual desktop repository menu default Review clone transfers exact same-origin choice and preserves separate host/port",{a,b,c,sameOrigin,otherOrigin,seededRegistrationOnly:true,providerAccountNotClaimed:true,gitUnchanged:true});
 await action(b,"CommonRepo");await menu("Reset Review clone to automatic");
 await until(()=>exactMenuDefaults(disk(),f.paths,{[n(c)]:otherOrigin}),"actual reset only exact host A");
 await action(a,"CommonRepo");await menu("Create alias…");
 const field='[data-slot="dialog-content"][data-open] input',alias="FixtureAliasNative";
 const id=await css(field);
 await api("POST","/element/"+id+"/value",{text:alias,value:[...alias]});
 await until(()=>dom("return document.querySelector(arguments[0])?.value===arguments[1]",[field,alias]),"real alias input readback");
 await click("xpath",'//*[@data-slot="dialog-content" and @data-open]//button[normalize-space(.)="Save"]');
 await until(async()=>one(disk(),a).alias===alias&&await dom("return document.querySelector(arguments[0])?.innerText.includes(arguments[1])",[await row(a),alias]),"actual exact alias shown and persisted");
 assert.ok(disk().filter(x=>n(x.path)!==n(a)).every(x=>!x.alias));
 assert.ok(exactMenuDefaults(disk(),f.paths,{[n(c)]:otherOrigin}));
 assert.ok(exactMenuPaths(disk().map(x=>x.path),[f.repo,a,b,c]));guard();await shot("desktop-repo-menu-alias");
 record("GE-REP-006","actual desktop alias persists only exact chosen checkout and leaves sibling/default/Git identity unchanged",{a,b,c,alias,seededRegistrationOnly:true,gitUnchanged:true,externalActionsNotClaimed:true});
}
async function runHosted(){
 const f=scope(),out=process.env.GE_E2E_OUTPUT_DIR;
 const i=sourceIdentity();
 const platform=process.platform==="win32"?"windows":"macos";
 const runtime=JSON.parse(readFileSync(path.join(out,platform==="windows"?"runtime-identity.json":"runtime-identity-seeded.json"),"utf8"));
 const frozen=JSON.parse(readFileSync(path.join(out,"frozen-desktop-provenance.json"),"utf8"));
 assert.equal(runtime.pid,Number(process.env.GE_NATIVE_PID));assert.ok(Number.isSafeInteger(runtime.pid)&&runtime.pid>0);
 assert.equal(runtime.listener,"127.0.0.1:4444");assert.equal(runtime.sha256,frozen.historicalBuild.binarySha256);
 if(platform==="windows"){assert.equal(n(runtime.path),n(process.env.GE_NATIVE_BIN));assert.equal(n(runtime.profile),n(f.profile))}
 else {
  const id=readFileSync(path.join(out,"test-webview-id.txt"),"utf8").trim();assert.match(id,/^[0-9a-f]{32}$/);
  assert.equal(id,process.env.GE_NATIVE_WEBVIEW_ID);
  const log=readFileSync(path.join(out,"app-seeded.log"),"utf8").split(/\r?\n/);
  assert.ok(log.includes("GE_NATIVE_RUNTIME_PROFILE_APPLIED="+f.profile)&&log.includes("GE_NATIVE_WEBVIEW_ID_APPLIED="+id));
 }
 const report={schemaVersion:1,platform,layer:"native",scenario,scope:"actual native menu business anchors only; synthetic registered fixture, no signed/physical/provider assertion",sourceSha:i.sourceSha,sourceTree:i.sourceTree,sourceIdentity:i,githubRunId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,checks:[],runtime};
 let session;
 const call=async(method,endpoint,body)=>{
  const r=await fetch("http://127.0.0.1:4444"+endpoint,{method,headers:{"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});
  if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,JSON.stringify(j.value));return j.value;
 };
 const until=async(fn,label,timeout=35000)=>{
  const deadline=Date.now()+timeout;let last;
  while(Date.now()<deadline){try{const v=await fn();if(v)return v}catch(e){last=e}await delay(150)}
  throw Error("Timed out "+label+(last?": "+last.message:""));
 };
 const api=(m,e,b)=>call(m,"/session/"+session+e,b);
 try{
  await until(async()=>(await call("GET","/status"))?.ready,"actual embedded driver",120000);
  const init=await call("POST","/session",{capabilities:{alwaysMatch:{browserName:"tauri","wdio:tauriServiceOptions":{windowLabel:"main"}}}});assert.ok(init.sessionId);session=init.sessionId;
  const dom=(script,args=[])=>api("POST","/execute/sync",{script,args});
  await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),"actual native WebView",120000);
  await runDesktopRepoMenu({api,dom,until,repo:f.repo,out,record:(id,name,details)=>report.checks.push({id,name,details,result:"passed"})});
  report.outcome="subchecks-passed";
 }catch(e){report.outcome="failed";report.error=String(e.message);console.error(e);process.exitCode=1;if(session){try{writeFileSync(path.join(out,"desktop-repo-menu-failure.png"),decodeScreenshot(await api("GET","/screenshot")))}catch{}}}
 finally{if(session)await call("DELETE","/session/"+session).catch(()=>{});writeFileSync(path.join(out,"desktop-repo-menu-evidence.json"),JSON.stringify(report,null,2)+"\n")}
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
 assert.ok(["seed","run"].includes(process.argv[2]));
 if(process.argv[2]==="seed")seedDesktopMenu();else await runHosted();
}
