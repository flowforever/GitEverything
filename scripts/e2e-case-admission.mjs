// Full matrix credit requires a reviewed Case-specific evidence contract,
// not a candidate mapping, a job conclusion, or a hand-written pass flag.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isTestOnlyDelta } from "./e2e-source-identity.mjs";
import {
  verifyWorkRendererCase,
  WORK_CONTRACT_POLICIES,
  WORK_RENDERER_POLICIES,
} from "./e2e-work-layer-policy.mjs";

import {
  GIT_LAYER_CONTRACT_POLICIES,
  GIT_LAYER_RENDERER_POLICIES,
  verifyGitLayerContractCase,
  verifyGitLayerRendererCase,
} from "./e2e-git-layer-policy.mjs";

import {
  AI_INTEGRATION_CONTRACT_POLICIES,
  AI_INTEGRATION_RENDERER_POLICIES,
  verifyAiIntegrationContractCase,
  verifyAiIntegrationRendererCase,
} from "./e2e-ai-integration-layer-policy.mjs";

import {
  DIFF_LAYER_CONTRACT_POLICIES,
  verifyDiffLayerContractCase,
} from "./e2e-diff-layer-policy.mjs";

import {
  DIFF_RENDERER_POLICIES,
  verifyDiffRendererCase,
} from "./e2e-diff-renderer-policy.mjs";

import {
  APP_LAYER_CONTRACT_POLICIES,
  APP_LAYER_RENDERER_POLICIES,
  verifyAppLayerContractCase,
  verifyAppLayerRendererCase,
} from "./e2e-app-layer-policy.mjs";

import {
  MR_ENTRY_RENDERER_POLICIES,
  verifyMrEntryRendererCase,
} from "./e2e-mr-entry-layer-policy.mjs";

import {
  MR_METADATA_CONTRACT_POLICIES,
  verifyMrMetadataContractCase,
} from "./e2e-mr-metadata-contract-policy.mjs";

import {git003ContractPolicy, verifyGit003ContractCase} from "./e2e-git-003-contract-policy.mjs";
import {wt001ContractPolicy, verifyWt001ContractCase} from "./e2e-wt-001-contract-policy.mjs";

import {isWindowsShellPackagedCase, verifyWindowsShellPackagedReport, verifyWindowsShellProducerBytes} from "./e2e-native-package-policy.mjs";

import {nat007ContractPolicy, verifyNat007ContractCase, NAT007_BACKEND_NAMES} from "./e2e-nat-contract-policy.mjs";
import {sec002ContractPolicy, verifySec002ContractCase, SEC002_BACKEND_NAMES} from "./e2e-sec002-contract-policy.mjs";
import {sec001ContractPolicy, verifySec001ContractCase, SEC001_BACKEND_NAMES} from "./e2e-sec-contract-policy.mjs";
import { NAT_RENDERER_POLICIES, verifyNatRendererCase } from "./e2e-nat-renderer-policy.mjs";
import { sec001RendererPolicy, verifySec001RendererCase } from "./e2e-sec-renderer-policy.mjs";
import { sec002RendererPolicy, verifySec002RendererCase } from "./e2e-privacy-renderer-policy.mjs";

