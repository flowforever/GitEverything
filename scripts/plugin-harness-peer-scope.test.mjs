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
  CONFINEMENT_FIXTURE_TEST,
  CONFINEMENT_FIXTURE_RECEIPT,
  validateConfinementFixtureReceipt,
} from "./plugin-harness-peer-scope.mjs";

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
  assert.equal(receipt.scope, "native-only");
  assert.equal(receipt.changedPaths.length, 9);
  assert.equal(receipt.sourceSha, env.GITHUB_SHA);
  assert.equal(receipt.priorNativeSource, PARENT);
  assert.equal(receipt.priorFrontendSource, "f505cf16661a01d7daa9cf9941c5cce7294b2f72");
  assert.equal(receipt.nativeCompileRequested, true);
  assert.equal(receipt.productionBuildRequested, false);
  assert.equal(receipt.frontendEvidenceReusedAsCurrent, false);
  assert.equal(receipt.sandboxEnforcementVerified, false);
  assert.equal(receipt.externalExecutionAuthorized, false);
  assert.equal(receipt.realProviderConnectionAuthorized, false);
  assert.equal(receipt.peerFixtureOnly, true);
  assert.equal(receipt.linuxSyntheticConfinementReceiptRequired, true);
});

test("reject wrong owner, repository, trigger, branch and profile and invalid source SHA", () => {
  for (const [key, value] of Object.entries({
    GITHUB_REPOSITORY: "other/GitEverything",
    GITHUB_REPOSITORY_ID: "1",
    GITHUB_EVENT_NAME: "pull_request",
    GITHUB_REF: "refs/heads/master",
    PROFILE: "daily",
    GITHUB_SHA: "master",
  })) assert.throws(() => validateScope(fixture(), { ...env, [key]: value }), /Harness peer scope/);
});

test("reject foreign checkout, non-direct or multiple parent, wrong prior tree and dirty files", () => {
  for (const [key, value] of Object.entries({
    head: "c".repeat(40), tree: "no", parents: `${PARENT} ${env.GITHUB_SHA}`,
    parentTree: "c".repeat(40), dirty: " M src/App.tsx",
  })) assert.throws(() => validateScope({ ...fixture(), [key]: value }, env), /Harness peer scope/);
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

test("ordinary workflows remain byte-identical, frontend is disabled and all native exact checks are required", () => {
  const workflowPath = ".github/workflows/e2e-regression.yml";
  const original = execFileSync("git", ["show", `${PARENT}:${workflowPath}`], { encoding: "utf8" });
  const changed = execFileSync("git", ["show", `HEAD:${workflowPath}`], { encoding: "utf8" });
  const scope = "  # Reserved source-only experiment.";
  assert.equal(changed.split(scope)[0], original.split(scope)[0]);
  const [native, result] = changed.split("  plugin-platform-forward-native:\n")[1].split("  plugin-platform-forward-result:\n");
  assert.doesNotMatch(native, /if: \$\{\{ false \}\}/);
  assert.equal((native.match(/expected: 90/g) ?? []).length, 1);
  assert.equal((native.match(/expected: 86/g) ?? []).length, 1);
  assert.equal((native.match(/expected: 80/g) ?? []).length, 1);
  assert.equal((native.match(/harness_selection::tests::harness_selection_/g) ?? []).length, 5);
  assert.equal((native.match(/harness_process::peer::tests::private_peer_/g) ?? []).length, 5);
  assert.match(native, /CONFINEMENT_PROBE_DENIED/);
  assert.match(native, /extensions::confinement_fixture::trusted_synthetic_child_only_confines_fixture_and_reaps/);
  assert.match(native, /extensions::confinement_fixture::fixed_filter_is_fail_closed_and_cannot_allow_network_or_exec/);
  assert.match(native, /validateConfinementFixtureReceipt/);
  assert.match(native, /GE_INTERNAL_CONFINEMENT_FIXTURE_MODE/);
  assert.match(native, /GE_INTERNAL_CONFINEMENT_PROBE_CHILD/);
  assert.match(native, /plugin-harness-peer-scope.mjs/);
  assert.match(native, /actual-native-tests.sorted/);
  assert.match(native, /diff -u /);
  assert.match(native, /local_review_comparison_uses_exact_branches_and_rejects_moved_tips/);
  assert.match(native, /private_broker_cache_never_resolves_or_launches_a_cold_or_relative_git/);
  assert.match(result, /test "\$GATE" = success/);
  assert.match(result, /test "\$SCOPE" = native-only/);
  assert.match(result, /test "\$FRONTEND" = skipped/);
  assert.match(result, /test "\$NATIVE" = success/);
  const front = changed.split("  plugin-platform-forward-frontend:\n")[1].split("  plugin-platform-forward-native:\n")[0];
  assert.match(front, /^    if: \$\{\{ false \}\}/);
  const previousFront = original.split("  plugin-platform-forward-frontend:\n")[1].split("  plugin-platform-forward-native:\n")[0];
  assert.equal(front, previousFront);
  assert.doesNotMatch(native, /tauri build|git push|pnpm run build/);
});

const positiveResult = "test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 765 filtered out; finished in 0.31s";
test("one exact scoped Linux TSYNC receipt is required; allow only the actual libtest prefix form", () => {
  for (const marker of [CONFINEMENT_FIXTURE_RECEIPT, `test ${CONFINEMENT_FIXTURE_TEST} ... ${CONFINEMENT_FIXTURE_RECEIPT}`]) {
    assert.equal(validateConfinementFixtureReceipt(`${marker}\nok\n${positiveResult}\n`), "synthetic-only");
  }
});
test("unavailable, wrong, duplicate, mixed, generic success or missing receipts never qualify", () => {
  for (const marker of ["", "GE_CONFINEMENT_FIXTURE_UNAVAILABLE enforcement=false",
    CONFINEMENT_FIXTURE_RECEIPT.replace("landlock_tsync=true", "landlock_tsync=false"),
    CONFINEMENT_FIXTURE_RECEIPT.replace("production_sandbox=false", "production_sandbox=true"),
    CONFINEMENT_FIXTURE_RECEIPT + "\n" + CONFINEMENT_FIXTURE_RECEIPT,
    CONFINEMENT_FIXTURE_RECEIPT + "\nGE_CONFINEMENT_FIXTURE_UNAVAILABLE enforcement=false",
    CONFINEMENT_FIXTURE_RECEIPT + " trailing", "test foreign ... " + CONFINEMENT_FIXTURE_RECEIPT]) {
    assert.throws(() => validateConfinementFixtureReceipt(`${marker}\n${positiveResult}\n`), /TSYNC proof/);
  }
  assert.throws(() => validateConfinementFixtureReceipt(CONFINEMENT_FIXTURE_RECEIPT), /TSYNC proof/);
  assert.throws(() => validateConfinementFixtureReceipt(CONFINEMENT_FIXTURE_RECEIPT + "\n" + positiveResult.replace("0 failed", "1 failed")), /TSYNC proof/);
});
