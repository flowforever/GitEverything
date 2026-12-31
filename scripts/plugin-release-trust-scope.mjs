// Exact private release trust contract; production acquisition remains unavailable.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {createHash} from "node:crypto";
export const BASE="84380056c2e35a06d44254ae55e4af8fa7fb2d58";
export const TREE="209df93b03c00d189d5a4dc8261d84b3c1fceae4";
export const MODE="installed-release-trust";
export const GUARD="scripts/plugin-release-trust-scope.mjs";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob b9dc82c426d23354c4786bcce4f22d115fe0a8d8\t.github/workflows/e2e-regression.yml",
  "src-tauri/src/extensions/broker/worker-deployment-authentication.md": "100644 blob aa75cdadb2413247b57c79ef2f69f5c67fdb96b4\tsrc-tauri/src/extensions/broker/worker-deployment-authentication.md",
  "src-tauri/src/extensions/broker/worker_provenance.rs": "100644 blob 433172d67e181f8022f1c19fac62696d35174126\tsrc-tauri/src/extensions/broker/worker_provenance.rs",
  "src-tauri/src/extensions/broker/worker_provenance/release_trust.rs": "100644 blob c905196bd38b6538661cc92ad1f3bb8043aeb82a\tsrc-tauri/src/extensions/broker/worker_provenance/release_trust.rs",
  "scripts/plugin-release-trust-scope.test.mjs": "100644 blob 20f5149685655a93bb61a6f0234318966502be02\tscripts/plugin-release-trust-scope.test.mjs"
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
  "packages/plugin-api": "040000 tree 73aaa22c0048d3665503d0a5c83e340ff9b77c95\tpackages/plugin-api",
  "packages/plugin-sdk": "040000 tree 6207e63fe780dcff5435ccce2a0dd04e30f379dd\tpackages/plugin-sdk",
  "packages/plugin-cli": "040000 tree 97ea1e57612370e2530984ad8fea95306f6f719c\tpackages/plugin-cli",
  "src-tauri/src/extensions/broker/worker_activation/executable.rs": "100644 blob 1042b476ad159d4893e692d1da201b7a3f0f1643\tsrc-tauri/src/extensions/broker/worker_activation/executable.rs",
  "src-tauri/src/extensions/broker/worker_activation/executable/invocation.rs": "100644 blob 43d6d9d549623e2122c4a3b604d37300b765f32a\tsrc-tauri/src/extensions/broker/worker_activation/executable/invocation.rs",
  "src-tauri/src/extensions/broker/worker_activation/executable/invocation.md": "100644 blob e274821b479fda21278a4dac55d9b3b7d58acf6b\tsrc-tauri/src/extensions/broker/worker_activation/executable/invocation.md",
  "src-tauri/src/extensions/broker/worker_activation/executable/enrollment.rs": "100644 blob 7447005d93c2cb2f01691a5956efb258bca011d8\tsrc-tauri/src/extensions/broker/worker_activation/executable/enrollment.rs",
  "src-tauri/src/extensions/broker/worker_activation/executable/enrollment.md": "100644 blob 40850082b923cd291ec90fb365763e513ff4211d\tsrc-tauri/src/extensions/broker/worker_activation/executable/enrollment.md",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.rs": "100644 blob 424978315f98d5b2f836ee387f2294fd92de24b3\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.rs",
  "scripts/plugin-signed-enrollment-pi-observation-scope.mjs": "100644 blob e52be13e3372ac3765674c6ce054c019776b4d56\tscripts/plugin-signed-enrollment-pi-observation-scope.mjs",
  "scripts/plugin-theme-sdk-scope.mjs": "100644 blob a119b70416804c61fd46c5646feb25504ba68371\tscripts/plugin-theme-sdk-scope.mjs",
  "scripts/plugin-theme-sdk-scope.test.mjs": "100644 blob 6da1575086c9804b89a1fbff6fc8a7004efc7423\tscripts/plugin-theme-sdk-scope.test.mjs",
  "scripts/plugin-operation-consent-scope.mjs": "100644 blob 903cd8673b617092dded57b1da7c17fbd2fe9a33\tscripts/plugin-operation-consent-scope.mjs",
  "scripts/plugin-operation-consent-scope.test.mjs": "100644 blob 87a49967e122aeff55b854a11f6ae7a3be8225d6\tscripts/plugin-operation-consent-scope.test.mjs"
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
const NEW_LINUX=Object.freeze([
  "extensions::broker::worker_activation::executable::enrollment::tests::execution_signed_exact_enrollment_and_intent_never_grants_launch",
  "extensions::broker::worker_activation::executable::enrollment::tests::execution_consent_denies_wrong_domain_nonce_or_issuer_and_bad_bounds",
  "extensions::broker::worker_activation::executable::enrollment::tests::execution_consent_rechecks_current_target_input_registry_and_expiry",
  "extensions::broker::worker_activation::executable::enrollment::tests::execution_consent_denies_substituted_identical_worker_and_held_mutation"
]);
const NEW_DENIAL=Object.freeze(["extensions::broker::worker_activation::executable::enrollment::tests::execution_consent_non_linux_x86_64_denies_even_signed_enrollment"]);
const NEW_TRUST=Object.freeze([
  "extensions::broker::worker_provenance::release_trust::tests::release_trust_signed_policy_joins_real_held_receipt_without_launch",
  "extensions::broker::worker_provenance::release_trust::tests::release_trust_refuses_wrong_anchor_unknown_duplicate_and_install_identity",
  "extensions::broker::worker_provenance::release_trust::tests::release_trust_revocation_and_sequence_retire_old_candidate_and_prevent_rollback",
  "extensions::broker::worker_provenance::release_trust::tests::release_trust_expired_future_and_backward_clock_never_resume_old_policy",
  "extensions::broker::worker_provenance::release_trust::tests::release_trust_independent_local_owner_lease_rechecks_owner_and_policy_generation",
  "extensions::broker::worker_provenance::release_trust::tests::release_trust_zero_role_keys_denied_and_sticky_retired_keys_never_become_owner",
  "extensions::broker::worker_provenance::release_trust::tests::release_trust_role_history_capacity_retires_without_eviction_or_old_lease"
]);
const OLD_WORKFLOW_SHA="af594347a7ff259277df68af3957008c9a2febb06060d632fff5c594588ade63";
const NEW_WORKFLOW_SHA="4ad2053307cf6590410c7916cf84aea04321070ea71d61a390c26fa94a85dcb2";
export const EXPECTED=Object.freeze({linux:26,windows:23,"macos-intel":23});
export const ENV=Object.freeze({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"});
const need=(x,label)=>{if(!x)throw Error(MODE+":"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
const sha=b=>createHash("sha256").update(b).digest("hex");
export function nativeRoster(platform){
 need(Object.hasOwn(EXPECTED,platform),"unsupported platform");
 const names=[...ENROLLMENT_NAMES,...LEGACY_NAMES,...PROVENANCE_NAMES,...(platform==="linux"?NEW_LINUX:NEW_DENIAL),...NEW_TRUST];
 eq(ENROLLMENT_NAMES.length,7,"exact enrollment regression count");eq(LEGACY_NAMES.length,6,"exact invocation regression count");eq(PROVENANCE_NAMES.length,2,"exact provenance regression count");
 eq(NEW_TRUST.length,7,"new release trust test count");eq(names.length,EXPECTED[platform],"platform count");eq(new Set(names).size,names.length,"unique tests");return names;
}
export function validateNative(platform,raw){
 const names=nativeRoster(platform),count=names.length,rows=raw.replaceAll("\r","").split("\n");
 eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
 eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running "+count+" tests"],"one libtest");
 const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),"native exact summary");
 return {platform,passed:count,names,operationConsentTests:platform==="linux"?4:1,existingRegressionTests:platform==="linux"?19:16,releaseTrustTests:7,enrollmentTests:7,legacyInvocation:6,directProvenance:2,productionAuthority:false,productionTrustConfigured:false,installedWorkerLaunch:false,providerLaunch:false,executionAuthorized:false,packageBuild:false,formalE2EAdmission:false};
}
export function validateScope(o,e){
 for(const [k,v] of Object.entries(ENV))eq(e[k],v,k);
 need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"source shape");
 eq(o.head,e.GITHUB_SHA,"head");eq(o.head,e.GITHUB_WORKFLOW_SHA,"workflow head");eq(o.parent,BASE,"sole exact direct base");eq(o.parentTree,TREE,"actual original base tree");eq(o.dirty,"","clean tracked source");
 eq(sorted(o.paths),sorted([...Object.keys(PINS),GUARD]),"exact changed paths");
 for(const [p,v] of Object.entries(PINS))eq(o.entries[p],v,"byte pin "+p);
 for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged security or build input "+p);
 need(/^100644 blob [a-f0-9]{40}\t/.test(o.entries[GUARD]??"")&&o.entries[GUARD].split("\t")[1]===GUARD,"guard regular mode");
 return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:BASE,parentTree:TREE,originalBaseTree:TREE,expectedNative:EXPECTED,existingRegressionTests:{linux:19,windows:16,"macos-intel":16},releaseTrustTests:7,operationConsentTests:{linux:4,windows:1,"macos-intel":1},frontendTests:0,sdkTests:0,appPackageBuilds:0,nativeLibraryBuilds:3,providerLaunch:false,installedWorkerLaunch:false,executionAuthorized:false,productionAuthority:false,formalE2EAdmission:false,published:false};
}
function jobs(raw){const tail=raw.split("\njobs:\n");eq(tail.length,2,"workflow jobs root");return Object.fromEntries([...tail[1].matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:|(?![\s\S]))/gm)].map(m=>[m[1],m[0].trimEnd()]));}
export function validateWorkflow(old,current){
 eq(sha(old),OLD_WORKFLOW_SHA,"exact prior workflow bytes");eq(sha(current),NEW_WORKFLOW_SHA,"exact reviewed workflow bytes");
 const before=jobs(old),after=jobs(current);eq(Object.keys(after).length,Object.keys(before).length+2,"job count");
 const gate="plugin-platform-compile-gate",priorResult="plugin-platform-forward-result",native="plugin-platform-forward-release-trust",aggregate=native+"-result";
 for(const n of Object.keys(before))if(n!==gate&&n!==priorResult)eq(after[n],before[n],"unchanged job "+n);
 eq(sorted(Object.keys(after)),sorted([...Object.keys(before),native,aggregate]),"new native and aggregate only");
 const nativeText=current.slice(current.indexOf("  "+native+":\n"),current.indexOf("  "+aggregate+":\n"));
 eq((nativeText.match(/cargo \+1\.98\.0 test --locked --manifest-path src-tauri\/Cargo\.toml --lib --jobs 2 -- --exact --test-threads=1/g)||[]).length,1,"one locked libtest");
 need(nativeText.includes("shared-key: plugin-platform-compile-retry-native-v1")&&nativeText.includes("cache-targets: true")&&!/cargo build|tauri build|pnpm build|worker-launch|provider-launch/.test(nativeText),"native library only");
 const aggregateText=current.slice(current.indexOf("  "+aggregate+":\n"));
 const older=Object.keys(before).filter(n=>n.startsWith("plugin-platform-")&&n!==gate);
 eq((aggregateText.match(/test "\$OLD_\d+" = skipped/g)||[]).length,older.length,"all prior lanes skipped");
 need(older.every(n=>aggregateText.includes("needs."+n+".result"))&&aggregateText.includes('test "$TRUST_NATIVE" = success'),"old lane exact results");
 return {jobsBefore:Object.keys(before).length,jobsAfter:Object.keys(after).length,priorPluginLanesSkipped:older.length};
}
export function readScope(e=process.env,cwd=process.cwd()){
 const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
 const raw=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"});
 g("diff","--check",BASE,"HEAD");const paths=g("diff","--no-renames","--name-only",BASE,"HEAD").split("\n").filter(Boolean);
 validateWorkflow(raw("show",BASE+":.github/workflows/e2e-regression.yml"),raw("show","HEAD:.github/workflows/e2e-regression.yml"));
 return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",BASE+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("ls-tree","HEAD","--",p)]))},e);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
