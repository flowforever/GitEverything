// Exact reviewed Linux static ELF, pidfd and offline reference ledger.
// Historical grouped/Pi/Worktree proofs stay historical; no production launch.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
export const PARENT="acf09d68ab5bf6a18d0f9a520816b15288d5c25f";
export const PARENT_TREE="50f7f4c21f3cfafb97bc460e155d22208e859f4c";
export const MODE="pidfd-ledger-reference";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob aaee927dd21d89618c70244cedd45391fdafd78a\t.github/workflows/e2e-regression.yml",
  "packages/plugin-sdk/HARNESS-EXCLUSIVE-PI-QUEUE-REFERENCE.md": "100644 blob 56fecd94cdffe1c68c15ebfcad1b402a04fa9e3a\tpackages/plugin-sdk/HARNESS-EXCLUSIVE-PI-QUEUE-REFERENCE.md",
  "packages/plugin-sdk/HARNESS-LIFECYCLE-REFERENCE.md": "100644 blob 80ea04d7241587aed1f230145cd6ffa385d62ec1\tpackages/plugin-sdk/HARNESS-LIFECYCLE-REFERENCE.md",
  "packages/plugin-sdk/harness-exclusive-pi-queue-reference.d.mts": "100644 blob 18094ed3a98f4223622694b1867b0b8d00490abc\tpackages/plugin-sdk/harness-exclusive-pi-queue-reference.d.mts",
  "packages/plugin-sdk/harness-exclusive-pi-queue-reference.mjs": "100644 blob 21a941dbd3951a497e7d2887399d568ac696f626\tpackages/plugin-sdk/harness-exclusive-pi-queue-reference.mjs",
  "packages/plugin-sdk/harness-exclusive-pi-queue-reference.test.mjs": "100644 blob 0044c7aeecb99625bf7a9201ce20e7da05a7f068\tpackages/plugin-sdk/harness-exclusive-pi-queue-reference.test.mjs",
  "packages/plugin-sdk/harness-exclusive-pi-queue-reference.type-test.mts": "100644 blob a253870b82ce4b2fbde65062c78290618032a556\tpackages/plugin-sdk/harness-exclusive-pi-queue-reference.type-test.mts",
  "packages/plugin-sdk/harness-exclusive-pi-queue-replay.mjs": "100644 blob 2dbb51be612a402732a740bd4d39767ff32be059\tpackages/plugin-sdk/harness-exclusive-pi-queue-replay.mjs",
  "packages/plugin-sdk/harness-lifecycle-reference.d.mts": "100644 blob 06c90d7e3b4fdeea1db03f954c700568bcbbd0d7\tpackages/plugin-sdk/harness-lifecycle-reference.d.mts",
  "packages/plugin-sdk/harness-lifecycle-reference.mjs": "100644 blob c32100a49caff7ad76e0b981ecfbe49b537fd8d3\tpackages/plugin-sdk/harness-lifecycle-reference.mjs",
  "packages/plugin-sdk/harness-lifecycle-reference.test.mjs": "100644 blob 99c55df15a54e776f8572d965d67d6001d61395d\tpackages/plugin-sdk/harness-lifecycle-reference.test.mjs",
  "packages/plugin-sdk/harness-lifecycle-reference.type-test.mts": "100644 blob db139b534bd1502f894783b8e4b7c422883648af\tpackages/plugin-sdk/harness-lifecycle-reference.type-test.mts",
  "scripts/plugin-pidfd-ledger-prior.py": "100644 blob 63f15ac73128f0f5a743e795ff7a1ea7a48528c2\tscripts/plugin-pidfd-ledger-prior.py",
  "src-tauri/src/extensions/broker/worker_provenance.rs": "100644 blob 90ad535943c64b7f991a90980e3ac31f3dc709bf\tsrc-tauri/src/extensions/broker/worker_provenance.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.md": "100644 blob 91f3963993112f578e2f8031305e474c52f9c396\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.md",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.rs": "100644 blob 61e4899764d51f2dd60b2ec242476db23add9b52\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs": "100644 blob 957c501356660abf29c191d4c0023ca59e5d43a5\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor.rs": "100644 blob 34f2899cb3da84c7aeea1287eeb52dcca89596ff\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor.rs"
});
export const UNCHANGED=Object.freeze({
  "src": "e6262b39f8d3f3e863934cbd76a1a0758717f699",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/src/extensions/broker/worker_activation": "133d219410187894940fb88f1b14e12abce04cac",
  "packages/plugin-api": "f0d26e050339f34ea342911cd4dbb61c1023fc49",
  "packages/plugin-cli": "97ea1e57612370e2530984ad8fea95306f6f719c",
  "plugin-host": "f1b69e83ed1da227c454949a9fc50719ce27d38e",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "packages/plugin-sdk/package.json": "f4a6de419354938eb789426f227de65f6f5954d1",
  "packages/plugin-sdk/pi-rpc-reference.mjs": "42dd7d2a95b9f5e2754723fb5eb0bb20e3ef6184",
  "packages/plugin-sdk/pi-official-fixture": "3456893dab03e25e8989fa908c98e392a4a89486",
  "scripts/plugin-sealed-image-pi-lifecycle-scope.mjs": "7f7ca0f756c3ef979b5366becf60be7c0942f6d1",
  "scripts/plugin-worktree-reference-consumer.py": "4eb85bc5523b0c23fb50caa6a0d036405defc71a",
  "scripts/plugin-worktree-reference-producer.py": "ee9553a13f1d170d22a4ce85ed5553d8506305b1",
  "examples/plugins/rust-worktree-status-reference": "649666312349c111fefeff405ac578b4e5e2fb8c"
});
export const NATIVE_NAMES=Object.freeze([
  "extensions::broker::worker_provenance::tests::sealed_linux_authenticated_image_has_exact_bytes_and_kernel_write_denial",
  "extensions::broker::worker_provenance::tests::sealed_linux_stage_rejects_replacement_and_recheck_retires_stale_source",
  "extensions::broker::worker_provenance::tests::sealed_linux_noexec_probe_denies_exec_bit_and_byte_mutation",
  "extensions::broker::worker_provenance::tests::sealed_linux_static_profile_denies_authenticated_header_only_and_retires",
  "extensions::broker::worker_provenance::linux_image::static_elf::tests::static_image_shape_exact_arch_and_no_loader",
  "extensions::broker::worker_provenance::linux_image::static_elf::tests::static_image_shape_rejects_loader_dynamic_pie_wx_and_exec_stack",
  "extensions::broker::worker_provenance::linux_image::static_elf::tests::static_image_shape_rejects_bounds_overflow_entry_and_missing_stack",
  "extensions::broker::worker_provenance::linux_image::supervisor::tests::pidfd_supervisor_exact_cancel_reap_and_foreign_child_remains_live",
  "extensions::broker::worker_provenance::linux_image::supervisor::tests::pidfd_supervisor_pending_budget_then_deadline_kills_and_reaps",
  "extensions::broker::worker_provenance::linux_image::supervisor::tests::pidfd_supervisor_cancel_before_consumed_exit_cannot_be_natural_success"
]);
export const SDK_NAMES=Object.freeze({
  "neutral": [
    "exact switch retires old generation, never grants successor",
    "explicit same-session resume requires fresh transport and generation",
    "cancelled switch keeps exact old binding and consumes one-shot approval",
    "unsolicited, mismatched target, malformed cancellation, wrong history deny",
    "host-bound queue read and clear preserve exact owned draft IDs and digest, no replay",
    "queue receipt cannot assert unowned, reordered, duplicate or changed draft bytes",
    "clear requires exact previous read, revision and removal receipt",
    "cancel must follow verified empty queue; receipt distinct from actual terminal",
    "actual Pi order: settlement before abort ack, then independently confirmed idle",
    "early/foreign/late cancellation or idle evidence never manufactures terminal",
    "expiry, clock regression, revocation and request replay deny exact outstanding work",
    "no capability expansion, unknown grant, generation, transport, session, or scope rejected",
    "mutable originals cannot retarget a grant or pending DTO; getters/extra keys invalid",
    "strict limits on request count, drafts, counters and identity"
  ],
  "exclusive": [
    "fresh private proof only: external or ordinary host-launched session/queue denied",
    "one affine logical writer and one outstanding exact serialized command",
    "actual Pi queue update before ack mints only after both exact facts",
    "ack before queue update remains uncommitted until matching full roster",
    "separate Pi steering/follow-up order; stable minted identities across category insertion",
    "unknown approval, changed exact text, wrong request or capability never gets command packet",
    "duplicate text/digest across distinct queue IDs is ambiguous and denied",
    "wrong, missing, duplicate, reordered, altered or autonomous roster denied",
    "wrong correlated response, handled/failed/duplicate or foreign record deny",
    "exact child/transport/session/run/generation scope on every observation",
    "neutral snapshot read is explicit, immutable and not fresh provider read/continuing grant",
    "Pi clear/cancel fail closed even after verified owned snapshot; no command output",
    "expiry/regression/revocation prevent writer and late acknowledgment",
    "immutable proof/grant, bounded input and data properties only; no raw leakage"
  ]
});
const GUARDS=["scripts/plugin-pidfd-ledger-scope.mjs","scripts/plugin-pidfd-ledger-scope.test.mjs"];
const paths=Object.keys(PINS).concat(GUARDS).sort();
const need=(x,label)=>{if(!x)throw Error("pidfd-ledger-scope:"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
const sha=v=>createHash("sha256").update(v).digest("hex");
const digest=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
export function nativeRoster(platform){eq(platform,"linux","Linux only");eq(NATIVE_NAMES.length,10,"native count");eq(new Set(NATIVE_NAMES).size,10,"native uniqueness");return [...NATIVE_NAMES];}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"sha");
  eq(o.head,e.GITHUB_SHA,"head");eq(o.parent,PARENT,"direct parent");eq(o.parentTree,PARENT_TREE,"parent tree");eq(o.dirty,"","tracked clean");eq(sorted(o.paths),paths,"exact paths");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const [p,pin] of Object.entries(UNCHANGED))eq(o.unchanged[p],pin,p);
  for(const p of GUARDS)need(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,"guard mode");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:PARENT,parentTree:PARENT_TREE,expectedLinuxNativeTests:10,expectedNewStaticCases:4,expectedNewPidfdCases:3,expectedReferenceTests:28,priorPiReplayOnly:true,nativeLibtestBuilds:1,expectedAppPackageBuilds:0,priorGroupedHistorical:{run:52304280396,artifact:18053232717,sha256:"0460692906dad84f56a3253dc07e323699f58d93521e0336ab3bb82fb35a5b76"},priorOfficialPiHistorical:{run:52289429462,artifact:18046283748,sha256:"6f24b40437f5cae9e8df31b5dca75cbb805e21ee9e76c93d35329db58f1e798e"},priorWorktreeProducerConsumerHistorical:true,productionAuthority:false,workerLaunch:false,installedSandboxVerified:false,externalInference:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();g("diff","--check",PARENT,"HEAD");
  const diff=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths:diff,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateNative(platform,raw){
  const names=nativeRoster(platform),rows=raw.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
  eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running 10 tests"],"one native libtest");
  const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&/^test result: ok\. 10 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in [0-9.]+s$/.test(end[0]),"native exact summary");
  return {platform,passed:10,names,actualStaticCases:4,actualPidfdCases:3,fixedSyntheticChildOnly:true,workerLaunch:false,productionAuthority:false,installedSandboxVerified:false,packageBuild:false};
}

