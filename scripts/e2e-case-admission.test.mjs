import { BACKEND_CHECKS } from "./e2e-backend-contract.mjs";
import { MR_METADATA_CONTRACT_POLICIES } from "./e2e-mr-metadata-contract-policy.mjs";
import { MR_ENTRY_RENDERER_POLICIES } from "./e2e-mr-entry-layer-policy.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { AI_INTEGRATION_CONTRACT_POLICIES } from "./e2e-ai-integration-layer-policy.mjs";
import {
  verifyCaseAdmission,
  verifyContractGitCase,
  verifyContractMarkdownCase,
  verifyContractMrLocalCase,
  verifyContractMyWorkIssueCase,
  verifyContractRepoActionsCase,
  verifyContractRepoGridCase,
  verifyContractRepoIdentityCase,
  verifyContractRepoNavigationCase,
  verifyContractRepoPinsCase,
  verifyContractWatchedMrCase,
  verifyNativeGitCase,
  verifyRendererGitCase,
  verifyRendererMarkdownCase,
  verifyRendererMrLocalCase,
  verifyRendererMyWorkIssueCase,
  verifyRendererRepoActionsCase,
  verifyRendererRepoGridCase,
  verifyRendererRepoIdentityCase,
  verifyRendererRepoNavigationCase,
  verifyRendererRepoPinsCase,
  verifyRendererWatchedMrCase,
  verifyWatchedMrBackendProof,
} from "./e2e-case-admission.mjs";
import { DIFF_RENDERER_POLICIES } from "./e2e-diff-renderer-policy.mjs";
import {DIFF_LAYER_CONTRACT_POLICIES} from "./e2e-diff-layer-policy.mjs";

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

test("GE-DIF-008 complete renderer policy rejects using renderer evidence as independent contract or native evidence", () =>
  withRepo((x) => {
    const caseId = "GE-DIF-008";
    const result = {
      ...x.result,
      level: "renderer-e2e",
      evidence_file:
        "docs/quality/baseline/evidence/GE-DIF-008/renderer-e2e-linux-123.json",
    };
    const envelope = { ...x.envelope, caseId, level: result.level };
    const full = DIFF_RENDERER_POLICIES[caseId].map((row) => ({
      ...row,
      result: "passed",
    }));
    const report = {
      ...x.report,
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: full,
    };
    const location = path.join(x.root, result.evidence_file);
    mkdirSync(path.dirname(location), { recursive: true });
    const persist = () => {
      envelope.reportText = JSON.stringify(report);
      envelope.reportSha256 = createHash("sha256")
        .update(envelope.reportText)
        .digest("hex");
      writeFileSync(location, JSON.stringify(envelope));
    };
    const check = () =>
      verifyCaseAdmission({ id: caseId }, result, x.baseline, x.root);
    persist();
    assert.equal(check(), true);
    // Each original and new evidence row must survive the complete envelope.
    for (const row of full) {
      report.checks = full.filter((candidate) => candidate !== row);
      persist();
      assert.throws(check, /Missing\/extra renderer markers/);
    }
    report.checks = full;
    persist();
    for (const level of ["native", "contract"]) {
      assert.throws(
        () =>
          verifyCaseAdmission(
            { id: caseId },
            { ...result, level },
            x.baseline,
            x.root,
          ),
        level === "native" ? /not implemented/ : /renderer-e2e[\s\S]*contract/,
      );
    }
    assert.throws(
      () =>
        verifyCaseAdmission(
          { id: caseId },
          { ...result, platform: "macos" },
          x.baseline,
          x.root,
        ),
      /not implemented/,
    );
  }));

test("GE-DIF-011 complete renderer policy is wired through the released-source admission envelope, not native", () =>
  withRepo((x) => {
    const caseId = "GE-DIF-011";
    const result = {
      ...x.result,
      level: "renderer-e2e",
      evidence_file:
        "docs/quality/baseline/evidence/GE-DIF-011/renderer-e2e-linux-123.json",
    };
    const envelope = { ...x.envelope, caseId, level: result.level };
    const full = DIFF_RENDERER_POLICIES[caseId].map((row) => ({
      ...row,
      result: "passed",
    }));
    const report = {
      ...x.report,
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: full,
    };
    const location = path.join(x.root, result.evidence_file);
    mkdirSync(path.dirname(location), { recursive: true });
    const persist = () => {
      envelope.reportText = JSON.stringify(report);
      envelope.reportSha256 = createHash("sha256")
        .update(envelope.reportText)
        .digest("hex");
      writeFileSync(location, JSON.stringify(envelope));
    };
    const check = () =>
      verifyCaseAdmission({ id: caseId }, result, x.baseline, x.root);
    persist();
    assert.equal(check(), true);
    // Each original and new evidence row must survive the complete envelope.
    for (const row of full) {
      report.checks = full.filter((candidate) => candidate !== row);
      persist();
      assert.throws(check, /Missing\/extra renderer markers/);
    }
    report.checks = full;
    persist();
    for (const level of ["native"]) {
      assert.throws(
        () =>
          verifyCaseAdmission(
            { id: caseId },
            { ...result, level },
            x.baseline,
            x.root,
          ),
        /not implemented/,
      );
    }
    assert.throws(
      () =>
        verifyCaseAdmission(
          { id: caseId },
          { ...result, platform: "macos" },
          x.baseline,
          x.root,
        ),
      /not implemented/,
    );
  }));

test("GE-DIF-012 complete renderer policy is wired through the released-source admission envelope, not native", () =>
  withRepo((x) => {
    const caseId = "GE-DIF-012";
    const result = {
      ...x.result,
      level: "renderer-e2e",
      evidence_file:
        "docs/quality/baseline/evidence/GE-DIF-012/renderer-e2e-linux-123.json",
    };
    const envelope = { ...x.envelope, caseId, level: result.level };
    const full = DIFF_RENDERER_POLICIES[caseId].map((row) => ({
      ...row,
      result: "passed",
    }));
    const report = {
      ...x.report,
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: full,
    };
    const location = path.join(x.root, result.evidence_file);
    mkdirSync(path.dirname(location), { recursive: true });
    const persist = () => {
      envelope.reportText = JSON.stringify(report);
      envelope.reportSha256 = createHash("sha256")
        .update(envelope.reportText)
        .digest("hex");
      writeFileSync(location, JSON.stringify(envelope));
    };
    const check = () =>
      verifyCaseAdmission({ id: caseId }, result, x.baseline, x.root);
    persist();
    assert.equal(check(), true);
    // Each original and new evidence row must survive the complete envelope.
    for (const row of full) {
      report.checks = full.filter((candidate) => candidate !== row);
      persist();
      assert.throws(check, /Missing\/extra renderer markers/);
    }
    report.checks = full;
    persist();
    for (const level of ["native"]) {
      assert.throws(
        () =>
          verifyCaseAdmission(
            { id: caseId },
            { ...result, level },
            x.baseline,
            x.root,
          ),
        /not implemented/,
      );
    }
    assert.throws(
      () =>
        verifyCaseAdmission(
          { id: caseId },
          { ...result, platform: "macos" },
          x.baseline,
          x.root,
        ),
      /not implemented/,
    );
  }));

