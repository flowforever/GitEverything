import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "ac18fe893bdc7a58326cf01d718c68591ac76e98";
export const PARENT_TREE = "585ca6ce4d8b061b0a465242a2f7106ff19e26e3";
export const MODE = "curated-signed-profile-native-only";
export const SOURCE_BLOBS = Object.freeze({
  "src-tauri/src/extensions/broker/harness-selection.md": "a6b5c3e8279e3a4aa99a7cf61377f792bee62535",
  "src-tauri/src/extensions/broker/harness_selection.rs": "932238a5036167a9cfb63551ce8eea570b61078c",
  "src-tauri/src/extensions/broker/harness_selection/signed-profile-test-vectors.json": "a4ce67e4bbca2962f3581ff3503de3fe825f72ef",
  "src-tauri/src/extensions/broker/harness_selection/signed_profile.rs": "ab580963275a39bdeca20a153b5cd80905e62154"
});
export const CI_PATHS = Object.freeze([".github/workflows/e2e-regression.yml","scripts/plugin-curated-profile-scope.mjs","scripts/plugin-curated-profile-scope.test.mjs"]);
export const UNCHANGED = Object.freeze({
  ".node-version": "a45fd52cc5891570d6299fab38643103c3955474",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "packages": "9b16979ad719f4b218abd0aa2ffa614bb334ce54",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "scripts/plugin-agent-turn-lifecycle-scope.mjs": "c4944c1f25fdb7831832939cd4857cb30c9b7156",
  "scripts/plugin-agent-turn-lifecycle-scope.test.mjs": "435af3771ed3ba440c93818b3935ec13225301e1",
  "scripts/plugin-automation-rules-scope.mjs": "18621799f98cfd9676344b34443260f01ea19353",
  "scripts/plugin-automation-rules-scope.test.mjs": "d91e9d1e61830b089fe57a6f0863c853562d2fc4",
  "scripts/plugin-code-navigation-scope.mjs": "fa5a3b9c49e6eb17ba8de86d45ba26b45d4009f6",
  "scripts/plugin-code-navigation-scope.test.mjs": "cf86c82c26b31b0fb82f3d700d43446b461967f8",
  "scripts/plugin-confinement-scope.mjs": "17f9f27317a527ff6386b4ade6792ea5389a0ec2",
  "scripts/plugin-confinement-scope.test.mjs": "833c1fc29c9c59719fe3e4cdb018f0d7fc4a11de",
  "scripts/plugin-curated-opencode-scope.mjs": "8c9f5690044dc4f4b312da91e8676e67883ad1d3",
  "scripts/plugin-curated-opencode-scope.test.mjs": "80811e7529e6c87715d8f6c2bbcade49ade538ed",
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
  "scripts/plugin-media-agent-scope.mjs": "8b3000b1aa5ad5c6fa22f2d1c38eb9815eba57b8",
  "scripts/plugin-media-agent-scope.test.mjs": "bb85fe69351df210a2b75d980ec497abf29c0aff",
  "scripts/plugin-native-focused-retry-scope.mjs": "fd20bb334d4147f81c94f7d84e0638a3ae6d1d56",
  "scripts/plugin-native-focused-retry-scope.test.mjs": "de3aa6409af4a5013fb79e87101929078ad838ec",
  "scripts/plugin-worker-activation-scope.mjs": "d4c380f5488a373a0363c0d14a8e8b2fdbea91fb",
  "scripts/plugin-worker-activation-scope.test.mjs": "967c4b0062a54f4fa8c0f1766ed7f39763b0f2d6",
  "src": "ec74a1882038f20680682b98b1105b6528c7d695",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/Cargo.toml": "6a57eca0f6b29f14631c60c7a6aa1fd1ba677fa6",
  "src-tauri/build.rs": "c040c17d160ded7ed14168c5280755713a14844a",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "src-tauri/src/extensions/acquisition": "e7060a22cccc9772ef6125f7c974e4e30528f0e3",
  "src-tauri/src/extensions/broker/component_snapshot.rs": "94a9edcbfce2a011618648e1b4ef6b145f49ead8",
  "src-tauri/src/extensions/broker/harness_process": "8cbaf3a367c3d9052da1eada8ceb178316e44944",
  "src-tauri/src/extensions/broker/harness_process.rs": "d9796da08500831ff473c430aaf05483a46fb194",
  "src-tauri/src/extensions/broker/mod.rs": "f7dbc942f0a1d324484f56dfec0b3c237b19986b",
  "src-tauri/src/extensions/broker/native_run.rs": "77bfcd3eadea72962c5b275070da45baf86deac3",
  "src-tauri/src/extensions/broker/passive_session.rs": "03187caf522c840fbaf5a6c12a02b4cb1ee9e829",
  "src-tauri/src/extensions/broker/worker-activation.md": "196a55c0298eb0b0933446efa47adb2d9fcba3e7",
  "src-tauri/src/extensions/broker/worker_activation.rs": "c3b6c835095b40185ee3b7346a237db39e231c93",
  "src-tauri/src/extensions/broker/worker_provenance.rs": "fcefed2d6c951e3016d0138e573a36bece274ee9",
  "src-tauri/src/extensions/confinement_fixture.rs": "660e1e2d3d66cbd9b521d908ca6b4bf70d04863a",
  "src-tauri/src/extensions/confinement_probe.rs": "a71979870400b9e38b43481e0f690bf21629d1d7",
  "src-tauri/src/extensions/curated_harness.rs": "cc9f9a1a7ba3785d32e49b4409a0e7f1fbfb4a3c",
  "src-tauri/src/extensions/manifest.rs": "b97911aacbe17e5fdf21ba70f39a4a5ef909f521",
  "src-tauri/src/extensions/mod.rs": "0350f082d376920efaa78d8da25aab937122550f",
  "src-tauri/src/extensions/package.rs": "ee15e3c31e762541f03f6d7df0f34a02369923c6",
  "src-tauri/src/extensions/registry.rs": "1004d7bea8592e1d790c5fb5b0c776a325f7134e",
  "src-tauri/src/extensions/source_ipc.rs": "e0b6a73d65a8603bd71b6071da9444cd3a9b764f",
  "src-tauri/src/extensions/worker_readiness.rs": "3c44bf01ce6535e452ef34d6966da8a7dc076330",
  "src-tauri/src/lib.rs": "bcc0d84f96882a0b3fabdb443f41e341654c0f2d",
  "src-tauri/tauri.conf.json": "9b674eb6f396bbba9ad5193ef4ce1b26a79cba15",
  "src/features/extensions/install-preview.ts": "fc26acd4fd60f1ec3216bc5bec8377f66c0bb7b4",
  "src/features/extensions/registry.ts": "8c0280764fef70972809df84f389ebab51c9a812",
  "src/features/pulls/mr-chat/store.ts": "bac8487fc69230ab46fe153374f9843428dbc671",
  "src/features/sessions/store.ts": "786838b9593e9875996173787463ae08a0aa6c13",
  "src/lib/ai/agent.ts": "92670f2b749b22650655d640bdb93cd2db34a99d",
  "src/lib/extensions": "352d9a4929afcd3c7831e5e16b8a415df1199d66",
  "tsconfig.app.json": "d249efd0d0394340a9859202517649ced311c0b1",
  "tsconfig.test.json": "5013291c9b2824ee34cf475651b083930c9a73b7"
});

