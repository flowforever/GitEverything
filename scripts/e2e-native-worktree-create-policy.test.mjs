import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  nativeCrossRepoCreatePolicy,
  verifyNativeCrossRepoCreateProducer,
  verifyNativeCrossRepoCreateReport,
} from "./e2e-native-worktree-create-policy.mjs";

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
    "actual GUI Create same-name branch in two independent repositories; exact HEAD/index, global list and both opened checkout identities",
    {
      sameBranch: "e2e-cross-repo-same-name",
      separateGitDirs: true,
      distinctRepoHeads: true,
      exactBothCreated: true,
      exactBothTabs: true,
      globalLinkedOnly: true,
      mainStatesUnchanged: true,
    },
  ],
];
const report = () => {
  const sourceSha = "1".repeat(40),
    sourceTree = "2".repeat(40),
    baselineSha = "3".repeat(40);
  return {
    schemaVersion: 1,
    platform: "linux",
    layer: "native",
    scenario: "cross-repo-create",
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
      scenario: "cross-repo-create",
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
test("only exact reviewed Linux native WT001 policy; no other cells", () => {
  assert.equal(
    nativeCrossRepoCreatePolicy({
      caseId: "GE-WT-001",
      level: "native",
      platform: "linux",
    }),
    "cross-repo-create",
  );
  for (const [caseId, level, platform] of [
    ["GE-WT-002", "native", "linux"],
    ["GE-WT-001", "contract", "linux"],
    ["GE-WT-001", "native", "windows"],
    ["GE-GIT-004", "native", "linux"],
  ])
    assert.equal(
      nativeCrossRepoCreatePolicy({ caseId, level, platform }),
      null,
    );
  verifyNativeCrossRepoCreateReport(report(), "linux", "GE-WT-001");
  const producer = readFileSync(
    new URL("./e2e-native-cross-repo-create.mjs", import.meta.url),
  );
  verifyNativeCrossRepoCreateProducer(producer);
  assert.throws(() =>
    verifyNativeCrossRepoCreateProducer(Buffer.from("altered source")),
  );
});
test("rejects failed, partial, wrong platform, wrong scenario, duplicate, wrong marker and unsafe report", () => {
  for (const mutate of [
    (r) => (r.outcome = "failed"),
    (r) => (r.platform = "macos"),
    (r) => (r.scenario = "global-worktrees"),
    (r) => r.checks.pop(),
    (r) => r.checks.push(r.checks[5]),
    (r) => (r.checks[5].name = "CLI seeded same branch"),
    (r) => (r.checks[5].result = "failed"),
    (r) => (r.checks[5].details.exactBothCreated = false),
    (r) => (r.checks[5].details.mainStatesUnchanged = "true"),
    (r) => (r.checks[4].details.originalHead = r.checks[4].details.head),
    (r) => (r.networkIsolation.loopbackOnly = false),
    (r) =>
      (r.networkIsolation.privateMountns = r.networkIsolation.parentMountns),
    (r) => (r.sourceIdentity.nonTestChanges = ["src/App.tsx"]),
    (r) => (r.sourceIdentity.sourceTree = "f".repeat(40)),
  ]) {
    const r = report();
    mutate(r);
    assert.throws(() =>
      verifyNativeCrossRepoCreateReport(r, "linux", "GE-WT-001"),
    );
  }
});
