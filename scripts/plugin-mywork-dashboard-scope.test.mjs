import { readHistoricalFixture } from "./plugin-historical-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {pathToFileURL} from "node:url";
import {validateManifestText} from "../packages/plugin-sdk/index.mjs";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,NATIVE_SOURCE_TREE,API_SOURCE_TREE,CLI_SOURCE_TREE,COMPONENT_ROSTER,SDK_ROSTER,nativeRoster,validateScope,validateFrontend,validateNative} from "./plugin-mywork-dashboard-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const obs=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,nativeTree:NATIVE_SOURCE_TREE,apiTree:API_SOURCE_TREE,cliTree:CLI_SOURCE_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const component=()=>({success:true,numTotalTests:112,numPassedTests:112,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
const sdk=()=>[...SDK_ROSTER.map(n=>"✔ "+n+" (1.5ms)"),"ℹ tests 53","ℹ pass 53","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"].join("\n");
const ipc="738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.";
const native=platform=>{const names=nativeRoster(platform),count=names.length;return ["running "+count+" tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. "+count+" passed; 0 failed; 0 ignored; 0 measured; 598 filtered out; finished in 0.5s"].join("\n");};
test("exact My Work mixed scope with all historical SDK/native proof explicitly separate",()=>{
  const r=validateScope(obs(),env);assert.equal(r.scope,MODE);assert.equal(r.priorDashboardPaletteEvidence.runId,52251014801);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.nativeSourceBytesUnchangedFromPrior,false);assert.equal(r.sdkImplementationBytesUnchangedFromPrior,true);assert.equal(r.apiCliSourceBytesUnchangedFromPrior,false);assert.equal(r.expectedFreshSdkCliTests,53);assert.deepEqual(r.expectedFreshNativeTests,{linux:36,windows:34,"macos-intel":36});assert.equal(r.olderSameProfilePreviewDowngradeSupported,false);assert.equal(r.stableSharedProfileDowngradeRequired,true);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign invocation, ancestry, dirty or changed native/API/CLI tree denied",()=>{
  for(const k of Object.keys(env))assert.throws(()=>validateScope(obs(),{...env,[k]:"foreign"}));
  for(const k of ["parent","parentTree","nativeTree","apiTree","cliTree","dirty","head","tree"])assert.throws(()=>validateScope({...obs(),[k]:"foreign"},env));
});
test("exact twenty-two source blobs, modes and workflow plus retained native inputs and SDK implementation",()=>{
  const good=obs(),workflow=".github/workflows/e2e-regression.yml";assert.equal(Object.keys(PINNED_ENTRIES).length,23);
  for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
  assert.throws(()=>validateScope({...good,paths:[...good.paths,"src-tauri/Cargo.toml"]},env));assert.throws(()=>validateScope({...good,paths:good.paths.filter(p=>p!==workflow)},env));assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
  for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("exact fresh 112 component and 53 SDK/CLI cases, IPC census; rejects missing/fake/skip and no provider claim",()=>{
  const r=validateFrontend(component(),ipc,sdk());assert.equal(r.componentTests,112);assert.equal(r.componentSuites,9);assert.equal(r.sdkCliTests,53);assert.equal(r.actualNativeModalCases,0);assert.equal(r.productionAuthority,false);
  for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"],s=>s.testResults[0].assertionResults.push(s.testResults[0].assertionResults[0])]){
    const s=component();mutate(s);assert.throws(()=>validateFrontend(s,ipc,sdk()));
  }
  for(const wrong of [sdk().replace("ℹ pass 53","ℹ pass 52"),sdk().replace("ℹ skipped 0","ℹ skipped 1"),sdk()+ "\n✔ "+SDK_ROSTER[0]+" (1.5ms)",sdk().replace(SDK_ROSTER[0],"foreign"),""])assert.throws(()=>validateFrontend(component(),ipc,wrong));
  for(const wrong of [ipc.replace("738","737"),ipc+"\nextra",""])assert.throws(()=>validateFrontend(component(),wrong,sdk()));
});
test("native exact Linux/Mac36 Windows34 including two new cases, wrong platform, zero or duplicate, skipped and truncated denied",()=>{
  for(const p of ["linux","windows","macos-intel"]){const r=validateNative(p,native(p).replaceAll("\n","\r\n"));assert.equal(r.passed,p==="windows"?34:36);assert.equal(r.productionAuthority,false);assert.equal(r.names.filter(n=>n.includes("mywork_static_dashboard_")).length,2);}
  const good=native("linux");assert.throws(()=>validateNative("windows",good));assert.throws(()=>validateNative("macos",good));
  for(const n of [good.replace("running 36 tests","running 35 tests"),good.replace(" ... ok"," ... ignored"),good+"\ntest "+nativeRoster("linux")[0]+" ... ok",good.replace(nativeRoster("linux")[0],"foreign"),good.replace("36 passed; 0 failed","35 passed; 1 failed"),good.split("\n").slice(0,-1).join("\n")])assert.throws(()=>validateNative("linux",n));
});
test("actual prior pinned SDK rejects new slot while accepting old repo dashboard; current SDK accepts both (native downgrade remains unsupported)",async()=>{
  const files=["packages/plugin-sdk/index.mjs","packages/plugin-api/index.mjs","packages/plugin-api/manifest.schema.json"];
  const tmp=mkdtempSync(join(tmpdir(),"ge-old-sdk-mywork-dashboard-"));
  const old=(p)=>readHistoricalFixture(PARENT,p).toString("utf8");
  try{
    for(const p of files){const path=join(tmp,p);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,old(p));}
    const {validateManifestText:oldValidate}=await import(pathToFileURL(join(tmp,files[0])).href);
    const newSlot=readFileSync(new URL("../examples/plugins/mywork-dashboard/manifest.json",import.meta.url),"utf8");
    const oldSlot=old("examples/plugins/repo-dashboard/manifest.json");
    for(const appVersion of ["0.14.0","0.15.111"]){const opts={appVersion};assert.equal(oldValidate(oldSlot,opts).ok,true);assert.equal(oldValidate(newSlot,opts).ok,false);assert.ok(oldValidate(newSlot,opts).issues.some(i=>i.code==="invalid-literal"&&i.path==="$.contributes.views[0].location"));assert.equal(validateManifestText(newSlot,opts).ok,true);assert.equal(validateManifestText(oldSlot,opts).ok,true);}
    // Static, prior exact source chain explains failure of the whole v1 registry,
    // not an actual old native executable or a claim of supported rollback.
    assert.ok(old("src-tauri/src/extensions/manifest.rs").includes('v.location!="repo.tab"'));
    assert.match(old("src-tauri/src/extensions/package.rs"),/pub fn validate\(&self\)->Result<manifest::Manifest>\s*\{\s*let m=manifest::parse\(&self\.manifest_json\)\?;/);
    assert.match(old("src-tauri/src/extensions/registry.rs"),/for installed in &self\.packages\s*\{\s*let m=installed\.snapshot\.validate\(\)\?;/);
    assert.ok(old("src-tauri/src/extensions/registry.rs").includes("registry.validate(self.namespace)?;"));
  }finally{rmSync(tmp,{force:true,recursive:true});}
});
