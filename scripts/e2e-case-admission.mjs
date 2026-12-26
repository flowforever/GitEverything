// Full matrix credit requires a reviewed Case-specific evidence contract,
// not a candidate mapping, a job conclusion, or a hand-written pass flag.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isTestOnlyDelta } from "./e2e-source-identity.mjs";

const SHA = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const truth = (r, names) =>
  names.forEach((n) =>
    assert.equal(r.details[n], true, "Missing/false Case assertion: " + n),
  );
const git = (root, args) => {
  const r = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(r.status, 0, r.stderr || "Git source identity unavailable");
  return r.stdout.trimEnd();
};

export function verifyNativeGitCase(report, platform) {
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "native");
  assert.equal(report.outcome, "subchecks-passed");
  if (platform !== "linux") {
    assert.equal(report.instrumentation?.instrumented, true);
    assert.equal(report.instrumentation?.sourceSha, report.sourceSha);
    assert.equal(
      report.instrumentation?.existingPackageIdentitiesUnchanged,
      true,
    );
  }
  if (platform === "macos") assert.equal(report.phase, "seeded");
  const mac = platform === "macos";
  const names = [
    mac
      ? "real macOS GUI Stage changes only index"
      : "real GUI Stage changes only index",
    mac
      ? "real macOS GUI Unstage preserves working file and HEAD"
      : "real GUI Unstage preserves working file and HEAD",
    "real GUI Commit writes only exact staged tree, parent and message",
  ];
  const entries = report.checks.filter((c) => c.id === "GE-GIT-001");
  assert.equal(
    entries.length,
    names.length,
    "All and only the three complete native Git assertion groups required",
  );
  const get = (name) => {
    const m = entries.filter((e) => e.name === name);
    assert.equal(
      m.length,
      1,
      "Missing or ambiguous native Git assertion: " + name,
    );
    assert.equal(m[0].result, "passed");
    return m[0];
  };
  truth(get(names[0]), [
    "exactIndex",
    "headUnchanged",
    "workingFileUnchanged",
    "branchUnchanged",
  ]);
  truth(get(names[1]), [
    "indexRestored",
    "workingFileUnchanged",
    "headUnchanged",
    "branchUnchanged",
  ]);
  const c = get(names[2]);
  truth(c, [
    "workingFileUnchanged",
    "cleanIndex",
    "singleCommit",
    "remoteFree",
    "commitParentExact",
    "commitTreeExact",
    "commitMessageExact",
    "committedFileExact",
    "cleanWorkingTree",
  ]);
  assert.match(c.details.oldHead, SHA);
  assert.match(c.details.newHead, SHA);
  assert.match(c.details.stagedTree, SHA);
  assert.notEqual(c.details.oldHead, c.details.newHead);
  assert.equal(c.details.branch, "main");
}

