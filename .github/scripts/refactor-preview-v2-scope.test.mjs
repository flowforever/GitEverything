import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { annotation, packaging, verifySelection } from "./refactor-preview-v2-scope.mjs";
const file="src/features/extensions/api.ts";
const bytes=Buffer.from("reviewed declarative source");
const scope={base:"b".repeat(40),baseTree:"c".repeat(40),files:{[file]:createHash("sha256").update(bytes).digest("hex")}};
function fixture(overrides={}) {
  return {head:"a".repeat(40),parent:scope.base,parentTree:scope.baseTree,changed:[file,...packaging],blob:()=>bytes,dirty:false,...overrides};
}
test("only exact reviewed source bytes and packaging changes accepted",()=>verifySelection(fixture(),scope));
test("rejects changed provider, worker, stable config, unrelated workflow, missing file",()=>{
  for(const path of ["src/lib/ai/agent.ts","plugin-host/Cargo.lock","src-tauri/tauri.conf.json",".github/workflows/e2e-regression.yml"]){
    assert.throws(()=>verifySelection(fixture({changed:[file,...packaging,path]}),scope));
  }
  assert.throws(()=>verifySelection(fixture({changed:packaging}),scope));
});
test("rejects wrong parent/tree/dirty/resolved bytes",()=>{
  for(const opts of [{parent:"d".repeat(40)},{parentTree:"d".repeat(40)},{dirty:true},{blob:()=>Buffer.from("changed")}])
    assert.throws(()=>verifySelection(fixture(opts),scope));
});
const meta={commit:"a".repeat(40),identifier:"io.github.flowforever.giteverything.refactor-preview",productName:"GitEverything Refactor Preview",binary:"giteverything-refactor-preview",channel:"refactor-preview",updaterEnabled:false,externalRegistrationsEnabled:false,stableRelease:false,signing:"unsigned",packageEvidence:{workerExecutableAbsent:true}};
test("actual inspector required; never claims runtime, signature or coexistence",()=>{
  const env={GITHUB_SHA:meta.commit};
  const result=annotation(meta,env);
  assert.equal(result.productScope.workerIncluded,false);
  assert.equal(result.productScope.executablePluginActivation,false);
  assert.equal(result.productScope.packageCoexistenceVerified,false);
  for(const change of [{packageEvidence:{}},{commit:"b".repeat(40)},{signing:"signed"},{stableRelease:true},{updaterEnabled:true},{externalRegistrationsEnabled:true}])
    assert.throws(()=>annotation({...meta,...change},env));
});
