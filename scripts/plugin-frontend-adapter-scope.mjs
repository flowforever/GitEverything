import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "03947a1dd2f080628d17146fd666ad1d7d54f0c1";
export const PARENT_TREE = "8fc24600374cbd4dcb56d47ccd4b47d4b74ef591";
export const MODE = "frontend-only";
export const SOURCE_BLOBS = Object.freeze({
  "src/features/mywork/useBrowserMrHandoff.ts": "2318fdb603fb4611e99a9890bea47ce1cd800ad7",
  "src/features/scripts/RunTaskPicker.tsx": "62d8039d42f973dc0786ce0767b7674a41acbd75",
  "src/features/scripts/TasksPanel.tsx": "aa558b205fe0b2dc6acadf5d71a6930a6e858f06",
  "src/features/settings/BrowserIntegrationSection.tsx": "2d0bf14af64d3251fdc571d3cdb14b5b25df171f",
  "src/lib/extensions/browser-integration-adapter.md": "41b99d7797922f3d4ac76644103b5b08c51f74e4",
  "src/lib/extensions/browser-integration-adapter.ts": "aa4ddeee84fff24bb6311015652baaaa88ee1b1a",
  "src/lib/extensions/repo-task-adapter.md": "d45ac99ac47c573acb7b43aef2f66d3dbbb7bd22",
  "src/lib/extensions/repo-task-adapter.ts": "dc0436a9e0a13d219e88303d4bd093d366cbc404",
  "src/test/browser-integration-adapter.test.ts": "dad4b4cd3642a57dd3265474127905c10613f959",
  "src/test/browser-mr-handoff.test.tsx": "77bbc5ed8da01ec4e5c662d677b3c679e64ba65a",
  "src/test/pr-review-panel-post.test.tsx": "6920afa297c5f6a2be794e85a7fba4a726a1f833",
  "src/test/repo-task-adapter.test.tsx": "32af98fce2a8394c0d0a89fb49e7ae2f462986ca",
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-frontend-adapter-scope.mjs",
  "scripts/plugin-frontend-adapter-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src-tauri": "f701a9ced85fa981c34dbd69a12f9052d041a140",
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
  if (actual !== expected) throw new Error(`Frontend adapter scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Frontend adapter scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Frontend adapter scope: source tree");
  requireExact(observed.parents, PARENT, "direct #132 parent");
  requireExact(observed.parentTree, PARENT_TREE, "#132 tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Frontend adapter scope: CI path is not regular tracked source: ${path}`);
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
    priorNativeRunNumber: 132,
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
