import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "b906df22b01edb5f4ce51c98d13265b58dfd760f";
export const PARENT_TREE = "d9c3438f6d4047613517c12d7154c2577622fd70";
export const MODE = "frontend-only";
export const SOURCE_BLOBS = Object.freeze({
  "src/features/extensions/ExtensionsSection.tsx": "d408f8c3f7559128fda8dd160714b73796c98b26",
  "src/features/extensions/install-preview.ts": "fc26acd4fd60f1ec3216bc5bec8377f66c0bb7b4",
  "src/features/security-findings/FindingDetailView.tsx": "833152166398620061ffd01ea1a50f4b31ca643d",
  "src/features/security-findings/FindingsPanel.tsx": "cf9d030166c51c8ff2855bf506ecc83d64f5759f",
  "src/lib/extensions/security-findings-adapter.md": "7f265b99406d191547f6e06e61ffbac727d5d8d6",
  "src/lib/extensions/security-findings-adapter.ts": "c77a157aa9973bb7e0ed16e12612f74333564d4d",
  "src/lib/i18n/zh-CN.ts": "56bcf4725d3a33caebb21626a08cf27e515a5e15",
  "src/test/extensions-settings.test.tsx": "6abe58391bae67f9eb032ffeb2365fac3b21bc3f",
  "src/test/security-findings-adapter.test.tsx": "3aa6bf18ed31a5ff69bf4444d8d9e519c3f5613b",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-manager-findings-scope.mjs",
  "scripts/plugin-manager-findings-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src-tauri": "6e0a207e719538c2c35af138bc75d87cb0be6fa2",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "packages": "9b16979ad719f4b218abd0aa2ffa614bb334ce54",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "tsconfig.app.json": "d249efd0d0394340a9859202517649ced311c0b1",
  "tsconfig.test.json": "5013291c9b2824ee34cf475651b083930c9a73b7",
  ".node-version": "a45fd52cc5891570d6299fab38643103c3955474",
  "src/features/extensions/api.ts": "0e96ed2b13fad11b3ff04ba4f61085b87ea3378a",
  "src/features/extensions/registry.ts": "8c0280764fef70972809df84f389ebab51c9a812",
  "scripts/plugin-code-navigation-scope.mjs": "fa5a3b9c49e6eb17ba8de86d45ba26b45d4009f6",
  "scripts/plugin-code-navigation-scope.test.mjs": "cf86c82c26b31b0fb82f3d700d43446b461967f8",
  "scripts/plugin-confinement-scope.mjs": "17f9f27317a527ff6386b4ade6792ea5389a0ec2",
  "scripts/plugin-confinement-scope.test.mjs": "833c1fc29c9c59719fe3e4cdb018f0d7fc4a11de",
  "scripts/plugin-frontend-adapter-scope.mjs": "a7dc4911ccbd45b8f20c9dbc145c5e7c2c519dfc",
  "scripts/plugin-frontend-adapter-scope.test.mjs": "56470362940270f793e0994034eef84d23ff9d70",
  "scripts/plugin-harness-peer-scope.mjs": "0445ff2619ee22165a58e206df0398965d5ce147",
  "scripts/plugin-harness-peer-scope.test.mjs": "c93c32232e297cb57e09f1be1b6f0abea58459e2",
  "scripts/plugin-harness-sdk-scope.mjs": "dffd07ff90a15918c79ef3d4a4a90fd6e7e1ace6",
  "scripts/plugin-harness-sdk-scope.test.mjs": "22218defad38bbafe77e3f85227c5e7bfe5cdb74",
  "scripts/plugin-harness-selection-scope.mjs": "5a63110b540c40c1bea267333bb25a11f21f7fe4",
  "scripts/plugin-harness-selection-scope.test.mjs": "4d4e4d01196be0983672668cd7237bed9f95be24",
  "scripts/plugin-native-focused-retry-scope.mjs": "fd20bb334d4147f81c94f7d84e0638a3ae6d1d56",
  "scripts/plugin-native-focused-retry-scope.test.mjs": "de3aa6409af4a5013fb79e87101929078ad838ec",
});
const sha = /^[a-f0-9]{40}$/;
const requireExact = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`Plugin Manager and Findings scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Plugin Manager and Findings scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Plugin Manager and Findings scope: source tree");
  requireExact(observed.parents, PARENT, "direct #152 native parent");
  requireExact(observed.parentTree, PARENT_TREE, "#152 native parent tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries({ ...SOURCE_BLOBS })) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Plugin Manager and Findings scope: CI path is not regular tracked source: ${path}`);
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
    priorFrontendSource: "6fb5608e6b572bd4fbd36aa645bd59baed8dbc25",
    priorFrontendTree: "95f71c19e80da9255df5e33547b9098dd42a3ca0",
    priorFrontendRunNumber: 151,
    historicalNativeSource: "d3612d2721752339cab5074655495a4942a7a33b",
    historicalNativeTree: "80f9f5db0e85fc039f25581934c1f940582e1659",
    historicalNativeRunNumber: 147,
    nativeParentEvidenceAdmitted: false,
    pluginManagerAndFindingsOnly: true,
    externalProviderExecutionRequested: false,
    changedPaths: expectedPaths,
    sourceBlobs: SOURCE_BLOBS,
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
    entries: Object.fromEntries([...Object.keys(SOURCE_BLOBS), ...CI_PATHS].map(path => [path, git("ls-tree", "HEAD", "--", path)])),
    unchanged: Object.fromEntries(Object.keys(UNCHANGED).map(path => [path, git("rev-parse", `HEAD:${path}`)])),
  }, env);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(readScope(), null, 2));
}
