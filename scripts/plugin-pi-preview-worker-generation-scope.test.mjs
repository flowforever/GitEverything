import assert from "node:assert/strict";
import {test} from "node:test";
import {PI_PINS,WORKER_PINS,PINS,GUARDS,UNCHANGED,PARENT,PARENT_TREE,COMPONENT_ROSTER,nativeRoster,validateScope,validateNative,validateFrontend} from "./plugin-pi-preview-worker-generation-scope.mjs";

const e={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"1".repeat(40),GITHUB_WORKFLOW_SHA:"1".repeat(40)};
const obs=()=>({head:e.GITHUB_SHA,tree:"2".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:Object.keys(PINS).concat(GUARDS),entries:{...PINS,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+"3".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact Pi and Worker reviewed disjoint paths and locks; no host execution grant",()=>{
 const r=validateScope(obs(),e);assert.equal(r.frontendTests,95);assert.deepEqual(r.expectedNative,{linux:37,windows:7,macosIntel:7});
 assert.equal(r.nativeLibraryBuilds,3);assert.equal(r.appPackageBuilds,0);assert.equal(r.productionAuthority,false);assert.equal(r.providerLaunch,false);assert.equal(r.installedWorkerLaunch,false);
 assert.equal(Object.keys(PI_PINS).filter(p=>Object.hasOwn(WORKER_PINS,p)).length,0);
 for(const mutate of [
  o=>o.paths.push("src-tauri/src/lib.rs"),
  o=>o.paths.pop(),
  o=>o.parent="0".repeat(40),
  o=>o.parentTree="0".repeat(40),
  o=>o.unchanged["src-tauri/Cargo.lock"]="0".repeat(40),
  o=>o.unchanged["plugin-host"]="0".repeat(40),
  o=>o.entries[Object.keys(WORKER_PINS)[0]]="wrong",
  o=>o.entries[Object.keys(PI_PINS)[0]]="wrong",
  o=>o.entries[".github/workflows/e2e-regression.yml"]="wrong",
  o=>o.entries[GUARDS[0]]=o.entries[GUARDS[0]].replace("100644","100755"),
  o=>o.dirty=" M source"
 ]){const x=obs();mutate(x);assert.throws(()=>validateScope(x,e));}
 for(const x of [{PROFILE:"daily"},{GITHUB_EVENT_NAME:"pull_request"},{GITHUB_REPOSITORY_ID:"0"},{GITHUB_WORKFLOW_SHA:"0".repeat(40)},{GITHUB_WORKFLOW_REF:"wrong"},{RUNNER_ENVIRONMENT:"self-hosted"}])assert.throws(()=>validateScope(obs(),{...e,...x}));
});
test("one exact native libtest receipt per platform; fixed synthetic Worker reports only on Linux",()=>{
 assert.throws(()=>nativeRoster("macos-arm64"));
 for(const platform of ["linux","windows","macos-intel"]){
  const names=nativeRoster(platform),n=names.length;
  assert.equal(n,platform==="linux"?37:7);
  const rows=["running "+n+" tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. "+n+" passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];
  const r=validateNative(platform,rows.join("\n"));assert.equal(r.passed,n);assert.equal(r.fixedWorkerRegressionTests,platform==="linux"?30:0);assert.equal(r.installedWorkerLaunch,false);
  for(const raw of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l)])
    assert.throws(()=>validateNative(platform,raw.join("\n")));
  assert.throws(()=>validateNative(platform,rows.join("\n")+"\nrunning 1 test\ntest foreign ... ok"));
 }
});
test("exact 95 distinct test titles across 10 suites and strict app/test TSC receipts",()=>{
 const report={success:true,numTotalTests:95,numPassedTests:95,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,titles])=>({name,status:"passed",assertionResults:titles.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))};
 const a="Application TypeScript: PASS",b="Test TypeScript: PASS";
 const r=validateFrontend(report,a,b);assert.equal(r.frontendTests,95);assert.equal(r.providerExecutionAuthorized,false);
 for(const mutate of [o=>o.testResults.pop(),o=>o.testResults[1]=structuredClone(o.testResults[0]),o=>o.testResults[0].assertionResults[0].status="skipped",o=>o.testResults[0].assertionResults[0].fullName="foreign",o=>o.testResults[0].assertionResults[0].failureMessages=["error"],o=>o.numPendingTests=1]){const x=structuredClone(report);mutate(x);assert.throws(()=>validateFrontend(x,a,b));}
 assert.throws(()=>validateFrontend(report,"",b));assert.throws(()=>validateFrontend(report,a,""));
});
// Original experimental workflow assertion archived in test/fixtures/plugin-historical-experiment-archive.json.
