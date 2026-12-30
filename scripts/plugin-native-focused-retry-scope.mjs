import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "6fb5608e6b572bd4fbd36aa645bd59baed8dbc25";
export const PARENT_TREE = "95f71c19e80da9255df5e33547b9098dd42a3ca0";
export const MODE = "focused-native-retry";
export const SOURCE_BLOBS = Object.freeze({
  "src-tauri/src/extensions/broker/harness_process/peer.rs": "84ef2eb90c07362cc6f14c472032b009f4bb0d56",
  "src-tauri/src/extensions/confinement_fixture.rs": "660e1e2d3d66cbd9b521d908ca6b4bf70d04863a",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-native-focused-retry-scope.mjs",
  "scripts/plugin-native-focused-retry-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src": "754727521ea6f1f532c41446e99672804793d404",
  "src-tauri/src/extensions/mod.rs": "5ac8f7a4d271206df39dbc766edf9501f0b2281a",
  "scripts/plugin-harness-peer-scope.mjs": "0445ff2619ee22165a58e206df0398965d5ce147",
  "scripts/plugin-harness-sdk-scope.mjs": "dffd07ff90a15918c79ef3d4a4a90fd6e7e1ace6",
  "src-tauri/src/extensions/confinement_probe.rs": "a71979870400b9e38b43481e0f690bf21629d1d7",
  "src-tauri/src/extensions/confinement-probe.md": "7a6bf4849350428e51cdb59678a559a479f9d037",
  "src-tauri/build.rs": "c040c17d160ded7ed14168c5280755713a14844a",
  "src-tauri/tauri.conf.json": "9b674eb6f396bbba9ad5193ef4ce1b26a79cba15",
  "src-tauri/Cargo.toml": "6a57eca0f6b29f14631c60c7a6aa1fd1ba677fa6",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "packages": "9b16979ad719f4b218abd0aa2ffa614bb334ce54",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "tsconfig.app.json": "d249efd0d0394340a9859202517649ced311c0b1",
  "tsconfig.test.json": "5013291c9b2824ee34cf475651b083930c9a73b7",
  ".node-version": "a45fd52cc5891570d6299fab38643103c3955474",
});
const sha = /^[a-f0-9]{40}$/;
const requireExact = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`Focused native retry scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Focused native retry scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Focused native retry scope: source tree");
  requireExact(observed.parents, PARENT, "direct #SDK parent");
  requireExact(observed.parentTree, PARENT_TREE, "#SDK tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Focused native retry scope: CI path is not regular tracked source: ${path}`);
  }
  for (const [path, identity] of Object.entries(UNCHANGED)) {
    requireExact(observed.unchanged[path], identity, `untouched frontend/dependency identity: ${path}`);
  }
  return {
    schemaVersion: 1,
    scope: MODE,
    sourceSha: observed.head,
    sourceTree: observed.tree,
    priorNativeSource: "993f66bfb2917a6759f9df9913ff525144905f51",
    priorNativeTree: "9051400dcb317f46fd11d5fd1a36ca7744bda2db",
    priorNativeRunNumber: 150,
    priorFrontendSource: PARENT,
    priorFrontendTree: PARENT_TREE,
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
    windowsAndMacFocusedTests: PEER_FOCUS,
    linuxFocusedTest: LINUX_FOCUS,
    fullNativeRosterRepeated: false,
  };
}

export const PEER_FOCUS = Object.freeze([
  "extensions::broker::harness_process::peer::tests::private_peer_exact_profile_authentication_cancel_terminal_and_close",
  "extensions::broker::harness_process::peer::tests::private_peer_authenticated_foreign_session_and_timeout_never_terminal",
  "extensions::broker::harness_process::peer::tests::private_peer_wrong_secret_version_profile_capabilities_and_scope_deny",
]);
export const LINUX_FOCUS = "extensions::confinement_fixture::trusted_synthetic_child_only_confines_fixture_and_reaps";
export function validatePeerFocusedLog(name, log) {
  if (!PEER_FOCUS.includes(name)) throw new Error("Unknown focused native test");
  const lines = log.split(/\r?\n/);
  const names = lines.filter(line => line.startsWith("test extensions::"));
  const summary = lines.filter(line => line.startsWith("test result:"));
  if (names.length !== 1 || !names[0].startsWith(`test ${name} ...`) ||
      lines.filter(line => line === "running 1 test").length !== 1 ||
      summary.length !== 1 || !/^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; [0-9]+ filtered out; finished in [0-9.]+s$/.test(summary[0])) {
    throw new Error("Missing exact focused native proof");
  }
  return name;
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
