import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { annotation, packaging, correctionPackaging, verifySelection, verifyNativeLog, expectedClaims } from "./refactor-preview-v2-scope.mjs";
const scope=JSON.parse(readFileSync(new URL("./refactor-preview-v2-scope.json",import.meta.url),"utf8"));
const files=Object.keys(scope.files);
const restored=Object.keys(scope.restoredFiles);
const retained=Object.keys(scope.retainedFiles);
const file="src/features/extensions/api.ts";
const exact=(path)=>readFileSync(new URL("../../"+path,import.meta.url));
const present=(path)=>existsSync(new URL("../../"+path,import.meta.url));
function fixture(overrides={}) {
  return {head:"a".repeat(40),parent:scope.parent,parentTree:scope.parentTree,base:scope.base,baseTree:scope.baseTree,
    changed:[...restored,...scope.excludedDormantFiles,...correctionPackaging],
    cumulativeChanged:[...files,...packaging],blob:exact,exists:present,dirty:false,...overrides};
}
test("exact original base, direct parent, restored and retained verified source pins",()=>{
  assert.equal(scope.parent,"bf1ed480fc45f322272dd7bf631928a5aab9a90e");
  assert.equal(scope.parentTree,"96f0e661c7001a5b9a1e9c6133eaffaef2b55b11");
  assert.equal(scope.base,"fe76c77c634074bcdf8a02f9f5696dbfff7122a3");
  assert.equal(scope.baseTree,"27c73ab89e8f7d8ab4f34b1ff128adcd8a453ceb");
  assert.equal(scope.restoredFrom,"98571fd87677a6036e1f446bba06f27fb2e265a4");
  assert.equal(scope.restoredFromTree,"30943411ddcd47170a025f2ca2f48fc3073e85bd");
  assert.deepEqual(restored,[
    "src-tauri/src/extensions/broker/git_identity.rs","src-tauri/src/extensions/broker/mod.rs",
    "src-tauri/src/extensions/broker/native_run.rs","src-tauri/src/extensions/registry.rs"]);
  assert.deepEqual(retained,["src-tauri/src/extensions/broker/git_read.rs"]);
  assert.deepEqual(scope.excludedDormantFiles,[
    "src-tauri/src/extensions/broker/passive-session.md","src-tauri/src/extensions/broker/passive_session.rs",
    "src-tauri/src/extensions/broker/worker-provenance.md","src-tauri/src/extensions/broker/worker_provenance.rs"]);
  verifySelection(fixture(),scope);
});
test("rejects changed provider, worker, stable config, unrelated workflow, missing direct/cumulative paths",()=>{
  for(const path of ["src/lib/ai/agent.ts","plugin-host/Cargo.lock","src-tauri/tauri.conf.json",".github/workflows/e2e-regression.yml"]){
    assert.throws(()=>verifySelection(fixture({changed:[...fixture().changed,path]}),scope));
    assert.throws(()=>verifySelection(fixture({cumulativeChanged:[...fixture().cumulativeChanged,path]}),scope));
  }
  assert.throws(()=>verifySelection(fixture({changed:correctionPackaging}),scope));
  assert.throws(()=>verifySelection(fixture({cumulativeChanged:packaging}),scope));
  assert.throws(()=>verifySelection(fixture({exists:path=>scope.excludedDormantFiles.includes(path)}),scope));
});
test("rejects wrong direct parent/cumulative base/tree, dirty or changed retained/restored bytes",()=>{
  for(const opts of [{parent:"d".repeat(40)},{parentTree:"d".repeat(40)},{base:"d".repeat(40)},{baseTree:"d".repeat(40)},{dirty:true}])
    assert.throws(()=>verifySelection(fixture(opts),scope));
  for(const target of [file,...restored,...retained]){
    assert.throws(()=>verifySelection(fixture({blob:path=>path===target?Buffer.from("changed"):exact(path)}),scope));
  }
  for(const target of [...restored,...retained]){
    const wrong=structuredClone(scope);
    const pins=restored.includes(target)?wrong.restoredFiles:wrong.retainedFiles;
    pins[target]="e".repeat(64);
    assert.throws(()=>verifySelection(fixture(),wrong));
  }
  for(const key of Object.keys(expectedClaims)){
    const wrong=structuredClone(scope);wrong.scopeClaims[key]=!wrong.scopeClaims[key];
    assert.throws(()=>verifySelection(fixture(),wrong));
  }
});
test("native Linux and Windows complete current roster required; prior results are not reused",()=>{
  assert.equal(scope.priorNativeRosterEvidence.run,52150419030);
  assert.equal(scope.priorNativeRosterEvidence.previousResultsReused,false);
  for(const platform of ["Linux","Windows"]){
    const names=scope.nativeTestRoster[platform];
    const count=platform==="Linux"?36:33;
    assert.equal(names.length,count);
    const log=["",`running ${count} tests`,...names.map(name=>`test ${name} ... ok`),
      `test result: ok. ${count} passed; 0 failed; 0 ignored; 0 measured; 4770 filtered out; finished in 1.0s`].join("\n");
    assert.deepEqual(verifyNativeLog(log,platform),{platform,count,nativeTestsPassed:true});
    for(const bad of [
      log.replace("... ok","... FAILED"),log.replace("... ok","... ignored"),
      log.replace(`test ${names[0]} ... ok\n`,""),log.replace(names[0],names[1]),
      log.replace(names[0],"extensions::broker::passive_session::tests::unavailable"),
      log.replace("0 ignored","1 ignored"),log.replace(`running ${count}`,`running ${count-1}`),
      log+"\n"+log,log.replace("test result: ok.","test result: FAILED."),
    ]) assert.throws(()=>verifyNativeLog(bad,platform));
    assert.throws(()=>verifyNativeLog(log,platform==="Linux"?"Windows":"Linux"));
    assert.throws(()=>verifyNativeLog(log,"macOS"));
  }
});
test("actual preview workflow waits for both native platforms and frontend guards without changing master",()=>{
  const workflow=exact(".github/workflows/push-preview.yml").toString();
  assert.match(workflow,/needs: \[refactor-guards, refactor-native-guards\]/);
  assert.match(workflow,/github\.ref != 'refs\/heads\/experiment\/plugin-refactor-preview' \|\| \(needs\.refactor-guards\.result == 'success' && needs\.refactor-native-guards\.result == 'success'\)/);
  const native=workflow.split("  refactor-native-guards:\n")[1];
  assert.ok(native.includes("platform: [ubuntu-24.04, windows-2025]"));
  assert.ok(native.includes("fetch-depth: 3"));
  assert.ok(native.includes("set -euo pipefail"));
  assert.ok(native.includes("cargo test --manifest-path src-tauri/Cargo.toml --locked --lib extensions:: 2>&1 | tee"));
  assert.ok(native.includes("refactor-preview-v2-scope.mjs native-log"));
  assert.ok(native.includes("workflow_dispatch")&&native.includes("experiment/plugin-refactor-preview")&&native.includes("inputs.refactor_samples_only != true"));
  assert.ok(!native.includes("continue-on-error")&&!native.includes("--skip")&&!native.includes("pnpm"));
  const frontend=workflow.split("  refactor-guards:\n")[1].split("  refactor-native-guards:\n")[0];
  assert.ok(frontend.includes("fetch-depth: 3")&&frontend.includes("pnpm exec vitest run")&&frontend.includes("pnpm exec tsc"));
  assert.ok(!frontend.includes("cargo test"));
});
const meta={commit:"a".repeat(40),identifier:"io.github.flowforever.giteverything.refactor-preview",productName:"GitEverything Refactor Preview",binary:"giteverything-refactor-preview",channel:"refactor-preview",updaterEnabled:false,externalRegistrationsEnabled:false,stableRelease:false,signing:"unsigned",packageEvidence:{workerExecutableAbsent:true}};
test("actual inspector required; never claims dormant runtime, signature, native proof transfer or coexistence",()=>{
  const env={GITHUB_SHA:meta.commit};
  const result=annotation(meta,env);
  for(const [key,value] of Object.entries(expectedClaims)) assert.equal(result.productScope[key],value);
  assert.equal(result.productScope.reviewedOriginalBase,scope.base);
  assert.equal(result.productScope.reviewedCorrectionParent,scope.parent);
  assert.equal(result.productScope.restoredFrom,scope.restoredFrom);
  for(const change of [{packageEvidence:{}},{commit:"b".repeat(40)},{signing:"signed"},{stableRelease:true},{updaterEnabled:true},{externalRegistrationsEnabled:true}])
    assert.throws(()=>annotation({...meta,...change},env));
});
