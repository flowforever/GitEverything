// Exact signed inactive enrollment and directly impacted native tests only.
// No production trust root, provider, installed Worker launch or app packaging.
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
export const PARENT="541b89fdf38c8e3321f54134fc1d5e9b5885fe60";
export const PARENT_TREE="0b033c7de995731a8a8d8829ca8145948d8d2149";
export const REVIEWED_GROUP="b6497b00b66fd609093f92d6f5147f51f936742b";
export const REVIEWED_GROUP_TREE="566f0f81f0678a0228c3c5b2d58f757b8778e4fd";
export const REPAIR_SOURCE="src-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs";
export const REVIEWED_REPAIR_PINS=Object.freeze({
  "scripts/plugin-signed-enrollment-pi-observation-scope.mjs": "100644 blob 946a73a7f3b746b69d3502210d38631fe0f44185\tscripts/plugin-signed-enrollment-pi-observation-scope.mjs",
  "scripts/plugin-signed-enrollment-pi-observation-scope.test.mjs": "100644 blob e82450b0fbe42b84301e3e37fd51b4e0d3bb021b\tscripts/plugin-signed-enrollment-pi-observation-scope.test.mjs",
  "src-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs": "100644 blob 494808d9d9ffe522282b22dc2312f82e7353cabc\tsrc-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs"
});
export const REPAIR_OLD_IMPORT="use tauri::WebviewWindow;";
export const REPAIR_NEW_IMPORT="use tauri::{Manager,WebviewWindow};";
export const MODE="signed-enrollment-pi-observation";
export const TRUST_PINS=Object.freeze({
  "src-tauri/src/extensions/broker/worker_activation/executable.rs": "100644 blob 1042b476ad159d4893e692d1da201b7a3f0f1643\tsrc-tauri/src/extensions/broker/worker_activation/executable.rs",
  "src-tauri/src/extensions/broker/worker_activation/executable/enrollment.md": "100644 blob a86157f192a425feedcce28f98834a2dc42915a5\tsrc-tauri/src/extensions/broker/worker_activation/executable/enrollment.md",
  "src-tauri/src/extensions/broker/worker_activation/executable/enrollment.rs": "100644 blob 1b8b08e5e01e64df91ec263d322270b7ac5a4dd0\tsrc-tauri/src/extensions/broker/worker_activation/executable/enrollment.rs",
  "src-tauri/src/extensions/broker/worker_provenance.rs": "100644 blob c7aba413da9a2d1ca5ec40d242b1257e7206056b\tsrc-tauri/src/extensions/broker/worker_provenance.rs"
});
export const PI_PINS=Object.freeze({
  "src-tauri/src/diagnostics.rs": "100644 blob 0d10d9e1575031bc17b5ab1c5642d4fa0b3ef6f7\tsrc-tauri/src/diagnostics.rs",
  "src-tauri/src/extensions/broker/harness_selection.rs": "100644 blob 4fa54cc57920f08645fb14890403e75b6724b831\tsrc-tauri/src/extensions/broker/harness_selection.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context.rs": "100644 blob 4e28bf85b07880384fc712b870ddc76a94aa67e4\tsrc-tauri/src/extensions/broker/harness_selection/host_context.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context/live_target.rs": "100644 blob aa9657916f1a6c1b2fa78294f0afafb3c6f9c8f7\tsrc-tauri/src/extensions/broker/harness_selection/host_context/live_target.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs": "100644 blob d3643d0f6341bbd7bdb089408d8ff0ec6608d8c2\tsrc-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs",
  "src-tauri/src/extensions/broker/harness_selection/pi_observation.rs": "100644 blob 0bd3a3f8526e2c2285f91847c46c6dc82c585c03\tsrc-tauri/src/extensions/broker/harness_selection/pi_observation.rs",
  "src-tauri/src/extensions/broker/harness_selection/pi_receipt.rs": "100644 blob ba48391f1a4d3924db5e1a574e640b00cea77386\tsrc-tauri/src/extensions/broker/harness_selection/pi_receipt.rs",
  "src-tauri/src/lib.rs": "100644 blob 4c83144c39d7070f1c05646a8d646fd5bd782f76\tsrc-tauri/src/lib.rs",
  "src/features/extensions/CuratedHarnessPanel.tsx": "100644 blob 688523bb23436c5336ef735e435cd2ec6f9eb28e\tsrc/features/extensions/CuratedHarnessPanel.tsx",
  "src/features/extensions/ExtensionsSection.tsx": "100644 blob 634996f2487c35bb5b18e8a631c6b5e552f38bd4\tsrc/features/extensions/ExtensionsSection.tsx",
  "src/features/extensions/PiObservationPanel.tsx": "100644 blob 9b16cd8727e1ff715e46db8681bfa12b8a1e571d\tsrc/features/extensions/PiObservationPanel.tsx",
  "src/features/extensions/curated-harness.md": "100644 blob e15d29f58909365d4adf9d9943e18c02075a819e\tsrc/features/extensions/curated-harness.md",
  "src/features/help/content.ts": "100644 blob de94bbecdd566757b755b10a5fdf0d12eb302add\tsrc/features/help/content.ts",
  "src/lib/i18n/zh-CN.ts": "100644 blob 47575e46a31e055a36f61e79cdabd2acf65edbce\tsrc/lib/i18n/zh-CN.ts",
  "src/test/pi-observation-panel.test.tsx": "100644 blob c3437ac75c653e7f121f504285d984ce7a5ffece\tsrc/test/pi-observation-panel.test.tsx",
  "user-manual/en/settings.md": "100644 blob ef07eb8e4f760bac74cb74f516954482a6f55154\tuser-manual/en/settings.md",
  "user-manual/zh-CN/settings.md": "100644 blob 5c56673ef51c2fc9c974a3da4bd0f4d31b6a2433\tuser-manual/zh-CN/settings.md"
});
export const WORKFLOW_PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob e716a62e1bdc5245bcf834c3b2df5aa0e1c67fd3\t.github/workflows/e2e-regression.yml"
});
export const UNCHANGED=Object.freeze({
  "src-tauri/Cargo.toml": "100644 blob 7de104ddd7931bacb7498cfa389fe3c99333a016\tsrc-tauri/Cargo.toml",
  "src-tauri/Cargo.lock": "100644 blob 430fdd83159ea46a392586d8dc3e7900ea2e3b9e\tsrc-tauri/Cargo.lock",
  "src-tauri/tauri.conf.json": "100644 blob 9b674eb6f396bbba9ad5193ef4ce1b26a79cba15\tsrc-tauri/tauri.conf.json",
  "src-tauri/build.rs": "100644 blob bd3821cd615a7247385e6ccea5f47a5597027915\tsrc-tauri/build.rs",
  "package.json": "100644 blob d33fbcaa2fde1ab51fd11a389be8bced564c9bf2\tpackage.json",
  "pnpm-lock.yaml": "100644 blob e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7\tpnpm-lock.yaml",
  ".node-version": "100644 blob a45fd52cc5891570d6299fab38643103c3955474\t.node-version",
  "plugin-host": "040000 tree fa41d82cfaffc053ccc64d2d4806e2a8dfa1470c\tplugin-host",
  "packages/plugin-api": "040000 tree f0d26e050339f34ea342911cd4dbb61c1023fc49\tpackages/plugin-api",
  "packages/plugin-sdk": "040000 tree fb7845d6c8084e3d068c82ddfa410856696fd72d\tpackages/plugin-sdk",
  "packages/plugin-cli": "040000 tree 97ea1e57612370e2530984ad8fea95306f6f719c\tpackages/plugin-cli",
  "scripts/plugin-pi-preview-worker-generation-scope.mjs": "100644 blob 21d77ee7a7850700476e82007dcba6ae9d573ab0\tscripts/plugin-pi-preview-worker-generation-scope.mjs",
  "scripts/plugin-pi-preview-worker-generation-scope.test.mjs": "100644 blob 13294c00dd553dc1c2f29fd5b6b3064e7d5fd2b5\tscripts/plugin-pi-preview-worker-generation-scope.test.mjs"
});
export const ENROLLMENT_NAMES=Object.freeze([
  "extensions::broker::worker_activation::executable::enrollment::tests::enrollment_exact_two_signatures_admit_inactive_snapshot_not_invocation",
  "extensions::broker::worker_activation::executable::enrollment::tests::enrollment_missing_production_issuers_denies_even_valid_signed_catalog_and_consent",
  "extensions::broker::worker_activation::executable::enrollment::tests::enrollment_owner_response_cannot_cross_nonce_owner_or_policy",
  "extensions::broker::worker_activation::executable::enrollment::tests::enrollment_registry_epoch_expiry_and_duplicate_replay_fail_closed",
  "extensions::broker::worker_activation::executable::enrollment::tests::enrollment_same_signed_worker_values_cannot_substitute_another_held_candidate",
  "extensions::broker::worker_activation::executable::enrollment::tests::enrollment_worker_held_bytes_and_independent_signer_rechecked",
  "extensions::broker::worker_activation::executable::enrollment::tests::enrollment_wrong_key_domain_malformed_or_re_signed_mismatch_denied"
]);
export const LEGACY_NAMES=Object.freeze([
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_fixture_exact_completion_isolated_from_other_run",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_fixture_uses_existing_exact_frame_and_rejects_late_completion",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_grant_cannot_cross_session_input_context_or_registry",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_identical_reinstall_and_expiry_retire_prepared_authority",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_production_preflight_never_grants_installed_fixture",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_requires_independent_consent_and_enforcement_no_dispatch"
]);
export const PROVENANCE_NAMES=Object.freeze([
  "extensions::broker::worker_provenance::tests::retained_file_identity_rejects_same_path_same_bytes_replacement",
  "extensions::broker::worker_provenance::tests::signed_deployment_exact_synthetic_receipt_and_held_bytes_never_activate"
]);
export const COMPONENT_ROSTER=Object.freeze({
  "extensions-settings.test.tsx": {
    "passed": [
      "Curated native Harness catalog in actual Extensions Settings presents the native closed status, explicitly navigates to legacy settings without execution",
      "Curated native Harness catalog in actual Extensions Settings shows the exact Pi host catalog row without an execution or saved-default action",
      "Curated native Harness catalog in actual Extensions Settings refuses no host status without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses duplicate Pi without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses foreign Pi provider without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses legacy route claim for Pi without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses fake Pi execution grant without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses reversed catalog without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses duplicate host without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses foreign identity without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses unknown runtime without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses fake grant without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses unexpected path without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings refuses inexact provider without consulting installed declarative metadata",
      "Curated native Harness catalog in actual Extensions Settings never turns Developer Mode or an enabled declarative extension into a grant"
    ],
    "skipped": [
      "Extensions Settings native transport contract is off by default, requires explicit folder selection and confirms digest-bound disabled install",
      "Extensions Settings native transport contract previews the exact My Work dashboard slot distinctly from the repository slot without installing or granting",
      "Extensions Settings native transport contract permission requests are visible and never enabled; cancel and failed previews do not install",
      "Extensions Settings native transport contract explicit enable, deactivate and confirmed uninstall consume authoritative returned state",
      "Extensions Settings native transport contract keeps the exact pending mutation identity and waits for authoritative error refresh before another write",
      "Remote extension source consent validates exact remote lock bindings and refuses invalid previews",
      "Remote extension source consent requires explicit network preview and exact second consent for https://github.com/fixture/review",
      "Remote extension source consent requires explicit network preview and exact second consent for npm:@fixture/review@1.0.0",
      "Remote extension source consent discards canceled late native receipt without installing or reopening",
      "Remote extension source consent requires a new explicit preview after a rejected installation",
      "Installed snapshot conflict preview keeps exact package and provenance identity separate from same-ID conflicts",
      "Installed snapshot conflict preview offers update only for strictly newer declarative snapshots within the same source family",
      "Installed snapshot conflict preview local update displays both exact snapshots and sends a single disabled replacement",
      "Installed snapshot conflict preview remote update consumes exact source token and old lock without repeat acquisition",
      "Installed snapshot conflict preview stale open update cannot retarget a replaced old snapshot or fall back to fresh install",
      "Installed snapshot conflict preview already-installed local snapshot has exact identity and View installed, never repeats install or modifies enable state",
      "Installed snapshot conflict preview remote same-ID conflict with different locked origin is displayed and canceled on View installed, not uninstalled or replaced",
      "Installed snapshot conflict preview blocks an open preview while registry revalidation is pending/failed and reclassifies a newly installed ID after retry",
      "Versioned separate Harness descriptors in actual Extensions Settings preserves a native-marked retired descriptor for exact removal only, without exposing capabilities or blocking other installs",
      "Versioned separate Harness descriptors in actual Extensions Settings refuses a retired descriptor masquerading as a directory preview",
      "Versioned separate Harness descriptors in actual Extensions Settings installs an exact local v2 descriptor, stays disabled across Developer Mode off, and uninstalls exact version/digest",
      "Versioned separate Harness descriptors in actual Extensions Settings installs https://github.com/fixture/review metadata only after the exact remote source lock consent",
      "Versioned separate Harness descriptors in actual Extensions Settings installs npm:@fixture/review@1.0.0 metadata only after the exact remote source lock consent",
      "Versioned separate Harness descriptors in actual Extensions Settings isolates downgrade collisions, corrupt descriptor status, and never mounts into legacy contributions",
      "Versioned separate Harness descriptors in actual Extensions Settings rejects spoofed descriptor grants, endpoints, versions, capability IDs and v1 mixing",
      "previews a structured view with native controls but all package navigation buttons disabled before installation"
    ]
  },
  "pi-observation-panel.test.tsx": {
    "passed": [
      "Native Pi executable observation shows the Pi control only in Preview with a complete closed host catalog",
      "Native Pi executable observation accepts only closed metadata and rejects malformed or elevated claims",
      "Native Pi executable observation invokes only no-input native routes and never offers execution"
    ],
    "skipped": []
  }
});
export const PI_COMMON_NAMES=Object.freeze([
  "extensions::broker::harness_selection::pi_observation::tests::pi_observation_exact_held_bytes_no_package_or_provider_identity",
  "extensions::broker::harness_selection::pi_observation::tests::pi_observation_same_bytes_replacement_and_tamper_retire_permanently",
  "extensions::broker::harness_selection::pi_observation::tests::pi_observation_denies_relative_hardlink_and_redirected_path",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_abort_ack_is_not_terminal_both_orders_need_same_session_idle",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_foreign_identity_run_abort_and_duplicate_never_advance",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_natural_terminal_requires_started_ack_settled_and_idle",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_unknown_queue_gap_and_revocation_retire_without_terminal",
  "extensions::broker::harness_selection::host_context::pi_selection::tests::pi_selection_real_local_checkout_file_observation_revocation_and_stale_receipt",
  "extensions::broker::harness_selection::host_context::pi_selection::tests::pi_selection_native_decision_cannot_rebind_or_survive_file_mutation",
  "diagnostics::tests::extension_manager_diagnostics_are_fixed_codes_only"
]);
export const PI_LINUX_NAMES=Object.freeze([]);
export const PI_WINDOWS_NAMES=Object.freeze([]);
export const PI_MAC_NAMES=Object.freeze([]);
export const GUARDS=Object.freeze(["scripts/plugin-signed-enrollment-pi-observation-scope.mjs","scripts/plugin-signed-enrollment-pi-observation-scope.test.mjs"]);
export const PINS=Object.freeze({...TRUST_PINS,...PI_PINS,...WORKFLOW_PINS});
const paths=Object.keys(PINS).concat(GUARDS).sort();
const need=(x,label)=>{if(!x)throw Error(MODE+":"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
export const NATIVE_COUNTS=Object.freeze({linux:25,windows:25,"macos-intel":25});
export function nativeRoster(platform){
  need(Object.hasOwn(NATIVE_COUNTS,platform),"unsupported platform");
  const additional=platform==="linux"?PI_LINUX_NAMES:platform==="windows"?PI_WINDOWS_NAMES:PI_MAC_NAMES;
  const names=[...ENROLLMENT_NAMES,...LEGACY_NAMES,...PROVENANCE_NAMES,...PI_COMMON_NAMES,...additional];
  eq(ENROLLMENT_NAMES.length,7,"Enrollment exact tests");eq(LEGACY_NAMES.length,6,"Invocation exact tests");
  eq(PROVENANCE_NAMES.length,2,"Direct provenance tests");
  eq(names.length,NATIVE_COUNTS[platform],"platform count");eq(new Set(names).size,names.length,"native uniqueness");
  return names;
}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({
    GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",
    GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",
    GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"
  }))eq(e[k],v,k);
  need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"source shape");
  eq(o.head,e.GITHUB_SHA,"head");eq(o.head,e.GITHUB_WORKFLOW_SHA,"workflow source");
  eq(o.parent,REVIEWED_GROUP,"direct reviewed group parent");eq(o.parentTree,REVIEWED_GROUP_TREE,"reviewed group tree");
  eq(o.reviewedParent,PARENT,"original reviewed parent");eq(o.reviewedParentTree,PARENT_TREE,"original parent tree");
  eq(sorted(o.repairPaths),sorted(Object.keys(REVIEWED_REPAIR_PINS)),"exact correction paths");
  for(const [p,pin] of Object.entries(REVIEWED_REPAIR_PINS))eq(o.reviewedRepairEntries[p],pin,"reviewed old "+p);
  eq(o.repairSourceOnly,true,"exact Manager import correction");
  eq(o.dirty,"","tracked clean");eq(sorted(o.paths),paths,"exact changed paths");
  eq(Object.keys(TRUST_PINS).length,4,"Trust paths");eq(Object.keys(PI_PINS).length,17,"Pi paths");
  eq(paths.length,24,"total paths");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const [p,pin] of Object.entries(UNCHANGED))eq(o.unchanged[p],pin,p);
  for(const p of GUARDS)need(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,"guard mode");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:REVIEWED_GROUP,parentTree:REVIEWED_GROUP_TREE,originalParentSha:PARENT,originalParentTree:PARENT_TREE,
    correction:"tauri Manager trait import only",
    expectedNative:{linux:nativeRoster("linux").length,windows:nativeRoster("windows").length,macosIntel:nativeRoster("macos-intel").length},
    enrollmentTests:7,legacyInvocation:6,directProvenance:2,frontendTests:18,frontendExplicitlyExcluded:26,nativeLibraryBuilds:3,
    appPackageBuilds:0,productionAuthority:false,productionTrustConfigured:false,installedWorkerLaunch:false,providerLaunch:false,
    installedSandboxVerified:false,formalE2EAdmission:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  g("diff","--check",PARENT,"HEAD");
  const diff=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  const repair=execFileSync("git",["diff","--no-renames","--name-only","-z",REVIEWED_GROUP,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  const repairSourceOnly=()=>{
    const old=execFileSync("git",["show",REVIEWED_GROUP+":"+REPAIR_SOURCE],{cwd,encoding:"utf8"});
    const next=execFileSync("git",["show","HEAD:"+REPAIR_SOURCE],{cwd,encoding:"utf8"});
    return old.split(REPAIR_OLD_IMPORT).length===2&&old.replace(REPAIR_OLD_IMPORT,REPAIR_NEW_IMPORT)===next;
  };
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",REVIEWED_GROUP+"^{tree}"),reviewedParent:g("show","-s","--format=%P",REVIEWED_GROUP),reviewedParentTree:g("rev-parse",PARENT+"^{tree}"),repairPaths:repair,reviewedRepairEntries:Object.fromEntries(Object.keys(REVIEWED_REPAIR_PINS).map(p=>[p,g("ls-tree",REVIEWED_GROUP,"--",p)])),repairSourceOnly:repairSourceOnly(),dirty:g("status","--porcelain","--untracked-files=no"),paths:diff,
    entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("ls-tree","HEAD","--",p)]))},e);
}
export function validateNative(platform,raw){
  const names=nativeRoster(platform),count=names.length,rows=raw.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
  eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running "+count+" tests"],"one native libtest");
  const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),"native exact summary");
  return {platform,passed:count,names,enrollmentTests:7,legacyInvocation:6,directProvenance:2,
    piObservationTests:count-15,productionAuthority:false,productionTrustConfigured:false,installedWorkerLaunch:false,providerLaunch:false,installedSandboxVerified:false,packageBuild:false};
}
export function validateFrontend(report,app,test){
  for(const [k,v] of Object.entries({success:true,numTotalTests:44,numPassedTests:18,numFailedTests:0,numPendingTests:26,numTodoTests:0}))eq(report[k],v,k);
  eq(report.testResults.length,2,"suite count");
  const seen=[];
  for(const f of report.testResults){
    const name=f.name.replaceAll("\\","/").split("/").pop();
    seen.push(name);need(Object.hasOwn(COMPONENT_ROSTER,name),"foreign suite");
    eq(f.status,"passed","suite state");
    const expected=COMPONENT_ROSTER[name];
    eq(f.assertionResults.length,expected.passed.length+expected.skipped.length,"exact suite total");
    need(f.assertionResults.every(t=>["passed","skipped"].includes(t.status)&&t.failureMessages.length===0),"test statuses");
    for(const status of ["passed","skipped"])eq(sorted(f.assertionResults.filter(t=>t.status===status).map(t=>t.fullName)),sorted(expected[status]),"exact frontend "+status+" titles");
  }
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"frontend suite roster");
  eq(app.trim(),"Application TypeScript: PASS","app strict TSC");
  eq(test.trim(),"Test TypeScript: PASS","test strict TSC");
  return {frontendTests:18,frontendExplicitlyExcluded:26,frontendSuites:2,previewObservationOnly:true,providerExecutionAuthorized:false,installedWorkerExecution:false,productionAuthority:false,appPackageBuild:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv[2]==="frontend"){need(process.argv.length===6,"frontend args");const [report,app,test]=process.argv.slice(3).map(p=>readFileSync(p,"utf8"));console.log(JSON.stringify(validateFrontend(JSON.parse(report),app,test),null,2));}
  else{need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
