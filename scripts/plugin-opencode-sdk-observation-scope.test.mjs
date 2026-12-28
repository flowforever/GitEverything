import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { BASE,TREE,MODE,GUARD,PINS,SDK_TITLES,FRONTEND,nativeRoster,validateScope,validateNative,validateFrontend,validateSdk } from "./plugin-opencode-sdk-observation-scope.mjs";
const sha="1".repeat(40),env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha,GITHUB_WORKFLOW_SHA:sha};
const observation=()=>({head:sha,tree:"2".repeat(40),parent:BASE,parentTree:TREE,dirty:"",paths:[...Object.keys(PINS),GUARD],entries:{...PINS,[GUARD]:"100644 blob "+"3".repeat(40)+"\t"+GUARD}});
test("exact source, path, byte and hosted route guard",()=>{
 const r=validateScope(observation(),env);assert.equal(r.sdkTests,87);assert.equal(r.frontendTests,19);assert.equal(r.expectedNative.linux,28);assert.equal(r.productionAuthority,false);
 for(const f of [o=>o.parent="0".repeat(40),o=>o.parentTree="0".repeat(40),o=>o.paths.push("src-tauri/Cargo.lock"),o=>o.paths.pop(),o=>o.entries[Object.keys(PINS)[0]]="wrong",o=>o.entries[GUARD]=o.entries[GUARD].replace("100644","100755"),o=>o.dirty=" M source"]){const o=observation();f(o);assert.throws(()=>validateScope(o,env));}
 for(const key of Object.keys(env)){assert.throws(()=>validateScope(observation(),{...env,[key]:"wrong"}));}
});
test("native exact 25 retained plus three OpenCode, no false result",()=>{
 for(const p of ["linux","windows","macos-intel"]){const names=nativeRoster(p);assert.equal(names.length,28);const rows=["running 28 tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. 28 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];assert.equal(validateNative(p,rows.join("\n")).passed,28);for(const bad of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l)])assert.throws(()=>validateNative(p,bad.join("\n")));}
 assert.throws(()=>nativeRoster("macos-arm64"));
});
test("exact 19 selected and 26 excluded frontend titles, strict TSC",()=>{
 const make=()=>({success:true,numTotalTests:45,numPassedTests:19,numFailedTests:0,numPendingTests:26,numTodoTests:0,testResults:Object.entries(FRONTEND).map(([name,r])=>({name:"/tmp/"+name,status:"passed",assertionResults:Object.entries(r).flatMap(([status,titles])=>titles.map(fullName=>({status,fullName,failureMessages:[]})))}))});
 const app="Application TypeScript: PASS",ts="Test TypeScript: PASS";assert.equal(validateFrontend(make(),app,ts).frontendTests,19);
 for(const f of [r=>r.numPassedTests=18,r=>r.testResults[0].assertionResults.pop(),r=>r.testResults[1].assertionResults[0].fullName="fake",r=>r.testResults[0].assertionResults[0].status="skipped",r=>r.testResults.pop()]){const r=make();f(r);assert.throws(()=>validateFrontend(r,app,ts));}assert.throws(()=>validateFrontend(make(),"bad",ts));
});
test("exact all 87 SDK titles and summary; no missing, foreign or skipped checks",()=>{
 const rows=[...SDK_TITLES.map((n,i)=>`ok ${i+1} - ${n}`),"1..87","# tests 87","# suites 0","# pass 87","# fail 0","# cancelled 0","# skipped 0","# todo 0"];
 assert.equal(validateSdk(rows.join("\n")).sdkTests,87);for(const bad of [rows.slice(1),rows.concat(rows[0]),rows.map((l,i)=>i===0?"not ok 1 - foreign":l),rows.map((l,i)=>i===0?l+" # SKIP":l),rows.map(l=>l==="# pass 87"?"# pass 86":l)])assert.throws(()=>validateSdk(bad.join("\n")));
});
test("previous workflow jobs preserved, exact isolated new lanes and aggregate",()=>{
 const file=".github/workflows/e2e-regression.yml",old=execFileSync("git",["show",BASE+":"+file],{encoding:"utf8"}),now=readFileSync(file,"utf8");
 const split=w=>{const r=new Map(),ms=[...w.matchAll(/^  ([a-z0-9-]+):\s*$/gm)];for(let i=0;i<ms.length;i++)r.set(ms[i][1],w.slice(ms[i].index,ms[i+1]?.index??w.length).trim());return r;};const a=split(old),b=split(now),n="plugin-platform-forward-opencode-sdk-observation",f=n+"-frontend",z=n+"-result";
 assert.deepEqual([...b.keys()].filter(k=>!a.has(k)),[f,n,z]);for(const [k,v] of a){if(k==="plugin-platform-compile-gate")continue;if(k==="plugin-platform-forward-result"){assert.equal(b.get(k),v.replace("    if: always() && github.ref == 'refs/heads/test/plugin-platform-v1.1-compile'","    if: always() && github.ref == 'refs/heads/test/plugin-platform-v1.1-compile' && needs.plugin-platform-compile-gate.outputs.validation_scope != 'opencode-sdk-observation'"));continue;}assert.equal(b.get(k),v,k);}
 const front=b.get(f),native=b.get(n),aggregate=b.get(z),gate=b.get("plugin-platform-compile-gate");assert.match(gate,/workflow_dispatch/);assert.match(gate,/refactor-baseline/);assert.ok(gate.includes(BASE));assert.ok(gate.includes("scope=signed-enrollment-pi-observation"));assert.ok(gate.includes("scope="+MODE));
 assert.match(front,/node --test --test-reporter=tap packages\/plugin-sdk\/\*\.test\.mjs/);assert.match(front,/Native OpenCode executable observation/);assert.match(front,/744 command\(s\)/);assert.match(front,/tsconfig.app.json --noEmit/);assert.match(front,/tsconfig.test.json --noEmit/);
 assert.equal(native.match(/cargo \+1\.98\.0 test/g).length,1);assert.match(native,/--locked --manifest-path src-tauri\/Cargo.toml --lib/);assert.ok(native.includes('test "${#tests[@]}" -eq 28'));assert.match(native,/os: ubuntu-24.04, platform: linux/);assert.match(native,/os: windows-2025, platform: windows/);assert.match(native,/os: macos-26-intel, platform: macos-intel/);
 assert.doesNotMatch(front+native,/tauri build|cargo \+1\.98\.0 (build|run)|--worker-v1|plugin-host\/Cargo.toml|npm publish|pnpm (run )?build/);
 for(const m of aggregate.matchAll(/^\s+[A-Z_]+: \$\{\{ needs\.[^\r\n]+\.result \}\}$/gm)){const k=m[0].trim().split(":")[0];assert.ok(aggregate.includes('test "$'+k+'" = '+(["GATE","OPENCODE_SDK_FRONTEND","OPENCODE_NATIVE"].includes(k)?"success":"skipped")),k);}
});
