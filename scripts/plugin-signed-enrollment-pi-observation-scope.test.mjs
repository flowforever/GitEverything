import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {TRUST_PINS,PI_PINS,PINS,GUARDS,UNCHANGED,PARENT,PARENT_TREE,REVIEWED_GROUP,REVIEWED_GROUP_TREE,REVIEWED_REPAIR_PINS,MODE,NATIVE_COUNTS,nativeRoster,validateScope,validateNative,validateFrontend,COMPONENT_ROSTER} from "./plugin-signed-enrollment-pi-observation-scope.mjs";
const e={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",
  GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",
  GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"1".repeat(40),GITHUB_WORKFLOW_SHA:"1".repeat(40)};
const observation=()=>({head:e.GITHUB_SHA,tree:"2".repeat(40),parent:REVIEWED_GROUP,parentTree:REVIEWED_GROUP_TREE,reviewedParent:PARENT,reviewedParentTree:PARENT_TREE,repairPaths:Object.keys(REVIEWED_REPAIR_PINS),reviewedRepairEntries:{...REVIEWED_REPAIR_PINS},repairSourceOnly:true,dirty:"",
  paths:Object.keys(PINS).concat(GUARDS),entries:{...PINS,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+"3".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact Trust and Pi pins, direct base and full file/tree locks; no execution authority",()=>{
  const r=validateScope(observation(),e);
  assert.deepEqual(r.expectedNative,{linux:NATIVE_COUNTS.linux,windows:NATIVE_COUNTS.windows,macosIntel:NATIVE_COUNTS["macos-intel"]});
  assert.equal(r.nativeLibraryBuilds,3);assert.equal(r.appPackageBuilds,0);assert.equal(r.productionAuthority,false);
  assert.equal(r.productionTrustConfigured,false);assert.equal(r.installedWorkerLaunch,false);assert.equal(r.providerLaunch,false);
  assert.equal(Object.keys(TRUST_PINS).filter(p=>Object.hasOwn(PI_PINS,p)).length,0);
  for(const mutate of [
    o=>o.paths.push("unexpected-file"),
    o=>o.paths.pop(),o=>o.repairPaths.push("unexpected"),o=>o.repairPaths.pop(),o=>o.reviewedParent="wrong",o=>o.reviewedParentTree="wrong",o=>o.reviewedRepairEntries[Object.keys(REVIEWED_REPAIR_PINS)[0]]="wrong",o=>o.repairSourceOnly=false,o=>o.parent="0".repeat(40),o=>o.parentTree="0".repeat(40),o=>o.head="0".repeat(40),
    o=>o.unchanged["src-tauri/Cargo.lock"]="wrong",o=>o.unchanged["plugin-host"]="wrong",
    o=>o.unchanged["scripts/plugin-pi-preview-worker-generation-scope.mjs"]="wrong",
    o=>o.entries[Object.keys(TRUST_PINS)[0]]="wrong",o=>o.entries[".github/workflows/e2e-regression.yml"]="wrong",
    o=>o.entries[GUARDS[0]]=o.entries[GUARDS[0]].replace("100644","100755"),o=>o.dirty=" M source"
  ]){const x=observation();mutate(x);assert.throws(()=>validateScope(x,e));}
  for(const x of [{PROFILE:"daily"},{GITHUB_EVENT_NAME:"pull_request"},{GITHUB_REPOSITORY_ID:"0"},{GITHUB_WORKFLOW_SHA:"0".repeat(40)},
    {GITHUB_WORKFLOW_REF:"wrong"},{RUNNER_ENVIRONMENT:"self-hosted"}])assert.throws(()=>validateScope(observation(),{...e,...x}));
  for(const p of Object.keys(PI_PINS)){const o=observation();o.entries[p]="wrong";assert.throws(()=>validateScope(o,e));}
});
test("one exact native library receipt on each supported platform, refuses missing and foreign results",()=>{
  assert.throws(()=>nativeRoster("macos-arm64"));
  for(const platform of ["linux","windows","macos-intel"]){
    const names=nativeRoster(platform),n=names.length;
    const rows=["running "+n+" tests",...names.map(name=>"test "+name+" ... ok"),"test result: ok. "+n+" passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];
    const r=validateNative(platform,rows.join("\n"));assert.equal(r.passed,n);assert.equal(r.enrollmentTests,7);
    assert.equal(r.directProvenance,2);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
    for(const bad of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l),rows.slice(0,-1)])
      assert.throws(()=>validateNative(platform,bad.join("\n")));
    assert.throws(()=>validateNative(platform,rows.join("\n")+"\nrunning 1 test\ntest foreign ... ok"));
  }
});
test("all old jobs unchanged except forward gate and aggregate; exactly one new frontend lane and native matrix, no app or Worker build",()=>{
  const file=".github/workflows/e2e-regression.yml";
  const old=execFileSync("git",["show",PARENT+":"+file],{encoding:"utf8"}),now=readFileSync(file,"utf8");
  const split=w=>{const r=new Map(),ms=[...w.matchAll(/^  ([a-z0-9-]+):\s*$/gm)];for(let i=0;i<ms.length;i++)r.set(ms[i][1],w.slice(ms[i].index,ms[i+1]?.index??w.length).trim());return r;};
  const a=split(old),b=split(now),n="plugin-platform-forward-signed-enrollment-pi-observation";
  const f=n+"-frontend";
  assert.deepEqual([...b.keys()].filter(k=>!a.has(k)),[f,n]);
  for(const [k,v] of a)if(!["plugin-platform-compile-gate","plugin-platform-forward-result"].includes(k))assert.equal(b.get(k),v,k);
  const native=b.get(n),z=b.get("plugin-platform-forward-result"),gate=b.get("plugin-platform-compile-gate");
  assert.ok(gate.includes("scope="+MODE));assert.match(gate,/workflow_dispatch/);assert.match(gate,/refactor-baseline/);
  assert.ok(native.includes("os: ubuntu-24.04, platform: linux"));assert.ok(native.includes("os: windows-2025, platform: windows"));
  assert.ok(native.includes("os: macos-26-intel, platform: macos-intel"));
  assert.equal(native.match(/cargo \+1\.98\.0 test/g).length,1);assert.match(native,/--locked --manifest-path src-tauri\/Cargo.toml --lib/);
  for(const count of new Set(Object.values(NATIVE_COUNTS)))assert.ok(native.includes('test "${#tests[@]}" -eq '+count),count);
  assert.doesNotMatch(native,/cargo \+1\.98\.0 (build|run)|tauri build|--worker-v1|docker|run\.sh (session|queue)|plugin-host\/Cargo.toml|pnpm install/);
  assert.ok(z.includes('test "$SIGNED_ENROLLMENT_NATIVE" = success'));
  assert.ok(z.includes('test "$SIGNED_ENROLLMENT_PI_FRONTEND" = success'));
  assert.match(b.get(f),/--testNamePattern="\^\(Curated native Harness catalog in actual Extensions Settings\|Native Pi executable observation\) "/);
  assert.match(b.get(f),/tsconfig.app.json --noEmit/);assert.match(b.get(f),/tsconfig.test.json --noEmit/);
  assert.doesNotMatch(b.get(f),/tauri build|cargo build|cargo run|npm run build|pnpm (run )?build/);
  for(const m of z.matchAll(/^\s+[A-Z_]+: \$\{\{ needs\.[^\r\n]+\.result \}\}$/gm)){
    const k=m[0].trim().split(":")[0];if(!["GATE","SIGNED_ENROLLMENT_NATIVE","SIGNED_ENROLLMENT_PI_FRONTEND"].includes(k))assert.ok(z.includes('test "$'+k+'" = skipped'),k);
  }
});

test("exact selected frontend and explicitly excluded titles; no TSC or receipt spoof",()=>{
 const make=()=>({success:true,numTotalTests:44,numPassedTests:18,numFailedTests:0,numPendingTests:26,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,r])=>({name:"/tmp/"+name,status:"passed",assertionResults:Object.entries(r).flatMap(([status,titles])=>titles.map(fullName=>({status,fullName,failureMessages:[]})))}))});
 const app="Application TypeScript: PASS",ts="Test TypeScript: PASS";
 const r=validateFrontend(make(),app,ts);assert.equal(r.frontendTests,18);assert.equal(r.frontendExplicitlyExcluded,26);
 for(const mutate of [x=>x.numPassedTests=19,x=>x.testResults[0].assertionResults[0].status="skipped",x=>x.testResults[0].assertionResults[0].fullName="other",x=>x.testResults[0].assertionResults.pop(),x=>x.testResults[0].assertionResults[0].failureMessages.push("err"),x=>x.testResults.pop()]){const x=make();mutate(x);assert.throws(()=>validateFrontend(x,app,ts));}
 assert.throws(()=>validateFrontend(make(),"not passed",ts));
});
