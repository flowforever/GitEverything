import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "680384e07e5965d378ae774a5cb7a7b8f8ff37cb";
export const PARENT_TREE = "712ab05c354a24f52b744027c65fe9d923e94388";
export const MODE = "frontend-only";
export const SOURCE_BLOBS = Object.freeze({
  "src/features/automations/AutomationsSection.tsx": "8883da3a1224d3b30b2d99708d173dab8a9b672c",
  "src/features/automations/LifecycleEditor.tsx": "c3d3d6f3bd44b5389ebd4a5e597518aafcab35d0",
  "src/features/automations/RepoAutomationsDialog.tsx": "25547e8d0bfcf6a3c2ce3e7f069f5892627e163e",
  "src/lib/automations/types.ts": "c16d1753418f8fc478449afe20868a44fb1d571e",
  "src/lib/extensions/automation-rules-adapter.md": "8db8370912ed24d3acd68b4800743df6bd5ce10d",
  "src/lib/extensions/automation-rules-adapter.ts": "a415947dd31deaa19113c7c8b4440aeb1951127d",
  "src/test/automation-rules-adapter.test.tsx": "9549be0205ae11c63c3bf99f739d1880152586b3",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-automation-rules-scope.mjs",
  "scripts/plugin-automation-rules-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src/lib/automations/runner.ts": "c18b3253044896ffbff90c6f8ccfcc57489d4f89",
  "scripts/plugin-media-agent-scope.test.mjs": "bb85fe69351df210a2b75d980ec497abf29c0aff",
  "scripts/plugin-media-agent-scope.mjs": "8b3000b1aa5ad5c6fa22f2d1c38eb9815eba57b8",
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
  "src/lib/extensions/agent-harness-native-route.ts": "941f14ec5b42a134ba76a17d590b300b8dab10f6",
  "src/lib/extensions/agent-harness-contract.ts": "319b19443de51bb61fa3796faf360276f7d76b6e",
  "src/lib/extensions/markdown-diff-adapter.ts": "1f31b5bd1817c12d4659557039914e75e712cc5e",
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
  "scripts/plugin-manager-findings-scope.mjs": "13e73ba91f9cf523cf84933b495e111cd613fd86",
  "scripts/plugin-manager-findings-scope.test.mjs": "18e5ada84a626070fd975cd9e225ad5aad7a8db2",
  "scripts/plugin-native-focused-retry-scope.mjs": "fd20bb334d4147f81c94f7d84e0638a3ae6d1d56",
  "scripts/plugin-native-focused-retry-scope.test.mjs": "de3aa6409af4a5013fb79e87101929078ad838ec",
});
const sha = /^[a-f0-9]{40}$/;
const requireExact = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`Automation Rules scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Automation Rules scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Automation Rules scope: source tree");
  requireExact(observed.parents, PARENT, "direct #157 parent");
  requireExact(observed.parentTree, PARENT_TREE, "#157 parent tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries({ ...SOURCE_BLOBS })) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Automation Rules scope: CI path is not regular tracked source: ${path}`);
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
    priorFrontendSource: "680384e07e5965d378ae774a5cb7a7b8f8ff37cb",
    priorFrontendTree: "712ab05c354a24f52b744027c65fe9d923e94388",
    priorFrontendRunNumber: 157,
    historicalNativeSource: "b906df22b01edb5f4ce51c98d13265b58dfd760f",
    historicalNativeTree: "d9c3438f6d4047613517c12d7154c2577622fd70",
    historicalNativeRunNumber: 152,
    nativeParentEvidenceAdmitted: false,
    automationRulesOnly: true,
    externalAutomationExecutionRequested: false,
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
