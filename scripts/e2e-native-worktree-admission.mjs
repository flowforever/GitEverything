// The durable supplement envelope is limited to the two reviewed Linux native
// Worktree cells. The independent Python audit must also obtain the actual CI
// archive, exact attempt metadata and source blob before a new row can land.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  NATIVE_GLOBAL_WORKTREES_PRODUCER_SHA256,
  nativeGlobalWorktreesPolicy,
  verifyNativeGlobalWorktreesProducer,
  verifyNativeGlobalWorktreesReport,
} from "./e2e-native-global-worktrees-policy.mjs";
import {
  NATIVE_CROSS_REPO_PRODUCER_SHA256,
  nativeCrossRepoCreatePolicy,
  verifyNativeCrossRepoCreateProducer,
  verifyNativeCrossRepoCreateReport,
} from "./e2e-native-worktree-create-policy.mjs";
export function nativeWorktreePolicy(env) {
  const create = nativeCrossRepoCreatePolicy(env),
    global = nativeGlobalWorktreesPolicy(env);
  if (create)
    return {
      scenario: create,
      producerPath: "scripts/e2e-native-cross-repo-create.mjs",
      producerSha256: NATIVE_CROSS_REPO_PRODUCER_SHA256,
      verifyReport: verifyNativeCrossRepoCreateReport,
      verifyProducer: verifyNativeCrossRepoCreateProducer,
    };
  if (global)
    return {
      scenario: global,
      producerPath: "scripts/e2e-native-global-worktrees.mjs",
      producerSha256: NATIVE_GLOBAL_WORKTREES_PRODUCER_SHA256,
      verifyReport: verifyNativeGlobalWorktreesReport,
      verifyProducer: verifyNativeGlobalWorktreesProducer,
    };
  return null;
}
const sha = /^[a-f0-9]{40}$/;
function gitBytes(root, args) {
  const r = spawnSync("git", args, { cwd: root, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(r.status, 0, "Unable to verify landed Worktree evidence source");
  return r.stdout;
}
export function verifyNativeWorktreeAdmission(envelope, report, root) {
  const p = nativeWorktreePolicy(envelope);
  assert.ok(p, "No exact Worktree native policy");
  assert.equal(envelope.jobConclusion, "success");
  assert.ok(
    Number.isSafeInteger(envelope.attempt) &&
      envelope.attempt > 0 &&
      Number.isSafeInteger(envelope.runId) &&
      envelope.runId > 0,
  );
  const expected = {
    scenario: p.scenario,
    producerPath: p.producerPath,
    producerSha256: p.producerSha256,
    artifactName: `e2e-native-linux-expanded-${p.scenario}-${envelope.runId}-attempt-${envelope.attempt}`,
    runConclusion: "success",
    runAttempt: envelope.attempt,
  };
  assert.deepEqual(
    envelope.nativeProof,
    expected,
    "Wrong native scenario/source/attempt",
  );
  p.verifyReport(report, envelope.platform, envelope.caseId);
  assert.match(envelope.landedSourceSha, sha);
  // The ordinary admission gate already checks exact baseline/tree equivalence.
  // Do not allow a locally present but unmerged side-branch blob as the producer.
  gitBytes(root, [
    "merge-base",
    "--is-ancestor",
    envelope.landedSourceSha,
    "HEAD",
  ]);
  p.verifyProducer(
    gitBytes(root, ["show", envelope.landedSourceSha + ":" + p.producerPath]),
  );
  const workflow = gitBytes(root, [
    "show",
    envelope.landedSourceSha + ":.github/workflows/e2e-regression.yml",
  ]).toString("utf8");
  const cutover = workflow.includes(
    "name: Native Linux build-once canonical aggregate",
  );
  if (!cutover) {
    assert.equal(envelope.nativeExecutionMode, undefined);
    assert.equal(envelope.nativeBuildOnceProof, undefined);
    return;
  }
  if (envelope.nativeExecutionMode === "serial-nonpilot") {
    // The independent live audit rechecks the actual run event, PR scope and
    // canonical serial job. This flag alone cannot qualify a proof.
    assert.equal(envelope.nativeBuildOnceProof, undefined);
    return;
  }
  assert.equal(envelope.nativeExecutionMode, "canonical-build-once");
  const proof = envelope.nativeBuildOnceProof;
  assert.ok(proof && typeof proof === "object");
  assert.deepEqual(
    [
      proof.mode,
      proof.runId,
      proof.attempt,
      proof.testedSourceSha,
      proof.testedTree,
      proof.scenario,
      proof.scenarioJobId,
      proof.scenarioArtifactId,
      proof.scenarioArtifactSha256,
      proof.verifiedCheckCount,
    ],
    [
      "canonical-build-once",
      envelope.runId,
      envelope.attempt,
      envelope.testedSourceSha,
      envelope.testedTree,
      p.scenario,
      envelope.jobId,
      envelope.artifactId,
      envelope.artifactSha256,
      68,
    ],
  );
  assert.equal(
    new Set([proof.scenarioJobId, proof.builderJobId, proof.aggregateJobId])
      .size,
    3,
  );
  assert.equal(
    new Set([
      proof.scenarioArtifactId,
      proof.builderArtifactId,
      proof.aggregateArtifactId,
    ]).size,
    3,
  );
  for (const k of [
    "builderJobId",
    "aggregateJobId",
    "builderArtifactId",
    "aggregateArtifactId",
  ])
    assert.ok(Number.isSafeInteger(proof[k]) && proof[k] > 0);
  for (const k of [
    "builderArtifactSha256",
    "builderManifestSha256",
    "aggregateArtifactSha256",
    "aggregateReportSha256",
  ])
    assert.match(proof[k], /^[a-f0-9]{64}$/);
}
