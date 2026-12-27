// Reviewed whole-layer policy, only GE-WT-002/native/linux. Does not admit
// any cell without independent successful exact-source GitHub archive audit.
// The raw archive's sort/identity/preview evidence and network isolation files are
// verified by the paired Python policy, never reconstructed from markers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const NATIVE_GLOBAL_WORKTREES_CASE = "GE-WT-002";
export const NATIVE_GLOBAL_WORKTREES_SCENARIO = "global-worktrees";
export const NATIVE_GLOBAL_WORKTREES_PRODUCER_SHA256 =
  "d7e4762401b55e897e804541911038b4bd73fd01906cd56e1c2222ae4d8cf4e7";
const scope =
  "actual isolated Linux native supplemental partial subchecks; synthetic fixtures, no native pass until execution and independent audit";
const sha = /^[a-f0-9]{40}$/;
const checks = Object.freeze([
  ["GE-APP-001", "real fresh-profile WebView starts"],
  ["GE-REP-001", "native folder picker opens actual checkout and Changes"],
  ["GE-GIT-001", "real GUI Stage changes only index"],
  ["GE-GIT-001", "real GUI Unstage preserves working file and HEAD"],
  [
    "GE-REP-001",
    "actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout",
  ],
  [
    "GE-WT-001",
    "actual global Worktrees opens distinct exact linked checkouts sharing branch name across independent repos",
  ],
  [
    "GE-WT-002",
    "actual global All Worktrees lists only linked rows in both HEAD orders and exact repo-specific search/open",
  ],
  [
    "GE-WT-002",
    "actual global manager dirty force Remove confirms exact linked path after Cancel; both primary states and branch refs preserved",
  ],
  [
    "GE-WT-002",
    "actual global manager clean Remove confirms exact linked path after Cancel; both primary states and branch refs preserved",
  ],
]);
export function nativeGlobalWorktreesPolicy(env) {
  return env?.caseId === NATIVE_GLOBAL_WORKTREES_CASE &&
    env.level === "native" &&
    env.platform === "linux"
    ? NATIVE_GLOBAL_WORKTREES_SCENARIO
    : null;
}
export function verifyNativeGlobalWorktreesProducer(bytes) {
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    NATIVE_GLOBAL_WORKTREES_PRODUCER_SHA256,
    "Changed native producer needs fresh policy review",
  );
}
const truth = (details, keys) => {
  for (const k of keys) assert.equal(details[k], true, k);
};
export function verifyNativeGlobalWorktreesReport(report, platform, caseId) {
  assert.equal(caseId, NATIVE_GLOBAL_WORKTREES_CASE);
  assert.equal(platform, "linux");
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "native");
  assert.equal(report.scenario, NATIVE_GLOBAL_WORKTREES_SCENARIO);
  assert.equal(report.scope, scope);
  assert.equal(report.outcome, "subchecks-passed");
  assert.match(report.sourceSha, sha);
  assert.match(report.sourceTree, sha);
  assert.match(report.githubRunId, /^[1-9]\d*$/);
  const ident = report.sourceIdentity;
  assert.equal(ident.sourceSha, report.sourceSha);
  assert.equal(ident.sourceTree, report.sourceTree);
  assert.match(ident.baselineSha, sha);
  assert.match(ident.baselineTree, sha);
  assert.equal(ident.checkedBase, ident.baselineSha);
  assert.equal(ident.sourceRelation, "exact-product-test-only-delta");
  assert.equal(ident.productEquivalent, true);
  assert.deepEqual(ident.nonTestChanges, []);
  assert.equal(ident.releaseVerified, false);
  assert.equal(report.checks.length, checks.length);
  for (const [id, name] of checks) {
    const actual = report.checks.filter((c) => c.id === id && c.name === name);
    assert.equal(
      actual.length,
      1,
      "Missing or duplicated exact native marker " + name,
    );
    assert.equal(actual[0].result, "passed");
  }
  const details = (i) =>
    report.checks.find((c) => c.id === checks[i][0] && c.name === checks[i][1])
      .details;
  truth(details(0), ["tauri"]);
  assert.equal(details(1).branch, "main");
  truth(details(1), ["headUnchanged"]);
  truth(details(2), [
    "exactIndex",
    "headUnchanged",
    "workingFileUnchanged",
    "branchUnchanged",
  ]);
  truth(details(3), [
    "indexRestored",
    "workingFileUnchanged",
    "headUnchanged",
    "branchUnchanged",
  ]);
  const clone = details(4);
  assert.equal(clone.branch, "main");
  assert.match(clone.head, sha);
  assert.match(clone.tree, sha);
  assert.match(clone.originalHead, sha);
  assert.equal(clone.sourceHead, clone.head);
  assert.notEqual(clone.originalHead, clone.head);
  truth(clone, [
    "cancelledNoPath",
    "refusedPathUnchanged",
    "noInvalidTabOrRecent",
    "exactCloneIndex",
    "sameBranchDistinctIdentity",
    "originalCheckoutUnchanged",
    "repeatReusesTab",
    "originalTabRestored",
  ]);
  const c = details(5),
    list = details(6),
    dirty = details(7),
    clean = details(8);
  assert.equal(c.sameBranch, "e2e-global-same-branch");
  assert.match(c.olderHead, sha);
  assert.match(c.newerHead, sha);
  assert.equal(
    new Set([c.olderHead, c.newerHead, clone.head, clone.originalHead]).size,
    4,
  );
  truth(c, [
    "distinctGitDir",
    "distinctRepoIdentity",
    "exactBothTabs",
    "mainStatesUnchanged",
  ]);
  truth(list, [
    "linkedOnly",
    "exactTwoRows",
    "sameBranchAcrossBoth",
    "exactSearchAndClear",
    "noPhantomSearchMatch",
    "exactBothOpen",
    "mainStatesUnchanged",
  ]);
  assert.equal(dirty.dirty, true);
  assert.equal(clean.dirty, false);
  for (const rem of [dirty, clean])
    truth(rem, [
      "cancelPreserved",
      "exactPreview",
      "linkedPathRemoved",
      "exactGitDirRemoved",
      "bothMainStatesUnchanged",
      "bothBranchRefsPreserved",
    ]);
  const network = report.networkIsolation;
  assert.equal(network.schemaVersion, 1);
  assert.equal(network.sourceSha, report.sourceSha);
  assert.equal(network.githubRunId, report.githubRunId);
  assert.equal(network.scenario, NATIVE_GLOBAL_WORKTREES_SCENARIO);
  assert.equal(
    network.scope,
    "disposable hosted Linux loopback-only network namespace",
  );
  assert.match(
    network.fixtureRoot,
    /^\/home\/runner\/work\/_temp\/ge-native-e2e\.[a-zA-Z0-9]+$/,
  );
  assert.match(network.parentNetns, /^net:\[\d+\]$/);
  assert.match(network.privateNetns, /^net:\[\d+\]$/);
  assert.notEqual(network.parentNetns, network.privateNetns);
  assert.match(network.parentMountns, /^mnt:\[\d+\]$/);
  assert.match(network.privateMountns, /^mnt:\[\d+\]$/);
  assert.notEqual(network.parentMountns, network.privateMountns);
  assert.ok(Number.isSafeInteger(network.uid) && network.uid > 0);
  assert.ok(Number.isSafeInteger(network.gid) && network.gid > 0);
  assert.deepEqual(network.supplementaryGroups, []);
  truth(network, [
    "sysfsRemountedPrivate",
    "capabilitiesDropped",
    "noNewPrivileges",
    "credentialEnvironmentAllowlistOnly",
    "freshGhConfig",
    "freshGlabConfig",
    "loopbackOnly",
    "noNonLoopbackRoutes",
  ]);
  assert.equal(network.defaultRoute, false);
  assert.deepEqual(network.networkBefore.interfaces, ["lo"]);
  assert.deepEqual(network.networkBefore.sysfsInterfaces, ["lo"]);
  assert.equal(network.networkBefore.nonLoopbackRoutes, 0);
  assert.equal(network.networkBefore.defaultRoute, false);
  assert.deepEqual(
    [...network.networkBefore.loopbackAddresses].sort(),
    ["127.0.0.1", "::1"].sort(),
  );
  const routes = network.networkBefore.allRoutes;
  assert.equal(new Set(routes).size, routes.length);
  assert.ok(
    routes.every((r) =>
      ["127.0.0.0/8", "127.0.0.1/32", "127.255.255.255/32", "::1/128"].includes(
        r,
      ),
    ),
  );
  assert.ok(routes.includes("127.0.0.1/32") && routes.includes("::1/128"));
  assert.equal(
    network.result,
    "running",
    "Raw test-time snapshot must be independently matched to final passed isolation report",
  );
  const home = network.fixtureRoot + "/home";
  const older = home + "/FixtureGlobalLinkedOriginal",
    newer = home + "/FixtureGlobalLinkedClone";
  assert.deepEqual(list.newestFirst, [newer, older]);
  assert.deepEqual(list.oldestFirst, [older, newer]);
  assert.deepEqual(dirty.remainingPaths, [older]);
  assert.deepEqual(clean.remainingPaths, []);
  return { clone, caseDetails: c, list, dirty, clean };
}
