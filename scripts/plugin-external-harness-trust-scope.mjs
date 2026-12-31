import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
export const PARENT="6c803171bed55df434e3753bd067f99ec181401e";
export const PARENT_TREE="ada5dd91bc7b5c2b64a77eb682ea8f946db93755";
export const MODE="harness-external-trust-mixed";
export const SOURCE_BLOBS={
  "packages/plugin-sdk/HARNESS-TRUST.md": "56667766da542391370be42131c9c97fcf85c253",
  "packages/plugin-sdk/README.md": "c024b644a6e3976ca69d21de8717f46533d111b2",
  "packages/plugin-sdk/harness-trust.d.mts": "d2eed1b7e5df2149274909cd94d3e83789cd4895",
  "packages/plugin-sdk/harness-trust.mjs": "d25b76d203cd685f8ef4fc40fc37e545e22f348f",
  "packages/plugin-sdk/harness-trust.schema.json": "3744c50625abd69f616d47032b0aeb8f15fe5354",
  "packages/plugin-sdk/harness-trust.test.mjs": "3a9eee41ef1f473ac13aa8bc5c63d26a6ae1ddad",
  "packages/plugin-sdk/harness-trust.typecheck.mts": "79b0305343045c39dec17db79d0800f713978646",
  "packages/plugin-sdk/package.json": "598def9b7c72600e2341d4157c0f8c3019f515bd",
  "packages/plugin-sdk/source-resolver.d.mts": "bc1ebf01a68c9da57a45a839db70c2eb81be07b3",
  "packages/plugin-sdk/source-resolver.mjs": "ea1ed2461f15da546f3ee589be66785f1edf4868",
  "src-tauri/src/extensions/broker/harness_process.rs": "538e48866e044f49ad0d0ef2a18a10d3405c1c65",
  "src-tauri/src/extensions/broker/harness_process/peer.rs": "16441ad2332ce2b8f9cf788f08d615fdb8c84c1e",
  "src-tauri/src/extensions/broker/harness_selection.rs": "3dbb33a7761fa10741ed60f45effa044ea1c5a8d",
  "src-tauri/src/extensions/broker/harness_selection/external-trust-test-vectors.json": "6b800b9b8b0347b633ac656738535b4d111f39a9",
  "src-tauri/src/extensions/broker/harness_selection/external_trust.rs": "616ed89392eed4749a16b2938324fe8f767eb38b",
  "src-tauri/src/extensions/broker/harness_selection/native_approval.rs": "35faaecfa2cf33c7ad9f1729813e69cfcb24315d",
  "src-tauri/src/extensions/broker/harness_selection/native_approval/external_slot.rs": "81ded5ff29b78783246da06aa0f6afdf5e4b9895",
  "src-tauri/src/extensions/registry.rs": "da0d3eb1261d0d4fb1072e0c295af6de0fc12c64"
};
export const UNCHANGED={
  "src": "61aed0f0e35f859548de19d2d5925d19a828024c",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/Cargo.toml": "6a57eca0f6b29f14631c60c7a6aa1fd1ba677fa6",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "src-tauri/src/extensions/broker/mod.rs": "f7dbc942f0a1d324484f56dfec0b3c237b19986b",
  "src-tauri/src/extensions/acquisition": "5a3101a8eb189a105c41e733b4bac0b4e26e7694",
  "src-tauri/src/extensions/package.rs": "ee15e3c31e762541f03f6d7df0f34a02369923c6",
  "src-tauri/src/extensions/broker/harness_selection/signed_profile.rs": "5a6c0090b52fd537226ce81a1222bb3f4ca92b89",
  "src-tauri/src/extensions/broker/harness_selection/signed-profile-test-vectors.json": "a4ce67e4bbca2962f3581ff3503de3fe825f72ef",
  "src-tauri/src/lib.rs": "870683f3f1281c22cc26d5b7bb855af184427cc0",
  "packages/plugin-api": "f29f752f59125b926363b7a56e908e78fc7411dc",
  "packages/plugin-cli": "dd911aba2579a85c223747cc69547b3de017db2d",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2"
};
export const CI_PATHS=[".github/workflows/e2e-regression.yml","scripts/plugin-external-harness-trust-scope.mjs","scripts/plugin-external-harness-trust-scope.test.mjs"];
const BASE_ROSTER=[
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
  "extensions::registry::tests::harness_descriptor_locked_observation_both_epochs_revoke_on_v1_and_v2_mutation",
  "extensions::registry::tests::harness_descriptor_locked_observation_is_exact_inert_and_v1_profile_cannot_authorize",
  "extensions::registry::tests::harness_descriptor_locked_observation_rejects_busy_both_locks_collision_and_corruption",
  "extensions::registry::tests::harness_descriptor_locked_query_denies_identity_capability_profile_and_dev_mismatch",
  "extensions::registry::tests::harness_descriptor_projection_excludes_only_profile_reference_and_is_acyclic"
];
export function nativeRoster(platform){if(!["linux","windows","macos-intel"].includes(platform))throw new Error("Harness trust scope: platform");return [...BASE_ROSTER,...(platform==="windows"?[]:["extensions::broker::harness_selection::tests::harness_selection_symlink_and_redirected_parent_deny"])].sort();}
const sha=/^[a-f0-9]{40}$/;
function requireExact(a,b,label){if(a!==b)throw new Error("Harness trust scope: "+label);}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))requireExact(e[k],v,k);
  if(!sha.test(e.GITHUB_SHA??"")||!sha.test(o.tree??""))throw new Error("Harness trust scope: SHA/tree");
  requireExact(o.head,e.GITHUB_SHA,"checkout");
  requireExact(o.parent,PARENT,"direct parent");
  requireExact(o.parentTree,PARENT_TREE,"parent tree");
  requireExact(o.dirty,"","tracked clean");
  const paths=[...Object.keys(SOURCE_BLOBS),...CI_PATHS].sort();
  requireExact(JSON.stringify([...o.paths].sort()),JSON.stringify(paths),"changed paths");
  for(const [p,v] of Object.entries(SOURCE_BLOBS))requireExact(o.entries[p],"100644 blob "+v+"\t"+p,"reviewed source blob/mode");
  for(const p of CI_PATHS)if(!/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")||o.entries[p].split("\t").length!==2||o.entries[p].split("\t")[1]!==p)throw new Error("Harness trust scope: CI file mode");
  for(const [p,v] of Object.entries(UNCHANGED))requireExact(o.unchanged[p],v,"unchanged "+p);
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,priorRun:52200455799,priorSource:PARENT,priorTree:PARENT_TREE,changedPaths:paths,sourceBlobs:SOURCE_BLOBS,nativeTests:{linux:nativeRoster("linux").length,windows:nativeRoster("windows").length,"macos-intel":nativeRoster("macos-intel").length},sdkTests:28,frontendTests:0,syntheticJoinedPeerOnly:true,osPeerProcessIdentityVerified:false,priorProofReusedAsCurrent:false,packageByteHashUnchanged:true,productionBuildRequested:false,descriptorPairingAvailable:false,nativeConsentActivationAvailable:false,externalExecutionAuthorized:false};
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
  if(ends.length!==1||!new RegExp("^test result: ok\\. "+roster.length+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(ends[0]))throw new Error("Harness trust scope: exact successful native summary");
  return {platform,passed:roster.length,names:roster,syntheticJoinedPeerOnly:true,osPeerProcessIdentityVerified:false,packageByteHashUnchanged:true,externalExecutionAuthorized:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));