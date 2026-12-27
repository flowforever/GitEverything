import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "993f66bfb2917a6759f9df9913ff525144905f51";
export const PARENT_TREE = "9051400dcb317f46fd11d5fd1a36ca7744bda2db";
export const MODE = "frontend-only";
export const SOURCE_BLOBS = Object.freeze({
  "packages/plugin-sdk/README.md": "e35dc3197834ef64c62543d8ee83baf2c90bee86",
  "packages/plugin-sdk/harness-reference-cross-language.test.mjs": "f48000b6cad2539092594f6de955a82a8fe8fbaf",
  "packages/plugin-sdk/harness-reference-python.test.py": "ed1a13300e63de9dc8bcea56257b22578a2944dd",
  "packages/plugin-sdk/harness-reference.d.mts": "c3f64ec2fe9f7b0ec05ed9c4049b05ce372471a1",
  "packages/plugin-sdk/harness-reference.example.mjs": "2674694aa50c867a19a12586a7a8cbb80e35574a",
  "packages/plugin-sdk/harness-reference.fixture.json": "5d2644099fb3969f8d8933083ae66953fa653e64",
  "packages/plugin-sdk/harness-reference.mjs": "516352c3175d6e2c8d5f90e4a310c36a05b053e0",
  "packages/plugin-sdk/harness-reference.py": "2622004b986d89ef2a3e823c4ae6370da9bae030",
  "packages/plugin-sdk/harness-reference.test.mjs": "5e4a96b497e07654bf01e3280e70172f853e1878",
  "packages/plugin-sdk/harness-reference.typecheck.mts": "36663d7025fb905850416cc702c6906157aa0420",
  "packages/plugin-sdk/package.json": "a9e0e06452695ff51281cc4e6c2a174e00f8abac",
  "src/test/harness-reference-python-sdk.test.ts": "7835360bb4d6cd387d91eef92fbf4d89c426f6c5",
  "src/test/harness-reference-sdk.test.ts": "eb341865296526eb243f4fa50cc283ea59b274d9",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-harness-sdk-scope.mjs",
  "scripts/plugin-harness-sdk-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src-tauri": "08286ab6164ea012b0ab4d435a4da66a677166c0",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "packages/plugin-api": "75845186b032a0187a2c2fc33272ab052ccfb23a",
  "packages/plugin-cli": "3de390d3ede8094db27c5c92a4443c4abe0c9b82",
  "src/features": "ac50eaecaaaee69a25f8e67999be9c7a3ee6e62a",
  "src/lib": "fb230b1d8e3bdf903d2170b08cc446282e78ed4b",
  "src/components": "071d25727d4c6ca384348d15b28f8758f01585ab",
  "src/App.tsx": "da0251ad1bf43ceaea57538b931ce8d551db1f25",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "tsconfig.app.json": "d249efd0d0394340a9859202517649ced311c0b1",
  "tsconfig.test.json": "5013291c9b2824ee34cf475651b083930c9a73b7",
  ".node-version": "a45fd52cc5891570d6299fab38643103c3955474",
  "scripts/plugin-harness-peer-scope.mjs": "0445ff2619ee22165a58e206df0398965d5ce147",
  "scripts/plugin-harness-peer-scope.test.mjs": "c93c32232e297cb57e09f1be1b6f0abea58459e2",
  "scripts/plugin-confinement-scope.mjs": "17f9f27317a527ff6386b4ade6792ea5389a0ec2",
  "scripts/plugin-confinement-scope.test.mjs": "833c1fc29c9c59719fe3e4cdb018f0d7fc4a11de",
});
const sha = /^[a-f0-9]{40}$/;
const requireExact = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`Harness SDK scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Harness SDK scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Harness SDK scope: source tree");
  requireExact(observed.parents, PARENT, "direct peer native parent");
  requireExact(observed.parentTree, PARENT_TREE, "peer native parent tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries({ ...SOURCE_BLOBS })) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Harness SDK scope: CI path is not regular tracked source: ${path}`);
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
    priorFrontendSource: "f505cf16661a01d7daa9cf9941c5cce7294b2f72",
    priorFrontendTree: "b82842290a4f7fea9919cbfe7a60c50364a6400b",
    priorFrontendRunNumber: 146,
    historicalNativeSource: "d3612d2721752339cab5074655495a4942a7a33b",
    historicalNativeTree: "80f9f5db0e85fc039f25581934c1f940582e1659",
    historicalNativeRunNumber: 147,
    nativeParentEvidenceAdmitted: false,
    sdkOnly: true,
    externalProviderExecutionRequested: false,
    hostedPythonRequired: true,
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
