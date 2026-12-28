import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assertBuildScope, GATE_RUN, REQUIRED, RECIPE_PATHS, validateCrossToolchain, validateFirstDispatch, validateGate, V3, VERSION } from "./refactor-preview-v4-package.mjs";
import { REF, PREPARED_BASE_SOURCE as SOURCE, PREPARED_BASE_TREE as TREE } from "./refactor-preview-v4-config.mjs";
const read=p=>readFileSync(new URL("../../"+p,import.meta.url),"utf8");
const repo={id:1460836179},sha="b".repeat(40),tree="c".repeat(40);
const run={id:GATE_RUN,run_attempt:1,run_number:233,repository:repo,head_repository:repo,head_sha:SOURCE,head_branch:"test/plugin-platform-v1.1-compile",event:"workflow_dispatch",path:".github/workflows/e2e-regression.yml",status:"completed",conclusion:"success"};
const commit={sha:SOURCE,tree:{sha:TREE}};
const fixture=()=>{const jobs=REQUIRED.map(([id,name,step],i)=>({id:id??100000+i,name,run_id:GATE_RUN,run_attempt:1,head_sha:SOURCE,status:"completed",conclusion:"success",steps:[{name:step,status:"completed",conclusion:"success"}]}));jobs.push({id:123,name:"old lane",run_id:GATE_RUN,run_attempt:1,head_sha:SOURCE,status:"completed",conclusion:"skipped",steps:[]});return {total_count:jobs.length,jobs};};
test("requires exact successful #233 source and actual scoped group, no substitution from old V3",()=>{
 const gate=validateGate(run,commit,fixture());assert.equal(gate.jobs.length,6);assert.equal(gate.runId,GATE_RUN);
 for(const mutation of [{status:"in_progress",conclusion:null},{run_attempt:2},{head_sha:sha},{id:V3.run},{head_branch:"master"},{repository:{id:1}}])assert.throws(()=>validateGate({...run,...mutation},commit,fixture()));
 assert.throws(()=>validateGate(run,{...commit,tree:{sha:tree}},fixture()));
 for(const modify of [
  f=>{f.jobs[4].status="in_progress";f.jobs[4].conclusion=null;},
  f=>{f.jobs[2].id=1;},
  f=>{f.jobs[1].steps[0].conclusion="failure";},
  f=>{f.jobs.pop();},
  f=>{f.jobs[6].conclusion="success";},
  f=>{f.jobs[3].head_sha=sha;},
  f=>{f.jobs[5].name="unknown aggregate";},
  f=>{f.jobs[4].steps=[];},
 ]){const f=fixture();modify(f);assert.throws(()=>validateGate(run,commit,f));}
});
const producer={id:321,repository:repo,head_repository:repo,event:"workflow_dispatch",head_branch:REF.slice("refs/heads/".length),path:".github/workflows/push-preview.yml",head_sha:sha,run_attempt:1,status:"in_progress",conclusion:null};
test("dedicated V4 branch only permits single first producer; no retry or prior build fallback",()=>{
 const listed={total_count:1,workflow_runs:[producer]};assert.doesNotThrow(()=>validateFirstDispatch(producer,listed,sha));
 for(const mutation of [{run_attempt:2},{event:"push"},{head_branch:"master"},{head_sha:SOURCE},{conclusion:"success",status:"completed"},{head_repository:{id:1}}])assert.throws(()=>validateFirstDispatch({...producer,...mutation},listed,sha));
 assert.throws(()=>validateFirstDispatch(producer,{total_count:2,workflow_runs:[producer,{...producer,id:322}]},sha));
 assert.throws(()=>validateFirstDispatch(producer,{total_count:1,workflow_runs:[{...producer,id:322}]},sha));
});
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:REF,GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/push-preview.yml@"+REF,RUNNER_OS:"macOS",RUNNER_ARCH:"X64",GITHUB_SHA:sha,GITHUB_WORKFLOW_SHA:sha,GITHUB_OUTPUT:"out",GITHUB_ENV:"env",RUNNER_TEMP:"temp",GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"321",V4_EXPECTED_SOURCE:sha,V4_EXPECTED_TREE:tree};
test("exact dispatch source/tree and identity flags fail closed",()=>{
 assert.doesNotThrow(()=>assertBuildScope(env));
 for(const patch of [{V4_EXPECTED_SOURCE:SOURCE},{V4_EXPECTED_TREE:""},{GITHUB_RUN_ATTEMPT:"2"},{GITHUB_RUN_ID:"0"},{GITDESKTOP_FORK_STABLE:"1"},{CARGO_FEATURE_NATIVE_COMPANION_FIXTURE:"1"},{TAURI_SIGNING_PRIVATE_KEY:"secret"}])assert.throws(()=>assertBuildScope({...env,...patch}));
 const prepared={...env,GITDESKTOP_REFACTOR_PREVIEW:"1",VITE_GITDESKTOP_REFACTOR_PREVIEW:"1",GITDESKTOP_REFACTOR_PREVIEW_V4:"1",VITE_GITDESKTOP_REFACTOR_PREVIEW_V4:"1",VITE_POSTHOG_KEY:"",VITE_POSTHOG_HOST:""};
 assert.doesNotThrow(()=>assertBuildScope(prepared,{prepared:true}));assert.throws(()=>assertBuildScope({...prepared,VITE_GITDESKTOP_REFACTOR_PREVIEW_V4:"0"},{prepared:true}));
});
test("cross proof strictly not native runtime, existing V3 not claimed coexistence",()=>{
 const p={hostArchitecture:"x86_64",targetArchitecture:"arm64",target:"aarch64-apple-darwin",rustVersion:"1.98.0",macosSdkVersion:"26.5",rustProbeMachO:"arm64",finderObjectiveCObjectMachO:"arm64",targetExecuted:false};
 assert.deepEqual(validateCrossToolchain(p),p);for(const change of [{targetExecuted:true},{hostArchitecture:"arm64"},{rustVersion:"1.99.0"},{finderObjectiveCObjectMachO:"x86_64"},{nativeRuntimeVerified:true}])assert.throws(()=>validateCrossToolchain({...p,...change}));
 assert.equal(V3.actualArmCoexistenceVerified,false);assert.equal(VERSION,"4.0.1");
});
test("legacy ordinary workflow bytes unchanged except exact V4 manual inputs and exclusion; one new build no fallback",()=>{
 const old=execFileSync("git",["show",SOURCE+":.github/workflows/push-preview.yml"],{encoding:"utf8"});
 const wf=read(".github/workflows/push-preview.yml");
 const [prefix,newJob]=wf.split("\n\n  v4-bundle:");
 const normal=prefix.replace(/\n      v4_expected_source:\n[\s\S]*?      v4_expected_tree:\n[\s\S]*?        default: ""/,"").replace("github.ref != 'refs/heads/experiment/plugin-refactor-preview-v4' && github.head_ref != 'experiment/plugin-refactor-preview-v4' && ","");
 assert.equal(normal.trimEnd(),old.trimEnd());
 assert.match(newJob,/github.event_name == 'workflow_dispatch' && github.ref == 'refs\/heads\/experiment\/plugin-refactor-preview-v4'/);
 assert.match(newJob,/runs-on: macos-26-intel/);
 assert.equal((newJob.match(/pnpm tauri build /g)||[]).length,1);assert.match(newJob,/--target aarch64-apple-darwin .* -- --locked/);
 assert.match(newJob,/refactor-preview-v4-package.mjs verify[\s\S]*Build V4 installer once/);
 assert.match(newJob,/refactor-preview-v4-package.mjs inspect[\s\S]*Upload verified V4 private preview/);
 assert.doesNotMatch(newJob,/secrets\.|gh release|contents: write|rust-cache|macos-26\s*$/m);
 assert.equal(new Set(RECIPE_PATHS).size,RECIPE_PATHS.length);assert.equal(RECIPE_PATHS.length,14);
});
