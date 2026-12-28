import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { assertScope } from "./refactor-preview-config.mjs";

export const SOURCE="d53e41eec11f5bf8c4e94de082019c875d713cd4";
export const TREE="cfd13e4842c8227976d1a3b320d182de91eb4282";
export const VALIDATION_RUN=52228887378;
export const FALLBACK_RUN=52235022642;
export const FALLBACK_SOURCE="728e91bef56d170c4f1ff22972b046b7826b8d0f";
export const FALLBACK_TREE="0a813438563963537e1dc9f53f79acffa7c0de7a";
export const FALLBACK_JOB=161531367247;
const repo="flowforever/GitEverything";
const REPO_ID=1460836179;
const compileBranch="test/plugin-platform-v1.1-compile";
export const REQUIRED=[
  [161511876321,"plugin-platform-compile-gate","Attest exact local companion context and SDK release dossier scope"],
  [161512017746,"plugin-platform-forward-companion-context-dossier-frontend","Recheck source and exact scoped result"],
  [161512017837,"plugin-platform-forward-companion-context-dossier-native (macos-26-intel, macos-intel)","Single scoped native libtest actual host context and real synthetic Git"],
  [161512017873,"plugin-platform-forward-companion-context-dossier-native (windows-2025, windows)","Single scoped native libtest actual host context and real synthetic Git"],
  [161512017940,"plugin-platform-forward-companion-context-dossier-native (ubuntu-24.04, linux)","Single scoped native libtest actual host context and real synthetic Git"],
  [null,"plugin-platform-forward-result","Require exact SDK, Settings and scoped native context jobs"],
];
const changed=[
  ".github/scripts/refactor-preview-artifact.mjs",
  ".github/scripts/refactor-preview-config.test.mjs",
  ".github/scripts/refactor-preview-v3-scope.mjs",
  ".github/scripts/refactor-preview-v3-scope.test.mjs",
  ".github/workflows/push-preview.yml",
];
export function validateDelta(paths) {
  assert.deepEqual([...paths].sort(),changed);
}
const git=(args)=>{
  const r=spawnSync("git",args,{encoding:"utf8",maxBuffer:8*1024*1024});
  assert.equal(r.status,0,"Exact source identity unavailable");
  return r.stdout.trim();
};
export function localSource(env) {
  assertScope(env);
  assert.equal(git(["rev-parse","HEAD"]),env.GITHUB_SHA);
  assert.equal(git(["rev-parse",SOURCE+"^{tree}"]),TREE);
  assert.equal(git(["status","--porcelain","--untracked-files=no"]),"");
  validateDelta(git(["diff","--name-only","--no-renames",TREE,"HEAD"]).split("\n"));
  assert.equal(git(["merge-base",SOURCE,"HEAD"]),SOURCE);
  return {sourceSha:SOURCE,sourceTree:TREE,packagingCommit:env.GITHUB_SHA,packagingTree:git(["rev-parse","HEAD^{tree}"])};
}
export function validateGate(run,commit,jobList) {
  assert.equal(run.id,VALIDATION_RUN);
  assert.equal(run.run_attempt,1);
  assert.equal(run.run_number,203);
  assert.equal(run.repository.id,REPO_ID);
  assert.equal(run.head_repository.id,REPO_ID);
  assert.equal(run.head_sha,SOURCE);
  assert.equal(run.head_branch,compileBranch);
  assert.equal(run.event,"workflow_dispatch");
  assert.equal(run.path.split("@")[0],".github/workflows/e2e-regression.yml");
  assert.equal(run.status,"completed");
  assert.equal(run.conclusion,"success");
  assert.equal(commit.sha,SOURCE);assert.equal(commit.tree.sha,TREE);
  assert.equal(jobList.total_count,jobList.jobs.length);
  assert.equal(new Set(jobList.jobs.map(x=>x.id)).size,jobList.jobs.length);
  const got=REQUIRED.map(([id,name,step])=>{
    const matches=jobList.jobs.filter(x=>x.name===name);assert.equal(matches.length,1,name);
    const j=matches[0];
    if(id!==null)assert.equal(j.id,id,name);
    assert.equal(j.run_id,VALIDATION_RUN);assert.equal(j.run_attempt,1);assert.equal(j.head_sha,SOURCE);
    assert.equal(j.status,"completed");assert.equal(j.conclusion,"success");
    const steps=j.steps.filter(x=>x.name===step);assert.equal(steps.length,1,step);
    assert.equal(steps[0].status,"completed");assert.equal(steps[0].conclusion,"success");
    return {jobId:j.id,name,requiredStep:step,conclusion:"success"};
  });
  assert.deepEqual(jobList.jobs.filter(x=>x.conclusion==="success").map(x=>x.id).sort((a,b)=>a-b),got.map(x=>x.jobId).sort((a,b)=>a-b),"Unexpected successful job scope");
  assert.ok(jobList.jobs.every(x=>x.status==="completed"&&x.run_id===VALIDATION_RUN&&x.run_attempt===1&&x.head_sha===SOURCE&&["success","skipped"].includes(x.conclusion)));
  return {runId:VALIDATION_RUN,attempt:1,sourceSha:SOURCE,sourceTree:TREE,conclusion:"success",jobs:got};
}
export function validateCrossFallback(run,commit,jobList) {
  assert.equal(run.id,FALLBACK_RUN);
  assert.equal(run.run_attempt,1);
  assert.equal(run.repository.id,REPO_ID);
  assert.equal(run.head_repository.id,REPO_ID);
  assert.equal(run.head_sha,FALLBACK_SOURCE);
  assert.equal(run.head_branch,"experiment/plugin-refactor-preview");
  assert.equal(run.event,"workflow_dispatch");
  assert.equal(run.path.split("@")[0],".github/workflows/push-preview.yml");
  assert.equal(run.status,"completed","Original ARM package allocation still active");
  // Actual #244 is a failed aggregate because the only installer was
  // canceled before any step, while guard/sample jobs succeeded.
  assert.equal(run.conclusion,"failure","Original ARM workflow must have its exact failed aggregate; never duplicate a build");
  assert.equal(commit.sha,FALLBACK_SOURCE);
  assert.equal(commit.tree.sha,FALLBACK_TREE);
  assert.equal(jobList.total_count,jobList.jobs.length);
  const matching=jobList.jobs.filter(j=>j.name==="Preview installer (macos-26)");
  assert.equal(matching.length,1);
  const j=matching[0];
  assert.equal(j.id,FALLBACK_JOB);
  assert.equal(j.run_id,FALLBACK_RUN);
  assert.equal(j.run_attempt,1);
  assert.equal(j.head_sha,FALLBACK_SOURCE);
  assert.equal(j.status,"completed");
  assert.equal(j.conclusion,"cancelled");
  assert.deepEqual(j.steps,[],"Original ARM package has executed steps; cross contingency forbidden");
  assert.ok(jobList.jobs.every(x=>x.status==="completed"&&x.run_id===FALLBACK_RUN&&x.run_attempt===1&&x.head_sha===FALLBACK_SOURCE&&["success","skipped","cancelled"].includes(x.conclusion)));
  assert.equal(jobList.jobs.filter(x=>x.conclusion==="cancelled").length,1);
  return {runId:FALLBACK_RUN,attempt:1,sourceSha:FALLBACK_SOURCE,sourceTree:FALLBACK_TREE,jobId:FALLBACK_JOB,workflowConclusion:"failure",conclusion:"cancelled",zeroSteps:true};
}
export function crossMode(env) {
  assert.ok([undefined,"","1"].includes(env.PREVIEW_MAC_CROSS_BUILD),"Unknown cross-build mode");
  return env.PREVIEW_MAC_CROSS_BUILD==="1";
}
async function live(env) {
  const token=env.GH_TOKEN;assert.ok(token,"Explicit read-only GitHub token required");
  const get=async(path)=>{
    const r=await fetch("https://api.github.com/repos/"+repo+"/"+path,{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"},redirect:"error",signal:AbortSignal.timeout(30000)});
    assert.ok(r.ok,"GitHub exact validation receipt unavailable: "+r.status);
    return r.json();
  };
  const gate=validateGate(await get("actions/runs/"+VALIDATION_RUN),await get("git/commits/"+SOURCE),await get("actions/runs/"+VALIDATION_RUN+"/attempts/1/jobs?per_page=100"));
  if(!crossMode(env))return {gate};
  return {gate,crossFallback:validateCrossFallback(await get("actions/runs/"+FALLBACK_RUN),await get("git/commits/"+FALLBACK_SOURCE),await get("actions/runs/"+FALLBACK_RUN+"/attempts/1/jobs?per_page=100"))};
}
export function validateCrossToolchain(p) {
  assert.deepEqual(Object.keys(p).sort(),["finderObjectiveCObjectMachO","hostArchitecture","macosSdkVersion","rustProbeMachO","rustVersion","target","targetArchitecture","targetExecuted"].sort());
  assert.equal(p.hostArchitecture,"x86_64");assert.equal(p.targetArchitecture,"arm64");
  assert.equal(p.target,"aarch64-apple-darwin");assert.equal(p.rustVersion,"1.98.0");
  assert.match(p.macosSdkVersion,/^[0-9]+(?:\.[0-9]+){1,2}$/);
  assert.equal(p.rustProbeMachO,"arm64");assert.equal(p.finderObjectiveCObjectMachO,"arm64");
  assert.equal(p.targetExecuted,false);
  return p;
}
export function scope(identity,gate,packageEvidence,crossFallback=null) {
  if(crossFallback===null){
    assert.equal(packageEvidence.nativeRunnerArchitecture,"arm64");
    assert.equal(packageEvidence.architectureScope,"single-native");
    for(const k of ["buildHostArchitecture","targetArchitecture","runtimeArchitectureVerified","crossToolchain"])assert.equal(packageEvidence[k],undefined);
  }else {
    assert.equal(packageEvidence.nativeRunnerArchitecture,undefined);
    assert.equal(packageEvidence.buildHostArchitecture,"x86_64");
    assert.equal(packageEvidence.targetArchitecture,"arm64");
    assert.equal(packageEvidence.architectureScope,"single-cross-compiled");
    assert.equal(packageEvidence.runtimeArchitectureVerified,false);
    validateCrossToolchain(packageEvidence.crossToolchain);
    assert.deepEqual(crossFallback,{runId:FALLBACK_RUN,attempt:1,sourceSha:FALLBACK_SOURCE,sourceTree:FALLBACK_TREE,jobId:FALLBACK_JOB,workflowConclusion:"failure",conclusion:"cancelled",zeroSteps:true});
  }
  assert.deepEqual(packageEvidence.architectures,["arm64"]);
  assert.equal(packageEvidence.adHocSignatureIntegrityVerified,true);
  assert.equal(packageEvidence.workerExecutableAbsent,true);
  assert.equal(packageEvidence.nativeFixtureExecutableAbsent,true);
  return {kind:crossFallback===null?"local-companion-preview-v3":"local-companion-preview-v3-cross-build-only",...identity,validation:gate,
    ...(crossFallback===null?{}:{crossFallback,buildHostArchitecture:"x86_64",targetArchitecture:"arm64",runtimeArchitectureVerified:false}),
    workerExecutableAbsent:true,nativeFixtureExecutableAbsent:true,externalProviderExecutionClaim:false,workerActivationClaim:false,stableRelease:false,notarized:false,installedUiVerified:false};
}
function read(path){return JSON.parse(readFileSync(path,"utf8"));}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const identity=localSource(process.env);
  const receiptPath=join(process.env.RUNNER_TEMP,"refactor-preview-v3-validation.json");
  if(process.argv[2]==="verify"){
    const proof=await live(process.env);
    writeFileSync(receiptPath,JSON.stringify({identity,...proof},null,2)+"\n");
    console.log("Exact #203 scope and all six required jobs successful; no duplicate native validation build.");
  }else if(process.argv[2]==="annotate"){
    const receipt=read(receiptPath);assert.deepEqual(receipt.identity,identity);
    assert.equal(receipt.gate.runId,VALIDATION_RUN);
    const path=join(process.env.RUNNER_TEMP,"gitdesktop-preview-build.json");
    const manifest=read(path);assert.equal(manifest.commit,identity.packagingCommit);
    const cross=crossMode(process.env);
    assert.equal(Object.hasOwn(receipt,"crossFallback"),cross);
    writeFileSync(path,JSON.stringify({...manifest,productScope:scope(identity,receipt.gate,manifest.packageEvidence,cross?receipt.crossFallback:null),validationReceiptSha256:createHash("sha256").update(readFileSync(receiptPath)).digest("hex")},null,2)+"\n");
  }else throw new Error("Explicit verify or annotate required");
}
