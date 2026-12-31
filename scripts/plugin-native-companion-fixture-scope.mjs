import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {assertUniqueKeys} from "../packages/plugin-sdk/index.mjs";
export const PARENT="3e9d078c3d30aee79a8b6d78cef91dd5523e00c3";
export const PARENT_TREE="2eb67d7561096e5e3d58363d1df85688d7036e86";
export const MODE="native-companion-fixture-linux";
export const SOURCE_BLOBS={
  "src-tauri/src/extensions/broker/harness_selection/native_fixture.rs": "aab739a9d67e41c7dbeb259ccc410bed11295ed8",
  "src-tauri/src/extensions/broker/linux_companion_identity.rs": "b653f71faa57e5c0479717b09c7a2cd6f2114180",
  "src-tauri/src/extensions/broker/harness_process/peer/fixture_bridge.rs": "f132106b10268c3276f31ba6701a3b448287e7a9",
  "scripts/plugin-native-companion-sealed.py": "65b14c0df9a10d11a8f1f9fd3dddbdea09522d9d",
  "scripts/plugin-native-companion-sealed.test.py": "9ec73161b3ce1ebeb759a06bde087085cf2dfea6",
};
export const DELETED=[];
export const UNCHANGED={
  "scripts/e2e-native-companion-fixture-driver.py": "e6d6c5c123002a0d7675c00b6cade2d04b720fb5",
  "scripts/e2e-native-companion-fixture-driver.test.py": "82bda482fa269c6b3a5df4929f4960b5990f5f21",
  "src-tauri/native-companion-fixture/tauri.conf.json": "734fc68c812ecbcdbee77544d324c08e3d362f13",
  "scripts/e2e-native-companion-fixture-run-linux.sh": "6b63aff012a29260ecef27bfc6ac86c4e23d289a",
  "scripts/plugin-linux-companion-identity.test.py": "ee538b65a9599a45e38a4637949a808e05409ab0",
  "src-tauri/src/extensions/broker/harness_selection/host_context.rs": "376a3ba4155055034dfd161eb29ab869ea723b25",
  "src-tauri": "3fe39a129eaff107f7caf2bdec33ceb85c55e1df",
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "src-tauri/native-companion-fixture-assets/index.html": "58807c702e701e9a2a4894d164348d1226007701",
  "src-tauri/src/bin/ge-native-companion-fixture-peer.rs": "5108ce84c9a20a52fc03372796d09315d27b72af",
  "src-tauri/src/bin/ge-native-companion-fixture.rs": "590adbc56e46aaacd1cc945f78ba13eae5194219",
  "src-tauri/src/extensions/broker/harness_process.rs": "b83fecaae70f1dbb618bd2fef9f043049d0dff11",
  "src-tauri/src/extensions/broker/harness_process/peer.rs": "394bd0824e40f3cebee57fa75014beb22e439cc5",
  "src-tauri/src/extensions/broker/harness_selection.rs": "5997b8cca5b790cfbfe96c444c1aa71161ac8fdb",
  "src-tauri/src/extensions/broker/harness_selection/external_trust.rs": "3b84b921e6767e1a420ec0d3fb4b0d26cb3fd65b",
  "src-tauri/src/extensions/broker/harness_selection/external_trust/developer_enrollment.rs": "d8dca4b0ee005647d49036cf184395cbabd63894",
  "src-tauri/src/extensions/broker/harness_selection/external_trust/native_fixture_profile.rs": "446c8fc4c0d9cf424eeea93c54727abb50ec8fe8",
  "src-tauri/src/extensions/broker/harness_selection/native-host-context-enrollment.md": "f08956d5ae8009ea058da8d2d6bfafc4182fa91c",
  "src-tauri/src/extensions/broker/harness_selection/native_approval/external_slot.rs": "d9b4ef3c77f86edab0dd927caae6debcb4d11a8f",
  "src-tauri/src/extensions/registry.rs": "b42a2fd7861752d31e598865f76b24f0c4a5efd1",
  "src-tauri/src/lib.rs": "0f9c3283efe2f76a5c62e97e8751ac61e67273f4",
  "src-tauri/src/main.rs": "54e92f4d5faf4dd8c2a023f219a95050c026ba1e",
  "src": "61aed0f0e35f859548de19d2d5925d19a828024c",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "src-tauri/src/extensions/broker/mod.rs": "33d5f5d8e436a57f50262181748804927a1bd66d",
  "src-tauri/src/extensions/broker/windows_companion_identity.rs": "9965902fae2e73399914a27c37ee6fbab4beabed",
  "src-tauri/src/extensions/broker/macos_companion_identity.rs": "2cb764c6547bbbb7c848d88541239497bf0fea0f",
  "src-tauri/src/extensions/broker/platform-companion-identity.md": "5764608c3a17c5c937cd07e90f5db20b73f76799",
  "src-tauri/src/extensions/broker/linux-companion-identity.md": "97b9a93f50a9939ff2bc919b0b54bdac3ef03571",
  "test/e2e/companion/linux-peer-fixture.c": "c968cae1fcff5a7b45d93fb449bdd0aa990ea935",
  "src-tauri/src/extensions/broker/harness_selection/signed_profile.rs": "5a6c0090b52fd537226ce81a1222bb3f4ca92b89",
  "src-tauri/src/extensions/broker/harness_selection/external-trust-test-vectors.json": "6b800b9b8b0347b633ac656738535b4d111f39a9",
  "src-tauri/src/extensions/acquisition": "5a3101a8eb189a105c41e733b4bac0b4e26e7694",
  "src-tauri/src/extensions/package.rs": "ee15e3c31e762541f03f6d7df0f34a02369923c6",
  "packages/plugin-api": "f29f752f59125b926363b7a56e908e78fc7411dc",
  "packages/plugin-sdk": "a4d01b0f31e51fe4b322b6521818ef7c17085932",
  "packages/plugin-cli": "dd911aba2579a85c223747cc69547b3de017db2d",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "scripts/plugin-platform-companion-peer-scope.mjs": "ed936b694f03dcd72b221ed01e3b469edfb7d256",
  "scripts/plugin-platform-companion-peer-scope.test.mjs": "874e936f208e3ac73e666004171bcdef2d744db0"
};
export const CI_PATHS=[".github/workflows/e2e-regression.yml","scripts/plugin-native-companion-fixture-scope.mjs","scripts/plugin-native-companion-fixture-scope.test.mjs"];
export const UNIT_ROSTER=[
  "extensions::broker::harness_process::peer::fixture_bridge::tests::fixture_bridge_binding_digest_exact_and_foreign",
  "extensions::broker::harness_process::peer::fixture_bridge::tests::fixture_bridge_bootstrap_rejects_foreign_plan_and_bad_profile",
  "extensions::broker::harness_selection::external_trust::tests::developer_enrollment_distinct_keys_and_immutable_candidate_artifacts",
  "extensions::broker::harness_selection::external_trust::tests::developer_enrollment_exact_native_decision_once_never_release_catalog",
  "extensions::broker::harness_selection::external_trust::tests::developer_enrollment_revocation_expiry_registry_epoch_and_no_epoch_deny",
  "extensions::broker::harness_selection::host_context::tests::native_host_context_session_requires_exact_selection_and_retirement",
  "extensions::broker::harness_selection::host_context::tests::native_host_context_window_destroyed_stale_and_foreign_generation_denied",
  "extensions::broker::harness_selection::native_fixture::tests::native_companion_fixture_exact_real_git_objects_and_dual_signature",
  "extensions::broker::harness_selection::native_fixture::tests::native_companion_fixture_fixed_file_paths_and_bounds_deny_symlink"
];
export const PYTHON_EXIT_ROSTER=["test_process_exit_revokes_held_pidfd"];
const sha=/^[a-f0-9]{40}$/;
function requireExact(a,b,label){if(a!==b)throw new Error("Native companion fixture scope: "+label);}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))requireExact(e[k],v,k);
  if(!sha.test(e.GITHUB_SHA??"")||!sha.test(o.tree??""))throw new Error("Native companion fixture scope: SHA/tree");
  requireExact(o.head,e.GITHUB_SHA,"checkout");
  requireExact(o.parent,PARENT,"direct parent");
  requireExact(o.parentTree,PARENT_TREE,"parent tree");
  requireExact(o.dirty,"","tracked clean");
  const paths=[...Object.keys(SOURCE_BLOBS),...DELETED,...CI_PATHS].sort();
  requireExact(JSON.stringify([...o.paths].sort()),JSON.stringify(paths),"changed paths");
  for(const [p,v] of Object.entries(SOURCE_BLOBS))requireExact(o.entries[p],"100644 blob "+v+"\t"+p,"reviewed source blob/mode");
  for(const p of DELETED)requireExact(o.entries[p],"","old sibling config must be deleted");
  for(const p of CI_PATHS)if(!/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")||o.entries[p].split("\t").length!==2||o.entries[p].split("\t")[1]!==p)throw new Error("Native companion fixture scope: CI file mode");
  for(const [p,v] of Object.entries(UNCHANGED))requireExact(o.unchanged[p],v,"unchanged "+p);
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,priorRun:52222253561,priorSource:PARENT,priorTree:PARENT_TREE,changedPaths:paths,sourceBlobs:SOURCE_BLOBS,nativeFixtureUnits:0,actualNativeModalCases:2,linuxPythonExitTests:0,driverGuardTests:0,sealedArchiveGuardTests:6,fixtureBinaryBuilds:1,retainedPeerArtifact:18017027079,retainedPeerSourceSeal:18017977951,compiledContextPreflight:1,compiledEndpointPreflight:1,compiledClosePreflight:1,sdkTests:0,frontendTests:0,productionPeerAuthorityAvailable:false,syntheticFixtureOnly:true,priorProofReusedAsCurrent:false,packageByteHashUnchanged:true,productionBuildRequested:false,descriptorPairingAvailable:false,nativeConsentActivationAvailable:false,externalExecutionAuthorized:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--name-only","--no-renames","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([...Object.keys(SOURCE_BLOBS),...DELETED,...CI_PATHS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
const lineList=raw=>raw.replaceAll("\r","").split("\n");
export function validateUnits(raw){
  const lines=lineList(raw);
  requireExact(JSON.stringify(lines.filter(x=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(x)).sort()),JSON.stringify(UNIT_ROSTER.map(n=>"test "+n+" ... ok")),"exact feature unit roster");
  requireExact(JSON.stringify(lines.filter(x=>/^running \d+ tests?$/.test(x))),JSON.stringify(["running 9 tests"]),"exact feature unit start");
  const end=lines.filter(x=>/^test result: /.test(x));
  if(end.length!==1||!/^test result: ok\. 9 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in [0-9.]+s$/.test(end[0]))throw new Error("Native companion fixture scope: exact feature unit success");
  return {passed:9,names:UNIT_ROSTER,syntheticFixtureOnly:true,productionAuthority:false};
}
export function validatePythonExit(raw){
  const lines=lineList(raw),actual=lines.filter(x=>/^test_\w+ \(__main__\.LinuxCompanionKernel\.test_\w+\) \.\.\. /.test(x)).sort();
  const expected=PYTHON_EXIT_ROSTER.map(n=>n+" (__main__.LinuxCompanionKernel."+n+") ... ok");
  requireExact(JSON.stringify(actual),JSON.stringify(expected),"exact Python exit-race tests");
  if(lines.filter(x=>/^Ran 1 test in [0-9.]+s$/.test(x)).length!==1||lines.filter(x=>x==="OK").length!==1||lines.some(x=>/FAILED|skipped|ERROR/.test(x)))throw new Error("Native companion fixture scope: exact Python exit success");
  return {passed:1,names:PYTHON_EXIT_ROSTER,priorNativeKernelProofReusedAsCurrent:false};
}
const hex=/^[a-f0-9]{64}$/;
const flags=["authenticated","subscribed","started","receivedDelta","cancelAcknowledged","cancelledTerminal","unsupportedUsage","closed","syntheticFixtureOnly"];
const exactKeys=(o,k)=>o&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...k].sort());
const requireValue=(v,label)=>{if(!v)throw new Error("Native companion fixture scope: "+label);};
function json(raw){assertUniqueKeys(raw);return JSON.parse(raw);}
const hash=b=>createHash("sha256").update(b).digest("hex");
const HOST_DONE="GE_NATIVE_COMPANION_FIXTURE_COMPLETED actual-native-consent-kernel-peer-synthetic-protocol";
const PEER_DONE="GE_NATIVE_COMPANION_FIXTURE_PEER_COMPLETED kernel-mutual-auth-synthetic-protocol";
const DENIED="GE_NATIVE_COMPANION_FIXTURE_DENIED fixture native consent denied, closed or expired";
const PREFIX="GE_NATIVE_COMPANION_FIXTURE_RECEIPT ";
const PLAN="GE_NATIVE_COMPANION_FIXTURE_PLAN ";
function exactlyOne(lines,marker){return lines.filter(x=>x===marker).length===1;}
function validNetwork(n){
  return exactKeys(n,["parentNetns","privateNetns","uid","gid","supplementaryGroups","interfaces","procNetInterfaces","loopbackUp","ipv4MainRoutes","ipv6MainRoutes","noNewPrivileges","capabilitySetsZero","scope"])&&
    /^net:\[\d+\]$/.test(n.parentNetns)&&/^net:\[\d+\]$/.test(n.privateNetns)&&n.parentNetns!==n.privateNetns&&Number.isSafeInteger(n.uid)&&n.uid>0&&Number.isSafeInteger(n.gid)&&n.gid>=0&&JSON.stringify(n.supplementaryGroups)==="[]"&&JSON.stringify(n.interfaces)==='["lo"]'&&JSON.stringify(n.procNetInterfaces)===JSON.stringify(n.interfaces)&&n.loopbackUp===true&&JSON.stringify(n.ipv4MainRoutes)==="[]"&&JSON.stringify(n.ipv6MainRoutes)==="[]"&&n.noNewPrivileges===true&&n.capabilitySetsZero===true&&n.scope==="synthetic-fixture-only";
}
export function validateRuntimeData({receipt,build,netBefore,netAfter,lanes,runnerLog}){
  requireValue(exactKeys(build,["peerSha256","hostSha256","peerBytes","hostBytes","privateCopies","pinnedPeerSha256"])&&hex.test(build.peerSha256)&&hex.test(build.hostSha256)&&build.peerSha256!==build.hostSha256&&build.pinnedPeerSha256===build.peerSha256&&build.privateCopies===true&&[build.peerBytes,build.hostBytes].every(n=>Number.isSafeInteger(n)&&n>0&&n<=256*1024*1024),"exact build identities");
  requireValue(validNetwork(netBefore)&&validNetwork(netAfter)&&JSON.stringify(netBefore)===JSON.stringify(netAfter),"exact isolated nonroot network and privilege receipts");
  requireValue(exactlyOne(lineList(runnerLog),"GE_NATIVE_COMPANION_FIXTURE_OWNED_X_DISPLAY_READY")&&exactlyOne(lineList(runnerLog),"GE_NATIVE_COMPANION_FIXTURE_ACTUAL_NATIVE_CANCEL_AND_ALLOW 2/2"),"actual native modal driver completion");
  requireValue(exactKeys(receipt,["scope","lanes"])&&receipt.scope==="synthetic-fixture-only"&&Array.isArray(receipt.lanes)&&receipt.lanes.length===2,"two native modal receipt lanes");
  const ids=new Set(),bindings=new Set();
  for(let i=0;i<2;i++){
    const allow=i===1, name=allow?"allow":"cancel",r=receipt.lanes[i],a=lanes[name];
    requireValue(exactKeys(r,["lane","nativeDialog","actualButton","hostPid","nativeWindowId","hostExit","peerExit","hostSha256","peerSha256","bindingSha256","screenshotSha256","protocolReceipt"])&&r.lane===name&&r.nativeDialog==="Connect local companion"&&r.actualButton===(allow?"Allow once":"Cancel")&&Number.isSafeInteger(r.hostPid)&&r.hostPid>0&&/^\d+$/.test(r.nativeWindowId)&&r.hostExit===(allow?0:1)&&r.peerExit===(allow?0:null)&&r.hostSha256===build.hostSha256&&r.peerSha256===build.peerSha256&&hex.test(r.bindingSha256)&&hex.test(r.screenshotSha256),"exact native lane "+name);
    requireValue(!ids.has(r.hostPid)&&!bindings.has(r.bindingSha256),"distinct lane identity");ids.add(r.hostPid);bindings.add(r.bindingSha256);
    requireValue(a&&Buffer.isBuffer(a.screenshot)&&a.screenshot.length>8&&a.screenshot.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&hash(a.screenshot)===r.screenshotSha256,"native screenshot digest");
    const out=lineList(a.hostOut),err=lineList(a.hostErr),plans=out.filter(l=>l.startsWith(PLAN)),rows=out.filter(l=>l.startsWith(PREFIX));
    requireValue(plans.length===1,"exact host plan");
    const plan=json(plans[0].slice(PLAN.length));
    requireValue(exactKeys(plan,["peer","peerSha256","endpoint","host","hostPid","hostSha256","bindingSha256"])&&plan.hostPid===r.hostPid&&plan.hostSha256===r.hostSha256&&plan.peerSha256===r.peerSha256&&plan.bindingSha256===r.bindingSha256,"plan bound to native lane");
    if(allow){
      requireValue(exactKeys(r.protocolReceipt,[...flags,"productionAuthority"])&&flags.every(k=>r.protocolReceipt[k]===true)&&r.protocolReceipt.productionAuthority===false&&rows.length===1,"actual protocol receipt");
      const emitted=json(rows[0].slice(PREFIX.length));requireValue(exactKeys(emitted,[...flags,"productionAuthority"])&&flags.every(k=>emitted[k]===true)&&emitted.productionAuthority===false,"actual raw protocol receipt");
      requireValue(exactlyOne(out,HOST_DONE)&&exactlyOne(lineList(a.peerOut),PEER_DONE)&&!err.some(l=>l.startsWith("GE_NATIVE_COMPANION_FIXTURE_DENIED")),"actual authenticated EOF completion markers");
    }else requireValue(r.protocolReceipt===null&&rows.length===0&&!out.includes(HOST_DONE)&&exactlyOne(err,DENIED)&&a.peerOut===null,"native cancel no peer or grant");
  }
  return {nativeCancel:1,nativeAllow:1,actualNativeModalCases:2,actualKernelPeerSyntheticProtocol:true,actualAuthenticatedEof:true,productionAuthority:false,providerExecution:false};
}
export function validateRestoredSeal(build,seal,artifact,source,run,attempt){
  requireValue(exactKeys(seal,["artifactId","archiveSha256","manifestSha256","restoredExactBytes"])&&Number.isSafeInteger(seal.artifactId)&&seal.artifactId>0&&hex.test(seal.archiveSha256)&&hex.test(seal.manifestSha256)&&seal.restoredExactBytes===true,"exact authenticated current seal");
  const w=artifact?.workflow_run;
  requireValue(sha.test(source)&&Number.isSafeInteger(run)&&run>0&&Number.isSafeInteger(attempt)&&attempt>0&&artifact.id===seal.artifactId&&artifact.expired===false&&artifact.digest==="sha256:"+seal.archiveSha256&&artifact.name==="plugin-native-companion-sealed-"+run+"-attempt-"+attempt&&w?.id===run&&w.repository_id===1460836179&&w.head_repository_id===1460836179&&w.head_branch==="test/plugin-platform-v1.1-compile"&&w.head_sha===source,"exact current producer source");
  requireValue(hex.test(build.hostSha256)&&Number.isSafeInteger(build.hostBytes)&&build.hostBytes>0&&build.hostBytes<=256*1024*1024,"exact current host");
  requireExact(build.peerSha256,"fbd1977ec51260845cd0ce6c3f28aef3e6d53567774faf92cd6e8c3b93c9758c","exact retained peer");
  requireExact(build.peerBytes,11688792,"exact retained peer size");
  requireExact(build.pinnedPeerSha256,build.peerSha256,"exact retained peer pin");
  requireExact(build.privateCopies,true,"exact private copies");
  requireValue(build.hostSha256!==build.peerSha256,"distinct current host and original peer");
  return true;
}
export function validateRuntime(root){
  const raw=n=>readFileSync(join(root,n),"utf8"),obj=n=>json(raw(n));
  const source=raw("source.txt").trim().split("\n");
  requireValue(source.length===2&&source[0]===process.env.GITHUB_SHA&&sha.test(source[1]),"current source receipt");
  validateRestoredSeal(obj("build-identities.json"),obj("sealed-consumer.json"),obj("producer-artifact.json"),source[0],Number(process.env.GITHUB_RUN_ID),Number(process.env.GITHUB_RUN_ATTEMPT));
  return validateRuntimeData({receipt:obj("native-consent-receipt.json"),build:obj("build-identities.json"),netBefore:obj("network-before.json"),netAfter:obj("network-after.json"),runnerLog:raw("fixture-run.log"),lanes:Object.fromEntries(["cancel","allow"].map(name=>[name,{hostOut:raw(name+"-host.stdout.log"),hostErr:raw(name+"-host.stderr.log"),peerOut:name==="allow"?raw("allow-peer.stdout.log"):null,screenshot:readFileSync(join(root,name+"-native-consent.png"))}]))});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
