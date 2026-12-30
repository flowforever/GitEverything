import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const PARENT = "7e19e37c6d6fe0c30e243bea018d55516a92a10f";
export const PARENT_TREE = "4aa1d6189de6efd6afce66c2b6c06d433af0c795";
export const MODE = "curated-opencode-mixed";
export const SOURCE_BLOBS = Object.freeze({
  "src-tauri/src/extensions/curated_harness.rs": "cc9f9a1a7ba3785d32e49b4409a0e7f1fbfb4a3c",
  "src-tauri/src/extensions/mod.rs": "0350f082d376920efaa78d8da25aab937122550f",
  "src-tauri/src/extensions/registry.rs": "1004d7bea8592e1d790c5fb5b0c776a325f7134e",
  "src/features/extensions/CuratedHarnessPanel.tsx": "c086ec71ddacefa59e7f72cbf029046702d614eb",
  "src/features/extensions/ExtensionsSection.tsx": "b1e1b01b689e86f854293f25b7c7acd605901c04",
  "src/features/extensions/api.ts": "c600957fb841b40c64f612a27361292f336b2cc3",
  "src/features/extensions/curated-harness.md": "a72b28f263c354c9c81f6bbcfa24b3aa2f968fd3",
  "src/features/settings/SettingsScreen.tsx": "fd5d5feffe8f647990fda3146c729e65f0a3ea8f",
  "src/lib/i18n/zh-CN.ts": "7d063d2001b9742ecde6456f03621cef971de732",
  "src/test/default-harness-settings.test.tsx": "23469dbff60679a66dea85d4ec02a5c08b769fbd",
  "src/test/extensions-settings.test.tsx": "f9c7002980a1e846862c5bca9e2678cd4eb1bdf9"
});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-curated-opencode-scope.mjs",
  "scripts/plugin-curated-opencode-scope.test.mjs",
]);
export const UNCHANGED = Object.freeze({
  "src-tauri/src/extensions/broker": "aef4b373e7a4e6c34abc8e6c1397974b8e2a9975",
  "src-tauri/src/extensions/acquisition": "e7060a22cccc9772ef6125f7c974e4e30528f0e3",
  "src-tauri/src/extensions/source_ipc.rs": "e0b6a73d65a8603bd71b6071da9444cd3a9b764f",
  "src-tauri/src/extensions/manifest.rs": "b97911aacbe17e5fdf21ba70f39a4a5ef909f521",
  "src-tauri/src/extensions/package.rs": "ee15e3c31e762541f03f6d7df0f34a02369923c6",
  "src-tauri/src/extensions/worker_readiness.rs": "3c44bf01ce6535e452ef34d6966da8a7dc076330",
  "src-tauri/src/extensions/confinement_probe.rs": "a71979870400b9e38b43481e0f690bf21629d1d7",
  "src-tauri/src/extensions/confinement_fixture.rs": "660e1e2d3d66cbd9b521d908ca6b4bf70d04863a",
  "src-tauri/src/lib.rs": "bcc0d84f96882a0b3fabdb443f41e341654c0f2d",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "src-tauri/build.rs": "c040c17d160ded7ed14168c5280755713a14844a",
  "src-tauri/tauri.conf.json": "9b674eb6f396bbba9ad5193ef4ce1b26a79cba15",
  "src-tauri/Cargo.toml": "6a57eca0f6b29f14631c60c7a6aa1fd1ba677fa6",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src/lib/ai/agent.ts": "92670f2b749b22650655d640bdb93cd2db34a99d",
  "src/lib/extensions": "352d9a4929afcd3c7831e5e16b8a415df1199d66",
  "src/features/extensions/registry.ts": "8c0280764fef70972809df84f389ebab51c9a812",
  "src/features/extensions/install-preview.ts": "fc26acd4fd60f1ec3216bc5bec8377f66c0bb7b4",
  "src/features/pulls/mr-chat/store.ts": "bac8487fc69230ab46fe153374f9843428dbc671",
  "src/features/sessions/store.ts": "786838b9593e9875996173787463ae08a0aa6c13",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "packages": "9b16979ad719f4b218abd0aa2ffa614bb334ce54",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "tsconfig.app.json": "d249efd0d0394340a9859202517649ced311c0b1",
  "tsconfig.test.json": "5013291c9b2824ee34cf475651b083930c9a73b7",
  ".node-version": "a45fd52cc5891570d6299fab38643103c3955474",
  "scripts/plugin-agent-turn-lifecycle-scope.mjs": "c4944c1f25fdb7831832939cd4857cb30c9b7156",
  "scripts/plugin-agent-turn-lifecycle-scope.test.mjs": "435af3771ed3ba440c93818b3935ec13225301e1",
  "scripts/plugin-automation-rules-scope.mjs": "18621799f98cfd9676344b34443260f01ea19353",
  "scripts/plugin-automation-rules-scope.test.mjs": "d91e9d1e61830b089fe57a6f0863c853562d2fc4",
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
  "scripts/plugin-media-agent-scope.mjs": "8b3000b1aa5ad5c6fa22f2d1c38eb9815eba57b8",
  "scripts/plugin-media-agent-scope.test.mjs": "bb85fe69351df210a2b75d980ec497abf29c0aff",
  "scripts/plugin-native-focused-retry-scope.mjs": "fd20bb334d4147f81c94f7d84e0638a3ae6d1d56",
  "scripts/plugin-native-focused-retry-scope.test.mjs": "de3aa6409af4a5013fb79e87101929078ad838ec",
  "scripts/plugin-worker-activation-scope.mjs": "d4c380f5488a373a0363c0d14a8e8b2fdbea91fb",
  "scripts/plugin-worker-activation-scope.test.mjs": "967c4b0062a54f4fa8c0f1766ed7f39763b0f2d6"
});
const reg = "extensions::registry::tests::";
const source = "extensions::acquisition::tests::";
const registryCommon = [
  "curated_harness_state_is_host_owned_and_never_enabled_by_declarative_registry",
  "dev_directory_snapshot_enable_revoke_uninstall",
  "passive_epoch_preserves_no_sidecar_registry_schema_and_rotates_noop_unrelated",
  "passive_epoch_preinvalidate_persist_failure_and_write_failure_are_closed",
  "passive_epoch_busy_linked_missing_and_new_explicit_admission",
  "passive_epoch_observation_and_mutation_serialize_with_real_store_lock",
  "worker_readiness_tracks_exact_registry_lifecycle_and_never_activates",
  "permissions_and_untrusted_files_fail_closed",
];
const registryUnix = ["passive_epoch_unlocks_transaction_even_with_inherited_open_description", "denied_symlink_hardlink_exec_and_changed_digest"];
export const EXACT_NATIVE_GROUPS = Object.freeze({
  curated: "extensions::curated_harness::tests::curated_dispatch_refuses_every_non_host_identity_and_unverified_host_profile",
  sourceInstall: source+"github_exact_tree_blob_framing_and_source_lock_consent",
  sourceToken: source+"actual_host_preview_token_binds_exact_source_window_action_and_single_use",
  sourceCancel: source+"actual_host_preview_cancel_clear_and_late_result_are_isolated",
});
export function nativeRoster(platform,group) {
  if (!["linux","windows","macos-intel"].includes(platform)) throw new Error("Curated native roster: platform");
  if(group==="registry") return [...registryCommon,...(platform==="windows"?[]:registryUnix)].map(x=>reg+x).sort();
  if(!Object.hasOwn(EXACT_NATIVE_GROUPS,group)) throw new Error("Curated native roster: group");
  return [EXACT_NATIVE_GROUPS[group]];
}
export function validateNativeLog(platform,group,raw) {
  const expected=nativeRoster(platform,group);
  const lines=raw.replaceAll("\r","").split("\n");
  const rows=lines.filter(line=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(line));
  requireExact(JSON.stringify(rows.sort()),JSON.stringify(expected.map(name=>"test "+name+" ... ok")),"exact native test roster");
  const starts=lines.filter(line=>/^running \d+ tests?$/.test(line));
  requireExact(JSON.stringify(starts),JSON.stringify([expected.length===1?"running 1 test":"running "+expected.length+" tests"]),"exact native test start count");
  const ends=lines.filter(line=>/^test result: /.test(line));
  if(ends.length!==1 || !new RegExp("^test result: ok\\. "+expected.length+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(ends[0]))
    throw new Error("Curated OpenCode scope: exact successful native summary");
  return {platform,group,passed:expected.length,names:expected};
}
const sha = /^[a-f0-9]{40}$/;
const requireExact = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`Curated OpenCode scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Curated OpenCode scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Curated OpenCode scope: source tree");
  requireExact(observed.parents, PARENT, "direct worker activation parent");
  requireExact(observed.parentTree, PARENT_TREE, "worker activation parent tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    requireExact(observed.entries[path], `100644 blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Curated OpenCode scope: CI path is not regular tracked source: ${path}`);
  }
  for (const [path, identity] of Object.entries(UNCHANGED)) {
    requireExact(observed.unchanged[path], identity, `untouched native/frontend/dependency identity: ${path}`);
  }
  return {
    schemaVersion: 1,
    scope: MODE,
    sourceSha: observed.head,
    sourceTree: observed.tree,
    priorWorkerActivationSource: PARENT,
    priorWorkerActivationTree: PARENT_TREE,
    priorWorkerActivationRunNumber: 160,
    priorWorkerActivationEvidenceReused: false,
    changedPaths: expectedPaths,
    sourceBlobs: SOURCE_BLOBS,
    unchangedNativeFrontendAndDependencyObjects: UNCHANGED,
    nativeCompileRequested: true,
    nativeRegistryAndSourceTestsPerPlatform: { linux: 14, windows: 12, "macos-intel": 14 },
    fullNativeRosterRepeated: false,
    previousNativeProofReusedAsCurrent: false,
    frontendTestFiles: 5,
    frontendTests: 47,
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
