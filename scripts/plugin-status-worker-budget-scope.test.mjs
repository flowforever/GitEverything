import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {PINS,UNCHANGED,PARENT,PARENT_TREE,COMPONENT_ROSTER,nativeRoster,validateScope,validateNative,validateFrontend} from "./plugin-status-worker-budget-scope.mjs";
const e={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"1".repeat(40)};
const guards=["scripts/plugin-status-worker-budget-scope.mjs","scripts/plugin-status-worker-budget-scope.test.mjs"];
const obs=()=>({head:e.GITHUB_SHA,tree:"2".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:Object.keys(PINS).concat(guards),entries:{...PINS,...Object.fromEntries(guards.map(p=>[p,"100644 blob "+"3".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact reviewed paths, no app native, provider or installed worker change",()=>{
 const r=validateScope(obs(),e);assert.equal(r.expectedFrontendTests,10);assert.equal(r.expectedStandaloneComponentTests,4);assert.equal(r.appNativeBuilds,0);assert.equal(r.productionAuthority,false);
 for(const change of [o=>o.paths.push("src-tauri/src/lib.rs"),o=>o.parent="0".repeat(40),o=>o.unchanged["plugin-host/Cargo.lock"]="0".repeat(40),o=>o.entries[Object.keys(PINS)[0]]="wrong",o=>o.dirty=" M source"]){const x=obs();change(x);assert.throws(()=>validateScope(x,e));}
 assert.throws(()=>validateScope(obs(),{...e,PROFILE:"daily"}));
});
test("four exact standalone in-process synthetic component tests, reject extras or skips",()=>{
 const names=nativeRoster("linux");assert.equal(names.length,4);assert.throws(()=>nativeRoster("windows"));
 const rows=["running 4 tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];
 assert.equal(validateNative("linux",rows.join("\n")).passed,4);
 for(const raw of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l)])assert.throws(()=>validateNative("linux",raw.join("\n")));
});
test("exact ten named component results and both strict TypeScript receipts",()=>{
 const report={success:true,numTotalTests:10,numPassedTests:10,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,titles])=>({name,status:"passed",assertionResults:titles.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))};
 const app="Application TypeScript: PASS",ts="Test TypeScript: PASS";
 assert.equal(validateFrontend(report,app,ts).frontendTests,10);
 for(const mutate of [x=>x.testResults.pop(),x=>x.testResults[0].assertionResults[0].status="skipped",x=>x.testResults[0].assertionResults[0].fullName="foreign",x=>x.testResults[0].assertionResults[0].failureMessages=["error"]]){const y=structuredClone(report);mutate(y);assert.throws(()=>validateFrontend(y,app,ts));}
 assert.throws(()=>validateFrontend(report,"",ts));assert.throws(()=>validateFrontend(report,app,""));
});
test("only two new exact jobs, standalone Cargo library not App or worker process",()=>{
 const root=execFileSync("git",["rev-parse","--show-toplevel"],{encoding:"utf8"}).trim(),w=readFileSync(root+"/.github/workflows/e2e-regression.yml","utf8");
 const f=w.split("  plugin-platform-forward-status-worker-budget-frontend:\n")[1].split("  plugin-platform-forward-worker-component-budget:\n")[0];
 const n=w.split("  plugin-platform-forward-worker-component-budget:\n")[1].split("  plugin-platform-forward-result:\n")[0];
 assert.match(f,/agent-session-metadata.test.tsx src\/test\/agent-provider-adapter.test.tsx/);assert.doesNotMatch(f,/cargo |tauri build|run.sh (session|queue)/);
 assert.equal(n.match(/cargo \+1\.98\.0 test/g).length,1);assert.match(n,/--locked --manifest-path plugin-host\/Cargo.toml --lib/);assert.doesNotMatch(n,/src-tauri\/Cargo.toml|cargo \+1\.98\.0 (build|run)|tauri build|--worker-v1|docker|run.sh (session|queue)/);
 const z=w.split("  plugin-platform-forward-result:\n")[1];for(const name of ["PIDFD_NATIVE","LIFECYCLE_LEDGER","SEALED_IMAGE","PI_LIFECYCLE","PI_OFFICIAL","WORKTREE_PRODUCER","WORKTREE_CONSUMER","INVOCATION_NATIVE","INVOCATION_FRONTEND","RUST_CONFINED_WORKER"])assert.ok(z.includes('test "$'+name+'" = skipped'));
 assert.ok(z.includes('test "$STATUS_FRONTEND" = success'));assert.ok(z.includes('test "$COMPONENT_BUDGET" = success'));
});
