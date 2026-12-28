// Offline validation of a genuine local-fixture capture. Does not launch Pi,
// grant production authority or send any provider message.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {HarnessJsonlReader} from "../../../src/lib/extensions/agent-harness-contract.ts";
import {HarnessPreviewConnection} from "../../../src/lib/extensions/agent-harness-preview.ts";
import {createPiRpcReference,createPiRpcReferenceDecoder,PI_RPC_REFERENCE_SCOPE,PI_RPC_REFERENCE_VERSION,PI_RPC_REFERENCE_COMMIT} from "../pi-rpc-reference.mjs";
const sha=v=>createHash("sha256").update(v).digest("hex");
const fixedCaps=["startSession","subscribeEvents","sendMessage","cancelRun"];
const prompt="Read fixture.txt and report.";
assert.equal(process.argv.length,3);
const bytes=readFileSync(process.argv[2]);assert.ok(bytes.length<=1024*1024);
const proof=JSON.parse(bytes);assert.equal(proof.scope,"official-pi-isolated-local-fixture");assert.equal(proof.externalInference,false);assert.equal(proof.productionAuthority,false);
assert.deepEqual(proof.cases.map(c=>c.scenario??"idle"),["complete","cancel","denied","idle"]);
const results=[];
for(const c of proof.cases){
 const raw=Buffer.from(c.rawStdoutBase64,"base64");assert.equal(sha(raw),c.rawStdoutSha256);
 assert.equal(c.code??c.childExit,0);assert.equal(c.syntheticGitUnchanged,true);assert.equal(c.sessionFilesAbsent,true);assert.equal(c.deniedFileAbsent,true);
 assert.equal(c.packageLockSha256,"ecdd9650ce2537e3fb54e2b1f0896e303468bc38210c32707e8c5079a7f9ca56");
 if(!c.scenario)continue;
 let adapter;const replayed=[],commands=[{id:"initial",type:"get_state"}],frames=[];let cancelIssued=false;
 const write=()=>{for(const b of adapter.takeCommands())commands.push(JSON.parse(b.toString()));};
 const decoder=createPiRpcReferenceDecoder(r=>{
   replayed.push(r);
   if(replayed.length===1){
     assert.equal(r.id,"initial");const sessionId=r.data.sessionId;
     adapter=createPiRpcReference({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding:{ref:{adapterId:"fixture.pi",connectionId:"actual-local-connection",accountId:"synthetic-account",repoId:"synthetic-repo",worktreeId:"synthetic-worktree",generation:"synthetic-generation",sessionId},transportId:"actual-local-transport",runId:"actual-local-run"},requestedCapabilities:fixedCaps});
     adapter.start();write();return;
   }
   adapter.accept(r);const added=adapter.takeFrames();frames.push(...added);
   if(adapter.state()==="ready")adapter.prompt(prompt);
   if(c.scenario==="cancel"&&!cancelIssued&&added.some(f=>f.kind==="message.delta"&&f.payload.text==="读取成功\u2028")){cancelIssued=true;adapter.cancel();}
   write();
 });
 for(let n=0;n<raw.length;n+=17)decoder.push(raw.subarray(n,n+17));
 decoder.end();assert.deepEqual(replayed,c.records);assert.deepEqual(commands,c.commands);assert.deepEqual(frames,c.frames);
 const outcome=c.scenario==="cancel"?"cancelled":"completed";assert.equal(adapter.state(),outcome);
 const reader=new HarnessJsonlReader(),parsed=[];
 for(const frame of frames){
   const encoded=Buffer.from(JSON.stringify(frame)+"\n");
   for(let n=0;n<encoded.length;n+=11)parsed.push(...reader.push(encoded.subarray(n,n+11)));
 }
 reader.finish();
 const hello=parsed.shift(),ref={...hello.scope,sessionId:c.records[0].data.sessionId},transportId=hello.transportId;
 const host=new HarnessPreviewConnection({scope:hello.scope,transportId,capabilities:fixedCaps,consent:true,expiresAt:100},()=>1);
 assert.deepEqual(host.handshake(hello,transportId),fixedCaps);
 host.registerVerifiedSession(ref,"host-launched","2026-01-01T00:00:00.000Z");
 let receipts=0;
 for(const f of parsed){
   if(f.type==="event"){
     assert.equal(host.accept({...f,generation:"foreign"},transportId),"rejected");assert.equal(host.accept(f,"foreign-transport"),"rejected");assert.equal(host.accept(f,transportId),"accepted");
     if(f.kind==="run.started"){
       // This is replay of an already-completed local synthetic case, not
       // pre-dispatch permission to send a real prompt.
       assert.throws(()=>host.authorizeIntent(ref,"sendMessage",f.runId,"pi-fixture-2",false,sha(prompt)));
       host.authorizeIntent(ref,"sendMessage",f.runId,"pi-fixture-2",true,sha(prompt));
       if(c.scenario==="cancel"){
         assert.throws(()=>host.authorizeIntent(ref,"cancelRun","foreign-run","cancel-pi-fixture-2",true));
         host.authorizeIntent(ref,"cancelRun",f.runId,"cancel-pi-fixture-2",true);
       }
     }
   }else if(f.type==="receipt"){
     assert.equal(host.acceptReceipt({...f,runId:"foreign-run"},transportId),"rejected");assert.equal(host.acceptReceipt(f,transportId),"accepted");receipts++;
     if(f.operation==="cancelRun"){assert.equal(f.state,"handled");assert.equal(host.read(ref).session.state,"working");}
   }else assert.fail("unexpected frame");
 }
 assert.equal(receipts,c.scenario==="cancel"?2:1);assert.equal(host.read(ref).session.state,outcome);assert.deepEqual(host.read(ref).usage,[]);
 assert.equal(host.accept(parsed.at(-1),transportId),"duplicate");
 assert.equal(host.accept({...parsed.at(-1),seq:parsed.at(-1).seq+1,eventId:"late"},transportId),"stale");
 assert.doesNotMatch(JSON.stringify(parsed),/Synthetic fixture contents|must not write|You are a coding assistant/);
 host.revoke();assert.equal(host.read(ref),null);assert.equal(host.accept(parsed.at(-1),transportId),"rejected");
 results.push({scenario:c.scenario,outcome,rawSha256:c.rawStdoutSha256,frames:frames.length,receipts,coreReplay:true});
}
console.log(JSON.stringify({results,externalInference:false,productionAuthority:false},null,2));
