import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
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
test("old jobs unchanged, new matrix only, no package or provider/installed worker launch",()=>{
 const file=".github/workflows/e2e-regression.yml";
 const old=execFileSync("git",["show",PARENT+":"+file],{encoding:"utf8"}),now=readFileSync(file,"utf8");
 const split=w=>{const r=new Map(),matches=[...w.matchAll(/^  ([a-z0-9-]+):\s*$/gm)];for(let i=0;i<matches.length;i++)r.set(matches[i][1],w.slice(matches[i].index,matches[i+1]?.index??w.length).trim());return r;};
 const a=split(old),b=split(now),f="plugin-platform-forward-pi-preview-worker-generation-frontend",n="plugin-platform-forward-pi-preview-worker-generation-native";
 assert.deepEqual([...b.keys()].filter(k=>!a.has(k)).sort(),[f,n].sort());
 for(const [k,v] of a)if(!["plugin-platform-compile-gate","plugin-platform-forward-result"].includes(k))assert.equal(b.get(k),v,k);
 const front=b.get(f),native=b.get(n),z=b.get("plugin-platform-forward-result"),gate=b.get("plugin-platform-compile-gate");
 assert.match(gate,/scope=pi-preview-worker-generation/);assert.match(gate,/workflow_dispatch/);
 for(const name of Object.keys(COMPONENT_ROSTER))assert.ok(front.includes("src/test/"+name));
 assert.match(front,/--noEmit --incremental false/);assert.doesNotMatch(front,/cargo (?:build|run|test)|tauri build|run\.sh (session|queue)/);
 assert.ok(native.includes("os: ubuntu-24.04, platform: linux"));assert.ok(native.includes("os: windows-2025, platform: windows"));assert.ok(native.includes("os: macos-26-intel, platform: macos-intel"));
 assert.equal(native.match(/cargo \+1\.98\.0 test/g).length,1);assert.match(native,/--locked --manifest-path src-tauri\/Cargo.toml --lib/);assert.ok(native.includes('test "${#tests[@]}" -eq 37'));
 assert.doesNotMatch(native,/cargo \+1\.98\.0 (build|run)|tauri build|--worker-v1|docker|run\.sh (session|queue)|plugin-host\/Cargo.toml/);
 assert.ok(z.includes('test "$PI_PREVIEW_FRONTEND" = success'));assert.ok(z.includes('test "$PI_PREVIEW_NATIVE" = success'));
 for(const m of z.matchAll(/^\s+[A-Z_]+: \$\{\{ needs\.[^\r\n]+\.result \}\}$/gm)){
  const k=m[0].trim().split(":")[0]; if(!["GATE","PI_PREVIEW_FRONTEND","PI_PREVIEW_NATIVE"].includes(k)) assert.ok(z.includes('test "$'+k+'" = skipped'),k);
 }
});
