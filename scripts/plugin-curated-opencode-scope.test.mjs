import assert from "node:assert/strict";
import test from "node:test";

import {
  CI_PATHS,
  nativeRoster,
  validateNativeLog,
  PARENT,
  PARENT_TREE,
  SOURCE_BLOBS,
  UNCHANGED,
  validateScope,
} from "./plugin-curated-opencode-scope.mjs";

const env = {
  GITHUB_REPOSITORY: "flowforever/GitEverything",
  GITHUB_REPOSITORY_ID: "1460836179",
  GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_REF: "refs/heads/test/plugin-platform-v1.1-compile",
  PROFILE: "refactor-baseline",
  GITHUB_SHA: "a".repeat(40),
};
const fixture = () => ({
  head: env.GITHUB_SHA,
  tree: "b".repeat(40),
  parents: PARENT,
  parentTree: PARENT_TREE,
  dirty: "",
  paths: [...Object.keys(SOURCE_BLOBS), ...CI_PATHS],
  entries: {
    ...Object.fromEntries(Object.entries(SOURCE_BLOBS).map(([path, blob]) => [path, `100644 blob ${blob}\t${path}`])),
    ...Object.fromEntries(CI_PATHS.map(path => [path, `100644 blob ${"d".repeat(40)}\t${path}`])),
  },
  unchanged: { ...UNCHANGED },
});

test("exact curated scope requests only current frontend and native registry/source tests, not execution or prior proof", () => {
  const receipt=validateScope(fixture(),env);
  assert.equal(receipt.scope,"curated-opencode-mixed");
  assert.equal(receipt.changedPaths.length,14);
  assert.equal(receipt.sourceSha,env.GITHUB_SHA);
  assert.equal(receipt.priorWorkerActivationSource,PARENT);
  assert.equal(receipt.priorWorkerActivationEvidenceReused,false);
  assert.equal(receipt.nativeCompileRequested,true);
  assert.deepEqual(receipt.nativeRegistryAndSourceTestsPerPlatform,{linux:14,windows:12,"macos-intel":14});
  assert.equal(receipt.frontendTestFiles,5);
  assert.equal(receipt.frontendTests,47);
  assert.equal(receipt.productionBuildRequested,false);
  assert.equal(receipt.sandboxEnforcementVerified,false);
  assert.equal(receipt.externalExecutionAuthorized,false);
});

test("reject wrong owner, repository, trigger, branch and profile and invalid source SHA", () => {
  for (const [key, value] of Object.entries({
    GITHUB_REPOSITORY: "other/GitEverything",
    GITHUB_REPOSITORY_ID: "1",
    GITHUB_EVENT_NAME: "pull_request",
    GITHUB_REF: "refs/heads/master",
    PROFILE: "daily",
    GITHUB_SHA: "master",
  })) assert.throws(() => validateScope(fixture(), { ...env, [key]: value }), /Curated OpenCode scope/);
});

test("reject foreign checkout, non-direct or multiple parent, wrong prior tree and dirty files", () => {
  for (const [key, value] of Object.entries({
    head: "c".repeat(40), tree: "no", parents: `${PARENT} ${env.GITHUB_SHA}`,
    parentTree: "c".repeat(40), dirty: " M src/App.tsx",
  })) assert.throws(() => validateScope({ ...fixture(), [key]: value }, env), /Curated OpenCode scope/);
});

test("reject missing, duplicate and additional product/CI paths", () => {
  const paths = fixture().paths;
  for (const variant of [paths.slice(1), [...paths, paths[0]], [...paths, "src-tauri/src/lib.rs"], [...paths, ".github/workflows/push-preview.yml"]])
    assert.throws(() => validateScope({ ...fixture(), paths: variant }, env), /changed path roster/);
});

test("reject any reviewed source byte or file mode substitution", () => {
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    for (const entry of [`100644 blob ${"c".repeat(40)}\t${path}`, `120000 blob ${blob}\t${path}`, undefined]) {
      const observed = fixture();
      observed.entries[path] = entry;
      assert.throws(() => validateScope(observed, env), /reviewed source blob\/mode/);
    }
  }
});

test("reject CI paths with links, executable mode or a different path", () => {
  for (const path of CI_PATHS) {
    for (const entry of [`120000 blob ${"d".repeat(40)}\t${path}`, `100755 blob ${"d".repeat(40)}\t${path}`, `100644 blob ${"d".repeat(40)}\tother`]) {
      const observed = fixture();
      observed.entries[path] = entry;
      assert.throws(() => validateScope(observed, env), /CI path is not regular/);
    }
  }
});

test("reject every frontend, worker, browser, SDK, build/dependency or config object change", () => {
  for (const path of Object.keys(UNCHANGED)) {
    const observed = fixture();
    observed.unchanged[path] = "c".repeat(40);
    assert.throws(() => validateScope(observed, env), /untouched native\/frontend\/dependency identity/);
  }
});

// Original experimental workflow assertion archived in test/fixtures/plugin-historical-experiment-archive.json.

const log=(platform,group)=>{
  const roster=nativeRoster(platform,group);
  const n=roster.length;
  return [`running ${n} test${n===1?"":"s"}`,...roster.slice().reverse().map(name=>`test ${name} ... ok`),`test result: ok. ${n} passed; 0 failed; 0 ignored; 0 measured; 123 filtered out; finished in 0.03s`].join("\n");
};
test("native exact roster includes both new tests and directly affected source/registry, honors Unix-only tests",()=>{
  for(const platform of ["linux","windows","macos-intel"]){
    const groups=["registry","curated","sourceInstall","sourceToken","sourceCancel"];
    const receipts=groups.map(g=>validateNativeLog(platform,g,log(platform,g).replaceAll("\n","\r\n")));
    assert.equal(receipts.reduce((n,r)=>n+r.passed,0),platform==="windows"?12:14);
    assert.equal(receipts[0].names.some(n=>n.endsWith("denied_symlink_hardlink_exec_and_changed_digest")),platform!=="windows");
    assert.equal(receipts[0].names.some(n=>n.endsWith("curated_harness_state_is_host_owned_and_never_enabled_by_declarative_registry")),true);
    assert.equal(receipts[1].names[0],"extensions::curated_harness::tests::curated_dispatch_refuses_every_non_host_identity_and_unverified_host_profile");
  }
});
test("native log refuses missing, ignored, extra, failed, duplicated, wrong platform or fabricated success evidence",()=>{
  const valid=log("linux","registry");
  const row=valid.split("\n")[1];
  for(const bad of [valid.replace(row+"\n",""),valid.replace(row,row+"\n"+row),valid.replace(row,row.replace(" ... ok"," ... ignored")),valid.replace(row,row.replace(" ... ok"," ... FAILED")),valid.replace("running 10 tests","running 9 tests"),valid.replace("0 ignored","1 ignored"),valid.replace("10 passed","0 passed"),valid+"\ntest foreign::test ... ok",valid+"\ntest result: ok. 10 passed; 0 failed; 0 ignored; 0 measured; 12 filtered out; finished in 0.0s","test result: ok. 10 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.0s"]){
    assert.throws(()=>validateNativeLog("linux","registry",bad),/Curated OpenCode scope/);
  }
  assert.throws(()=>validateNativeLog("windows","registry",valid),/Curated OpenCode scope/);
  assert.throws(()=>validateNativeLog("other","registry",valid),/platform/);
  assert.throws(()=>validateNativeLog("linux","other",valid),/group/);
});
