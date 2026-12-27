import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  nativeGlobalWorktreesPolicy,
  verifyNativeGlobalWorktreesProducer,
  verifyNativeGlobalWorktreesReport,
} from "./e2e-native-global-worktrees-policy.mjs";

const markers = [
  ["GE-APP-001", "real fresh-profile WebView starts", { tauri: true }],
  [
    "GE-REP-001",
    "native folder picker opens actual checkout and Changes",
    { branch: "main", headUnchanged: true },
  ],
  [
    "GE-GIT-001",
    "real GUI Stage changes only index",
    {
      exactIndex: true,
      headUnchanged: true,
      workingFileUnchanged: true,
      branchUnchanged: true,
    },
  ],
  [
    "GE-GIT-001",
    "real GUI Unstage preserves working file and HEAD",
    {
      indexRestored: true,
      headUnchanged: true,
      workingFileUnchanged: true,
      branchUnchanged: true,
    },
  ],
  [
    "GE-REP-001",
    "actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout",
    {
      branch: "main",
      head: "a".repeat(40),
      tree: "b".repeat(40),
      sourceHead: "a".repeat(40),
      originalHead: "c".repeat(40),
      cancelledNoPath: true,
      refusedPathUnchanged: true,
      noInvalidTabOrRecent: true,
      exactCloneIndex: true,
      sameBranchDistinctIdentity: true,
      originalCheckoutUnchanged: true,
      repeatReusesTab: true,
      originalTabRestored: true,
    },
  ],
  [
    "GE-WT-001",
    "actual global Worktrees opens distinct exact linked checkouts sharing branch name across independent repos",
    {
      sameBranch: "e2e-global-same-branch",
      olderHead: "d".repeat(40),
      newerHead: "e".repeat(40),
      distinctGitDir: true,
      distinctRepoIdentity: true,
      exactBothTabs: true,
      mainStatesUnchanged: true,
    },
  ],
  [
    "GE-WT-002",
    "actual global All Worktrees lists only linked rows in both HEAD orders and exact repo-specific search/open",
    {
      linkedOnly: true,
      exactTwoRows: true,
      newestFirst: [
        "/home/runner/work/_temp/ge-native-e2e.synthetic1/home/FixtureGlobalLinkedClone",
        "/home/runner/work/_temp/ge-native-e2e.synthetic1/home/FixtureGlobalLinkedOriginal",
      ],
      oldestFirst: [
        "/home/runner/work/_temp/ge-native-e2e.synthetic1/home/FixtureGlobalLinkedOriginal",
        "/home/runner/work/_temp/ge-native-e2e.synthetic1/home/FixtureGlobalLinkedClone",
      ],
      sameBranchAcrossBoth: true,
      exactSearchAndClear: true,
      noPhantomSearchMatch: true,
      exactBothOpen: true,
      mainStatesUnchanged: true,
    },
  ],
  ...[true, false].map((dirty) => [
    "GE-WT-002",
    "actual global manager " +
      (dirty ? "dirty force" : "clean") +
      " Remove confirms exact linked path after Cancel; both primary states and branch refs preserved",
    {
      dirty,
      cancelPreserved: true,
      exactPreview: true,
      linkedPathRemoved: true,
      exactGitDirRemoved: true,
      bothMainStatesUnchanged: true,
      bothBranchRefsPreserved: true,
      remainingPaths: dirty
        ? [
            "/home/runner/work/_temp/ge-native-e2e.synthetic1/home/FixtureGlobalLinkedOriginal",
          ]
        : [],
    },
  ]),
];
const report = () => {
  const sourceSha = "1".repeat(40),
    sourceTree = "2".repeat(40),
    baselineSha = "3".repeat(40);
  return {
    schemaVersion: 1,
    platform: "linux",
    layer: "native",
    scenario: "global-worktrees",
    scope:
      "actual isolated Linux native supplemental partial subchecks; synthetic fixtures, no native pass until execution and independent audit",
    outcome: "subchecks-passed",
    githubRunId: "123",
    sourceSha,
    sourceTree,
    sourceIdentity: {
      sourceSha,
      sourceTree,
      baselineSha,
      baselineTree: "4".repeat(40),
      checkedBase: baselineSha,
      sourceRelation: "exact-product-test-only-delta",
      productEquivalent: true,
      nonTestChanges: [],
      releaseVerified: false,
    },
    checks: structuredClone(markers).map(([id, name, details]) => ({
      id,
      name,
      details,
      result: "passed",
    })),
    networkIsolation: {
      schemaVersion: 1,
      sourceSha,
      githubRunId: "123",
      scenario: "global-worktrees",
      scope: "disposable hosted Linux loopback-only network namespace",
      fixtureRoot: "/home/runner/work/_temp/ge-native-e2e.synthetic1",
      parentNetns: "net:[1]",
      privateNetns: "net:[2]",
      parentMountns: "mnt:[3]",
      privateMountns: "mnt:[4]",
      uid: 1001,
      gid: 1001,
      supplementaryGroups: [],
      sysfsRemountedPrivate: true,
      capabilitiesDropped: true,
      noNewPrivileges: true,
      credentialEnvironmentAllowlistOnly: true,
      freshGhConfig: true,
      freshGlabConfig: true,
      loopbackOnly: true,
      noNonLoopbackRoutes: true,
      defaultRoute: false,
      result: "running",
      networkBefore: {
        interfaces: ["lo"],
        sysfsInterfaces: ["lo"],
        loopbackAddresses: ["127.0.0.1", "::1"],
        allRoutes: ["127.0.0.1/32", "::1/128"],
        nonLoopbackRoutes: 0,
        defaultRoute: false,
      },
    },
  };
};
test("only exact reviewed Linux native WT002 policy; no other cells", () => {
  assert.equal(
    nativeGlobalWorktreesPolicy({
      caseId: "GE-WT-002",
      level: "native",
      platform: "linux",
    }),
    "global-worktrees",
  );
  for (const [caseId, level, platform] of [
    ["GE-WT-001", "native", "linux"],
    ["GE-WT-002", "contract", "linux"],
    ["GE-WT-002", "native", "windows"],
    ["GE-GIT-004", "native", "linux"],
  ])
    assert.equal(
      nativeGlobalWorktreesPolicy({ caseId, level, platform }),
      null,
    );
  verifyNativeGlobalWorktreesReport(report(), "linux", "GE-WT-002");
  const producer = readFileSync(
    new URL("./e2e-native-global-worktrees.mjs", import.meta.url),
  );
  verifyNativeGlobalWorktreesProducer(producer);
  assert.throws(() =>
    verifyNativeGlobalWorktreesProducer(Buffer.from("altered source")),
  );
});
test("rejects failed, partial, wrong platform, wrong scenario, duplicate, wrong marker and unsafe report", () => {
  for (const mutate of [
    (r) => (r.outcome = "failed"),
    (r) => (r.platform = "macos"),
    (r) => (r.scenario = "cross-repo-create"),
    (r) => r.checks.pop(),
    (r) => r.checks.push(r.checks[5]),
    (r) => (r.checks[5].name = "CLI seeded same branch"),
    (r) => (r.checks[5].result = "failed"),
    (r) => (r.checks[5].details.distinctGitDir = false),
    (r) => (r.checks[5].details.mainStatesUnchanged = "true"),
    (r) => (r.checks[4].details.originalHead = r.checks[4].details.head),
    (r) => r.checks[6].details.newestFirst.reverse(),
    (r) => (r.checks[7].details.cancelPreserved = false),
    (r) => r.checks[8].details.remainingPaths.push("phantom"),
    (r) => (r.networkIsolation.loopbackOnly = false),
    (r) =>
      (r.networkIsolation.privateMountns = r.networkIsolation.parentMountns),
    (r) => (r.sourceIdentity.nonTestChanges = ["src/App.tsx"]),
    (r) => (r.sourceIdentity.sourceTree = "f".repeat(40)),
  ]) {
    const r = report();
    mutate(r);
    assert.throws(() =>
      verifyNativeGlobalWorktreesReport(r, "linux", "GE-WT-002"),
    );
  }
});
