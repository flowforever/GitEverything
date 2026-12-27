// Reviewed whole-layer policy, only GE-WT-001/native/linux. Does not admit
// any cell without independent successful exact-source GitHub archive audit.
// The raw archive's form/index/tree/identity and network isolation files are
// verified by the paired Python policy, never reconstructed from markers.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const NATIVE_CROSS_REPO_CASE = "GE-WT-001";
export const NATIVE_CROSS_REPO_SCENARIO = "cross-repo-create";
export const NATIVE_CROSS_REPO_PRODUCER_SHA256 =
  "b36e73b5d77bff381a20c0d2a473ffff5a384932dc04a5533e92781930adb6dd";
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
    "actual GUI Create same-name branch in two independent repositories; exact HEAD/index, global list and both opened checkout identities",
  ],
]);
export function nativeCrossRepoCreatePolicy(env) {
  return env?.caseId === NATIVE_CROSS_REPO_CASE &&
    env.level === "native" &&
    env.platform === "linux"
    ? NATIVE_CROSS_REPO_SCENARIO
    : null;
}
export function verifyNativeCrossRepoCreateProducer(bytes) {
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    NATIVE_CROSS_REPO_PRODUCER_SHA256,
    "Changed native producer needs fresh policy review",
  );
}
const truth = (details, keys) => {
  for (const k of keys) assert.equal(details[k], true, k);
};
export function verifyNativeCrossRepoCreateReport(report, platform, caseId) {
  assert.equal(caseId, NATIVE_CROSS_REPO_CASE);
  assert.equal(platform, "linux");
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "native");
  assert.equal(report.scenario, NATIVE_CROSS_REPO_SCENARIO);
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
  const c = details(5);
  assert.equal(c.sameBranch, "e2e-cross-repo-same-name");
  truth(c, [
    "separateGitDirs",
    "distinctRepoHeads",
    "exactBothCreated",
    "exactBothTabs",
    "globalLinkedOnly",
    "mainStatesUnchanged",
  ]);
  const network = report.networkIsolation;
  assert.equal(network.schemaVersion, 1);
  assert.equal(network.sourceSha, report.sourceSha);
  assert.equal(network.githubRunId, report.githubRunId);
  assert.equal(network.scenario, NATIVE_CROSS_REPO_SCENARIO);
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
  return { clone, caseDetails: c };
}
