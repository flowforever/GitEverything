import assert from "node:assert/strict";
import { test } from "node:test";
import { isTestOnlyDelta, isReviewedPreviewWorkflowDelta, readPreviewWorkflowBlob, isReviewedPublishHoldTestDelta, readPublishHoldTestBlob } from "./e2e-source-identity.mjs";
test("only reviewed E2E test-only paths qualify as an equivalent product",()=>{
  assert.ok(isTestOnlyDelta(["test/e2e/catalog/cases.json","scripts/run-e2e-contract.mjs","scripts/e2e-native-windows.ps1","scripts/e2e-native-picker-windows.ps1","docs/quality/baseline/manifest.json",".github/workflows/e2e-regression.yml","src/test/checkout.test.tsx","test/apple-review-browser/check.mjs"]));
  for(const file of ["src/features/pulls/PrContinuousFiles.tsx","src-tauri/src/git/worktree.rs","package.json","pnpm-lock.yaml",".github/workflows/fork-stable-release.yml","scripts/production.js","scripts/install.ps1","src-tauri/src/production.ps1",".github/workflows/push-preview.yml"])
    assert.equal(isTestOnlyDelta(["test/e2e/catalog/cases.json",file]),false);
});

test("single content-bound preview routing exception never widens the generic path policy",()=>{
  const before={mode:"100644",type:"blob",sha256:"6933248d812880f49ad7fa8ebbbd5f51ab69709c706783dcb1ff84656d806436"};
  const after={mode:"100644",type:"blob",sha256:"901631c2e1ef594cdd0faf937f00ba5d74961ed750d2d3f0850955d874e4e580"};
  assert.equal(isReviewedPreviewWorkflowDelta(before,after),true);
  assert.equal(isTestOnlyDelta([".github/workflows/push-preview.yml"]),false);
  for(const bad of [null,{...after,sha256:"0".repeat(64)},{...after,mode:"100755"},{...after,mode:"120000"},{...after,type:"tree"}]){
    assert.equal(isReviewedPreviewWorkflowDelta(before,bad),false);
  }
  assert.equal(isReviewedPreviewWorkflowDelta(after,before),false);
  assert.equal(isReviewedPreviewWorkflowDelta({...before,sha256:"0".repeat(64)},after),false);
  assert.equal(readPreviewWorkflowBlob(".", "HEAD"),null);
});


test("single exact reasoned publish hold test harness remains an immutable content exception",()=>{
  const before={mode:"100644",type:"blob",sha256:"8c4e03b677343208d2e3df3886963de99164320541edda65f820b2bcdb156f95"};
  const after={mode:"100644",type:"blob",sha256:"5d3db164368e173bd50edc222c3289f215c9fb5ef53fb5613fb5a7650678047e"};
  assert.equal(isReviewedPublishHoldTestDelta(before,after),true);
  assert.equal(isTestOnlyDelta(["scripts/publish-hold-routes.test.mjs"]),false);
  for(const bad of [null,{...after,sha256:"0".repeat(64)},{...after,mode:"100755"},{...after,mode:"120000"},{...after,type:"tree"}]){
    assert.equal(isReviewedPublishHoldTestDelta(before,bad),false);
  }
  assert.equal(isReviewedPublishHoldTestDelta(after,before),false);
  assert.equal(isReviewedPublishHoldTestDelta({...before,sha256:"0".repeat(64)},after),false);
  assert.equal(readPublishHoldTestBlob(".","HEAD"),null);
});
