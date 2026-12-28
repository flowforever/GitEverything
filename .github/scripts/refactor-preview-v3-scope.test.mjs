import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { SOURCE,TREE,REQUIRED,VALIDATION_RUN,validateGate,validateDelta,scope,FALLBACK_RUN,FALLBACK_SOURCE,FALLBACK_TREE,FALLBACK_JOB,validateCrossFallback,validateCrossToolchain,crossMode } from "./refactor-preview-v3-scope.mjs";
const fixture=()=>{
 const run={id:VALIDATION_RUN,run_attempt:1,run_number:203,repository:{id:1460836179},head_repository:{id:1460836179},head_sha:SOURCE,head_branch:"test/plugin-platform-v1.1-compile",event:"workflow_dispatch",path:".github/workflows/e2e-regression.yml",status:"completed",conclusion:"success"};
 const commit={sha:SOURCE,tree:{sha:TREE}};
 const jobs=REQUIRED.map(([id,name,step])=>({id:id??999,name,run_id:VALIDATION_RUN,run_attempt:1,head_sha:SOURCE,status:"completed",conclusion:"success",steps:[{name:step,status:"completed",conclusion:"success"}]}));
 return [run,commit,{total_count:jobs.length,jobs}];
};
test("exact complete prior validation, no premature package",()=>{
 assert.equal(validateGate(...fixture()).jobs.length,6);
 for(const mutate of [
  ([r])=>r.conclusion="failure",([r])=>r.status="in_progress",([r])=>r.run_attempt=2,
  ([r])=>r.head_sha="foreign",([r])=>r.head_repository.id=1,([r,c])=>c.tree.sha="wrong",
  ([r,c,j])=>j.jobs[2].conclusion="skipped",([r,c,j])=>j.jobs[3].head_sha="wrong",
  ([r,c,j])=>j.jobs[4].steps[0].conclusion="failure",([r,c,j])=>j.jobs.pop(),
  ([r,c,j])=>j.jobs[5].id=j.jobs[0].id,
  ([r,c,j])=>{j.jobs.push({...j.jobs[5],id:123,name:"unrelated"});j.total_count++},
 ]) {const x=fixture();mutate(x);assert.throws(()=>validateGate(...x));}
});
test("exact V3 source delta only, no production source or lock changed",()=>{
 const paths=[".github/scripts/refactor-preview-artifact.mjs",".github/scripts/refactor-preview-config.test.mjs",".github/scripts/refactor-preview-v3-scope.mjs",".github/scripts/refactor-preview-v3-scope.test.mjs",".github/workflows/push-preview.yml"];
 assert.doesNotThrow(()=>validateDelta(paths));assert.throws(()=>validateDelta(paths.slice(1)));assert.throws(()=>validateDelta([...paths,"src-tauri/Cargo.lock"]));
});
test("ARM only, no actual runtime or external worker/provider/package-signed claims",()=>{
 const gate=validateGate(...fixture());const p={nativeRunnerArchitecture:"arm64",architectureScope:"single-native",architectures:["arm64"],adHocSignatureIntegrityVerified:true,workerExecutableAbsent:true,nativeFixtureExecutableAbsent:true};
 const result=scope({sourceSha:SOURCE},gate,p);
 assert.equal(result.kind,"local-companion-preview-v3");assert.equal(result.installedUiVerified,false);assert.equal(result.workerActivationClaim,false);assert.equal(result.notarized,false);
 for(const patch of [{architectures:["arm64","x86_64"]},{nativeRunnerArchitecture:"x86_64"},{architectureScope:"single-cross-compiled"},{crossToolchain:{}},{workerExecutableAbsent:false},{nativeFixtureExecutableAbsent:false},{adHocSignatureIntegrityVerified:false}])assert.throws(()=>scope({},gate,{...p,...patch}));
});
test("reserved branch only exact Intel-host ARM target, ordinary matrix and native guard unchanged",()=>{
 const w=readFileSync(new URL("../workflows/push-preview.yml",import.meta.url),"utf8");
 assert.match(w,/experiment\/plugin-refactor-preview' && '\[{"platform":"macos-26-intel","targets":"aarch64-apple-darwin","args":"--target aarch64-apple-darwin"/);
 assert.match(w,/\|\| '\[{"platform":"macos-26","targets":"aarch64-apple-darwin,x86_64-apple-darwin"/);
 assert.match(w,/needs\.refactor-guards\.result == 'success'/);
 assert.match(w,/test "\$\(uname -m\)" = arm64/);
 assert.match(w,/test "\$\(uname -m\)" = x86_64/);
 assert.match(w,/rustc \+1\.98\.0 --target aarch64-apple-darwin/);
 assert.match(w,/clang -arch arm64 -fobjc-arc/);
 assert.match(w,/TAURI_BUNDLER_DMG_IGNORE_CI/);
 assert.match(w,/git diff --exit-code -- src-tauri\/Cargo.lock/);
 assert.match(w,/pnpm tauri build[^\n]*-- --locked/);
 assert.match(w,/cross-arm64/);
 assert.doesNotMatch(w,/secrets\.|contents: write|gh release|--features native-companion-fixture/);
});

test("cross contingency only after actual exact terminal zero-step ARM cancellation",()=>{
 const f=()=>{
   const run={id:FALLBACK_RUN,run_attempt:1,repository:{id:1460836179},head_repository:{id:1460836179},head_sha:FALLBACK_SOURCE,head_branch:"experiment/plugin-refactor-preview",event:"workflow_dispatch",path:".github/workflows/push-preview.yml",status:"completed",conclusion:"failure"};
   const commit={sha:FALLBACK_SOURCE,tree:{sha:FALLBACK_TREE}};
   const job={id:FALLBACK_JOB,name:"Preview installer (macos-26)",run_id:FALLBACK_RUN,run_attempt:1,head_sha:FALLBACK_SOURCE,status:"completed",conclusion:"cancelled",steps:[]};
   return [run,commit,{total_count:1,jobs:[job]}];
 };
 const receipt=validateCrossFallback(...f());
 assert.equal(receipt.zeroSteps,true);
 for(const mutate of [
   ([r])=>r.status="queued",([r])=>r.conclusion="success",([r])=>r.run_attempt=2,([r])=>r.head_sha="foreign",
   ([r,c])=>c.tree.sha="foreign",([r,c,j])=>j.jobs[0].steps=[{name:"checkout"}],([r,c,j])=>j.jobs[0].status="in_progress",
   ([r,c,j])=>j.jobs[0].id=1,([r,c,j])=>j.jobs[0].conclusion="failure"
 ]){const x=f();mutate(x);assert.throws(()=>validateCrossFallback(...x));}
});
test("explicit cross build-only scope cannot be mistaken for native or executed target",()=>{
 assert.equal(crossMode({}),false);assert.equal(crossMode({PREVIEW_MAC_CROSS_BUILD:"1"}),true);
 assert.throws(()=>crossMode({PREVIEW_MAC_CROSS_BUILD:"true"}));
 const gate=validateGate(...fixture());
 const crossFallback={runId:FALLBACK_RUN,attempt:1,sourceSha:FALLBACK_SOURCE,sourceTree:FALLBACK_TREE,jobId:FALLBACK_JOB,workflowConclusion:"failure",conclusion:"cancelled",zeroSteps:true};
 const crossToolchain={hostArchitecture:"x86_64",targetArchitecture:"arm64",target:"aarch64-apple-darwin",rustVersion:"1.98.0",macosSdkVersion:"26.2",rustProbeMachO:"arm64",finderObjectiveCObjectMachO:"arm64",targetExecuted:false};
 const p={architectures:["arm64"],buildHostArchitecture:"x86_64",targetArchitecture:"arm64",architectureScope:"single-cross-compiled",runtimeArchitectureVerified:false,crossToolchain,adHocSignatureIntegrityVerified:true,workerExecutableAbsent:true,nativeFixtureExecutableAbsent:true};
 const result=scope({sourceSha:SOURCE},gate,p,crossFallback);
 assert.equal(result.kind,"local-companion-preview-v3-cross-build-only");
 assert.equal(result.runtimeArchitectureVerified,false);assert.equal(result.installedUiVerified,false);
 assert.equal(result.notarized,false);assert.equal(result.externalProviderExecutionClaim,false);
 assert.throws(()=>scope({},gate,p));
 for(const bad of [{nativeRunnerArchitecture:"arm64"},{runtimeArchitectureVerified:true},{targetArchitecture:"x86_64"},{architectures:["arm64","x86_64"]},{crossToolchain:{...crossToolchain,targetExecuted:true}},{crossToolchain:{...crossToolchain,rustVersion:"wrong"}}])assert.throws(()=>scope({},gate,{...p,...bad},crossFallback));
 assert.throws(()=>scope({},gate,p,{...crossFallback,zeroSteps:false}));
 assert.throws(()=>validateCrossToolchain({...crossToolchain,macosSdkVersion:"invalid"}));
});
