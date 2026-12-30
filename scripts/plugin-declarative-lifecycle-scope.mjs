// Exact declarative lifecycle scope. Previous SDK/native/renderer evidence remains historical.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="58f17d486c6ca9441be8c997943b96cdc544fcb2";
export const PARENT_TREE="d3a76f7d0df1afec77f91838f2e0e71183cbbe4a";
export const SOURCE_ONLY_TREE="68ae1c2308444cc2ca50fe64844eaae9ef261454";
export const MODE="declarative-lifecycle-mixed";
export const GUARDS=["scripts/plugin-declarative-lifecycle-scope.mjs","scripts/plugin-declarative-lifecycle-scope.test.mjs"];
export const PRIOR_SDK=Object.freeze({runId:52235429961,sourceSha:"9790d842a57269059e96163ad6cd4151ac943046",sourceTree:"2c2d7722661abbdfbb31f5d046970376fd15cdf4",sdkTree:"ce9747f7122aaa2d2c233c5bd60d1a735f114568",cliTree:"dd911aba2579a85c223747cc69547b3de017db2d",resultJob:161533805208,jobId:161532683781,artifactId:18026091534,sha256:"6b9836d6ccfdb18219dd3b8428c763690d263cd9acf648b7f72fc5882ee6d2a7",sdkCliPassed:52,componentPassed:114,syntheticPiDemos:3});
export const PRIOR_NATIVE=Object.freeze({runId:52228887378,sourceSha:"d53e41eec11f5bf8c4e94de082019c875d713cd4",sourceTree:"cfd13e4842c8227976d1a3b320d182de91eb4282",nativeTree:"5bd524d46b242c376a65ea890911bbb48324ae59",resultJob:161516741667,
  lanes:[{platform:"linux",jobId:161512017940,artifactId:18024051242,sha256:"1f6e619d70b52b3aeeea57f50dd8c02d1e50ec2ae05474c09f5fe93203bb27fa",passed:5},{platform:"windows",jobId:161512017873,artifactId:18023916772,sha256:"c12775e487dc55663ed21dc4c1dc4cf6d19184a87f7979d94b656a63695a734c",passed:5},{platform:"macos-intel",jobId:161512017837,artifactId:18024365782,sha256:"9c259063d45e35ce09db566c6e77ecbebe7c1e6be6267c907ca85664edf680fd",passed:5}]});
