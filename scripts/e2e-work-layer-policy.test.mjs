import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  verifyWatchedMrBackendProof,
  verifyWorkContractCase,
} from "./e2e-case-admission.mjs";
import {
  verifyWorkRendererCase,
  WORK_CONTRACT_POLICIES,
  WORK_RENDERER_POLICIES,
} from "./e2e-work-layer-policy.mjs";

test("only completed work Case layers get fixed policies, missing prerequisites fail closed", () => {
  assert.deepEqual(Object.keys(WORK_RENDERER_POLICIES), [
    "GE-MR-009",
    "GE-MR-010",
    "GE-MR-007",
    "GE-MR-008",
    "GE-MR-004",
    "GE-MY-007",
    "GE-MY-001",
    "GE-MY-002",
    "GE-MY-003",
    "GE-MY-006",
    "GE-MR-003",
    "GE-MR-002",
  ]);
  assert.deepEqual(Object.keys(WORK_CONTRACT_POLICIES), [
    "GE-MR-009",
    "GE-MR-010",
    "GE-MR-003",
    "GE-MR-007",
    "GE-MR-008",
    "GE-MR-004",
    "GE-MY-007",
    "GE-MY-001",
    "GE-MY-002",
    "GE-MY-003",
    "GE-MY-006",
  ]);
  for (const [id, expected] of Object.entries(WORK_RENDERER_POLICIES)) {
    const r = {
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: expected.map((x) => ({ ...x, result: "passed" })),
    };
    verifyWorkRendererCase(r, "linux", id);
    assert.throws(() => verifyWorkRendererCase(r, "windows", id));
    for (const mutate of [
      (r) => r.checks.shift(),
      (r) => r.checks.push(r.checks[0]),
      (r) => (r.checks[0].suite = "other"),
      (r) => (r.checks[0].variant = "wrong"),
      (r) => (r.checks[0].result = "suite-failed"),
      (r) => (r.checks[0].id = "GE-MY-999"),
      (r) =>
        r.checks.push({
          ...r.checks[0],
          id,
          suite: "unreviewed",
          check: "invented",
        }),
      (r) => r.errors.push("bad marker"),
    ]) {
      const bad = structuredClone(r);
      mutate(bad);
      assert.throws(() => verifyWorkRendererCase(bad, "linux", id));
    }
  }
});
test("full contract lists reject missing named tests, duplicate, failed, incomplete, wrong source paths", () => {
  for (const [id, rows] of Object.entries(WORK_CONTRACT_POLICIES)) {
    const r = {
      platform: "linux",
      profile: "all-contract",
      outcome: "passed",
      exitCode: 0,
      reportSha256: "a".repeat(64),
      actualTests: {
        total: rows.length,
        passed: rows.length,
        failed: 0,
        pending: 0,
      },
      cases: [
        {
          id,
          platform: "linux",
          level: "contract",
          result: "subchecks-passed",
          assertions: rows.map(([path, title]) => ({
            path,
            title,
            fullName: "Suite " + title,
            status: "passed",
          })),
        },
      ],
    };
    verifyWorkContractCase(r, "linux", id);
    for (const mutate of [
      (r) => r.cases[0].assertions.pop(),
      (r) => r.cases[0].assertions.push(r.cases[0].assertions[0]),
      (r) => (r.cases[0].assertions[0].path = "wrong.tsx"),
      (r) => (r.cases[0].assertions[0].status = "pending"),
      (r) => (r.actualTests.pending = 1),
      (r) => (r.exitCode = 1),
      (r) => (r.profile = "fast"),
      (r) => (r.cases[0].assertions[0].fullName = "wrong"),
    ]) {
      const bad = structuredClone(r);
      mutate(bad);
      assert.throws(() => verifyWorkContractCase(bad, "linux", id));
    }
  }
  assert.throws(() => verifyWorkContractCase({}, "linux", "GE-MR-002"));
  assert.ok(!Object.hasOwn(WORK_CONTRACT_POLICIES, "GE-MR-005"));
  assert.ok(
    !Object.hasOwn(WORK_RENDERER_POLICIES, "GE-MR-005"),
    "manual refresh cannot establish automatic new-head detection",
  );
  assert.throws(() => verifyWorkContractCase({}, "linux", "GE-MY-001"));
});
test("clipboard role/host qualification needs independently hashed exact backend report, not Watch report or pass-shaped claim", () => {
  const names = [
    "forge::gitlab_work::tests::clipboard_only_exposes_a_bounded_configured_mr_link",
    "forge::gitlab_work::tests::watch_suggestion_requires_exact_account_and_complete_roles",
  ];
  const src = "a".repeat(40),
    tree = "b".repeat(40),
    base = "c".repeat(40),
    bt = "d".repeat(40);
  const parent = {
    caseId: "GE-MY-006",
    runId: 10,
    jobId: 11,
    artifactId: 12,
    testedSourceSha: src,
    testedTree: tree,
    baselineSha: base,
    baselineTree: bt,
  };
  const report = {
    schemaVersion: 1,
    layer: "backend-contract",
    platform: "linux",
    outcome: "subchecks-passed",
    exitCode: 0,
    githubRunId: "10",
    sourceSha: src,
    sourceTree: tree,
    sourceIdentity: {
      sourceSha: src,
      sourceTree: tree,
      baselineSha: base,
      baselineTree: bt,
      checkedBase: base,
      sourceRelation: "exact-product-test-only-delta",
      productEquivalent: true,
      nonTestChanges: [],
    },
    logSha256: "a".repeat(64),
    summaries: [
      {
        outcome: "ok",
        passed: 2,
        failed: 0,
        ignored: 0,
        measured: 0,
        filtered: 0,
      },
    ],
    cases: [
      {
        id: "GE-MY-006",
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
  for (const mutate of [
    (r) => (r.cases[0].id = "GE-MY-005"),
    (r) => r.cases[0].assertions.pop(),
    (r) => (r.cases[0].assertions[0].result = "failed"),
    (r) => r.cases[0].assertions.push(r.cases[0].assertions[0]),
    (r) => (r.sourceTree = bt),
    (r) => (r.sourceIdentity.productEquivalent = false),
    (r) => (r.summaries[0].filtered = 1),
  ]) {
    const bad = structuredClone(report);
    mutate(bad);
    assert.throws(() => verifyWatchedMrBackendProof(bind(bad)));
  }
});

test("MR account failure contract requires exact same-attempt backend identity and partial-host proof", () => {
  const names = [
    "forge::gitlab_work::tests::mr_status_query_uses_validated_targets_and_parses_only_matching_results",
    "forge::gitlab_work::tests::partial_hosts_keep_items_and_all_failed_hosts_return_an_error",
    "forge::gitlab_work::tests::personal_mrs_include_assigned_reviewed_and_authored",
  ];
  const src = "a".repeat(40),
    tree = "b".repeat(40),
    base = "c".repeat(40),
    bt = "d".repeat(40);
  const parent = {
    caseId: "GE-MR-009",
    level: "contract",
    platform: "linux",
    attempt: 1,
    runId: 10,
    jobId: 11,
    artifactId: 12,
    testedSourceSha: src,
    testedTree: tree,
    baselineSha: base,
    baselineTree: bt,
  };
  const report = {
    schemaVersion: 1,
    layer: "backend-contract",
    platform: "linux",
    outcome: "subchecks-passed",
    exitCode: 0,
    githubRunId: "10",
    sourceSha: src,
    sourceTree: tree,
    sourceIdentity: {
      sourceSha: src,
      sourceTree: tree,
      baselineSha: base,
      baselineTree: bt,
      checkedBase: base,
      sourceRelation: "exact-product-test-only-delta",
      productEquivalent: true,
      nonTestChanges: [],
    },
    logSha256: "a".repeat(64),
    summaries: [
      {
        outcome: "ok",
        passed: 3,
        failed: 0,
        ignored: 0,
        measured: 0,
        filtered: 0,
      },
    ],
    cases: [
      {
        id: "GE-MR-009",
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
  const valid = bind(report);
  assert.throws(() => verifyWatchedMrBackendProof({ ...valid, attempt: 2 }));
  assert.throws(() =>
    verifyWatchedMrBackendProof({ ...valid, level: "renderer-e2e" }),
  );
  for (const mutate of [
    (r) => (r.cases[0].id = "GE-MY-005"),
    (r) => r.cases[0].assertions.pop(),
    (r) => (r.cases[0].assertions[0].result = "failed"),
    (r) => r.cases[0].assertions.push(r.cases[0].assertions[0]),
    (r) => (r.sourceTree = bt),
    (r) => (r.sourceIdentity.productEquivalent = false),
    (r) => (r.summaries[0].filtered = 1),
  ]) {
    const bad = structuredClone(report);
    mutate(bad);
    assert.throws(() => verifyWatchedMrBackendProof(bind(bad)));
  }
});
