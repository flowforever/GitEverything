import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertScope, ID, NAME, BIN } from "./refactor-preview-config.mjs";

const manifestPath = new URL("./refactor-preview-v2-scope.json",import.meta.url);
const manifest = JSON.parse(readFileSync(manifestPath,"utf8"));
const packaging = [
  ".github/scripts/refactor-preview-artifact.mjs",
  ".github/scripts/refactor-preview-v2-scope.json",
  ".github/scripts/refactor-preview-v2-scope.mjs",
  ".github/scripts/refactor-preview-v2-scope.test.mjs",
  ".github/scripts/refactor-preview-v2.md",
  ".github/workflows/push-preview.yml",
];
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sorted = (items) => [...items].sort();
const git = (...args) => {
  const r=spawnSync("git",args,{maxBuffer:32*1024*1024});
  assert.equal(r.status,0, "Exact Git source verification failed");
  return r.stdout;
};
// The second preview-only commit is deliberately a *subtraction* of dormant
// code. Keep the original cumulative source audit as well as the direct delta.
const correctionPackaging = packaging.filter(path => path !== ".github/scripts/refactor-preview-artifact.mjs");
const expectedClaims = Object.freeze({
  remoteDeclarativeAcquisition:true,
  existingProviderTransportUnchanged:true,
  passiveSessionIncluded:false,
  passiveRegistryStampIncluded:false,
  workerProvenanceIncluded:false,
  executablePluginActivation:false,
  workerIncluded:false,
  packageCoexistenceVerified:false,
  remainingNativeTestsRequired:true,
});
const exactSha = (value) => assert.match(value,/^[a-f0-9]{40}$/);
export function verifySelection({head,parent,parentTree,base,baseTree,changed,cumulativeChanged,blob,exists,dirty}, scope=manifest) {
  exactSha(head);
  assert.equal(parent,scope.parent);
  assert.equal(parentTree,scope.parentTree);
  assert.equal(base,scope.base);
  assert.equal(baseTree,scope.baseTree);
  assert.equal(dirty,false,"Expected exact committed source");
  assert.deepEqual(scope.scopeClaims,expectedClaims,"Unexpected preview capability claims");
  exactSha(scope.restoredFrom);
  exactSha(scope.restoredFromTree);
  assert.equal(Object.keys(scope.restoredFiles).length,4);
  assert.equal(Object.keys(scope.retainedFiles).length,1);
  assert.equal(scope.excludedDormantFiles.length,4);
  assert.equal(new Set(scope.excludedDormantFiles).size,4);
  assert.deepEqual(sorted(changed),sorted([...Object.keys(scope.restoredFiles),...scope.excludedDormantFiles,...correctionPackaging]),"Unexpected or missing direct correction paths");
  assert.deepEqual(sorted(cumulativeChanged),sorted([...Object.keys(scope.files),...packaging]),"Unexpected or missing cumulative changed paths");
  for(const [path,hash] of Object.entries({...scope.restoredFiles,...scope.retainedFiles})){
    assert.equal(scope.files[path],hash,"Restored or retained verification pin is inconsistent");
  }
  for(const path of scope.excludedDormantFiles){
    assert.ok(!Object.hasOwn(scope.files,path),"Dormant source may not be packaged");
    assert.equal(exists(path),false,"Dormant passive/worker source is still present");
  }
  for (const [path,hash] of Object.entries(scope.files)) {
    assert.match(hash,/^[a-f0-9]{64}$/);
    assert.equal(sha256(blob(path)),hash,`Reviewed source bytes changed: ${path}`);
  }
}
function verify(env) {
  assertScope(env);
  const head=git("rev-parse","HEAD").toString().trim();
  assert.equal(head,env.GITHUB_SHA);
  assert.ok(["Linux","Windows"].includes(env.RUNNER_OS),"Only Linux/Windows v2 preview permitted");
  // Exact two ancestors are mandatory. No merge, shallow substitution, or
  // comparison against a moving branch can stand in for this source review.
  assert.deepEqual(git("rev-list","--parents","-n","1","HEAD").toString().trim().split(" "),[head,manifest.parent]);
  assert.deepEqual(git("rev-list","--parents","-n","1","HEAD^").toString().trim().split(" "),[manifest.parent,manifest.base]);
  verifySelection({
    head,parent:git("rev-parse","HEAD^").toString().trim(),
    parentTree:git("rev-parse","HEAD^^{tree}").toString().trim(),
    base:git("rev-parse","HEAD^^").toString().trim(),
    baseTree:git("rev-parse","HEAD^^^{tree}").toString().trim(),
    changed:git("diff","--name-only","--no-renames","-z","HEAD^","HEAD").toString().split("\0").filter(Boolean),
    cumulativeChanged:git("diff","--name-only","--no-renames","-z","HEAD^^","HEAD").toString().split("\0").filter(Boolean),
    blob:(path)=>git("show",`HEAD:${path}`),
    exists:(path)=>git("ls-tree","-r","--name-only","HEAD","--",path).length!==0,
    dirty:git("diff","--name-only","HEAD").length!==0,
  });
}
/** Actual current native guard logs only. The archived #119 names are a
 * roster, not transferred results. Every retained test must run and pass on
 * the current immutable preview checkout on its actual platform. */
