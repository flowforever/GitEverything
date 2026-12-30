import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "15255f08c6c2d2aada6cf268abf5e49e770ba26c";
export const PARENT_TREE = "d253b6f087ff0ee0ca92080d2a691e22ded714e4";
export const MODE = "worker-activation-native-only";
export const SOURCE_BLOBS = Object.freeze({
  "src-tauri/src/extensions/broker/mod.rs": "f7dbc942f0a1d324484f56dfec0b3c237b19986b",
  "src-tauri/src/extensions/broker/worker_activation.rs": "c3b6c835095b40185ee3b7346a237db39e231c93",
  "src-tauri/src/extensions/broker/worker-activation.md": "196a55c0298eb0b0933446efa47adb2d9fcba3e7",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-worker-activation-scope.mjs",
  "scripts/plugin-worker-activation-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src": "49b155eaa3095d7cd4fe444eeeb9511ce9cdcf43",
  "src-tauri/build.rs": "c040c17d160ded7ed14168c5280755713a14844a",
  "src-tauri/tauri.conf.json": "9b674eb6f396bbba9ad5193ef4ce1b26a79cba15",
  "src-tauri/Cargo.toml": "6a57eca0f6b29f14631c60c7a6aa1fd1ba677fa6",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/src/extensions/registry.rs": "1d7aff274cac29713ab2a1200318199e25e840ba",
  "src-tauri/src/extensions/worker_readiness.rs": "3c44bf01ce6535e452ef34d6966da8a7dc076330",
  "src-tauri/src/extensions/broker/worker_provenance.rs": "fcefed2d6c951e3016d0138e573a36bece274ee9",
  "src-tauri/src/extensions/broker/component_snapshot.rs": "94a9edcbfce2a011618648e1b4ef6b145f49ead8",
  "src-tauri/src/extensions/confinement_probe.rs": "a71979870400b9e38b43481e0f690bf21629d1d7",
  "src-tauri/src/extensions/confinement_fixture.rs": "660e1e2d3d66cbd9b521d908ca6b4bf70d04863a",
  "src-tauri/src/extensions/broker/harness_process": "8cbaf3a367c3d9052da1eada8ceb178316e44944",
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
  if (actual !== expected) throw new Error(`Worker activation scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Worker activation scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Worker activation scope: source tree");
  requireExact(observed.parents, PARENT, "direct Agent Lifecycle parent");
  requireExact(observed.parentTree, PARENT_TREE, "Agent Lifecycle parent tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Worker activation scope: CI path is not regular tracked source: ${path}`);
  }
  for (const [path, identity] of Object.entries(UNCHANGED)) {
    requireExact(observed.unchanged[path], identity, `untouched frontend/dependency identity: ${path}`);
  }
  return {
    schemaVersion: 1,
    scope: MODE,
    sourceSha: observed.head,
    sourceTree: observed.tree,
    priorFrontendSource: PARENT,
    priorFrontendTree: PARENT_TREE,
    priorFrontendEvidenceReused: false,
    changedPaths: expectedPaths,
    sourceBlobs: SOURCE_BLOBS,
    unchangedFrontendAndDependencyObjects: UNCHANGED,
    nativeCompileRequested: true,
    focusedNativeTestsPerPlatform: 7,
    fullNativeRosterRepeated: false,
    previousNativeProofReusedAsCurrent: false,
    frontendRepeatRequested: false,
    productionBuildRequested: false,
    frontendEvidenceReusedAsCurrent: false,
    sandboxEnforcementVerified: false,
    externalExecutionAuthorized: false,
  };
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
