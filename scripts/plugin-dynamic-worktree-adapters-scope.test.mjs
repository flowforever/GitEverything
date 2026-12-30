import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {PARENT,PARENT_TREE,MODE,GUARDS,PRIOR,PINNED_ENTRIES,DELETED,UNCHANGED,TREES,COMPONENT_ROSTER,COMPONENT_FILES,SDK_ROSTER,SDK_COUNT,nativeRoster,validateScope,validateFrontend,validateNative} from "./plugin-dynamic-worktree-adapters-scope.mjs";
const sha="a".repeat(40), env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const obs=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...DELETED,...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(DELETED.map(p=>[p,""])),...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED},trees:{...TREES}});
const count=Object.values(COMPONENT_ROSTER).flat().length;
const component=()=>({success:true,numTotalTests:count,numPassedTests:count,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,titles])=>({name:"/test/"+name,status:"passed",assertionResults:titles.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
const sdk=()=>[...SDK_ROSTER.map(n=>"✔ "+n+" (1.5ms)"),"ℹ tests "+SDK_COUNT,"ℹ pass "+SDK_COUNT,"ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"].join("\n");
const ipc="738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.";
const native=p=>{const n=nativeRoster(p);return ["running "+n.length+" tests",...n.map(x=>"test "+x+" ... ok"),"test result: ok. "+n.length+" passed; 0 failed; 0 ignored; 0 measured; 4900 filtered out; finished in 0.2s"].join("\n");};
test("exact producer-only scope keeps previously authenticated run historical, no retired provider or consumer credit",()=>{
 const r=validateScope(obs(),env);
 assert.equal(r.scope,MODE);assert.equal(PRIOR.runId,52262664927);assert.equal(PRIOR.resultJob,161636535699);
 assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.retiredPythonHarness,true);
 assert.equal(r.actualConsumerParityCases,0);assert.equal(r.consumerRequiresIndependentlyAuthenticatedProducerPins,true);
 assert.equal(r.expectedSharedWasmComponentProducer,"linux");assert.equal(r.expectedNativeAppLibtestBuilds,3);
 assert.equal(r.expectedStandaloneReferenceRustTestsPerTarget,8);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("reject foreign hosted profile, source, parent and dirty state",()=>{
 for(const k of Object.keys(env))assert.throws(()=>validateScope(obs(),{...env,[k]:"foreign"}));
 for(const k of ["head","tree","parent","parentTree","dirty"])assert.throws(()=>validateScope({...obs(),[k]:"foreign"},env));
});
test("pin all exact added/modified paths and reject resurrected Python Harness fixtures",()=>{
 for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...obs(),entries:{...obs().entries,[p]:"100644 blob "+sha+"\t"+p}},env));
 for(const p of DELETED){const x=obs();x.entries[p]="100644 blob "+sha+"\t"+p;assert.throws(()=>validateScope(x,env));}
 assert.throws(()=>validateScope({...obs(),paths:[...obs().paths,"src-tauri/src/agent.rs"]},env));
 assert.throws(()=>validateScope({...obs(),paths:obs().paths.slice(1)},env));
 assert.throws(()=>validateScope({...obs(),entries:{...obs().entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...obs(),unchanged:{...UNCHANGED,[p]:sha}},env));
 for(const p of Object.keys(TREES))assert.throws(()=>validateScope({...obs(),trees:{...TREES,[p]:sha}},env));
 for(const p of ["packages/plugin-sdk/python-native-reference.py","packages/plugin-sdk/harness-reference.py","src/lib/extensions/agent-harness-reference.py","scripts/plugin-python-native-reference-hosted.sh"])assert.ok(DELETED.includes(p));
});
test("exact named fresh SDK and component or transport rosters, no skips or provider implication",()=>{
 const r=validateFrontend(component(),ipc,sdk());assert.equal(r.componentTests,count);assert.equal(r.componentSuites,COMPONENT_FILES.length);assert.equal(r.sdkCliTests,SDK_COUNT);assert.equal(r.actualInstalledPiProvider,false);assert.equal(r.actualInstalledOpenCodeProvider,false);
 for(const bad of [sdk().replace("ℹ pass "+SDK_COUNT,"ℹ pass 0"),sdk().replace("ℹ skipped 0","ℹ skipped 1"),sdk()+"\n✔ "+SDK_ROSTER[0]+" (0.1ms)",sdk().replace(SDK_ROSTER[0],"foreign"),""])assert.throws(()=>validateFrontend(component(),ipc,bad));
 for(const fn of [x=>x.testResults.pop(),x=>x.testResults[0].assertionResults[0].fullName="foreign",x=>x.testResults[0].assertionResults[0].status="skipped",x=>x.numPendingTests=1,x=>x.testResults[0].assertionResults[0].failureMessages=["error"]]){const x=component();fn(x);assert.throws(()=>validateFrontend(x,ipc,sdk()));}
 assert.throws(()=>validateFrontend(component(),ipc.replace("738","739"),sdk()));
});
test("exact named native Core acquisition and retirement regressions; wrong platform, failure, skip, duplicate deny",()=>{
 for(const p of ["linux","windows","macos-intel"]){
  const names=nativeRoster(p),r=validateNative(p,native(p).replaceAll("\n","\r\n"));
  assert.equal(r.passed,names.length);assert.equal(r.productionAuthority,false);assert.equal(new Set(names).size,names.length);
  assert.ok(names.some(n=>n.endsWith("executable_registry_removed_during_run_and_before_publication_revokes")));
  assert.ok(names.some(n=>n.endsWith("harness_frame_exact_interoperability_and_run_data_budgets")));
  assert.ok(names.some(n=>n.endsWith("private_peer_exact_profile_authentication_cancel_terminal_and_close")));
  assert.ok(!names.some(n=>n.includes("real_python_native_fixture")));
 }
 const raw=native("linux");assert.throws(()=>validateNative("windows",raw));assert.throws(()=>validateNative("macos",raw));
 for(const bad of [raw.replace(" ... ok"," ... ignored"),raw.replace("0 failed","1 failed"),raw+"\ntest "+nativeRoster("linux")[0]+" ... ok",raw.replace(nativeRoster("linux")[0],"foreign"),raw.split("\n").slice(0,-1).join("\n")])assert.throws(()=>validateNative("linux",bad));
});
test("new exact workflow only reserved scoped jobs and one app libtest per target; producer-only and no old Python invocation",()=>{
 const p=".github/workflows/e2e-regression.yml",old=execFileSync("git",["show",PARENT+":"+p],{encoding:"utf8"}),now=execFileSync("git",["show","HEAD:"+p],{encoding:"utf8"});
 const parse=s=>Object.fromEntries([...s.matchAll(/^  ([a-z][a-z0-9-]+):\n([\s\S]*?)(?=^  [a-z][a-z0-9-]+:\n|$(?![\s\S]))/gm)].map(m=>[m[1],m[2]]));
 assert.equal(old.split("  plugin-platform-compile-gate:\n")[0],now.split("  plugin-platform-compile-gate:\n")[0]);
 const a=parse(old),b=parse(now);
 const allowed=new Set(["plugin-platform-compile-gate","plugin-platform-forward-result","plugin-platform-forward-structured-worker-python-frontend-sdk","plugin-platform-forward-structured-worker-python-native","plugin-platform-forward-rust-confined-worker"]);
 for(const [name,body] of Object.entries(a))if(!allowed.has(name))assert.equal(b[name],body,name);
 for(const name of ["plugin-platform-forward-structured-worker-python-frontend-sdk","plugin-platform-forward-structured-worker-python-native","plugin-platform-forward-rust-confined-worker"])assert.match(b[name],/if: \$\{\{ false \}\}/);
 assert.doesNotMatch(now,/run: \/bin\/bash scripts\/plugin-python-native-reference-hosted\.sh/);
 const fresh=Object.keys(b).filter(k=>!Object.hasOwn(a,k)).sort();
 assert.deepEqual(fresh,["plugin-platform-forward-dynamic-worktree-adapters-frontend-sdk","plugin-platform-forward-dynamic-worktree-adapters-native","plugin-platform-forward-worktree-reference-producer"]);
 const nativeBody=b["plugin-platform-forward-dynamic-worktree-adapters-native"],producer=b["plugin-platform-forward-worktree-reference-producer"],front=b["plugin-platform-forward-dynamic-worktree-adapters-frontend-sdk"],result=b["plugin-platform-forward-result"];
 assert.equal((nativeBody.match(/cargo \+1\.98\.0 test --locked/g)||[]).length,1);
 assert.doesNotMatch(nativeBody,/cargo .*build|--ignored|tauri build|plugin-python-native-reference-hosted/);
 assert.doesNotMatch(front,/cargo |tauri build|pnpm (?:run )?build/);
 assert.match(producer,/plugin-worktree-reference-producer\.sh/);assert.doesNotMatch(producer,/tauri build|src-tauri\/Cargo.toml|reference-runner\.py/);
 for(const marker of ['test "$DYNAMIC_FRONTEND" = success','test "$DYNAMIC_NATIVE" = success','test "$WORKTREE_PRODUCER" = success','test "$STRUCTURED_FRONTEND" = skipped','test "$STRUCTURED_NATIVE" = skipped','test "$RUST_CONFINED_WORKER" = skipped'])assert.ok(result.includes(marker),marker);
});
test("actual fixed source-only producer recipe has one Linux shared WASM and exact tested sidecar, consumer remains closed",()=>{
 const g=p=>execFileSync("git",["show","HEAD:"+p],{encoding:"utf8"});
 const script=g("scripts/plugin-worktree-reference-producer.sh"),runner=g("examples/plugins/rust-worktree-status-reference/reference-runner.py");
 assert.match(runner,/^REVIEWED_PRODUCERS=\{\}$/m);assert.match(runner,/no independently reviewed actual reference producer pins yet/);
 assert.equal((script.match(/cargo \+1\.98\.0 test --locked/g)||[]).length,1);
 assert.equal((script.match(/-p ge-worktree-status-guest --target wasm32-unknown-unknown/g)||[]).length,1);
 assert.match(script,/if test "\$PLATFORM" = linux; then/);assert.match(script,/cp -- "\$sidecar" "\$proof\/ge-worktree-status-sidecar\$ext"/);
 assert.doesNotMatch(script,/--bin ge-worktree-status-sidecar|tauri build|src-tauri\/Cargo.toml|reference-runner\.py/);
 assert.match(script,/plugin-worktree-reference-producer\.py/);assert.match(script,/cmp "\$proof\/source-scope.json" "\$proof\/source-scope-after.json"/);
});
test("only user-corrected future-agent journey wording changes; catalog matrix, denominator and evidence remain identical",()=>{
 const p="test/e2e/catalog/cases.json",g=(rev,path)=>execFileSync("git",["show",rev+":"+path],{encoding:"utf8"});
 const before=JSON.parse(g(PARENT,p)),after=JSON.parse(g("HEAD",p));
 const old=before.cases.find(c=>c.id==="GE-AG-006"),current=after.cases.find(c=>c.id==="GE-AG-006");
 assert.equal(old.journey,"插件平台新增 OpenCode、Pi、Python Adapter 对照 Codex：统一体验、能力不足明确降级、不改 Core");
 assert.equal(current.journey,"插件平台新增 OpenCode、Pi Agent 及通用协议 Adapter 对照 Codex：统一体验、能力不足明确降级、不改 Core");
 assert.equal(current.status,"planned");assert.deepEqual(current.verified_results,[]);assert.deepEqual(current.candidate_evidence,[]);assert.equal(current.required_matrix.length,5);
 old.journey=current.journey;assert.deepEqual(after,before);
 const doc="docs/quality/E2E-MASTER-TEST-PLAN.md",note="GE-AG-006 产品范围按用户确认更正：不再将 Python Adapter 作为集成目标；既往 Python Harness synthetic fixture 仅是其原始 source/run 的历史协议证据，不等同于 Pi Agent 或 OpenCode 实际 Provider 验收。Case ID、层级、平台、验收语义与分母不变，不新增任何正式通过记录；通用协议和非 Harness 的自动化基础设施不受影响。";
 const anchor="| GE-INT-004 | P1 | Security Findings、Code TODO、Pipeline、CI Artifacts：来源、状态、分页、partial/error 真实 |\n";
 const expected=g(PARENT,doc).replace("Codex/Claude/OpenCode/Pi/Python 合成 Session/事件","Codex/Claude/OpenCode/Pi Agent 及通用协议合成 Session/事件").replace("插件平台新增 OpenCode、Pi、Python Adapter 对照 Codex：统一体验、能力不足明确降级、不改 Core",current.journey).replace(anchor,anchor+"\n"+note+"\n");
 assert.equal(g("HEAD",doc),expected);
});
