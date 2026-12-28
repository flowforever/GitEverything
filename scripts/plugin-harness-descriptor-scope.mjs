import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
export const PARENT = "e76f9879087f1bb3391a44a2fcc6dfa7ccfb19b7";
export const PARENT_TREE = "522d437d3b3c4be621e95a897ce7276f94b5aa84";
export const MODE = "harness-descriptor-consent-mixed";
export const SOURCE_BLOBS = Object.freeze({
  "examples/plugins/harness-descriptor/README.md": "9702434344dfb4cc469f2bfdf5821385d7600790",
  "examples/plugins/harness-descriptor/manifest.json": "89f8181f730d887a5c28934a1515a16ce3606ffe",
  "packages/plugin-api/README.md": "248e528adf778341172c2a6c55a2e528a0aba9ff",
  "packages/plugin-api/index.d.mts": "58abdee642199d59ed3cb5a935b902fcfe78eb79",
  "packages/plugin-api/index.mjs": "87fda3789a21d0f6f8b7f398c6eab0adfee345aa",
  "packages/plugin-api/manifest.schema.json": "7fb1c673bae72481bc2261144224d079c9e6bcc9",
  "packages/plugin-cli/cli.mjs": "bdf368882a48ea0ac894a073ed6b57c24fde88b6",
  "packages/plugin-cli/cli.test.mjs": "d16030d6cf103db0ac05d6f258b9638c515087c2",
  "packages/plugin-sdk/README.md": "e7a6a00642d8752fd9621357ec1605b55e6e6e5a",
  "packages/plugin-sdk/index.d.mts": "a27f9fe899005ddeca07e979c3e820c65aa077df",
  "packages/plugin-sdk/index.mjs": "7b92640aa5c5b9261812fbe3dbcbadaca9ac6c13",
  "packages/plugin-sdk/source-resolver.d.mts": "4857654b8618aced09517c274271ea1a2fbd83f9",
  "packages/plugin-sdk/source-resolver.test.mjs": "bf24d7d02c9c0db3ebac831a814b04376135018d",
  "packages/plugin-sdk/typecheck.mts": "c09478c9d281d6a7c52d4da8099e03c3b7ff9e6e",
  "src-tauri/src/extensions/acquisition/mod.rs": "9a7475b4e5a0033d5a720f06884808221f84f221",
  "src-tauri/src/extensions/acquisition/tests.rs": "18b0a083eb01141580995d81a28e7e2a05cda7ff",
  "src-tauri/src/extensions/broker/harness-selection.md": "afdc6933b1bf9ed6e10f6a4204e5d33d97358787",
  "src-tauri/src/extensions/broker/harness_selection.rs": "db7129953572539eddeaa38d4a6a54be742d4abc",
  "src-tauri/src/extensions/broker/harness_selection/native_approval.rs": "2bc89255badc5df321fd615bf4b37bac76688c74",
  "src-tauri/src/extensions/broker/harness_selection/signed_profile.rs": "5a6c0090b52fd537226ce81a1222bb3f4ca92b89",
  "src-tauri/src/extensions/manifest.rs": "0f9a531240d17a262e5eda1c57f493cf87b2247d",
  "src-tauri/src/extensions/mod.rs": "fc2e5ff74e37f87061b208afaed0cd6af8e51a55",
  "src-tauri/src/extensions/registry.rs": "3ff4349c36df3fac05e711de24ea081177e47a01",
  "src-tauri/src/lib.rs": "870683f3f1281c22cc26d5b7bb855af184427cc0",
  "src/features/extensions/ExtensionsSection.tsx": "ee28dc623d9c3b3a4112d00e1cb638e58126859b",
  "src/features/extensions/api.ts": "3709bc6b14038a1a2d5ca4d097ebc42a291c7bd2",
  "src/features/extensions/install-preview.ts": "ad442216425bad8b867c428bd4305764f004cdb4",
  "src/features/extensions/registry.ts": "6675566a4d521dcb55eea41acdae8e5572a86764",
  "src/lib/i18n/zh-CN.ts": "1490bf0da9d7de93ac363836695aff58deb73f03",
  "src/test/extensions-settings.test.tsx": "199889e6919e49c7bebb1f5819448b84de5f12de"
});
// The existing developer CLI remains executable; no new executable files.
export const SOURCE_MODES = Object.freeze({"packages/plugin-cli/cli.mjs":"100755"});
export const CI_PATHS = Object.freeze([
  ".github/workflows/e2e-regression.yml",
  "scripts/plugin-harness-descriptor-scope.mjs",
  "scripts/plugin-harness-descriptor-scope.test.mjs"
]);
export const UNCHANGED = Object.freeze({
  ".node-version": "a45fd52cc5891570d6299fab38643103c3955474",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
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
  "scripts/plugin-curated-profile-scope.mjs": "ce412fc518d51565f499c75f148a943a1ec34f4c",
  "scripts/plugin-curated-profile-scope.test.mjs": "15c4012e91a8efa86915dcb588eb2e69bd86672e",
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
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/Cargo.toml": "6a57eca0f6b29f14631c60c7a6aa1fd1ba677fa6",
  "src-tauri/build.rs": "c040c17d160ded7ed14168c5280755713a14844a",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "src-tauri/src/extensions/broker/component_snapshot.rs": "94a9edcbfce2a011618648e1b4ef6b145f49ead8",
  "src-tauri/src/extensions/broker/harness_process": "8cbaf3a367c3d9052da1eada8ceb178316e44944",
  "src-tauri/src/extensions/broker/harness_process.rs": "d9796da08500831ff473c430aaf05483a46fb194",
  "src-tauri/src/extensions/broker/harness_selection/signed-profile-test-vectors.json": "a4ce67e4bbca2962f3581ff3503de3fe825f72ef",
  "src-tauri/src/extensions/broker/mod.rs": "f7dbc942f0a1d324484f56dfec0b3c237b19986b",
  "src-tauri/src/extensions/broker/native_run.rs": "77bfcd3eadea72962c5b275070da45baf86deac3",
  "src-tauri/src/extensions/broker/passive_session.rs": "03187caf522c840fbaf5a6c12a02b4cb1ee9e829",
  "src-tauri/src/extensions/broker/worker-activation.md": "196a55c0298eb0b0933446efa47adb2d9fcba3e7",
  "src-tauri/src/extensions/broker/worker_activation.rs": "c3b6c835095b40185ee3b7346a237db39e231c93",
  "src-tauri/src/extensions/broker/worker_provenance.rs": "fcefed2d6c951e3016d0138e573a36bece274ee9",
  "src-tauri/src/extensions/confinement_fixture.rs": "660e1e2d3d66cbd9b521d908ca6b4bf70d04863a",
  "src-tauri/src/extensions/confinement_probe.rs": "a71979870400b9e38b43481e0f690bf21629d1d7",
  "src-tauri/src/extensions/curated_harness.rs": "cc9f9a1a7ba3785d32e49b4409a0e7f1fbfb4a3c",
  "src-tauri/src/extensions/package.rs": "ee15e3c31e762541f03f6d7df0f34a02369923c6",
  "src-tauri/src/extensions/source_ipc.rs": "e0b6a73d65a8603bd71b6071da9444cd3a9b764f",
  "src-tauri/src/extensions/worker_readiness.rs": "3c44bf01ce6535e452ef34d6966da8a7dc076330",
  "src-tauri/tauri.conf.json": "9b674eb6f396bbba9ad5193ef4ce1b26a79cba15",
  "src/features/extensions/CuratedHarnessPanel.tsx": "c086ec71ddacefa59e7f72cbf029046702d614eb",
  "src/features/pulls/mr-chat/store.ts": "bac8487fc69230ab46fe153374f9843428dbc671",
  "src/features/sessions/store.ts": "786838b9593e9875996173787463ae08a0aa6c13",
  "src/features/settings/SettingsScreen.tsx": "fd5d5feffe8f647990fda3146c729e65f0a3ea8f",
  "src/lib/ai/agent.ts": "92670f2b749b22650655d640bdb93cd2db34a99d",
  "src/lib/extensions": "352d9a4929afcd3c7831e5e16b8a415df1199d66",
  "src/test/agent-provider-adapter.test.tsx": "4965b2c5e8a2fac3e9b9d038dc54f91306d120ba",
  "src/test/agent-turn-lifecycle-adapter.test.ts": "19aff74a76d9bf1f910cc4908183fd7f6769b83e",
  "src/test/default-harness-settings.test.tsx": "23469dbff60679a66dea85d4ec02a5c08b769fbd",
  "src/test/extension-contribution-host.test.tsx": "1ae26963285d5e7a59826fa9ba40c45fa801922b",
  "tsconfig.app.json": "d249efd0d0394340a9859202517649ced311c0b1",
  "tsconfig.test.json": "5013291c9b2824ee34cf475651b083930c9a73b7"
});
const registry="extensions::registry::tests::";
const acquisition="extensions::acquisition::tests::";
const manifest="extensions::manifest::tests::";
const selection="extensions::broker::harness_selection::";
const nativeCommon=[
  ...[
    "harness_descriptor_install_is_separate_downgrade_safe_and_exact_uninstall",
    "cross_namespace_collision_after_older_v1_write_is_reported_and_only_exact_descriptor_removed",
    "corrupt_harness_descriptor_registry_does_not_poison_legacy_operations_or_grant_new_install",
    "curated_harness_state_is_host_owned_and_never_enabled_by_declarative_registry",
    "dev_directory_snapshot_enable_revoke_uninstall",
    "passive_epoch_preserves_no_sidecar_registry_schema_and_rotates_noop_unrelated",
    "passive_epoch_preinvalidate_persist_failure_and_write_failure_are_closed",
    "passive_epoch_busy_linked_missing_and_new_explicit_admission",
    "passive_epoch_observation_and_mutation_serialize_with_real_store_lock",
    "worker_readiness_tracks_exact_registry_lifecycle_and_never_activates",
    "permissions_and_untrusted_files_fail_closed",
  ].map(x=>registry+x),
  ...[
    "versioned_harness_descriptor_is_inert_and_strict","manifest_v1_support_and_bounds",
  ].map(x=>manifest+x),
  ...[
    "github_exact_tree_blob_framing_and_source_lock_consent",
    "github_bad_tree_blob_and_unapproved_network_fail_before_install",
    "github_harness_descriptor_exact_source_token_and_install",
    "npm_harness_descriptor_exact_preview_consent_and_separate_install",
    "npm_pinned_tarball_sri_identity_and_no_lifecycle_execution",
    "github_release_asset_exact_id_archive_integrity_and_lock",
    "archives_fail_closed_on_traversal_executable_special_duplicate_tamper_and_trailing",
    "sources_reject_untrusted_hosts_ambiguous_refs_and_unsafe_names",
    "actual_host_preview_token_binds_exact_source_window_action_and_single_use",
    "actual_host_preview_cancel_clear_and_late_result_are_isolated",
  ].map(x=>acquisition+x),
  "extensions::curated_harness::tests::curated_dispatch_refuses_every_non_host_identity_and_unverified_host_profile",
  ...[
    "harness_selection_exact_scope_consent_only_proves_readiness_never_launch",
    "harness_selection_missing_expired_or_mismatched_review_consent_denies",
    "harness_selection_same_bytes_replacement_and_hardlink_alias_deny",
    "harness_selection_content_and_checkout_replacement_expiry_latch_closed",
  ].map(x=>selection+"tests::"+x),
  ...[
    "curated_profile_production_catalog_absent_never_grants",
    "curated_profile_exact_signed_metadata_is_not_execution_authority",
    "curated_profile_wrong_key_tamper_length_and_catalog_rollback_deny",
    "curated_profile_signed_identity_cannot_expand_scope_platform_release_or_version",
    "curated_profile_valid_signature_and_pinned_bytes_cannot_widen_protocol_schema_or_capabilities",
    "curated_profile_rechecks_real_retained_binary_and_consent_before_authentication",
  ].map(x=>selection+"signed_profile::tests::"+x),
  ...[
    "native_approval_current_registry_unavailable_never_prompts_or_grants",
    "native_approval_requires_native_decision_and_fresh_exact_receipt_once",
    "native_approval_deny_and_expiry_clear_pending_no_late_callback",
    "native_approval_foreign_instance_stale_registry_and_scope_fail_closed",
    "native_approval_rotated_file_and_signed_profile_selection_binding_deny",
    "native_approval_revocation_and_nonce_collision_cannot_affect_successor",
    "native_approval_approved_revocation_and_concurrent_consumption_are_single_use",
    "native_approval_signed_wall_expiry_and_rollback_never_consume",
    "native_approval_rejects_capability_expansion_duplicate_or_prompt_injection",
  ].map(x=>selection+"native_approval::tests::"+x),
  ...[
    "harness_descriptor_locked_observation_is_exact_inert_and_v1_profile_cannot_authorize",
    "harness_descriptor_projection_excludes_only_profile_reference_and_is_acyclic",
    "harness_descriptor_locked_query_denies_identity_capability_profile_and_dev_mismatch",
    "harness_descriptor_locked_observation_both_epochs_revoke_on_v1_and_v2_mutation",
    "harness_descriptor_locked_observation_rejects_busy_both_locks_collision_and_corruption",
  ].map(x=>registry+x),
];
const nativeUnix=[
  registry+"passive_epoch_unlocks_transaction_even_with_inherited_open_description",
  registry+"denied_symlink_hardlink_exec_and_changed_digest",
  selection+"tests::harness_selection_symlink_and_redirected_parent_deny",
];
export function nativeRoster(platform){
  if(!["linux","windows","macos-intel"].includes(platform))throw new Error("Harness descriptor scope: platform");
  const names=[...nativeCommon,...(platform==="windows"?[]:nativeUnix)].sort();
  if(new Set(names).size!==names.length)throw new Error("Harness descriptor scope: duplicate roster");
  return names;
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
    throw new Error("Harness descriptor scope: exact successful native summary");
  return {platform,passed:expected.length,names:expected,descriptorPairingAvailable:false,productionCatalogConfigured:false,externalExecutionAuthorized:false};
}
const sha = /^[a-f0-9]{40}$/;
const requireExact = (actual, expected, label) => {
  if (actual !== expected) throw new Error(`Harness descriptor scope: ${label}`);
};

