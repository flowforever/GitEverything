import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { verifyCaseAdmission } from "./e2e-case-admission.mjs";
import { nativeWorktreePolicy } from "./e2e-native-worktree-admission.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const git = (root, ...args) => {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trimEnd();
};
const digest = (s) => createHash("sha256").update(s).digest("hex");
const reportFixture = (cid) => {
  const file =
    "e2e-native-" +
    (cid === "GE-WT-001" ? "worktree-create" : "global-worktrees") +
    "-policy.test.py";
  const r = spawnSync(
    "python3",
    [
      "-c",
      `import importlib.util,json; s=importlib.util.spec_from_file_location("t",${JSON.stringify(path.join(here, file))});m=importlib.util.module_from_spec(s);s.loader.exec_module(m);print(json.dumps(m.synthetic()["native-case-evidence.json"]))`,
    ],
    { encoding: "utf8", maxBuffer: 1024 * 1024 },
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
test("ordinary full JS admission dispatch accepts only both exact Linux native Worktree envelopes and landed producer", () => {
  for (const cid of ["GE-WT-001", "GE-WT-002"]) {
    const root = mkdtempSync(path.join(os.tmpdir(), "ge-wt-admission-unit-"));
    try {
      const policy = nativeWorktreePolicy({
        caseId: cid,
        level: "native",
        platform: "linux",
      });
      assert.ok(policy);
      git(root, "init", "-b", "main");
      git(root, "config", "user.name", "Fixture");
      git(root, "config", "user.email", "fixture@example.invalid");
      git(root, "config", "commit.gpgsign", "false");
      writeFileSync(path.join(root, "app.txt"), "immutable baseline");
      git(root, "add", "app.txt");
      git(root, "commit", "-m", "baseline");
      const baseline = {
        merged_sha: git(root, "rev-parse", "HEAD"),
        tree: git(root, "rev-parse", "HEAD^{tree}"),
      };
      mkdirSync(path.join(root, "scripts"));
      writeFileSync(
        path.join(root, policy.producerPath),
        readFileSync(path.join(here, "..", policy.producerPath)),
      );
      mkdirSync(path.join(root, ".github/workflows"), { recursive: true });
      writeFileSync(
        path.join(root, ".github/workflows/e2e-regression.yml"),
        "# historical independently built fixture\n",
      );
      git(root, "add", "scripts", ".github");
      git(root, "commit", "-m", "reviewed producer");
      const landedSourceSha = git(root, "rev-parse", "HEAD"),
        testedTree = git(root, "rev-parse", "HEAD^{tree}");
      const report = reportFixture(cid);
      report.sourceSha = landedSourceSha;
      report.sourceTree = testedTree;
      Object.assign(report.sourceIdentity, {
        sourceSha: landedSourceSha,
        sourceTree: testedTree,
        baselineSha: baseline.merged_sha,
        baselineTree: baseline.tree,
        checkedBase: baseline.merged_sha,
      });
      report.networkIsolation.sourceSha = landedSourceSha;
      const reportText = JSON.stringify(report),
        runId = 123,
        attempt = 1;
      const envelope = {
        schemaVersion: 1,
        caseId: cid,
        platform: "linux",
        level: "native",
        baselineSha: baseline.merged_sha,
        baselineTree: baseline.tree,
        repository: "flowforever/GitEverything",
        runId,
        attempt,
        jobId: 456,
        artifactId: 789,
        artifactSha256: "d".repeat(64),
        jobConclusion: "success",
        headSha: landedSourceSha,
        testedSourceSha: landedSourceSha,
        testedTree,
        landedSourceSha,
        reportText,
        reportSha256: digest(reportText),
        nativeProof: {
          scenario: policy.scenario,
          producerPath: policy.producerPath,
          producerSha256: policy.producerSha256,
          artifactName: `e2e-native-linux-expanded-${policy.scenario}-123-attempt-1`,
          runConclusion: "success",
          runAttempt: attempt,
        },
      };
      const result = {
        level: "native",
        platform: "linux",
        source_sha: baseline.merged_sha,
        evidence_file: `docs/quality/baseline/evidence/${cid}/native-linux-123.json`,
        run_url:
          "https://github.com/flowforever/GitEverything/actions/runs/123",
      };
      const file = path.join(root, result.evidence_file);
      mkdirSync(path.dirname(file), { recursive: true });
      const validate = (e, resultOverride = result) => {
        writeFileSync(file, JSON.stringify(e));
        return verifyCaseAdmission({ id: cid }, resultOverride, baseline, root);
      };
      assert.equal(validate(envelope), true);
      for (const mutate of [
        (e) => (e.nativeProof.runConclusion = "failure"),
        (e) => (e.nativeProof.runAttempt = 2),
        (e) => (e.nativeProof.producerSha256 = "f".repeat(64)),
        (e) => (e.nativeProof.artifactName = "wrong"),
        (e) => (e.landedSourceSha = baseline.merged_sha),
        (e) => (e.reportSha256 = "f".repeat(64)),
      ]) {
        const bad = structuredClone(envelope);
        mutate(bad);
        assert.throws(() => validate(bad));
      }
      assert.throws(() =>
        validate(envelope, { ...result, platform: "windows" }),
      );
      const bad = structuredClone(envelope);
      const r = JSON.parse(bad.reportText);
      r.checks.pop();
      bad.reportText = JSON.stringify(r);
      bad.reportSha256 = digest(bad.reportText);
      assert.throws(() => validate(bad));
      // The cutover mode must be explicit and bound to the exact source,
      // current scenario and distinct builder and aggregate artifacts.
      writeFileSync(
        path.join(root, ".github/workflows/e2e-regression.yml"),
        "name: Native Linux build-once canonical aggregate\n",
      );
      git(root, "add", ".github");
      git(root, "commit", "-m", "canonical build-once fixture");
      const cut = structuredClone(envelope);
      cut.landedSourceSha =
        cut.headSha =
        cut.testedSourceSha =
          git(root, "rev-parse", "HEAD");
      cut.testedTree = git(root, "rev-parse", "HEAD^{tree}");
      const cutReport = JSON.parse(cut.reportText);
      cutReport.sourceSha = cut.testedSourceSha;
      cutReport.sourceTree = cut.testedTree;
      cutReport.sourceIdentity.sourceSha = cut.testedSourceSha;
      cutReport.sourceIdentity.sourceTree = cut.testedTree;
      cutReport.networkIsolation.sourceSha = cut.testedSourceSha;
      cut.reportText = JSON.stringify(cutReport);
      cut.reportSha256 = digest(cut.reportText);
      assert.throws(() => validate(cut));
      cut.nativeExecutionMode = "canonical-build-once";
      assert.throws(() => validate(cut));
      cut.nativeBuildOnceProof = {
        mode: "canonical-build-once",
        runId: cut.runId,
        attempt: cut.attempt,
        testedSourceSha: cut.testedSourceSha,
        testedTree: cut.testedTree,
        scenario: policy.scenario,
        scenarioJobId: cut.jobId,
        scenarioArtifactId: cut.artifactId,
        scenarioArtifactSha256: cut.artifactSha256,
        verifiedCheckCount: 68,
        builderJobId: 1,
        builderArtifactId: 2,
        aggregateJobId: 3,
        aggregateArtifactId: 4,
        builderArtifactSha256: "a".repeat(64),
        builderManifestSha256: "b".repeat(64),
        aggregateArtifactSha256: "c".repeat(64),
        aggregateReportSha256: "e".repeat(64),
      };
      assert.equal(validate(cut), true);
      for (const edit of [
        (q) => q.nativeBuildOnceProof.attempt++,
        (q) => q.nativeBuildOnceProof.verifiedCheckCount--,
        (q) => (q.nativeBuildOnceProof.aggregateJobId = q.jobId),
        (q) => (q.nativeBuildOnceProof.builderArtifactId = q.artifactId),
        (q) => (q.nativeBuildOnceProof.testedTree = "a".repeat(40)),
        (q) => (q.nativeBuildOnceProof.scenarioArtifactSha256 = "e".repeat(64)),
      ]) {
        const q = structuredClone(cut);
        edit(q);
        assert.throws(() => validate(q));
      }
      // The actual blob must match the pinned producer, not a current modified file.
      writeFileSync(path.join(root, policy.producerPath), "altered");
      git(root, "add", "scripts");
      git(root, "commit", "-m", "wrong producer");
      const changed = git(root, "rev-parse", "HEAD"),
        tree = git(root, "rev-parse", "HEAD^{tree}");
      const fake = structuredClone(envelope);
      fake.landedSourceSha = changed;
      fake.testedTree = tree;
      const fr = JSON.parse(fake.reportText);
      fr.sourceTree = tree;
      fr.sourceIdentity.sourceTree = tree;
      fake.reportText = JSON.stringify(fr);
      fake.reportSha256 = digest(fake.reportText);
      assert.throws(() => validate(fake));
      git(root, "checkout", "--detach", baseline.merged_sha);
      assert.throws(() => validate(envelope));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});