const base = "extensions::broker::harness_selection::";
const previous = ["harness_selection_exact_scope_consent_only_proves_readiness_never_launch","harness_selection_missing_expired_or_mismatched_review_consent_denies","harness_selection_same_bytes_replacement_and_hardlink_alias_deny","harness_selection_content_and_checkout_replacement_expiry_latch_closed"];
const signed = ["curated_profile_production_catalog_absent_never_grants","curated_profile_exact_signed_metadata_is_not_execution_authority","curated_profile_wrong_key_tamper_length_and_catalog_rollback_deny","curated_profile_signed_identity_cannot_expand_scope_platform_release_or_version","curated_profile_valid_signature_and_pinned_bytes_cannot_widen_protocol_schema_or_capabilities","curated_profile_rechecks_real_retained_binary_and_consent_before_authentication"];
export function nativeRoster(platform) {
  if (!["linux","windows","macos-intel"].includes(platform)) throw new Error("Curated profile scope: platform");
  return [...previous.map(x=>base+"tests::"+x),...(platform==="windows"?[]:[base+"tests::harness_selection_symlink_and_redirected_parent_deny"]),...signed.map(x=>base+"signed_profile::tests::"+x)].sort();
}
export function validateNativeLog(platform,raw) {
  const expected=nativeRoster(platform);
  const lines=raw.replaceAll("\r","").split("\n");
  const rows=lines.filter(line=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(line));
  requireExact(JSON.stringify(rows.sort()),JSON.stringify(expected.map(name=>"test "+name+" ... ok")),"exact native test roster");
  const starts=lines.filter(line=>/^running \d+ tests?$/.test(line));
  requireExact(JSON.stringify(starts),JSON.stringify([expected.length===1?"running 1 test":"running "+expected.length+" tests"]),"exact native test start count");
  const ends=lines.filter(line=>/^test result: /.test(line));
  if(ends.length!==1 || !new RegExp("^test result: ok\\. "+expected.length+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(ends[0]))
    throw new Error("Curated profile scope: exact successful native summary");
  return {platform,passed:expected.length,names:expected,productionCatalogConfigured:false,externalExecutionAuthorized:false};
}
const sha = /^[a-f0-9]{40}$/;
const requireExact = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`Curated profile scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Curated profile scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Curated profile scope: source tree");
  requireExact(observed.parents, PARENT, "direct curated parent");
  requireExact(observed.parentTree, PARENT_TREE, "curated parent tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Curated profile scope: CI path is not regular tracked source: ${path}`);
  }
  for (const [path, identity] of Object.entries(UNCHANGED)) {
    requireExact(observed.unchanged[path], identity, `untouched native/frontend/dependency identity: ${path}`);
  }
  return {
    schemaVersion: 1,
    scope: MODE,
    sourceSha: observed.head,
    sourceTree: observed.tree,
    priorCuratedSource: PARENT,
    priorCuratedTree: PARENT_TREE,
    priorCuratedRunNumber: 163,
    priorCuratedEvidenceReused: false,
    changedPaths: expectedPaths,
    sourceBlobs: SOURCE_BLOBS,
    unchangedNativeFrontendAndDependencyObjects: UNCHANGED,
    nativeCompileRequested: true,
    nativeSelectionAndProfileTestsPerPlatform: { linux: 11, windows: 10, "macos-intel": 11 },
    fullNativeRosterRepeated: false,
    previousNativeProofReusedAsCurrent: false,
    frontendRepeatRequested: false,
    productionCatalogConfigured: false,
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