import {
  nativeWorktreePolicy,
  verifyNativeWorktreeAdmission,
} from "./e2e-native-worktree-admission.mjs";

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
export function verifyRendererRepoActionsCase(report, platform) {
  verifyRendererVariantMap(report, platform, "GE-REP-006", "desktop", {
    "actual-repository-menu-actions-and-settings": ["vertical/light"],
  });
}
export function verifyRendererMyWorkIssueCase(report, platform) {
  verifyRendererVariantMap(report, platform, "GE-MY-004", "desktop", {
    "exact-repository-issue-identity-and-visibility": [
      "in-list",
      "off-first-page",
    ],
    "exact-issue-browser-fallback-without-clone": ["remote-only", "wrong-host"],
  });
}
export function verifyRendererWatchedMrCase(report, platform) {
  verifyRendererVariantMap(report, platform, "GE-MY-005", "desktop", {
    "watch-add-filter-reload-remove": ["vertical/light", "compact/dark"],
    "watched-exact-status-closed-rejected-merged-persisted": ["vertical/light"],
  });
}
export function verifyRendererMrLocalCase(report, platform) {
  verifyRendererVariantMap(report, platform, "GE-MR-006", "review", {
    "exact-local-staged-unstaged-remote-diff-isolation": [
      "vertical/light",
      "compact/light",
      "compact/dark",
    ],
    "local-association-refuses-missing-ambiguous-stale": [
      "missing",
      "wrong-host",
      "ambiguous",
      "branch-switched",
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
const repoActionsContract = [
  [
    "src/test/repository-checkout-tools.test.tsx",
    "runs the configured editor and terminal against the active worktree",
  ],
  [
    "src/test/repository-checkout-tools.test.tsx",
    "reveals the current worktree when no editor is configured",
  ],
  [
    "src/test/repository-checkout-tools.test.tsx",
    "uses the same checkout tools in the menu and dialog and reuses the worktree actions when pinned",
  ],
  [
    "src/test/repo-list-reopen-rows.test.tsx",
    "marks the implicit default and moves the badge when choosing another clone",
  ],
  [
    "src/test/settings-written-publish.test.ts",
    "keeps only one explicit clone per origin and preserves it across reopening",
  ],
  [
    "src/test/settings-written-publish.test.ts",
    "persists and clears display alias only for the exact same-name checkout",
  ],
  [
    "src/test/clipboard-web-write.test.ts",
    "writes the identical string through the web API",
  ],
  [
    "src/test/clipboard-native-write.test.tsx",
    "toasts its message on success only",
  ],
  [
    "src/test/clipboard-native-write.test.tsx",
    "rejects when the plugin rejects, without a web fallback",
  ],
];
export function verifyContractRepoActionsCase(report, platform) {
  verifyContractCase(report, platform, "GE-REP-006", repoActionsContract);
}
const myWorkIssueContract = [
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
];
export function verifyContractMyWorkIssueCase(report, platform) {
  verifyContractCase(report, platform, "GE-MY-004", myWorkIssueContract);
}
const mrLocalContract = [
  [
    "src/test/mr-local-worktree.test.ts",
    "requires explicit source identity and rejects malformed names",
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "finds one exact linked branch across repeated repo paths",
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    'rejects exact branch in a different source identity: {"path":"other/sub/source"}',
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    'rejects exact branch in a different source identity: {"path":"group/sub/target"}',
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    'rejects exact branch in a different source identity: {"authority":"git.example.test"}',
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    'rejects exact branch in a different source identity: {"host":"evil.example.test"}',
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    'rejects exact branch in a different source identity: {"provider":"github"}',
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "does not guess amongst distinct matching worktrees",
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "deduplicates paths from multiple registered aliases",
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "refuses main, detached and case-different branch rows",
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "reports an unreadable source Worktree list without picking another",
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "does not display stale status after a branch switch, deletion or replacement",
  ],
  [
    "src/test/mr-local-worktree.test.ts",
    "rejects a local branch with a conflicting tracking route",
  ],
];
export function verifyContractMrLocalCase(report, platform) {
  verifyContractCase(report, platform, "GE-MR-006", mrLocalContract);
}
const watchedMrContract = [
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
];
const watchedMrBackend = [
  "forge::gitlab_work::tests::watched_mr_urls_require_a_configured_host_and_a_real_mr_path",
  "forge::gitlab_work::tests::watched_mr_responses_validate_identity_state_and_preserve_colors",
  "forge::gitlab_work::tests::watched_reads_filter_states_dedupe_targets_and_keep_normal_rows_on_failure",
  "forge::gitlab_work::tests::watched_reads_validate_hosts_and_limit_requests_before_fetching",
  "forge::gitlab_work::tests::watched_reads_use_bounded_concurrency",
];
export function verifyContractWatchedMrCase(report, platform) {
  verifyContractCase(report, platform, "GE-MY-005", watchedMrContract);
}
// For this Case, a frontend mock cannot prove the native Forge adapter's
// state/identity filtering. Require a separate actual Rust artifact run on
// precisely the same source and workflow, never just a pass flag.
export function verifyWatchedMrBackendProof(envelope) {
  const caseId = envelope.caseId ?? "GE-MY-005";
  assert.ok(["GE-MY-005", "GE-MY-006", "GE-MR-009", "GE-INT-002", "GE-NAT-007", "GE-SEC-001", "GE-SEC-002", "GE-INT-003"].includes(caseId));
  const backendNames =
    caseId === "GE-MY-005"
      ? watchedMrBackend
      : caseId === "GE-MR-009" ? ["forge::gitlab_work::tests::mr_status_query_uses_validated_targets_and_parses_only_matching_results", "forge::gitlab_work::tests::partial_hosts_keep_items_and_all_failed_hosts_return_an_error", "forge::gitlab_work::tests::personal_mrs_include_assigned_reviewed_and_authored"]
      : caseId === "GE-NAT-007" ? NAT007_BACKEND_NAMES : caseId === "GE-SEC-001" ? SEC001_BACKEND_NAMES : caseId === "GE-SEC-002" ? SEC002_BACKEND_NAMES : caseId === "GE-INT-003" ? [
  "pty::tests::resolve_script_relative_path_joins_cwd",
  "pty::tests::resolve_script_absolute_path_ignores_cwd",
  "pty::tests::resolve_script_command_reports_existing_and_missing_file",
  "pty::tests::task_interp_maps_every_key_the_frontend_offers",
  "pty::tests::task_interp_rejects_unknown_keys",
  "pty::tests::deno_prepends_run_then_the_file",
  "pty::tests::powershell_runs_the_script_file_not_a_command_string",
  "pty::tests::interpreters_pass_the_file_as_a_discrete_arg",
  "research::tests::slug_neutralizes_path_traversal",
  "research::tests::slug_rejects_all_unsafe",
  "research::tests::subdir_defaults_and_accepts_nested_relative",
  "research::tests::subdir_rejects_escape_and_absolute",
  "agent::tests::claude_read_only_web_adds_web_tools_but_no_write_tools",
  "agent::tests::codex_initial_turn_preserves_its_sandbox_and_stdin",
  "agent::tests::opencode_permission_pins_deny_the_write_surface",
  "agent::tests::opencode_session_env_pins_read_only_sessions",
  "agent::tests::copilot_explicit_permissions_keep_denies_or_select_native_all_paths",
] : caseId === "GE-INT-002" ? [
  "browser_integration::tests::manifest_public_key_matches_allowlisted_origin",
  "browser_integration::tests::frame_bounds_and_strict_schema",
  "browser_integration::tests::defaults_enable_configured_hosts_only_and_preserve_disable_choices",
  "browser_integration::tests::legacy_empty_defaults_only_on_explicit_install_and_nonempty_selection_survives",
  "browser_integration::tests::extension_manifest_scopes_required_permissions_to_exact_configured_hosts",
  "browser_integration::tests::exact_host_opt_in_and_canonical_identity",
  "forge::gitlab_work::tests::watched_mr_urls_require_a_configured_host_and_a_real_mr_path",
  "forge::gitlab_work::tests::watched_mr_responses_validate_identity_state_and_preserve_colors",
  "forge::gitlab_work::tests::clipboard_only_exposes_a_bounded_configured_mr_link"
] : [
          "forge::gitlab_work::tests::clipboard_only_exposes_a_bounded_configured_mr_link",
          "forge::gitlab_work::tests::watch_suggestion_requires_exact_account_and_complete_roles",
        ];
  const b = envelope.backendProof;
  assert.ok(
    b &&
      positive(b.runId) &&
      positive(b.attempt) &&
      positive(b.jobId) &&
      positive(b.artifactId),
  );
  assert.equal(b.runId, envelope.runId);
  if(["GE-MR-009","GE-NAT-007","GE-SEC-001","GE-SEC-002","GE-INT-003"].includes(caseId)){assert.equal(envelope.level,"contract");assert.equal(envelope.platform,"linux");assert.equal(b.attempt,envelope.attempt);}
  assert.notEqual(b.jobId, envelope.jobId);
  assert.notEqual(b.artifactId, envelope.artifactId);
  assert.equal(b.jobConclusion, "success");
  assert.match(b.artifactSha256, digest);
  assert.match(b.reportSha256, digest);
  assert.equal(typeof b.reportText, "string");
  assert.equal(
    createHash("sha256").update(b.reportText, "utf8").digest("hex"),
    b.reportSha256,
  );
  const report = JSON.parse(b.reportText);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.layer, "backend-contract");
  assert.equal(report.platform, "linux");
  assert.equal(report.outcome, "subchecks-passed");
  assert.equal(report.exitCode, 0);
  assert.equal(report.githubRunId, String(envelope.runId));
  assert.equal(report.sourceSha, envelope.testedSourceSha);
  assert.equal(report.sourceTree, envelope.testedTree);
  const identity = report.sourceIdentity;
  assert.equal(identity?.sourceSha, envelope.testedSourceSha);
  assert.equal(identity?.sourceTree, envelope.testedTree);
  assert.equal(identity?.baselineSha, envelope.baselineSha);
  assert.equal(identity?.baselineTree, envelope.baselineTree);
  assert.equal(identity?.checkedBase, envelope.baselineSha);
  assert.equal(identity?.productEquivalent, true);
  assert.equal(identity?.sourceRelation, "exact-product-test-only-delta");
  assert.deepEqual(identity?.nonTestChanges, []);
  assert.match(report.logSha256, digest);
  assert.ok(Array.isArray(report.summaries) && report.summaries.length > 0);
  assert.ok(
    report.summaries.every(
      (s) =>
        s.outcome === "ok" &&
        s.failed === 0 &&
        s.filtered === 0 &&
        Number.isSafeInteger(s.passed) &&
        s.passed >= 0,
    ),
  );
  assert.ok(
    report.summaries.reduce((n, s) => n + s.passed, 0) >= backendNames.length,
  );
  const cases = report.cases.filter((c) => c.id === caseId);
  assert.equal(cases.length, 1);
  assert.equal(cases[0].assertions.length, backendNames.length);
  for (const name of backendNames) {
    const actual = cases[0].assertions.filter((a) => a.name === name);
    assert.equal(actual.length, 1);
    assert.equal(actual[0].result, "passed");
  }
}
export function verifyContractMarkdownCase(report, platform) {
  verifyContractCase(report, platform, "GE-DIF-009", markdownContract);
}
export function verifyContractGitCase(report, platform) {
  verifyContractCase(report, platform, "GE-GIT-001", gitContract);
}
export function verifyWorkContractCase(report, platform, id) {
  assert.ok(
    Object.hasOwn(WORK_CONTRACT_POLICIES, id),
    "no complete contract policy",
  );
  verifyContractCase(report, platform, id, WORK_CONTRACT_POLICIES[id]);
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
  const workRenderer =
    result.platform === "linux" &&
    result.level === "renderer-e2e" &&
    Object.hasOwn(WORK_RENDERER_POLICIES, c.id);
  const workContract =
    result.platform === "linux" &&
    result.level === "contract" &&
    Object.hasOwn(WORK_CONTRACT_POLICIES, c.id);

  const mrMetadataContract =
    result.platform === "linux" &&
    result.level === "contract" &&
    Object.hasOwn(MR_METADATA_CONTRACT_POLICIES, c.id);
  const mrEntryRenderer =
    result.platform === "linux" &&
    result.level === "renderer-e2e" &&
    Object.hasOwn(MR_ENTRY_RENDERER_POLICIES, c.id);
  const appLayerRenderer =
    result.platform === "linux" &&
    result.level === "renderer-e2e" &&
    Object.hasOwn(APP_LAYER_RENDERER_POLICIES, c.id);
  const appLayerContract =
    result.platform === "linux" &&
    result.level === "contract" &&
    Object.hasOwn(APP_LAYER_CONTRACT_POLICIES, c.id);
  const diffLayerRenderer =
    result.platform === "linux" &&
    result.level === "renderer-e2e" &&
    Object.hasOwn(DIFF_RENDERER_POLICIES, c.id);
  const diffLayerContract =
    result.platform === "linux" &&
    result.level === "contract" &&
    Object.hasOwn(DIFF_LAYER_CONTRACT_POLICIES, c.id);
  const aiIntegrationRenderer =
    result.platform === "linux" &&
    result.level === "renderer-e2e" &&
    Object.hasOwn(AI_INTEGRATION_RENDERER_POLICIES, c.id);
  const aiIntegrationContract =
    result.platform === "linux" &&
    result.level === "contract" &&
    Object.hasOwn(AI_INTEGRATION_CONTRACT_POLICIES, c.id);
  const gitLayerRenderer =
    result.platform === "linux" &&
    result.level === "renderer-e2e" &&
    Object.hasOwn(GIT_LAYER_RENDERER_POLICIES, c.id);
  const gitLayerContract =
    result.platform === "linux" &&
    result.level === "contract" &&
    Object.hasOwn(GIT_LAYER_CONTRACT_POLICIES, c.id);
  const natContract=nat007ContractPolicy({caseId:c.id,level:result.level,platform:result.platform})!==null;
  const sec002Contract=sec002ContractPolicy({caseId:c.id,level:result.level,platform:result.platform})!==null;
  const secContract=sec001ContractPolicy({caseId:c.id,level:result.level,platform:result.platform})!==null;
  const natRenderer = result.platform==="linux" && result.level==="renderer-e2e" && Object.hasOwn(NAT_RENDERER_POLICIES,c.id);
  const secRenderer = sec001RendererPolicy({caseId:c.id,level:result.level,platform:result.platform})!==null;
  const privacyRenderer = sec002RendererPolicy({caseId:c.id,level:result.level,platform:result.platform})!==null;
  const git003Contract = git003ContractPolicy({caseId:c.id,level:result.level,platform:result.platform})!==null;
  const wt001Contract = wt001ContractPolicy({caseId:c.id,level:result.level,platform:result.platform})!==null;
  const windowsShellPackaged = isWindowsShellPackagedCase(c.id,result.level,result.platform);
  const nativeWorktree = nativeWorktreePolicy({
    caseId: c.id,
    level: result.level,
    platform: result.platform,
  });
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
  const rendererRepoActions =
    c.id === "GE-REP-006" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractRepoActions =
    c.id === "GE-REP-006" &&
    result.level === "contract" &&
    result.platform === "linux";
  const rendererMyWorkIssue =
    c.id === "GE-MY-004" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractMyWorkIssue =
    c.id === "GE-MY-004" &&
    result.level === "contract" &&
    result.platform === "linux";
  const rendererWatchedMr =
    c.id === "GE-MY-005" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractWatchedMr =
    c.id === "GE-MY-005" &&
    result.level === "contract" &&
    result.platform === "linux";
  const rendererMrLocal =
    c.id === "GE-MR-006" &&
    result.level === "renderer-e2e" &&
    result.platform === "linux";
  const contractMrLocal =
    c.id === "GE-MR-006" &&
    result.level === "contract" &&
    result.platform === "linux";
  assert.ok(
    workRenderer ||
      workContract ||
      mrMetadataContract ||
      mrEntryRenderer ||
      appLayerRenderer ||
      appLayerContract ||
      diffLayerContract ||
      diffLayerRenderer ||
      aiIntegrationRenderer ||
      aiIntegrationContract ||
      gitLayerRenderer ||
      gitLayerContract ||
      git003Contract ||
      wt001Contract ||
      windowsShellPackaged ||
      nativeGit ||
      natRenderer ||
      secRenderer ||
      privacyRenderer ||
      natContract ||
      sec002Contract ||
      secContract ||
      nativeWorktree ||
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
      contractRepoIdentity ||
      rendererRepoActions ||
      contractRepoActions ||
      rendererMyWorkIssue ||
      contractMyWorkIssue ||
      rendererWatchedMr ||
      contractWatchedMr ||
      rendererMrLocal ||
      contractMrLocal,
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
    nativeWorktree
      ? /^docs\/quality\/baseline\/evidence\/GE-WT-00[12]\/native-linux-\d+\.json$/
      : windowsShellPackaged
      ? /^docs\/quality\/baseline\/evidence\/GE-NAT-001\/packaged-windows-\d+\.json$/
      : nativeGit
      ? /^docs\/quality\/baseline\/evidence\/GE-GIT-001\/native-(linux|windows|macos)-\d+\.json$/
      : /^docs\/quality\/baseline\/evidence\/(GE-SEC-001|GE-SEC-002|GE-NAT-001|GE-NAT-002|GE-NAT-003|GE-NAT-004|GE-NAT-005|GE-NAT-006|GE-NAT-007|GE-DIF-009|GE-GIT-001|GE-REP-003|GE-REP-004|GE-REP-005|GE-REP-006|GE-REP-007|GE-MY-004|GE-MY-005|GE-MR-006|GE-MY-001|GE-MY-002|GE-MY-003|GE-MY-006|GE-MY-007|GE-MR-001|GE-MR-002|GE-MR-003|GE-MR-004|GE-MR-007|GE-MR-008|GE-MR-009|GE-MR-010|GE-REP-001|GE-REP-002|GE-GIT-003|GE-GIT-005|GE-WT-001|GE-WT-003|GE-WT-002|GE-AI-001|GE-AI-002|GE-AI-004|GE-AI-006|GE-INT-001|GE-INT-002|GE-INT-003|GE-DIF-001|GE-DIF-015|GE-DIF-006|GE-DIF-005|GE-DIF-010|GE-DIF-002|GE-DIF-003|GE-DIF-004|GE-DIF-008|GE-DIF-011|GE-DIF-012|GE-DIF-013|GE-DIF-014|GE-APP-001|GE-APP-002|GE-APP-003|GE-APP-004|GE-APP-005|GE-APP-006|GE-APP-007|GE-APP-009|GE-APP-010)\/(renderer-e2e|contract)-linux-\d+\.json$/,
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
  // Actual PowerShell package report has a separate raw source-identity file;
  // do not invent nested fields or reserialize the real report.
  const sourceIdentity = windowsShellPackaged
    ? verifyWindowsShellPackagedReport(envelope,report)
    : report.sourceIdentity;
  assert.equal(windowsShellPackaged ? sourceIdentity.sourceTree : report.sourceTree, envelope.testedTree);
  assert.match(envelope.headSha, SHA);
  assert.match(envelope.testedSourceSha, SHA);
  assert.match(envelope.testedTree, SHA);
  assert.match(envelope.landedSourceSha, SHA);
  assert.equal(sourceIdentity?.sourceSha, report.sourceSha);
  assert.equal(sourceIdentity?.sourceTree, envelope.testedTree);
  assert.equal(sourceIdentity?.baselineSha, baseline.merged_sha);
  assert.equal(sourceIdentity?.baselineTree, baseline.tree);
  assert.equal(sourceIdentity?.productEquivalent, true);
  assert.equal(sourceIdentity?.checkedBase, baseline.merged_sha);
  assert.equal(
    sourceIdentity?.sourceRelation,
    "exact-product-test-only-delta",
  );
  assert.deepEqual(sourceIdentity?.nonTestChanges, []);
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
  if (windowsShellPackaged) {
    verifyWindowsShellProducerBytes(root,envelope.landedSourceSha);
  } else if (workRenderer || workContract) {
    if (workRenderer) verifyWorkRendererCase(report, result.platform, c.id);
    else verifyWorkContractCase(report, result.platform, c.id);
    if (c.id === "GE-MY-006" || (c.id === "GE-MR-009" && workContract)) verifyWatchedMrBackendProof(envelope);
  } else if (mrMetadataContract) verifyMrMetadataContractCase(report, result.platform, c.id);
  else if (mrEntryRenderer) verifyMrEntryRendererCase(report, result.platform, c.id);
  else if (appLayerRenderer) verifyAppLayerRendererCase(report, result.platform, c.id);
  else if (appLayerContract) verifyAppLayerContractCase(report, result.platform, c.id);
  else if (diffLayerContract) verifyDiffLayerContractCase(report, result.platform, c.id);
  else if (diffLayerRenderer) verifyDiffRendererCase(report, result.platform, c.id);
  else if (aiIntegrationRenderer) verifyAiIntegrationRendererCase(report, result.platform, c.id);
  else if (aiIntegrationContract) {
    verifyAiIntegrationContractCase(report, result.platform, c.id);
    if(["GE-INT-002", "GE-INT-003"].includes(c.id)) verifyWatchedMrBackendProof(envelope);
  }
  else if (gitLayerRenderer) verifyGitLayerRendererCase(report, result.platform, c.id);
  else if (gitLayerContract) verifyGitLayerContractCase(report, result.platform, c.id);
  else if (git003Contract) verifyGit003ContractCase(report,result.platform,c.id);
  else if (wt001Contract) verifyWt001ContractCase(report,result.platform,c.id);
  else if (natContract) {verifyNat007ContractCase(report,result.platform,c.id);verifyWatchedMrBackendProof(envelope);}
  else if (sec002Contract) {verifySec002ContractCase(report,result.platform,c.id);verifyWatchedMrBackendProof(envelope);}
  else if (secContract) {verifySec001ContractCase(report,result.platform,c.id);verifyWatchedMrBackendProof(envelope);}
  else if (natRenderer) verifyNatRendererCase(report,result.platform,c.id);
  else if (secRenderer) verifySec001RendererCase(report,result.platform,c.id);
  else if (privacyRenderer) verifySec002RendererCase(report,result.platform,c.id);
  else if (nativeWorktree) verifyNativeWorktreeAdmission(envelope, report, root);
  else if (nativeGit) verifyNativeGitCase(report, result.platform);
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
  else if (contractRepoIdentity)
    verifyContractRepoIdentityCase(report, result.platform);
  else if (rendererRepoActions)
    verifyRendererRepoActionsCase(report, result.platform);
  else if (contractRepoActions)
    verifyContractRepoActionsCase(report, result.platform);
  else if (rendererMyWorkIssue)
    verifyRendererMyWorkIssueCase(report, result.platform);
  else if (contractMyWorkIssue)
    verifyContractMyWorkIssueCase(report, result.platform);
  else if (rendererWatchedMr)
    verifyRendererWatchedMrCase(report, result.platform);
  else if (rendererMrLocal) verifyRendererMrLocalCase(report, result.platform);
  else if (contractMrLocal) verifyContractMrLocalCase(report, result.platform);
  else {
    verifyContractWatchedMrCase(report, result.platform);
    verifyWatchedMrBackendProof(envelope);
  }
  return true;
}
