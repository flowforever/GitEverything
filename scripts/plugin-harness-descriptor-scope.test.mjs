import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

import {
  CI_PATHS,
  PARENT,
  PARENT_TREE,
  SOURCE_BLOBS,
  SOURCE_MODES,
  UNCHANGED,
  validateScope,
  nativeRoster,
  validateNativeLog,
} from "./plugin-harness-descriptor-scope.mjs";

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
    ...Object.fromEntries(Object.entries(SOURCE_BLOBS).map(([path, blob]) => [path, `${SOURCE_MODES[path]??"100644"} blob ${blob}\t${path}`])),
    ...Object.fromEntries(CI_PATHS.map(path => [path, `100644 blob ${"d".repeat(40)}\t${path}`])),
  },
  unchanged: { ...UNCHANGED },
});

test("exact descriptor/closed consent scope requests current native, frontend and SDK only",()=>{
  const receipt=validateScope(fixture(),env);
  assert.equal(receipt.scope,"harness-descriptor-consent-mixed");
  assert.equal(receipt.changedPaths.length,Object.keys(SOURCE_BLOBS).length+CI_PATHS.length);
  assert.equal(receipt.sourceSha,env.GITHUB_SHA);
  assert.equal(receipt.priorSignedProfileSource,PARENT);
  assert.equal(receipt.priorSignedProfileEvidenceReused,false);
  assert.equal(receipt.nativeCompileRequested,true);
  assert.equal(receipt.singleNativeInvocationPerPlatform,true);
  assert.equal(receipt.frontendTests,52);
  assert.equal(receipt.sdkTests,22);
  assert.deepEqual(receipt.sourceModes,{"packages/plugin-cli/cli.mjs":"100755"});
  assert.equal(receipt.productionBuildRequested,false);
  assert.equal(receipt.productionCatalogConfigured,false);
  assert.equal(receipt.nativeConsentActivationAvailable,false);
  assert.equal(receipt.descriptorPairingAvailable,false);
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
  })) assert.throws(() => validateScope(fixture(), { ...env, [key]: value }), /Harness descriptor scope/);
});

test("reject foreign checkout, non-direct or multiple parent, wrong prior tree and dirty files", () => {
  for (const [key, value] of Object.entries({
    head: "c".repeat(40), tree: "no", parents: `${PARENT} ${env.GITHUB_SHA}`,
    parentTree: "c".repeat(40), dirty: " M src/App.tsx",
  })) assert.throws(() => validateScope({ ...fixture(), [key]: value }, env), /Harness descriptor scope/);
});

test("reject missing, duplicate and additional product/CI paths", () => {
  const paths = fixture().paths;
  for (const variant of [paths.slice(1), [...paths, paths[0]], [...paths, "src-tauri/src/lib.rs"], [...paths, ".github/workflows/push-preview.yml"]])
    assert.throws(() => validateScope({ ...fixture(), paths: variant }, env), /changed path roster/);
});

