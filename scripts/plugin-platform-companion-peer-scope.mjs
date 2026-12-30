import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
export const PARENT="a13841110ae4384b50d900f85de0af3fff9ac784";
export const PARENT_TREE="841297bf5fb56c31da0dc072a47d3cd08d2b684e";
export const MODE="platform-companion-peer-native";
export const SOURCE_BLOBS={
  "scripts/plugin-external-harness-trust-scope.test.mjs": "385d422d8be31eb795d117c50b3b80f3afe85293",
  "scripts/plugin-linux-companion-identity.test.py": "6d533114c45a61fc201974c412129c45e5e17f3f",
  "src-tauri/Cargo.toml": "0c9feba8c2a9d8ced15d0f61ef5c2a35fd5eed2e",
  "src-tauri/src/extensions/broker/linux-companion-identity.md": "97b9a93f50a9939ff2bc919b0b54bdac3ef03571",
  "src-tauri/src/extensions/broker/linux_companion_identity.rs": "61b9a9e80b99c2267d31bca7623266db13c1d99f",
  "src-tauri/src/extensions/broker/macos_companion_identity.rs": "2cb764c6547bbbb7c848d88541239497bf0fea0f",
  "src-tauri/src/extensions/broker/mod.rs": "33d5f5d8e436a57f50262181748804927a1bd66d",
  "src-tauri/src/extensions/broker/platform-companion-identity.md": "5764608c3a17c5c937cd07e90f5db20b73f76799",
  "src-tauri/src/extensions/broker/windows_companion_identity.rs": "9965902fae2e73399914a27c37ee6fbab4beabed",
  "test/e2e/companion/linux-peer-fixture.c": "c968cae1fcff5a7b45d93fb449bdd0aa990ea935"
};
export const UNCHANGED={
  "src": "61aed0f0e35f859548de19d2d5925d19a828024c",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "src-tauri/src/extensions/broker/harness_selection.rs": "3dbb33a7761fa10741ed60f45effa044ea1c5a8d",
  "src-tauri/src/extensions/broker/harness_selection": "986aa55ea48fe2f8c4c8d3219643be13195194f9",
  "src-tauri/src/extensions/broker/harness_process.rs": "538e48866e044f49ad0d0ef2a18a10d3405c1c65",
  "src-tauri/src/extensions/broker/harness_process": "f59fb76a3c2db526e495e5c4ee7eb573bdfed45d",
  "src-tauri/src/extensions/registry.rs": "da0d3eb1261d0d4fb1072e0c295af6de0fc12c64",
  "src-tauri/src/extensions/acquisition": "5a3101a8eb189a105c41e733b4bac0b4e26e7694",
  "src-tauri/src/extensions/package.rs": "ee15e3c31e762541f03f6d7df0f34a02369923c6",
  "src-tauri/src/lib.rs": "870683f3f1281c22cc26d5b7bb855af184427cc0",
  "packages/plugin-api": "f29f752f59125b926363b7a56e908e78fc7411dc",
  "packages/plugin-sdk": "a4d01b0f31e51fe4b322b6521818ef7c17085932",
  "packages/plugin-cli": "dd911aba2579a85c223747cc69547b3de017db2d",
  "scripts/plugin-external-harness-trust-scope.mjs": "bb7cc2fc54e84f53abd49c6fef3b96d2dde0d21a",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2"
};
export const CI_PATHS=[".github/workflows/e2e-regression.yml","scripts/plugin-platform-companion-peer-scope.mjs","scripts/plugin-platform-companion-peer-scope.test.mjs"];
const ROSTERS={
  "linux": [
    "extensions::broker::linux_companion_identity::tests::real_linux_foreign_inherited_packet_fd_rights_and_truncation_deny",
    "extensions::broker::linux_companion_identity::tests::real_linux_same_bytes_other_inode_selected_replacement_and_exit_deny",
    "extensions::broker::linux_companion_identity::tests::real_linux_signed_fixture_kernel_peer_pidfd_and_exact_packet"
  ],
  "windows": [
    "extensions::broker::harness_process::peer::tests::private_peer_authenticated_foreign_session_and_timeout_never_terminal",
    "extensions::broker::harness_process::peer::tests::private_peer_exact_hmac_interoperability_vector",
    "extensions::broker::harness_process::peer::tests::private_peer_exact_profile_authentication_cancel_terminal_and_close",
    "extensions::broker::harness_process::peer::tests::private_peer_replay_direction_transcript_and_bounded_wire_refuse",
    "extensions::broker::harness_process::peer::tests::private_peer_wrong_secret_version_profile_capabilities_and_scope_deny",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_capability_intersection_allows_narrower_declaration_never_expansion",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_exact_two_artifact_registry_and_retained_executable_metadata_all_families",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_foreign_provider_platform_installed_digest_and_requested_capabilities_deny",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_independent_catalog_epochs_revocation_and_validity_intersection",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_native_consent_real_authenticated_peer_exact_binding_or_denial",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_native_consent_revocation_registry_or_foreign_context_never_obtains_peer",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_real_descriptor_epochs_revoke_uninstall_reinstall_and_dev_change",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_rejects_role_swap_shared_keys_domains_tamper_and_wrong_pins",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_same_bytes_other_selection_and_rotation_never_revalidate",
    "extensions::broker::harness_selection::external_trust::tests::external_trust_valid_signatures_cannot_expand_profile_or_detached_package_binding",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_approved_revocation_and_concurrent_consumption_are_single_use",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_current_registry_unavailable_never_prompts_or_grants",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_deny_and_expiry_clear_pending_no_late_callback",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_foreign_instance_stale_registry_and_scope_fail_closed",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_rejects_capability_expansion_duplicate_or_prompt_injection",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_requires_native_decision_and_fresh_exact_receipt_once",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_revocation_and_nonce_collision_cannot_affect_successor",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_rotated_file_and_signed_profile_selection_binding_deny",
    "extensions::broker::harness_selection::native_approval::tests::native_approval_signed_wall_expiry_and_rollback_never_consume",
    "extensions::broker::harness_selection::signed_profile::tests::curated_profile_exact_signed_metadata_is_not_execution_authority",
    "extensions::broker::harness_selection::signed_profile::tests::curated_profile_production_catalog_absent_never_grants",
    "extensions::broker::harness_selection::signed_profile::tests::curated_profile_rechecks_real_retained_binary_and_consent_before_authentication",
    "extensions::broker::harness_selection::signed_profile::tests::curated_profile_signed_identity_cannot_expand_scope_platform_release_or_version",
    "extensions::broker::harness_selection::signed_profile::tests::curated_profile_valid_signature_and_pinned_bytes_cannot_widen_protocol_schema_or_capabilities",
    "extensions::broker::harness_selection::signed_profile::tests::curated_profile_wrong_key_tamper_length_and_catalog_rollback_deny",
    "extensions::broker::harness_selection::tests::harness_selection_content_and_checkout_replacement_expiry_latch_closed",
    "extensions::broker::harness_selection::tests::harness_selection_exact_scope_consent_only_proves_readiness_never_launch",
    "extensions::broker::harness_selection::tests::harness_selection_missing_expired_or_mismatched_review_consent_denies",
    "extensions::broker::harness_selection::tests::harness_selection_same_bytes_replacement_and_hardlink_alias_deny",
    "extensions::broker::windows_companion_identity::tests::windows_companion_real_named_pipe_origin_acl_process_handle_and_exit",
    "extensions::broker::windows_companion_identity::tests::windows_companion_same_bytes_other_path_and_current_pid_deny",
    "extensions::registry::tests::harness_descriptor_locked_observation_both_epochs_revoke_on_v1_and_v2_mutation",
    "extensions::registry::tests::harness_descriptor_locked_observation_is_exact_inert_and_v1_profile_cannot_authorize",
    "extensions::registry::tests::harness_descriptor_locked_observation_rejects_busy_both_locks_collision_and_corruption",
    "extensions::registry::tests::harness_descriptor_locked_query_denies_identity_capability_profile_and_dev_mismatch",
    "extensions::registry::tests::harness_descriptor_projection_excludes_only_profile_reference_and_is_acyclic"
  ],
  "macos-intel": [
    "extensions::broker::macos_companion_identity::tests::macos_companion_real_audit_token_live_signature_process_exit",
    "extensions::broker::macos_companion_identity::tests::macos_companion_same_bytes_other_signed_path_and_foreign_code_id_deny"
  ]
};
export function nativeRoster(platform){const r=ROSTERS[platform];if(!Array.isArray(r))throw new Error("Platform peer scope: platform");return [...r];}
export const KERNEL_MARKER="GE_LINUX_COMPANION_KERNEL_PEER signed_synthetic_elf=true peerpidfd=true per_packet_pidfd=true exact_selected_node=true credential_binding=true production_authority=false";
export const PYTHON_MARKER=KERNEL_MARKER.replace(" production_authority=false","");
const PYTHON_TESTS=[
  "test_inherited_socket_foreign_process_packet_denied",
  "test_process_exit_revokes_held_pidfd",
  "test_real_signed_elf_selected_identity_and_per_packet_pidfd",
  "test_received_fd_rights_denied_and_closed",
  "test_same_byte_different_executable_inode_denied",
  "test_same_bytes_selected_path_replacement_denied",
  "test_truncated_packet_denied"
];
const sha=/^[a-f0-9]{40}$/;
function requireExact(a,b,label){if(a!==b)throw new Error("Platform peer scope: "+label);}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))requireExact(e[k],v,k);
  if(!sha.test(e.GITHUB_SHA??"")||!sha.test(o.tree??""))throw new Error("Platform peer scope: SHA/tree");
  requireExact(o.head,e.GITHUB_SHA,"checkout");
  requireExact(o.parent,PARENT,"direct parent");
  requireExact(o.parentTree,PARENT_TREE,"parent tree");
  requireExact(o.dirty,"","tracked clean");
  const paths=[...Object.keys(SOURCE_BLOBS),...CI_PATHS].sort();
  requireExact(JSON.stringify([...o.paths].sort()),JSON.stringify(paths),"changed paths");
  for(const [p,v] of Object.entries(SOURCE_BLOBS))requireExact(o.entries[p],"100644 blob "+v+"\t"+p,"reviewed source blob/mode");
  for(const p of CI_PATHS)if(!/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")||o.entries[p].split("\t").length!==2||o.entries[p].split("\t")[1]!==p)throw new Error("Platform peer scope: CI file mode");
  for(const [p,v] of Object.entries(UNCHANGED))requireExact(o.unchanged[p],v,"unchanged "+p);
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,priorRun:52204028661,priorSource:PARENT,priorTree:PARENT_TREE,changedPaths:paths,sourceBlobs:SOURCE_BLOBS,nativeTests:{linux:nativeRoster("linux").length,windows:nativeRoster("windows").length,"macos-intel":nativeRoster("macos-intel").length},sdkTests:0,frontendTests:0,linuxPythonTests:7,windowsPriorNativeFirstRun:39,productionPeerAuthorityAvailable:false,syntheticFixtureOnly:true,priorProofReusedAsCurrent:false,packageByteHashUnchanged:true,productionBuildRequested:false,descriptorPairingAvailable:false,nativeConsentActivationAvailable:false,externalExecutionAuthorized:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--name-only","--no-renames","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([...Object.keys(SOURCE_BLOBS),...CI_PATHS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateLog(platform,raw){
  const roster=nativeRoster(platform);
  const l=raw.replaceAll("\r","").split("\n");
  requireExact(JSON.stringify(l.filter(x=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(x)).sort()),JSON.stringify(roster.map(n=>"test "+n+" ... ok")),"exact test roster");
  requireExact(JSON.stringify(l.filter(x=>/^running \d+ tests?$/.test(x))),JSON.stringify(["running "+roster.length+" tests"]),"exact start");
  const ends=l.filter(x=>/^test result: /.test(x));
  if(ends.length!==1||!new RegExp("^test result: ok\\. "+roster.length+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(ends[0]))throw new Error("Platform peer scope: exact successful native summary");
  if(platform==="linux")requireExact(JSON.stringify(l.filter(x=>x.startsWith("GE_LINUX_COMPANION_KERNEL_PEER"))),JSON.stringify([KERNEL_MARKER]),"exact kernel peer fixture marker");
  return {platform,passed:roster.length,names:roster,syntheticFixtureOnly:true,connectionOriginOnly:platform!=="linux",kernelPerPacketFixtureRequired:platform==="linux",productionPeerAuthorityAvailable:false,externalExecutionAuthorized:false};
}
export function validatePythonLog(raw){
  const lines=raw.replaceAll("\r","").split("\n");
  const names=lines.filter(x=>/^test_\w+ \(__main__\.LinuxCompanionKernel\.test_\w+\) \.\.\. /.test(x));
  const want=PYTHON_TESTS.map(n=>n+" (__main__.LinuxCompanionKernel."+n+") ... ok");
  requireExact(JSON.stringify(names.sort()),JSON.stringify(want),"exact Python real endpoint roster");
  if(lines.filter(x=>/^Ran 7 tests in [0-9.]+s$/.test(x)).length!==1||lines.filter(x=>x==="OK").length!==1||lines.some(x=>/FAILED|skipped|ERROR/.test(x)))throw new Error("Platform peer scope: Python success summary");
  requireExact(JSON.stringify(lines.filter(x=>x.startsWith("GE_LINUX_COMPANION_KERNEL_PEER"))),JSON.stringify([PYTHON_MARKER]),"exact Python kernel marker");
  return {passed:7,names:PYTHON_TESTS,syntheticFixtureOnly:true,productionAuthorityAvailable:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));