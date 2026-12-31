import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { releaseScope, verifyArchive } from "./release-distribution.mjs";
const source="a".repeat(40),tree="b".repeat(40),version="1.0.0-preview.2";
const base={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",RUNNER_OS:"Linux",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",
 GITHUB_REPOSITORY_OWNER_ID:"1191872",GITHUB_SHA:source,GITHUB_WORKFLOW_SHA:source,GITHUB_RUN_ID:"17",GITHUB_RUN_ATTEMPT:"1",
 GITHUB_ACTOR_ID:"1191872",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/master",
 GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/plugin-worker-tests.yml@refs/heads/master",
 GE_SDK_EXPECTED_SOURCE:source,GE_SDK_EXPECTED_TREE:tree,GE_SDK_EXPECTED_VERSION:version};
test("official SDK download is tied to canonical master source, tree and exact version",()=>{
 assert.equal(releaseScope(base,source,tree,version),"verified-master");
 assert.equal(releaseScope({...base,GITHUB_EVENT_NAME:"push"},source,tree,version),"verified-master");
 for(const [k,v] of [["GITHUB_ACTOR_ID","2"],["GITHUB_REF","refs/heads/other"],["GITHUB_REPOSITORY","flowforever/other"],
  ["GITHUB_REPOSITORY_ID","1"],["GITHUB_WORKFLOW_SHA","c".repeat(40)],["GE_SDK_EXPECTED_SOURCE","c".repeat(40)],
  ["GE_SDK_EXPECTED_TREE","c".repeat(40)],["GE_SDK_EXPECTED_VERSION","1.0.0"],["NPM_TOKEN","no"],["GH_TOKEN","no"],["TAURI_SIGNING_PRIVATE_KEY","no"]]){
   assert.throws(()=>releaseScope({...base,[k]:v},source,tree,version));
 }
 assert.throws(()=>releaseScope(base,source,tree,"1.0.0"));
});
test("PR artifact never becomes canonical master or native authority",()=>{
 const e={...base,GITHUB_EVENT_NAME:"pull_request",GITHUB_REF:"refs/pull/382/merge",GITHUB_BASE_REF:"master",
  GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/plugin-worker-tests.yml@refs/pull/382/merge"};
 assert.equal(releaseScope(e,source,tree,version),"candidate-pr");
 assert.throws(()=>releaseScope({...e,GITHUB_BASE_REF:"other"},source,tree,version));
 assert.throws(()=>releaseScope({...e,GITHUB_EVENT_NAME:"workflow_dispatch"},source,tree,version));
});
test("archive verification checks actual bytes, SHA256 and npm SRI",()=>{
 const bytes=Buffer.from("synthetic exact tarball");
 const receipt={size:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex"),
  integrity:"sha512-"+createHash("sha512").update(bytes).digest("base64")};
 assert.doesNotThrow(()=>verifyArchive(bytes,receipt));
 for(const wrong of [{...receipt,size:1},{...receipt,sha256:"0".repeat(64)},{...receipt,integrity:"sha512-wrong"}])assert.throws(()=>verifyArchive(bytes,wrong));
 assert.throws(()=>verifyArchive(Buffer.from("modified"),receipt));
});

test("manual SDK-only dispatch cannot cancel ordinary Worker runs on master",()=>{
 const workflow=readFileSync(new URL("../../.github/workflows/plugin-worker-tests.yml",import.meta.url),"utf8");
 assert.ok(workflow.includes("group: ${{ github.workflow }}-${{ github.ref }}${{ github.event_name == 'workflow_dispatch' && '-sdk-only' || '' }}"));
 assert.ok(workflow.includes("cancel-in-progress: ${{ github.event_name != 'workflow_dispatch' }}"));
 assert.ok(workflow.includes("worker:\n    if: github.event_name != 'workflow_dispatch'"));
});
