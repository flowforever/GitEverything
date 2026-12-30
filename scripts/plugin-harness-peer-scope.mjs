import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "d3612d2721752339cab5074655495a4942a7a33b";
export const PARENT_TREE = "80f9f5db0e85fc039f25581934c1f940582e1659";
export const MODE = "native-only";
export const SOURCE_BLOBS = Object.freeze({
  "src-tauri/src/extensions/broker/harness_process.rs": "d9796da08500831ff473c430aaf05483a46fb194",
  "src-tauri/src/extensions/broker/harness_process/peer.rs": "5882907b87e6a129980480df42c27091692e6519",
  "src-tauri/src/extensions/broker/harness_process/peer.md": "b6d3dfc917d003468dd79cc5f9563ba3e2071904",
  "src-tauri/src/extensions/mod.rs": "5ac8f7a4d271206df39dbc766edf9501f0b2281a",
  "src-tauri/src/extensions/confinement_fixture.rs": "acb602b78efc94194d08f3b41a86dadde1c20794",
  "src-tauri/src/extensions/confinement-fixture.md": "be100533bf381b6e222756e241f71f100929ac1c",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-harness-peer-scope.mjs",
  "scripts/plugin-harness-peer-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src": "59da45574f50fa3af3d697c961c0cb1716afc065",
  "src-tauri/src/extensions/confinement_probe.rs": "a71979870400b9e38b43481e0f690bf21629d1d7",
  "src-tauri/src/extensions/confinement-probe.md": "7a6bf4849350428e51cdb59678a559a479f9d037",
  "src-tauri/build.rs": "c040c17d160ded7ed14168c5280755713a14844a",
  "src-tauri/tauri.conf.json": "9b674eb6f396bbba9ad5193ef4ce1b26a79cba15",
  "src-tauri/Cargo.toml": "6a57eca0f6b29f14631c60c7a6aa1fd1ba677fa6",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "packages": "f89e5024d2c75ff0e3e116a3134fd4e4fd837a90",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "tsconfig.app.json": "d249efd0d0394340a9859202517649ced311c0b1",
  "tsconfig.test.json": "5013291c9b2824ee34cf475651b083930c9a73b7",
  ".node-version": "a45fd52cc5891570d6299fab38643103c3955474",
});
const sha = /^[a-f0-9]{40}$/;
const requireExact = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`Harness peer scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Harness peer scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Harness peer scope: source tree");
  requireExact(observed.parents, PARENT, "direct #147 parent");
  requireExact(observed.parentTree, PARENT_TREE, "#147 tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Harness peer scope: CI path is not regular tracked source: ${path}`);
  }
  for (const [path, identity] of Object.entries(UNCHANGED)) {
    requireExact(observed.unchanged[path], identity, `untouched frontend/dependency identity: ${path}`);
  }
  return {
    schemaVersion: 1,
    scope: MODE,
    sourceSha: observed.head,
    sourceTree: observed.tree,
    priorNativeSource: PARENT,
    priorNativeTree: PARENT_TREE,
    priorNativeRunNumber: 147,
    priorFrontendSource: "f505cf16661a01d7daa9cf9941c5cce7294b2f72",
    priorFrontendTree: "b82842290a4f7fea9919cbfe7a60c50364a6400b",
    priorFrontendRunNumber: 146,
    changedPaths: expectedPaths,
    sourceBlobs: SOURCE_BLOBS,
    unchangedFrontendAndDependencyObjects: UNCHANGED,
    nativeCompileRequested: true,
    frontendRepeatRequested: false,
    productionBuildRequested: false,
    frontendEvidenceReusedAsCurrent: false,
    sandboxEnforcementVerified: false,
    externalExecutionAuthorized: false,
    realProviderConnectionAuthorized: false,
    peerFixtureOnly: true,
    linuxSyntheticConfinementReceiptRequired: true,
  };
}

export const CONFINEMENT_FIXTURE_TEST = "extensions::confinement_fixture::trusted_synthetic_child_only_confines_fixture_and_reaps";
export const CONFINEMENT_FIXTURE_RECEIPT = "GE_CONFINEMENT_FIXTURE_APPLIED landlock_tsync=true seccomp_tsync=true allowed_read_write=true outside_read_write_denied=true socket_tcp_udp_unix_pair_denied=true exec_unshare_denied=true inherited_fds_scrubbed=true enforcement=synthetic-only; all_threads_nnp_seccomp_no_children=true; exact_child_killed_reaped=true; production_sandbox=false";
export function validateConfinementFixtureReceipt(log) {
  const lines = log.split(/\r?\n/);
  const exact = lines.filter(line => line === CONFINEMENT_FIXTURE_RECEIPT ||
    line === `test ${CONFINEMENT_FIXTURE_TEST} ... ${CONFINEMENT_FIXTURE_RECEIPT}`);
  const summary = lines.filter(line => line.startsWith("test result:"));
  if (exact.length !== 1 || lines.filter(line => line.includes("GE_CONFINEMENT_FIXTURE_APPLIED")).length !== 1 ||
    lines.some(line => /GE_CONFINEMENT_FIXTURE_(?:UNAVAILABLE|FAILED)/.test(line)) ||
    summary.length !== 1 || !/^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; [0-9]+ filtered out; finished in [0-9.]+s$/.test(summary[0])) {
    throw new Error("Synthetic confinement fixture: missing or invalid exact TSYNC proof");
  }
  return "synthetic-only";
}
export function readScope(env = process.env, cwd = process.cwd()) {
  validateInvocation(env);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const paths = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", PARENT, "HEAD"], { cwd, encoding: "utf8" }).split("\0").filter(Boolean);
  // Check whitespace/errors too, independently of the expected path list.
  git("diff", "--check", PARENT, "HEAD");
  return validateScope({
    head: git("rev-parse", "HEAD"),
    tree: git("rev-parse", "HEAD^{tree}"),
    parents: git("show", "-s", "--format=%P", "HEAD"),
    parentTree: git("rev-parse", `${PARENT}^{tree}`),
    dirty: git("status", "--porcelain", "--untracked-files=no"),
    paths,
    entries: Object.fromEntries([...Object.keys(SOURCE_BLOBS), ...CI_PATHS].map(path => [path, git("ls-tree", "HEAD", "--", path)])),
    unchanged: Object.fromEntries(Object.keys(UNCHANGED).map(path => [path, git("rev-parse", `HEAD:${path}`)])),
  }, env);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(readScope(), null, 2));
}
