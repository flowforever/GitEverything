// Exact forward closed Pi readiness and fixed synthetic Linux Worker transport only.
// No installed worker, provider activation, package build, or E2E admission.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
export const PARENT="0eccffdad0444b8ea8cdcf03772818c348cb6cff";
export const PARENT_TREE="0c195dc59927f3ab98346c8fbad3faef1099d410";
export const MODE="pi-preview-worker-generation";
export const PI_PINS=Object.freeze({
  "changelog.d/changed-pi-preview-readiness.md": "100644 blob 14bd1a3361fc5cb31ca6ce986dfcb8942152bdf0\tchangelog.d/changed-pi-preview-readiness.md",
  "src-tauri/src/extensions/broker/harness_selection/host_context/live_target.rs": "100644 blob 8787d0d88d519dab72e8d2d6d7b68f6df5bc0f03\tsrc-tauri/src/extensions/broker/harness_selection/host_context/live_target.rs",
  "src-tauri/src/extensions/curated_harness.rs": "100644 blob 111a7df13491cfe646d0f3097f66ea7067d3a71b\tsrc-tauri/src/extensions/curated_harness.rs",
  "src-tauri/src/extensions/registry.rs": "100644 blob f88ce4be2f999e200a9d858cb6474dffd4596bf3\tsrc-tauri/src/extensions/registry.rs",
  "src/features/extensions/CuratedHarnessPanel.tsx": "100644 blob 99055c7c99d7e02f1f53effae8ae832bf837826b\tsrc/features/extensions/CuratedHarnessPanel.tsx",
  "src/features/extensions/curated-harness.md": "100644 blob a4f2795b8aebc4677a817a36d4d748599e2bcd6c\tsrc/features/extensions/curated-harness.md",
  "src/features/extensions/local-companion-context.md": "100644 blob ecce3fe4be40e2a7b4d9c9565970e84b2ecb20e1\tsrc/features/extensions/local-companion-context.md",
  "src/features/help/content.ts": "100644 blob 31f96b686e04906255165887e3471a936126783e\tsrc/features/help/content.ts",
  "src/lib/i18n/zh-CN.ts": "100644 blob d8189877e43e9704bd0178a70909da19f75e3b27\tsrc/lib/i18n/zh-CN.ts",
  "src/test/extensions-settings.test.tsx": "100644 blob be06a2a287057eb46e2e8938ab423542677dc66b\tsrc/test/extensions-settings.test.tsx",
  "user-manual/en/settings.md": "100644 blob e4d68ef7dce350cc5ff09fe189e58ed34ddac403\tuser-manual/en/settings.md",
  "user-manual/zh-CN/settings.md": "100644 blob bb2caa311ef5628169a89e3742ef3c1f4a70089a\tuser-manual/zh-CN/settings.md"
});
export const WORKER_PINS=Object.freeze({
  "src-tauri/src/extensions/broker/worker_provenance.rs": "100644 blob 7913077d2dc304138f0e578985fe25f3c107baad\tsrc-tauri/src/extensions/broker/worker_provenance.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.md": "100644 blob 208d7afa6cb795502600e166ff036cdb5c985c1e\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.md",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.rs": "100644 blob 424978315f98d5b2f836ee387f2294fd92de24b3\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs": "100644 blob 6f6ef3b19c9d06aa9855f0389b41cf3de551648d\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor.rs": "100644 blob c7a71c303e4b14440ac4ad8696df208bb17bd58d\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor/transport.rs": "100644 blob 2a31f613c4bf5644630b74ce7e3533f67d1c4169\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor/transport.rs"
});
export const WORKFLOW_PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob fa32e1c1895331de703aa7ca631b7f9ec0a68045\t.github/workflows/e2e-regression.yml"
});
export const UNCHANGED=Object.freeze({
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/tauri.conf.json": "9b674eb6f396bbba9ad5193ef4ce1b26a79cba15",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  ".node-version": "a45fd52cc5891570d6299fab38643103c3955474",
  "plugin-host": "fa41d82cfaffc053ccc64d2d4806e2a8dfa1470c",
  "packages/plugin-api": "f0d26e050339f34ea342911cd4dbb61c1023fc49",
  "packages/plugin-sdk": "fb7845d6c8084e3d068c82ddfa410856696fd72d",
  "packages/plugin-cli": "97ea1e57612370e2530984ad8fea95306f6f719c",
  "scripts/plugin-status-worker-budget-scope.mjs": "da508fb71b4fbb965473c1d4dca81d8a5169632a"
});
export const PI_NAMES=Object.freeze([
  "extensions::broker::harness_selection::host_context::live_target::tests::live_target_native_exact_linked_checkout_commit_and_generation_revocation",
  "extensions::broker::harness_selection::host_context::live_target::tests::live_target_native_window_expiry_replay_and_packaged_origin_guards",
  "extensions::broker::harness_selection::host_context::live_target::tests::live_target_nonroot_path_and_same_path_replacement_denied",
  "extensions::broker::harness_selection::host_context::live_target::tests::live_target_observation_retired_before_replacement_never_updates_successor",
  "extensions::broker::harness_selection::host_context::live_target::tests::live_target_observation_expiry_invalidates_generation_without_provider_terminal",
  "extensions::curated_harness::tests::curated_dispatch_refuses_every_non_host_identity_and_unverified_host_profile",
  "extensions::registry::tests::curated_harness_state_is_host_owned_and_never_enabled_by_declarative_registry"
]);
export const WORKER_NAMES=Object.freeze([
  "extensions::broker::worker_provenance::linux_image::static_elf::tests::static_image_shape_exact_arch_and_no_loader",
  "extensions::broker::worker_provenance::linux_image::static_elf::tests::static_image_shape_rejects_bounds_overflow_entry_and_missing_stack",
  "extensions::broker::worker_provenance::linux_image::static_elf::tests::static_image_shape_rejects_loader_dynamic_pie_wx_and_exec_stack",
  "extensions::broker::worker_provenance::linux_image::supervisor::tests::pidfd_supervisor_cancel_before_consumed_exit_cannot_be_natural_success",
  "extensions::broker::worker_provenance::linux_image::supervisor::tests::pidfd_supervisor_exact_cancel_reap_and_foreign_child_remains_live",
  "extensions::broker::worker_provenance::linux_image::supervisor::tests::pidfd_supervisor_pending_budget_then_deadline_kills_and_reaps",
  "extensions::broker::worker_provenance::linux_image::supervisor::transport::tests::transport_eof_without_reap_and_reap_without_eof_never_deliver",
  "extensions::broker::worker_provenance::linux_image::supervisor::transport::tests::transport_full_bound_exact_half_close_natural_reap_and_take_once",
  "extensions::broker::worker_provenance::linux_image::supervisor::transport::tests::transport_rejects_oversize_failed_exit_and_early_response",
  "extensions::broker::worker_provenance::linux_image::supervisor::transport::tests::transport_shut_peer_send_is_signal_safe_and_cloexec_pair",
  "extensions::broker::worker_provenance::linux_image::supervisor::transport::tests::transport_timeout_cancel_and_invalid_request_never_publish_partial_bytes",
  "extensions::broker::worker_provenance::linux_image::supervisor::transport::tests::transport_tiny_request_rejects_synchronously_prewritten_peer_response",
  "extensions::broker::worker_provenance::tests::actual_header_arch_and_platform_cannot_be_overridden_by_matching_synthetic_hash",
  "extensions::broker::worker_provenance::tests::final_symlink_and_redirected_worker_parent_are_denied_even_for_exact_bytes",
  "extensions::broker::worker_provenance::tests::manifest_digest_and_all_version_identity_protocol_target_bindings_fail_closed",
  "extensions::broker::worker_provenance::tests::metadata_cannot_select_traversal_absolute_paths_or_another_worker_or_wrong_bytes",
  "extensions::broker::worker_provenance::tests::production_provenance_always_denied_without_authenticated_platform_deployment",
  "extensions::broker::worker_provenance::tests::retained_file_identity_rejects_same_path_same_bytes_replacement",
  "extensions::broker::worker_provenance::tests::retained_file_recheck_rejects_in_place_mutation_and_hardlinks",
  "extensions::broker::worker_provenance::tests::sealed_linux_authenticated_image_has_exact_bytes_and_kernel_write_denial",
  "extensions::broker::worker_provenance::tests::sealed_linux_noexec_probe_denies_exec_bit_and_byte_mutation",
  "extensions::broker::worker_provenance::tests::sealed_linux_private_transport_requires_static_profile_and_rechecks_source",
  "extensions::broker::worker_provenance::tests::sealed_linux_stage_rejects_replacement_and_recheck_retires_stale_source",
  "extensions::broker::worker_provenance::tests::sealed_linux_static_profile_denies_authenticated_header_only_and_retires",
  "extensions::broker::worker_provenance::tests::signed_deployment_context_replay_and_mutated_worker_still_fail_closed",
  "extensions::broker::worker_provenance::tests::signed_deployment_domain_interoperability_vector_is_exact",
  "extensions::broker::worker_provenance::tests::signed_deployment_exact_synthetic_receipt_and_held_bytes_never_activate",
  "extensions::broker::worker_provenance::tests::signed_deployment_valid_signature_cannot_expand_context_or_inject_schema",
  "extensions::broker::worker_provenance::tests::signed_deployment_wrong_key_tampered_bytes_domain_and_signature_size_deny",
  "extensions::broker::worker_provenance::tests::synthetic_exact_metadata_header_digest_path_and_retained_file_verify_without_execution"
]);
export const COMPONENT_ROSTER=Object.freeze({
  "agent-defaults.test.ts": [
    "new conversation defaults keeps the CLI defaults when no harness preference was saved",
    "new conversation defaults normalizes unhealed values without discarding a valid sibling field",
    "new conversation defaults resolves only the selected harness's model and effort",
    "new conversation defaults returns independent values without modifying saved defaults"
  ],
  "agent-harness-native-route.test.ts": [
    "trusted opt-in existing native Harness route Review captures every IPC field and original callback before delayed identity validation",
    "trusted opt-in existing native Harness route Session deep-copies every IPC field and nested MCP/image payload before delayed identity validation",
    "trusted opt-in existing native Harness route active Codex metadata is passive: exact approval cannot invoke reusable-id control",
    "trusted opt-in existing native Harness route existing explicit legacy control commands retain their exact IPC shape",
    "trusted opt-in existing native Harness route legacy Review without opt-in uses one original invocation and no new identity read",
    "trusted opt-in existing native Harness route one opt-in real Review entry observes exact native event and known cost, never prompt or raw transcript",
    "trusted opt-in existing native Harness route stale active scope or wrong account/ref never reaches native control and legacy user event still delivers",
    "trusted opt-in existing native Harness route wrong checkout, provider, expired grant and same-route concurrent use cannot start a second native invocation"
  ],
  "agent-harness-preview.test.ts": [
    "Agent Harness preview contract binds message approval to an exact draft digest and keeps private host extras out of adapter-visible identity",
    "Agent Harness preview contract cancel receipt is not terminal; exact idempotency and actual terminal prevent late old-run events",
    "Agent Harness preview contract exact two sessions don't cross-talk; duplicates, sequence gaps, stale events and reconnect require exact cursor",
    "Agent Harness preview contract exposes bounded edit signals, never Git-confirmed by adapter, and fails closed at connection memory budget",
    "Agent Harness preview contract host authorization intersects capabilities and refuses transport/account/repo/worktree/generation mismatches",
    "Agent Harness preview contract no agent event can authorize an arbitrary path, operation or reconnect after revoke/expiry",
    "Agent Harness preview contract runs identical language-neutral synthetic JSONL reference trace without launching backend or claiming external sessions",
    "Agent Harness preview contract separate authenticated account/worktree connections cannot reuse session IDs or late event authority",
    "Agent Harness preview contract strict UTF-8 JSONL accepts chunked frames and refuses malformed/ambiguous/truncated input",
    "Agent Harness preview contract usage retains missing fields and separates estimated snapshots, request attempts and subagent availability",
    "existing native Hook read-only adapter normalizes exact native Hook snapshot, avoids usage/session state inference, rejects foreign checkout and ambiguous duplicate",
    "existing native Hook read-only adapter only claimed metadata supported; absent OpenCode/Pi integration not misrepresented",
    "existing native Hook read-only adapter real existing production invoke route reads only exact scoped repository and revalidates identity",
    "passive existing native run channel adapter Claude reported cost remains reported; wrong run, wrong identity, cancellation ack, and revoked preview cannot affect another turn",
    "passive existing native run channel adapter observes the actual existing channel gate, native session ID and terminal only; no raw transcript or cost invention"
  ],
  "agent-provider-adapter.test.tsx": [
    "fixed host agent provider contribution does not admit installed-manifest or arbitrary external adapter choices",
    "fixed host agent provider contribution retains default priority and only selected per-provider run defaults",
    "fixed host agent provider contribution shares the exact existing CLI identities, display labels and Core provider mapping",
    "fixed host agent provider contribution uses the actual shared picker without probing agents or inventing plugin choices"
  ],
  "agent-session-metadata.test.tsx": [
    "host-owned neutral agent session display metadata keeps the actual Core display vocabulary and precedence for claude",
    "host-owned neutral agent session display metadata keeps the actual Core display vocabulary and precedence for codex",
    "host-owned neutral agent session display metadata keeps the actual Core display vocabulary and precedence for copilot",
    "host-owned neutral agent session display metadata keeps the actual Core display vocabulary and precedence for opencode",
    "host-owned neutral agent session display metadata projects only fixed metadata and denies plugin context, native activity, attachment and execution",
    "host-owned neutral agent session display metadata runs the actual production indicator for Codex and OpenCode with no raw transcript exposure or invocation"
  ],
  "agent-turn-lifecycle-adapter.test.ts": [
    "host-owned native turn lifecycle presentation actual Session failure retains partial text without checkpoint or rebinding",
    "host-owned native turn lifecycle presentation actual existing Session send projects claude native callback and awaits its own checkpoint",
    "host-owned native turn lifecycle presentation actual existing Session send projects codex native callback and awaits its own checkpoint",
    "host-owned native turn lifecycle presentation actual existing Session send projects opencode native callback and awaits its own checkpoint",
    "host-owned native turn lifecycle presentation actual late cancelled turn cannot rebind or finish the replacement turn",
    "host-owned native turn lifecycle presentation preserves explicit terminal policies, whole message output, and unknown cost",
    "host-owned native turn lifecycle presentation shares progress and refuses to treat identity/approval/control as presentation"
  ],
  "default-harness-settings.test.tsx": [
    "default harness settings follows the CLI provider in Auto and discards model, effort, and harness edits together",
    "default harness settings keeps per-harness edits in the existing Save form and probes the model catalog only on intent",
    "default harness settings opens legacy AI Settings from the closed curated OpenCode entry without changing the saved harness",
    "default harness settings uses Claude for Auto with an HTTP provider and saves explicit CLI-default blanks"
  ],
  "extensions-settings.test.tsx": [
    "Curated native Harness catalog in actual Extensions Settings never turns Developer Mode or an enabled declarative extension into a grant",
    "Curated native Harness catalog in actual Extensions Settings presents the native closed status, explicitly navigates to legacy settings without execution",
    "Curated native Harness catalog in actual Extensions Settings refuses duplicate Pi without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses duplicate host without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses fake Pi execution grant without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses fake grant without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses foreign Pi provider without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses foreign identity without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses inexact provider without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses legacy route claim for Pi without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses no host status without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses reversed catalog without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unexpected path without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unknown runtime without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings shows the exact Pi host catalog row without an execution or saved-default action",
    "Extensions Settings native transport contract explicit enable, deactivate and confirmed uninstall consume authoritative returned state",
    "Extensions Settings native transport contract is off by default, requires explicit folder selection and confirms digest-bound disabled install",
    "Extensions Settings native transport contract keeps the exact pending mutation identity and waits for authoritative error refresh before another write",
    "Extensions Settings native transport contract permission requests are visible and never enabled; cancel and failed previews do not install",
    "Extensions Settings native transport contract previews the exact My Work dashboard slot distinctly from the repository slot without installing or granting",
    "Installed snapshot conflict preview already-installed local snapshot has exact identity and View installed, never repeats install or modifies enable state",
    "Installed snapshot conflict preview blocks an open preview while registry revalidation is pending/failed and reclassifies a newly installed ID after retry",
    "Installed snapshot conflict preview keeps exact package and provenance identity separate from same-ID conflicts",
    "Installed snapshot conflict preview local update displays both exact snapshots and sends a single disabled replacement",
    "Installed snapshot conflict preview offers update only for strictly newer declarative snapshots within the same source family",
    "Installed snapshot conflict preview remote same-ID conflict with different locked origin is displayed and canceled on View installed, not uninstalled or replaced",
    "Installed snapshot conflict preview remote update consumes exact source token and old lock without repeat acquisition",
    "Installed snapshot conflict preview stale open update cannot retarget a replaced old snapshot or fall back to fresh install",
    "Remote extension source consent discards canceled late native receipt without installing or reopening",
    "Remote extension source consent requires a new explicit preview after a rejected installation",
    "Remote extension source consent requires explicit network preview and exact second consent for https://github.com/fixture/review",
    "Remote extension source consent requires explicit network preview and exact second consent for npm:@fixture/review@1.0.0",
    "Remote extension source consent validates exact remote lock bindings and refuses invalid previews",
    "Versioned separate Harness descriptors in actual Extensions Settings installs an exact local v2 descriptor, stays disabled across Developer Mode off, and uninstalls exact version/digest",
    "Versioned separate Harness descriptors in actual Extensions Settings installs https://github.com/fixture/review metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings installs npm:@fixture/review@1.0.0 metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings isolates downgrade collisions, corrupt descriptor status, and never mounts into legacy contributions",
    "Versioned separate Harness descriptors in actual Extensions Settings preserves a native-marked retired descriptor for exact removal only, without exposing capabilities or blocking other installs",
    "Versioned separate Harness descriptors in actual Extensions Settings refuses a retired descriptor masquerading as a directory preview",
    "Versioned separate Harness descriptors in actual Extensions Settings rejects spoofed descriptor grants, endpoints, versions, capability IDs and v1 mixing",
    "previews a structured view with native controls but all package navigation buttons disabled before installation"
  ],
  "local-companion-context-panel.test.tsx": [
    "Preview local companion context asks only native no-input prepare/status/revoke and never offers connection",
    "Preview local companion context clears old prepared status on failed refresh; allows explicit revoke",
    "Preview local companion context does not apply an old in-flight response after the panel unmounts",
    "Preview local companion context mounts only in actual Preview Extensions Settings, not stable",
    "Preview local companion context rejects elevated, extra, missing, noncanonical and stale response claims"
  ],
  "local-companion-context-wire.test.tsx": [
    "uses actual Core invoke with only the three literal no-input routes in preview Extensions Settings"
  ]
});

