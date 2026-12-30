// Exact synthetic Pi wire projection. No native authority or fresh external Pi execution.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {join} from "node:path";
export const BASE="c957a52a7141a01eb0343674b5a21366d7e08c7c";
export const TREE="6f31314f989f5468b299ff4a897d64b7f2bdac98";
export const MODE="pi-native-receipt-parity";
export const GUARD="scripts/plugin-pi-native-receipt-scope.mjs";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob 55bbb2994e050742150a63b61e3c782be140d4e9\t.github/workflows/e2e-regression.yml",
  ".gitattributes": "100644 blob 2e9e4425e8603332fec5d2f21fe7aeee1b86d04c\t.gitattributes",
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/README.md": "100644 blob 6f850228127057ef1181fd316d6dc81aa828e1d2\tsrc-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/README.md",
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/cancel.jsonl": "100644 blob a021f24f83414fff283040556283e5cbb6381d63\tsrc-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/cancel.jsonl",
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/complete.jsonl": "100644 blob d294dd0dcbf6603d868a9cbabef8272cb9e05d57\tsrc-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/complete.jsonl",
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/denied.jsonl": "100644 blob 016f0d3d97ace62aa6757906cea3276cb53f8525\tsrc-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/denied.jsonl",
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/idle.jsonl": "100644 blob 0263e6e10fee374e45f5fd658dff7f2b36e6fab4\tsrc-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/idle.jsonl",
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/queue.jsonl": "100644 blob bd0397717a7dac525fac8d33c64e5f50ed8a2ce7\tsrc-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/queue.jsonl",
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/session-first.jsonl": "100644 blob 26fdaca214cd0930111d8db067835c55e97a1da0\tsrc-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/session-first.jsonl",
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/session-second.jsonl": "100644 blob 1a54fab5edb3667ee8c7bc5266d093811ef7c138\tsrc-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/session-second.jsonl",
  "src-tauri/src/extensions/broker/harness_selection/pi_receipt.rs": "100644 blob 5c52966ae12604b358aab9d7cf556966af2ca77b\tsrc-tauri/src/extensions/broker/harness_selection/pi_receipt.rs",
  "scripts/plugin-pi-native-receipt-scope.test.mjs": "100644 blob 6e5603bd3cf2aecdd06a99b0deb95b0e35e73b8c\tscripts/plugin-pi-native-receipt-scope.test.mjs"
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
  "src-tauri/src/extensions/broker/mod.rs": "100644 blob 33d5f5d8e436a57f50262181748804927a1bd66d\tsrc-tauri/src/extensions/broker/mod.rs",
  "src-tauri/src/extensions/broker/harness_selection.rs": "100644 blob 4fa54cc57920f08645fb14890403e75b6724b831\tsrc-tauri/src/extensions/broker/harness_selection.rs",
  "src-tauri/src/extensions/broker/harness_selection/pi_observation.rs": "100644 blob edcf4070b11387f62627533e81135b1320c97ae3\tsrc-tauri/src/extensions/broker/harness_selection/pi_observation.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs": "100644 blob fe02057ab869c62d8f9fd0a543e642412fb233c9\tsrc-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs",
  "src-tauri/src/extensions/broker/worker_provenance/release_trust.rs": "100644 blob c905196bd38b6538661cc92ad1f3bb8043aeb82a\tsrc-tauri/src/extensions/broker/worker_provenance/release_trust.rs",
  "scripts/plugin-release-trust-scope.mjs": "100644 blob eec9a9e2df06c8a02dbd2026f683a0cf97f0c4aa\tscripts/plugin-release-trust-scope.mjs",
  "scripts/plugin-release-trust-scope.test.mjs": "100644 blob 20f5149685655a93bb61a6f0234318966502be02\tscripts/plugin-release-trust-scope.test.mjs",
  "scripts/plugin-operation-consent-scope.mjs": "100644 blob 903cd8673b617092dded57b1da7c17fbd2fe9a33\tscripts/plugin-operation-consent-scope.mjs",
  "src/lib/extensions/agent-provider-adapter.ts": "100644 blob b05e586685ddfe8d59c0d37732d723385d8e4a32\tsrc/lib/extensions/agent-provider-adapter.ts",
  "src/lib/ai/agent.ts": "100644 blob 92670f2b749b22650655d640bdb93cd2db34a99d\tsrc/lib/ai/agent.ts"
});
const NAMES=Object.freeze([
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_abort_ack_is_not_terminal_both_orders_need_same_session_idle",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_foreign_identity_run_abort_and_duplicate_never_advance",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_natural_terminal_requires_started_ack_settled_and_idle",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_unknown_queue_gap_and_revocation_retire_without_terminal",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_mismatched_actual_settlement_never_falsely_completes_or_cancels",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_synthetic_wire_complete_cancel_denied_projection",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_synthetic_idle_abort_cannot_mint_terminal",
  "extensions::broker::harness_selection::pi_receipt::tests::pi_receipt_synthetic_queue_and_session_switch_cannot_mint_owner"
]);
export const WIRE=Object.freeze({
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/cancel.jsonl": {
    "sha256": "18fc2315dbe48dbd5d3c500b875d6ae4f8b694ae628f148159da832b5ebf1ad5",
    "records": 12
  },
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/complete.jsonl": {
    "sha256": "438c9f4570abb55c9a9c86c0e4f08c9624762feff16ace73b7d8ac38a357b90b",
    "records": 8
  },
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/denied.jsonl": {
    "sha256": "defac87d5bb1f3c644508b28c14923601556051dc3247aa6c44eba224a88a4de",
    "records": 10
  },
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/idle.jsonl": {
    "sha256": "514449adbd6ad245f71b9baf9c100ed420c5bbbbb08d411db91abf4e92f94853",
    "records": 5
  },
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/queue.jsonl": {
    "sha256": "199c7d4501b2297a68fe6e3fe538264002fc0171853f5bf81e801bd99b60e0bc",
    "records": 12
  },
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/session-first.jsonl": {
    "sha256": "1bd6198757524d4c9b51654f6ae421e912823240403085a1735a67f57ef52c79",
    "records": 7
  },
  "src-tauri/src/extensions/broker/harness_selection/pi_synthetic_wire/session-second.jsonl": {
    "sha256": "837c64104b0107421b1f83b051693a66b673c15eb4fbf1afbad3df7765338b68",
    "records": 3
  }
});
const OLD_WORKFLOW_SHA="4ad2053307cf6590410c7916cf84aea04321070ea71d61a390c26fa94a85dcb2";
const NEW_WORKFLOW_SHA="aa573a52fe12612169edfb3e980cafc4a52e1a1dcd7a7576493a3394a40bce1f";
export const EXPECTED=Object.freeze({linux:8,windows:8,"macos-intel":8});
export const ENV=Object.freeze({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"});
const need=(x,label)=>{if(!x)throw Error(MODE+":"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
const sha=b=>createHash("sha256").update(b).digest("hex");
export function nativeRoster(platform){
 need(Object.hasOwn(EXPECTED,platform),"unsupported platform");eq(NAMES.length,8,"native test count");eq(new Set(NAMES).size,8,"unique titles");return [...NAMES];
}
export function validateWire(fixtures){
 eq(sorted(Object.keys(fixtures)),sorted(Object.keys(WIRE)),"wire fixture roster");
 return Object.entries(WIRE).map(([path,w])=>{const raw=fixtures[path];need(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<65536&&raw.at(-1)===10,"bounded exact wire bytes");eq(sha(raw),w.sha256,"wire digest "+path);eq(raw.filter(x=>x===10).length,w.records,"wire records "+path);return {path,...w};});
}
export function validateNative(platform,raw){
 const names=nativeRoster(platform),count=names.length,rows=raw.replaceAll("\r","").split("\n");
 eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
 eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running "+count+" tests"],"one libtest");
 const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),"native exact summary");
 return {platform,passed:count,names,existingReceiptTests:4,newReceiptTests:4,syntheticWireInputs:7,freshPiExecution:false,productionAuthority:false,installedWorkerLaunch:false,providerLaunch:false,executionAuthorized:false,packageBuild:false,formalE2EAdmission:false};
}
export function validateScope(o,e){
 for(const [k,v] of Object.entries(ENV))eq(e[k],v,k);
 need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"source shape");
 eq(o.head,e.GITHUB_SHA,"head");eq(o.head,e.GITHUB_WORKFLOW_SHA,"workflow head");eq(o.parent,BASE,"sole exact direct base");eq(o.parentTree,TREE,"actual original base tree");eq(o.dirty,"","clean tracked source");
 eq(sorted(o.paths),sorted([...Object.keys(PINS),GUARD]),"exact changed paths");
 for(const [p,v] of Object.entries(PINS))eq(o.entries[p],v,"byte pin "+p);
 for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged security or build input "+p);
 need(/^100644 blob [a-f0-9]{40}\t/.test(o.entries[GUARD]??"")&&o.entries[GUARD].split("\t")[1]===GUARD,"guard regular mode");
 return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:BASE,parentTree:TREE,originalBaseTree:TREE,expectedNative:EXPECTED,existingReceiptTests:4,newReceiptTests:4,syntheticWireInputs:7,frontendTests:0,sdkTests:0,appPackageBuilds:0,nativeLibraryBuilds:3,freshPiExecution:false,providerLaunch:false,installedWorkerLaunch:false,executionAuthorized:false,productionAuthority:false,formalE2EAdmission:false,published:false};
}
function jobs(raw){const tail=raw.split("\njobs:\n");eq(tail.length,2,"workflow jobs root");return Object.fromEntries([...tail[1].matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:|(?![\s\S]))/gm)].map(m=>[m[1],m[0].trimEnd()]));}
export function validateWorkflow(old,current){
 eq(sha(old),OLD_WORKFLOW_SHA,"exact prior workflow bytes");eq(sha(current),NEW_WORKFLOW_SHA,"exact reviewed workflow bytes");
 const before=jobs(old),after=jobs(current);eq(Object.keys(after).length,Object.keys(before).length+2,"job count");
 const gate="plugin-platform-compile-gate",priorResult="plugin-platform-forward-result",native="plugin-platform-forward-pi-native-receipt",aggregate=native+"-result";
 for(const n of Object.keys(before))if(n!==gate&&n!==priorResult)eq(after[n],before[n],"unchanged job "+n);
 eq(sorted(Object.keys(after)),sorted([...Object.keys(before),native,aggregate]),"new native and aggregate only");
 const nativeText=current.slice(current.indexOf("  "+native+":\n"),current.indexOf("  "+aggregate+":\n"));
 eq((nativeText.match(/cargo \+1\.98\.0 test --locked --manifest-path src-tauri\/Cargo\.toml --lib --jobs 2 -- --exact --test-threads=1/g)||[]).length,1,"one locked libtest");
 need(nativeText.includes("shared-key: plugin-platform-compile-retry-native-v1")&&nativeText.includes("cache-targets: true")&&!/cargo build|tauri build|pnpm build|worker-launch|provider-launch/.test(nativeText),"native library only");
 const aggregateText=current.slice(current.indexOf("  "+aggregate+":\n"));
 const older=Object.keys(before).filter(n=>n.startsWith("plugin-platform-")&&n!==gate);
 eq((aggregateText.match(/test "\$OLD_\d+" = skipped/g)||[]).length,older.length,"all prior lanes skipped");
 need(older.every(n=>aggregateText.includes("needs."+n+".result"))&&aggregateText.includes('test "$PI_RECEIPT_NATIVE" = success'),"old lane exact results");
 return {jobsBefore:Object.keys(before).length,jobsAfter:Object.keys(after).length,priorPluginLanesSkipped:older.length};
}
export function readScope(e=process.env,cwd=process.cwd()){
 const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
 const raw=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"});
 g("diff","--check",BASE,"HEAD");const paths=g("diff","--no-renames","--name-only",BASE,"HEAD").split("\n").filter(Boolean);
 validateWire(Object.fromEntries(Object.keys(WIRE).map(path=>[path,readFileSync(join(cwd,path))])));
 validateWorkflow(raw("show",BASE+":.github/workflows/e2e-regression.yml"),raw("show","HEAD:.github/workflows/e2e-regression.yml"));
 return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",BASE+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("ls-tree","HEAD","--",p)]))},e);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
