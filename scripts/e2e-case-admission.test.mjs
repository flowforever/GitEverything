import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  verifyCaseAdmission,
  verifyContractGitCase,
  verifyContractMarkdownCase,
  verifyContractRepoGridCase,
  verifyContractRepoPinsCase,
  verifyContractRepoNavigationCase,
  verifyContractRepoIdentityCase,
  verifyNativeGitCase,
  verifyRendererGitCase,
  verifyRendererMarkdownCase,
  verifyRendererRepoGridCase,
  verifyRendererRepoPinsCase,
  verifyRendererRepoNavigationCase,
  verifyRendererRepoIdentityCase,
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
