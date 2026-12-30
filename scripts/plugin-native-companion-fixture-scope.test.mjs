import { readFileSync } from "node:fs";
import { readHistoricalFixture } from "./plugin-historical-fixtures.mjs";
import test from "node:test";
import assert from "node:assert/strict";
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
test("current native companion fixture retains exact fixed peer and fail-closed credential/EOF barriers", () => {
  const bridge = "src-tauri/src/extensions/broker/harness_process/peer/fixture_bridge.rs";
  const prior = readHistoricalFixture(PARENT, bridge).toString("utf8");
  const current = readFileSync(bridge, "utf8");
  const fixed = (s) => { const i=s.indexOf("fn fixed_peer("); assert.ok(i>=0); return s.slice(i); };
  assert.equal(fixed(current), fixed(prior));
  assert.ok(current.includes("wire.io.finish_host_after_closed()?;"));
  const linux = readFileSync("src-tauri/src/extensions/broker/linux_companion_identity.rs", "utf8");
  for (const token of ["SO_PASSCRED", "SO_PASSPIDFD", "SO_PEERPIDFD", "SCM_CREDENTIALS", "MSG_CTRUNC", "credentials!=Some(self.cred)", "pidfd_identity(&packet_pidfd,self.cred.pid)?!=self.identity", "self.recheck()?;Ok(bytes[..n as usize].to_vec())"]) assert.ok(linux.includes(token), token);
  const eof = linux.slice(linux.indexOf("pub(in crate::extensions::broker) fn await_fixture_eof("));
  assert.ok(eof.startsWith("pub(in crate::extensions::broker) fn await_fixture_eof("));
  for (const token of ["fixture trailing buffered bytes", "deadline_ok(self.deadline)", "MSG_PEEK|libc::MSG_DONTWAIT", 'if count==0{self.channel.close();return Ok(())}', "fixture trailing socket bytes", "fixture peer close did not prove EOF"]) assert.ok(eof.includes(token), token);
});
