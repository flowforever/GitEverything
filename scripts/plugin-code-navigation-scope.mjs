import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "f5ac9762dda2faaa8174badac85af69bc1ea5cc4";
export const PARENT_TREE = "9ef0cbb1e49d3c053a216dd27dcc9e5c07b9be76";
export const MODE = "frontend-only";
export const SOURCE_BLOBS = Object.freeze({
  "src/features/pulls/definition/ReviewDefinitionNavigation.tsx": "6304bb37cac007870cd9785e52e3c6c35003c536",
  "src/features/pulls/definition/host-code-navigation-provider.md": "a911574a937a1dd8299335dbc061dd8581bd5db2",
  "src/features/pulls/definition/host-code-navigation-provider.ts": "0556a4ee6d037983a9f87bf9c02951080167c17f",
  "src/features/pulls/definition/review-definition-worker.ts": "acf26e2a14b275182f9c626ae18f74e20455cb4c",
  "src/features/pulls/definition/use-review-definition.ts": "98a73dde75547b0528e4e073b75114d0c5cd3340",
  "src/lib/extensions/code-navigation-contract.ts": "6fe5223f9ce14c538f2c648f79443cd5bc643bd5",
  "src/test/code-navigation-contract.test.ts": "750b6967f907ee691b9331a633d5e88ad1e6942b",
  "src/test/review-definition-navigation.test.tsx": "e2fc7973797168cc7c38c5eabb0e5217db3e247e",
  "src/features/diff/DiffSurface.tsx": "c697eaf354d8f2e3548c2dbc7cfe6725a84c6f35",
  "src/features/diff/DiffViewer.tsx": "5db060f4cfacae2cc5e472c96b40a68631405d62",
  "src/features/diff/MarkdownPreview.tsx": "5e3720066d573619b813fb4e05cf137731e82011",
  "src/features/diff/view-preferences.ts": "a07ed6d6b59cb3bd329b19ebf33f93ffbc15fd48",
  "src/lib/extensions/markdown-diff-adapter.md": "832f33666c5feb19ce9c3389faa7bce33bc0aefb",
  "src/lib/extensions/markdown-diff-adapter.ts": "1f31b5bd1817c12d4659557039914e75e712cc5e",
  "src/test/markdown-diff-adapter.test.tsx": "363d6e91562bdade588a5b2c214e416934a5e801",
});
// Existing cold-render import locator fixture, separately reproduced and
// corrected on the exact parent; no product change.
export const FIXTURE_BLOB = Object.freeze({
  "src/test/pr-import-navigation.test.tsx": "0fc25cf046387490f61f68dc4cc0c33c08d0554a",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-code-navigation-scope.mjs",
  "scripts/plugin-code-navigation-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src-tauri": "626d6b32b38c28f91e6dfa43eb71c8b551ace4cb",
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
  if (actual !== expected) throw new Error(`Code Navigation and Markdown scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Code Navigation and Markdown scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Code Navigation and Markdown scope: source tree");
  requireExact(observed.parents, PARENT, "direct #141 parent");
  requireExact(observed.parentTree, PARENT_TREE, "#141 tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...Object.keys(FIXTURE_BLOB), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries({ ...SOURCE_BLOBS, ...FIXTURE_BLOB })) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Code Navigation and Markdown scope: CI path is not regular tracked source: ${path}`);
  }
  for (const [path, identity] of Object.entries(UNCHANGED)) {
    requireExact(observed.unchanged[path], identity, `untouched native/dependency identity: ${path}`);
  }
  return {
    schemaVersion: 1,
    scope: MODE,
    sourceSha: observed.head,
    sourceTree: observed.tree,
    priorNativeSource: PARENT,
    priorNativeTree: PARENT_TREE,
    priorNativeRunNumber: 141,
    changedPaths: expectedPaths,
    sourceBlobs: SOURCE_BLOBS,
    fixtureBlobs: FIXTURE_BLOB,
    unchangedNativeAndDependencyObjects: UNCHANGED,
    nativeCompileRequested: false,
    productionBuildRequested: false,
    nativeEvidenceReusedAsCurrent: false,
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
    entries: Object.fromEntries([...Object.keys(SOURCE_BLOBS), ...Object.keys(FIXTURE_BLOB), ...CI_PATHS].map(path => [path, git("ls-tree", "HEAD", "--", path)])),
    unchanged: Object.fromEntries(Object.keys(UNCHANGED).map(path => [path, git("rev-parse", `HEAD:${path}`)])),
  }, env);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(readScope(), null, 2));
}
