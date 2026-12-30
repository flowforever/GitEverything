import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {PARENT,PARENT_TREE,MODE,SOURCE_BLOBS,UNCHANGED,DELETED,CI_PATHS,UNIT_ROSTER,PYTHON_EXIT_ROSTER,validateScope,validateUnits,validatePythonExit,validateRuntimeData,validateRestoredSeal} from "./plugin-native-companion-fixture-scope.mjs";
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"a".repeat(40)};
const f=()=>({head:env.GITHUB_SHA,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(SOURCE_BLOBS),...DELETED,...CI_PATHS],entries:{...Object.fromEntries(Object.entries(SOURCE_BLOBS).map(([p,v])=>[p,"100644 blob "+v+"\t"+p])),...Object.fromEntries(DELETED.map(p=>[p,""])),...Object.fromEntries(CI_PATHS.map(p=>[p,"100644 blob "+"c".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact isolated Linux fixture scope, no prior native peer or production authority claim",()=>{const r=validateScope(f(),env);assert.equal(r.scope,MODE);assert.equal(r.nativeFixtureUnits,0);assert.equal(r.actualNativeModalCases,2);assert.equal(r.linuxPythonExitTests,0);assert.equal(r.driverGuardTests,0);assert.equal(r.sdkTests,0);assert.equal(r.sealedArchiveGuardTests,6);assert.equal(r.fixtureBinaryBuilds,1);assert.equal(r.productionPeerAuthorityAvailable,false);assert.equal(r.externalExecutionAuthorized,false);assert.equal(r.priorProofReusedAsCurrent,false);});
test("foreign owner/ref/event/profile/SHA and direct parent/tree dirty denied",()=>{for(const k of Object.keys(env))assert.throws(()=>validateScope(f(),{...env,[k]:"bad"}));for(const k of ["head","tree","parent","parentTree","dirty"])assert.throws(()=>validateScope({...f(),[k]:"bad"},env));});
test("missing duplicate extra paths and source mode or byte swaps denied",()=>{for(const paths of [f().paths.slice(1),[...f().paths,f().paths[0]],[...f().paths,"src-tauri/src/agent.rs"]])assert.throws(()=>validateScope({...f(),paths},env));for(const p of f().paths.filter(p=>!DELETED.includes(p))){const x=f();x.entries[p]=x.entries[p].replace("100644","120000");assert.throws(()=>validateScope(x,env));}for(const p of DELETED){const x=f();x.entries[p]="100644 blob "+"d".repeat(40)+"\t"+p;assert.throws(()=>validateScope(x,env));}for(const [p,v] of Object.entries(SOURCE_BLOBS)){const x=f();x.entries[p]=x.entries[p].replace(v,"d".repeat(40));assert.throws(()=>validateScope(x,env));}});
test("unchanged prior user UI, platform peers, SDK, lock and exact legacy signer paths",()=>{for(const p of Object.keys(UNCHANGED)){const x=f();x.unchanged[p]="d".repeat(40);assert.throws(()=>validateScope(x,env));}});
test("historical unit evidence validator remains strict, not rerun",()=>{assert.equal(UNIT_ROSTER.length,9);assert.equal(new Set(UNIT_ROSTER).size,9);assert.equal(UNIT_ROSTER.filter(n=>n.includes("developer_enrollment_")).length,3);assert.equal(UNIT_ROSTER.filter(n=>n.includes("native_host_context_")).length,2);assert.equal(UNIT_ROSTER.filter(n=>n.includes("native_companion_fixture_")).length,2);assert.equal(UNIT_ROSTER.filter(n=>n.includes("fixture_bridge_")).length,2);
 const raw=["running 9 tests",...UNIT_ROSTER.map(n=>"test "+n+" ... ok"),"test result: ok. 9 passed; 0 failed; 0 ignored; 0 measured; 4900 filtered out; finished in 0.1s"].join("\n");assert.equal(validateUnits(raw).passed,9);
 for(const bad of [raw.replace(UNIT_ROSTER[0],"foreign"),raw.replace(" ... ok"," ... ignored"),raw.replace(" ... ok"," ... FAILED"),raw+"\ntest "+UNIT_ROSTER[0]+" ... ok",raw.replace("9 passed","8 passed")])assert.throws(()=>validateUnits(bad));});
test("historical terminal PIDFD evidence validator remains strict, not rerun",()=>{
 const raw=[...PYTHON_EXIT_ROSTER.map(n=>n+" (__main__.LinuxCompanionKernel."+n+") ... ok"),"Ran 1 test in 0.2s","OK"].join("\n");assert.equal(validatePythonExit(raw).passed,1);
 for(const bad of [raw.replace(PYTHON_EXIT_ROSTER[0],"foreign"),raw.replace(" ... ok"," ... ERROR"),raw.replace("Ran 1 test","Ran 2 tests"),raw+"\nFAILED (errors=1)"])assert.throws(()=>validatePythonExit(bad));});
const flags=["authenticated","subscribed","started","receivedDelta","cancelAcknowledged","cancelledTerminal","unsupportedUsage","closed","syntheticFixtureOnly"];
function runtime(){
 const build={peerSha256:"a".repeat(64),hostSha256:"b".repeat(64),peerBytes:100,hostBytes:200,privateCopies:true,pinnedPeerSha256:"a".repeat(64)};
 const net={parentNetns:"net:[1]",privateNetns:"net:[2]",uid:1000,gid:1000,supplementaryGroups:[],interfaces:["lo"],procNetInterfaces:["lo"],loopbackUp:true,ipv4MainRoutes:[],ipv6MainRoutes:[],noNewPrivileges:true,capabilitySetsZero:true,scope:"synthetic-fixture-only"};
 const lanes={},receipt={scope:"synthetic-fixture-only",lanes:[]};
 for(const [i,name] of ["cancel","allow"].entries()){
  const allow=i===1,screenshot=Buffer.from([137,80,78,71,13,10,26,10,i]);
  const protocolReceipt=allow?{...Object.fromEntries(flags.map(k=>[k,true])),productionAuthority:false}:null;
  const r={lane:name,nativeDialog:"Connect local companion",actualButton:allow?"Allow once":"Cancel",hostPid:100+i,nativeWindowId:String(200+i),hostExit:allow?0:1,peerExit:allow?0:null,hostSha256:build.hostSha256,peerSha256:build.peerSha256,bindingSha256:String(i+1).repeat(64),screenshotSha256:createHash("sha256").update(screenshot).digest("hex"),protocolReceipt};
  const plan={peer:"fixture",peerSha256:r.peerSha256,endpoint:"private",host:"fixed",hostPid:r.hostPid,hostSha256:r.hostSha256,bindingSha256:r.bindingSha256};
  lanes[name]={screenshot,hostOut:"GE_NATIVE_COMPANION_FIXTURE_PLAN "+JSON.stringify(plan)+"\n"+(allow?"GE_NATIVE_COMPANION_FIXTURE_RECEIPT "+JSON.stringify(protocolReceipt)+"\nGE_NATIVE_COMPANION_FIXTURE_COMPLETED actual-native-consent-kernel-peer-synthetic-protocol\n":""),hostErr:allow?"":"GE_NATIVE_COMPANION_FIXTURE_DENIED fixture native consent denied, closed or expired\n",peerOut:allow?"GE_NATIVE_COMPANION_FIXTURE_PEER_COMPLETED kernel-mutual-auth-synthetic-protocol\n":null};
  receipt.lanes.push(r);
 }
 return {receipt,build,netBefore:{...net},netAfter:{...net},lanes,runnerLog:"GE_NATIVE_COMPANION_FIXTURE_OWNED_X_DISPLAY_READY\nGE_NATIVE_COMPANION_FIXTURE_ACTUAL_NATIVE_CANCEL_AND_ALLOW 2/2\n"};
}
test("native modal validator rejects forged peer, absent EOF/receipt, cancel grant, screenshot hash and privilege mismatch",()=>{
 assert.equal(validateRuntimeData(runtime()).actualNativeModalCases,2);
 const build={hostSha256:"b".repeat(64),hostBytes:37373296,peerSha256:"fbd1977ec51260845cd0ce6c3f28aef3e6d53567774faf92cd6e8c3b93c9758c",peerBytes:11688792,pinnedPeerSha256:"fbd1977ec51260845cd0ce6c3f28aef3e6d53567774faf92cd6e8c3b93c9758c",privateCopies:true};
 const seal={artifactId:42,archiveSha256:"c".repeat(64),manifestSha256:"d".repeat(64),restoredExactBytes:true};
 const art={id:42,expired:false,digest:"sha256:"+seal.archiveSha256,name:"plugin-native-companion-sealed-7-attempt-1",workflow_run:{id:7,repository_id:1460836179,head_repository_id:1460836179,head_branch:"test/plugin-platform-v1.1-compile",head_sha:"a".repeat(40)}};
 const verify=(b=build,q=seal,m=art)=>validateRestoredSeal(b,q,m,"a".repeat(40),7,1);
 assert.equal(verify(),true);
 for(const k of Object.keys(seal))assert.throws(()=>verify(build,{...seal,[k]:"wrong"}));
 for(const k of Object.keys(build))assert.throws(()=>verify({...build,[k]:"wrong"}));
 for(const k of Object.keys(art))assert.throws(()=>verify(build,seal,{...art,[k]:"wrong"}));
 for(const k of Object.keys(art.workflow_run))assert.throws(()=>verify(build,seal,{...art,workflow_run:{...art.workflow_run,[k]:"wrong"}}));
 for(const mutate of [x=>x.lanes.allow.peerOut="",x=>x.lanes.allow.hostOut=x.lanes.allow.hostOut.replace("GE_NATIVE_COMPANION_FIXTURE_RECEIPT","other"),x=>x.lanes.cancel.peerOut="foreign",x=>x.receipt.lanes[1].protocolReceipt.productionAuthority=true,x=>x.receipt.lanes[1].hostExit=1,x=>x.lanes.allow.screenshot=Buffer.from("other"),x=>x.netAfter.capabilitySetsZero=false,x=>x.netBefore.interfaces=["lo","eth0"],x=>x.netBefore.procNetInterfaces=["lo","eth0"],x=>delete x.netAfter.procNetInterfaces,x=>x.runnerLog="",x=>x.build.pinnedPeerSha256="f".repeat(64),x=>x.receipt.lanes[0].protocolReceipt=x.receipt.lanes[1].protocolReceipt]){
  const x=runtime();mutate(x);assert.throws(()=>validateRuntimeData(x));
 }
});
test("historical workflow immutable blob parity and CRLF checkout independence, only dedicated fixture build",()=>{
 const path=".github/workflows/e2e-regression.yml",old=execFileSync("git",["show",PARENT+":"+path],{encoding:"utf8"}),now=execFileSync("git",["show","HEAD:"+path],{encoding:"utf8"});
 assert.notEqual(now.replaceAll("\n","\r\n"),now);assert.equal(execFileSync("git",["-c","core.autocrlf=true","show","HEAD:"+path],{encoding:"utf8"}),now);
 const blocks=s=>Object.fromEntries([...s.matchAll(/^  ([a-z][a-z0-9-]+):\n([\s\S]*?)(?=^  [a-z][a-z0-9-]+:\n|$(?![\s\S]))/gm)].map(m=>[m[1],m[2]]));
 const a=blocks(old),b=blocks(now);
 for(const [k,v] of Object.entries(a)){
  if(["plugin-platform-compile-gate","plugin-platform-forward-result","plugin-platform-forward-native-companion-fixture","plugin-platform-forward-native-companion-sealed-build"].includes(k))continue;
  assert.equal(b[k],v,k);
 }
 const build=b["plugin-platform-forward-native-companion-sealed-build"],consumer=b["plugin-platform-forward-native-companion-fixture"];
 assert.equal((build.match(/cargo \+1\.98\.0 build --locked/g)||[]).length,1);
 assert.doesNotMatch(build,/--bin ge-native-companion-fixture-peer|cargo \+1\.98\.0 test|tauri build|tauri bundle|git push/);
 assert.ok(build.includes("--bin ge-native-companion-fixture"));assert.ok(build.includes("18017977951"));assert.ok(build.includes("--previous-host-seal"));assert.ok(build.includes("--close-preflight"));assert.ok(build.includes("GE_FIXTURE_PEER_SHA256"));
 assert.ok(build.includes("--verify-fixture-close"));assert.ok(build.includes("GE_NATIVE_COMPANION_FIXTURE_CLOSE_VERIFIED"));
 assert.ok(build.includes("--verify-fixture-context"));assert.ok(build.includes("--verify-fixture-endpoint"));
 assert.ok(consumer.includes("plugin-native-companion-sealed.py consume --retained-peer"));assert.ok(consumer.includes("needs.plugin-platform-forward-native-companion-sealed-build.outputs.artifact_id"));
 assert.ok(consumer.includes("fixture-run-linux.sh"));assert.ok(consumer.includes("validateRuntime"));
 assert.doesNotMatch(consumer,/cargo |rustup |driver.test.py|tauri build|tauri bundle|git push/);
 assert.ok(b["plugin-platform-forward-result"].includes('test "$SEALED_BUILD" = success'));
 assert.ok(b["plugin-platform-forward-result"].includes('test "$FIXTURE_NATIVE" = success'));
 assert.ok(b["plugin-platform-forward-result"].includes('test "$FIXTURE_PYTHON" = skipped'));
 const bridge="src-tauri/src/extensions/broker/harness_process/peer/fixture_bridge.rs";
 const oldBridge=execFileSync("git",["show",PARENT+":"+bridge],{encoding:"utf8"}),newBridge=execFileSync("git",["show","HEAD:"+bridge],{encoding:"utf8"});
 const segment=(s,start,end)=>{const i=s.indexOf(start),j=end?s.indexOf(end,i):s.length;assert.ok(i>=0&&j>i);return s.slice(i,j)};
 assert.equal(segment(oldBridge,"fn fixed_peer(",null),segment(newBridge,"fn fixed_peer(",null));
 const linuxPath="src-tauri/src/extensions/broker/linux_companion_identity.rs";
 const priorLinux=execFileSync("git",["show",PARENT+":"+linuxPath],{encoding:"utf8"}),fixedLinux=execFileSync("git",["show","HEAD:"+linuxPath],{encoding:"utf8"});
 assert.equal(segment(priorLinux,"struct PeerChannel{","#[cfg(test)]"),segment(fixedLinux,"struct PeerChannel{","#[cfg(test)]"));
 assert.equal(segment(priorLinux,"pub(in crate::extensions::broker) fn connect(","/// Adapt kernel-authenticated"),segment(fixedLinux,"pub(in crate::extensions::broker) fn connect(","/// Adapt kernel-authenticated"));
 assert.equal(segment(priorLinux,"pub(in crate::extensions::broker) fn await_fixture_eof(",null),segment(fixedLinux,"pub(in crate::extensions::broker) fn await_fixture_eof(",null));
 assert.ok(newBridge.includes("wire.io.finish_host_after_closed()?;"));
 assert.ok(fixedLinux.includes("libc::MSG_CTRUNC"));

});