// Full renderer-layer coverage for GE-DIF-009 specifically. This does not
// admit the native layer or any other Diff Case. Both actual browser journeys
// must pass in each required layout/theme (not just a suite-level result).
const markdownChecks = [
  "default-markdown-diff-and-slow-tree-anchor",
  "actual-markdown-four-modes-exact-synthetic-sides-and-reload",
];
const markdownVariants = ["vertical/light", "compact/dark", "horizontal/light"];
export function verifyRendererMarkdownCase(report, platform) {
  verifyRendererCase(
    report,
    platform,
    "GE-DIF-009",
    "preferences",
    markdownChecks,
    markdownVariants,
  );
}
const gitRendererChecks = [
  "real-renderer-stage-unstage-commit-exact-wire-unrelated-file",
];
const gitRendererVariants = ["1440/light", "1024/dark"];
export function verifyRendererGitCase(report, platform) {
  verifyRendererCase(
    report,
    platform,
    "GE-GIT-001",
    "repo",
    gitRendererChecks,
    gitRendererVariants,
  );
}
const repoGridChecks = {
  "remember-grid-list-on-reload": ["vertical/light"],
  "responsive-grid-no-current-badge": [
    "vertical/light/1440",
    "vertical/dark/1440",
    "compact/light/1440",
    "compact/dark/1440",
    "horizontal/light/1440",
    "compact/light/640",
    "compact/light/410",
    "compact/light-white/1440",
    "compact/rose-dark/1440",
  ],
  "search-geometry-stable-on-type-clear": ["compact", "vertical", "horizontal"],
};
export function verifyRendererRepoGridCase(report, platform) {
  verifyRendererVariantMap(
    report,
    platform,
    "GE-REP-003",
    "desktop",
    repoGridChecks,
  );
}
export function verifyRendererRepoPinsCase(report, platform) {
  verifyRendererVariantMap(report, platform, "GE-REP-004", "desktop", {
    "pinned-fold-grid-list-reload-all": ["vertical/light"],
    "actual-pin-unpin-settings-reload-grid-list": ["vertical/light"],
  });
}
export function verifyRendererRepoNavigationCase(report, platform) {
  verifyRendererVariantMap(report, platform, "GE-REP-005", "desktop", {
    "spatial-focus-hover-menu": ["vertical/light"],
    "real-repo-grid-checkout-navigation": [
      "enter-linked",
      "shift-enter-main",
      "context-menu-main",
    ],
  });
}
export function verifyRendererRepoIdentityCase(report, platform) {
  verifyRendererVariantMap(report, platform, "GE-REP-007", "desktop", {
    "actual-mywork-review-clone-identity": [
      "automatic",
      "explicit",
      "stale",
      "host",
      "namespace",
      "port",
    ],
  });
}
function verifyRendererVariantMap(
  report,
  platform,
  id,
  suite,
  variantsByCheck,
) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  const checks = report.checks.filter((c) => c.id === id);
  const expected = Object.entries(variantsByCheck).flatMap(
    ([check, variants]) => variants.map((variant) => [check, variant]),
  );
  assert.equal(checks.length, expected.length);
  for (const [check, variant] of expected) {
    const matches = checks.filter(
      (c) => c.check === check && c.variant === variant,
    );
    assert.equal(
      matches.length,
      1,
      `Missing or duplicate Case marker: ${check}/${variant}`,
    );
    assert.equal(matches[0].suite, suite);
    assert.equal(matches[0].result, "passed");
  }
}
function verifyRendererCase(
  report,
  platform,
  id,
  suite,
  expectedChecks,
  variants,
) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  const checks = report.checks.filter((c) => c.id === id);
  assert.equal(checks.length, expectedChecks.length * variants.length);
  for (const check of expectedChecks) {
    for (const variant of variants) {
      const matches = checks.filter(
        (c) => c.check === check && c.variant === variant,
      );
      assert.equal(
        matches.length,
        1,
        `Missing or duplicate Case marker: ${check}/${variant}`,
      );
      assert.equal(matches[0].suite, suite);
      assert.equal(matches[0].result, "passed");
    }
  }
}

const markdownContract = [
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
// Fixed reviewed Git contract set; never derive admission from a mutable catalog.
const gitContract = [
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
];
const repoGridContract = [
  [
    "src/test/repository-folder-grid.test.ts",
    "defaults to grid and stores the explicit layout and group folds",
  ],
  [
    "src/test/repo-list-worktrees.test.tsx",
    "defaults to grid, retains List choice and folder collapse, and shares the linked Worktree menu",
  ],
  [
    "src/test/repo-list-worktrees.test.tsx",
    "temporarily opens matching collapsed folders for search, then restores folds; the persisted choice survives remount",
  ],
  [
    "src/test/repo-list-worktrees.test.tsx",
    "keeps the repository search instructions accessible without adding visible toolbar text",
  ],
];
export function verifyContractRepoGridCase(report, platform) {
  verifyContractCase(report, platform, "GE-REP-003", repoGridContract);
}
const repoPinsContract = [
  [
    "src/test/repo-list-worktrees.test.tsx",
    "keeps Pinned above recent activity and preserves both sections after pinning",
  ],
  [
    "src/test/repo-list-worktrees.test.tsx",
    "pins once at the top in Grid, persists shared fold, retains edit status, filters and unpins",
  ],
  [
    "src/test/repo-list-worktrees.test.tsx",
    "pins once at the top in List, persists shared fold, retains edit status, filters and unpins",
  ],
];
export function verifyContractRepoPinsCase(report, platform) {
  verifyContractCase(report, platform, "GE-REP-004", repoPinsContract);
}
const repoNavigationContract = [
  [
    "src/test/repository-folder-grid.test.ts",
    "navigates by actual rendered column and crosses uneven folder rows",
  ],
  [
    "src/test/repo-list-worktrees.test.tsx",
    "opens the exact keyboard-selected worktree in its own app tab",
  ],
  [
    "src/test/repo-list-worktrees.test.tsx",
    "preserves filter navigation and the Shift-open main-workspace escape",
  ],
  [
    "src/test/repo-list-reopen-rows.test.tsx",
    "offers Open in main workspace first on a hinted row's menu, acting on the right-clicked row",
  ],
  [
    "src/test/repo-list-reopen-rows.test.tsx",
    "keeps repository search guidance out of layout while preserving keyboard entry",
  ],
  [
    "src/test/repo-list-reopen-rows.test.tsx",
    "arrows and Enter traverse a hinted list",
  ],
];
export function verifyContractRepoNavigationCase(report, platform) {
  verifyContractCase(report, platform, "GE-REP-005", repoNavigationContract);
}
const repoIdentityContract = [
  [
    "src/test/review-checkouts.test.ts",
    "keeps nested namespaces and ports separate and ignores stale defaults",
  ],
  [
    "src/test/repository-folder-grid.test.ts",
    "groups by full parent path, Windows slash/case, and preserves separate clones",
  ],
  [
    "src/test/repository-document-tabs.test.tsx",
    "keeps case-distinct POSIX checkouts and their selections separate",
  ],
  [
    "src/test/review-mr-link-tabs.test.tsx",
    "opens a different project by its verified clone, not by the MR number alone",
  ],
  [
    "src/test/review-mr-link-tabs.test.tsx",
    "uses the selected default Review clone across projects",
  ],
  [
    "src/test/review-mr-link-tabs.test.tsx",
    "passes only the canonical MR URL when resolving links from another configured host",
  ],
  [
    "src/test/mywork-existing-checkout.test.tsx",
    "requires the full web authority before connecting a manually picked checkout",
  ],
  [
    "src/test/mywork-existing-checkout.test.tsx",
    "opens the matching clone with a automatic code-review preference",
  ],
  [
    "src/test/mywork-existing-checkout.test.tsx",
    "opens the matching clone with a explicit code-review preference",
  ],
  [
    "src/test/mywork-existing-checkout.test.tsx",
    "opens the matching clone with a stale code-review preference",
  ],
];
export function verifyContractRepoIdentityCase(report, platform) {
  verifyContractCase(report, platform, "GE-REP-007", repoIdentityContract);
}
export function verifyContractMarkdownCase(report, platform) {
  verifyContractCase(report, platform, "GE-DIF-009", markdownContract);
}
export function verifyContractGitCase(report, platform) {
  verifyContractCase(report, platform, "GE-GIT-001", gitContract);
}
function verifyContractCase(report, platform, id, expectedAssertions) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, digest);
  assert.ok(positive(report.actualTests?.total));
  assert.equal(report.actualTests.passed, report.actualTests.total);
  assert.equal(report.actualTests.failed, 0);
  assert.equal(report.actualTests.pending, 0);
  const matches = report.cases.filter((c) => c.id === id);
  assert.equal(matches.length, 1);
  const c = matches[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.assertions.length, expectedAssertions.length);
  for (const [path, title] of expectedAssertions) {
    const a = c.assertions.filter((x) => x.path === path && x.title === title);
    assert.equal(a.length, 1, `Missing/duplicate contract: ${title}`);
    assert.equal(a[0].status, "passed");
    assert.ok(a[0].fullName?.endsWith(title));
  }
}