export const PINS=Object.freeze({...PI_PINS,...WORKER_PINS,...WORKFLOW_PINS});
export const GUARDS=Object.freeze(["scripts/plugin-pi-preview-worker-generation-scope.mjs","scripts/plugin-pi-preview-worker-generation-scope.test.mjs"]);
const paths=Object.keys(PINS).concat(GUARDS).sort();
const need=(x,label)=>{if(!x)throw Error("pi-preview-worker-generation-scope:"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
export function nativeRoster(platform){
  need(["linux","windows","macos-intel"].includes(platform),"unsupported platform");
  const names=platform==="linux"?[...PI_NAMES,...WORKER_NAMES]:[...PI_NAMES];
  eq(PI_NAMES.length,7,"Pi exact tests");eq(WORKER_NAMES.length,30,"Worker exact tests");eq(new Set(names).size,names.length,"native uniqueness");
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
  eq(o.parent,PARENT,"direct parent");eq(o.parentTree,PARENT_TREE,"parent tree");eq(o.dirty,"","tracked clean");eq(sorted(o.paths),paths,"exact changed paths");
  eq(Object.keys(PI_PINS).length,12,"Pi paths");eq(Object.keys(WORKER_PINS).length,6,"Worker paths");eq(paths.length,21,"total paths");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const [p,pin] of Object.entries(UNCHANGED))eq(o.unchanged[p],pin,p);
  for(const p of GUARDS)need(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,"guard mode");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:PARENT,parentTree:PARENT_TREE,frontendTests:95,frontendSuites:10,expectedNative:{linux:nativeRoster("linux").length,windows:nativeRoster("windows").length,macosIntel:nativeRoster("macos-intel").length},nativeLibraryBuilds:3,appPackageBuilds:0,priorGroupedHistorical:{run:52328984711},productionAuthority:false,installedWorkerLaunch:false,providerLaunch:false,installedSandboxVerified:false,formalE2EAdmission:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  g("diff","--check",PARENT,"HEAD");
  const diff=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths:diff,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateNative(platform,raw){
 const names=nativeRoster(platform),count=names.length,rows=raw.replaceAll("\r","").split("\n");
 eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
 eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running "+count+" tests"],"one native libtest");
 const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),"native exact summary");
 return {platform,passed:count,names,localContextAndCuratedReadiness:PI_NAMES.length,fixedWorkerRegressionTests:platform==="linux"?WORKER_NAMES.length:0,productionAuthority:false,installedWorkerLaunch:false,providerLaunch:false,installedSandboxVerified:false,packageBuild:false};
}
export function validateFrontend(report,app,test){
 for(const [k,v] of Object.entries({success:true,numTotalTests:95,numPassedTests:95,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(report[k],v,k);
 eq(report.testResults.length,10,"suite count");const seen=[];
 for(const f of report.testResults){const name=f.name.replaceAll("\\","/").split("/").pop();seen.push(name);need(Object.hasOwn(COMPONENT_ROSTER,name),"foreign suite");eq(f.status,"passed","suite state");need(f.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),"tests passed");eq(sorted(f.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"exact frontend titles");}
 eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"frontend suite roster");
 eq(app.trim(),"Application TypeScript: PASS","app strict TSC");eq(test.trim(),"Test TypeScript: PASS","test strict TSC");
 return {frontendTests:95,frontendSuites:10,previewCatalogOnly:true,providerExecutionAuthorized:false,installedWorkerExecution:false,productionAuthority:false,appPackageBuild:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="frontend"){need(process.argv.length===6,"frontend args");const [report,app,test]=process.argv.slice(3).map(p=>readFileSync(p,"utf8"));console.log(JSON.stringify(validateFrontend(JSON.parse(report),app,test),null,2));}
 else{need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