test("GE-DIF-014 complete renderer policy is wired through the released-source admission envelope, not native", () =>
  withRepo((x) => {
    const caseId = "GE-DIF-014";
    const result = {
      ...x.result,
      level: "renderer-e2e",
      evidence_file:
        "docs/quality/baseline/evidence/GE-DIF-014/renderer-e2e-linux-123.json",
    };
    const envelope = { ...x.envelope, caseId, level: result.level };
    const full = DIFF_RENDERER_POLICIES[caseId].map((row) => ({
      ...row,
      result: "passed",
    }));
    const report = {
      ...x.report,
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: full,
    };
    const location = path.join(x.root, result.evidence_file);
    mkdirSync(path.dirname(location), { recursive: true });
    const persist = () => {
      envelope.reportText = JSON.stringify(report);
      envelope.reportSha256 = createHash("sha256")
        .update(envelope.reportText)
        .digest("hex");
      writeFileSync(location, JSON.stringify(envelope));
    };
    const check = () =>
      verifyCaseAdmission({ id: caseId }, result, x.baseline, x.root);
    persist();
    assert.equal(check(), true);
    // Each original and new evidence row must survive the complete envelope.
    for (const row of full) {
      report.checks = full.filter((candidate) => candidate !== row);
      persist();
      assert.throws(check, /Missing\/extra renderer markers/);
    }
    report.checks = full;
    persist();
    for (const level of ["native"]) {
      assert.throws(
        () =>
          verifyCaseAdmission(
            { id: caseId },
            { ...result, level },
            x.baseline,
            x.root,
          ),
        /not implemented/,
      );
    }
    assert.throws(
      () =>
        verifyCaseAdmission(
          { id: caseId },
          { ...result, platform: "macos" },
          x.baseline,
          x.root,
        ),
      /not implemented/,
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

// Independent synthetic Git layer validator fixtures (never evidence).
const gitRendererReport = () => ({
  platform: "linux",
  layer: "renderer-e2e",
  outcome: "subchecks-passed",
  errors: [],
  checks: ["1440/light", "1024/dark"].map((variant) => ({
    id: "GE-GIT-001",
    check: "real-renderer-stage-unstage-commit-exact-wire-unrelated-file",
    suite: "repo",
    variant,
    result: "passed",
  })),
});
const gitContractReport = () => ({
  platform: "linux",
  profile: "all-contract",
  outcome: "passed",
  exitCode: 0,
  reportSha256: "a".repeat(64),
  actualTests: { total: 100, passed: 100, failed: 0, pending: 0 },
  cases: [
    {
      id: "GE-GIT-001",
      level: "contract",
      platform: "linux",
      result: "subchecks-passed",
      assertions: [
        [
          "src/test/commit-form-disclosure.test.tsx",
          "starts compact and never commits just by expanding",
        ],
        [
          "src/test/commit-form-disclosure.test.tsx",
          "keeps the draft when collapsed and starts closed in a different worktree",
        ],
        [
          "src/test/changes-context-menu.test.tsx",
          "F2: a staged row unstages and offers no Discard",
        ],
        [
          "src/test/changes-context-menu.test.tsx",
          "B2: Stage counts the reachable rows and disables at none",
        ],
        [
          "src/test/e2e-git-mutation-contract.test.tsx",
          "Stage sends exact checkout and paths offline, invalidating only mutable local reads",
        ],
        [
          "src/test/e2e-git-mutation-contract.test.tsx",
          "Unstage sends exact checkout and paths offline, invalidating only mutable local reads",
        ],
        [
          "src/test/e2e-git-mutation-contract.test.tsx",
          "Stage and Unstage refetch exact index state while a second changed file remains unstaged",
        ],
        [
          "src/test/e2e-git-mutation-contract.test.tsx",
          "an in-flight Stage settles against its original checkout after a view switch",
        ],
        [
          "src/test/e2e-git-mutation-contract.test.tsx",
          "Commit awaits fresh working-tree status, returns exact SHA and defers local history refresh",
        ],
        [
          "src/test/e2e-git-mutation-contract.test.tsx",
          "a refused Commit never claims success or invalidates another checkout",
        ],
      ].map(([path, title]) => ({
        path,
        title,
        status: "passed",
        fullName: "suite " + title,
      })),
    },
  ],
});
test("Git renderer layer requires two unique genuine repo mutation journeys", () => {
  verifyRendererGitCase(gitRendererReport(), "linux");
  assert.throws(() => verifyRendererGitCase(gitRendererReport(), "macos"));
  for (const mutate of [
    (r) => r.checks.pop(),
    (r) => r.checks.push(r.checks[0]),
    (r) => (r.checks[0].suite = "preferences"),
    (r) => (r.checks[0].result = "failed"),
    (r) => (r.checks[0].variant = "1440/dark"),
    (r) => (r.checks[0].id = "GE-DIF-009"),
    (r) => r.errors.push("missing"),
  ]) {
    const r = gitRendererReport();
    mutate(r);
    assert.throws(() => verifyRendererGitCase(r, "linux"));
  }
});
test("Git contract layer requires all ten fixed exact UI and wire assertions", () => {
  verifyContractGitCase(gitContractReport(), "linux");
  for (const mutate of [
    (r) => r.cases[0].assertions.pop(),
    (r) => (r.cases[0].assertions[0] = r.cases[0].assertions[1]),
    (r) => (r.cases[0].assertions[0].path = "src/test/unrelated.test.ts"),
    (r) => (r.cases[0].assertions[0].status = "pending"),
    (r) => (r.cases[0].assertions[0].fullName = "fake"),
    (r) => (r.actualTests.passed = 99),
    (r) => (r.profile = "mapped-contract-only"),
  ]) {
    const r = gitContractReport();
    mutate(r);
    assert.throws(() => verifyContractGitCase(r, "linux"));
  }
});
test("Git contract and renderer evidence files bind to exact Case and landed source", () =>
  withRepo((x) => {
    for (const [level, fixture] of [
      ["contract", gitContractReport],
      ["renderer-e2e", gitRendererReport],
    ]) {
      const result = {
        ...x.result,
        level,
        evidence_file: `docs/quality/baseline/evidence/GE-GIT-001/${level}-linux-123.json`,
      };
      const report = { ...x.report, ...fixture() };
      const envelope = {
        ...x.envelope,
        level,
        reportText: JSON.stringify(report),
      };
      envelope.reportSha256 = createHash("sha256")
        .update(envelope.reportText)
        .digest("hex");
      const location = path.join(x.root, result.evidence_file);
      writeFileSync(location, JSON.stringify(envelope));
      assert.equal(verifyCaseAdmission(x.c, result, x.baseline, x.root), true);
      assert.throws(() =>
        verifyCaseAdmission({ id: "GE-DIF-009" }, result, x.baseline, x.root),
      );
      envelope.landedSourceSha = x.baseline.merged_sha;
      writeFileSync(location, JSON.stringify(envelope));
      assert.throws(
        () => verifyCaseAdmission(x.c, result, x.baseline, x.root),
        /Landed tree differs/,
      );
    }
  }));

test("repository grid evidence requires exact persisted layout, responsive variants, stable search and hidden toolbar hint", () => {
  const pairs = [
    ["remember-grid-list-on-reload", "vertical/light"],
    ...[
      "vertical/light/1440",
      "vertical/dark/1440",
      "compact/light/1440",
      "compact/dark/1440",
      "horizontal/light/1440",
      "compact/light/640",
      "compact/light/410",
      "compact/light-white/1440",
      "compact/rose-dark/1440",
    ].map((v) => ["responsive-grid-no-current-badge", v]),
    ...["compact", "vertical", "horizontal"].map((v) => [
      "search-geometry-stable-on-type-clear",
      v,
    ]),
  ];
  const report = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks: pairs.map(([check, variant]) => ({
      id: "GE-REP-003",
      check,
      variant,
      suite: "desktop",
      result: "passed",
    })),
  };
  verifyRendererRepoGridCase(report, "linux");
  for (const checks of [
    report.checks.slice(1),
    [...report.checks.slice(1), report.checks[1]],
    [
      ...report.checks.slice(0, -1),
      { ...report.checks.at(-1), variant: "nonexistent-layout" },
    ],
  ]) {
    assert.throws(() =>
      verifyRendererRepoGridCase({ ...report, checks }, "linux"),
    );
  }
  const assertions = [
    [
      "src/test/repository-folder-grid.test.ts",
      "defaults to grid and stores the explicit layout and group folds",
    ],
    ...[
      "defaults to grid, retains List choice and folder collapse, and shares the linked Worktree menu",
      "temporarily opens matching collapsed folders for search, then restores folds; the persisted choice survives remount",
      "keeps the repository search instructions accessible without adding visible toolbar text",
    ].map((title) => ["src/test/repo-list-worktrees.test.tsx", title]),
  ].map(([path, title]) => ({
    path,
    title,
    fullName: title,
    status: "passed",
  }));
  const c = {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: { total: 4, passed: 4, failed: 0, pending: 0 },
    cases: [
      {
        id: "GE-REP-003",
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions,
      },
    ],
  };
  verifyContractRepoGridCase(c, "linux");
  assert.throws(() =>
    verifyContractRepoGridCase(
      { ...c, cases: [{ ...c.cases[0], assertions: assertions.slice(0, -1) }] },
      "linux",
    ),
  );
});

test("pin admission demands actual persisted mutations as well as all folds", () => {
  const checks = [
    "pinned-fold-grid-list-reload-all",
    "actual-pin-unpin-settings-reload-grid-list",
  ].map((check) => ({
    id: "GE-REP-004",
    check,
    variant: "vertical/light",
    suite: "desktop",
    result: "passed",
  }));
  const r = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  verifyRendererRepoPinsCase(r, "linux");
  for (const bad of [
    checks.slice(0, 1),
    [...checks, checks[0]],
    [checks[0], { ...checks[1], variant: "compact/light" }],
    [checks[0], { ...checks[1], result: "failed" }],
  ]) {
    assert.throws(() =>
      verifyRendererRepoPinsCase({ ...r, checks: bad }, "linux"),
    );
  }
  const assertions = [
    "keeps Pinned above recent activity and preserves both sections after pinning",
    "pins once at the top in Grid, persists shared fold, retains edit status, filters and unpins",
    "pins once at the top in List, persists shared fold, retains edit status, filters and unpins",
  ].map((title) => ({
    path: "src/test/repo-list-worktrees.test.tsx",
    title,
    fullName: title,
    status: "passed",
  }));
  const report = {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: { total: 3, passed: 3, failed: 0, pending: 0 },
    cases: [
      {
        id: "GE-REP-004",
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions,
      },
    ],
  };
  verifyContractRepoPinsCase(report, "linux");
  for (const bad of [
    assertions.slice(0, 2),
    [...assertions, assertions[0]],
    [assertions[0], assertions[1], { ...assertions[2], status: "failed" }],
  ]) {
    assert.throws(() =>
      verifyContractRepoPinsCase(
        { ...report, cases: [{ ...report.cases[0], assertions: bad }] },
        "linux",
      ),
    );
  }
});

test("repo navigation requires spatial focus plus all three exact checkout actions", () => {
  const pairs = [
    ["spatial-focus-hover-menu", "vertical/light"],
    ...["enter-linked", "shift-enter-main", "context-menu-main"].map(
      (action) => ["real-repo-grid-checkout-navigation", action],
    ),
  ];
  const checks = pairs.map(([check, variant]) => ({
    id: "GE-REP-005",
    check,
    variant,
    suite: "desktop",
    result: "passed",
  }));
  const r = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  verifyRendererRepoNavigationCase(r, "linux");
  for (const bad of [
    checks.slice(0, 3),
    [...checks, checks[0]],
    [...checks.slice(0, 3), { ...checks[3], variant: "wrong-checkout" }],
    [...checks.slice(0, 3), { ...checks[3], result: "failed" }],
  ])
    assert.throws(() =>
      verifyRendererRepoNavigationCase({ ...r, checks: bad }, "linux"),
    );
  const assertions = [
    [
      "repository-folder-grid.test.ts",
      "navigates by actual rendered column and crosses uneven folder rows",
    ],
    [
      "repo-list-worktrees.test.tsx",
      "opens the exact keyboard-selected worktree in its own app tab",
    ],
    [
      "repo-list-worktrees.test.tsx",
      "preserves filter navigation and the Shift-open main-workspace escape",
    ],
    [
      "repo-list-reopen-rows.test.tsx",
      "offers Open in main workspace first on a hinted row's menu, acting on the right-clicked row",
    ],
    [
      "repo-list-reopen-rows.test.tsx",
      "keeps repository search guidance out of layout while preserving keyboard entry",
    ],
    [
      "repo-list-reopen-rows.test.tsx",
      "arrows and Enter traverse a hinted list",
    ],
  ].map(([path, title]) => ({
    path: "src/test/" + path,
    title,
    fullName: title,
    status: "passed",
  }));
  const report = {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: { total: 6, passed: 6, failed: 0, pending: 0 },
    cases: [
      {
        id: "GE-REP-005",
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions,
      },
    ],
  };
  verifyContractRepoNavigationCase(report, "linux");
  for (const bad of [
    assertions.slice(0, 5),
    [...assertions, assertions[0]],
    [...assertions.slice(0, 5), { ...assertions[5], status: "failed" }],
  ])
    assert.throws(() =>
      verifyContractRepoNavigationCase(
        { ...report, cases: [{ ...report.cases[0], assertions: bad }] },
        "linux",
      ),
    );
});

test("review clone identity evidence requires every authority, namespace and preference case", () => {
  const checks = [
    "automatic",
    "explicit",
    "stale",
    "host",
    "namespace",
    "port",
  ].map((variant) => ({
    id: "GE-REP-007",
    check: "actual-mywork-review-clone-identity",
    variant,
    suite: "desktop",
    result: "passed",
  }));
  const r = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  verifyRendererRepoIdentityCase(r, "linux");
  for (const bad of [
    checks.slice(0, -1),
    [...checks, checks[0]],
    [...checks.slice(0, -1), { ...checks.at(-1), variant: "wrong-port" }],
    [...checks.slice(0, -1), { ...checks.at(-1), result: "failed" }],
  ])
    assert.throws(() =>
      verifyRendererRepoIdentityCase({ ...r, checks: bad }, "linux"),
    );
  const assertions = [
    {
      path: "src/test/review-checkouts.test.ts",
      title:
        "keeps nested namespaces and ports separate and ignores stale defaults",
    },
    {
      path: "src/test/repository-folder-grid.test.ts",
      title:
        "groups by full parent path, Windows slash/case, and preserves separate clones",
    },
    {
      path: "src/test/repository-document-tabs.test.tsx",
      title:
        "keeps case-distinct POSIX checkouts and their selections separate",
    },
    {
      path: "src/test/review-mr-link-tabs.test.tsx",
      title:
        "opens a different project by its verified clone, not by the MR number alone",
    },
    {
      path: "src/test/review-mr-link-tabs.test.tsx",
      title: "uses the selected default Review clone across projects",
    },
    {
      path: "src/test/review-mr-link-tabs.test.tsx",
      title:
        "passes only the canonical MR URL when resolving links from another configured host",
    },
    {
      path: "src/test/mywork-existing-checkout.test.tsx",
      title:
        "requires the full web authority before connecting a manually picked checkout",
    },
    {
      path: "src/test/mywork-existing-checkout.test.tsx",
      title: "opens the matching clone with a automatic code-review preference",
    },
    {
      path: "src/test/mywork-existing-checkout.test.tsx",
      title: "opens the matching clone with a explicit code-review preference",
    },
    {
      path: "src/test/mywork-existing-checkout.test.tsx",
      title: "opens the matching clone with a stale code-review preference",
    },
  ].map(({ path, title }) => ({
    path,
    title,
    fullName: title,
    status: "passed",
  }));
  const report = {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: { total: 10, passed: 10, failed: 0, pending: 0 },
    cases: [
      {
        id: "GE-REP-007",
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions,
      },
    ],
  };
  verifyContractRepoIdentityCase(report, "linux");
  for (const bad of [
    assertions.slice(0, -1),
    [...assertions, assertions[0]],
    [...assertions.slice(0, -1), { ...assertions.at(-1), status: "failed" }],
  ])
    assert.throws(() =>
      verifyContractRepoIdentityCase(
        { ...report, cases: [{ ...report.cases[0], assertions: bad }] },
        "linux",
      ),
    );
});

test("repository menu evidence admits only exact renderer and contract, never native", () => {
  const checks = [
    {
      id: "GE-REP-006",
      check: "actual-repository-menu-actions-and-settings",
      variant: "vertical/light",
      suite: "desktop",
      result: "passed",
    },
  ];
  const r = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  verifyRendererRepoActionsCase(r, "linux");
  for (const bad of [
    [],
    [...checks, checks[0]],
    [{ ...checks[0], variant: "wrong" }],
    [{ ...checks[0], result: "failed" }],
  ])
    assert.throws(() =>
      verifyRendererRepoActionsCase({ ...r, checks: bad }, "linux"),
    );
  const assertions = [
    {
      path: "src/test/repository-checkout-tools.test.tsx",
      title:
        "runs the configured editor and terminal against the active worktree",
    },
    {
      path: "src/test/repository-checkout-tools.test.tsx",
      title: "reveals the current worktree when no editor is configured",
    },
    {
      path: "src/test/repository-checkout-tools.test.tsx",
      title:
        "uses the same checkout tools in the menu and dialog and reuses the worktree actions when pinned",
    },
    {
      path: "src/test/repo-list-reopen-rows.test.tsx",
      title:
        "marks the implicit default and moves the badge when choosing another clone",
    },
    {
      path: "src/test/settings-written-publish.test.ts",
      title:
        "keeps only one explicit clone per origin and preserves it across reopening",
    },
    {
      path: "src/test/settings-written-publish.test.ts",
      title:
        "persists and clears display alias only for the exact same-name checkout",
    },
    {
      path: "src/test/clipboard-web-write.test.ts",
      title: "writes the identical string through the web API",
    },
    {
      path: "src/test/clipboard-native-write.test.tsx",
      title: "toasts its message on success only",
    },
    {
      path: "src/test/clipboard-native-write.test.tsx",
      title: "rejects when the plugin rejects, without a web fallback",
    },
  ].map(({ path, title }) => ({
    path,
    title,
    fullName: title,
    status: "passed",
  }));
  const report = {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: { total: 9, passed: 9, failed: 0, pending: 0 },
    cases: [
      {
        id: "GE-REP-006",
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions,
      },
    ],
  };
  verifyContractRepoActionsCase(report, "linux");
  for (const bad of [
    assertions.slice(0, -1),
    [...assertions, assertions[0]],
    [...assertions.slice(0, -1), { ...assertions.at(-1), status: "failed" }],
  ])
    assert.throws(() =>
      verifyContractRepoActionsCase(
        { ...report, cases: [{ ...report.cases[0], assertions: bad }] },
        "linux",
      ),
    );
  assert.throws(
    () =>
      verifyCaseAdmission(
        { id: "GE-REP-006" },
        { level: "native", platform: "linux" },
        {},
        ".",
      ),
    /not implemented/,
  );
});

test("My Work issue evidence requires exact successful local and browser fallback journeys", () => {
  const checks = [
    ["exact-repository-issue-identity-and-visibility", "in-list"],
    ["exact-repository-issue-identity-and-visibility", "off-first-page"],
    ["exact-issue-browser-fallback-without-clone", "remote-only"],
    ["exact-issue-browser-fallback-without-clone", "wrong-host"],
  ].map(([check, variant]) => ({
    id: "GE-MY-004",
    check,
    variant,
    suite: "desktop",
    result: "passed",
  }));
  const renderer = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  verifyRendererMyWorkIssueCase(renderer, "linux");
  for (const bad of [
    checks.slice(0, -1),
    [...checks, checks[0]],
    [...checks.slice(0, -1), { ...checks.at(-1), variant: "wrong" }],
    [...checks.slice(0, -1), { ...checks.at(-1), result: "failed" }],
    [...checks.slice(0, -1), { ...checks.at(-1), suite: "repo" }],
  ])
    assert.throws(() =>
      verifyRendererMyWorkIssueCase({ ...renderer, checks: bad }, "linux"),
    );
  assert.throws(() => verifyRendererMyWorkIssueCase(renderer, "macos"));
  const assertions = [
    [
      "src/test/mywork-existing-checkout.test.tsx",
      "opens a new Repo tab for the exact issue without probing MR branches",
    ],
    [
      "src/test/mywork-existing-checkout.test.tsx",
      "reuses an already-open matching Repo tab even when that checkout is absent from recents",
    ],
    [
      "src/test/mywork-existing-checkout.test.tsx",
      "uses the explicit default when there are multiple verified clones",
    ],
    [
      "src/test/mywork-existing-checkout.test.tsx",
      "refuses the same repo name on a different host and uses browser fallback without cloning",
    ],
    [
      "src/test/mywork-existing-checkout.test.tsx",
      "opens remote-only issues in the browser when no local checkout is known",
    ],
    [
      "src/test/mywork-existing-checkout.test.tsx",
      "a late origin proof cannot replace a newer issue selection",
    ],
  ].map(([path, title]) => ({
    path,
    title,
    fullName: title,
    status: "passed",
  }));
  const contract = {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: { total: 6, passed: 6, failed: 0, pending: 0 },
    cases: [
      {
        id: "GE-MY-004",
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions,
      },
    ],
  };
  verifyContractMyWorkIssueCase(contract, "linux");
  for (const bad of [
    assertions.slice(0, -1),
    [...assertions, assertions[0]],
    [...assertions.slice(0, -1), { ...assertions.at(-1), status: "failed" }],
    [...assertions.slice(0, -1), { ...assertions.at(-1), path: "wrong" }],
  ])
    assert.throws(() =>
      verifyContractMyWorkIssueCase(
        { ...contract, cases: [{ ...contract.cases[0], assertions: bad }] },
        "linux",
      ),
    );
  assert.throws(
    () =>
      verifyCaseAdmission(
        { id: "GE-MY-004" },
        { level: "native", platform: "linux" },
        {},
        ".",
      ),
    /not implemented/,
  );
});

test("Watched MR contract binds actual frontend and backend; renderer requires all three variants", () => {
  const checks = [
    ["watch-add-filter-reload-remove", "vertical/light"],
    ["watch-add-filter-reload-remove", "compact/dark"],
    ["watched-exact-status-closed-rejected-merged-persisted", "vertical/light"],
  ].map(([check, variant]) => ({
    id: "GE-MY-005",
    check,
    variant,
    suite: "desktop",
    result: "passed",
  }));
  const renderer = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  verifyRendererWatchedMrCase(renderer, "linux");
  for (const bad of [
    checks.slice(0, -1),
    [...checks, checks[0]],
    [...checks.slice(0, -1), { ...checks.at(-1), variant: "wrong" }],
    [...checks.slice(0, -1), { ...checks.at(-1), result: "failed" }],
  ])
    assert.throws(() =>
      verifyRendererWatchedMrCase({ ...renderer, checks: bad }, "linux"),
    );
  const assertions = [
    [
      "src/test/mywork-watch-dialog.test.tsx",
      "verifies first, saves only after explicit Watch and persists canonical URL after remount",
    ],
    [
      "src/test/mywork-watch-dialog.test.tsx",
      "refuses duplicate, closed, and failed links without a write",
    ],
    [
      "src/test/mywork-watch-dialog.test.tsx",
      "supports merged MR and actionable 100-watch limit",
    ],
    [
      "src/test/mywork-watch-dialog.test.tsx",
      "serializes add/remove and supports unwatch without a remote request",
    ],
    [
      "src/test/mywork-watch-dialog.test.tsx",
      "rechecks changed state at confirmation",
    ],
    [
      "src/test/mywork-watch-dialog.test.tsx",
      "persists a verified merged MR only after explicit confirmation and rechecks state",
    ],
    [
      "src/test/mywork-watch-dialog.test.tsx",
      "keeps resolver and settings errors inline and retries",
    ],
  ].map(([path, title]) => ({
    path,
    title,
    fullName: title,
    status: "passed",
  }));
  const contract = {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: { total: 7, passed: 7, failed: 0, pending: 0 },
    cases: [
      {
        id: "GE-MY-005",
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions,
      },
    ],
  };
  verifyContractWatchedMrCase(contract, "linux");
  for (const bad of [
    assertions.slice(0, -1),
    [...assertions, assertions[0]],
    [...assertions.slice(0, -1), { ...assertions.at(-1), status: "failed" }],
  ])
    assert.throws(() =>
      verifyContractWatchedMrCase(
        { ...contract, cases: [{ ...contract.cases[0], assertions: bad }] },
        "linux",
      ),
    );
  const names = [
    "forge::gitlab_work::tests::watched_mr_urls_require_a_configured_host_and_a_real_mr_path",
    "forge::gitlab_work::tests::watched_mr_responses_validate_identity_state_and_preserve_colors",
    "forge::gitlab_work::tests::watched_reads_filter_states_dedupe_targets_and_keep_normal_rows_on_failure",
    "forge::gitlab_work::tests::watched_reads_validate_hosts_and_limit_requests_before_fetching",
    "forge::gitlab_work::tests::watched_reads_use_bounded_concurrency",
  ];
  const src = "a".repeat(40),
    tree = "b".repeat(40),
    base = "c".repeat(40),
    baseTree = "d".repeat(40);
  const parent = {
    runId: 10,
    jobId: 11,
    artifactId: 12,
    testedSourceSha: src,
    testedTree: tree,
    baselineSha: base,
    baselineTree: baseTree,
  };
  const report = {
    schemaVersion: 1,
    platform: "linux",
    layer: "backend-contract",
    outcome: "subchecks-passed",
    exitCode: 0,
    githubRunId: "10",
    sourceSha: src,
    sourceTree: tree,
    sourceIdentity: {
      sourceSha: src,
      sourceTree: tree,
      baselineSha: base,
      baselineTree: baseTree,
      checkedBase: base,
      sourceRelation: "exact-product-test-only-delta",
      productEquivalent: true,
      nonTestChanges: [],
    },
    logSha256: "e".repeat(64),
    summaries: [
      {
        outcome: "ok",
        passed: 5,
        failed: 0,
        ignored: 0,
        measured: 0,
        filtered: 0,
      },
    ],
    cases: [
      {
        id: "GE-MY-005",
        assertions: names.map((name) => ({ name, result: "passed" })),
      },
    ],
  };
  const bind = (r) => {
    const reportText = JSON.stringify(r);
    return {
      ...parent,
      backendProof: {
        runId: 10,
        attempt: 1,
        jobId: 15,
        artifactId: 16,
        jobConclusion: "success",
        artifactSha256: "f".repeat(64),
        reportText,
        reportSha256: createHash("sha256").update(reportText).digest("hex"),
      },
    };
  };
  verifyWatchedMrBackendProof(bind(report));
  assert.throws(() => verifyWatchedMrBackendProof(parent));
  for (const wrong of [
    { ...report, sourceSha: base },
    { ...report, sourceTree: baseTree },
    { ...report, outcome: "failed" },
    { ...report, summaries: [{ ...report.summaries[0], filtered: 2 }] },
    {
      ...report,
      cases: [
        { ...report.cases[0], assertions: report.cases[0].assertions.slice(1) },
      ],
    },
    {
      ...report,
      cases: [
        {
          ...report.cases[0],
          assertions: [
            ...report.cases[0].assertions,
            report.cases[0].assertions[0],
          ],
        },
      ],
    },
  ])
    assert.throws(() => verifyWatchedMrBackendProof(bind(wrong)));
  const valid = bind(report);
  assert.throws(() =>
    verifyWatchedMrBackendProof({
      ...valid,
      backendProof: { ...valid.backendProof, runId: 99 },
    }),
  );
  assert.throws(() =>
    verifyWatchedMrBackendProof({
      ...valid,
      backendProof: { ...valid.backendProof, jobId: parent.jobId },
    }),
  );
  assert.throws(() =>
    verifyWatchedMrBackendProof({
      ...valid,
      backendProof: { ...valid.backendProof, reportSha256: "0".repeat(64) },
    }),
  );
});

const mrLocalPairs = [
  ["exact-local-staged-unstaged-remote-diff-isolation", "vertical/light"],
  ["exact-local-staged-unstaged-remote-diff-isolation", "compact/light"],
  ["exact-local-staged-unstaged-remote-diff-isolation", "compact/dark"],
  ["local-association-refuses-missing-ambiguous-stale", "missing"],
  ["local-association-refuses-missing-ambiguous-stale", "wrong-host"],
  ["local-association-refuses-missing-ambiguous-stale", "ambiguous"],
  ["local-association-refuses-missing-ambiguous-stale", "branch-switched"],
];
const mrLocalTitles = [
  "requires explicit source identity and rejects malformed names",
  "finds one exact linked branch across repeated repo paths",
  'rejects exact branch in a different source identity: {"path":"other/sub/source"}',
  'rejects exact branch in a different source identity: {"path":"group/sub/target"}',
  'rejects exact branch in a different source identity: {"authority":"git.example.test"}',
  'rejects exact branch in a different source identity: {"host":"evil.example.test"}',
  'rejects exact branch in a different source identity: {"provider":"github"}',
  "does not guess amongst distinct matching worktrees",
  "deduplicates paths from multiple registered aliases",
  "refuses main, detached and case-different branch rows",
  "reports an unreadable source Worktree list without picking another",
  "does not display stale status after a branch switch, deletion or replacement",
  "rejects a local branch with a conflicting tracking route",
];
const mrLocalRendererReport = () => ({
  platform: "linux",
  layer: "renderer-e2e",
  outcome: "subchecks-passed",
  errors: [],
  checks: mrLocalPairs.map(([check, variant]) => ({
    id: "GE-MR-006",
    check,
    variant,
    suite: "review",
    result: "passed",
  })),
});
const mrLocalContractReport = () => ({
  platform: "linux",
  profile: "all-contract",
  outcome: "passed",
  exitCode: 0,
  reportSha256: "a".repeat(64),
  actualTests: { total: 13, passed: 13, failed: 0, pending: 0 },
  cases: [
    {
      id: "GE-MR-006",
      level: "contract",
      platform: "linux",
      result: "subchecks-passed",
      assertions: mrLocalTitles.map((title) => ({
        path: "src/test/mr-local-worktree.test.ts",
        title,
        status: "passed",
        fullName: "MR local worktree association " + title,
      })),
    },
  ],
});
test("MR Local Changes renderer requires all seven exact identity and stale-association journeys", () => {
  verifyRendererMrLocalCase(mrLocalRendererReport(), "linux");
  for (const mutate of [
    (r) => r.checks.pop(),
    (r) => r.checks.push(r.checks[0]),
    (r) => (r.checks[0].suite = "repo"),
    (r) => (r.checks[0].result = "failed"),
    (r) => (r.checks[0].variant = "wrong"),
    (r) => r.errors.push("missing"),
  ]) {
    const r = mrLocalRendererReport();
    mutate(r);
    assert.throws(() => verifyRendererMrLocalCase(r, "linux"));
  }
  assert.throws(() =>
    verifyRendererMrLocalCase(mrLocalRendererReport(), "macos"),
  );
});
test("MR local contract requires all 13 exact positive, mismatch, alias and stale assertions", () => {
  verifyContractMrLocalCase(mrLocalContractReport(), "linux");
  for (const mutate of [
    (r) => r.cases[0].assertions.pop(),
    (r) => r.cases[0].assertions.push(r.cases[0].assertions[0]),
    (r) => (r.cases[0].assertions[0].status = "pending"),
    (r) => (r.cases[0].assertions[0].path = "src/test/wrong.test.ts"),
    (r) => (r.actualTests.pending = 1),
  ]) {
    const r = mrLocalContractReport();
    mutate(r);
    assert.throws(() => verifyContractMrLocalCase(r, "linux"));
  }
});

// The whole envelope path gate must accept newly reviewed policies, while
// continuing to fail closed on unsupported layers, wrong Cases and paths.
test("reviewed App renderer envelope reaches exact source and Case checks", () =>
  withRepo((x) => {
    const id = "GE-APP-001";
    const result = {
      ...x.result,
      level: "renderer-e2e",
      evidence_file: `docs/quality/baseline/evidence/${id}/renderer-e2e-linux-123.json`,
    };
    const envelope = { ...x.envelope, caseId: id, level: result.level };
    const report = {
      ...x.report,
      level: undefined,
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: [
        "real-app-fresh-profile-git-retry-empty-welcome",
        "real-app-repository-picker-reload-reopen-no-duplicate-recents",
      ].map((check) => ({
        id,
        check,
        suite: "profile-startup",
        variant: "light/1440",
        result: "passed",
      })),
    };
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
    const verify = (c = { id }, r = result) =>
      verifyCaseAdmission(c, r, x.baseline, x.root);
    assert.equal(verify(), true);
    assert.throws(() => verify({ id: "GE-APP-008" }), /not implemented/);
    assert.throws(() => verify({ id: "GE-APP-004" }), /caseId|Expected values/);
    assert.throws(
      () => verify({ id }, { ...result, level: "contract" }),
      /Expected values to be strictly equal/,
    );
    assert.throws(
      () => verify({ id }, { ...result, platform: "windows" }),
      /not implemented/,
    );
    assert.throws(() =>
      verify(
        { id },
        {
          ...result,
          evidence_file: result.evidence_file.replace(id, "GE-APP-010"),
        },
      ),
    );
    assert.throws(() =>
      verify(
        { id },
        { ...result, evidence_file: "../" + result.evidence_file },
      ),
    );
    report.checks.pop();
    persist();
    assert.throws(() => verify());
  }));

// Whole-envelope integration for MR entry: raw cases remain independently verified by Python.
test("GE-MR-001 entry renderer envelope requires the Repo route plus all My Work/URL/notification paths", () =>
  withRepo((x) => {
    const id = "GE-MR-001";
    const result = {...x.result,level:"renderer-e2e",evidence_file:`docs/quality/baseline/evidence/${id}/renderer-e2e-linux-123.json`};
    const envelope = {...x.envelope,caseId:id,level:result.level};
    const full = MR_ENTRY_RENDERER_POLICIES[id].map(row=>({...row,result:"passed"}));
    const report = {...x.report,platform:"linux",layer:"renderer-e2e",outcome:"subchecks-passed",errors:[],checks:full};
    const location=path.join(x.root,result.evidence_file);
    mkdirSync(path.dirname(location),{recursive:true});
    const persist=()=>{envelope.reportText=JSON.stringify(report);envelope.reportSha256=createHash("sha256").update(envelope.reportText).digest("hex");writeFileSync(location,JSON.stringify(envelope));};
    const verify=()=>verifyCaseAdmission({id},result,x.baseline,x.root);
    persist();assert.equal(verify(),true);
    for(const row of full){
      report.checks=full.filter(candidate=>candidate!==row);
      persist();assert.throws(verify,/Missing\/extra Case markers/);
    }
    report.checks=full;persist();
    assert.throws(()=>verifyCaseAdmission({id},{...result,level:"contract"},x.baseline,x.root));
    for(const invalid of [{...result,platform:"windows"},{...result,level:"native"}])assert.throws(()=>verifyCaseAdmission({id},invalid,x.baseline,x.root),/not implemented/);
  }));

test("Reviewed AI and Jira contract admissions verify exact landed identity and every named assertion", () => {
  for(const id of Object.keys(AI_INTEGRATION_CONTRACT_POLICIES)) withRepo((x) => {
    const result = {
      ...x.result,
      level: "contract",
      evidence_file: `docs/quality/baseline/evidence/${id}/contract-linux-123.json`,
    };
    const envelope = { ...x.envelope, caseId: id, level: result.level };
    const report = {
      ...x.report,
      profile: "all-contract",
      outcome: "passed",
      exitCode: 0,
      reportSha256: "a".repeat(64),
      actualTests: { total: AI_INTEGRATION_CONTRACT_POLICIES[id].length, passed: AI_INTEGRATION_CONTRACT_POLICIES[id].length, failed: 0, pending: 0 },
      cases: [
        {
          id,
          level: "contract",
          platform: "linux",
          coverage: "partial-subchecks",
          result: "subchecks-passed",
          assertions: AI_INTEGRATION_CONTRACT_POLICIES[id].map(
            ([path, title]) => ({
              path,
              title,
              status: "passed",
              fullName: "review Quick Run " + title,
            }),
          ),
        },
      ],
    };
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
    const verify = (c = { id }, r = result) =>
      verifyCaseAdmission(c, r, x.baseline, x.root);
    if(["GE-INT-002", "GE-INT-003"].includes(id)) {
      // Even all nine frontend assertions must fail without independently bound Rust proof.
      assert.throws(()=>verify());
      const names=BACKEND_CHECKS[id];
      const backendReport={schemaVersion:1,platform:"linux",layer:"backend-contract",outcome:"subchecks-passed",exitCode:0,
        githubRunId:String(envelope.runId),sourceSha:envelope.testedSourceSha,sourceTree:envelope.testedTree,
        sourceIdentity:x.report.sourceIdentity,logSha256:"e".repeat(64),
        summaries:[{outcome:"ok",passed:names.length,failed:0,ignored:0,measured:0,filtered:0}],
        cases:[{id,assertions:names.map(name=>({name,result:"passed"}))}]};
      const bindBackend=(raw)=>{const reportText=JSON.stringify(raw);envelope.backendProof={
        runId:envelope.runId,attempt:envelope.attempt,jobId:envelope.jobId+100,artifactId:envelope.artifactId+100,
        jobConclusion:"success",artifactSha256:"f".repeat(64),reportText,reportSha256:createHash("sha256").update(reportText).digest("hex")
      };persist();};
      bindBackend(backendReport);assert.equal(verify(),true);
      for(const mutate of [
        r=>r.cases[0].assertions.pop(),
        r=>r.cases[0].assertions.push(r.cases[0].assertions[0]),
        r=>r.cases[0].assertions[0].result="failed",
        r=>r.sourceSha="f".repeat(40),
        r=>r.githubRunId="999",
        r=>r.summaries[0].filtered=1
      ]){const bad=structuredClone(backendReport);mutate(bad);bindBackend(bad);assert.throws(()=>verify());}
      bindBackend(backendReport);
    }
    assert.equal(verify(), true);
    assert.throws(() => verify({ id: "GE-AG-005" }), /not implemented/);
    assert.throws(
      () => verify({ id }, { ...result, platform: "windows" }),
      /not implemented/,
    );
    report.cases[0].assertions.pop();
    persist();
    assert.throws(() => verify());
  });
});

// Synthetic validator fixtures, not admitted reports or executed Case evidence.
test("reviewed view, inventory and reference contract envelopes enforce exact full fixed requirements", () => {
  for (const id of ["GE-DIF-002", "GE-DIF-003", "GE-DIF-012", "GE-DIF-006", "GE-DIF-005", "GE-DIF-010", "GE-DIF-015", "GE-DIF-001", "GE-DIF-008", "GE-DIF-014", "GE-DIF-004"]) withRepo((x)=>{
    const rows=DIFF_LAYER_CONTRACT_POLICIES[id];
    const result={...x.result,level:"contract",evidence_file:`docs/quality/baseline/evidence/${id}/contract-linux-123.json`};
    const envelope={...x.envelope,caseId:id,level:"contract"};
    const report={...x.report,profile:"all-contract",outcome:"passed",exitCode:0,reportSha256:"a".repeat(64),
      actualTests:{total:rows.length,passed:rows.length,failed:0,pending:0},
      cases:[{id,level:"contract",platform:"linux",coverage:"partial-subchecks",result:"subchecks-passed",
        assertions:rows.map(([path,title])=>({path,title,status:"passed",fullName:"review "+title}))}]};
    const location=path.join(x.root,result.evidence_file);
    mkdirSync(path.dirname(location),{recursive:true});
    const persist=()=>{
      envelope.reportText=JSON.stringify(report);
      envelope.reportSha256=createHash("sha256").update(envelope.reportText).digest("hex");
      writeFileSync(location,JSON.stringify(envelope));
    };
    const verify=(r=result)=>verifyCaseAdmission({id},r,x.baseline,x.root);
    persist();assert.equal(verify(),true);
    assert.throws(()=>verify({...result,level:"renderer-e2e"}));
    assert.throws(()=>verify({...result,level:"native"}),/not implemented/);
    assert.throws(()=>verify({...result,platform:"macos"}),/not implemented/);
    const full=report.cases[0].assertions;
    for(const row of full){
      report.cases[0].assertions=full.filter(candidate=>candidate!==row);
      persist();assert.throws(()=>verify());
    }
  });
});

// Full envelope integration must not mistake the scoped local run for an all-contract receipt.
test("MR001/MR002 full contract envelopes require every exact named test", () =>
  withRepo((x) => {
    for(const id of Object.keys(MR_METADATA_CONTRACT_POLICIES)){
      const result={...x.result,level:"contract",evidence_file:`docs/quality/baseline/evidence/${id}/contract-linux-123.json`};
      const envelope={...x.envelope,caseId:id,level:result.level};
      const assertions=MR_METADATA_CONTRACT_POLICIES[id].map(([path,title])=>({path,title,status:"passed",fullName:"fixture "+title}));
      const report={...x.report,platform:"linux",profile:"all-contract",outcome:"passed",exitCode:0,reportSha256:"a".repeat(64),actualTests:{total:assertions.length,passed:assertions.length,failed:0,pending:0},cases:[{id,level:"contract",platform:"linux",result:"subchecks-passed",assertions}]};
      const location=path.join(x.root,result.evidence_file);
      mkdirSync(path.dirname(location),{recursive:true});
      const persist=()=>{envelope.reportText=JSON.stringify(report);envelope.reportSha256=createHash("sha256").update(envelope.reportText).digest("hex");writeFileSync(location,JSON.stringify(envelope));};
      const verify=()=>verifyCaseAdmission({id},result,x.baseline,x.root);
      persist();assert.equal(verify(),true);
      for(const row of assertions){
        report.cases[0].assertions=assertions.filter(a=>a!==row);
        persist();assert.throws(verify,/Missing\/extra named tests/);
      }
      report.cases[0].assertions=assertions;persist();
      assert.throws(()=>verifyCaseAdmission({id},{...result,platform:"windows"},x.baseline,x.root),/not implemented/);
    }
  }));

import { readFileSync } from "node:fs";
test("exact Windows packaged shell envelope dispatch requires raw standalone identity, actual uninstall and reviewed Git producer bytes",()=>withRepo(x=>{
  const files=["e2e-packaged-windows.ps1","e2e-packaged-profile.py","e2e-packaged-download.mjs","e2e-packaged-performance.py"];
  mkdirSync(path.join(x.root,"scripts"));
  for(const file of files) writeFileSync(path.join(x.root,"scripts",file),readFileSync(new URL(file,import.meta.url)));
  for(const file of ["test/e2e/packaged/releases.json",".github/workflows/e2e-regression.yml"]){
    const dest=path.join(x.root,file);mkdirSync(path.dirname(dest),{recursive:true});
    writeFileSync(dest,readFileSync(new URL("../"+file,import.meta.url)));
  }
  x.commit();
  const sha=(text)=>createHash("sha256").update(text).digest("hex");
  const tree=x.git("rev-parse","HEAD^{tree}"), landed=x.git("rev-parse","HEAD");
  const id="GE-NAT-001";
  const result={...x.result,level:"packaged",platform:"windows",evidence_file:"docs/quality/baseline/evidence/GE-NAT-001/packaged-windows-123.json"};
  const evidence=path.join(x.root,result.evidence_file);mkdirSync(path.dirname(evidence),{recursive:true});
  const report={schemaVersion:1,platform:"windows",layer:"packaged",outcome:"subchecks-passed",githubRunId:"123",sourceSha:x.envelope.testedSourceSha,
    scope:"Actual NSIS install/in-place upgrade/uninstall, copied old binary rollback launch and registry/real window; synthetic profile only, no physical Explorer menu or updater install proof",checks:[
      ...["0.15.110","0.15.111"].map(version=>({id:"GE-NAT-004",name:"actual NSIS installed "+version+" and visible WebView2 startup/exit",result:"passed",details:{version,binaryVersion:version,profileRetained:true}})),
      {id:"GE-NAT-006",name:"actual copied old installed binary starts after upgrade; synthetic Watch Review Session preferences retained on disk",result:"passed"},
      {id:"GE-NAT-006",name:"actual old version records exact synthetic shell checkout; in-place upgrade retains profile",result:"passed"},
      {id,name:"actual NSIS native shell verb and exact open-folder target, removed on uninstall",result:"passed"},
    ]};
  const identity={...x.report.sourceIdentity,sourceTree:tree};
  const uninstall={binaryRemains:false,remainingVerbs:[],checkedAt:"2026-12-27T04:18:30.8474398+00:00"};
  const encode=v=>JSON.stringify(v,null,2).replaceAll("\n","\r\n")+"\r\n";
  const envelope={...x.envelope,caseId:id,level:"packaged",platform:"windows",testedTree:tree,landedSourceSha:landed};
  function persist(r=report,i=identity,u=uninstall,edit=()=>{}){
    const reportText=encode(r),sourceIdentityText=encode(i),uninstallText=encode(u);
    const e={...envelope,reportText,reportSha256:sha(reportText),packageEvidence:{sourceIdentityText,sourceIdentitySha256:sha(sourceIdentityText),uninstallText,uninstallSha256:sha(uninstallText)}};
    edit(e);writeFileSync(evidence,JSON.stringify(e));
  }
  const verify=()=>verifyCaseAdmission({id},result,x.baseline,x.root);
  persist(); assert.equal(verify(),true);
  for(const mutate of [
    r=>r.checks.pop(),r=>r.checks.push(r.checks[0]),r=>r.checks[4].result="failed",
    r=>r.scope="physical Explorer click",r=>r.checks[0].details.profileRetained=false,
  ]){const r=structuredClone(report);mutate(r);persist(r);assert.throws(verify);}
  persist(report,{...identity,sourceTree:"a".repeat(40)});assert.throws(verify);
  persist(report,identity,{...uninstall,remainingVerbs:["leftover"]});assert.throws(verify);
  persist(report,identity,{...uninstall,binaryRemains:true});assert.throws(verify);
  persist(report,identity,uninstall,e=>e.packageEvidence.sourceIdentitySha256="0".repeat(64));assert.throws(verify);
  persist(report,identity,uninstall,e=>delete e.packageEvidence);assert.throws(verify);
  persist();for(const bad of [{...result,platform:"macos"},{...result,platform:"linux"},{...result,level:"physical"},{...result,level:"native"}]){
    assert.throws(()=>verifyCaseAdmission({id},bad,x.baseline,x.root),/not implemented/);
  }
  assert.throws(()=>verifyCaseAdmission({id:"GE-NAT-004"},result,x.baseline,x.root),/not implemented/);
  // A changed producer requires fresh review even if the new tree is test-only
  // and every supplied raw report field is otherwise consistent.
  writeFileSync(path.join(x.root,"scripts",files[0]),"modified producer");x.commit();
  const changedTree=x.git("rev-parse","HEAD^{tree}");
  persist(report,{...identity,sourceTree:changedTree},uninstall,e=>{e.landedSourceSha=x.git("rev-parse","HEAD");e.testedTree=changedTree;});
  assert.throws(verify,/Unreviewed package producer/);
  writeFileSync(path.join(x.root,"scripts",files[0]),readFileSync(new URL(files[0],import.meta.url)));
  const workflow=path.join(x.root,".github/workflows/e2e-regression.yml");
  writeFileSync(workflow,readFileSync(workflow,"utf8").replace("  packaged-windows:\n","  packaged-windows:\n    # unreviewed Windows job change\n"));
  x.commit();
  const otherTree=x.git("rev-parse","HEAD^{tree}");
  persist(report,{...identity,sourceTree:otherTree},uninstall,e=>{e.landedSourceSha=x.git("rev-parse","HEAD");e.testedTree=otherTree;});
  assert.throws(verify,/Unreviewed Windows package job block/);
}));
