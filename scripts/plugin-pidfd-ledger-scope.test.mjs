import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {PINS,UNCHANGED,PARENT,PARENT_TREE,SDK_NAMES,nativeRoster,validateScope,validateNative,validateTap,validateSdk} from "./plugin-pidfd-ledger-scope.mjs";
const e={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"1".repeat(40)};
const guards=["scripts/plugin-pidfd-ledger-scope.mjs","scripts/plugin-pidfd-ledger-scope.test.mjs"];
const obs=()=>({head:e.GITHUB_SHA,tree:"2".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:Object.keys(PINS).concat(guards),entries:{...PINS,...Object.fromEntries(guards.map(p=>[p,"100644 blob "+"3".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact direct parent, source blobs, old authority and paths",()=>{
 const r=validateScope(obs(),e);assert.equal(r.expectedLinuxNativeTests,10);assert.equal(r.expectedReferenceTests,28);assert.equal(r.productionAuthority,false);
 for(const change of [x=>x.paths.push("src/lib/agent.ts"),x=>x.parent="0".repeat(40),x=>x.unchanged["src"]="0".repeat(40),x=>x.entries[Object.keys(PINS)[0]]="wrong",x=>x.dirty=" M source"]){const y=obs();change(y);assert.throws(()=>validateScope(y,e));}
 assert.throws(()=>validateScope(obs(),{...e,PROFILE:"daily"}));
});
test("exact Linux roster 7 new + 3 previously relevant; no helper positive",()=>{
 const names=nativeRoster("linux");assert.equal(names.length,10);assert.equal(names.filter(n=>n.includes("::pidfd_supervisor_")).length,3);assert.ok(!names.some(n=>n.includes("fixed_child_waits_for_pipe")));assert.throws(()=>nativeRoster("windows"));
 const rows=["running 10 tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. 10 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];
 assert.equal(validateNative("linux",rows.join("\n")).passed,10);
 for(const raw of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l)])assert.throws(()=>validateNative("linux",raw.join("\n")));
});
test("exact 14 tests per reference, fail closed on skips foreign or duplicate",()=>{
 for(const name of ["neutral","exclusive"]){const rows=[...SDK_NAMES[name].map((n,i)=>"ok "+(i+1)+" - "+n),"1..14","# tests 14","# suites 0","# pass 14","# fail 0","# cancelled 0","# skipped 0","# todo 0"];assert.equal(validateTap(name,rows.join("\n")),14);
 for(const r of [rows.slice(1),rows.concat(rows[0]),rows.map((l,i)=>i===0?l.replace("ok","not ok"):l),rows.map(l=>l==="# skipped 0"?"# skipped 1":l)])assert.throws(()=>validateTap(name,r.join("\n")));}
 assert.throws(()=>validateSdk("","",{}, ""));
});
test("only two new exact scoped jobs; old lanes skipped and no Pi/product run",()=>{
 const root=execFileSync("git",["rev-parse","--show-toplevel"],{encoding:"utf8"}).trim(),w=readFileSync(root+"/.github/workflows/e2e-regression.yml","utf8");
 const n=w.split("  plugin-platform-forward-pidfd-native:\n")[1].split("  plugin-platform-forward-lifecycle-ledger-reference:\n")[0];
 const p=w.split("  plugin-platform-forward-lifecycle-ledger-reference:\n")[1].split("  plugin-platform-forward-result:\n")[0];
 assert.equal(n.match(/cargo \+1\.98\.0 test/g).length,1);assert.match(n,/GE_INTERNAL_PIDFD_FIXED_CHILD/);assert.doesNotMatch(n,/matrix:|tauri build|cargo \+1\.98\.0 build|plugin-host\/Cargo.toml|sysctl/);
 assert.match(p,/plugin-pidfd-ledger-prior.py/);assert.match(p,/harness-exclusive-pi-queue-replay.mjs/);assert.match(p,/--ignore-scripts/);assert.doesNotMatch(p,/run.sh (all|stream|idle|session|queue)|cargo |tauri build/);
 const z=w.split("  plugin-platform-forward-result:\n")[1];for(const name of ["SEALED_IMAGE","PI_LIFECYCLE","PI_OFFICIAL","WORKTREE_PRODUCER","WORKTREE_CONSUMER","DYNAMIC_NATIVE","DYNAMIC_FRONTEND","INVOCATION_NATIVE","INVOCATION_FRONTEND"])assert.ok(z.includes('test "$'+name+'" = skipped'));
 assert.ok(z.includes('test "$PIDFD_NATIVE" = success'));assert.ok(z.includes('test "$LIFECYCLE_LEDGER" = success'));
});
