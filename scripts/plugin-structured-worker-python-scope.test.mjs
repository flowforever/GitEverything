import { readHistoricalFixture } from "./plugin-historical-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {pathToFileURL} from "node:url";
import {validateManifestText} from "../packages/plugin-sdk/index.mjs";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,NATIVE_SOURCE_TREE,API_SOURCE_TREE,CLI_SOURCE_TREE,SDK_SOURCE_TREE,WORKER_SOURCE_TREE,COMPONENT_ROSTER,SDK_ROSTER,PYTHON_IGNORED_ROSTER,nativeRoster,validateScope,validateFrontend,validateNative,nativeLibtestPath,validatePythonIgnored} from "./plugin-structured-worker-python-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const obs=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,nativeTree:NATIVE_SOURCE_TREE,apiTree:API_SOURCE_TREE,cliTree:CLI_SOURCE_TREE,sdkTree:SDK_SOURCE_TREE,workerTree:WORKER_SOURCE_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const component=()=>({success:true,numTotalTests:121,numPassedTests:121,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
const sdk=()=>[...SDK_ROSTER.map(n=>"✔ "+n+" (1.5ms)"),"ℹ tests 60","ℹ pass 60","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"].join("\n");
const ipc="738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.";
const native=platform=>{const names=nativeRoster(platform),count=names.length;return ["running "+count+" tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. "+count+" passed; 0 failed; 0 ignored; 0 measured; 598 filtered out; finished in 0.5s"].join("\n");};
test("exact structured/worker/Python mixed scope with historical proof explicitly separate",()=>{
  const r=validateScope(obs(),env);assert.equal(r.scope,MODE);assert.equal(r.priorMyWorkDashboardEvidence.runId,52256959984);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.nativeSourceBytesUnchangedFromPrior,false);assert.equal(r.sdkImplementationBytesUnchangedFromPrior,false);assert.equal(r.workerRuntimeSourceBytesUnchangedFromPrior,true);assert.equal(r.apiCliSourceBytesUnchangedFromPrior,false);assert.equal(r.expectedFreshSdkCliTests,60);assert.deepEqual(r.expectedFreshNativeTests,{linux:43,windows:41,"macos-intel":43});assert.equal(r.expectedIgnoredLinuxPythonNativeTests,3);assert.equal(r.expectedStandaloneWorkerBuilds,1);assert.deepEqual(r.expectedWorkerOciCases,["echo","forbidden","loop","rust-transform","cancel"]);assert.equal(r.olderSameProfilePreviewDowngradeSupported,false);assert.equal(r.stableSharedProfileDowngradeRequired,true);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign invocation, ancestry, dirty or changed native/API/CLI/SDK/worker tree denied",()=>{
  for(const k of Object.keys(env))assert.throws(()=>validateScope(obs(),{...env,[k]:"foreign"}));
  for(const k of ["parent","parentTree","nativeTree","apiTree","cliTree","sdkTree","workerTree","dirty","head","tree"])assert.throws(()=>validateScope({...obs(),[k]:"foreign"},env));
});
test("exact forty-five source blobs, modes and workflow, plus unchanged worker runtime/WIT and native lock",()=>{
  const good=obs(),workflow=".github/workflows/e2e-regression.yml";assert.equal(Object.keys(PINNED_ENTRIES).length,46);
  for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
  assert.throws(()=>validateScope({...good,paths:[...good.paths,"src-tauri/Cargo.toml"]},env));assert.throws(()=>validateScope({...good,paths:good.paths.filter(p=>p!==workflow)},env));assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
  for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("exact fresh 121 component and 60 SDK/CLI cases, IPC census; rejects missing/fake/skip and no provider claim",()=>{
  const r=validateFrontend(component(),ipc,sdk());assert.equal(r.componentTests,121);assert.equal(r.componentSuites,10);assert.equal(r.sdkCliTests,60);assert.equal(r.pythonFixtureSdkTests,6);assert.equal(r.actualNativeModalCases,0);assert.equal(r.productionAuthority,false);
  for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"],s=>s.testResults[0].assertionResults.push(s.testResults[0].assertionResults[0])]){
    const s=component();mutate(s);assert.throws(()=>validateFrontend(s,ipc,sdk()));
  }
  for(const wrong of [sdk().replace("ℹ pass 60","ℹ pass 59"),sdk().replace("ℹ skipped 0","ℹ skipped 1"),sdk()+ "\n✔ "+SDK_ROSTER[0]+" (1.5ms)",sdk().replace(SDK_ROSTER[0],"foreign"),""])assert.throws(()=>validateFrontend(component(),ipc,wrong));
  for(const wrong of [ipc.replace("738","737"),ipc+"\nextra",""])assert.throws(()=>validateFrontend(component(),wrong,sdk()));
});
test("native exact Linux/Mac43 Windows41 including two new structured cases and five affected harness cases, wrong platform, zero or duplicate, skipped and truncated denied",()=>{
  for(const p of ["linux","windows","macos-intel"]){const r=validateNative(p,native(p).replaceAll("\n","\r\n"));assert.equal(r.passed,p==="windows"?41:43);assert.equal(r.productionAuthority,false);assert.equal(r.names.filter(n=>n.includes("structured_view")).length,2);assert.equal(r.names.filter(n=>n.includes("harness_process::tests::")).length,5);}
  const good=native("linux");assert.throws(()=>validateNative("windows",good));assert.throws(()=>validateNative("macos",good));
  for(const n of [good.replace("running 43 tests","running 42 tests"),good.replace(" ... ok"," ... ignored"),good+"\ntest "+nativeRoster("linux")[0]+" ... ok",good.replace(nativeRoster("linux")[0],"foreign"),good.replace("43 passed; 0 failed","42 passed; 1 failed"),good.split("\n").slice(0,-1).join("\n")])assert.throws(()=>validateNative("linux",n));
});
test("actual prior pinned SDKs reject new slot or structured kind; current SDK accepts both (native downgrade remains unsupported)",async()=>{
  const files=["packages/plugin-sdk/index.mjs","packages/plugin-api/index.mjs","packages/plugin-api/manifest.schema.json"];
  const tmp=mkdtempSync(join(tmpdir(),"ge-old-sdk-structured-worker-"));
  const old=(rev,p)=>readHistoricalFixture(rev,p).toString("utf8");
  const beforeMyWork="13bedd07b5dfa2904723c43c7471a360d889797e";
  try{
    for(const [name,rev] of [["old-slot",beforeMyWork],["old-structured",PARENT]])for(const p of files){
      const path=join(tmp,name,p);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,old(rev,p));
    }
    const {validateManifestText:oldSlot}=await import(pathToFileURL(join(tmp,"old-slot",files[0])).href);
    const {validateManifestText:oldStructured}=await import(pathToFileURL(join(tmp,"old-structured",files[0])).href);
    const mywork=readFileSync(new URL("../examples/plugins/mywork-dashboard/manifest.json",import.meta.url),"utf8");
    const structured=readFileSync(new URL("../examples/plugins/structured-dashboard/manifest.json",import.meta.url),"utf8");
    const repo=old(beforeMyWork,"examples/plugins/repo-dashboard/manifest.json");
    for(const appVersion of ["0.14.0","0.15.111"]){
      const opts={appVersion};
      assert.equal(oldSlot(repo,opts).ok,true);assert.equal(oldSlot(mywork,opts).ok,false);
      assert.ok(oldSlot(mywork,opts).issues.some(i=>i.code==="invalid-literal"&&i.path==="$.contributes.views[0].location"));
      assert.equal(oldStructured(mywork,opts).ok,true);assert.equal(oldStructured(structured,opts).ok,false);
      assert.ok(oldStructured(structured,opts).issues.some(i=>i.code==="invalid-literal"&&i.path==="$.contributes.views[0].kind"));
      for(const value of [repo,mywork,structured])assert.equal(validateManifestText(value,opts).ok,true);
    }
    // Prior Rust source chain only; do not claim an old native executable or supported rollback.
    assert.ok(old(beforeMyWork,"src-tauri/src/extensions/manifest.rs").includes('v.location!="repo.tab"'));
    assert.ok(old(PARENT,"src-tauri/src/extensions/manifest.rs").includes('v.kind!="dashboard"'));
    for(const rev of [beforeMyWork,PARENT]){
      assert.match(old(rev,"src-tauri/src/extensions/package.rs"),/pub fn validate\(&self\)->Result<manifest::Manifest>\s*\{\s*let m=manifest::parse\(&self\.manifest_json\)\?;/);
      assert.match(old(rev,"src-tauri/src/extensions/registry.rs"),/for installed in &self\.packages\s*\{\s*let m=installed\.snapshot\.validate\(\)\?;/);
      assert.ok(old(rev,"src-tauri/src/extensions/registry.rs").includes("registry.validate(self.namespace)?;"));
    }
  }finally{rmSync(tmp,{force:true,recursive:true});}
});
const cargoPath="src-tauri/target/debug/deps/gitdesktop_lib-8ac0acc8c67bd921";
const cargoLine="     Running unittests src/lib.rs ("+cargoPath+")";
test("one exact Cargo libtest observed source path, rejects absolute, foreign, missing or ambiguous target",()=>{
  assert.equal(nativeLibtestPath("finished\n"+cargoLine+"\n"+native("linux")),cargoPath);
  for(const raw of ["",cargoLine+"\n"+cargoLine,cargoLine.replace(cargoPath,"/tmp/foreign"),cargoLine.replace("gitdesktop_lib","other"),cargoLine.replace("src-tauri/","../src-tauri/"),cargoLine+" trailing",cargoLine.replace("8ac0acc8c67bd921","8ac0abc")])assert.throws(()=>nativeLibtestPath(raw));
});
test("Linux ignored three cases require same exact verified app libtest path and before/after SHA and exact names",()=>{
  const raw=["running 3 tests",...PYTHON_IGNORED_ROSTER.map(n=>"test "+n+" ... ok"),"test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 598 filtered out; finished in 0.4s"].join("\n");
  const digest="a".repeat(64)+"  /checkout/"+cargoPath+"\n";
  const r=validatePythonIgnored(raw,cargoPath+"\n",digest,digest);assert.equal(r.passed,3);assert.equal(r.sameAppLibtestReused,true);assert.equal(r.newAppBuild,false);assert.equal(r.providerExecution,false);
  for(const bad of [raw.replace(" ... ok"," ... ignored"),raw.replace("3 passed","2 passed"),raw+"\ntest "+PYTHON_IGNORED_ROSTER[0]+" ... ok",raw.replace(PYTHON_IGNORED_ROSTER[0],"foreign")])assert.throws(()=>validatePythonIgnored(bad,cargoPath,digest,digest));
  for(const pair of [[cargoPath,digest,digest.replace(/^a/,"b")],["/tmp/foreign",digest,digest],[cargoPath,"fake","fake"],[cargoPath,digest.replace(cargoPath,"other"),digest.replace(cargoPath,"other")]])assert.throws(()=>validatePythonIgnored(raw,...pair));
});