export function verifyNativeLog(log, platform, scope=manifest){
  const expected=scope.nativeTestRoster[platform];
  const count=platform==="Linux"?36:platform==="Windows"?33:0;
  assert.ok(count&&Array.isArray(expected)&&expected.length===count);
  assert.equal(new Set(expected).size,count);
  assert.ok(expected.every(name=>/^extensions::[a-z0-9_:]+$/.test(name)&&
    !/(?:passive_session::|worker_provenance::|passive_generation_grants)/.test(name)));
  const lines=log.replace(/\r\n/g,"\n").split("\n");
  const running=lines.filter(line=>/^running \d+ tests$/.test(line));
  assert.deepEqual(running,[`running ${count} tests`],"Native test run count differs");
  const rows=lines.filter(line=>/^test extensions::/.test(line));
  assert.equal(rows.length,count,"Missing or duplicate retained test result");
  const names=rows.map(line=>{
    const match=/^test (extensions::[a-z0-9_:]+) \.\.\. ok$/.exec(line);
    assert.ok(match,"Every retained native test must actually pass");
    return match[1];
  });
  assert.deepEqual(sorted(names),sorted(expected),"Unexpected native test roster");
  const summaries=lines.filter(line=>/^test result:/.test(line));
  assert.equal(summaries.length,1);
  assert.match(summaries[0],new RegExp(`^test result: ok\\. ${count} passed; 0 failed; 0 ignored; 0 measured; [0-9]+ filtered out;`));
  return {platform,count,nativeTestsPassed:true};
}
function annotation(meta,env) {
  assert.equal(meta.commit,env.GITHUB_SHA);
  assert.equal(meta.identifier,ID);
  assert.equal(meta.productName,NAME);
  assert.equal(meta.binary,BIN);
  assert.equal(meta.channel,"refactor-preview");
  assert.equal(meta.updaterEnabled,false);
  assert.equal(meta.externalRegistrationsEnabled,false);
  assert.equal(meta.stableRelease,false);
  assert.equal(meta.signing,"unsigned");
  assert.equal(meta.packageEvidence.workerExecutableAbsent,true);
  return {...meta,productScope:{
    kind:"declarative-source-review-v2",
    reviewedUpstream:manifest.upstream,
    reviewedUpstreamTree:manifest.upstreamTree,
    sourceSelectionSha256:sha256(Buffer.from(JSON.stringify(manifest))),
    reviewedPathCount:Object.keys(manifest.files).length,
    reviewedOriginalBase:manifest.base,
    reviewedCorrectionParent:manifest.parent,
    restoredFrom:manifest.restoredFrom,
    restoredFromTree:manifest.restoredFromTree,
    omittedDormantModuleCount:manifest.excludedDormantFiles.length,
    ...expectedClaims,
  }};
}
export { annotation, packaging, correctionPackaging, expectedClaims };
if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  if(process.argv[2]==="verify") verify(process.env);
  else if(process.argv[2]==="annotate"){
    // Revalidate exact committed source after the installer step as well.
    verify(process.env);
    const path=join(process.env.RUNNER_TEMP,"gitdesktop-preview-build.json");
    writeFileSync(path,JSON.stringify(annotation(JSON.parse(readFileSync(path,"utf8")),process.env),null,2)+"\n");
  } else if(process.argv[2]==="native-log"){
    verify(process.env);
    const log=join(process.env.RUNNER_TEMP,"refactor-preview-native-tests.log");
    console.log(JSON.stringify(verifyNativeLog(readFileSync(log,"utf8"),process.env.RUNNER_OS)));
  } else throw new Error("Expected verify, annotate or native-log");
}
