import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

import {
  CI_PATHS,
  PARENT,
  PARENT_TREE,
  SOURCE_BLOBS,
  UNCHANGED,
  validateScope,
  nativeRoster,
  validateNativeLog,
} from "./plugin-curated-profile-scope.mjs";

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

test("exact reviewed source declares native only, no frontend repeat or production build or current frontend credit", () => {
  const receipt = validateScope(fixture(), env);
  assert.equal(receipt.scope, "curated-signed-profile-native-only");
  assert.equal(receipt.changedPaths.length, 7);
  assert.equal(receipt.sourceSha, env.GITHUB_SHA);
  assert.equal(receipt.priorCuratedSource, PARENT);
  assert.equal(receipt.nativeCompileRequested, true);
  assert.equal(receipt.productionBuildRequested, false);
  assert.equal(receipt.frontendEvidenceReusedAsCurrent, false);
  assert.equal(receipt.sandboxEnforcementVerified, false);
  assert.equal(receipt.externalExecutionAuthorized, false);
});

test("reject wrong owner, repository, trigger, branch and profile and invalid source SHA", () => {
  for (const [key, value] of Object.entries({
    GITHUB_REPOSITORY: "other/GitEverything",
    GITHUB_REPOSITORY_ID: "1",
    GITHUB_EVENT_NAME: "pull_request",
    GITHUB_REF: "refs/heads/master",
    PROFILE: "daily",
    GITHUB_SHA: "master",
  })) assert.throws(() => validateScope(fixture(), { ...env, [key]: value }), /Curated profile scope/);
});

test("reject foreign checkout, non-direct or multiple parent, wrong prior tree and dirty files", () => {
  for (const [key, value] of Object.entries({
    head: "c".repeat(40), tree: "no", parents: `${PARENT} ${env.GITHUB_SHA}`,
    parentTree: "c".repeat(40), dirty: " M src/App.tsx",
  })) assert.throws(() => validateScope({ ...fixture(), [key]: value }, env), /Curated profile scope/);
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


test("strict actual native log rejects missing, duplicate, foreign, failed and wrong platform/summary", () => {
  for (const platform of ["linux","windows","macos-intel"]) {
    const names=nativeRoster(platform);
    assert.equal(names.length,platform==="windows"?10:11);
    assert.equal(names.filter(x=>x.includes("signed_profile::tests::")).length,6);
    const rows=names.map(x=>"test "+x+" ... ok");
    const summary="test result: ok. "+names.length+" passed; 0 failed; 0 ignored; 0 measured; 99 filtered out; finished in 0.02s";
    const actual=["running "+names.length+" tests",...rows,summary].join("\n");
    assert.equal(validateNativeLog(platform,actual).passed,names.length);
    for (const bad of [actual.replace(rows[0],""),actual.replace(rows[0],rows[1]),actual+"\n"+rows[0],actual.replace(rows[0],"test unrelated::test ... ok"),actual.replace(rows[0],rows[0].replace(" ... ok"," ... FAILED")),actual.replace("0 ignored","1 ignored"),actual.replace("running "+names.length,"running 99"),actual+"\n"+summary])
      assert.throws(()=>validateNativeLog(platform,bad),/Curated profile scope/);
    assert.throws(()=>validateNativeLog("wrong",actual),/Curated profile scope/);
    assert.equal(validateNativeLog(platform,actual.replaceAll("\n","\r\n")).passed,names.length);
  }
});
test("ordinary and historical bodies unchanged; only 3-platform exact selection/profile scope active", () => {
  const path=".github/workflows/e2e-regression.yml";
  const original=execFileSync("git",["show",PARENT+":"+path],{encoding:"utf8"});
  const changed=execFileSync("git",["show","HEAD:"+path],{encoding:"utf8"});
  const cut="  # Reserved source-only experiment.";
  assert.equal(changed.split(cut)[0],original.split(cut)[0]);
  const block=(s,k)=>s.split("  "+k+":\n")[1].split(/^  plugin-platform-/m)[0];
  for(const key of ["plugin-platform-forward-frontend","plugin-platform-forward-native","plugin-platform-forward-worker-activation"])
    assert.equal(block(changed,key),block(original,key));
  for(const key of ["plugin-platform-forward-curated-frontend","plugin-platform-forward-curated-native"]){
    assert.match(block(changed,key),/^    if: \$\{\{ false \}\}/);
    assert.equal(block(changed,key).replace(/^    if: \$\{\{ false \}\}\n/,""),block(original,key));
  }
  const profile=block(changed,"plugin-platform-forward-curated-profile");
  for(const platform of ["linux","windows","macos-intel"])assert.match(profile,new RegExp("platform: "+platform));
  assert.equal((profile.match(/cargo \+1\.98\.0 test --locked/g)??[]).length,1);
  assert.match(profile,/--lib extensions::broker::harness_selection::/);
  assert.match(profile,/validateNativeLog/);
  assert.match(profile,/cmp "\$proof\/source-scope.json"/);
  const result=block(changed,"plugin-platform-forward-result");
  for(const name of ["FRONTEND","NATIVE","ACTIVATION","CURATED_FRONTEND","CURATED_NATIVE"])assert.ok(result.includes('test "$'+name+'" = skipped'));
  assert.match(result,/test "\$PROFILE_NATIVE" = success/);
  assert.match(result,/test "\$SCOPE" = curated-signed-profile-native-only/);
});