/** The checked-in evidence envelope is durable even after GitHub expires
 * artifacts. The actual artifact SHA and run/job/attempt are recorded by an
 * independent artifact download verifier, not generated by the test itself.
 * Validate raw report integrity and the landed, product-equivalent tree.
 */
export function verifyCaseAdmission(c, result, baseline, root) {
  const nativeGit =
    c.id === "GE-GIT-001" &&
    result.level === "native" &&
    ["linux", "windows", "macos"].includes(result.platform);
  const rendererMarkdown =
    c.id === "GE-DIF-009" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractMarkdown =
    c.id === "GE-DIF-009" &&
    result.level === "contract" &&
    result.platform === "linux";
  const rendererGit =
    c.id === "GE-GIT-001" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractGit =
    c.id === "GE-GIT-001" &&
    result.level === "contract" &&
    result.platform === "linux";
  const rendererRepoGrid =
    c.id === "GE-REP-003" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractRepoGrid =
    c.id === "GE-REP-003" &&
    result.level === "contract" &&
    result.platform === "linux";
  const rendererRepoPins =
    c.id === "GE-REP-004" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractRepoPins =
    c.id === "GE-REP-004" &&
    result.level === "contract" &&
    result.platform === "linux";
  const rendererRepoNavigation =
    c.id === "GE-REP-005" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractRepoNavigation =
    c.id === "GE-REP-005" &&
    result.level === "contract" &&
    result.platform === "linux";
  const rendererRepoIdentity =
    c.id === "GE-REP-007" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractRepoIdentity =
    c.id === "GE-REP-007" &&
    result.level === "contract" &&
    result.platform === "linux";
  assert.ok(
    nativeGit ||
      rendererMarkdown ||
      contractMarkdown ||
      rendererGit ||
      contractGit ||
      rendererRepoGrid ||
      contractRepoGrid ||
      rendererRepoPins ||
      contractRepoPins ||
      rendererRepoNavigation ||
      contractRepoNavigation ||
      rendererRepoIdentity ||
      contractRepoIdentity,
    "Full Case admission contract not implemented",
  );
  assert.equal(
    result.source_sha,
    baseline.merged_sha,
    "Result must name the target released baseline",
  );
  assert.equal(typeof result.evidence_file, "string");
  assert.match(
    result.evidence_file,
    nativeGit
      ? /^docs\/quality\/baseline\/evidence\/GE-GIT-001\/native-(linux|windows|macos)-\d+\.json$/
      : /^docs\/quality\/baseline\/evidence\/(GE-DIF-009|GE-GIT-001|GE-REP-003|GE-REP-004|GE-REP-005|GE-REP-007)\/(renderer-e2e|contract)-linux-\d+\.json$/,
  );
  const envelope = JSON.parse(
    readFileSync(path.join(root, result.evidence_file), "utf8"),
  );
  assert.equal(envelope.schemaVersion, 1);
  assert.equal(envelope.caseId, c.id);
  assert.equal(envelope.level, result.level);
  assert.equal(envelope.platform, result.platform);
  assert.equal(envelope.baselineSha, baseline.merged_sha);
  assert.equal(envelope.baselineTree, baseline.tree);
  assert.equal(envelope.repository, "flowforever/GitEverything");
  assert.ok(
    positive(envelope.runId) &&
      positive(envelope.attempt) &&
      positive(envelope.jobId) &&
      positive(envelope.artifactId),
  );
  assert.match(envelope.artifactSha256, digest);
  assert.equal(envelope.jobConclusion, "success");
  assert.equal(
    result.evidence_file,
    `docs/quality/baseline/evidence/${c.id}/${result.level}-${result.platform}-${envelope.runId}.json`,
  );
  assert.equal(
    result.run_url,
    "https://github.com/flowforever/GitEverything/actions/runs/" +
      envelope.runId,
  );
  assert.match(envelope.reportSha256, digest);
  assert.equal(typeof envelope.reportText, "string");
  assert.equal(
    createHash("sha256").update(envelope.reportText, "utf8").digest("hex"),
    envelope.reportSha256,
    "Raw report digest mismatch",
  );
  const report = JSON.parse(envelope.reportText);
  assert.equal(report.githubRunId, String(envelope.runId));
  assert.equal(report.sourceSha, envelope.testedSourceSha);
  assert.equal(report.sourceTree, envelope.testedTree);
  assert.match(envelope.headSha, SHA);
  assert.match(envelope.testedSourceSha, SHA);
  assert.match(envelope.testedTree, SHA);
  assert.match(envelope.landedSourceSha, SHA);
  assert.equal(report.sourceIdentity?.sourceSha, report.sourceSha);
  assert.equal(report.sourceIdentity?.sourceTree, report.sourceTree);
  assert.equal(report.sourceIdentity?.baselineSha, baseline.merged_sha);
  assert.equal(report.sourceIdentity?.baselineTree, baseline.tree);
  assert.equal(report.sourceIdentity?.productEquivalent, true);
  assert.equal(report.sourceIdentity?.checkedBase, baseline.merged_sha);
  assert.equal(
    report.sourceIdentity?.sourceRelation,
    "exact-product-test-only-delta",
  );
  assert.deepEqual(report.sourceIdentity?.nonTestChanges, []);
  assert.equal(
    git(root, ["rev-parse", baseline.merged_sha + "^{tree}"]),
    baseline.tree,
  );
  assert.equal(
    git(root, ["rev-parse", envelope.landedSourceSha + "^{tree}"]),
    envelope.testedTree,
    "Landed tree differs from tested tree",
  );
  git(root, [
    "merge-base",
    "--is-ancestor",
    baseline.merged_sha,
    envelope.landedSourceSha,
  ]);
  const paths = git(root, [
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    baseline.merged_sha,
    envelope.landedSourceSha,
  ])
    .split("\0")
    .filter(Boolean);
  assert.ok(isTestOnlyDelta(paths), "Landed evidence contains product changes");
  if (nativeGit) verifyNativeGitCase(report, result.platform);
  else if (rendererMarkdown)
    verifyRendererMarkdownCase(report, result.platform);
  else if (contractMarkdown)
    verifyContractMarkdownCase(report, result.platform);
  else if (rendererGit) verifyRendererGitCase(report, result.platform);
  else if (contractGit) verifyContractGitCase(report, result.platform);
  else if (rendererRepoGrid)
    verifyRendererRepoGridCase(report, result.platform);
  else if (contractRepoGrid)
    verifyContractRepoGridCase(report, result.platform);
  else if (rendererRepoPins)
    verifyRendererRepoPinsCase(report, result.platform);
  else if (contractRepoPins)
    verifyContractRepoPinsCase(report, result.platform);
  else if (rendererRepoNavigation)
    verifyRendererRepoNavigationCase(report, result.platform);
  else if (contractRepoNavigation)
    verifyContractRepoNavigationCase(report, result.platform);
  else if (rendererRepoIdentity)
    verifyRendererRepoIdentityCase(report, result.platform);
  else verifyContractRepoIdentityCase(report, result.platform);
  return true;
}