test("reject any reviewed source byte or file mode substitution", () => {
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    const wrongMode=SOURCE_MODES[path]==="100755"?"100644":"100755";
    for (const entry of [`${SOURCE_MODES[path]??"100644"} blob ${"c".repeat(40)}\t${path}`, `${wrongMode} blob ${blob}\t${path}`, `120000 blob ${blob}\t${path}`, undefined]) {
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


const log=platform=>{
  const names=nativeRoster(platform);
  return ["running "+names.length+" tests",...names.slice().reverse().map(x=>"test "+x+" ... ok"),
    "test result: ok. "+names.length+" passed; 0 failed; 0 ignored; 0 measured; 99 filtered out; finished in 0.02s"].join("\n");
};
test("exact current native roster includes new descriptor, registry/consent and only direct regressions",()=>{
  for(const platform of ["linux","windows","macos-intel"]){
    const names=nativeRoster(platform);
    assert.equal(new Set(names).size,names.length);
    assert.equal(names.length,platform==="windows"?48:51);
    assert.equal(names.filter(x=>x.includes("native_approval::tests::")).length,9);
    assert.equal(names.filter(x=>x.includes("signed_profile::tests::")).length,6);
    assert.ok(names.some(n=>n.endsWith("github_harness_descriptor_exact_source_token_and_install")));
    assert.ok(names.some(n=>n.endsWith("corrupt_harness_descriptor_registry_does_not_poison_legacy_operations_or_grant_new_install")));
    assert.ok(names.some(n=>n.endsWith("harness_descriptor_locked_observation_both_epochs_revoke_on_v1_and_v2_mutation")));
    assert.ok(names.some(n=>n.endsWith("harness_descriptor_locked_observation_is_exact_inert_and_v1_profile_cannot_authorize")));
    assert.equal(names.some(n=>n.endsWith("denied_symlink_hardlink_exec_and_changed_digest")),platform!=="windows");
    assert.equal(validateNativeLog(platform,log(platform).replaceAll("\n","\r\n")).passed,names.length);
  }
});
test("strict actual native log rejects missing, duplicate, foreign, failed and wrong platform/summary",()=>{
  const valid=log("linux"),row=valid.split("\n")[1],n=nativeRoster("linux").length;
  for(const bad of [valid.replace(row,""),valid.replace(row,row+"\n"+row),valid.replace(row,"test unrelated::test ... ok"),valid.replace(row,row.replace(" ... ok"," ... FAILED")),valid.replace(row,row.replace(" ... ok"," ... ignored")),valid.replace("0 ignored","1 ignored"),valid.replace("running "+n,"running 99"),valid+"\n"+valid.split("\n").at(-1)])
    assert.throws(()=>validateNativeLog("linux",bad),/Harness descriptor scope/);
  assert.throws(()=>validateNativeLog("windows",valid),/Harness descriptor scope/);
  assert.throws(()=>validateNativeLog("wrong",valid),/Harness descriptor scope/);
});
test("ordinary and all six historical job bodies unchanged; only single exact native and current frontend/SDK active",()=>{
  const path=".github/workflows/e2e-regression.yml";
  const original=execFileSync("git",["show",PARENT+":"+path],{encoding:"utf8"});
  const changed=execFileSync("git",["show","HEAD:"+path],{encoding:"utf8"});
  const cut="  # Reserved source-only experiment.";
  assert.equal(changed.split(cut)[0],original.split(cut)[0]);
  const block=(s,k)=>s.split("  "+k+":\n")[1].split(/^  plugin-platform-/m)[0];
  for(const key of ["frontend","native","worker-activation","curated-frontend","curated-native"].map(x=>"plugin-platform-forward-"+x))
    assert.equal(block(changed,key),block(original,key));
  const profile="plugin-platform-forward-curated-profile";
  assert.equal(block(changed,profile),"    if: ${{ false }}\n"+block(original,profile));
  const front=block(changed,"plugin-platform-forward-harness-descriptor-frontend");
  const native=block(changed,"plugin-platform-forward-harness-descriptor-native");
  for(const platform of ["linux","windows","macos-intel"])assert.match(native,new RegExp("platform: "+platform));
  assert.equal((native.match(/cargo \+1\.98\.0 test --locked/g)??[]).length,1);
  assert.match(native,/--lib --jobs 2 -- --exact "\$\{tests\[@\]\}"/);
  assert.match(native,/nativeRoster/);
  assert.match(native,/validateNativeLog/);
  assert.match(native,/cmp "\$proof\/source-scope.json"/);
  assert.match(front,/Tests \+52 passed/);
  assert.match(front,/ℹ tests 22/);
  assert.match(front,/packages\/plugin-cli\/cli.test.mjs packages\/plugin-sdk\/source-resolver.test.mjs/);
  assert.match(front,/tsc -p tsconfig.app.json --noEmit/);
  assert.match(front,/tsc -p tsconfig.test.json --noEmit/);
  assert.match(front,/SDK TypeScript: PASS/);
  assert.doesNotMatch(front+native,/pnpm (?:run )?build|tauri (?:build|bundle)|cargo \+1\.98\.0 build/);
  const result=block(changed,"plugin-platform-forward-result");
  for(const name of ["FRONTEND","NATIVE","ACTIVATION","CURATED_FRONTEND","CURATED_NATIVE","PROFILE_NATIVE"])assert.ok(result.includes('test "$'+name+'" = skipped'));
  for(const name of ["DESCRIPTOR_FRONTEND","DESCRIPTOR_NATIVE"])assert.ok(result.includes('test "$'+name+'" = success'));
  assert.match(result,/test "\$SCOPE" = harness-descriptor-consent-mixed/);
});