export function validateInvocation(env) {
  requireExact(env.GITHUB_REPOSITORY, "flowforever/GitEverything", "owner repository");
  requireExact(env.GITHUB_REPOSITORY_ID, "1460836179", "repository identity");
  requireExact(env.GITHUB_EVENT_NAME, "workflow_dispatch", "manual event");
  requireExact(env.GITHUB_REF, "refs/heads/test/plugin-platform-v1.1-compile", "reserved branch");
  requireExact(env.PROFILE, "refactor-baseline", "profile");
  if (!sha.test(env.GITHUB_SHA ?? "")) throw new Error("Harness descriptor scope: source SHA");
}

export function validateScope(observed, env) {
  validateInvocation(env);
  requireExact(observed.head, env.GITHUB_SHA, "exact checkout");
  if (!sha.test(observed.tree)) throw new Error("Harness descriptor scope: source tree");
  requireExact(observed.parents, PARENT, "direct signed profile parent");
  requireExact(observed.parentTree, PARENT_TREE, "signed profile parent tree");
  requireExact(observed.dirty, "", "tracked checkout must be clean");
  const expectedPaths = [...Object.keys(SOURCE_BLOBS), ...CI_PATHS].sort();
  requireExact(JSON.stringify([...observed.paths].sort()), JSON.stringify(expectedPaths), "exact changed path roster");
  for (const [path, blob] of Object.entries(SOURCE_BLOBS)) {
    requireExact(observed.entries[path], `${SOURCE_MODES[path]??"100644"} blob ${blob}\t${path}`, `reviewed source blob/mode: ${path}`);
  }
  for (const path of CI_PATHS) {
    const [metadata, actualPath, ...extra] = (observed.entries[path] ?? "").split("\t");
    if (!/^100644 blob [a-f0-9]{40}$/.test(metadata) || actualPath !== path || extra.length)
      throw new Error(`Harness descriptor scope: CI path is not regular tracked source: ${path}`);
  }
  for (const [path, identity] of Object.entries(UNCHANGED)) {
    requireExact(observed.unchanged[path], identity, `untouched native/frontend/dependency identity: ${path}`);
  }
  return {
    schemaVersion: 1,
    scope: MODE,
    sourceSha: observed.head,
    sourceTree: observed.tree,
    priorSignedProfileSource: PARENT,
    priorSignedProfileTree: PARENT_TREE,
    priorSignedProfileRunNumber: 166,
    priorSignedProfileEvidenceReused: false,
    changedPaths: expectedPaths,
    sourceBlobs: SOURCE_BLOBS,
    sourceModes: SOURCE_MODES,
    unchangedNativeFrontendAndDependencyObjects: UNCHANGED,
    nativeCompileRequested: true,
    nativeTestsPerPlatform: Object.fromEntries(["linux","windows","macos-intel"].map(p=>[p,nativeRoster(p).length])),
    singleNativeInvocationPerPlatform: true,
    fullNativeRosterRepeated: false,
    previousNativeProofReusedAsCurrent: false,
    frontendTestFiles: 5,
    frontendTests: 52,
    sdkTests: 22,
    productionCatalogConfigured: false,
    productionBuildRequested: false,
    frontendEvidenceReusedAsCurrent: false,
    sandboxEnforcementVerified: false,
    nativeConsentActivationAvailable: false,
    descriptorPairingAvailable: false,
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
