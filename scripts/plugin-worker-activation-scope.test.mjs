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
} from "./plugin-worker-activation-scope.mjs";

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
  assert.equal(receipt.scope, "worker-activation-native-only");
  assert.equal(receipt.changedPaths.length, 6);
  assert.equal(receipt.sourceSha, env.GITHUB_SHA);
  assert.equal(receipt.priorFrontendSource, PARENT);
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
  })) assert.throws(() => validateScope(fixture(), { ...env, [key]: value }), /Worker activation scope/);
});

test("reject foreign checkout, non-direct or multiple parent, wrong prior tree and dirty files", () => {
  for (const [key, value] of Object.entries({
    head: "c".repeat(40), tree: "no", parents: `${PARENT} ${env.GITHUB_SHA}`,
    parentTree: "c".repeat(40), dirty: " M src/App.tsx",
  })) assert.throws(() => validateScope({ ...fixture(), [key]: value }, env), /Worker activation scope/);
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
    assert.throws(() => validateScope(observed, env), /untouched frontend\/dependency identity/);
  }
});

test("ordinary and historical native body unchanged; only seven activation tests per platform", () => {
  const workflowPath = ".github/workflows/e2e-regression.yml";
  const original = execFileSync("git", ["show", `${PARENT}:${workflowPath}`], { encoding: "utf8" });
  const changed = execFileSync("git", ["show", `HEAD:${workflowPath}`], { encoding: "utf8" });
  const scope = "  # Reserved source-only experiment.";
  assert.equal(changed.split(scope)[0], original.split(scope)[0]);
  const native = changed.split("  plugin-platform-forward-native:\n")[1].split("  plugin-platform-forward-worker-activation:\n")[0];
  assert.equal(native, original.split("  plugin-platform-forward-native:\n")[1].split("  plugin-platform-forward-result:\n")[0]);
  const front = changed.split("  plugin-platform-forward-frontend:\n")[1].split("  plugin-platform-forward-native:\n")[0];
  assert.match(front, /^    if: \$\{\{ false \}\}/);
  const [activation,result] = changed.split("  plugin-platform-forward-worker-activation:\n")[1].split("  plugin-platform-forward-result:\n");
  assert.match(activation, /platform: linux/);
  assert.match(activation, /platform: windows/);
  assert.match(activation, /platform: macos-intel/);
  assert.equal((activation.match(/cargo \+1\.98\.0 test --locked/g) ?? []).length, 1);
  assert.equal((activation.match(/^          test extensions::broker::worker_activation::tests::[^\n]+ \.\.\. ok$/gm) ?? []).length, 7);
  assert.match(activation, /diff -u /);
  assert.match(result, /test "\$SCOPE" = worker-activation-native-only/);
  assert.match(result, /test "\$FRONTEND" = skipped/);
  assert.match(result, /test "\$NATIVE" = skipped/);
  assert.match(result, /test "\$ACTIVATION" = success/);
});
