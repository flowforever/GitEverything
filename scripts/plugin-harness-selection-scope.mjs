import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "1b013d9ed31cdb935edb526781a714eb0ccabe64";
export const PARENT_TREE = "143a9253e9b5836358279d84ac066784f6580727";
export const MODE = "native-only";
export const SOURCE_BLOBS = Object.freeze({
  "src-tauri/src/extensions/broker/mod.rs": "f6784cee9bf70a57f6700d4d9f340834350e4ecc",
  "src-tauri/src/extensions/broker/harness-selection.md": "21714553274229c0b6f83623b6fd79c8d9d710d7",
  "src-tauri/src/extensions/broker/harness_selection.rs": "7fdd7e48d1166a3a24c356598693d704692ad2c0",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-harness-selection-scope.mjs",
  "scripts/plugin-harness-selection-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src": "8912dbdc6c207ec2f6ed6c75eefdb58335f644af",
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
  if (actual !== expected) throw new Error(`Harness selection scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Harness selection scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Harness selection scope: source tree");
  requireExact(observed.parents, PARENT, "direct #139 parent");
  requireExact(observed.parentTree, PARENT_TREE, "#139 tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Harness selection scope: CI path is not regular tracked source: ${path}`);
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
    priorFrontendRunNumber: 139,
    changedPaths: expectedPaths,
    sourceBlobs: SOURCE_BLOBS,
    unchangedFrontendAndDependencyObjects: UNCHANGED,
    nativeCompileRequested: true,
    frontendRepeatRequested: false,
    productionBuildRequested: false,
    frontendEvidenceReusedAsCurrent: false,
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
