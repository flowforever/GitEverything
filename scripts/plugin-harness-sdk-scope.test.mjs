import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  CI_PATHS,
  PARENT,
  PARENT_TREE,
  SOURCE_BLOBS,
  UNCHANGED,
  validateScope,
} from "./plugin-harness-sdk-scope.mjs";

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
    ...Object.fromEntries(Object.entries({ ...SOURCE_BLOBS }).map(([path, blob]) => [path, `100644 blob ${blob}\t${path}`])),
    ...Object.fromEntries(CI_PATHS.map(path => [path, `100644 blob ${"d".repeat(40)}\t${path}`])),
  },
  unchanged: { ...UNCHANGED },
});

test("exact reviewed source declares frontend only, no native or production build or current native credit", () => {
  const receipt = validateScope(fixture(), env);
  assert.equal(receipt.scope, "frontend-only");
  assert.equal(receipt.changedPaths.length, 16);
  assert.equal(receipt.sourceSha, env.GITHUB_SHA);
  assert.equal(receipt.priorNativeSource, PARENT);
  assert.equal(receipt.nativeCompileRequested, false);
  assert.equal(receipt.productionBuildRequested, false);
  assert.equal(receipt.nativeEvidenceReusedAsCurrent, false);
  assert.equal(receipt.nativeParentEvidenceAdmitted, false);
  assert.equal(receipt.hostedPythonRequired, true);
  assert.equal(receipt.externalProviderExecutionRequested, false);
  assert.equal(receipt.sdkOnly, true);
});

test("reject wrong owner, repository, trigger, branch and profile and invalid source SHA", () => {
  for (const [key, value] of Object.entries({
    GITHUB_REPOSITORY: "other/GitEverything",
    GITHUB_REPOSITORY_ID: "1",
    GITHUB_EVENT_NAME: "pull_request",
    GITHUB_REF: "refs/heads/master",
    PROFILE: "daily",
    GITHUB_SHA: "master",
  })) assert.throws(() => validateScope(fixture(), { ...env, [key]: value }), /Harness SDK scope/);
});

test("reject foreign checkout, non-direct or multiple parent, wrong prior tree and dirty files", () => {
  for (const [key, value] of Object.entries({
    head: "c".repeat(40), tree: "no", parents: `${PARENT} ${env.GITHUB_SHA}`,
    parentTree: "c".repeat(40), dirty: " M src/App.tsx",
  })) assert.throws(() => validateScope({ ...fixture(), [key]: value }, env), /Harness SDK scope/);
});

test("reject missing, duplicate and additional product/CI paths", () => {
  const paths = fixture().paths;
  for (const variant of [paths.slice(1), [...paths, paths[0]], [...paths, "src-tauri/src/lib.rs"], [...paths, ".github/workflows/push-preview.yml"]])
    assert.throws(() => validateScope({ ...fixture(), paths: variant }, env), /changed path roster/);
});

test("reject any reviewed source byte or file mode substitution", () => {
  for (const [path, blob] of Object.entries({ ...SOURCE_BLOBS })) {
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

test("reject every native, worker, browser, unchanged SDK siblings, Core, build/dependency or config object change", () => {
  for (const path of Object.keys(UNCHANGED)) {
    const observed = fixture();
    observed.unchanged[path] = "c".repeat(40);
    assert.throws(() => validateScope(observed, env), /untouched native\/dependency identity/);
  }
});

test("only exact reserved manual revisions get independent concurrency, ordinary jobs and historical native body unchanged, final requires frontend success and skipped native", () => {
  const workflowPath = ".github/workflows/e2e-regression.yml";
  const original = execFileSync("git", ["show", `${PARENT}:${workflowPath}`], { encoding: "utf8" });
  const changed = readFileSync(new URL(`../${workflowPath}`, import.meta.url), "utf8");
  const scope = "  # Reserved source-only experiment.";
  const oldGroup = "group: e2e-regression-${{ github.ref }}-${{ github.event_name == 'pull_request' && github.event.pull_request.head.sha || 'scheduled-manual' }}";
  const newGroup = "group: e2e-regression-${{ github.ref }}-${{ github.event_name == 'pull_request' && github.event.pull_request.head.sha || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/test/plugin-platform-v1.1-compile' && github.sha) || 'scheduled-manual' }}";
  const oldPrefix = original.split(scope)[0], newPrefix = changed.split(scope)[0];
  // Exactly one permitted header line changes. PR SHA and scheduled/manual
  // grouping stay identical; only the reserved manual branch gets its SHA.
  assert.equal(oldPrefix.split(oldGroup).length, 2);
  assert.equal(newPrefix.split(newGroup).length, 2);
  assert.equal(newPrefix.replace(newGroup, oldGroup), oldPrefix);
  assert.match(newPrefix, /cancel-in-progress: false/);
  const [native, result] = changed.split("  plugin-platform-forward-native:\n")[1].split("  plugin-platform-forward-result:\n");
  assert.match(native, /^    # Historical native roster retained intact[^\n]*\n    # [^\n]*\n    if: \$\{\{ false \}\}\n/);
  const afterCondition = native.split("    needs: plugin-platform-compile-gate\n")[1];
  const priorNative = original.split("  plugin-platform-forward-native:\n")[1].split("  plugin-platform-forward-result:\n")[0].split("    needs: plugin-platform-compile-gate\n")[1];
  assert.equal(afterCondition, priorNative);
  assert.match(result, /test "\$GATE" = success/);
  assert.match(result, /test "\$SCOPE" = frontend-only/);
  assert.match(result, /test "\$FRONTEND" = success/);
  assert.match(result, /test "\$NATIVE" = skipped/);
  const front = changed.split("  plugin-platform-forward-frontend:\n")[1].split("  plugin-platform-forward-native:\n")[0];
  assert.doesNotMatch(front, /\bcargo\s+|\btauri\s+build\b|\bpnpm\s+(?:run\s+)?build\b|\bgit\s+push\b/);
  assert.match(front, /plugin-harness-sdk-scope\.mjs/);
  assert.match(front, /source-scope-after\.json/);
  assert.match(front, /sha256sum \*\.log/);
  assert.match(front, /python3 -B packages\/plugin-sdk\/harness-reference-python\.test\.py/);
  assert.match(front, /Ran 5 tests/);
  assert.match(front, /harness-reference-cross-language\.test\.mjs/);
  assert.match(front, /harness-reference-python-sdk\.test\.ts/);
  assert.match(front, /harness-reference\.typecheck\.mts/);
});
