import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { BASE,TREE,MODE,GUARD,PINS,SDK_TITLES,FRONTEND,nativeRoster,validateScope,validateNative,validateFrontend,validateSdk } from "./plugin-theme-sdk-scope.mjs";
const sha="1".repeat(40),env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha,GITHUB_WORKFLOW_SHA:sha};
const observation=()=>({head:sha,tree:"2".repeat(40),parent:BASE,parentTree:TREE,dirty:"",paths:[...Object.keys(PINS),GUARD],entries:{...PINS,[GUARD]:"100644 blob "+"3".repeat(40)+"\t"+GUARD}});
test("exact actual merged source, path, byte and hosted route guard",()=>{
 const r=validateScope(observation(),env);assert.equal(r.originalBaseTree,TREE);assert.equal(r.parentTree,TREE);assert.equal(r.sdkTests,90);assert.equal(r.frontendTests,77);assert.deepEqual(r.expectedNative,{linux:13,windows:12,macosIntel:13});assert.equal(r.productionAuthority,false);assert.equal(r.pluginRuntimeLaunch,false);
 for(const f of [o=>o.parent="0".repeat(40),o=>o.parentTree="0".repeat(40),o=>o.paths.push("src-tauri/Cargo.lock"),o=>o.paths.pop(),o=>o.entries[Object.keys(PINS)[0]]="wrong",o=>o.entries[GUARD]=o.entries[GUARD].replace("100644","100755"),o=>o.dirty=" M source"]){const o=observation();f(o);assert.throws(()=>validateScope(o,env));}
 for(const key of Object.keys(env))assert.throws(()=>validateScope(observation(),{...env,[key]:"wrong"}));
});
test("native exact platform-specific resource and registry test roster, no false result",()=>{
 for(const [p,n] of [["linux",13],["windows",12],["macos-intel",13]]){const names=nativeRoster(p);assert.equal(names.length,n);const rows=["running "+n+" tests",...names.map(x=>"test "+x+" ... ok"),"test result: ok. "+n+" passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];assert.equal(validateNative(p,rows.join("\n")).passed,n);for(const bad of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l)])assert.throws(()=>validateNative(p,bad.join("\n")));for(const name of names){const [,module,,fn]=name.split("::");const source=readFileSync("src-tauri/src/extensions/"+module+".rs","utf8");assert.match(source,new RegExp("\\bfn "+fn+"\\s*\\("));}}
 assert.throws(()=>nativeRoster("macos-arm64"));
});
test("exact all 77 actual frontend titles, no skips and strict TSC",()=>{
 const make=()=>({success:true,numTotalTests:77,numPassedTests:77,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(FRONTEND).map(([name,titles])=>({name:"/tmp/"+name,status:"passed",assertionResults:titles.map(fullName=>({status:"passed",fullName,failureMessages:[]}))}))});
 const app="Application TypeScript: PASS",ts="Test TypeScript: PASS";assert.equal(validateFrontend(make(),app,ts).frontendTests,77);
 for(const f of [r=>r.numPassedTests=76,r=>r.testResults[0].assertionResults.pop(),r=>r.testResults[1].assertionResults[0].fullName="fake",r=>r.testResults[0].assertionResults[0].status="skipped",r=>r.testResults.pop()]){const r=make();f(r);assert.throws(()=>validateFrontend(r,app,ts));}assert.throws(()=>validateFrontend(make(),"bad",ts));
});
test("exact 87 existing SDK tests plus three theme resource checks, no missing or skipped checks",()=>{
 const rows=[...SDK_TITLES.map((n,i)=>`ok ${i+1} - ${n}`),"1..90","# tests 90","# suites 0","# pass 90","# fail 0","# cancelled 0","# skipped 0","# todo 0"];
 assert.equal(validateSdk(rows.join("\n")).sdkTests,90);for(const bad of [rows.slice(1),rows.concat(rows[0]),rows.map((l,i)=>i===0?"not ok 1 - foreign":l),rows.map((l,i)=>i===0?l+" # SKIP":l),rows.map(l=>l==="# pass 90"?"# pass 89":l)])assert.throws(()=>validateSdk(bad.join("\n")));
});
test("previous workflow jobs preserved, exact isolated new lanes and aggregate",()=>{
 const file=".github/workflows/e2e-regression.yml",old=execFileSync("git",["show",BASE+":"+file],{encoding:"utf8"}),now=readFileSync(file,"utf8");
 const split=w=>{const r=new Map(),ms=[...w.matchAll(/^  ([a-z0-9-]+):\s*$/gm)];for(let i=0;i<ms.length;i++)r.set(ms[i][1],w.slice(ms[i].index,ms[i+1]?.index??w.length).trim());return r;};const a=split(old),b=split(now),n="plugin-platform-forward-theme-sdk",f=n+"-frontend",z=n+"-result";
 assert.deepEqual([...b.keys()].filter(k=>!a.has(k)),[f,n,z]);
 for(const [k,v] of a){if(k==="plugin-platform-compile-gate")continue;if(k==="plugin-platform-forward-result"){assert.equal(b.get(k),v.replace("validation_scope != 'opencode-sdk-observation'","validation_scope != 'opencode-sdk-observation' && needs.plugin-platform-compile-gate.outputs.validation_scope != 'theme-sdk-resources'"));continue;}assert.equal(b.get(k),v,k);}
 const gate=b.get("plugin-platform-compile-gate"),front=b.get(f),native=b.get(n),aggregate=b.get(z);assert.match(gate,/workflow_dispatch/);assert.match(gate,/refactor-baseline/);assert.ok(gate.includes(BASE));assert.ok(gate.includes("scope=opencode-sdk-observation"));assert.ok(gate.includes("scope=signed-enrollment-pi-observation"));assert.ok(gate.includes("scope="+MODE));
 assert.match(front,/node --test --test-reporter=tap packages\/plugin-sdk\/\*\.test\.mjs scripts\/plugin-theme-resource\.test\.mjs/);assert.match(front,/744 command\(s\)/);assert.match(front,/tsconfig.app.json --noEmit/);assert.match(front,/tsconfig.test.json --noEmit/);
 assert.equal(native.match(/cargo \+1\.98\.0 test/g).length,1);assert.match(native,/--locked --manifest-path src-tauri\/Cargo.toml --lib/);assert.ok(native.includes('test "${#tests[@]}" -eq 13'));assert.ok(native.includes('test "${#tests[@]}" -eq 12'));assert.match(native,/os: ubuntu-24.04, platform: linux/);assert.match(native,/os: windows-2025, platform: windows/);assert.match(native,/os: macos-26-intel, platform: macos-intel/);
 assert.doesNotMatch(front+native,/tauri build|cargo \+1\.98\.0 (build|run)|--worker-v1|plugin-host\/Cargo.toml|npm publish|pnpm (run )?build/);
 for(const m of aggregate.matchAll(/^\s+[A-Z_]+: \$\{\{ needs\.[^\r\n]+\.result \}\}$/gm)){const k=m[0].trim().split(":")[0];assert.ok(aggregate.includes('test "$'+k+'" = '+(["GATE","THEME_FRONTEND","THEME_NATIVE"].includes(k)?"success":"skipped")),k);}
 for(const k of ["plugin-platform-forward-result","plugin-platform-forward-opencode-sdk-observation-result"])assert.ok(aggregate.includes("needs."+k+".result"));
});
