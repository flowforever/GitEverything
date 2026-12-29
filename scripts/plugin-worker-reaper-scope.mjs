// Exact synthetic Linux worker-reaper contract. No installed worker execution.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {createHash} from "node:crypto";
import {readFileSync,lstatSync,realpathSync} from "node:fs";
import {join} from "node:path";
export const BASE="c957a52a7141a01eb0343674b5a21366d7e08c7c";
export const TREE="6f31314f989f5468b299ff4a897d64b7f2bdac98";
export const MODE="worker-reaper-linux-fixed-syscall";
export const GUARD="scripts/plugin-worker-reaper-scope.mjs";
export const TEST="scripts/plugin-worker-reaper-scope.test.mjs";
export const WORKFLOW=".github/workflows/e2e-regression.yml";
export const REF="refs/heads/test/plugin-worker-reaper-compile";
export const ENV=Object.freeze({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",RUNNER_OS:"Linux",RUNNER_ARCH:"X64",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:REF,GITHUB_REF_NAME:"test/plugin-worker-reaper-compile",GITHUB_REF_TYPE:"branch",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/"+WORKFLOW+"@"+REF,PROFILE:"refactor-baseline"});
const PFX="extensions::broker::worker_provenance::linux_image::supervisor::transport::tests::";
const REAPER=Object.freeze([
  "reaper_owned_exchange_natural_exact_reap_response_consumed_once",
  "reaper_ticket_drop_cancels_exact_owned_child_and_shutdown_waits_for_reap",
  "reaper_shutdown_retains_reserved_inflight_child_then_cancels_late_handoff",
  "reaper_shutdown_rejects_buffered_response_even_after_exact_direct_reap",
  "reaper_reservation_capacity_is_bounded_and_unlaunched_slots_release",
  "reaper_unarmed_held_exchange_never_dispatches_and_deadline_reaps",
  "reaper_first_unresolved_sweep_never_dispatches_later_armed_exchange",
  "reaper_counter_exhaustion_immediately_cancels_buffered_and_reserved_slots"
]);
const TRANSPORT=Object.freeze([
  "transport_full_bound_exact_half_close_natural_reap_and_take_once",
  "transport_rejects_oversize_failed_exit_and_early_response",
  "transport_tiny_request_rejects_synchronously_prewritten_peer_response",
  "transport_timeout_cancel_and_invalid_request_never_publish_partial_bytes",
  "transport_eof_without_reap_and_reap_without_eof_never_deliver",
  "transport_shut_peer_send_is_signal_safe_and_cloexec_pair"
]);
const ORDINARY=Object.freeze(["contract","renderer","native-linux","native-windows","native-macos","packaged-linux","packaged-windows","packaged-macos","baseline-readiness"]);
const JOB="plugin-worker-reaper-linux-only";
export const PINS=Object.freeze({
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.md": "100644 blob 52a624dc9a2c3604b40d54871b83a326a5102a87\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.md",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor.rs": "100644 blob b2e5806eefd3ae244ea84c1c09790b875d3580d4\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor/reaper.rs": "100644 blob e63a4d13a3c1c0ab30f6cb61f89e1e0fcb3db8a6\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor/reaper.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor/transport.rs": "100644 blob da63873eb0a7b9a2b2b884fb2507a377b200f73a\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor/transport.rs",
  ".github/workflows/e2e-regression.yml": "100644 blob a38f65caff6221e396b6c21a985d3d0236cb9635\t.github/workflows/e2e-regression.yml",
  "scripts/plugin-worker-reaper-scope.test.mjs": "100644 blob f6b9fe932f96dc659da6f69980c34f3355f8a780\tscripts/plugin-worker-reaper-scope.test.mjs"
});
export const UNCHANGED=Object.freeze({
  "src": "040000 tree f5f6c624ce8ac749a48759eba0ac82d4af3ad6d3\tsrc",
  "src-tauri/Cargo.toml": "100644 blob 7de104ddd7931bacb7498cfa389fe3c99333a016\tsrc-tauri/Cargo.toml",
  "src-tauri/Cargo.lock": "100644 blob 430fdd83159ea46a392586d8dc3e7900ea2e3b9e\tsrc-tauri/Cargo.lock",
  "src-tauri/tauri.conf.json": "100644 blob 9b674eb6f396bbba9ad5193ef4ce1b26a79cba15\tsrc-tauri/tauri.conf.json",
  "src-tauri/build.rs": "100644 blob bd3821cd615a7247385e6ccea5f47a5597027915\tsrc-tauri/build.rs",
  "src-tauri/src/extensions/broker/mod.rs": "100644 blob 33d5f5d8e436a57f50262181748804927a1bd66d\tsrc-tauri/src/extensions/broker/mod.rs",
  "src-tauri/src/extensions/broker/worker_activation": "040000 tree f2ee9204b1c78d16c8f930a79cd9eb73257e97e2\tsrc-tauri/src/extensions/broker/worker_activation",
  "src-tauri/src/extensions/broker/worker_provenance.rs": "100644 blob 433172d67e181f8022f1c19fac62696d35174126\tsrc-tauri/src/extensions/broker/worker_provenance.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image.rs": "100644 blob 424978315f98d5b2f836ee387f2294fd92de24b3\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image.rs",
  "src-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs": "100644 blob 6f6ef3b19c9d06aa9855f0389b41cf3de551648d\tsrc-tauri/src/extensions/broker/worker_provenance/linux_image/static_elf.rs",
  "src-tauri/src/extensions/broker/worker_provenance/release_trust.rs": "100644 blob c905196bd38b6538661cc92ad1f3bb8043aeb82a\tsrc-tauri/src/extensions/broker/worker_provenance/release_trust.rs",
  "src-tauri/src/extensions/broker/harness_selection": "040000 tree 158eddcfb1513947c461b07fb84fa79fc39e250f\tsrc-tauri/src/extensions/broker/harness_selection",
  "packages/plugin-api": "040000 tree 73aaa22c0048d3665503d0a5c83e340ff9b77c95\tpackages/plugin-api",
  "packages/plugin-sdk": "040000 tree 6207e63fe780dcff5435ccce2a0dd04e30f379dd\tpackages/plugin-sdk",
  "packages/plugin-cli": "040000 tree 97ea1e57612370e2530984ad8fea95306f6f719c\tpackages/plugin-cli",
  "plugin-host": "040000 tree fa41d82cfaffc053ccc64d2d4806e2a8dfa1470c\tplugin-host",
  "package.json": "100644 blob d33fbcaa2fde1ab51fd11a389be8bced564c9bf2\tpackage.json",
  "pnpm-lock.yaml": "100644 blob e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7\tpnpm-lock.yaml",
  ".node-version": "100644 blob a45fd52cc5891570d6299fab38643103c3955474\t.node-version",
  "scripts/plugin-release-trust-scope.mjs": "100644 blob eec9a9e2df06c8a02dbd2026f683a0cf97f0c4aa\tscripts/plugin-release-trust-scope.mjs",
  "scripts/plugin-release-trust-scope.test.mjs": "100644 blob 20f5149685655a93bb61a6f0234318966502be02\tscripts/plugin-release-trust-scope.test.mjs"
});
const NEW_WORKFLOW_SHA="21bf0c9518d1176154a170c27c6a68af2f1ad6517686fa037272222775a7dc3b";
const OLD_WORKFLOW_SHA="4ad2053307cf6590410c7916cf84aea04321070ea71d61a390c26fa94a85dcb2";
const need=(x,label)=>{if(!x)throw Error(MODE+":"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
const sha=x=>createHash("sha256").update(x).digest("hex");
export function nativeRoster(platform){
 eq(platform,"linux","restricted Linux only");eq(REAPER.length,8,"new native roster");eq(TRANSPORT.length,6,"transport roster");
 const names=[...REAPER,...TRANSPORT].map(n=>PFX+n);eq(new Set(names).size,14,"unique exact roster");return names;
}
export function validateNative(platform,raw){
 const names=nativeRoster(platform), rows=raw.replaceAll("\r","").split("\n");
 eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"exact passed roster");
 eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running 14 tests"],"one native libtest");
 const end=rows.filter(l=>l.startsWith("test result: "));
 need(end.length===1&&/^test result: ok\. 14 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in [0-9.]+s$/.test(end[0]),"exact native summary");
 return {scope:MODE,platform,names,passed:14,newReaperTests:8,existingTransportTests:6,syntheticFixedSyscallChildrenOnly:true,productionWorkerLaunch:false,externalProcessExec:false,providerLaunch:false,appPackageBuilds:0,productionAuthority:false,formalE2EAdmission:false};
}
export function validateScope(o,e){
 for(const [k,v] of Object.entries(ENV))eq(e[k],v,k);
 need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"source SHA and tree");
 eq(e.GITHUB_SHA,o.head,"actual source");eq(e.GITHUB_WORKFLOW_SHA,o.head,"actual workflow SHA");eq(o.parent,BASE,"sole exact direct base");eq(o.parentTree,TREE,"actual base tree");eq(o.dirty,"","clean tracked source");
 eq(sorted(o.paths),sorted([...Object.keys(PINS),GUARD]),"exact changed paths");
 for(const [p,v] of Object.entries(PINS))eq(o.entries[p],v,"exact changed blob "+p);
 for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged security/build item "+p);
 need(/^100644 blob [a-f0-9]{40}\t/.test(o.entries[GUARD]??"")&&o.entries[GUARD].split("\t")[1]===GUARD,"guard mode");
 return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:BASE,parentTree:TREE,originalBaseTree:TREE,platform:"linux",expectedNative:14,newReaperTests:8,existingTransportTests:6,nativeLibtestBuilds:1,ordinaryJobsSkipped:9,appPackageBuilds:0,productionAuthority:false,productionWorkerLaunch:false,externalProcessExec:false,providerLaunch:false,formalE2EAdmission:false,published:false};
}
function jobs(raw){const tail=raw.split("\njobs:\n");eq(tail.length,2,"workflow jobs root");return Object.fromEntries([...tail[1].matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:|(?![\s\S]))/gm)].map(m=>[m[1],m[0].trimEnd()]));}
export function validateWorkflow(old,current){
 eq(sha(old),OLD_WORKFLOW_SHA,"actual prior workflow bytes");eq(sha(current),NEW_WORKFLOW_SHA,"reviewed exact workflow bytes");
 const before=jobs(old), after=jobs(current);
 eq(sorted(Object.keys(after)),sorted([...Object.keys(before),JOB]),"one added job");
 const ordinaryGuard="github.ref != 'refs/heads/test/plugin-platform-v1.1-compile'";
 for(const n of Object.keys(before)){
   if(ORDINARY.includes(n)){
     eq(before[n].split(ordinaryGuard).length,2,"exact ordinary-ref predicate");
     eq(after[n],before[n].replace(ordinaryGuard,ordinaryGuard+" && github.ref != '"+REF+"'"),"dedicated ref exclusion only "+n);
   }else eq(after[n],before[n],"unchanged other job "+n);
 }
 const job=after[JOB];
 need(job.includes("if: github.ref == '"+REF+"'")&&job.includes("runs-on: ubuntu-24.04")&&!/matrix:|windows-|macos-|cargo build|tauri build|pnpm build|worker-launch|provider-launch/.test(job),"one Linux native libtest only");
 eq((job.match(/cargo \+1\.98\.0 test --locked --manifest-path src-tauri\/Cargo\.toml --lib --jobs 2 -- --exact --test-threads=1/g)||[]).length,1,"one exact locked libtest");
 need(job.includes("shared-key: plugin-platform-compile-retry-native-v1")&&job.includes("cache-targets: true")&&job.includes('test "${#tests[@]}" -eq 14'),"exact roster and existing cache");
 need(job.indexOf("node scripts/plugin-worker-reaper-scope.mjs")<job.indexOf("rustup toolchain install")&&job.includes("cmp \"$proof/source-scope.json\" \"$proof/source-scope-after.json\""),"source before setup and after native");
 return {jobsBefore:Object.keys(before).length,jobsAfter:Object.keys(after).length,exactOrdinaryExclusions:ORDINARY.length,allOldPluginJobsUnchanged:true};
}
export function readScope(e=process.env,cwd=process.cwd()){
 const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim(),raw=(...args)=>execFileSync("git",args,{cwd});
 g("diff","--check",BASE,"HEAD");
 const paths=g("diff","--no-renames","--name-only",BASE,"HEAD").split("\n").filter(Boolean);
 const canonicalRoot=realpathSync(cwd);
 for(const p of paths){
   const actual=join(canonicalRoot,p), st=lstatSync(actual);
   need(st.isFile()&&!st.isSymbolicLink()&&realpathSync(actual)===actual,"exact regular source "+p);
   eq(readFileSync(actual),raw("show","HEAD:"+p),"exact checkout bytes "+p);
 }
 validateWorkflow(raw("show",BASE+":"+WORKFLOW).toString(),raw("show","HEAD:"+WORKFLOW).toString());
 return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",BASE+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("ls-tree","HEAD","--",p)]))},e);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