export function validateTap(name,raw){
  const names=SDK_NAMES[name];need(names?.length===14,"exact SDK suite");
  const rows=raw.replaceAll("\r","").split("\n");
  eq(rows.filter(l=>/^(?:not )?ok \d+ - /.test(l)),names.map((n,i)=>"ok "+(i+1)+" - "+n),name+" exact named rows");
  for(const [key,value] of Object.entries({tests:14,suites:0,pass:14,fail:0,cancelled:0,skipped:0,todo:0}))eq(rows.filter(l=>l.startsWith("# "+key+" ")),["# "+key+" "+value],name+" "+key);
  eq(rows.filter(l=>/^1\.\./.test(l)),["1..14"],name+" exact TAP plan");
  return 14;
}
export function validateSdk(neutral,exclusive,replay,tsc){
  eq(validateTap("neutral",neutral),14,"neutral");eq(validateTap("exclusive",exclusive),14,"exclusive");
  eq(tsc.trim(),"Strict reference TypeScript: PASS","strict TSC");
  eq(replay,{sourceRawSha256:"c3efa13890142de5d599b4a3cc4f0d153bbdc51a11a1c29c5c5db297e61367b1",actualPriorPiCapture:true,offlineDeclaredIdentityOnly:true,matchedQueueCommands:2,matchedQueueObservations:2,ownedRevision:2,ownedDraftDigests:["3ac103db534d121e04c543e9fc85757e9a19a6705948836f6ad97cf07f1c0e05","f7588a06a5c5a506cf73ed56128d7cfcb06ad3b1af058ee6b7e133a1121de090"],directCleanupRevoked:true,actualNativeExclusiveWriterVerified:false,clearAuthorized:false,cancelAuthorized:false,externalInference:false,productionAuthority:false},"exact authenticated historical queue replay");
  return {neutralTests:14,exclusiveTests:14,strictTypeScript:true,priorPiArtifact:18053232717,priorPiReplay:true,piLaunch:false,workerLaunch:false,productionAuthority:false,packageBuild:false,externalInference:false,clearAuthorized:false,cancelAuthorized:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="sdk"){need(process.argv.length===7,"SDK args");const [a,b,c,d]=process.argv.slice(3).map(p=>readFileSync(p,"utf8"));console.log(JSON.stringify(validateSdk(a,b,JSON.parse(c),d),null,2));}
 else {need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
