import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  verifyCaseAdmission,
  verifyContractMarkdownCase,
  verifyNativeGitCase,
  verifyRendererMarkdownCase,
} from "./e2e-case-admission.mjs";

// These are synthetic validator unit fixtures, never catalog evidence.
const reportFor = (platform = "linux") => {
  const mac = platform === "macos";
  return {
    platform,
    layer: "native",
    outcome: "subchecks-passed",
    ...(mac ? { phase: "seeded" } : {}),
    sourceSha: "d".repeat(40),
    ...(platform === "linux"
      ? {}
      : {
          instrumentation: {
            instrumented: true,
            sourceSha: "d".repeat(40),
            existingPackageIdentitiesUnchanged: true,
          },
        }),
    checks: [
      {
        id: "GE-GIT-001",
        name: mac
          ? "real macOS GUI Stage changes only index"
          : "real GUI Stage changes only index",
        result: "passed",
        details: {
          exactIndex: true,
          headUnchanged: true,
          workingFileUnchanged: true,
          branchUnchanged: true,
        },
      },
      {
        id: "GE-GIT-001",
        name: mac
          ? "real macOS GUI Unstage preserves working file and HEAD"
          : "real GUI Unstage preserves working file and HEAD",
        result: "passed",
        details: {
          indexRestored: true,
          workingFileUnchanged: true,
          headUnchanged: true,
          branchUnchanged: true,
        },
      },
      {
        id: "GE-GIT-001",
        name: "real GUI Commit writes only exact staged tree, parent and message",
        result: "passed",
        details: {
          workingFileUnchanged: true,
          cleanIndex: true,
          singleCommit: true,
          remoteFree: true,
          commitParentExact: true,
          commitTreeExact: true,
          commitMessageExact: true,
          committedFileExact: true,
          cleanWorkingTree: true,
          oldHead: "a".repeat(40),
          newHead: "b".repeat(40),
          stagedTree: "c".repeat(40),
          branch: "main",
        },
      },
    ],
  };
};
test("complete policy has distinct Stage, Unstage and exact Commit proof on each platform", () => {
  for (const platform of ["linux", "windows", "macos"])
    verifyNativeGitCase(reportFor(platform), platform);
});
test("missing stage working-file invariant, partial/duplicate/failed report, invented commit or wrong instrumentation never count", () => {
  for (const mutate of [
    (r) => delete r.checks[0].details.workingFileUnchanged,
    (r) => r.checks.pop(),
    (r) => r.checks.push(r.checks[0]),
    (r) => {
      r.outcome = "failed";
    },
    (r) => {
      r.checks[2].details.newHead = r.checks[2].details.oldHead;
    },
    (r) => {
      r.checks[2].details.commitTreeExact = false;
    },
  ]) {
    const r = reportFor();
    mutate(r);
    assert.throws(() => verifyNativeGitCase(r, "linux"));
  }
  const m = reportFor("macos");
  m.instrumentation.existingPackageIdentitiesUnchanged = false;
  assert.throws(() => verifyNativeGitCase(m, "macos"));
});
const markdownReport = () => ({
  platform: "linux",
  layer: "renderer-e2e",
  outcome: "subchecks-passed",
  errors: [],
  checks: [
    "default-markdown-diff-and-slow-tree-anchor",
    "actual-markdown-four-modes-exact-synthetic-sides-and-reload",
  ].flatMap((check) =>
    ["vertical/light", "compact/dark", "horizontal/light"].map((variant) => ({
      id: "GE-DIF-009",
      check,
      variant,
      suite: "preferences",
      result: "passed",
    })),
  ),
});
test("complete Markdown renderer requires exact four-mode and slow-anchor journeys in all layouts", () => {
  verifyRendererMarkdownCase(markdownReport(), "linux");
  assert.throws(() => verifyRendererMarkdownCase(markdownReport(), "macos"));
  for (const mutate of [
    (r) => r.checks.pop(),
    (r) => {
      r.checks[0] = r.checks[1];
    },
    (r) => {
      r.checks[0].suite = "review";
    },
    (r) => {
      r.checks[0].result = "suite-failed";
    },
    (r) => r.errors.push("unexpected marker"),
    (r) => {
      r.layer = "native";
    },
  ]) {
    const r = markdownReport();
    mutate(r);
    assert.throws(() => verifyRendererMarkdownCase(r, "linux"));
  }
});
function withRepo(fn) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-admission-unit-"));
  function git(...args) {
    const r = spawnSync("git", args, {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
      },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  }
  const commit = () => {
    git("add", ".");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "synthetic",
    );
  };
  try {
    git("init", "-b", "main");
    mkdirSync(path.join(root, "src"));
    writeFileSync(path.join(root, "src", "app.ts"), "baseline");
    commit();
    const baseline = {
      merged_sha: git("rev-parse", "HEAD"),
      tree: git("rev-parse", "HEAD^{tree}"),
    };
    mkdirSync(path.join(root, "test", "e2e"), { recursive: true });
    writeFileSync(path.join(root, "test", "e2e", "test.mjs"), "synthetic");
    commit();
    const landed = git("rev-parse", "HEAD"),
      testedTree = git("rev-parse", "HEAD^{tree}");
    const c = { id: "GE-GIT-001" };
    const result = {
      source_sha: baseline.merged_sha,
      level: "native",
      platform: "linux",
      run_url: "https://github.com/flowforever/GitEverything/actions/runs/123",
      evidence_file:
        "docs/quality/baseline/evidence/GE-GIT-001/native-linux-123.json",
      conclusion: "passed",
    };
    const envelope = {
      schemaVersion: 1,
      caseId: c.id,
      level: "native",
      platform: "linux",
      baselineSha: baseline.merged_sha,
      baselineTree: baseline.tree,
      repository: "flowforever/GitEverything",
      runId: 123,
      attempt: 1,
      jobId: 456,
      artifactId: 789,
      artifactSha256: "c".repeat(64),
      jobConclusion: "success",
      headSha: "e".repeat(40),
      testedSourceSha: "d".repeat(40),
      testedTree,
      landedSourceSha: landed,
    };
    const report = {
      ...reportFor(),
      githubRunId: "123",
      sourceTree: testedTree,
      sourceIdentity: {
        sourceSha: envelope.testedSourceSha,
        sourceTree: testedTree,
        baselineSha: baseline.merged_sha,
        baselineTree: baseline.tree,
        productEquivalent: true,
        checkedBase: baseline.merged_sha,
        sourceRelation: "exact-product-test-only-delta",
        nonTestChanges: [],
      },
    };
    const evidence = path.join(root, result.evidence_file);
    mkdirSync(path.dirname(evidence), { recursive: true });
    const persist = () => {
      envelope.reportText = JSON.stringify(report);
      envelope.reportSha256 = createHash("sha256")
        .update(envelope.reportText)
        .digest("hex");
      writeFileSync(evidence, JSON.stringify(envelope));
    };
    persist();
    fn({
      root,
      baseline,
      c,
      result,
      envelope,
      report,
      persist,
      git,
      commit,
      evidence,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
test("admission binds actual source report digest, tested tree and landed equivalent Git tree", () =>
  withRepo((x) => {
    assert.equal(verifyCaseAdmission(x.c, x.result, x.baseline, x.root), true);
    x.envelope.reportText += " ";
    writeFileSync(x.evidence, JSON.stringify(x.envelope));
    assert.throws(
      () => verifyCaseAdmission(x.c, x.result, x.baseline, x.root),
      /digest mismatch/,
    );
  }));
test("wrong run, product delta, or wrong Case cannot be credited", () =>
  withRepo((x) => {
    const check = () => verifyCaseAdmission(x.c, x.result, x.baseline, x.root);
    x.report.githubRunId = "124";
    x.persist();
    assert.throws(check);
    x.report.githubRunId = "123";
    x.persist();
    assert.throws(
      () =>
        verifyCaseAdmission({ id: "GE-APP-001" }, x.result, x.baseline, x.root),
      /not implemented/,
    );
    writeFileSync(path.join(x.root, "src", "app.ts"), "PRODUCT DIFFERENCE");
    x.commit();
    x.envelope.landedSourceSha = x.git("rev-parse", "HEAD");
    x.envelope.testedTree = x.git("rev-parse", "HEAD^{tree}");
    x.report.sourceTree = x.envelope.testedTree;
    x.report.sourceIdentity.sourceTree = x.envelope.testedTree;
    x.persist();
    assert.throws(check, /product changes/);
  }));

test("renderer admission envelope remains bound to exact released tree and artifact report", () =>
  withRepo((x) => {
    const result = {
      ...x.result,
      level: "renderer-e2e",
      evidence_file:
        "docs/quality/baseline/evidence/GE-DIF-009/renderer-e2e-linux-123.json",
    };
    const envelope = {
      ...x.envelope,
      caseId: "GE-DIF-009",
      level: result.level,
    };
    const report = { ...x.report, ...markdownReport() };
    const location = path.join(x.root, result.evidence_file);
    mkdirSync(path.dirname(location), { recursive: true });
    const persist = () => {
      envelope.reportText = JSON.stringify(report);
      envelope.reportSha256 = createHash("sha256")
        .update(envelope.reportText)
        .digest("hex");
      writeFileSync(location, JSON.stringify(envelope));
    };
    persist();
    assert.equal(
      verifyCaseAdmission({ id: envelope.caseId }, result, x.baseline, x.root),
      true,
    );
    report.checks.pop();
    persist();
    assert.throws(() =>
      verifyCaseAdmission({ id: envelope.caseId }, result, x.baseline, x.root),
    );
  }));

// Independent named test fixtures are synthetic, never coverage evidence.
test("Markdown contract layer rejects missing exact persistence/hydration and incomplete Vitest runs", () => {
  const names = [
    [
      "src/test/markdown-comparison.test.tsx",
      "anchors unchanged blocks and aligns list additions and table rows",
    ],
    [
      "src/test/markdown-comparison.test.tsx",
      "defaults to New and switches Old, Diff, and Raw, with keyboard resizing",
    ],
    [
      "src/test/markdown-comparison.test.tsx",
      "reads exact renamed paths and never paints failed reads as additions",
    ],
    [
      "src/test/markdown-comparison.test.tsx",
      "loads the same relative image using each exact revision and renamed directory",
    ],
    [
      "src/test/view-preferences.test.tsx",
      "persists every Markdown mode across viewers and fresh mounts",
    ],
    [
      "src/test/view-preferences.test.tsx",
      "uses only available exact versions, without overwriting remembered mode",
    ],
    [
      "src/test/markdown-comparison.test.tsx",
      "holds rendered comparison until both exact asynchronous snapshots arrive",
    ],
  ];
  const report = {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "c".repeat(64),
    actualTests: { total: 100, passed: 100, failed: 0, pending: 0 },
    cases: [
      {
        id: "GE-DIF-009",
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions: names.map(([path, title]) => ({
          path,
          title,
          status: "passed",
          fullName: `suite ${title}`,
        })),
      },
    ],
  };
  verifyContractMarkdownCase(report, "linux");
  for (const mutate of [
    (r) => r.cases[0].assertions.pop(),
    (r) => {
      r.cases[0].assertions[0].status = "pending";
    },
    (r) => {
      r.actualTests.passed = 99;
    },
    (r) => {
      r.profile = "mapped-contract-only";
    },
    (r) => {
      r.reportSha256 = "fake";
    },
  ]) {
    const bad = structuredClone(report);
    mutate(bad);
    assert.throws(() => verifyContractMarkdownCase(bad, "linux"));
  }
});