export const PRIOR_RESEARCH_JIRA=Object.freeze({runId:52237241833,sourceSha:"2449a5082622b74ee2fda46b511cfac732daa0d5",sourceTree:"3a2ff41ad4f5f0f6b65e6ffbdc2efe15b48d0f62",resultJob:161539691193,jobId:161538519558,artifactId:18026427149,sha256:"7ccd3e8206f56ce4884aaa87a3fac6fa7fd8c2d6ed3dcbf55962657ba324b622",researchPassed:16,jiraPassed:15});
export const PRIOR_DESKTOP_MYWORK=Object.freeze({runId:52238803001,sourceSha:"c9e202a067115615d18899a25636010fb34aeaca",sourceTree:"63e89e3fe7b17c5e7b198de9da7692b440b6d746",resultJob:161544428904,jobId:161543452356,artifactId:18027327288,sha256:"4530a52432a3e6492da21bd355d0d3f07b90f3a6d3085e219b11dc61b64af712",desktopLauncherPassed:71,myWorkPassed:46});
export const PRIOR_APPEARANCE_FORGE_COMPANION=Object.freeze({runId:52241043806,sourceSha:PARENT,sourceTree:PARENT_TREE,jobId:161550549128,resultJob:161552010774,artifactId:18028257554,sha256:"cdd93401032e6dea035cb1df7ed372c71d119f0e21826b207f0e847501ebe5b7",componentPassed:190,settingsSchemaPassed:23,ipcStaticRegistered:738,ipcStaticInvoked:738});
export const PINNED_ENTRIES={
  "src-tauri/src/extensions/acquisition/tests.rs": "100644 blob d2b3258a3bd89e067c30e082cc9542f15dae2d2a\tsrc-tauri/src/extensions/acquisition/tests.rs",
  "src-tauri/src/extensions/mod.rs": "100644 blob e143156a6ac143019248e3c7a632b90054fd1e09\tsrc-tauri/src/extensions/mod.rs",
  "src-tauri/src/extensions/registry.rs": "100644 blob c9f14f867207a43aeac47ac775fdf29a85c1a6a7\tsrc-tauri/src/extensions/registry.rs",
  "src/features/extensions/ExtensionsSection.tsx": "100644 blob b72bcfa78c34d9d8bf7f251798944dd733a93c5a\tsrc/features/extensions/ExtensionsSection.tsx",
  "src/features/extensions/api.ts": "100644 blob ab8f44edebb8a5db21cc07b197d1318d99de28b9\tsrc/features/extensions/api.ts",
  "src/test/extension-snapshot-lifecycle.test.tsx": "100644 blob 6bdbc4958ef357612ca0a6cda37b11028c269955\tsrc/test/extension-snapshot-lifecycle.test.tsx",
  "src/test/extensions-settings.test.tsx": "100644 blob ac6abdc170a62e4f90189054e473e35f1bff8ea3\tsrc/test/extensions-settings.test.tsx",
  ".github/workflows/e2e-regression.yml": "100644 blob e045dc3e8804f514a7d08f8ed7d56807d3bef9f6\t.github/workflows/e2e-regression.yml"
};
export const UNCHANGED={
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "src-tauri/src/lib.rs": "9beab58309e7ff7adac4e3f007a050d60390dbf9",
  "src-tauri/src/extensions/broker": "ae51c4ab8643033aaf71a2006798b612000c6e6f",
  "src-tauri/src/extensions/source_ipc.rs": "e0b6a73d65a8603bd71b6071da9444cd3a9b764f",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "packages/plugin-api": "f29f752f59125b926363b7a56e908e78fc7411dc",
  "packages/plugin-cli": "dd911aba2579a85c223747cc69547b3de017db2d",
  "packages/plugin-sdk": "ce9747f7122aaa2d2c233c5bd60d1a735f114568",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "scripts/plugin-companion-context-dossier-scope.mjs": "d2b8b6ce44e3a85a16d46b26af6132bab4d91712",
  "scripts/plugin-next-surface-scope.mjs": "6ba839a3cacd4366428df7be24b3a0d97cb0c5f4",
  "scripts/plugin-research-jira-scope.mjs": "e7a0235da50f397355e684ab4f48e01ae9987c47",
  "scripts/plugin-desktop-mywork-scope.mjs": "59fb7989dde00e79d6a2c45f23a6a3c29c6389dc",
  "scripts/plugin-appearance-forge-companion-scope.mjs": "f2ba4c1dfea43f1ffc27231852670b99089ed653",
  "scripts/plugin-appearance-forge-companion-scope.test.mjs": "3c3e27e1d9e1cc72fadf2d8626b01cc389fecdba",
  "scripts/check-dead-surface.mjs": "7e159650981731a14255828a8cfcf471a148c70a"
};
export const NATIVE_SOURCE_TREE="3071df20f4ee6f6db1d81e9c9e54dbba81816852";
export const COMPONENT_ROSTER={
  "extension-contribution-host.test.tsx": [
    "declarative extension host invalidates the host registry on a Core change event and removes contributions",
    "declarative extension host loads an editable profile without running, then revalidates exact digest before an explicit user run",
    "declarative extension host mounts an enabled remote contribution only with matching immutable source lock and no permissions",
    "declarative extension host mounts only enabled valid declarative zero-permission contributions, keyed by immutable identity",
    "declarative extension host refuses stale selected profiles when the fresh registry disables or replaces them",
    "declarative extension host renders dashboard data as text only and removes revoked or verifying content",
    "host declarative review profile parity legacy built-in MR suggestion remains byte-identical and explicit even when extension loading fails",
    "host declarative review profile parity legacy saved profile requires explicit opt-in, preserves recency and feedback, and never runs when selected",
    "host declarative review profile parity refuses delayed external profile validation after exact comparison changes in a retained component",
    "host declarative review profile parity refuses delayed external profile validation after exact provider changes in a retained component"
  ],
  "extension-snapshot-lifecycle.test.tsx": [
    "binds remote source lock in an explicit uninstall and never removes a same-package replacement racing the cached confirmation",
    "enables and deactivates exact installed declarative contributions only from authoritative state and explicitly uninstalls with bound local identity",
    "rejects an old same-ID confirmation after another window refreshes a replacement snapshot and leaves its contribution active"
  ],
  "extensions-settings.test.tsx": [
    "Curated native Harness catalog in actual Extensions Settings never turns Developer Mode or an enabled declarative extension into a grant",
    "Curated native Harness catalog in actual Extensions Settings presents the native closed status, explicitly navigates to legacy settings without execution",
    "Curated native Harness catalog in actual Extensions Settings refuses duplicate host without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses fake grant without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses foreign identity without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses inexact provider without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses no host status without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unexpected path without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unknown runtime without consulting installed declarative metadata",
    "Extensions Settings native transport contract explicit enable, deactivate and confirmed uninstall consume authoritative returned state",
    "Extensions Settings native transport contract is off by default, requires explicit folder selection and confirms digest-bound disabled install",
    "Extensions Settings native transport contract keeps the exact pending mutation identity and waits for authoritative error refresh before another write",
    "Extensions Settings native transport contract permission requests are visible and never enabled; cancel and failed previews do not install",
    "Installed snapshot conflict preview already-installed local snapshot has exact identity and View installed, never repeats install or modifies enable state",
    "Installed snapshot conflict preview blocks an open preview while registry revalidation is pending/failed and reclassifies a newly installed ID after retry",
    "Installed snapshot conflict preview keeps exact package and provenance identity separate from same-ID conflicts",
    "Installed snapshot conflict preview remote same-ID conflict with different locked origin is displayed and canceled on View installed, not uninstalled or replaced",
    "Remote extension source consent discards canceled late native receipt without installing or reopening",
    "Remote extension source consent requires a new explicit preview after a rejected installation",
    "Remote extension source consent requires explicit network preview and exact second consent for https://github.com/fixture/review",
    "Remote extension source consent requires explicit network preview and exact second consent for npm:@fixture/review@1.0.0",
    "Remote extension source consent validates exact remote lock bindings and refuses invalid previews",
    "Versioned separate Harness descriptors in actual Extensions Settings installs an exact local v2 descriptor, stays disabled across Developer Mode off, and uninstalls exact version/digest",
    "Versioned separate Harness descriptors in actual Extensions Settings installs https://github.com/fixture/review metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings installs npm:@fixture/review@1.0.0 metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings isolates downgrade collisions, corrupt descriptor status, and never mounts into legacy contributions",
    "Versioned separate Harness descriptors in actual Extensions Settings rejects spoofed descriptor grants, endpoints, versions, capability IDs and v1 mixing"
  ]
};
export const NATIVE_COMMON_ROSTER=[
  "extensions::acquisition::tests::actual_host_preview_cancel_clear_and_late_result_are_isolated",
  "extensions::acquisition::tests::actual_host_preview_token_binds_exact_source_window_action_and_single_use",
  "extensions::acquisition::tests::archives_fail_closed_on_traversal_executable_special_duplicate_tamper_and_trailing",
  "extensions::acquisition::tests::github_bad_tree_blob_and_unapproved_network_fail_before_install",
  "extensions::acquisition::tests::github_exact_tree_blob_framing_and_source_lock_consent",
  "extensions::acquisition::tests::github_harness_descriptor_crlf_bytes_are_not_lf_approval",
  "extensions::acquisition::tests::github_harness_descriptor_exact_source_token_and_install",
  "extensions::acquisition::tests::github_release_asset_exact_id_archive_integrity_and_lock",
  "extensions::acquisition::tests::npm_harness_descriptor_exact_preview_consent_and_separate_install",
  "extensions::acquisition::tests::npm_pinned_tarball_sri_identity_and_no_lifecycle_execution",
  "extensions::acquisition::tests::remote_declarative_lifecycle_requires_exact_source_lock_not_local_or_other_origin",
  "extensions::acquisition::tests::sources_reject_untrusted_hosts_ambiguous_refs_and_unsafe_names",
  "extensions::registry::tests::corrupt_harness_descriptor_registry_does_not_poison_legacy_operations_or_grant_new_install",
  "extensions::registry::tests::cross_namespace_collision_after_older_v1_write_is_reported_and_only_exact_descriptor_removed",
  "extensions::registry::tests::curated_harness_state_is_host_owned_and_never_enabled_by_declarative_registry",
  "extensions::registry::tests::declarative_lifecycle_requires_explicit_nullable_source_lock_and_complete_identity",
  "extensions::registry::tests::declarative_lifecycle_stale_identity_cannot_mutate_replacement_in_other_store",
  "extensions::registry::tests::dev_directory_snapshot_enable_revoke_uninstall",
  "extensions::registry::tests::harness_descriptor_install_is_separate_downgrade_safe_and_exact_uninstall",
  "extensions::registry::tests::harness_descriptor_locked_observation_both_epochs_revoke_on_v1_and_v2_mutation",
  "extensions::registry::tests::harness_descriptor_locked_observation_is_exact_inert_and_v1_profile_cannot_authorize",
  "extensions::registry::tests::harness_descriptor_locked_observation_rejects_busy_both_locks_collision_and_corruption",
  "extensions::registry::tests::harness_descriptor_locked_query_denies_identity_capability_profile_and_dev_mismatch",
  "extensions::registry::tests::harness_descriptor_projection_excludes_only_profile_reference_and_is_acyclic",
  "extensions::registry::tests::passive_epoch_busy_linked_missing_and_new_explicit_admission",
  "extensions::registry::tests::passive_epoch_observation_and_mutation_serialize_with_real_store_lock",
  "extensions::registry::tests::passive_epoch_preinvalidate_persist_failure_and_write_failure_are_closed",
  "extensions::registry::tests::passive_epoch_preserves_no_sidecar_registry_schema_and_rotates_noop_unrelated",
  "extensions::registry::tests::permissions_and_untrusted_files_fail_closed",
  "extensions::registry::tests::worker_readiness_tracks_exact_registry_lifecycle_and_never_activates"
];
export const NATIVE_UNIX_ROSTER=[
  "extensions::registry::tests::denied_symlink_hardlink_exec_and_changed_digest",
  "extensions::registry::tests::passive_epoch_unlocks_transaction_even_with_inherited_open_description"
];
const eq=(a,b,code)=>{if(a!==b)throw Error("declarative-lifecycle-scope:"+code);};
const sorted=a=>JSON.stringify([...a].sort());
const sha=/^[a-f0-9]{40}$/;
export function nativeRoster(platform){
  eq(["linux","windows","macos-intel"].includes(platform),true,"native-platform");
  return [...NATIVE_COMMON_ROSTER,...(platform==="windows"?[]:NATIVE_UNIX_ROSTER)].sort();
}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(sha.test(o.head)&&sha.test(o.tree),true,"source-hash");eq(o.head,e.GITHUB_SHA,"source-sha");eq(o.parent,PARENT,"direct-parent");eq(o.parentTree,PARENT_TREE,"parent-tree");eq(o.dirty,"","tracked-clean");
  const paths=[...Object.keys(PINNED_ENTRIES),...GUARDS];eq(sorted(o.paths),sorted(paths),"exact-changed-paths");
  for(const [p,v] of Object.entries(PINNED_ENTRIES))eq(o.entries[p],v,"pinned-entry:"+p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard-mode");
  for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged:"+p);
  eq(o.nativeTree,NATIVE_SOURCE_TREE,"new-native-tree");
  eq(o.unchanged["packages/plugin-sdk"],PRIOR_SDK.sdkTree,"exact-prior-sdk-tree");
  eq(o.unchanged["packages/plugin-cli"],PRIOR_SDK.cliTree,"exact-prior-cli-tree");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,base:PARENT,baseTree:PARENT_TREE,sourceOnlyTree:SOURCE_ONLY_TREE,changedPaths:paths.sort(),pinnedEntries:PINNED_ENTRIES,nativeTree:NATIVE_SOURCE_TREE,nativeSourceBytesUnchangedFromPrior:false,sdkCliSourceBytesUnchangedFromPrior:true,
    priorNativeEvidence:PRIOR_NATIVE,priorSdkCliEvidenceSourceSubset:PRIOR_SDK,priorResearchJiraEvidence:PRIOR_RESEARCH_JIRA,priorDesktopMyWorkEvidence:PRIOR_DESKTOP_MYWORK,priorAppearanceForgeCompanionEvidence:PRIOR_APPEARANCE_FORGE_COMPANION,priorProofReusedAsCurrent:false,
    expectedFreshNativeTests:{linux:32,windows:30,"macos-intel":32},expectedNativeLibtestBuilds:3,freshSdkCliTests:0,componentTests:40,componentSuiteCount:3,ipcStaticRegistered:738,ipcStaticInvoked:738,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false,packageBuild:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),nativeTree:g("rev-parse","HEAD:src-tauri"),paths,entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(component,deadSurfaceLog){
  eq(deadSurfaceLog.replaceAll("\r","").trim(),"738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.","exact-ipc-static-equality");
  for(const [k,v]of Object.entries({success:true,numTotalTests:40,numPassedTests:40,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,"component-summary:"+k);
  eq(component.testResults.length,3,"component-files");const seen=[];
  for(const file of component.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","component-file-status");eq(Object.hasOwn(COMPONENT_ROSTER,name),true,"component-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"component-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"component-roster");
  }
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"component-exact-files");
  return {componentTests:40,componentSuites:3,exactLifecycleTests:3,settingsTests:27,contributionHostTests:10,ipcStaticRegistered:738,ipcStaticInvoked:738,componentSyntheticTransport:true,freshSdkCliTests:0,freshNativeTests:0,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false};
}
export function validateNative(platform,raw){
  const roster=nativeRoster(platform),count=roster.length,row=raw.replaceAll("\r","").split("\n");
  eq(sorted(row.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(roster.map(n=>"test "+n+" ... ok")),"native-roster");
  eq(JSON.stringify(row.filter(l=>/^running \d+ tests?$/.test(l))),JSON.stringify(["running "+count+" tests"]),"native-start");
  const end=row.filter(l=>l.startsWith("test result: "));
  eq(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),true,"native-summary");
  return {platform,passed:count,names:roster,exactRegistryAcquisitionLifecycle:true,syntheticSourceTransport:true,actualNativeModalCases:0,providerExecution:false,productionAuthority:false,packageBuild:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
