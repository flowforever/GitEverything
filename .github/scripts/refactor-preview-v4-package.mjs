import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, globSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertScope, prepareConfigDraft, REF, ID, NAME, BIN, PREPARED_BASE_SOURCE, PREPARED_BASE_TREE, PREPARED_SOURCE_PATHS } from "./refactor-preview-v4-config.mjs";

export const VERSION = "4.0.1";
export const GATE_RUN = 52294607212;
const REPO = "flowforever/GitEverything", REPO_ID = 1460836179;
const nativeStep = "Single scoped native libtest exact invocation/atomic update and directly affected registry/worker contracts";
export const REQUIRED = [
 [161726262550,"plugin-platform-compile-gate","Attest exact grouped invocation, context UI and declarative update source"],
 [161726505606,"plugin-platform-forward-invocation-context-update-frontend","Exact affected atomic update and host context UI regressions"],
 [161726505525,"plugin-platform-forward-invocation-context-update-native (ubuntu-24.04, linux)",nativeStep],
 [161726505544,"plugin-platform-forward-invocation-context-update-native (windows-2025, windows)",nativeStep],
 [161726505489,"plugin-platform-forward-invocation-context-update-native (macos-26-intel, macos-intel)",nativeStep],
 [null,"plugin-platform-forward-result","Require grouped focused frontend and three native libtest jobs only"],
];
export const V3 = Object.freeze({
 run:52237470393,attempt:1,job:161539242656,artifact:18028591846,
 source:"d53e41eec11f5bf8c4e94de082019c875d713cd4",tree:"cfd13e4842c8227976d1a3b320d182de91eb4282",
 packagingCommit:"03bd5e32de82d734df70d76e333aa895b4e2e44a",packagingTree:"db6ea5a577e1aa4a9e3c797dfa05e5daa04ab8ae",
 zipSha256:"d3092480cf64091826dc76a39ce0b3b31013c0eb623ebe7ad65e5a530825a3ac",
 dmgSha256:"a03bfec05add2756d45809c23fd84bb35d702fa78e1401f6be764278f7f2220b",
 actualArmCoexistenceVerified:false,
});
const preparedIdentityBlobs = {
 ".github/scripts/refactor-preview-config.test.mjs":"7d572ab7208290b84930ac34db90d9872e26a1e1",
 ".github/scripts/refactor-preview-v4-config.mjs":"dd40a8f5cbd88413ab64944285ce302412d48fad",
 ".github/scripts/refactor-preview-v4-samples.py":"cfa08dd6c5db2b9a375136ee2c9768ad94348730",
 ".github/scripts/refactor-preview-v4-samples.test.py":"daccc3bb2b1d797636df52e88d1c797af30de455",
 "src-tauri/build.rs":"b589c56f7dad5fb8527a5e11997041ea2f33e1b7",
 "src-tauri/src/app_identity.rs":"c6f82f60a0e984249c0a467ca06e38efac2dd5a7",
 "src-tauri/src/lib.rs":"c7b632ead10891383f25114953b23947cda609b7",
 "src-tauri/src/tray.rs":"47318f257d0db1c2e33f8f1794c0c652ddc882ef",
 "src/lib/app-display-name.ts":"49b75dc3cf09de99c7beda80313684348f1c2848",
};
export const RECIPE_PATHS = [...PREPARED_SOURCE_PATHS,".github/scripts/refactor-preview-v4-package.mjs",".github/scripts/refactor-preview-v4-package.test.mjs",".github/workflows/push-preview.yml"].sort();
const hash = data => createHash("sha256").update(data).digest("hex");
const json = path => JSON.parse(readFileSync(path,"utf8"));
const write = (path,data) => writeFileSync(path,JSON.stringify(data,null,2)+"\n",{flag:"wx"});
const git = (...args) => execFileSync("git",args,{encoding:"utf8",maxBuffer:8*1024*1024}).trim();
export function validateGate(run,commit,listed){
 assert.equal(run.id,GATE_RUN);assert.equal(run.run_attempt,1);assert.equal(run.run_number,233);
 assert.equal(run.repository.id,REPO_ID);assert.equal(run.head_repository.id,REPO_ID);
 assert.equal(run.head_sha,PREPARED_BASE_SOURCE);assert.equal(run.head_branch,"test/plugin-platform-v1.1-compile");
 assert.equal(run.event,"workflow_dispatch");assert.equal(run.path.split("@")[0],".github/workflows/e2e-regression.yml");
 assert.equal(run.status,"completed");assert.equal(run.conclusion,"success");
 assert.equal(commit.sha,PREPARED_BASE_SOURCE);assert.equal(commit.tree.sha,PREPARED_BASE_TREE);
 assert.equal(listed.total_count,listed.jobs.length);assert.equal(new Set(listed.jobs.map(j=>j.id)).size,listed.jobs.length);
 const jobs=REQUIRED.map(([id,name,step])=>{
  const matched=listed.jobs.filter(j=>j.name===name);assert.equal(matched.length,1,name);
  const j=matched[0];assert.ok(Number.isSafeInteger(j.id)&&j.id>0);
  if(id!==null)assert.equal(j.id,id);
  assert.equal(j.status,"completed");assert.equal(j.conclusion,"success");
  assert.equal(j.head_sha,PREPARED_BASE_SOURCE);assert.equal(j.run_id,GATE_RUN);assert.equal(j.run_attempt,1);
  const s=j.steps.filter(s=>s.name===step);
  assert.equal(s.length,1,step);assert.equal(s[0].status,"completed");assert.equal(s[0].conclusion,"success");
  return {jobId:j.id,name,requiredStep:step,conclusion:"success"};
 });
 assert.deepEqual(listed.jobs.filter(j=>j.conclusion==="success").map(j=>j.id).sort((a,b)=>a-b),jobs.map(j=>j.jobId).sort((a,b)=>a-b));
 assert.ok(listed.jobs.every(j=>j.status==="completed"&&j.head_sha===PREPARED_BASE_SOURCE&&j.run_id===GATE_RUN&&j.run_attempt===1&&["success","skipped"].includes(j.conclusion)));
 return {runId:GATE_RUN,attempt:1,source:PREPARED_BASE_SOURCE,tree:PREPARED_BASE_TREE,conclusion:"success",jobs};
}
export function validateFirstDispatch(current,listing,source){
 assert.equal(current.repository.id,REPO_ID);assert.equal(current.head_repository.id,REPO_ID);
 assert.equal(current.event,"workflow_dispatch");assert.equal(current.head_branch,REF.slice("refs/heads/".length));
 assert.equal(current.path.split("@")[0],".github/workflows/push-preview.yml");
 assert.equal(current.head_sha,source);assert.equal(current.run_attempt,1);
 assert.equal(current.status,"in_progress");assert.equal(current.conclusion,null);
 // This is a dedicated single-use V4 producer branch. No automated reattempt
 // follows a failed or partially started build; later resolution is explicit.
 assert.equal(listing.total_count,1);assert.equal(listing.workflow_runs.length,1);
 const only=listing.workflow_runs[0];assert.equal(only.id,current.id);assert.equal(only.head_sha,source);assert.equal(only.run_attempt,1);
}
export function assertBuildScope(env,{prepared=false}={}){
 const scopeEnv={...env};
 if(prepared){
  for(const k of ["GITDESKTOP_REFACTOR_PREVIEW","VITE_GITDESKTOP_REFACTOR_PREVIEW","GITDESKTOP_REFACTOR_PREVIEW_V4","VITE_GITDESKTOP_REFACTOR_PREVIEW_V4"]){assert.equal(scopeEnv[k],"1");delete scopeEnv[k];}
  for(const k of ["VITE_POSTHOG_KEY","VITE_POSTHOG_HOST"]){assert.equal(scopeEnv[k],"");delete scopeEnv[k];}
 }
 assertScope(scopeEnv);
 assert.equal(env.GITHUB_RUN_ATTEMPT,"1");
 assert.match(env.GITHUB_RUN_ID,/^[1-9][0-9]*$/);
 assert.match(env.V4_EXPECTED_SOURCE,/^[0-9a-f]{40}$/);assert.equal(env.V4_EXPECTED_SOURCE,env.GITHUB_SHA);
 assert.match(env.V4_EXPECTED_TREE,/^[0-9a-f]{40}$/);
}
export function currentSource(env,{prepared=false}={}){
 assertBuildScope(env,{prepared});
 assert.equal(git("rev-parse","HEAD"),env.GITHUB_SHA);assert.equal(git("rev-parse","HEAD^{tree}"),env.V4_EXPECTED_TREE);
 assert.equal(git("rev-parse",PREPARED_BASE_SOURCE+"^{tree}"),PREPARED_BASE_TREE);
 assert.equal(git("merge-base",PREPARED_BASE_SOURCE,"HEAD"),PREPARED_BASE_SOURCE);
 assert.equal(git("status","--porcelain","--untracked-files=no"),"");
 assert.deepEqual(git("diff","--no-renames","--name-only",PREPARED_BASE_SOURCE,"HEAD").split("\n").sort(),RECIPE_PATHS);
 for(const [path,blob] of Object.entries(preparedIdentityBlobs)){
  assert.equal(git("rev-parse","HEAD:"+path),blob,path);
  assert.equal(git("ls-tree","HEAD","--",path),"100644 blob "+blob+"\t"+path);
 }
 const locks=[".node-version","package.json","pnpm-lock.yaml","src-tauri/Cargo.toml","src-tauri/Cargo.lock","src-tauri/tauri.conf.json","src-tauri/tauri.macos.conf.json"];
 return {source:env.GITHUB_SHA,tree:env.V4_EXPECTED_TREE,groupSource:PREPARED_BASE_SOURCE,groupTree:PREPARED_BASE_TREE,
  lockSha256:Object.fromEntries(locks.map(path=>[path,hash(readFileSync(path))])),
  changed:RECIPE_PATHS.map(path=>({path,blob:git("rev-parse","HEAD:"+path)})),
  runId:Number(env.GITHUB_RUN_ID),attempt:1};
}
function validateReceipt(receipt,identity){
 assert.deepEqual(receipt.identity,identity);
 assert.equal(receipt.gate.runId,GATE_RUN);assert.equal(receipt.gate.attempt,1);assert.equal(receipt.gate.source,PREPARED_BASE_SOURCE);
 assert.equal(receipt.gate.tree,PREPARED_BASE_TREE);assert.equal(receipt.gate.conclusion,"success");
 assert.deepEqual(receipt.gate.jobs.map(j=>[j.name,j.requiredStep,j.conclusion]),REQUIRED.map(([,name,step])=>[name,step,"success"]));
 assert.deepEqual(receipt.previousV3,V3);assert.equal(receipt.packageBuildAuthorized,true);
}
export function validateCrossToolchain(p){
 assert.deepEqual(Object.keys(p).sort(),["finderObjectiveCObjectMachO","hostArchitecture","macosSdkVersion","rustProbeMachO","rustVersion","target","targetArchitecture","targetExecuted"].sort());
 assert.equal(p.hostArchitecture,"x86_64");assert.equal(p.targetArchitecture,"arm64");assert.equal(p.target,"aarch64-apple-darwin");
 assert.equal(p.rustVersion,"1.98.0");assert.match(p.macosSdkVersion,/^[0-9]+(?:\.[0-9]+){1,2}$/);
 assert.equal(p.rustProbeMachO,"arm64");assert.equal(p.finderObjectiveCObjectMachO,"arm64");assert.equal(p.targetExecuted,false);return p;
}
async function verify(env){
 const identity=currentSource(env);
 assert.ok(env.GH_TOKEN);
 const get=async path=>{
  const r=await fetch("https://api.github.com/repos/"+REPO+"/"+path,{headers:{Authorization:"Bearer "+env.GH_TOKEN,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},redirect:"error",signal:AbortSignal.timeout(30000)});
  assert.ok(r.ok,"Exact GitHub receipt unavailable: "+r.status);return r.json();
 };
 const gate=validateGate(await get("actions/runs/"+GATE_RUN),await get("git/commits/"+PREPARED_BASE_SOURCE),await get("actions/runs/"+GATE_RUN+"/attempts/1/jobs?per_page=100"));
 const liveCommit=await get("git/commits/"+identity.source);assert.equal(liveCommit.sha,identity.source);assert.equal(liveCommit.tree.sha,identity.tree);
 const now=await get("actions/runs/"+identity.runId);assert.equal(now.id,identity.runId);
 const listing=await get("actions/workflows/push-preview.yml/runs?branch="+encodeURIComponent(REF.slice("refs/heads/".length))+"&event=workflow_dispatch&per_page=100");
 validateFirstDispatch(now,listing,identity.source);
 write(join(env.RUNNER_TEMP,"refactor-preview-v4-receipt.json"),{identity,gate,previousV3:V3,packageBuildAuthorized:true,stableRelease:false,externalProviderClaim:false,workerActivationClaim:false});
}
function prepare(env){
 const identity=currentSource(env),receipt=json(join(env.RUNNER_TEMP,"refactor-preview-v4-receipt.json"));
 validateReceipt(receipt,identity);
 const config=prepareConfigDraft({version:VERSION,bundle:{createUpdaterArtifacts:false},plugins:{updater:{endpoints:[]}}});
 write(join(env.RUNNER_TEMP,"refactor-preview-v4.json"),config);
 appendFileSync(env.GITHUB_ENV,"GITDESKTOP_REFACTOR_PREVIEW=1\nVITE_GITDESKTOP_REFACTOR_PREVIEW=1\nGITDESKTOP_REFACTOR_PREVIEW_V4=1\nVITE_GITDESKTOP_REFACTOR_PREVIEW_V4=1\nVITE_POSTHOG_KEY=\nVITE_POSTHOG_HOST=\n");
 appendFileSync(env.GITHUB_OUTPUT,"version="+VERSION+"\n");
}
function run(cmd,args){
 const r=spawnSync(cmd,args,{encoding:"utf8",timeout:120000,maxBuffer:16*1024*1024});
 assert.equal(r.status,0,cmd+" failed: "+r.stderr);return r.stdout.trim();
}
function inspect(env){
 const identity=currentSource(env,{prepared:true}),receiptPath=join(env.RUNNER_TEMP,"refactor-preview-v4-receipt.json"),receipt=json(receiptPath);
 validateReceipt(receipt,identity);
 assert.equal(run("uname",["-m"]),"x86_64");
 const toolchain=validateCrossToolchain(json(join(env.RUNNER_TEMP,"refactor-preview-cross-toolchain.json")));
 const config=json(join(env.RUNNER_TEMP,"refactor-preview-v4.json"));
 assert.deepEqual(config,prepareConfigDraft({version:VERSION,bundle:{createUpdaterArtifacts:false},plugins:{updater:{endpoints:[]}}}));
 const paths=globSync("src-tauri/target/aarch64-apple-darwin/release/bundle/dmg/*.dmg");assert.equal(paths.length,1);
 const installer=paths[0];assert.equal(basename(installer),NAME+"_"+VERSION+"_aarch64.dmg");
 assert.ok(statSync(installer).isFile()&&statSync(installer).size>0);
 const temp=mkdtempSync(join(env.RUNNER_TEMP,"refactor-preview-v4-mount-"));
 let mounted=false,packageEvidence;
 try{
  run("hdiutil",["attach","-readonly","-nobrowse","-mountpoint",temp,resolve(installer)]);mounted=true;
  const apps=readdirSync(temp).filter(n=>n.endsWith(".app"));assert.deepEqual(apps,[NAME+".app"]);
  const app=join(temp,apps[0]),plist=join(app,"Contents","Info.plist");
  const read=key=>run("/usr/libexec/PlistBuddy",["-c","Print :"+key,plist]);
  assert.equal(read("CFBundleIdentifier"),ID);assert.equal(read("CFBundleExecutable"),BIN);assert.equal(read("CFBundleShortVersionString"),VERSION);
  for(const key of ["NSServices","CFBundleURLTypes","CFBundleDocumentTypes"]){
   const result=spawnSync("/usr/libexec/PlistBuddy",["-c","Print :"+key,plist],{encoding:"utf8"});assert.equal(result.status,1,"Unexpected host registration "+key);
  }
  const exe=join(app,"Contents","MacOS",BIN);assert.ok(statSync(exe).isFile());assert.equal(run("lipo",["-archs",exe]),"arm64");
  run("codesign",["--verify","--deep","--strict",app]);
  const signing=spawnSync("codesign",["-dv","--verbose=4",app],{encoding:"utf8"});assert.equal(signing.status,0);
  assert.match(signing.stderr,/^Signature=adhoc$/m);assert.doesNotMatch(signing.stderr,/^Authority=/m);
  assert.deepEqual(readdirSync(join(app,"Contents","MacOS")),[BIN]);
  const entries=readdirSync(app,{recursive:true});
  assert.ok(entries.every(n=>!/(?:^|[\\/])(?:ge-plugin-host(?:[-.]|$)|ge-native-companion-fixture(?:[-.]|$))/i.test(n)));
  packageEvidence={identifier:ID,binary:BIN,binarySha256:hash(readFileSync(exe)),binaryBytes:statSync(exe).size,architectures:["arm64"],
   buildHostArchitecture:"x86_64",targetArchitecture:"arm64",runtimeArchitectureVerified:false,installedUiVerified:false,actualArmCoexistenceVerified:false,
   adHocSignatureIntegrityVerified:true,notarized:false,workerExecutableAbsent:true,nativeFixtureExecutableAbsent:true,externalRegistrationsEnabled:false,updaterEnabled:false,crossToolchain:toolchain};
 } finally {if(mounted)run("hdiutil",["detach",temp]);rmSync(temp,{recursive:true,force:true});}
 write(join(env.RUNNER_TEMP,"refactor-preview-v4-build.json"),{identity,version:VERSION,productName:NAME,packageEvidence,installer:{filename:basename(installer),bytes:statSync(installer).size,sha256:hash(readFileSync(installer))},gateReceiptSha256:hash(readFileSync(receiptPath)),stableRelease:false,workerActivationClaim:false,actualProviderExecutionClaim:false});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const action=process.argv[2];assert.ok(["verify","prepare","inspect"].includes(action)&&process.argv.length===3);
 if(action==="verify")await verify(process.env);else if(action==="prepare")prepare(process.env);else inspect(process.env);
}
