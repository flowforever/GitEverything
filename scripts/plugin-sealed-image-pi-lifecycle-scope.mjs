// Exact reviewed Linux sealed worker image and two new official Pi lifecycle fixtures.
// Historical grouped/Pi/Worktree proofs stay historical; no production launch.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
export const PARENT="f1924b2b5791e9cf7c0064bea6fa8fa010a58808";
export const PARENT_TREE="d6811420e199678d83cc76e1ac71d473010c33ad";
export const MODE="sealed-image-pi-lifecycle";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob aa067a0414b7bbe61f6b28b094d5f5a3816b852c\t.github/workflows/e2e-regression.yml",
  "packages/plugin-sdk/pi-official-fixture/README.md": "100644 blob 455c0e1b3eb75fd2ce0cdb12652fcbfdc069a743\tpackages/plugin-sdk/pi-official-fixture/README.md",
  "packages/plugin-sdk/pi-official-fixture/lifecycle-replay.mjs": "100644 blob b6f9980666d480bcefe26e7e2209fa8a9f0e7677\tpackages/plugin-sdk/pi-official-fixture/lifecycle-replay.mjs",
  "packages/plugin-sdk/pi-official-fixture/ns-run.sh": "100644 blob 6504f349c6db36c755006b47a02d61c092b63072\tpackages/plugin-sdk/pi-official-fixture/ns-run.sh",
  "packages/plugin-sdk/pi-official-fixture/queue-probe.mjs": "100644 blob e67d75ff76e9c63af8d71712656bd96eae3ae8a8\tpackages/plugin-sdk/pi-official-fixture/queue-probe.mjs",
  "packages/plugin-sdk/pi-official-fixture/run.sh": "100644 blob 9669c566cb77cf4fceedd77f96d7a091ba13fb09\tpackages/plugin-sdk/pi-official-fixture/run.sh",
  "packages/plugin-sdk/pi-official-fixture/session-probe.mjs": "100644 blob 10120eaa209d9456aebcbc4424bf10f253fe7719\tpackages/plugin-sdk/pi-official-fixture/session-probe.mjs",
  "src-tauri/src/extensions/broker/worker_provenance.rs": "100644 blob 602ad42ded7ae2d78a155521bbf73482dd96183b\tsrc-tauri/src/extensions/broker/worker_provenance.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.md": "100644 blob a330be2446332b3e93a6c284d058287bfa78b0f8\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.md",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.rs": "100644 blob aaa9aaddbbbe7f99fa24894dd6b39293a688fa93\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.rs"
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
  "scripts/plugin-pi-official-scope.mjs": "89d47fef024ec22954c971bdd5da8e576f679a72",
  "scripts/plugin-invocation-context-update-scope.mjs": "ce4fa03418ba7ed4ca4d74ade8957a64419bbb19",
  "scripts/plugin-worktree-consumer-pins.json": "6c2728156cb0a44adcd94a65f06060d88d8a75b5",
  "scripts/plugin-worktree-reference-consumer.py": "4eb85bc5523b0c23fb50caa6a0d036405defc71a",
  "examples/plugins/rust-worktree-status-reference": "649666312349c111fefeff405ac578b4e5e2fb8c",
  "packages/plugin-sdk/pi-rpc-reference.mjs": "42dd7d2a95b9f5e2754723fb5eb0bb20e3ef6184",
  "packages/plugin-sdk/pi-official-fixture/package-lock.json": "c0f40b64cf8d39a7873ea881016f2a20c1a99e65",
  "packages/plugin-sdk/pi-official-fixture/package.json": "88d499a5ba27af089521871e103eef4f0f9c3e69",
  "packages/plugin-sdk/pi-official-fixture/stream-probe.mjs": "7c2a09510185909a7ab83194ed7bcc43904a65d0",
  "packages/plugin-sdk/pi-official-fixture/core-replay.mjs": "78f2e7c532017e468836a82cf0f72cc37db76433",
  "packages/plugin-sdk/pi-official-fixture/probe.mjs": "1fcf01f08c45ed117a27697fe93d1569f498fb4a",
  "packages/plugin-sdk/pi-official-fixture/loopback-up.c": "d8642d70b2458b3482cb3735afe3c86c48893284"
});
export const NATIVE_NAMES=Object.freeze([
  "extensions::broker::worker_provenance::tests::actual_header_arch_and_platform_cannot_be_overridden_by_matching_synthetic_hash",
  "extensions::broker::worker_provenance::tests::final_symlink_and_redirected_worker_parent_are_denied_even_for_exact_bytes",
  "extensions::broker::worker_provenance::tests::manifest_digest_and_all_version_identity_protocol_target_bindings_fail_closed",
  "extensions::broker::worker_provenance::tests::metadata_cannot_select_traversal_absolute_paths_or_another_worker_or_wrong_bytes",
  "extensions::broker::worker_provenance::tests::production_provenance_always_denied_without_authenticated_platform_deployment",
  "extensions::broker::worker_provenance::tests::retained_file_identity_rejects_same_path_same_bytes_replacement",
  "extensions::broker::worker_provenance::tests::retained_file_recheck_rejects_in_place_mutation_and_hardlinks",
  "extensions::broker::worker_provenance::tests::sealed_linux_authenticated_image_has_exact_bytes_and_kernel_write_denial",
  "extensions::broker::worker_provenance::tests::sealed_linux_noexec_probe_denies_exec_bit_and_byte_mutation",
  "extensions::broker::worker_provenance::tests::sealed_linux_stage_rejects_replacement_and_recheck_retires_stale_source",
  "extensions::broker::worker_provenance::tests::signed_deployment_context_replay_and_mutated_worker_still_fail_closed",
  "extensions::broker::worker_provenance::tests::signed_deployment_domain_interoperability_vector_is_exact",
  "extensions::broker::worker_provenance::tests::signed_deployment_exact_synthetic_receipt_and_held_bytes_never_activate",
  "extensions::broker::worker_provenance::tests::signed_deployment_valid_signature_cannot_expand_context_or_inject_schema",
  "extensions::broker::worker_provenance::tests::signed_deployment_wrong_key_tampered_bytes_domain_and_signature_size_deny",
  "extensions::broker::worker_provenance::tests::synthetic_exact_metadata_header_digest_path_and_retained_file_verify_without_execution"
]);
const GUARDS=["scripts/plugin-sealed-image-pi-lifecycle-scope.mjs","scripts/plugin-sealed-image-pi-lifecycle-scope.test.mjs"];
const paths=Object.keys(PINS).concat(GUARDS).sort();
const need=(x,label)=>{if(!x)throw Error("sealed-image-pi-lifecycle-scope:"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
const sha=v=>createHash("sha256").update(v).digest("hex");
const digest=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
export function nativeRoster(platform){eq(platform,"linux","Linux only");eq(NATIVE_NAMES.length,16,"native count");eq(new Set(NATIVE_NAMES).size,16,"native uniqueness");return [...NATIVE_NAMES];}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"sha");
  eq(o.head,e.GITHUB_SHA,"head");eq(o.parent,PARENT,"direct parent");eq(o.parentTree,PARENT_TREE,"parent tree");eq(o.dirty,"","tracked clean");eq(sorted(o.paths),paths,"exact paths");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const [p,pin] of Object.entries(UNCHANGED))eq(o.unchanged[p],pin,p);
  for(const p of GUARDS)need(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,"guard mode");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:PARENT,parentTree:PARENT_TREE,expectedLinuxNativeTests:16,expectedSealedKernelCases:3,expectedPiLifecycleCases:2,nativeLibtestBuilds:1,expectedAppPackageBuilds:0,priorGroupedHistorical:{run:52294607212},priorOfficialPiHistorical:{run:52289429462,artifact:18046283748,sha256:"6f24b40437f5cae9e8df31b5dca75cbb805e21ee9e76c93d35329db58f1e798e"},priorWorktreeProducerConsumerHistorical:true,productionAuthority:false,workerLaunch:false,installedSandboxVerified:false,externalInference:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();g("diff","--check",PARENT,"HEAD");
  const diff=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths:diff,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateNative(platform,raw){
  const names=nativeRoster(platform),rows=raw.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
  eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running 16 tests"],"one native libtest");
  const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&/^test result: ok\. 16 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in [0-9.]+s$/.test(end[0]),"native exact summary");
  return {platform,passed:16,names,actualSealedImageKernelCases:3,workerLaunch:false,productionAuthority:false,installedSandboxVerified:false,packageBuild:false};
}
function wire(p){
  need(typeof p.rawStdoutBase64==="string"&&p.rawStdoutBase64.length<=1500000&&digest(p.rawStdoutSha256),"wire shape");
  const b=Buffer.from(p.rawStdoutBase64,"base64");eq(b.toString("base64"),p.rawStdoutBase64,"canonical base64");eq(sha(b),p.rawStdoutSha256,"wire digest");
  const t=new TextDecoder("utf-8",{fatal:true}).decode(b);need(t.endsWith("\n"),"wire EOF");return t.slice(0,-1).split("\n").map(l=>JSON.parse(l));
}
export function validatePi(session,queue,replay){
  for(const p of [session,queue]){
    eq(p.piVersion,"1.12.0","official Pi");eq(p.cliSha256,"e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774","official CLI");
    eq(p.externalInference,false,"no external inference");eq(p.productionAuthority,false,"no authority");eq(p.syntheticGitUnchanged,true,"private Git unchanged");
    eq(p.syntheticGitHead,"09833bdc26b3a34c2492d0f1f69521069d5ef443","exact synthetic Git fixture");
  }
  eq(session.scenario,"session-switch-resume","session case");eq(session.actualCancelledSwitch,false,"no extension cancel claim");eq(session.sessionHistoryPreserved,true,"history preserved");eq(session.coreForeignSwitchDenied,true,"foreign switch denied");
  eq(session.sessionIds,["11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222"],"exact session IDs");
  for(const list of [session.sessionInitialSha256,session.sessionSha256])need(list.length===2&&list.every(digest),"exact session files digest");
  for(const [p,count] of [[session.first,10],[session.second,4]]){
    eq(p.code,0,"session child exit");const rows=wire(p);eq(rows,p.transcript,"session transcript");eq(p.commands.length,count,"exact session command count");
    const rs=rows.filter(r=>r.type==="response");eq(rs.length,count,"session response count");need(rs.every(r=>r.success===true),"session response success");
    eq(rs.map(r=>r.id),Array.from({length:count},(_,i)=>"session-"+(i+1)),"exact session correlation");
  }
  need(session.first.initialId!==session.second.initialId,"different process session identity");
  eq(queue.scenario,"nonempty-queue-clear-before-abort","queue case");eq(queue.code,0,"queue exit");eq(queue.phase,"done","queue complete");eq(queue.signal,null,"no signal");eq(queue.failure,null,"queue error");eq(queue.serverError,null,"server error");eq(queue.requests,1,"one local request");eq(queue.remoteClosedBeforeCleanup,true,"real close before cleanup");eq(queue.settled,true,"actual settlement");eq(queue.abortAck,true,"abort receipt");eq(queue.sessionFilesAbsent,true,"queue private ephemeral session");eq(queue.deniedFileAbsent,true,"no write");eq(queue.coreForeignQueueDenied,true,"closed adapter denial");
  eq(queue.syntheticFileSha256,"edc0e1676f0472a971362452c7c5852209dd41f2631cf212404e23f15ac37bd3","fixture bytes");eq(queue.packageLockSha256,"ecdd9650ce2537e3fb54e2b1f0896e303468bc38210c32707e8c5079a7f9ca56","exact lock");
  const rows=wire(queue);eq(rows,queue.records,"queue transcript");eq(queue.commands.map(r=>r.type),["get_state","get_state","prompt","steer","follow_up","get_state","clear_queue","abort","get_state","get_messages"],"queue exact commands");
  eq(queue.requestBody.tools.map(t=>t.function.name),["read"],"read-only tool allowlist");eq(queue.requestBody.model,"fixture-model","private model");eq(queue.requestBody.stream,true,"stream");
  eq(queue.queueStates,[{steering:["Synthetic unsent steering"],followUp:[]},{steering:["Synthetic unsent steering"],followUp:["Synthetic unsent follow-up"]},{steering:[],followUp:[]}],"actual nonempty to empty");
  eq(queue.frames.length,4,"closed adapter prefix only");need(!queue.frames.some(f=>f.kind==="run.ended"||f.operation==="cancelRun"),"no Core cancel or terminal");need(!JSON.stringify(queue.frames).includes("Synthetic unsent"),"no raw draft leakage");
  eq(replay,{sessionSwitchResume:true,actualCancelledSwitch:false,existingSessionAuthority:false,queueClearBeforeAbort:true,coreDeniedForeignQueue:true,coreQueueFrames:4,coreCancellationReceipt:false,coreTerminal:false,externalInference:false,productionAuthority:false,sessionRaw:[session.first.rawStdoutSha256,session.second.rawStdoutSha256],queueRaw:queue.rawStdoutSha256},"exact independent lifecycle replay");
  return {actualOfficialPiLifecycleCases:2,sessionRaw:replay.sessionRaw,queueRaw:replay.queueRaw,sessionSwitchResume:true,actualCancelledSwitch:false,queueClearBeforeAbort:true,coreDeniedForeignQueue:true,coreCancellationReceipt:false,coreTerminal:false,productionAuthority:false,externalInference:false,workerLaunch:false,packageBuild:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv[2]==="pi"){need(process.argv.length===6,"Pi args");console.log(JSON.stringify(validatePi(...process.argv.slice(3).map(p=>JSON.parse(readFileSync(p,"utf8")))),null,2));}
  else {need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
